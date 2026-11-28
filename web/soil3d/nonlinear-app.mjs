import { trialNonlinearProject, NONLINEAR_VERSION } from './nonlinear-fem.mjs';
import { buildAdvancedMesh } from './advanced-fem.mjs';
import { sha256Text } from './advanced-project.mjs';

const $=id=>document.getElementById(id),keys=['scenario','resolution','maxMultiplier','step','maxIter','tol','loadSteps'],mkeys=['E','nu','c','phi','psi','ft','gammaDry','gammaSat'];
const fmt=(v,d=4)=>Number.isFinite(v)?v.toFixed(d):'—';
let config=trialNonlinearProject(),latest=null,worker=null,blobUrl=null,captured=null,preview=null,angle=.8,elev=.43,zoom=1,drag=null;
function add(parent,tag,text,cls){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;parent.append(e);return e;}
function save(name,text,type='application/json'){const url=URL.createObjectURL(new Blob([text],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function stopWorker(){if(worker)worker.terminate();worker=null;if(blobUrl)URL.revokeObjectURL(blobUrl);blobUrl=null;$('run').disabled=false;$('stop').disabled=true;}
function clear(message='ข้อมูลเปลี่ยน — คำนวณใหม่'){stopWorker();latest=null;captured=null;for(const k of ['last','unresolved','active','disp'])$(k).textContent='—';$('export').disabled=true;$('csv').disabled=true;$('log').replaceChildren();$('curve').replaceChildren();$('status').textContent=message;draw();}
function controls(){
  for(const k of keys)$(k).value=config[k];
  $('materials').replaceChildren();
  for(let i=0;i<config.materials.length;i++){
    const m=config.materials[i],d=add($('materials'),'details'),s=add(d,'summary',m.id);d.open=i===0;
    const g=add(d,'div',undefined,'inputs');
    for(const k of mkeys){const l=add(g,'label',({E:'E kPa',nu:'ν',c:'c′ kPa',phi:'φ′ °',psi:'ψ °',ft:'Tension cutoff kPa',gammaDry:'γunsat kN/m³',gammaSat:'γsat kN/m³'})[k]);const e=add(l,'input');e.type='number';e.step='any';e.value=m[k];e.dataset.mi=i;e.dataset.key=k;e.addEventListener('input',()=>clear());}
  }
  try{preview=buildAdvancedMesh(config.project,[8,5,2]);}catch{preview=null;}
  clear('พร้อมตั้งค่า — กดคำนวณ');
}
function collect(){
  const p=structuredClone(config);
  for(const k of keys){const v=$(k).value;if(!v.trim())throw Error('Missing '+k);p[k]=['scenario','resolution'].includes(k)?v:Number(v);if(typeof p[k]==='number'&&!Number.isFinite(p[k]))throw Error('Invalid '+k);}
  for(const e of document.querySelectorAll('[data-mi]')){if(!e.value.trim()||!Number.isFinite(Number(e.value)))throw Error('Invalid '+e.dataset.key);p.materials[Number(e.dataset.mi)][e.dataset.key]=Number(e.value);}
  return p;
}
function row(values,ok){const tr=add($('log'),'tr',undefined,ok?'ok':'failed');for(const v of values)add(tr,'td',v??'—');}
function logStep(v){row([v.type==='strength'?fmt(v.multiplier,3):v.phase+' / '+fmt(v.fraction,3),v.accepted?'Converged':'Unresolved',v.iterations??'—',Number.isFinite(v.residual)?v.residual.toExponential(3):'—',v.activePoints??'—',Number.isFinite(v.maxIncrement)?fmt(v.maxIncrement*1000,4):'—',v.reason??''],v.accepted);}
function finalResult(r){
  latest=r;$('log').replaceChildren();for(const l of r.loadLog)for(const s of l.steps)logStep({...s,phase:l.phase,type:'load'});
  if(r.safety)for(const s of r.safety.log)logStep({...s,type:'strength'});
  if(r.status==='base-not-converged')$('status').textContent='Initial/service state not converged — strength reduction blocked. Last accepted phase: '+(r.lastCompleted??'none');
  else{$('last').textContent=fmt(r.safety.lastConverged,3);$('unresolved').textContent=fmt(r.safety.firstUnresolved,3);$('active').textContent=r.output.gauss.filter(g=>g.active).length+' / '+r.output.gauss.length;$('disp').textContent=fmt(r.output.maxDeltaDisplacement*1000,3)+' mm';$('status').textContent=r.safety.termination+' · '+r.mesh.nodes+' nodes / '+r.mesh.elements+' Tet10 · FS not established';}
  $('export').disabled=false;$('csv').disabled=!r.output;draw();curve();
}
function run(){
  clear('ตรวจ inputs และสร้างระบบ FEM…');
  try{
    captured=collect();config=structuredClone(captured);
    if(globalThis.__NONLINEAR_WORKER__){blobUrl=URL.createObjectURL(new Blob([globalThis.__NONLINEAR_WORKER__],{type:'text/javascript'}));worker=new Worker(blobUrl);}
    else worker=new Worker(new URL('./nonlinear-worker.mjs',import.meta.url),{type:'module'});
    const current=worker;
    worker.onmessage=({data:d})=>{if(worker!==current)return;if(d.type==='progress')$('status').textContent=d.value.phase+' · iteration '+d.value.iteration+' · residual '+fmt(d.value.residual,6);else if(d.type==='step')logStep(d.value);else if(d.type==='result'){stopWorker();finalResult(d.value);}else if(d.type==='error'){stopWorker();$('status').textContent='Stopped: '+d.message;}};
    worker.onerror=e=>{if(worker===current){stopWorker();$('status').textContent='Worker error: '+e.message;}};
    $('run').disabled=true;$('stop').disabled=false;worker.postMessage(captured);
  }catch(e){stopWorker();$('status').textContent='Stopped: '+e.message;}
}
function draw(){
  const c=$('scene'),rect=c.getBoundingClientRect(),dpr=Math.min(devicePixelRatio||1,2),w=rect.width,h=rect.height;if(!w||!h)return;
  c.width=w*dpr;c.height=h*dpr;const ctx=c.getContext('2d');ctx.scale(dpr,dpr);ctx.fillStyle='#f4f8fa';ctx.fillRect(0,0,w,h);
  const out=latest?.output,model=out||preview;if(!model){ctx.fillStyle='#42616e';ctx.fillText('No valid geometry',20,25);return;}
  const nodes=model.nodes,scaleDeform=Number($('deform').value),delta=out?.deltaDisplacement;
  const mins=[Infinity,Infinity,Infinity],maxs=[-Infinity,-Infinity,-Infinity];
  nodes.forEach(p=>p.forEach((v,i)=>{mins[i]=Math.min(mins[i],v);maxs[i]=Math.max(maxs[i],v);}));
  const mid=mins.map((v,i)=>(v+maxs[i])/2),scale=zoom*Math.min(w,h)*.78/Math.max(1,...maxs.map((v,i)=>v-mins[i]));
  const pr=p=>{let [x,y,z]=p.map((v,i)=>v-mid[i]);let a=x*Math.cos(angle)-z*Math.sin(angle),b=x*Math.sin(angle)+z*Math.cos(angle);return [w/2+scale*a,h*.52-scale*(y*Math.cos(elev)-b*Math.sin(elev)),b*Math.cos(elev)+y*Math.sin(elev)];};
  const pos=nodes.map((p,i)=>pr(p.map((v,j)=>v+(delta?.[3*i+j]??0)*scaleDeform)));
  const field=$('field').value,per=new Float64Array(model.elements.length),values=out?.gauss.map(g=>Number(g[field])||0)||[];
  if(out)out.gauss.forEach((g,i)=>{per[g.element]=Math.max(per[g.element],values[i]);});
  const vmax=Math.max(0,...per),pal=['#d5b782','#b39170','#a18173','#8395a7','#91aab1'];
  const idarr=out?out.materialIds:model.elementMaterialIds,ids=[...new Set(idarr)];
  const heat=t=>{const a=Math.min(1,Math.max(0,t));return 'rgb('+Math.round(213+42*a)+','+Math.round(231-170*a)+','+Math.round(235-208*a)+')';};
  const faces=model.surface.map(f=>({...f,depth:f.nodes.reduce((s,i)=>s+pos[i][2],0)/3})).sort((a,b)=>a.depth-b.depth);
  for(const f of faces){const v=f.nodes.map(i=>pos[i]);ctx.beginPath();v.forEach((p,i)=>i?ctx.lineTo(p[0],p[1]):ctx.moveTo(p[0],p[1]));ctx.closePath();ctx.fillStyle=out?heat(vmax?per[f.element]/vmax:0):pal[Math.max(0,ids.indexOf(idarr[f.element]))%pal.length];ctx.fill();if($('mesh').checked){ctx.strokeStyle='rgba(53,84,96,.25)';ctx.lineWidth=.55;ctx.stroke();}}
  // Points are projected from actual reference Gauss coordinates, not inferred
  // from surface colors; displayed in reference geometry even if surface is magnified.
  if(out&&$('points').checked){const gp=out.gauss.map((g,i)=>({g,v:values[i],p:pr(g.xyz)})).filter(a=>a.v>0).sort((a,b)=>a.p[2]-b.p[2]);for(const {p,v} of gp){ctx.beginPath();ctx.arc(p[0],p[1],2.2+2*(v/(vmax||1)),0,2*Math.PI);ctx.fillStyle=heat(v/(vmax||1));ctx.fill();ctx.strokeStyle='#773c2b';ctx.lineWidth=.45;ctx.stroke();}}
  ctx.fillStyle='#284955';ctx.font='12px system-ui';ctx.fillText('X across bank · Y elevation · Z along bank',12,20);ctx.fillText(out?'Computed Gauss points (reference position)':'Input mesh preview · no calculated result',12,37);
  $('legend').textContent=out?('Field: '+field+' · range 0 – '+(vmax.toExponential(3))+' · surface = max / element; dots = Gauss reference positions · Δu magnification ×'+scaleDeform):'ลากเพื่อหมุน · scroll เพื่อซูม · รูปทรงทดลองก่อนคำนวณ';
}
function curve(){
  const svg=$('curve');svg.replaceChildren();const ns='http://www.w3.org/2000/svg',addSvg=(tag,attrs,text)=>{const e=document.createElementNS(ns,tag);Object.entries(attrs).forEach(([k,v])=>e.setAttribute(k,v));if(text)e.textContent=text;svg.append(e);return e;};
  const points=latest?.safety?.log.filter(x=>x.accepted).map(x=>[x.maxFromService??0,x.multiplier])||[];
  const maxX=Math.max(.001,...points.map(v=>v[0]*1000)),maxY=Math.max(1.1,...points.map(v=>v[1]));
  const X=x=>65+x*1000/maxX*695,Y=y=>218-(y-1)/(maxY-1)*180;
  addSvg('path',{d:'M65 35V218H760',stroke:'#476c77',fill:'none'});for(let i=0;i<=4;i++){const m=1+(maxY-1)*i/4;addSvg('text',{x:12,y:Y(m)+4,'font-size':11,fill:'#476c77'},fmt(m,2));const x=maxX*i/4;addSvg('text',{x:65+695*i/4,y:235,'font-size':11,fill:'#476c77','text-anchor':'middle'},fmt(x,3));}
  addSvg('text',{x:10,y:18,'font-size':11,fill:'#476c77'},'M (strength multiplier)');addSvg('text',{x:400,y:252,'font-size':11,fill:'#476c77'},'Max Δu (mm) — not a physical displacement prediction');
  if(points.length){addSvg('polyline',{points:points.map(([x,y])=>X(x)+','+Y(y)).join(' '),stroke:'#0c7e83','stroke-width':3,fill:'none'});for(const [x,y] of points)addSvg('circle',{cx:X(x),cy:Y(y),r:4,fill:'#0c7e83'});}
}
for(const k of keys)$(k).addEventListener('input',()=>clear());
for(const k of ['field','deform','mesh','points'])$(k).addEventListener('input',draw);
$('run').onclick=run;$('stop').onclick=()=>clear('Calculation cancelled — no result retained');$('reset').onclick=()=>{config=trialNonlinearProject();controls();};
$('save').onclick=()=>{try{save('S6006-nonlinear-inputs.json',JSON.stringify(collect(),null,2));}catch(e){$('status').textContent=e.message;}};
$('open').onclick=()=>$('file').click();$('file').onchange=async()=>{const file=$('file').files[0];if(!file)return;try{if(file.size>2e6)throw Error('File exceeds 2 MB');const p=JSON.parse(await file.text());if(!p.project||!Array.isArray(p.materials)||!p.materials.length||p.materials.length>40||p.materials.some(m=>typeof m.id!=='string'||mkeys.some(k=>typeof m[k]!=='number'||!Number.isFinite(m[k])))||keys.some(k=>p[k]===undefined))throw Error('Not a nonlinear input configuration');config=p;controls();}catch(e){$('status').textContent='Import rejected: '+e.message;}finally{$('file').value='';}};
$('export').onclick=()=>{if(latest&&captured){const inputHash=sha256Text(JSON.stringify(captured));save('S6006-nonlinear-results.json',JSON.stringify({engine:NONLINEAR_VERSION,inputHash,inputs:captured,results:latest,notice:'EXPERIMENTAL; no certified FS'},null,2));}};
$('csv').onclick=()=>{if(!latest?.output)return;const lines=['element,gauss,x_m,y_m,z_m,sxx_kPa,syy_kPa,szz_kPa,sxy_kPa,syz_kPa,szx_kPa,plastic_norm,plastic_shear_norm,increment_since_service,last_increment,active,tension'];for(const g of latest.output.gauss)lines.push([g.element,g.gauss,...g.xyz,...g.stress,g.plasticNorm,g.shearNorm,g.incrementSinceService,g.lastIncrement,Number(g.active),Number(g.tension)].join(','));save('S6006-gauss-points.csv',lines.join('\n'),'text/csv');};
const canvas=$('scene');canvas.onpointerdown=e=>{drag=[e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId);};canvas.onpointermove=e=>{if(!drag)return;angle+=(e.clientX-drag[0])*.008;elev=Math.max(-1.4,Math.min(1.4,elev+(e.clientY-drag[1])*.008));drag=[e.clientX,e.clientY];draw();};canvas.onpointerup=canvas.onpointercancel=()=>drag=null;canvas.addEventListener('wheel',e=>{e.preventDefault();zoom=Math.min(4,Math.max(.3,zoom*Math.exp(-e.deltaY*.001)));draw();},{passive:false});$('fit').onclick=()=>{angle=.8;elev=.43;zoom=1;draw();};
new ResizeObserver(draw).observe(canvas);controls();
