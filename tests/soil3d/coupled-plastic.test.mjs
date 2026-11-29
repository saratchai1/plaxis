import test from 'node:test';
import assert from 'node:assert/strict';
import { createUnsaturatedBiot, stepUnsaturatedBiot, unsaturatedEquilibrium, unsaturatedTerms } from '../../web/soil3d/unsaturated-biot.mjs';
import { coupledPlasticLaws, zeroCoupledPlastic, stepCoupledPlastic, stepAtmosphericCoupledPlastic, rebaseCoupledPlastic } from '../../web/soil3d/coupled-plastic.mjs';
import { elevateTet10Mesh, tet10Shape } from '../../web/soil3d/tet10.mjs';
const gamma=9.81,near=(a,b,t=1e-7)=>assert.ok(Math.abs(a-b)<=t,a+' != '+b+' tolerance '+t);
const h={id:'weak',kx:1e-6,ky:3e-7,kz:5e-7,thetaR:.06,thetaS:.4,alpha:.8,n:2,Ss:2e-4,krFloor:1e-7};
function law(p,h){const v=-Math.min(0,p)/gamma,x=h.alpha*v,Se=1/Math.sqrt(1+x*x),pi=p>=0?p:-gamma*Math.asinh(x)/h.alpha,theta=h.thetaR+(h.thetaS-h.thetaR)*Se,kr=Math.max(h.krFloor,Math.sqrt(Se)*(1-x/Math.sqrt(1+x*x))**2);return {Se,pi,theta,kr};}
function cube({elastic=false,alpha=.9,N=2}={}){
 const nodes=[],elements=[],s=N+1;
 for(let y=0;y<=N;y++)for(let z=0;z<=N;z++)for(let x=0;x<=N;x++)nodes.push([x/N,y/N,z/N]);
 const id=(x,y,z)=>s*s*y+s*z+x,pattern=[[0,1,3,7],[0,1,5,7],[0,2,3,7],[0,2,6,7],[0,4,5,7],[0,4,6,7]];
 for(let y=0;y<N;y++)for(let z=0;z<N;z++)for(let x=0;x<N;x++){const b=[];for(let k=0;k<8;k++)b.push(id(x+(k&1),y+((k>>2)&1),z+((k>>1)&1)));for(const p of pattern)elements.push(p.map(i=>b[i]));}
 const mesh=elevateTet10Mesh({nodes,elements,surface:[]}),fixedDofs=[];
 mesh.nodes.forEach(([x,y,z],i)=>{if(x===0)fixedDofs.push(3*i);if(y===0)fixedDofs.push(3*i+1);if(z===0)fixedDofs.push(3*i+2);});
 const hyd=[h,{...h,id:'strong',kx:2e-7,ky:5e-7,kz:1e-7,alpha:1.4,thetaS:.43,Ss:1e-4}];
 const materials=elements.map(e=>{const k=e.reduce((s,i)=>s+nodes[i][1],0)/4>.5?1:0,a=hyd[k];return {id:a.id,E:k?18000:12000,nu:.2,biot:alpha,intrinsicStorage:a.Ss/gamma,mobility:[a.kx,a.ky,a.kz].map(v=>v*86400/gamma),gammaDry:18,gammaSat:20,c:k||elastic?1e5:5,phi:20,psi:20,ft:1e4*(k||elastic?1:0)};});
 const model=createUnsaturatedBiot(mesh,materials,hyd,{fixedDofs,gammaW:gamma});
 return {mesh,materials,hyd,fixedDofs,model,laws:coupledPlasticLaws(model)};
}
test('elastic limit: identical coupled pressure, displacement and fluid exchange as PR30',()=>{
 const {model,mesh,laws}=cube({elastic:true}),p0=Float64Array.from(mesh.nodes.slice(0,model.n),v=>30-gamma*v[1]),f0=Float64Array.from(unsaturatedTerms(model,p0).rhs,v=>-v),zero=zeroCoupledPlastic(model,p0);
 // Compensate the initial effective pore force so that both states start
 // stress free at the same pressure; the subsequent step applies load.
 const old=unsaturatedEquilibrium(model,f0,p0,{referenceU:new Float64Array(model.d)}),prev={...zero,fSat:f0};
 const f=new Float64Array(f0);for(let i=0;i<mesh.nodes.length;i++)if(mesh.nodes[i][1]===1)f[3*i+1]-=.06;
 const bc=Float64Array.from(p0,(v,i)=>mesh.nodes[i][1]===0?v:NaN);
 const a=stepUnsaturatedBiot(model,old,f,bc,{dt:.2,tolerance:1e-8}),b=stepCoupledPlastic(model,prev,f,bc,laws,{dt:.2,mechanicalTolerance:1e-8,fluidTolerance:1e-8});
 b.state.p.forEach((v,i)=>near(v,a.state.p[i],3e-5));b.state.u.forEach((v,i)=>near(v,a.state.u[i],3e-9));near(a.diagnostics.boundaryInflow,b.diagnostics.boundaryInflow,1e-8);
 assert.equal(b.diagnostics.activePoints,0);
});
// Closed-form associated single-plane MC return in fixed principal axes.
// Independent of production eigensolver/active-set enumeration.
function exactStress(m,ep){
 const mu=m.E/(2*(1+m.nu)),lambda=m.E*m.nu/((1+m.nu)*(1-2*m.nu)),div=ep.reduce((a,b)=>a+b,0);
 const trial=ep.map(v=>-2*mu*v-lambda*div),sin=Math.sin(m.phi*Math.PI/180),co=Math.cos(m.phi*Math.PI/180),a=[1-sin,-1-sin,0],f=trial.reduce((s,v,i)=>s+a[i]*v,0)-2*m.c*co;
 if(f<=0)return {stress:trial.map(v=>-v),plastic:[0,0,0],active:false};
 const Da=a.map(v=>2*mu*v+lambda*a.reduce((s,v)=>s+v,0)),mult=f/a.reduce((s,v,i)=>s+v*Da[i],0),returned=trial.map((v,i)=>v-mult*Da[i]);
 assert.ok(returned[0]>=returned[2]&&returned[2]>=returned[1]&&returned[1]>0,'single plane fixture invalid '+returned);
 return {stress:returned.map(v=>-v),plastic:a.map(v=>-mult*v),active:true};
}
test('independent heterogeneous yielded 3D manufactured solution with dilation and unsaturated storage',()=>{
 const {model,mesh,materials,hyd,laws}=cube(),dt=.06,ep=[-.018,.001,-.006],div=ep.reduce((a,b)=>a+b,0),grad=[12,3,-2],p0=-8;
 const pExact=Float64Array.from(mesh.nodes.slice(0,model.n),v=>p0+v.reduce((a,x,j)=>a+x*grad[j],0)),uExact=Float64Array.from(mesh.nodes.flatMap(v=>v.map((x,k)=>x*ep[k]))),f=new Float64Array(model.d),source=new Float64Array(model.n);
 const previous=zeroCoupledPlastic(model,new Float64Array(model.n)),expected=[];
 let expectedStrain=0,expectedPlasticVol=0;
 for(let e=0;e<model.system.tetrahedra.length;e++){
   const t=model.system.tetrahedra[e],m=materials[e],h=hyd.find(v=>v.id===m.id),nodal=t.cornerIds.map(i=>law(pExact[i],h)),kr=nodal.reduce((a,v)=>a+v.kr,0)/4,s=exactStress(m,ep);
   expected.push(s);expectedPlasticVol+=t.volume*s.plastic.reduce((a,b)=>a+b,0);
   for(let a=0;a<4;a++){
     const i=t.cornerIds[a];source[i]+=t.volume*(nodal[a].theta-h.thetaS)/4;
     for(let b=0;b<4;b++)source[i]+=m.intrinsicStorage*t.volume*(a===b?.1:.05)*Math.max(0,pExact[t.cornerIds[b]]);
     source[i]+=dt*t.volume*kr*t.cornerGradients[a].reduce((s,g,j)=>s+g*m.mobility[j]*(grad[j]+(j===1?gamma:0)),0);
   }
   for(const q of t.quadrature){
     const w=t.volume*q.weight,N=tet10Shape(q.bary),pi=q.bary.reduce((a,v,j)=>a+v*nodal[j].pi,0),se=q.bary.reduce((a,v,j)=>a+v*nodal[j].Se,0);
     for(let j=0;j<10;j++)for(let k=0;k<3;k++)f[3*t.ids[j]+k]+=w*q.gradients[j][k]*(s.stress[k]-m.biot*pi)-(k===1?w*N[j]*(m.gammaSat-m.gammaDry)*(1-se):0);
     for(let a=0;a<4;a++){const v=w*q.bary[a]*m.biot*nodal[a].Se*div;source[t.cornerIds[a]]+=v;expectedStrain+=v;}
   }
 }
 assert.ok(expectedPlasticVol>0);const bc=Float64Array.from(pExact,(v,i)=>mesh.nodes[i].some(x=>x===0||x===1)?v:NaN);
 const r=stepCoupledPlastic(model,previous,f,bc,laws,{dt,fluidInput:source,mechanicalTolerance:1e-8,fluidTolerance:1e-8});
 r.state.p.forEach((v,i)=>near(v,pExact[i],1e-4));r.state.u.forEach((v,i)=>near(v,uExact[i],2e-7));
 for(let e=0;e<expected.length;e++)for(let q=0;q<4;q++){
   const k=4*e+q;for(let j=0;j<3;j++){near(r.state.stress[6*k+j],expected[e].stress[j],.005);near(r.state.plastic[6*k+j],expected[e].plastic[j],2e-7);}
 }
 near(r.diagnostics.strainStorageChange,expectedStrain,1e-7);assert.ok(r.diagnostics.activePoints>0);assert.ok(r.diagnostics.krylovSteps>0);
 assert.ok(previous.history.every(v=>v===0));assert.ok(previous.stress.every(v=>v===0));near(r.diagnostics.balance,0,1e-7);
 // The same accepted state with no additional load or time must not count
 // the initial plastic deformation twice. All pressure nodes prescribed.
 const again=stepCoupledPlastic(model,r.state,f,r.state.p,laws,{dt:0,mechanicalTolerance:1e-8,fluidTolerance:1e-8});
 again.state.history.forEach((v,i)=>near(v,r.state.history[i],1e-10));
});
test('hydrostatic, compensated load and zero change do not accumulate plastic history; no atmospheric injection',()=>{
 const {model,mesh,laws}=cube(),p=Float64Array.from(mesh.nodes.slice(0,model.n),v=>gamma*(.5-v[1])),f=Float64Array.from(unsaturatedTerms(model,p).rhs,v=>-v);
 const zero=zeroCoupledPlastic(model,p),old={...zero,fSat:f},b={fixed:Float64Array.from(p,(v,i)=>mesh.nodes[i][1]===0?v:NaN),eligible:Uint8Array.from(mesh.nodes.slice(0,model.n),v=>Number(v[1]===1))};
 const r=stepAtmosphericCoupledPlastic(model,old,f,b,laws,{dt:.1});
 r.state.p.forEach((v,i)=>near(v,p[i],1e-10));assert.ok(r.state.u.every(v=>v===0));assert.ok(r.state.history.every(v=>v===0));near(r.audit.inward,0,1e-12);
 const copy=rebaseCoupledPlastic(model,r.state);assert.ok(copy.history.every(v=>v===0));near(r.diagnostics.balance,0,1e-10);
});
test('failed trial leaves the prior arrays unchanged and invalid state is rejected',()=>{
 const {model,mesh,laws}=cube(),p=new Float64Array(model.n),old=zeroCoupledPlastic(model,p),bc=new Float64Array(model.n),f=new Float64Array(model.d);
 f[model.system.freeDofs[0]]=1e7;
 const before=JSON.stringify({u:Array.from(old.u),p:Array.from(old.p),history:Array.from(old.history),stress:Array.from(old.stress)});
 assert.throws(()=>stepCoupledPlastic(model,old,f,bc,laws,{dt:0,maxIterations:1,krylovLimit:1}));
 assert.equal(JSON.stringify({u:Array.from(old.u),p:Array.from(old.p),history:Array.from(old.history),stress:Array.from(old.stress)}),before);
 assert.throws(()=>stepCoupledPlastic(model,{...old,stress:[]},f,bc,laws,{dt:0}),/Invalid committed/);
});
