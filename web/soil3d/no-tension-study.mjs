/** Independent inverse active-surface fixtures and stress-free gravity
 * benchmark. No measured soil parameters or calibrated bank predictions.
 */
import {NO_TENSION_TRIAL,createNoTensionPoint,NO_TENSION_VERSION} from './no-tension-point.mjs';
import {createDoubleHardeningFEM} from './double-hardening-fem.mjs';
import {confinedCube} from './double-hardening-fem-study.mjs';
const sum=a=>a.reduce((s,v)=>s+v,0);
const iso=p=>[p,p,p,0,0,0];
const maxAbs=a=>Math.max(0,...a.map(Math.abs));
export function noTensionFixture(kind='triple'){
 if(!['triple','shear+tension','cap+tension','tension','all-tension','elastic'].includes(kind))throw Error('Invalid no-tension fixture');
 const material={...NO_TENSION_TRIAL,...(['cap+tension','tension'].includes(kind)?{c:60}:{})},
  initialStress=iso(10),target=kind==='all-tension'?[0,0,0]:kind==='elastic'?[11,10,9]:[30,30,0],
  p=sum(target)/3,q=Math.sqrt(1.5)*Math.hypot(...target.map(v=>v-p)),sin=Math.sin(material.phi*Math.PI/180),cos=Math.cos(material.phi*Math.PI/180),
  M=6*sin/(3-sin),k=6*material.c*cos/(3-sin),r=q/(M*p+k),R=Math.hypot(p,q/material.capAspect),
  w=(material.c*cos+10*sin)/(material.c*cos+material.pref*sin),E=material.Eurref*w**material.m,S=w**(1-material.m),F=w**material.m,
  initialCapPressure=['triple','cap+tension'].includes(kind)?20:100,
  ls=['triple','shear+tension'].includes(kind)?S*material.shearStrainScale*(r-material.initialShearRatio)/(1-r):0,
  hc=['triple','cap+tension'].includes(kind)?(R-initialCapPressure)/(material.capHardening*F):0,
  t=hc>0?hc/p:0,lt=kind==='all-tension'?[.001,.002,.003]:kind==='elastic'?[0,0,0]:[0,0,.001],
  de=target.map((v,i)=>((1+material.nuUr)*(v-10)-material.nuUr*(3*p-30))/E+ls*(q>0?1.5*(v-p)/q-material.dilationRatio/3:0)+t*(p/3+1.5*(v-p)/material.capAspect**2)-lt[i]).concat([0,0,0]),
  expected={stress:[...target,0,0,0],p,q,capPressure:initialCapPressure+material.capHardening*F*hc,
   shearHistory:ls,capHistory:hc,capDeviatoricHistory:t*q/material.capAspect**2,scaledShearHistory:ls/S,scaledCapHistory:F*hc,tensionHistory:sum(lt),
   endpointPlasticWork:(q-material.dilationRatio*p)*ls+t*(p*p+q*q/material.capAspect**2)};
 return {kind,material,initialStress,initialCapPressure,de,expected};
}
export function runNoTensionFixture(kind){
 const f=noTensionFixture(kind),law=createNoTensionPoint(f.material,f),result=law.step(law.initial,f.de),
  error={stress:maxAbs(result.state.stress.map((v,i)=>v-f.expected.stress[i])),...Object.fromEntries(['shearHistory','capHistory','capDeviatoricHistory','scaledShearHistory','scaledCapHistory','tensionHistory','capPressure','endpointPlasticWork'].map(k=>[k,Math.abs(result.state[k]-f.expected[k])]))};
 return {...f,state:result.state,diagnostics:result.diagnostics,error};
}
/** Stress-free unit cube, gravity, traction-free top, normal rollers
 * on both lateral sides and base. At m=0 the exact constrained solution
 * is sigma_yy=gamma(1-y), sigma_xx=sigma_zz=nu/(1-nu)*sigma_yy,
 * u_y=-gamma*(y-y^2/2)/M_oed. No manufactured internal-force loads.
 */
export function runStressFreeGravity(N=1){
 const {mesh,fixedDofs}=confinedCube(N,'oedometer'),material={...NO_TENSION_TRIAL,m:0},gamma=10,nu=material.nuUr,
  M=material.Eurref*(1-nu)/((1+nu)*(1-2*nu)),fem=createDoubleHardeningFEM(mesh,mesh.elements.map(()=>({kind:'no-tension-elliptic-cap',material,initialStress:iso(0),initialCapPressure:100})),{fixedDofs}),
  f=new Float64Array(mesh.nodes.length*3),base=fem.initialize(f);
 for(const tet of fem.model.system.tetrahedra)for(let j=0;j<10;j++)f[3*tet.ids[j]+1]-=gamma*tet.volume*(j<4?-.05:.2);
 const s=fem.step(base,f,{tolerance:1e-8,maxIterations:100}),fields=fem.fields(s);
 let maxDisplacementError=0,maxStressError=0,minMean=Infinity,maxMean=0,maxHistory=0;
 mesh.nodes.forEach(([x,y,z],i)=>{
  const expected=[0,-gamma*(y-y*y/2)/M,0];for(let j=0;j<3;j++)maxDisplacementError=Math.max(maxDisplacementError,Math.abs(s.u[3*i+j]-expected[j]));
 });
 for(const g of fields.gauss){
  const v=gamma*(1-g.xyz[1]),h=v*nu/(1-nu),expected=[h,v,h,0,0,0];
  maxStressError=Math.max(maxStressError,maxAbs(g.compressionStress.map((v,i)=>v-expected[i])));
  const p=sum(g.compressionStress.slice(0,3))/3;minMean=Math.min(minMean,p);maxMean=Math.max(maxMean,p);
  maxHistory=Math.max(maxHistory,g.shearHistory,g.capHistory,g.capDeviatoricHistory,g.tensionHistory);
 }
 const top=mesh.nodes.map((x,i)=>x[1]===1?i:-1).filter(i=>i>=0),settlement=-sum(top.map(i=>s.u[3*i+1]))/top.length,
  reactionY=sum(s.audit.reactions.filter((_,i)=>i%3===1)),loadY=sum(Array.from(f).filter((_,i)=>i%3===1));
 return {N,material,gamma,expectedTopSettlement:gamma/(2*M),settlement,maxDisplacementError,maxStressError,minMean,maxMean,maxHistory,reactionY,loadY,
  sizes:{nodes:mesh.nodes.length,elements:mesh.elements.length,gaussPoints:s.points.length},initialAudit:base.audit,audit:s.audit,diagnostics:s.diagnostics,
  mesh:{nodes:mesh.nodes,elements:mesh.elements},fields};
}
export function buildNoTensionStudy(){
 return {version:NO_TENSION_VERSION,pointCases:['triple','shear+tension','cap+tension','tension','all-tension','elastic'].map(runNoTensionFixture),
  gravity:[runStressFreeGravity(1),runStressFreeGravity(2)],certifiedFS:null,
  applicability:'Cohesive DP/elliptic cap with zero Rankine tension and explicit stiffness pressure floor, research only. No cracking, native HS, calibrated free-surface response, fluid coupling or bank validation.'};
}
