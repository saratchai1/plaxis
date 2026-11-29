/** Cohesionless sand benchmarks; the inverse targets are independent
 * of the constitutive return solver and have zero effective cohesion. */
import {createNoTensionPoint,NO_TENSION_TRIAL,COHESIONLESS_VERSION} from './no-tension-point.mjs';
import {createDoubleHardeningFEM} from './double-hardening-fem.mjs';
import {confinedCube,cubeTraction,checkAffine} from './double-hardening-fem-study.mjs';
const iso=p=>[p,p,p,0,0,0],sum=a=>a.reduce((s,x)=>s+x,0),err=(a,b)=>Math.max(...a.map((x,i)=>Math.abs(x-b[i])));
export const SAND_TRIAL=Object.freeze({...NO_TENSION_TRIAL,c:0});
export function sandApexStudy(){
 const cases=[
  {name:'isochoric-no-dilation',d:0,strain:[.001,-.0005,-.0005,0,0,0],shear:.001,tension:0,branch:'shear'},
  {name:'one-positive-strain',d:.12,strain:[.001,-.002,-.002,0,0,0],shear:.001/(1-.12/3),tension:.003-.12*.001/(1-.12/3),branch:'shear+tension'},
  {name:'two-positive-strains',d:.12,strain:[.001,.0005,-.003,0,0,0],branch:'shear+tension'},
  {name:'pure-opening',d:.12,strain:[-.001,-.002,-.003,0,0,0],shear:0,tension:.006,branch:'tension'},
  {name:'rotated-shear',d:0,strain:[0,0,0,.002,.001,-.001],shear:Math.sqrt(2e-6),tension:0,branch:'shear'}
 ];
 return cases.map(c=>{
  let shear=c.shear,tension=c.tension;
  if(c.name==='two-positive-strains'){
   // At the minimum L, y1=e1+dL/3, y2=e2+dL/3, y3=-y1-y2.
   // 2(y1²+y1*y2+y2²)=1.5 L². Solve independently.
   const a=c.strain[0],b=c.strain[1],s=c.d/3,A=1.5-6*s*s,B=6*s*(a+b),C=2*(a*a+a*b+b*b);
   shear=(B+Math.sqrt(B*B+4*A*C))/(2*A);tension=-sum(c.strain.slice(0,3))-c.d*shear;
  }
  const material={...SAND_TRIAL,dilationRatio:c.d},law=createNoTensionPoint(material,{initialStress:iso(0),initialCapPressure:100}),r=law.step(law.initial,c.strain);
  return {...c,expected:{stress:iso(0),shearHistory:shear,tensionHistory:tension,capHistory:0,work:0},material,actual:r.state,diagnostics:r.diagnostics,
   errors:{stress:err(r.state.stress,iso(0)),shearHistory:Math.abs(r.state.shearHistory-shear),tensionHistory:Math.abs(r.state.tensionHistory-tension)}};
 });
}
/** Simultaneous positive compression shear and cap from stress-free sand.
 * Derive prescribed final tractions from independent chosen histories.
 * The old-state stiffness floor is explicit; never used in yield stress.
 */
export function sandMixedTarget(material=SAND_TRIAL){
 const E=material.Eurref*(material.pFloor/material.pref)**material.m,nu=material.nuUr,K=E/(3*(1-2*nu)),G=E/(2*(1+nu)),
  S=(material.pFloor/material.pref)**(1-material.m),F=(material.pFloor/material.pref)**material.m,
  pc0=10,ls=.0017,hc=.0032,ks=ls/S,kc=F*hc,pc=pc0+material.capHardening*kc,
  sin=Math.sin(material.phi*Math.PI/180),M=6*sin/(3-sin),r=material.initialShearRatio+(1-material.initialShearRatio)*ks/(material.shearStrainScale+ks),
  p=pc/Math.hypot(1,r*M/material.capAspect),q=r*M*p,hd=hc*q/(p*material.capAspect**2),v=p/K+hc-material.dilationRatio*ls,e=q/(3*G)+ls+hd;
 return {initialCapPressure:pc0,p,q,stress:[p+2*q/3,p-q/3,p-q/3,0,0,0],strain:[v/3+e,v/3-e/2,v/3-e/2,0,0,0],
  shearHistory:ls,capHistory:hc,capDeviatoricHistory:hd,scaledShearHistory:ks,scaledCapHistory:kc,capPressure:pc,tensionHistory:0};
}
export function runSandMixedPatch(N=1){
 const material=SAND_TRIAL,expected=sandMixedTarget(material),{mesh,fixedDofs}=confinedCube(N),
  fem=createDoubleHardeningFEM(mesh,mesh.elements.map(()=>({kind:'no-tension-elliptic-cap',material,initialStress:iso(0),initialCapPressure:expected.initialCapPressure})),{fixedDofs}),
  base=fem.initialize(new Float64Array(mesh.nodes.length*3)),state=fem.step(base,cubeTraction(mesh,expected.stress),{maxIterations:100}),
  errors=checkAffine(fem,state,expected);
 for(const k of ['capDeviatoricHistory','scaledShearHistory','scaledCapHistory','capPressure','tensionHistory'])errors[k+'Error']=Math.max(...state.points.map(p=>Math.abs(p[k]-expected[k])));
 return {N,material,expected,errors,initialAudit:base.audit,audit:state.audit,diagnostics:state.diagnostics,
  sizes:{nodes:mesh.nodes.length,elements:mesh.elements.length,gaussPoints:state.points.length},mesh:{nodes:mesh.nodes,elements:mesh.elements},fields:fem.fields(state)};
}
/** Exact constrained elastic gravity of a stress-free cohesionless
 * column. nu=.4 explicitly keeps the constrained stress ratio within
 * the initial shear surface. This is NOT a typical-sand parameter fit.
 */
export function runSandGravity(N=1){
 const material={...SAND_TRIAL,m:0,nuUr:.4},gamma=10,nu=material.nuUr,M=material.Eurref*(1-nu)/((1+nu)*(1-2*nu)),
  {mesh,fixedDofs}=confinedCube(N,'oedometer'),fem=createDoubleHardeningFEM(mesh,mesh.elements.map(()=>({kind:'no-tension-elliptic-cap',material,initialStress:iso(0),initialCapPressure:100})),{fixedDofs}),
  f=new Float64Array(mesh.nodes.length*3),base=fem.initialize(f);
 for(const t of fem.model.system.tetrahedra)for(let j=0;j<10;j++)f[3*t.ids[j]+1]-=gamma*t.volume*(j<4?-.05:.2);
 const state=fem.step(base,f,{maxIterations:100}),fields=fem.fields(state);
 let stressError=0,uError=0,historyMax=0,meanMin=Infinity;
 mesh.nodes.forEach(([x,y,z],i)=>{uError=Math.max(uError,err(state.u.slice(3*i,3*i+3),[0,-gamma*(y-y*y/2)/M,0]));});
 for(const g of fields.gauss){
  const v=gamma*(1-g.xyz[1]),h=nu/(1-nu)*v;
  stressError=Math.max(stressError,err(g.compressionStress,[h,v,h,0,0,0]));
  meanMin=Math.min(meanMin,sum(g.compressionStress.slice(0,3))/3);
  historyMax=Math.max(historyMax,g.shearHistory,g.capHistory,g.tensionHistory);
 }
 const top=mesh.nodes.map((x,i)=>x[1]===1?i:-1).filter(i=>i>=0);
 return {N,material,gamma,expectedSettlement:gamma/(2*M),settlement:-sum(top.map(i=>state.u[3*i+1]))/top.length,stressError,uError,historyMax,meanMin,
  reactionY:sum(state.audit.reactions.filter((_,i)=>i%3===1)),initialAudit:base.audit,audit:state.audit,diagnostics:state.diagnostics,
  sizes:{nodes:mesh.nodes.length,elements:mesh.elements.length,gaussPoints:state.points.length},mesh:{nodes:mesh.nodes,elements:mesh.elements},fields};
}
export function buildCohesionlessStudy(){
 return {version:COHESIONLESS_VERSION,apex:sandApexStudy(),gravity:[runSandGravity(1),runSandGravity(2)],mixed:[runSandMixedPatch(1),runSandMixedPatch(2)],certifiedFS:null,
  applicability:'Research cohesionless DP/ellipse/Rankine model; explicit floor and cap origin, nonassociated apex selection, dry effective-stress benchmarks only. No native HS, measured sand calibration, groundwater or bank validation.'};
}
