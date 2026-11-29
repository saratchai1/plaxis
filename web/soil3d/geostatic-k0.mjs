/** Explicit geostatic effective prestress on the original reference geometry.
 * K0/OCR here initializes stress only. It is not a hardening constitutive law.
 * On slopes the local overburden field is generally NOT in equilibrium.
 * The caller must equilibrate it under the actual external load at fixed p.
 */
import {effectivePorePressure,unsaturatedTerms} from './unsaturated-biot.mjs';
import {zeroCoupledPlastic} from './coupled-plastic.mjs';
const finite=Number.isFinite;
const sum=a=>a.reduce((s,v)=>s+v,0);
const valid=(a,n)=>a&&a.length===n&&Array.from(a).every(finite);
const norm=a=>Math.sqrt(sum(Array.from(a,v=>v*v)));
const EPS=1e-8;
export const K0_SCHEMA='k0-effective-overburden/1';
export function materialK0(material,settings){
  const {phi}=material;
  if(!settings||!finite(phi)||phi<0||phi>=60||!finite(settings.OCR)||settings.OCR<1||settings.OCR>20||
     (settings.K0!==undefined&&(!finite(settings.K0)||settings.K0<=0||settings.K0>5)))throw Error('Invalid K0/OCR input for '+material.id);
  const s=Math.sin(phi*Math.PI/180),K0NC=1-s,K0=settings.K0??K0NC*settings.OCR**s;
  return {id:material.id,OCR:settings.OCR,K0NC,K0,method:settings.K0===undefined?'Jaky plus OCR power':'explicit K0',
    note:'Trial effective horizontal/vertical stress ratio; OCR initializes stress only'};
}
export function bankTopElevation(g,x){
  const run=(g.crestElevation-g.toeElevation)*g.slopeHV;
  return x<=0?g.toeElevation:x>=run?g.crestElevation:g.toeElevation+x/g.slopeHV;
}
function buildProfile(model,layers,top,settings){
  if(!Array.isArray(layers)||!layers.length||!finite(top)||!Array.isArray(settings)||!settings.length)throw Error('Invalid K0 layer profile');
  const materials=new Map(),hyd=new Map(model.hydraulics.map(h=>[h.id,h])),bySetting=new Map();
  for(const m of model.materials){
    const old=materials.get(m.id);
    if(old&&['phi','c','ft','gammaDry','gammaSat','biot'].some(k=>old[k]!==m[k]))throw Error('Inconsistent K0 material id '+m.id);
    materials.set(m.id,m);
  }
  for(const row of settings){
    if(!row||typeof row.id!=='string'||bySetting.has(row.id))throw Error('Invalid/duplicate K0 setting');
    bySetting.set(row.id,row);
  }
  let upper=top;
  const profile=layers.map(l=>{
    const m=materials.get(l.materialId),h=hyd.get(l.materialId),setting=bySetting.get(l.materialId);
    if(!m||!h||!setting||!finite(l.bottomElevation)||l.bottomElevation>=upper-EPS)throw Error('K0 layers not covered or incorrectly ordered');
    const row={id:l.id,materialId:l.materialId,top:upper,bottom:l.bottomElevation,m,h,k:materialK0(m,setting)};
    upper=l.bottomElevation;return row;
  });
  if(new Set(profile.map(l=>l.id)).size!==profile.length)throw Error('Duplicate K0 layer id');
  if(settings.some(r=>!profile.some(l=>l.materialId===r.id)))throw Error('Unused K0 setting');
  return profile;
}
/** Integral of gamma(y) = gammaDry + (gammaSat-gammaDry)*Se(p(y))
 * over the vertical interval at the common hydrostatic head. Since
 * Pi'(p)=Se, the retention integral follows directly from Pi endpoints.
 * The pressure at the top supplies the reservoir total normal load in
 * the vertical column analogy; this is NOT the actual slope traction.
 */
export function verticalOverburden(profile,y,top,head,gammaW){
  if(![y,top,head,gammaW].every(finite)||gammaW<=0||top<y-EPS||top>profile[0].top+EPS||y<profile.at(-1).bottom-EPS)throw Error('Point outside K0 column');
  let total=gammaW*Math.max(0,head-top),covered=0;
  for(const l of profile){
    const a=Math.max(y,l.bottom),b=Math.min(top,l.top);
    if(b<=a)continue;
    const seIntegral=(effectivePorePressure(gammaW*(head-a),l.h,gammaW)-effectivePorePressure(gammaW*(head-b),l.h,gammaW))/gammaW;
    total+=l.m.gammaDry*(b-a)+(l.m.gammaSat-l.m.gammaDry)*seIntegral;covered+=b-a;
  }
  if(Math.abs(covered-(top-y))>1e-7*Math.max(1,top-y))throw Error('Incomplete K0 overburden integration');
  return total;
}
/** Construct a deterministic yield-admissible effective stress origin:
 * [xx,yy,zz,xy,yz,zx], tension positive, kPa. OCR preconsolidation vertical
 * stress is a reference indicator only. Reject an inadmissible seed instead
 * of clipping stress or silently projecting an invalid K0 input.
 */
export function buildK0Seed(model,{layers,topElevation,topAt,head,settings}){
  if(typeof topAt!=='function'||!finite(head))throw Error('Invalid K0 surface or hydrostatic head');
  const profile=buildProfile(model,layers,topElevation,settings),gammaW=model.gammaW,
    pressure=Float64Array.from(model.gravity,v=>gammaW*head-v),stress=new Float64Array(model.tets.length*24),gauss=[];
  const records=[...new Map(profile.map(l=>[l.materialId,l.k])).values()];
  let maxYield=-Infinity,maxVertical=0,maxHorizontal=0,minVertical=Infinity,k=0;
  for(let e=0;e<model.system.tetrahedra.length;e++){
    const t=model.system.tetrahedra[e],m=model.materials[e];
    for(const q of t.quadrature){
      const [x,y,z]=q.point,top=topAt(x,z);
      const layer=profile.find(l=>y>=l.bottom-EPS&&y<=l.top+EPS&&l.materialId===m.id);
      if(!layer)throw Error('K0 Gauss point material/layer mismatch at '+k);
      const p=gammaW*(head-y),pi=effectivePorePressure(p,layer.h,gammaW),overburden=verticalOverburden(profile,y,top,head,gammaW);
      const sv=overburden-m.biot*pi,sh=layer.k.K0*sv,sc=Math.max(sv,sh),sl=Math.min(sv,sh),sin=Math.sin(m.phi*Math.PI/180),cos=Math.cos(m.phi*Math.PI/180);
      const fy=Math.max((1-sin)*sc-(1+sin)*sl-2*m.c*cos,-sl-m.ft);
      if(![sv,sh,fy].every(finite)||sv< -1e-7||sh< -1e-7||fy>1e-5)throw Error('K0 seed violates effective stress/yield at Gauss '+k+': '+JSON.stringify({sv,sh,fy,K0:layer.k.K0,OCR:layer.k.OCR}));
      stress.set([-sh,-sv,-sh,0,0,0],6*k);maxYield=Math.max(maxYield,fy);minVertical=Math.min(minVertical,sv);maxVertical=Math.max(maxVertical,sv);maxHorizontal=Math.max(maxHorizontal,sh);
      gauss.push({element:e,gauss:k%4,xyz:[...q.point],materialId:m.id,pressure:p,equivalentPressure:pi,totalVerticalCompression:overburden,effectiveVerticalCompression:sv,effectiveHorizontalCompression:sh,K0:layer.k.K0,OCR:layer.k.OCR,preconsolidationVerticalIndicator:layer.k.OCR*sv,yieldResidual:fy});k++;
    }
  }
  return {schema:K0_SCHEMA,pressure,stress,records,gauss,maxYield,minVertical,maxVertical,maxHorizontal,head,
    note:'Local layered overburden seed; actual bank slope and external tractions require mechanical re-equilibration'};
}
export function buildBankK0Seed(model,project,head,settings){
  if(settings?.method!=='k0-overburden'||!Array.isArray(settings.materials))throw Error('Invalid bank initial stress method');
  return buildK0Seed(model,{layers:project.layers,topElevation:project.geometry.crestElevation,topAt:x=>bankTopElevation(project.geometry,x),head,settings:settings.materials});
}
/** Integrate the seed stress and reconstruct the external-load mismatch.
 * fStart is a synthetic equilibrium force ONLY for initializing the
 * incremental solid history. It is removed by the relaxation ramp.
 */
export function seedK0State(model,seed,targetForce){
  if(seed?.schema!==K0_SCHEMA||!valid(seed.pressure,model.n)||!valid(seed.stress,model.tets.length*24)||!valid(targetForce,model.d))throw Error('Invalid K0 seed/target force');
  const zero=zeroCoupledPlastic(model,seed.pressure),t0=unsaturatedTerms(model,seed.pressure),internal=new Float64Array(model.d);
  let k=0;
  for(const t of model.system.tetrahedra)for(const q of t.quadrature){
    const a=6*k,s=seed.stress.subarray(a,a+6),w=t.volume*q.weight;
    for(let j=0;j<10;j++){
      const g=q.gradients[j],i=3*t.ids[j];internal[i]+=w*(g[0]*s[0]+g[1]*s[3]+g[2]*s[5]);
      internal[i+1]+=w*(g[0]*s[3]+g[1]*s[1]+g[2]*s[4]);
      internal[i+2]+=w*(g[0]*s[5]+g[1]*s[4]+g[2]*s[2]);
    }k++;
  }
  const fStart=Float64Array.from(internal,(v,i)=>v-t0.rhs[i]),targetCombined=Float64Array.from(targetForce,(v,i)=>v+t0.rhs[i]);
  const residual=Float64Array.from(model.system.freeDofs,i=>targetCombined[i]-internal[i]),scale=Math.max(1,norm(Float64Array.from(model.system.freeDofs,i=>targetCombined[i])));
  return {state:{...zero,stress:new Float64Array(seed.stress),stressOrigin:new Float64Array(seed.stress),forces:internal,fSat:fStart},
    fStart,initialForceMismatch:norm(residual)/scale,seedStressNorm:norm(seed.stress)};
}
