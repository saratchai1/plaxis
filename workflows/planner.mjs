// Controlled Thai and English engineering grammar. No implicit units, material
// substitution, guessing field properties or ignoring unknown qualifiers.
const distance={m:1,mm:1e-3,เมตร:1}, stress={Pa:1,kPa:1e3,MPa:1e6};
const fields={
  W:['W|width|กว้าง|ความกว้าง',distance],
  H:['H|height|thickness|หนา|ความหนา|สูง',distance],
  E:['E|modulus|โมดูลัส',stress],
  nu:['nu|ν|poisson',{'':1}],
  q:['q|surcharge|load|น้ำหนักบรรทุก',stress],
  k:['k|permeability|การซึมผ่าน',{'m/s':1,'m/d':1/86400}],
  alpha:['alpha|α',{'':1}],
  storage:['storage',{'1/Pa':1,'1/kPa':1e-3}],
  left:['left|ซ้าย',distance],
  right:['right|ขวา',distance],
  duration:['duration|time|ระยะเวลา|ภายใน',{s:1,h:3600,d:86400,days:86400,วัน:86400}],
};
const analyses={elastic:/^(?:elastic(?:ity)?|ยืดหยุ่น)$/i,seepage:/^(?:seepage|น้ำซึม)$/i,
  consolidation:/^(?:consolidation|อัดตัวคายน้ำ)$/i};
const requirements={elastic:['W','H','E','nu','q'],seepage:['W','H','k','left','right'],
  consolidation:['W','H','E','nu','q','k','alpha','storage','duration']};
const quantity='([+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][+-]?\\d+)?)';
// Dimensionless values end at the next delimiter. Otherwise a following
// space-separated label (e.g. "nu .3 q 50 kPa") can be mistaken for a unit.
const patterns=Object.entries(fields).map(([key,[label,factors]])=>{
  const suffix=Object.hasOwn(factors,'')?'':'\\s*(1\\/\\w+|[a-zA-Z/ก-๙]+)';
  return [key,factors,new RegExp('^(?:'+label+')\\s*(?:[=:]\\s*)?'+quantity+suffix+'(?=$|[\\s,;])','i')];
});
export function parseProblem(text,{nx=8,ny=8,steps=8,layers,stages}={}) {
  if(typeof text!=='string'||!text.trim()||text.length>8000) throw Error('Invalid instruction');
  const errors=[],missing=[],assumptions=[],p={};
  const input=text.trim().replace(/^(?:analyze|analyse|solve|วิเคราะห์)\s*/i,'');
  const first=input.split(/[\s,;]/,1)[0];
  const analysis=Object.keys(analyses).find(key=>analyses[key].test(first));
  if(!analysis) return {status:'NEEDS_INPUT',model:null,assumptions,errors:['Specify elastic, seepage or consolidation'],missing:['analysis']};
  const materialKeys=requirements[analysis].filter(k=>['E','nu','alpha','k','storage'].includes(k));
  const keys=requirements[analysis].filter(k=>!(layers&&materialKeys.includes(k))&&!(stages&&['q','duration'].includes(k)));
  let tail=input.slice(first.length);
  while((tail=tail.replace(/^[\s,;]+/,''))){
    let parsed=false;
    for(const [key,factors,pattern] of patterns) {
      const match=tail.match(pattern);
      if(!match)continue;
      const [,raw,unit='']=match;
      const value=Number(raw)*factors[unit];
      if(!keys.includes(key)) errors.push('Conflicting assignment '+key);
      if(Object.hasOwn(p,key)) errors.push('Repeated '+key);
      const underflow=value===0&&/[1-9]/.test(raw.split(/[eE]/,1)[0]);
      if(!Object.hasOwn(factors,unit)||!Number.isFinite(value)||underflow||
        (['left','right'].includes(key)&&!Number.isFinite(9810*value))) errors.push('Invalid unit or number for '+key);
      else if (key==='nu'?value<0||value>=.499:key==='alpha'?value<=0||value>1:
        !['left','right'].includes(key)&&value<=0) errors.push('Out of range '+key);
      else p[key]=value;
      tail=tail.slice(match[0].length);
      parsed=true;
      break;
    }
    if(!parsed){errors.push('Unexpected text at '+tail.slice(0,40));break;}
  }
  for(const key of keys) if(!Object.hasOwn(p,key))missing.push(key);
  if(![nx,ny,steps].every(n=>Number.isInteger(n)&&n>=2&&n<=32)) errors.push('Mesh and step counts must be 2–32');
  if(stages) {
    if(analysis!=='consolidation'||!Array.isArray(stages)||!stages.length||stages.length>8||
       !stages.every(s=>s&&Number.isFinite(s.duration_s)&&s.duration_s>0&&Number.isFinite(s.surcharge_Pa)&&s.surcharge_Pa>=0))
      errors.push('Specify 1–8 consolidation load stages with positive duration and nonnegative absolute surcharge');
  }
  let rows;
  if(layers) {
    if(!Array.isArray(layers)||!layers.length||layers.length>12) errors.push('Specify 1–12 layers');
    else {
      let previous=0;
      for(const l of layers) {
        if(!l||typeof l!=='object'){errors.push('Invalid layer');continue;}
        if(!Number.isFinite(l.baseDepth_m)||l.baseDepth_m<=previous) errors.push('Layer bases must increase downwards');
        previous=l.baseDepth_m;
        if(!l.material||Object.keys(l.material).length!==materialKeys.length||
           !materialKeys.every(key=>{
             const x=l.material[key];
             return Number.isFinite(x)&&(key==='nu'?x>=0&&x<.499:x>0&&(key!=='alpha'||x<=1));
           })) errors.push('Each SI layer material needs exactly '+materialKeys.join(', '));
      }
      if(p.H!==undefined&&Math.abs(previous-p.H)>1e-8*p.H)errors.push('Layer bases must end at H');
      if(!errors.length&&p.H!==undefined) {
        // Only discretization is corrected. Preserve depths and all physical parameters.
        const original=ny;
        const aligned=n=>layers.every(l=>Math.abs(l.baseDepth_m*n/p.H-Math.round(l.baseDepth_m*n/p.H))<1e-8);
        while(ny<=32&&!aligned(ny))ny++;
        if(ny>32)errors.push('Cannot align layers within 32 rows. Supply an explicit mesh.');
        else {
          if(ny!==original)assumptions.push('Raised y rows from '+original+' to '+ny+' to place layer boundaries exactly.');
          rows=Array.from({length:ny},(_,j)=>layers.findIndex(l=>l.baseDepth_m>(ny-j-.5)*p.H/ny));
          if(new Set(rows).size!==layers.length)errors.push('Unresolved layer');
        }
      }
    }
  }
  const intent={analysis,assumptions,parametersSI:p,errors,missing};
  if(errors.length||missing.length)return {...intent,status:'NEEDS_INPUT',model:null};
  const {W,H,E,nu,q,k,alpha,storage,duration,left,right}=p;
  const model={units:'SI',analysis,mode:'plane_strain',geometry:{size:[W,H],cells:[nx,ny]}};
  assumptions.push('Rectangular domain, unit thickness, SI, y up. '+(layers?'Horizontal layers measured down from top.':'One homogeneous material.'));
  if(analysis==='seepage') {
    model.materials=[{k}];
    model.constraints=[{face:'left',axis:'p',value:9810*left},{face:'right',axis:'p',value:9810*right}];
    model.observations=[[W/2,H/2]];
    assumptions.push('Steady saturated isotropic Darcy. Left and right total heads, sealed top and bottom.');
  } else {
    model.materials=[{E,nu}];
    model.constraints=[{face:'bottom',axis:'y'},{face:'left',axis:'x'},{face:'right',axis:'x'}];
    if(!stages)model.loads=[{face:'top',traction:[0,-q]}];
    model.observations=[[W/2,H],[W/2,H/2]];
    assumptions.push('Linear elasticity, side rollers and base y restraint, full uniform top surcharge, no self-weight.');
    if(analysis==='consolidation') {
      Object.assign(model.materials[0],{k,alpha,storage});
      model.initial={pressure:0};
      model.constraints.push({face:'top',axis:'p',value:0});
      model.stages=stages?stages.map(s=>({duration:s.duration_s,steps,
        loads:[{face:'top',traction:[0,-s.surcharge_Pa]}]})):[{duration,steps}];
      assumptions.push('Saturated small-strain Biot. Zero initial excess pressure, top drainage only, step load.');
    }
  }
  if(layers) {
    model.geometry.layerIds=rows;
    model.materials=layers.map(l=>structuredClone(l.material));
  }
  return {...intent,status:'READY',model};
}
