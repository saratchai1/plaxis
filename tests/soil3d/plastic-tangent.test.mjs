import test from 'node:test';
import assert from 'node:assert/strict';
import { elasticIncrement, prepareMC, returnMC } from '../../web/soil3d/plastic-material.mjs';
import { mcAlgorithmicTangent } from '../../web/soil3d/plastic-tangent.mjs';
import { solveTangentKrylov } from '../../web/soil3d/tangent-krylov.mjs';

const basic={E:12000,nu:.25,c:20,phi:0,psi:0,ft:0};
const close=(a,b,t=1e-7)=>assert.ok(Math.abs(a-b)<=t*Math.max(1,Math.abs(b)),a+' != '+b);
function compareDirectional(stress, law, dirs){
  const d=mcAlgorithmicTangent(stress,law);assert.ok(d.available,d.reason);
  for(const direction of dirs){
    const delta=elasticIncrement(direction,law.E,law.nu);
    for(const h of [2e-7,1e-7]){
      const a=returnMC(stress.map((v,i)=>v+h*delta[i]),law);
      const b=returnMC(stress.map((v,i)=>v-h*delta[i]),law);
      assert.deepEqual(a.activeSet?.ids,b.activeSet?.ids);
      d.matrix.forEach((row,i)=>close(row.reduce((s,v,j)=>s+v*direction[j],0),(a.stress[i]-b.stress[i])/(2*h),5e-7));
    }
  }
  return d;
}
const axes=Array.from({length:6},(_,i)=>Array.from({length:6},(_,j)=>Number(i===j)));
test('elastic tangent uses engineering shear and matches elastic closed form',()=>{
  const d=mcAlgorithmicTangent([-100,-82,-70,0,0,0],prepareMC(basic));
  assert.equal(d.kind,'elastic');
  close(d.matrix[3][3],4800);close(d.matrix[0][0],14400);close(d.matrix[0][1],4800);
});
test('rotated Tresca plateau: incremental shear tangent vanishes after yield',()=>{
  const d=compareDirectional([-100,-100,-100,45,0,0],prepareMC(basic),[axes[3],[.22,-.19,.3,.6,-.1,.38]]);
  assert.equal(d.kind,'plastic-active-set');
  close(d.stress[3],20);close(d.matrix[3][3],0);
});
test('nonsymmetric tangent of rotated nondilatant/nonassociated response matches six independent perturbations',()=>{
  const d=compareDirectional([-300,-95,-50,8,9,-18],prepareMC({...basic,c:10,phi:30,psi:8}),axes);
  assert.ok(d.matrix.some((r,i)=>r.some((v,j)=>Math.abs(v-d.matrix[j][i])>1)));
});
test('smooth tensile cutoff keeps the capped principal stress constant along the normal',()=>{
  const d=compareDirectional([15,-80,-100,0,0,0],prepareMC({...basic,c:80,phi:10,psi:0,ft:1}),axes);
  close(d.stress[0],1);close(d.matrix[0][0],0);
});
test('guard distinguishes yield switches and repeated principal stresses instead of making up a tangent',()=>{
  const law=prepareMC(basic);
  assert.equal(mcAlgorithmicTangent([-100,-100,-100,20,0,0],law).reason,'yield-switch');
  assert.equal(mcAlgorithmicTangent([10,10,10,0,0,0],law).reason,'repeated-trial-principal-stress');
});
test('Krylov solves a nonsymmetric system and does not invent a correction for zero action',()=>{
  const A=[[4,-1,1],[2,3,0],[-2,1,2]],x=[2,-1,.5];
  const apply=v=>Float64Array.from(A,row=>row.reduce((s,a,i)=>s+a*v[i],0));
  const r=solveTangentKrylov(apply,apply(x),{limit:3,target:1e-10});
  r.forEach((v,i)=>close(v,x[i]));
  assert.equal(solveTangentKrylov(v=>new Float64Array(v.length),Float64Array.of(1,2)),null);
});

test('experimental tangent visibly participates in a real flow-to-plastic solve without changing acceptance tolerance',async()=>{
  const {trialFlowConfig,runSeepage}=await import('../../web/soil3d/seepage-fem.mjs');
  const {coupleSeepage}=await import('../../web/soil3d/drawdown-coupling.mjs');
  const cfg=trialFlowConfig();cfg.finalRiver=cfg.initialRiver-2.2;cfg.mechanical.tol=2e-5;
  const flow=runSeepage(cfg);
  const control=coupleSeepage(cfg,flow);
  const variant=coupleSeepage({...cfg,mechanical:{...cfg.mechanical,useTangent:true}},flow);
  assert.equal(variant.tangentMethod,'smooth-active-set-tangent-gmres');
  assert.equal(control.tangentMethod,'elastic-modified-newton');
  assert.equal(control.status,'complete');assert.equal(variant.status,'complete');
  const logs=variant.steps.flatMap(s=>s.loadLog);
  assert.ok(logs.some(s=>s.tangentSteps>0),'test must exercise tangent, not just elastic fallback');
  assert.ok(logs.filter(s=>s.accepted).every(s=>s.residual<=cfg.mechanical.tol));
  const iterations=r=>r.steps.flatMap(s=>s.loadLog).reduce((sum,s)=>sum+s.iterations,0);
  assert.ok(iterations(variant)<iterations(control));
  const a=control.fields.find(f=>f.time===1),b=variant.fields.find(f=>f.time===1);
  assert.ok(Math.abs(a.maxDisplacement-b.maxDisplacement)<2e-6);
  assert.equal(variant.hydraulicTransferHash,control.hydraulicTransferHash);
  assert.equal(variant.certifiedFS,null);
});
