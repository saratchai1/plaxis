/** Kinematic applicability screen for the existing *small-strain* solver.
 * This is a research diagnostic, not a code-prescribed acceptance limit.
 * Tet10 has affine displacement gradient on each straight reference element.
 * Its Frobenius norm is convex, so the maximum over the four reference
 * vertices is the exact element supremum (up to arithmetic roundoff).
 * F=I+grad(u), J and the quadratic Green strain term are diagnostic only:
 * the small-strain equilibrium equations are NOT changed.
 */
import {tet10Gradients} from './tet10.mjs';
const finite=Number.isFinite;
const norm=A=>Math.sqrt(A.reduce((s,r)=>s+r.reduce((a,x)=>a+x*x,0),0));
const vertices=Array.from({length:4},(_,i)=>Array.from({length:4},(_,j)=>Number(i===j)));
const centroid=[.25,.25,.25,.25];
const det=A=>A[0][0]*(A[1][1]*A[2][2]-A[1][2]*A[2][1])-A[0][1]*(A[1][0]*A[2][2]-A[1][2]*A[2][0])+A[0][2]*(A[1][0]*A[2][1]-A[1][1]*A[2][0]);
export function kinematicControls({warningGradient=.02,limitGradient=.05}={}){
  if(!finite(warningGradient)||!finite(limitGradient)||warningGradient<=0||warningGradient>=limitGradient||limitGradient>=1)throw Error('Invalid research kinematic limits');
  return {warningGradient,limitGradient};
}
function newMeasure(){return {maxGradient:0,maxSymmetricStrain:0,maxSkewGradient:0,maxSampledQuadraticTerm:0,minSampledJacobian:Infinity,maxSampledJacobian:-Infinity,nonpositiveSampledJacobians:0,peakLocation:null,samples:0};}
function grad(t,g,u){
  const G=Array.from({length:3},()=>[0,0,0]);
  // Remove a rigid translation before the gradient sum.
  for(let i=0;i<10;i++)for(let a=0;a<3;a++){
    const d=u[3*t.ids[i]+a]-u[3*t.ids[0]+a];
    for(let b=0;b<3;b++)G[a][b]+=d*g[i][b];
  }
  return G;
}
function observe(m,G,location){
  const g=norm(G),sym=G.map((r,i)=>r.map((x,j)=>(x+G[j][i])/2)),skew=G.map((r,i)=>r.map((x,j)=>(x-G[j][i])/2));
  const quadratic=G.map((r,i)=>r.map((_,j)=>.5*G.reduce((s,row)=>s+row[i]*row[j],0)));
  const F=G.map((r,i)=>r.map((v,j)=>v+Number(i===j))),J=det(F);
  if(![g,J,norm(sym),norm(skew),norm(quadratic)].every(finite))throw Error('Nonfinite displacement gradient');
  if(g>m.maxGradient){m.maxGradient=g;m.peakLocation=location;}
  m.maxSymmetricStrain=Math.max(m.maxSymmetricStrain,norm(sym));
  m.maxSkewGradient=Math.max(m.maxSkewGradient,norm(skew));
  m.maxSampledQuadraticTerm=Math.max(m.maxSampledQuadraticTerm,norm(quadratic));
  m.minSampledJacobian=Math.min(m.minSampledJacobian,J);
  m.maxSampledJacobian=Math.max(m.maxSampledJacobian,J);
  m.nonpositiveSampledJacobians+=Number(J<=0);m.samples++;
}
function finish(m,c){
  // ||grad u||_2 <= ||grad u||_F. If its global bound is <1, the
  // homotopy I+t*grad u cannot become singular for 0<=t<=1, so det F>0.
  m.positiveJacobianGuaranteedByGradientBound=m.maxGradient<1;
  m.quadraticTermUpperBound=.5*m.maxGradient**2;
  m.status=m.nonpositiveSampledJacobians||m.maxGradient>c.limitGradient?'outside':m.maxGradient>c.warningGradient?'warning':'within';
  return m;
}
/** Both fields use the ORIGINAL straight reference coordinates. Increment
 * means u-u_base, not an exact relative finite-deformation map.
 * Sample J at vertices, four Gauss points and centroid: not an exhaustive
 * determinant search when the gradient bound fails.
 */
export function inspectKinematics(model,u,baselineU,options={}){
  const c=kinematicControls(options),n=model.d,tets=model.system?.tetrahedra,mesh=model.mesh;
  if(!u||u.length!==n||!baselineU||baselineU.length!==n||!Array.from(u).every(finite)||!Array.from(baselineU).every(finite)||!Array.isArray(tets)||!tets.length||!mesh?.nodes)throw Error('Invalid kinematic state');
  const delta=Float64Array.from(u,(v,i)=>v-baselineU[i]),total=newMeasure(),increment=newMeasure(),elementFields=[];
  for(let e=0;e<tets.length;e++){
    const t=tets[e];if(t.ids?.length!==10||t.cornerIds?.length!==4||t.cornerGradients?.length!==4||t.quadrature?.length!==4)throw Error('Invalid straight Tet10 kinematic geometry');
    const a=newMeasure(),b=newMeasure();
    const points=[...vertices.map((L,i)=>({L,kind:'vertex',index:i})),...t.quadrature.map((q,i)=>({L:q.bary,kind:'gauss',index:i})),{L:centroid,kind:'centroid',index:0}];
    for(const q of points){
      const g=tet10Gradients(q.L,t.cornerGradients);
      const xyz=Array.from({length:3},(_,j)=>q.L.reduce((s,v,i)=>s+v*mesh.nodes[t.cornerIds[i]][j],0));
      const location={element:e,kind:q.kind,index:q.index,xyz},G=grad(t,g,u),D=grad(t,g,delta);
      observe(total,G,location);observe(increment,D,location);observe(a,G,location);observe(b,D,location);
    }
    elementFields.push({element:e,totalMaxGradient:a.maxGradient,incrementMaxGradient:b.maxGradient,
      totalMinSampledJacobian:a.minSampledJacobian,incrementMinSampledJacobian:b.minSampledJacobian});
  }
  finish(total,c);finish(increment,c);
  const status=[total.status,increment.status].includes('outside')?'outside':[total.status,increment.status].includes('warning')?'warning':'within';
  return {status,withinScreen:status!=='outside',controls:c,total,increment,
    note:'Research screen only; not a physical failure criterion. Gradient supremum exact for straight quadratic tetrahedra; Jacobians are sampled except when positivity follows from the gradient bound.',
    elementFields};
}
export function summarizeKinematics(result){
  const {elementFields,...summary}=result;return summary;
}
