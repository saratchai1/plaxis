/** Analytical derivative of the existing spectral MC return on smooth branches.
 * This module never chooses an arbitrary derivative on a branch boundary.
 * Input: trial stress (tension positive, kPa); output: dσ/dε for engineering shear.
 */
import { elasticIncrement, eigenSymmetric, returnMC, spectralTensor } from './plastic-material.mjs';

const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const tensor=s=>[[s[0],s[3],s[5]],[s[3],s[1],s[4]],[s[5],s[4],s[2]]];
const asVector=s=>[s[0][0],s[1][1],s[2][2],s[0][1],s[1][2],s[2][0]];
const identity=(i,j)=>Number(i===j);
const sum=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).reduce((a,b)=>a+b,0);

export function mcAlgorithmicTangent(trial,law){
  const ret=returnMC(trial,law), scale=Math.max(1,law.c,law.ft,...Array.from(trial,Math.abs));
  const gapTol=1e-7*scale;
  const elasticColumn=j=>elasticIncrement(Array.from({length:6},(_,i)=>identity(i,j)),law.E,law.nu);
  if(!ret.active){
    if(ret.yieldResidual>=-gapTol)return {available:false,reason:'yield-switch',stress:ret.stress};
    const columns=Array.from({length:6},(_,j)=>elasticColumn(j));
    return {available:true,kind:'elastic',stress:ret.stress,matrix:columns[0].map((_,i)=>columns.map(c=>c[i]))};
  }

  // Spectral values of the compression-positive trial. Since input and output
  // are both sign-reversed relative to principal compression, signs cancel
  // in their derivative.
  const {values:p,vectors:V}=eigenSymmetric(Array.from(trial,x=>-x));
  if(p.some((v,i)=>p.slice(0,i).some(w=>Math.abs(v-w)<=gapTol)))
    return {available:false,reason:'repeated-trial-principal-stress',stress:ret.stress};
  const branch=ret.activeSet, set=law.sets.find(s=>s.ids.length===branch.ids.length&&s.ids.every((v,i)=>v===branch.ids[i]));
  const active=new Set(branch.ids);
  if(!set||branch.multipliers.some(m=>m*law.E<=gapTol)
    ||branch.yieldValues.some((f,i)=>!active.has(i)&&f>=-gapTol))
    return {available:false,reason:'active-set-switch',stress:ret.stress};
  const u=branch.principalStress, m=set.ids.length;
  // On the active set, μ = (A D B)^−1 f and u = p − D B μ.
  const J=Array.from({length:3},(_,i)=>Array.from({length:3},(_,j)=>
    identity(i,j)-sum(m,a=>set.P[a].db[i]*sum(m,b=>set.inv[a][b]*set.P[b].a[j]))));
  const columns=Array.from({length:6},(_,j)=>{
    const S=tensor(elasticColumn(j));
    const local=V.map(v=>V.map(w=>dot(v,S.map(row=>dot(row,w)))));
    const normal=J.map(row=>dot(row,local.map((v,k)=>v[k])));
    // Rotation contributes the spectral divided differences, not just J.
    const diag=tensor(spectralTensor(normal,V));
    for(let a=0;a<3;a++)for(let b=a+1;b<3;b++){
      const ds=local[a][b]*(u[a]-u[b])/(p[a]-p[b]);
      for(let i=0;i<3;i++)for(let k=0;k<3;k++)diag[i][k]+=ds*(V[a][i]*V[b][k]+V[b][i]*V[a][k]);
    }
    return asVector(diag);
  });
  const matrix=columns[0].map((_,i)=>columns.map(c=>c[i]));
  if(!matrix.every(r=>r.every(Number.isFinite)))return {available:false,reason:'nonfinite-tangent',stress:ret.stress};
  return {available:true,kind:'plastic-active-set',activePlanes:[...branch.ids],stress:ret.stress,matrix};
}
