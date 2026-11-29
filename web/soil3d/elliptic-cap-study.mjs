/** Independent analytical inverse targets and exact quadratic-face
 * tractions. No production return map used to construct expected fields. */
import {ELLIPTIC_CAP_TRIAL,createEllipticCapPoint,ELLIPTIC_CAP_VERSION} from './elliptic-cap-point.mjs';
import {createDoubleHardeningFEM} from './double-hardening-fem.mjs';
import {confinedCube,cubeTraction,checkAffine} from './double-hardening-fem-study.mjs';
import {stressInvariants,doubleHardeningModuli} from './double-hardening-point.mjs';
const iso=p=>[p,p,p,0,0,0];
const axial=(v,e)=>[v/3+e,v/3-e/2,v/3-e/2,0,0,0];
const maxAbs=a=>Math.max(...Array.from(a,Math.abs));
export function ellipticTarget(material,kind='mixed'){
 const {phi,c,Eurref:E,nuUr:nu,initialShearRatio:r0,shearStrainScale:h,capHardening:H,dilationRatio:d,capAspect:A}=material;
 if(material.m!==0||!['mixed','cap-only','hydrostatic','shear-only'].includes(kind))throw Error('Invalid analytical elliptic-cap fixture');
 const sin=Math.sin(phi*Math.PI/180),cos=Math.cos(phi*Math.PI/180),M=6*sin/(3-sin),k=6*c*cos/(3-sin),K=E/(3*(1-2*nu)),G=E/(2*(1+nu));
 const ls=kind==='mixed'?.0017:kind==='shear-only'?.0015:0,lc=kind==='shear-only'?0:.0032,pc0=kind==='shear-only'?300:120,pc=pc0+H*lc;
 const r=r0+(1-r0)*ls/(h+ls);
 let p,q;
 if(kind==='mixed'){
  // Intersection R=pc with q=r(Mp+k), positive quadratic root.
  const aa=1+(r*M/A)**2,bb=2*r*r*M*k/(A*A),cc=(r*k/A)**2-pc*pc;
  p=-2*cc/(bb+Math.sqrt(bb*bb-4*aa*cc));q=r*(M*p+k);
 }else if(kind==='cap-only'){q=30;p=Math.sqrt(pc*pc-(q/A)**2);}
 else if(kind==='hydrostatic'){p=pc;q=0;}
 else {p=100;q=r*(M*p+k);}
 const hd=lc*q/(p*A*A),v=(p-100)/K+lc-d*ls,e=q/(3*G)+ls+hd;
 return {kind,capRatio:pc0/100,p,q,capPressure:pc,stress:[p+2*q/3,p-q/3,p-q/3,0,0,0],strain:axial(v,e),
   shearHistory:ls,capHistory:lc,capDeviatoricHistory:hd,plasticVolumetricStrain:lc-d*ls,
   endpointPlasticWork:(q-d*p)*ls+(lc/p)*(p*p+(q/A)**2)};
}
export function ellipticHydrostaticRefinement(material=ELLIPTIC_CAP_TRIAL){
 // Associated ellipse at q=0 reduces to p=pc, d eps_v=dp/K(p)+dp/H.
 // With c=0, m=.5 and p0=pref=100, K=K0 sqrt(p/100).
 const a={...material,c:0,phi:30,pref:100,m:.5},p0=100,v=.008,H=a.capHardening,K0=a.Eurref/(3*(1-2*a.nuUr));
 const A=p0/H,B=2*p0/K0,C=-(v+A+B),x=-2*C/(B+Math.sqrt(B*B-4*A*C)),exact=p0*x*x;
 const law=createEllipticCapPoint(a,{initialStress:iso(p0),capRatio:1});
 return [8,64,512].map(substeps=>{
  const r=law.step(law.initial,axial(v,0),{substeps}),p=stressInvariants(r.state.stress).p;
  return {substeps,p,exact,absoluteError:Math.abs(p-exact),capHistory:r.state.capHistory,exactCapHistory:(exact-p0)/H};
 });
}
export function runEllipticPatch(N=1,kind='mixed'){
 const material={...ELLIPTIC_CAP_TRIAL,m:0},expected=ellipticTarget(material,kind),{mesh,fixedDofs}=confinedCube(N),
  fem=createDoubleHardeningFEM(mesh,mesh.elements.map(()=>({kind:'elliptic-cap',material,initialStress:iso(100),capRatio:expected.capRatio})),{fixedDofs});
 const base=fem.initialize(cubeTraction(mesh,iso(100))),state=fem.step(base,cubeTraction(mesh,expected.stress)),
  error=checkAffine(fem,state,expected);
 error.capDeviatoricHistoryError=Math.max(...state.points.map(s=>Math.abs(s.capDeviatoricHistory-expected.capDeviatoricHistory)));
 const {K,G}=doubleHardeningModuli(material,100),dp=2,dq=kind==='hydrostatic'?0:5,
  ds=[dp+2*dq/3,dp-dq/3,dp-dq/3,0,0,0],de=axial(dp/K,dq/(3*G)),
  unloadExpected={...expected,p:expected.p-dp,q:expected.q-dq,stress:expected.stress.map((x,i)=>x-ds[i]),strain:expected.strain.map((x,i)=>x-de[i])};
 const unloaded=fem.step(state,cubeTraction(mesh,unloadExpected.stress)),unloadError=checkAffine(fem,unloaded,unloadExpected);
 unloadError.capDeviatoricHistoryError=Math.max(...unloaded.points.map(s=>Math.abs(s.capDeviatoricHistory-expected.capDeviatoricHistory)));
 return {N,kind,material,expected,error,initialAudit:base.audit,mesh:{nodes:mesh.nodes,elements:mesh.elements},
   sizes:{nodes:mesh.nodes.length,elements:mesh.elements.length,gaussPoints:state.points.length,freeDofs:fem.model.system.freeDofs.length},
   loaded:{audit:state.audit,diagnostics:state.diagnostics,fields:fem.fields(state)},
   unloaded:{expected:unloadExpected,error:unloadError,audit:unloaded.audit,diagnostics:unloaded.diagnostics,fields:fem.fields(unloaded)}};
}
export function buildEllipticCapStudy(){
 const material={...ELLIPTIC_CAP_TRIAL,m:0},pointCases=['hydrostatic','cap-only','shear-only','mixed'].map(kind=>{
  const expected=ellipticTarget(material,kind),law=createEllipticCapPoint(material,{initialStress:iso(100),capRatio:expected.capRatio}),
   result=law.step(law.initial,expected.strain),state=result.state;
  const error={stress:maxAbs(state.stress.map((v,i)=>v-expected.stress[i])),shearHistory:Math.abs(state.shearHistory-expected.shearHistory),
   capHistory:Math.abs(state.capHistory-expected.capHistory),capDeviatoricHistory:Math.abs(state.capDeviatoricHistory-expected.capDeviatoricHistory)};
  return {kind,expected,actual:state,diagnostics:result.diagnostics,error,tangent:law.numericalTangent(law.initial,expected.strain)};
 });
 return {version:ELLIPTIC_CAP_VERSION,material,pointCases,refinement:ellipticHydrostaticRefinement(),
  femCases:[runEllipticPatch(1,'hydrostatic'),runEllipticPatch(1,'cap-only'),runEllipticPatch(1,'mixed'),runEllipticPatch(2,'mixed')],
  certifiedFS:null,applicability:'DP shear + associated origin-centered elliptic cap, confined positive-mean-compression research only. Not native PLAXIS HS, no calibrated E50/Eoed, bank or fluid integration.'};
}
