/**
 * 3D small-strain effective-stress double-hardening research kernel.
 * Independent of the S6006 Mohr-Coulomb FEM and the scalar HS lab.
 * Drucker-Prager shear surface + flat volumetric cap, independent history.
 * Not the PLAXIS Hardening Soil shear or cap surfaces or calibration.
 * Compression-positive stresses and normal strains; engineering shear
 * components in strains, tensor shear components in stresses.
 * Order: xx, yy, zz, xy, yz, zx. Units kPa and dimensionless strain.
 */
export const DOUBLE_HARDENING_VERSION='1.6-double-hardening-point-research';
const finite=Number.isFinite;
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const v6=v=>v&&v.length===6&&Array.from(v).every(finite);
const sum=a=>a.reduce((s,x)=>s+x,0);
const trace=v=>v[0]+v[1]+v[2];
const dotStressStrain=(s,e)=>sum(s.map((v,i)=>v*e[i]));
const tensorNorm=v=>Math.sqrt(v[0]**2+v[1]**2+v[2]**2+2*(v[3]**2+v[4]**2+v[5]**2));
const strainNorm=v=>Math.sqrt(v[0]**2+v[1]**2+v[2]**2+.5*(v[3]**2+v[4]**2+v[5]**2));
const maxAbs=v=>Math.max(...Array.from(v,Math.abs));
const freeze6=v=>Object.freeze(Array.from(v));
export function stressInvariants(stress){
  check(v6(stress),'Invalid 3D effective stress');
  const p=trace(stress)/3,s=Array.from(stress,(v,i)=>i<3?v-p:v),q=Math.sqrt(1.5)*tensorNorm(s);
  return {p,q,s};
}
export function normalizeDoubleHardening(input){
  const {Eurref,nuUr,pref,m,c,phi,initialShearRatio,shearStrainScale,capHardening,dilationRatio}=input??{};
  check([Eurref,nuUr,pref,m,c,phi,initialShearRatio,shearStrainScale,capHardening,dilationRatio].every(finite),'Missing double-hardening parameters');
  check(Eurref>0&&nuUr>=0&&nuUr<.49&&pref>0&&m>=0&&m<=1.5&&c>=0&&phi>=0&&phi<60&&
    initialShearRatio>0&&initialShearRatio<1&&shearStrainScale>0&&capHardening>0&&dilationRatio>=0,
    'Double-hardening parameter outside supported range');
  const sin=Math.sin(phi*Math.PI/180),cos=Math.cos(phi*Math.PI/180),M=6*sin/(3-sin),cohesion=6*c*cos/(3-sin);
  check(c>0||phi>0,'Positive stress scale and shear strength required');
  // q-d*p is nonnegative on the shear surface throughout compression.
  check(dilationRatio<=initialShearRatio*M+1e-14,'Dilation exceeds guaranteed nonnegative shear dissipation bound');
  return Object.freeze({Eurref,nuUr,pref,m,c,phi,initialShearRatio,shearStrainScale,capHardening,dilationRatio,M,cohesion,sin,cos});
}
function moduli(a,p){
  check(finite(p)&&p>0,'Nonpositive mean effective compression is outside this model');
  const scale=((a.c*a.cos+p*a.sin)/(a.c*a.cos+a.pref*a.sin))**a.m,E=a.Eurref*scale;
  check(finite(E)&&E>0,'Invalid mean-stress stiffness');
  return {E,K:E/(3*(1-2*a.nuUr)),G:E/(2*(1+a.nuUr))};
}
export function doubleHardeningModuli(input,p){return moduli(normalizeDoubleHardening(input),p);}
const ratio=(a,h)=>a.initialShearRatio+(1-a.initialShearRatio)*h/(a.shearStrainScale+h);
function shearStrength(a,p,h){return ratio(a,h)*(a.M*p+a.cohesion);}
export function doubleHardeningYield(input,stress,shearHistory,capPressure){
  const a=normalizeDoubleHardening(input),{p,q}=stressInvariants(stress);
  check(finite(shearHistory)&&shearHistory>=0&&finite(capPressure)&&capPressure>0,'Invalid hardening history');
  return {p,q,shear:q-shearStrength(a,p,shearHistory),cap:p-capPressure,shearRatio:ratio(a,shearHistory)};
}
function elasticIncrement(de,K,G){
  const ev=trace(de);
  return de.map((v,i)=>i<3?K*ev+2*G*(v-ev/3):G*v);
}
function stateFreeze(s){
  return Object.freeze({...s,stress:freeze6(s.stress),strain:freeze6(s.strain),plasticStrain:freeze6(s.plasticStrain)});
}
/** Mean cap ratio pc0/p0 is a stress-space initialization parameter,
 * not the vertical oedometer OCR from the earlier scalar lab.
 */
export function createDoubleHardeningPoint(input,{initialStress,capRatio=1}={}){
  const a=normalizeDoubleHardening(input);
  check(v6(initialStress)&&finite(capRatio)&&capRatio>=1&&capRatio<=20,'Invalid initial stress/cap ratio');
  const {p:p0,q:q0}=stressInvariants(initialStress),pc0=p0*capRatio;
  moduli(a,p0);
  check(finite(pc0),'Invalid initial cap pressure');
  check(q0<=shearStrength(a,p0,0)+1e-10*Math.max(1,p0),'Initial stress lies outside initial shear surface');
  const key=JSON.stringify([DOUBLE_HARDENING_VERSION,a,Array.from(initialStress),capRatio]),zero=Array(6).fill(0);
  const initial=stateFreeze({key,stress:initialStress,strain:zero,plasticStrain:zero,shearHistory:0,capHistory:0,capPressure:pc0,endpointPlasticWork:0});
  function validate(s){
    check(s?.key===key&&v6(s.stress)&&v6(s.strain)&&v6(s.plasticStrain)&&
      [s.shearHistory,s.capHistory,s.capPressure,s.endpointPlasticWork].every(finite)&&s.shearHistory>=0&&s.capHistory>=0&&s.endpointPlasticWork>=0,
      'Invalid or mismatched committed double-hardening state');
    check(Math.abs(s.capPressure-(pc0+a.capHardening*s.capHistory))<=1e-9*Math.max(1,s.capPressure),'Cap history reconstruction failed');
    const vol=trace(s.plasticStrain),dev=s.plasticStrain.map((v,i)=>i<3?v-vol/3:v);
    check(Math.abs(vol-(s.capHistory-a.dilationRatio*s.shearHistory))<=1e-10*Math.max(1,s.capHistory,s.shearHistory)&&
      Math.sqrt(2/3)*strainNorm(dev)<=s.shearHistory+1e-10*Math.max(1,s.shearHistory),'Plastic history reconstruction failed');
    const y=doubleHardeningYield(a,s.stress,s.shearHistory,s.capPressure);
    check(y.p>0&&Math.max(y.shear,y.cap)<=1e-8*Math.max(1,y.p,y.q,s.capPressure),'Committed stress violates yield surface or compression domain');
  }
  /** Frozen old-state K,G. Both surfaces are solved simultaneously:
   * p=p_trial+K*d*ls-K*lc; q=q_trial-3G*ls
   * pc=pc_old+Hc*lc; h=h_old+ls.
   * Eliminating the cap multiplier gives a continuous monotone scalar
   * shear equation on [0,q_trial/(3G)]. No sequential projection.
   */
  function substep(s,de){
    const old=stressInvariants(s.stress),{E,K,G}=moduli(a,old.p),ds=elasticIncrement(de,K,G),
      trial=s.stress.map((v,i)=>v+ds[i]),{p:pt,q:qt,s:st}=stressInvariants(trial),H=a.capHardening,d=a.dilationRatio;
    const scale=Math.max(1,Math.abs(pt),qt,s.capPressure,a.cohesion),tol=1e-11*scale;
    function candidate(ls){
      const trialCap=pt+K*d*ls,lc=Math.max(0,(trialCap-s.capPressure)/(K+H)),
        p=trialCap-K*lc,q=Math.max(0,qt-3*G*ls),h=s.shearHistory+ls,pc=s.capPressure+H*lc;
      return {ls,lc,p,q,h,pc,fs:q-shearStrength(a,p,h),fc:p-pc};
    }
    // The largest possible dilation correction is bounded by consuming
    // the complete trial deviator. If even that cannot restore positive
    // mean pressure there is no supported compressive return.
    check(candidate(qt/(3*G)).p>0,'No return in positive mean compression; outside this model');
    let r=candidate(0),iterations=0;
    if(r.fs>tol){
      let lo=0,hi=qt/(3*G);
      check(hi>0&&candidate(hi).fs<=tol,'Shear return has no admissible root in the compression domain');
      for(iterations=1;iterations<=100;iterations++){
        const mid=(lo+hi)/2;r=candidate(mid);
        if(Math.abs(r.fs)<=tol)break;
        if(r.fs>0)lo=mid;else hi=mid;
      }
      check(iterations<=100,'Double-hardening scalar return iteration limit');
    }
    check(r.p>0,'Returned mean effective compression is outside this model');
    const shearActive=r.ls>0,capActive=r.lc>0,branch=shearActive?(capActive?'shear+cap':'shear'):(capActive?'cap':'elastic');
    check(r.fs<=tol*4&&r.fc<=tol*4&&(!shearActive||Math.abs(r.fs)<=tol*4)&&(!capActive||Math.abs(r.fc)<=tol*4),
      'Double-hardening yield/complementarity verification failed');
    const returned=st.map((v,i)=>(qt>0?v*r.q/qt:0)+(i<3?r.p:0));
    const dp=st.map((v,i)=>(qt>0?r.ls*(i<3?1.5:3)*v/qt:0)+(i<3?(r.lc-d*r.ls)/3:0));
    const ep=s.plasticStrain.map((v,i)=>v+dp[i]),strain=s.strain.map((v,i)=>v+de[i]);
    const reconstructed=elasticIncrement(de.map((v,i)=>v-dp[i]),K,G).map((v,i)=>s.stress[i]+v);
    const stressResidual=maxAbs(returned.map((v,i)=>v-reconstructed[i]));
    const work=dotStressStrain(returned,dp),expectedWork=(r.q-d*r.p)*r.ls+r.p*r.lc;
    check(stressResidual<=1e-9*scale&&work>=-1e-12*scale&&Math.abs(work-expectedWork)<=1e-10*scale,
      'Double-hardening stress reconstruction or endpoint work verification failed');
    const next=stateFreeze({key,stress:returned,strain,plasticStrain:ep,shearHistory:r.h,capHistory:s.capHistory+r.lc,capPressure:r.pc,
      endpointPlasticWork:s.endpointPlasticWork+Math.max(0,work)});
    validate(next);
    return {state:next,diagnostics:{branch,iterations,E,K,G,deltaShear:r.ls,deltaCap:r.lc,p:r.p,q:r.q,
      shearYield:r.fs,capYield:r.fc,stressResidual,endpointPlasticWork:work}};
  }
  function step(s,de,{substeps=1}={}){
    validate(s);check(v6(de)&&Number.isInteger(substeps)&&substeps>=1&&substeps<=4096,'Invalid strain increment/substeps');
    const part=Array.from(de,v=>v/substeps),branches={elastic:0,shear:0,cap:0,'shear+cap':0};
    let next=s,maxStressResidual=0,maxYieldViolation=0,maxIterations=0,last;
    const branchSequence=[];
    for(let j=0;j<substeps;j++){
      const r=substep(next,part);next=r.state;last=r.diagnostics;branches[last.branch]++;branchSequence.push(last.branch);
      maxStressResidual=Math.max(maxStressResidual,last.stressResidual);
      maxYieldViolation=Math.max(maxYieldViolation,last.shearYield,last.capYield);
      maxIterations=Math.max(maxIterations,last.iterations);
    }
    return {state:next,diagnostics:{...last,substeps,branches,branchSequence,maxStressResidual,maxYieldViolation,maxIterations}};
  }
  /** Centered derivative of the finite substep update. A branch-sequence
   * change or finite difference instability is reported, not hidden.
   * A future FE solver must use a nonsymmetric-capable linear solver.
   */
  function numericalTangent(s,de,{perturbation=1e-7,substeps=1}={}){
    check(finite(perturbation)&&perturbation>=1e-10&&perturbation<=1e-4,'Invalid tangent perturbation');
    const center=step(s,de,{substeps}),signature=r=>r.diagnostics.branchSequence.join(','),
      branch=signature(center);
    function columns(h){
      const C=Array.from({length:6},()=>Array(6).fill(0));
      for(let j=0;j<6;j++){
        const plus=Array.from(de),minus=Array.from(de);plus[j]+=h;minus[j]-=h;
        const A=step(s,plus,{substeps}),B=step(s,minus,{substeps});
        if(signature(A)!==branch||signature(B)!==branch)return null;
        for(let i=0;i<6;i++)C[i][j]=(A.state.stress[i]-B.state.stress[i])/(2*h);
      }
      return C;
    }
    let coarse,fine;
    try{coarse=columns(perturbation);fine=columns(perturbation/2);}catch(e){return {available:false,reason:'perturbation-outside-domain',detail:e.message,branch:center.diagnostics.branch};}
    if(!coarse||!fine)return {available:false,reason:'active-branch-change',branch:center.diagnostics.branch};
    let diff=0,mag=0,asymmetry=0;
    for(let i=0;i<6;i++)for(let j=0;j<6;j++){
      diff=Math.max(diff,Math.abs(fine[i][j]-coarse[i][j]));mag=Math.max(mag,Math.abs(fine[i][j]));
      asymmetry=Math.max(asymmetry,Math.abs(fine[i][j]-fine[j][i]));
    }
    const refinementError=diff/Math.max(1,mag);
    if(refinementError>1e-3)return {available:false,reason:'finite-difference-refinement-failed',refinementError,branch:center.diagnostics.branch};
    return {available:true,kind:'guarded numerical algorithmic tangent',branch:center.diagnostics.branch,matrix:fine,refinementError,
      relativeAsymmetry:asymmetry/Math.max(1,mag),note:'Not a proven analytic consistent tangent'};
  }
  return Object.freeze({version:DOUBLE_HARDENING_VERSION,material:a,initial,initialCapPressure:pc0,capRatio,step,numericalTangent});
}
export const DOUBLE_HARDENING_TRIAL=Object.freeze({Eurref:60000,nuUr:.2,pref:100,m:.5,c:1,phi:35,
  initialShearRatio:.35,shearStrainScale:.003,capHardening:10000,dilationRatio:.12});
