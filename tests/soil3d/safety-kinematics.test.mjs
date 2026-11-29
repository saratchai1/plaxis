import test from 'node:test';
import assert from 'node:assert/strict';
import {elevateTet10Mesh} from '../../web/soil3d/tet10.mjs';
import {tetraGeometry} from '../../web/soil3d/fem.mjs';
import {TET10_QUADRATURE} from '../../web/soil3d/tet10.mjs';
import {inspectKinematics,kinematicControls} from '../../web/soil3d/safety-kinematics.mjs';
import {createUnsaturatedBiot,unsaturatedTerms} from '../../web/soil3d/unsaturated-biot.mjs';
import {coupledPlasticLaws,zeroCoupledPlastic,stepCoupledPlastic} from '../../web/soil3d/coupled-plastic.mjs';
import {continueCoupledSafety} from '../../web/soil3d/coupled-safety.mjs';
const close=(a,b,t=1e-10)=>assert.ok(Math.abs(a-b)<=t, a+' != '+b+' tol '+t);
function single(){
 const mesh=elevateTet10Mesh({nodes:[[0,0,0],[1,0,0],[0,1,0],[0,0,1]],elements:[[0,1,2,3]],surface:[]});
 const t={ids:mesh.elements[0],cornerIds:mesh.cornerElements[0],cornerGradients:tetraGeometry(mesh.nodes.slice(0,4)).gradients,quadrature:TET10_QUADRATURE};
 return {mesh,d:3*mesh.nodes.length,system:{tetrahedra:[t]}};
}
function field(model,f){return Float64Array.from(model.mesh.nodes.flatMap(f));}
test('rigid translation and reference subtraction do not manufacture strains',()=>{
 const m=single(),u=field(m,()=>[1000,-700,100]),b=field(m,()=>[1,2,3]);
 const r=inspectKinematics(m,u,b);
 close(r.total.maxGradient,0);close(r.increment.maxGradient,0);close(r.total.minSampledJacobian,1);
 assert.equal(r.status,'within');assert.equal(r.total.samples,9);
});
test('affine shear and compression report exact gradient and sampled geometry',()=>{
 const m=single(),zero=new Float64Array(m.d),u=field(m,([x,y,z])=>[.1*y,-.03*y,0]),r=inspectKinematics(m,u,zero);
 close(r.total.maxGradient,Math.hypot(.1,.03));close(r.total.minSampledJacobian,.97);close(r.total.maxSampledJacobian,.97);
 close(r.total.maxSymmetricStrain,Math.sqrt(.03**2+.1**2/2));
 assert.equal(r.total.positiveJacobianGuaranteedByGradientBound,true);
 assert.equal(r.status,'outside');assert.equal(r.withinScreen,false);
 const inverted=inspectKinematics(m,field(m,([x])=>[-1.1*x,0,0]),zero);
 close(inverted.total.minSampledJacobian,-.1);assert.equal(inverted.total.nonpositiveSampledJacobians,9);
 assert.equal(inverted.total.positiveJacobianGuaranteedByGradientBound,false);
});
test('quadratic Tet10 has a corner maximum that four Gauss samples alone can miss',()=>{
 const m=single(),zero=new Float64Array(m.d),r=inspectKinematics(m,field(m,([x])=>[.03*x*x,0,0]),zero);
 close(r.total.maxGradient,.06);close(r.total.maxSampledQuadraticTerm,.5*.06**2);
 assert.equal(r.total.peakLocation.kind,'vertex');assert.equal(r.total.peakLocation.index,1);
 assert.equal(r.status,'outside');
 const w=inspectKinematics(m,field(m,([x])=>[.03*x,0,0]),zero);
 assert.equal(w.status,'warning');assert.equal(w.withinScreen,true);
 assert.throws(()=>kinematicControls({warningGradient:.1,limitGradient:.05}),/Invalid research/);
 assert.throws(()=>inspectKinematics(m,[0],zero),/Invalid kinematic state/);
});
// A separate continuum benchmark, not a manufactured yielding traction
// computed by the return mapping. Uniform uniaxial compression with
// traction-free lateral faces, and only symmetry-compatible normal supports.
// With phi=0, |sigma_ii-sigma_jj| <= 2*c/M everywhere. Virtual work of
// affine admissible x/y stretches imposes mean sigma_xx=0 and sigma_yy=-P.
// Therefore static admissibility requires M <= 2*c/P. Conversely the
// uniform stress field satisfies all tractions and yield for M<=2*c/P.
function compressionFixture(){
 const nodes=[[0,0,0],[1,0,0],[0,1,0],[1,1,0],[0,0,1],[1,0,1],[0,1,1],[1,1,1]];
 const elements=[[0,1,3,7],[0,1,5,7],[0,2,3,7],[0,2,6,7],[0,4,5,7],[0,4,6,7]];
 const mesh=elevateTet10Mesh({nodes,elements,surface:[]}),fixedDofs=[];
 mesh.nodes.forEach(([x,y,z],i)=>{if(x===0)fixedDofs.push(3*i);if(y===0)fixedDofs.push(3*i+1);if(z===0)fixedDofs.push(3*i+2);});
 const gamma=9.81,h={id:'tresca',kx:1e-6,ky:1e-6,kz:1e-6,thetaR:.05,thetaS:.4,alpha:1,n:2,Ss:1e-4,krFloor:1e-7};
 const m={id:h.id,E:10000,nu:.25,biot:1,intrinsicStorage:h.Ss/gamma,mobility:[h.kx,h.ky,h.kz].map(v=>v*86400/gamma),gammaDry:20,gammaSat:20,c:10,phi:0,psi:0,ft:0};
 const model=createUnsaturatedBiot(mesh,elements.map(()=>m),[h],{fixedDofs,gammaW:gamma});
 const p=new Float64Array(model.n),P=12.5,f=new Float64Array(model.d);
 // Uniform -P traction on the actual top quadratic triangular faces.
 // Its exact nodal integral is zero at corners and -P*A/3 at midsides.
 const owners=new Map(),faces=[[0,1,2],[0,1,3],[0,2,3],[1,2,3]];
 for(const ids of elements)for(const face of faces){const v=face.map(i=>ids[i]).sort((a,b)=>a-b),k=v.join(',');owners.set(k,(owners.get(k)??0)+1);}
 const midside=(a,b)=>mesh.nodes.findIndex(v=>v.every((x,k)=>Math.abs(x-(nodes[a][k]+nodes[b][k])/2)<1e-12));
 let area=0;
 for(const [k,count] of owners)if(count===1){
   const v=k.split(',').map(Number);if(!v.every(i=>nodes[i][1]===1))continue;
   const a=nodes[v[0]],b=nodes[v[1]],c=nodes[v[2]],A=.5*Math.abs((b[0]-a[0])*(c[2]-a[2])-(b[2]-a[2])*(c[0]-a[0]));
   area+=A;for(const [i,j] of [[0,1],[1,2],[0,2]])f[3*midside(v[i],v[j])+1]-=P*A/3;
 }
 close(area,1);close(f.reduce((a,b)=>a+b,0),-P);
 const zero=zeroCoupledPlastic(model,p),laws=coupledPlasticLaws(model);
 const r=stepCoupledPlastic(model,zero,f,p,laws,{dt:0,mechanicalTolerance:1e-8});
 const base={...r.state,multiplier:1};
 return {model,base,P,m,exact:2*m.c/P};
}
test('independent unconfined Tresca compression limit lies in numerical continuation interval',()=>{
 const {model,base,P,m,exact}=compressionFixture();
 model.mesh.nodes.forEach(([x,y,z],i)=>{
  close(base.u[3*i],m.nu*P*x/m.E,2e-9);close(base.u[3*i+1],-P*y/m.E,2e-9);close(base.u[3*i+2],m.nu*P*z/m.E,2e-9);
 });
 for(let i=0;i<base.stress.length;i+=6){close(base.stress[i],0,1e-6);close(base.stress[i+1],-P,1e-6);close(base.stress[i+2],0,1e-6);}
 const ans=continueCoupledSafety(model,base,{mode:'frozen-pressure',maxMultiplier:1.7,increment:.1,minIncrement:.025,maxAttempts:15,maxIterations:20,krylovLimit:20});
 close(exact,1.6);close(ans.lastConverged,exact,1e-10);
 assert.ok(ans.firstUnresolved>exact&&ans.firstUnresolved-exact<=.02500001,JSON.stringify(ans.attempts));
 assert.equal(ans.lastWithinKinematicScreen,exact);assert.equal(ans.firstOutsideKinematicScreen,null);assert.equal(ans.certifiedFS,null);
 assert.equal(ans.termination,'numerical stopping interval');
});
test('kinematic stop retains the numerically valid baseline but does not start a strength study outside the selected research limit',()=>{
 const {model,base}=compressionFixture();
 const r=continueCoupledSafety(model,base,{maxMultiplier:1.1,warningGradient:.0005,limitGradient:.001});
 assert.equal(r.termination,'baseline outside kinematic screen');assert.equal(r.lastConverged,1);assert.equal(r.lastWithinKinematicScreen,null);
 assert.equal(r.firstOutsideKinematicScreen,1);assert.equal(r.attempts.length,0);assert.equal(r.lastWithinScreenOutput,null);assert.equal(r.certifiedFS,null);
 const report=continueCoupledSafety(model,base,{maxMultiplier:1.1,warningGradient:.0005,limitGradient:.001,kinematicPolicy:'report'});
 assert.equal(report.lastConverged,1.1);assert.equal(report.firstOutsideKinematicScreen,1);assert.equal(report.lastWithinKinematicScreen,null);
});
