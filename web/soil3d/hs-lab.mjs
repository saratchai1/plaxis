/**
 * Restricted effective-stress laboratory path laws inspired by Hardening Soil.
 * Compression-positive kPa and strains. NOT a general 3D double-hardening
 * return map. No lateral plastic strain, coupled shear/cap, or bank FEM use.
 * Reference moduli are explicit inputs, never inferred from the MC E field.
 */
export const HS_LAB_VERSION='1.5-hs-path-lab-research';
const finite=Number.isFinite;
const check=(ok,message)=>{if(!ok)throw Error(message);};
const close=(a,b)=>Math.abs(a-b)<=1e-11*Math.max(1,Math.abs(a),Math.abs(b));
export function normalizeHSLabMaterial(input){
 const {E50ref,Eoedref,Eurref,m,pref,c,phi,Rf,nuUr}=input??{};
 check([E50ref,Eoedref,Eurref,m,pref,c,phi,Rf,nuUr].every(finite),'Missing or nonfinite HS laboratory parameter');
 check(E50ref>0&&Eoedref>0&&Eurref>0&&pref>0&&m>=0&&m<=1.5&&c>=0&&phi>=0&&phi<60&&Rf>0&&Rf<1&&nuUr>=0&&nuUr<.49,'HS laboratory parameter outside supported range');
 check(c>0||phi>0,'Positive reference stress scale and strength required');
 const sin=Math.sin(phi*Math.PI/180),cos=Math.cos(phi*Math.PI/180),
       constrainedFactor=(1-nuUr)/((1+nuUr)*(1-2*nuUr)),Eiref=2*E50ref/(2-Rf),Murref=Eurref*constrainedFactor;
 // These restrictions ensure nonnegative scalar irreversible strains.
 check(Eurref>=Eiref&&Murref>=Eoedref,'Unloading stiffness must exceed the primary initial/constrained modulus in this path model');
 return Object.freeze({E50ref,Eoedref,Eurref,m,pref,c,phi,Rf,nuUr,sin,cos,Eiref,Murref});
}
function factor(a,stress){
 check(finite(stress)&&stress>=0,'Effective compression stress must be finite and nonnegative');
 const x=a.c*a.cos+stress*a.sin,d=a.c*a.cos+a.pref*a.sin;
 check(x>0&&d>0,'Zero effective stiffness scale; no artificial stress floor');
 const f=(x/d)**a.m;
 check(finite(f)&&f>0,'Invalid pressure-dependent stiffness');
 return f;
}
export function hsLabModuli(input,stress){
 const a=normalizeHSLabMaterial(input),f=factor(a,stress);
 return {stress,factor:f,E50:a.E50ref*f,Eoed:a.Eoedref*f,Eur:a.Eurref*f,Ei:a.Eiref*f,Mur:a.Murref*f};
}
export function triaxialParameters(input,confiningStress){
 const a=normalizeHSLabMaterial(input),f=factor(a,confiningStress),qf=2*(a.c*a.cos+confiningStress*a.sin)/(1-a.sin),qa=qf/a.Rf;
 check(finite(qf)&&qf>0&&finite(qa)&&qa>qf,'Invalid triaxial strength/asymptote');
 return {...hsLabModuli(a,confiningStress),confiningStress,qf,qa,failureAxialStress:confiningStress+qf};
}
const primary=(q,p)=>q/(p.Ei*(1-q/p.qa));
const irreversible=(q,p)=>primary(q,p)-q/p.Eur;
const memoryBranch=(current,target,maximum)=>target===current?'hold':target<current?'unload':target<=maximum?'reload':current<maximum?'reload+primary':'primary';
function checkWork(s){
 check(finite(s.workLower)&&finite(s.workUpper)&&s.workLower>=0&&s.workUpper>=s.workLower,'Invalid irreversible work bounds');
}
/** Bounds for scalar irreversible work on a positive stress segment.
 * They are exact lower/upper bounds, not full 3D plastic dissipation.
 */
function advanceWork(s,delta,lo,hi){
 check(delta>=-1e-12&&lo>=0&&hi>=lo,'Negative irreversible strain increment');
 const d=Math.max(0,delta);return {workLower:s.workLower+lo*d,workUpper:s.workUpper+hi*d};
}
export function createTriaxialPath(input,confiningStress){
 const material=normalizeHSLabMaterial(input),p=triaxialParameters(material,confiningStress),key=JSON.stringify(['triaxial',material,confiningStress]);
 const atFailure=q=>Math.abs(q-p.qf)<=1e-10*Math.max(1,p.qf);
 const initial=Object.freeze({key,q:0,qMax:0,axialStrain:0,irreversibleStrain:0,workLower:0,workUpper:0,branch:'initial',atStrength:false});
 const validate=s=>{
  check(s?.key===key&&[s.q,s.qMax,s.axialStrain,s.irreversibleStrain].every(finite)&&s.q>=0&&s.q<=s.qMax&&s.qMax<=p.qf,'Invalid or mismatched triaxial history');
  check(close(s.irreversibleStrain,irreversible(s.qMax,p))&&close(s.axialStrain,s.q/p.Eur+s.irreversibleStrain),'Triaxial history reconstruction failed');
  checkWork(s);
 };
 function step(s,target){
  validate(s);check(finite(target)&&target>=0&&target<=p.qf,'Triaxial target outside compression strength envelope; no post-failure continuation');
  const qMax=Math.max(s.qMax,target),ep=irreversible(qMax,p),delta=ep-s.irreversibleStrain;
  return Object.freeze({key,q:target,qMax,axialStrain:target/p.Eur+ep,irreversibleStrain:ep,
   ...advanceWork(s,delta,s.qMax,qMax),branch:memoryBranch(s.q,target,s.qMax),atStrength:atFailure(target),
   loadingTangent:atFailure(target)?null:target<qMax?p.Eur:p.Ei*(1-target/p.qa)**2});
 }
 function strainStep(s,target){
  validate(s);check(finite(target)&&target>=s.irreversibleStrain,'Strain target would require unsupported stress reversal');
  check(target<=primary(p.qf,p),'Strain target exceeds first-loading failure envelope');
  const oldPeakStrain=primary(s.qMax,p);
  const q=target<=oldPeakStrain?(target-s.irreversibleStrain)*p.Eur:p.Ei*target/(1+p.Ei*target/p.qa);
  // Only floating-point endpoint roundoff; no constitutive strength clipping.
  check(q<=p.qf+1e-10*Math.max(1,p.qf)&&q>=-1e-10,'Triaxial inverse outside supported range');
  return step(s,Math.min(p.qf,Math.max(0,q)));
 }
 return Object.freeze({kind:'triaxial-compression',material,parameters:p,initial,step,strainStep});
}
/** Exact integral of inverse stress factor for the vertical-stress path:
 * int ds / (((c cos(phi)+s sin(phi))/(c cos(phi)+pref sin(phi)))^m).
 * Stable log1p/expm1, including the m=1 logarithmic limit and phi=0.
 */
export function integratedComplianceFactor(input,from,to){
 const a=normalizeHSLabMaterial(input);
 check(finite(from)&&finite(to)&&from>0&&to>0,'Oedometer effective vertical stress must remain positive');
 if(from===to)return 0;
 if(a.m===0||a.sin===0)return to-from;
 const A=a.c*a.cos,B=a.sin,D=A+a.pref*B,x=A+B*from,d=to-from;
 const z=Math.log1p(B*d/x),r=1-a.m,primitive=r===0?z:Math.expm1(r*z)/r;
 const ans=(x/B)*(D/x)**a.m*primitive;
 check(finite(ans)&&Math.sign(ans)===Math.sign(d),'Invalid integrated compliance');
 return ans;
}
/** A one-dimensional compression envelope, with vertical preconsolidation
 * stress. Use a vertical-stress-dependent constrained reload modulus as an
 * explicit path assumption; this is NOT the HS cap return mapping.
 */
export function createOedometerPath(input,initialStress,OCR=1){
 const material=normalizeHSLabMaterial(input);
 check(finite(initialStress)&&initialStress>0&&finite(OCR)&&OCR>=1&&OCR<=20,'Invalid initial effective vertical stress or OCR');
 const pc0=initialStress*OCR,key=JSON.stringify(['oedometer',material,initialStress,OCR]);
 check(finite(pc0),'Invalid initial preconsolidation stress');
 const integral=(a,b)=>integratedComplianceFactor(material,a,b);
 const ep=pc=>integral(pc0,pc)*(1/material.Eoedref-1/material.Murref);
 const initial=Object.freeze({key,stress:initialStress,preconsolidation:pc0,OCR,verticalStrain:0,irreversibleStrain:0,workLower:0,workUpper:0,branch:'initial'});
 const validate=s=>{
  check(s?.key===key&&[s.stress,s.preconsolidation,s.OCR,s.verticalStrain,s.irreversibleStrain].every(finite)&&s.stress>0&&s.preconsolidation>=pc0&&s.preconsolidation>=s.stress,'Invalid or mismatched oedometer history');
  check(close(s.OCR,s.preconsolidation/s.stress)&&close(s.irreversibleStrain,ep(s.preconsolidation))&&close(s.verticalStrain,integral(initialStress,s.stress)/material.Murref+s.irreversibleStrain),'Oedometer history reconstruction failed');
  checkWork(s);
 };
 function step(s,target){
  validate(s);check(finite(target)&&target>0,'Oedometer effective vertical stress must remain positive');
  const pc=Math.max(s.preconsolidation,target),plastic=ep(pc),f=factor(material,target);
  return Object.freeze({key,stress:target,preconsolidation:pc,OCR:pc/target,verticalStrain:integral(initialStress,target)/material.Murref+plastic,irreversibleStrain:plastic,
   ...advanceWork(s,plastic-s.irreversibleStrain,s.preconsolidation,pc),branch:memoryBranch(s.stress,target,s.preconsolidation),
   loadingTangent:f*(target<pc?material.Murref:material.Eoedref),unloadingTangent:f*material.Murref});
 }
 return Object.freeze({kind:'oedometer-compression',material,initialStress,initialOCR:OCR,initial,step});
}
export function runLabPath(path,targets){
 check(path&&typeof path.step==='function'&&Array.isArray(targets)&&targets.length>0&&targets.length<=10000,'Invalid laboratory path schedule');
 let state=path.initial;const rows=[state];
 for(const target of targets){state=path.step(state,target);rows.push(state);}
 // State identifiers are retained inside the solver, not duplicated in exports.
 return rows.map(({key,...row})=>row);
}
/** Bentley public verification input for the triaxial *strength* case.
 * Rf and nuUr are explicit illustrative assumptions for the restricted curves.
 * No digitized PLAXIS strain data or native solver comparison is claimed.
 */
export const HS_LAB_TRIAL=Object.freeze({E50ref:20000,Eoedref:20000,Eurref:60000,m:.5,pref:100,c:1,phi:35,Rf:.9,nuUr:.2});
function segments(start,ends,n){
 let old=start;const x=[];for(const end of ends){for(let j=1;j<=n;j++)x.push(j===n?end:old+(end-old)*j/n);old=end;}return x;
}
export function buildHSLabStudy(material=HS_LAB_TRIAL,{substeps=40}={}){
 check(Number.isInteger(substeps)&&substeps>=2&&substeps<=500,'Invalid laboratory substeps');
 const a=normalizeHSLabMaterial(material),triaxial=[50,100,200].map(conf=>{
  const p=createTriaxialPath(a,conf),qf=p.parameters.qf,targets=segments(0,[.5*qf,.2*qf,.5*qf,qf],substeps);
  return {confiningStress:conf,parameters:p.parameters,rows:runLabPath(p,targets)};
 });
 const oedometer=[1,2,4].map(OCR=>{
  const p=createOedometerPath(a,100,OCR),targets=segments(100,[200,50,200,400,100],substeps);
  return {initialStress:100,initialOCR:OCR,rows:runLabPath(p,targets)};
 });
 return {version:HS_LAB_VERSION,material:a,substeps,triaxial,oedometer,
  basis:{strengthBenchmark:{confiningStress:100,c:1,phi:35,publishedAxialFailure3D:372.85,analyticalAxialFailure:triaxialParameters(HS_LAB_TRIAL,100).failureAxialStress,matchingStrengthInputs:a.c===1&&a.phi===35,note:'Bentley public verification case; strength only, not a native strain-curve comparison'},RfAndNuUr:'explicit research assumptions in the default study; custom input values retained',oedometer:'vertical stress dependent scalar constrained reload; not full HS cap',source:'https://docs.bentley.com/LiveContent/web/PLAXIS%20Verification%20Cases-v2026/Help/en/5_VerificationCases/topics/Soil-Elastoplastic/Triaxial-test-Hardening-Soil.html'},
  applicability:'Restricted drained effective-stress paths only; no general 3D double-hardening, plastic flow/dilatancy, undrained response, post-failure, FE integration, calibrated site model or certified FS.'};
}
