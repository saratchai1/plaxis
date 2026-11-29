/** Independent continuum traction patches, no production B^T stress
 * used to create their external loads or analytical expected response.
 */
import {elevateTet10Mesh} from './tet10.mjs';
import {createDoubleHardeningFEM} from './double-hardening-fem.mjs';
import {DOUBLE_HARDENING_TRIAL} from './double-hardening-point.mjs';
const norm=a=>Math.hypot(...a);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const tensor=s=>[[s[0],s[3],s[5]],[s[3],s[1],s[4]],[s[5],s[4],s[2]]];
const I=p=>[p,p,p,0,0,0];
const sum=a=>a.reduce((s,v)=>s+v,0);
export function confinedCube(N=1,support='rollers'){
 if(!Number.isInteger(N)||N<1||N>6||!['rollers','minimal','oedometer'].includes(support))throw Error('Invalid confined cube');
 const nodes=[],elements=[],s=N+1;
 for(let y=0;y<=N;y++)for(let z=0;z<=N;z++)for(let x=0;x<=N;x++)nodes.push([x/N,y/N,z/N]);
 const id=(x,y,z)=>s*s*y+s*z+x,pattern=[[0,1,3,7],[0,1,5,7],[0,2,3,7],[0,2,6,7],[0,4,5,7],[0,4,6,7]],facePattern=[[1,2,3],[0,2,3],[0,1,3],[0,1,2]];
 for(let y=0;y<N;y++)for(let z=0;z<N;z++)for(let x=0;x<N;x++){
  const b=[];for(let k=0;k<8;k++)b.push(id(x+(k&1),y+((k>>2)&1),z+((k>>1)&1)));
  for(const p of pattern)elements.push(p.map(i=>b[i]));
 }
 const faces=new Map();
 for(let e=0;e<elements.length;e++)for(let j=0;j<4;j++){
  const ids=facePattern[j].map(i=>elements[e][i]),key=[...ids].sort((a,b)=>a-b).join(',');
  if(faces.has(key)){faces.get(key).count++;continue;}
  const xyz=ids.map(i=>nodes[i]),normal=cross(sub(xyz[1],xyz[0]),sub(xyz[2],xyz[0]));
  if(dot(normal,sub(nodes[elements[e][j]],xyz[0]))>0)[ids[1],ids[2]]=[ids[2],ids[1]];
  faces.set(key,{nodes:ids,element:e,count:1,kind:'external'});
 }
 const mesh=elevateTet10Mesh({nodes,elements,surface:[...faces.values()].filter(f=>f.count===1)}),fixedDofs=[];
 mesh.nodes.forEach(([x,y,z],i)=>{
  if(support==='minimal'){
   if(x===0&&y===0&&z===0)fixedDofs.push(3*i,3*i+1,3*i+2);
   else if(x===1&&y===0&&z===0)fixedDofs.push(3*i+1,3*i+2);
   else if(x===0&&y===1&&z===0)fixedDofs.push(3*i+2);
  }else{
   if(x===0||(support==='oedometer'&&x===1))fixedDofs.push(3*i);
   if(y===0)fixedDofs.push(3*i+1);
   if(z===0||(support==='oedometer'&&z===1))fixedDofs.push(3*i+2);
  }
 });
 return {mesh,fixedDofs};
}
/** Exact constant traction integration on planar quadratic triangles.
 * Normal traction t=-sigma_compression n. Quadratic corner shape integral
 * is zero, each of the three midside shape integrals is A/3. */
export function cubeTraction(mesh,compressionStress){
 const s=tensor(compressionStress),f=new Float64Array(mesh.nodes.length*3);
 let area=0;
 for(const face of mesh.surface){
  const [a,b,c]=face.nodes.map(i=>mesh.nodes[i]),n=cross(sub(b,a),sub(c,a)),A=norm(n)/2;
  area+=A;
  const t=s.map(row=>-dot(row,n)/(2*A));
  for(const i of face.quadraticNodes.slice(3))for(let j=0;j<3;j++)f[3*i+j]+=A*t[j]/3;
 }
 if(Math.abs(area-6)>1e-10)throw Error('Cube boundary area mismatch');
 return f;
}
export function exactMixedTarget(material,ls=.0017,lc=.0032){
 const {phi,c,Eurref:E,nuUr:nu,initialShearRatio:r0,shearStrainScale:h,capHardening:H,dilationRatio:d}=material;
 if(material.m!==0)throw Error('Closed form requires constant modulus');
 const sin=Math.sin(phi*Math.PI/180),cos=Math.cos(phi*Math.PI/180),M=6*sin/(3-sin),k=6*c*cos/(3-sin),p=120+H*lc,q=(r0+(1-r0)*ls/(h+ls))*(M*p+k),K=E/(3*(1-2*nu)),G=E/(2*(1+nu));
 const v=(p-100)/K+lc-d*ls,e=q/(3*G)+ls;
 return {p,q,stress:[p+2*q/3,p-q/3,p-q/3,0,0,0],strain:[v/3+e,v/3-e/2,v/3-e/2,0,0,0],shearHistory:ls,capHistory:lc};
}
function maxError(a,b){return Math.max(...a.map((v,i)=>Math.abs(v-b[i])));}
export function checkAffine(fem,state,expected){
 let displacementError=0,stressError=0,strainError=0,shearHistoryError=0,capHistoryError=0;
 fem.model.system.mesh.nodes.forEach(([x,y,z],i)=>{
  const e=expected.strain,v=[-e[0]*x-e[3]*y-e[5]*z,-e[1]*y-e[4]*z,-e[2]*z];
  displacementError=Math.max(displacementError,maxError(v,state.u.slice(3*i,3*i+3)));
 });
 for(const p of state.points){
  stressError=Math.max(stressError,maxError(p.stress,expected.stress));strainError=Math.max(strainError,maxError(p.strain,expected.strain));
  shearHistoryError=Math.max(shearHistoryError,Math.abs(p.shearHistory-expected.shearHistory));capHistoryError=Math.max(capHistoryError,Math.abs(p.capHistory-expected.capHistory));
 }
 return {displacementError,stressError,strainError,shearHistoryError,capHistoryError};
}
export function runConfinedPatch(N=1,kind='mixed'){
 const material={...DOUBLE_HARDENING_TRIAL,m:0}, {mesh,fixedDofs}=confinedCube(N),records=mesh.elements.map(()=>({material,initialStress:I(100),capRatio:1.2}));
 const fem=createDoubleHardeningFEM(mesh,records,{fixedDofs}),base=fem.initialize(cubeTraction(mesh,I(100)));
 const K=material.Eurref/(3*(1-2*material.nuUr)),G=material.Eurref/(2*(1+material.nuUr));
 const p=152,lc=(p-120)/material.capHardening,ev=(p-100)/K+lc;
 const expected=kind==='hydrostatic'?{p,q:0,stress:I(p),strain:[ev/3,ev/3,ev/3,0,0,0],shearHistory:0,capHistory:lc}:exactMixedTarget(material);
 const target=cubeTraction(mesh,expected.stress),state=fem.step(base,target),error=checkAffine(fem,state,expected);
 // Reduce both mean and deviatoric stress to enter both yield surfaces.
 // Reducing p at fixed q would instead activate shear plasticity.
 const dp=2,dq=kind==='hydrostatic'?0:5,dStress=[dp+2*dq/3,dp-dq/3,dp-dq/3,0,0,0],
  unloadStress=expected.stress.map((v,i)=>v-dStress[i]),de=[dp/(3*K)+dq/(3*G),dp/(3*K)-dq/(6*G),dp/(3*K)-dq/(6*G),0,0,0];
 const unloadExpected={...expected,p:expected.p-dp,q:expected.q-dq,stress:unloadStress,strain:expected.strain.map((v,i)=>v-de[i])};
 const unload=fem.step(state,cubeTraction(mesh,unloadStress)),unloadError=checkAffine(fem,unload,unloadExpected);
 return {kind,N,mesh:{nodes:mesh.nodes,elements:mesh.elements},sizes:{nodes:mesh.nodes.length,elements:mesh.elements.length,gaussPoints:state.points.length,freeDofs:fem.model.system.freeDofs.length},expected,error,
  initialAudit:base.audit,loaded:{audit:state.audit,diagnostics:state.diagnostics,fields:fem.fields(state)},
  unloaded:{expected:unloadExpected,error:unloadError,audit:unload.audit,diagnostics:unload.diagnostics,fields:fem.fields(unload)}};
}
