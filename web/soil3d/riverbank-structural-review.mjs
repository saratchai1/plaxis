/** Independent one-dimensional Euler-Bernoulli structural screening.
 * Positive downward load/displacement, positive rotation dv/dx.
 * kN, m, kN*m². No full RC code design, pile SSI, cracked stiffness,
 * torsion, seismic, load combination generation or project approval.
 */
const finite=Number.isFinite,check=(v,m)=>{if(!v)throw Error(m);},sum=a=>a.reduce((s,v)=>s+v,0);
const missing=(o,keys)=>keys.filter(k=>o?.[k]===undefined||o?.[k]===null);
function solveDense(A,b){
 const n=b.length,scale=A.map((r,i)=>Math.sqrt(r[i]));
 check(scale.every(x=>finite(x)&&x>0),'Unrestrained or singular beam DOF');
 const M=A.map((r,i)=>[...r.map((v,j)=>v/(scale[i]*scale[j])),b[i]/scale[i]]);
 for(let k=0;k<n;k++){
  let p=k;for(let i=k+1;i<n;i++)if(Math.abs(M[i][k])>Math.abs(M[p][k]))p=i;
  check(Math.abs(M[p][k])>1e-12,'Beam mechanism or numerically singular support configuration');
  [M[k],M[p]]=[M[p],M[k]];const d=M[k][k];
  for(let j=k;j<=n;j++)M[k][j]/=d;
  for(let i=0;i<n;i++)if(i!==k){const v=M[i][k];for(let j=k;j<=n;j++)M[i][j]-=v*M[k][j];}
 }
 return M.map((r,i)=>r[n]/scale[i]);
}
function local(L,EI){
 const k=EI/L**3;
 return [[12,6*L,-12,6*L],[6*L,4*L*L,-6*L,2*L*L],[-12,-6*L,12,-6*L],[6*L,2*L*L,-6*L,4*L*L]].map(r=>r.map(v=>v*k));
}
function shape(L,a){const z=a/L;return [1-3*z*z+2*z**3,L*(z-2*z*z+z**3),3*z*z-2*z**3,L*(-z*z+z**3)];}
function matvec(A,x){return A.map(r=>sum(r.map((v,i)=>v*x[i])));}
export function solveBeam({nodes,EI,distributedLoads,pointLoads=[],nodalLoads=[],supports}={}){
 check(Array.isArray(nodes)&&nodes.length>=2&&nodes.length<=60&&nodes.every((v,i)=>finite(v)&&(i===0||v>nodes[i-1])),'Invalid beam stations');
 const n=nodes.length,ns=n-1,d=2*n;
 const mod=finite(EI)?Array(ns).fill(EI):EI;
 check(Array.isArray(mod)&&mod.length===ns&&mod.every(v=>finite(v)&&v>0),'Explicit positive EI required');
 check(Array.isArray(distributedLoads)&&distributedLoads.length===ns&&distributedLoads.every(finite),'Explicit distributed load per span required');
 check(Array.isArray(pointLoads)&&Array.isArray(nodalLoads)&&Array.isArray(supports)&&supports.length>0,'Invalid load/support records');
 const K=Array.from({length:d},()=>Array(d).fill(0)),f=Array(d).fill(0),parts=[],pBy=Array.from({length:ns},()=>[]),nodeLoads=Array(d).fill(0);
 for(const p of pointLoads){
  check(finite(p.x)&&finite(p.load)&&p.x>=nodes[0]&&p.x<=nodes[n-1],'Invalid point load');
  const at=nodes.indexOf(p.x);
  if(at>=0)nodeLoads[2*at]+=p.load;
  else{const e=nodes.findIndex(v=>v>p.x)-1;pBy[e].push({a:p.x-nodes[e],load:p.load});}
 }
 for(const p of nodalLoads){
  check(Number.isInteger(p.node)&&p.node>=0&&p.node<n&&finite(p.force)&&finite(p.moment),'Invalid explicit nodal force/moment');
  nodeLoads[2*p.node]+=p.force;nodeLoads[2*p.node+1]+=p.moment;
 }
 for(let e=0;e<ns;e++){
  const L=nodes[e+1]-nodes[e],q=distributedLoads[e],k=local(L,mod[e]),ids=[2*e,2*e+1,2*e+2,2*e+3],b=[q*L/2,q*L*L/12,q*L/2,-q*L*L/12];
  for(const p of pBy[e])shape(L,p.a).forEach((v,i)=>b[i]+=v*p.load);
  for(let i=0;i<4;i++){f[ids[i]]+=b[i];for(let j=0;j<4;j++)K[ids[i]][ids[j]]+=k[i][j];}
  parts.push({e,L,q,EI:mod[e],k,ids,b,points:pBy[e].sort((a,b)=>a.a-b.a)});
 }
 for(let i=0;i<d;i++)f[i]+=nodeLoads[i];
 const fixed=new Set(),spring=Array(d).fill(0),seen=new Set();
 for(const s of supports){
  check(Number.isInteger(s.node)&&s.node>=0&&s.node<n&&!seen.has(s.node)&&typeof s.verticalFixed==='boolean'&&typeof s.rotationFixed==='boolean','Invalid or duplicate support');
  seen.add(s.node);
  for(const [j,key,k] of [[0,'verticalFixed','verticalSpring'],[1,'rotationFixed','rotationSpring']]){
   const i=2*s.node+j,v=s[k]??0;
   check(finite(v)&&v>=0&&!(s[key]&&v>0),'Invalid spring/fixed support conflict');
   if(s[key])fixed.add(i);else spring[i]=v;
  }
 }
 const A=K.map((r,i)=>r.map((v,j)=>v+(i===j?spring[i]:0))),free=Array.from({length:d},(_,i)=>i).filter(i=>!fixed.has(i)),u=Array(d).fill(0);
 if(free.length){const v=solveDense(free.map(i=>free.map(j=>A[i][j])),free.map(i=>f[i]));free.forEach((i,j)=>u[i]=v[j]);}
 check(u.every(finite),'Nonfinite beam displacement');
 const au=matvec(A,u),ku=matvec(K,u),r=ku.map((v,i)=>v-f[i]),res=Math.hypot(...free.map(i=>au[i]-f[i]))/Math.max(1,Math.hypot(...f));
 const reactions=nodes.map((x,i)=>({node:i,x,verticalForce:r[2*i],moment:r[2*i+1],fixedVertical:fixed.has(2*i),fixedRotation:fixed.has(2*i+1),springVertical:spring[2*i],springRotation:spring[2*i+1]}));
 let applied=0,moment=0,forceScale=0,momentScale=0;
 for(let e=0;e<ns;e++){
  const q=parts[e].q,L=parts[e].L,F=q*L,M=F*(nodes[e]+L/2-nodes[0]);
  applied+=F;moment+=M;forceScale+=Math.abs(F);momentScale+=Math.abs(M);
  for(const p of parts[e].points){const m=p.load*(nodes[e]+p.a-nodes[0]);applied+=p.load;moment+=m;forceScale+=Math.abs(p.load);momentScale+=Math.abs(m);}
 }
 for(let i=0;i<n;i++){const F=nodeLoads[2*i],M=nodeLoads[2*i+1]+F*(nodes[i]-nodes[0]);applied+=F;moment+=M;forceScale+=Math.abs(F);momentScale+=Math.abs(M);}
 for(const v of reactions){const M=v.moment+v.verticalForce*(v.x-nodes[0]);applied+=v.verticalForce;moment+=M;forceScale+=Math.abs(v.verticalForce);momentScale+=Math.abs(M);}
 const forceBalance=Math.abs(applied)/Math.max(1,forceScale),momentBalance=Math.abs(moment)/Math.max(1,momentScale);
 check(res<=1e-8&&forceBalance<=1e-8&&momentBalance<=1e-8,'Beam equilibrium audit failed');
 let maxCompatibility=0;
 const spans=parts.map(p=>{
  const v=p.ids.map(i=>u[i]),end=matvec(p.k,v).map((x,i)=>x-p.b[i]),{L,q,points}=p;
  const M=x=>end[1]-end[0]*x-q*x*x/2-sum(points.map(a=>a.load*Math.max(0,x-a.a)));
  const V=(x,side)=>-end[0]-q*x-sum(points.filter(a=>side==='left'?a.a<x:a.a<=x).map(a=>a.load));
  const def=x=>v[0]+v[1]*x-(end[1]*x*x/2-end[0]*x**3/6-q*x**4/24-sum(points.map(a=>a.load*Math.max(0,x-a.a)**3/6)))/p.EI;
  const theta=x=>v[1]-(end[1]*x-end[0]*x*x/2-q*x**3/6-sum(points.map(a=>a.load*Math.max(0,x-a.a)**2/2)))/p.EI;
  maxCompatibility=Math.max(maxCompatibility,Math.abs(def(L)-v[2]),Math.abs(theta(L)-v[3]));
  const x=[...new Set([0,...points.map(a=>a.a),L])].sort((a,b)=>a-b),critical=[...x];
  for(let j=1;j<x.length;j++){const a=x[j-1],b=x[j],root=q===0?NaN:a+V(a,'right')/q;if(root>a&&root<b)critical.push(root);}
  const stations=critical.sort((a,b)=>a-b).map(x=>({x:nodes[p.e]+x,localX:x,moment:M(x),shearLeft:V(x,'left'),shearRight:V(x,'right')}));
  const curve=Array.from({length:41},(_,i)=>({x:nodes[p.e]+i*L/40,deflection:def(i*L/40),moment:M(i*L/40),shear:V(i*L/40,'right')}));
  return {span:p.e,length:L,EI:p.EI,distributedLoad:q,endForces:end,stations,curve,maxPositiveMoment:Math.max(0,...stations.map(s=>s.moment)),maxNegativeMoment:Math.min(0,...stations.map(s=>s.moment)),maxAbsShear:Math.max(...stations.flatMap(s=>[Math.abs(s.shearLeft),Math.abs(s.shearRight)]))};
 });
 check(maxCompatibility<=1e-7*Math.max(1,...u.map(Math.abs)),'Beam recovery compatibility failed');
 return {nodes,displacement:u,reactions,spans,maxPositiveMoment:Math.max(...spans.map(s=>s.maxPositiveMoment)),maxNegativeMoment:Math.min(...spans.map(s=>s.maxNegativeMoment)),maxAbsShear:Math.max(...spans.map(s=>s.maxAbsShear)),sampledMaxAbsDeflection:Math.max(...spans.flatMap(s=>s.curve.map(v=>Math.abs(v.deflection)))),audit:{relativeResidual:res,forceBalance,momentBalance,maxCompatibility},scope:'Linear beam on specified restraints/springs only. Exact span force extrema for uniform and point loads. Deflection maximum is sampled. No nonlinear SSI or load-combination inference.'};
}
/** Historic section arithmetic for a singly reinforced rectangular
 * section, using explicit strengths, factors and cover. Not current
 * code compliance. Axial force, anchorage, torsion, crack/service and
 * load cases must be checked separately. */
export function sectionScreen(input={}){
 const keys=['b','h','cover','barDiameter','barCount','stirrupDiameter','stirrupLegs','spacing','fc','fy','fyv','Es','phiM','phiV'],m=missing(input,keys);
 if(m.length)return {status:'blocked',missing:m};
 check(keys.every(k=>finite(input[k])&&input[k]>0),'Invalid section input');
 const {b,h,cover,barDiameter:db,barCount:n,stirrupDiameter:ds,stirrupLegs:nv,spacing:s,fc,fy,fyv,Es,phiM,phiV}=input;
 check(Number.isInteger(n)&&Number.isInteger(nv)&&phiM<=.9&&phiV<=1&&fc>=17&&fc<=55,'Section outside supported historical formula range');
 const d=h-cover-ds-db/2,As=n*Math.PI*db**2/4,Av=nv*Math.PI*ds**2/4;
 check(d>0&&d<h,'Invalid effective depth');
 const beta=Math.min(.85,Math.max(.65,(149-fc)/140)),a=As*fy/(.85*fc*b),c=a/beta,eps=.003*(d-c)/c;
 check(c>0&&a<d,'Invalid singly reinforced assumed yield block');
 const yieldVerified=eps>=fy/Es,ductile=eps>=.005,AsMin=Math.max(Math.sqrt(fc)/4,1.4)*b*d/fy,
  AvMin=Math.max(Math.sqrt(fc)/16,.33)*b*s/fyv,Vc=Math.sqrt(fc)*b*d/6000,Vs=Av*fyv*d/(s*1000),
  spacingLimit=Vs>Math.sqrt(fc)*b*d/3000?Math.min(d/4,300):Math.min(d/2,600),
  VsMax=2*Math.sqrt(fc)*b*d/3000,nominalMn=yieldVerified?As*fy*(d-a/2)/1e6:null,rawPhiMn=nominalMn===null?null:phiM*nominalMn;
 const checks={yieldVerified,ductile,minimumFlexure:As>=AsMin,minimumStirrups:Av>=AvMin,spacing:s<=spacingLimit,VsLimit:Vs<=VsMax};
 const usablePhiMn=yieldVerified&&ductile&&checks.minimumFlexure?rawPhiMn:null,
  usablePhiVn=checks.VsLimit?(checks.minimumStirrups&&checks.spacing?phiV*(Vc+Vs):phiV*Vc/2):null;
 return {status:'calculated-screening',d,As,Av,AsMin,AvMin,beta,a,c,eps,checks,nominalMn,rawPhiMn,Vc,Vs,spacingLimit,VsMax,usablePhiMn,usablePhiVn,
  scope:'Historic ACI 318M-02-style section screening with explicit factors; minimum steel exception not applied; shear investigation cap phiVc/2 if stirrup minima/spacing fail. Not current code compliance or an approval.'};
}
export function pileAxialScreen(input={}){
 const keys=['segments','tipArea','unitTipResistance','phiShaft','phiTip','factoredCompressionDemand','factoredDowndrag','basis'],m=missing(input,keys);
 if(m.length)return {status:'blocked',missing:m,scope:'Require independently established shaft/tip resistances, geometry and factored demand'};
 const {segments,tipArea:A,unitTipResistance:qb,phiShaft:ps,phiTip:pt,factoredCompressionDemand:N,factoredDowndrag:D,basis}=input;
 check(Array.isArray(segments)&&segments.length&&segments.every(r=>finite(r.length)&&r.length>0&&finite(r.perimeter)&&r.perimeter>0&&finite(r.unitShaftResistance)&&r.unitShaftResistance>=0)&&[A,qb,ps,pt,N,D].every(finite)&&A>0&&qb>=0&&ps>0&&ps<=1&&pt>0&&pt<=1&&N>=0&&D>=0&&typeof basis==='string'&&basis.length>0,'Invalid pile resistance input');
 const shaft=sum(segments.map(r=>r.length*r.perimeter*r.unitShaftResistance)),tip=A*qb,resistance=ps*shaft+pt*tip,demand=N+D;
 return {status:'calculated-screening',shaft,tip,resistance,demand,margin:resistance-demand,utilization:resistance>0?demand/resistance:null,meetsInputResistance:resistance>=demand,basis,
  scope:'Single-pile axial compression resistance arithmetic only; no group effects, settlement, structural capacity, cyclic/lateral/uplift behavior or scour-adjusted embedment unless supplied. Not a pile design.'};
}
