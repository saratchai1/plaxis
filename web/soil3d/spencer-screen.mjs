/** Circular Spencer-type force/moment equilibrium screening.
 * Uses existing S6006 circle generator, but independent force solution.
 * Same slice geometry/load assumptions as Bishop; not reproduction of
 * original Slope/W. No design approval. Coordinates x right, y up.
 * Unit out-of-plane width, kN/m, kPa, m.
 */
import {bishop,makeSlices,trialProject} from './stability-kernel.mjs';
const finite=Number.isFinite,check=(v,m)=>{if(!v)throw Error(m);};
const sum=a=>a.reduce((s,v)=>s+v,0);
const norm=a=>Math.hypot(...a);
function validate(s){
 check(Array.isArray(s)&&s.length>=2&&s.length<=2048,'At least two valid slices required');
 for(const v of s)check([v.b,v.alpha,v.W,v.Pv,v.Ph,v.u,v.c,v.phi,v.drive].every(finite)&&v.b>0&&Math.abs(v.alpha)<Math.PI/2&&v.W>=0&&v.Pv>=0&&v.Ph>=0&&v.u>=0&&v.c>=0&&v.phi>=0&&v.phi<60,'Invalid Spencer slice');
}
function evaluate(s,F,t,scale){
 if(!finite(F)||F<.05||F>50||!finite(t)||Math.abs(t)>3)return null;
 const rows=[];let delta=0,totalT=0,E=0,minSide=0,minNormal=Infinity;
 for(const v of s){
  const co=Math.cos(v.alpha),si=Math.sin(v.alpha),l=v.b/co,U=v.u*l,V=v.W+v.Pv,phi=Math.tan(v.phi*Math.PI/180),a=co+t*si,b=si-t*co,
    m=a+phi*b/F;
  if(!(m>1e-9))return null;
  const Np=(V+t*v.Ph-U*a-v.c*l*b/F)/m,N=Np+U,T=(v.c*l+Np*phi)/F,
    d=v.Ph-N*si+T*co,Ex=E+d;
  if(![Np,N,T,d,Ex].every(finite))return null;
  const rx=v.Ph-N*si+T*co+E-Ex,ry=-V+N*co+T*si+t*(E-Ex);
  rows.push({N,Np,U,T,sideLeft:E,sideRight:Ex,horizontalResidual:rx,verticalResidual:ry});
  E=Ex;delta+=d;totalT+=T;minSide=Math.min(minSide,E);minNormal=Math.min(minNormal,Np);
 }
 const drive=sum(s.map(v=>v.drive)),residual=[delta/scale,(totalT-drive)/scale];
 return {F,t,rows,residual,drive,totalT,minSide,minNormal};
}
/** Audit the recovered slice-by-slice thrust moment. For geometry from
 * makeSlices, calculate end moment and elevations at internal boundaries.
 * A thrust point outside the mass is flagged (not silently ignored).
 */
function thrustAudit(circle,r){
 if(!circle||!finite(circle.cx)||!finite(circle.cy)||!finite(circle.R))return null;
 let prior=0,maxOutside=0,undefinedPoints=0;
 const points=[],s=circle.slices;
 for(let i=0;i<s.length;i++){
  const v=s[i],a=r.rows[i],x=v.x,y=v.y,z=v.z,co=Math.cos(v.alpha),si=Math.sin(v.alpha);
  const Fx=-a.N*si+a.T*co,Fy=a.N*co+a.T*si;
  // Moment about circle center; side resultant contribution E*(y-cy-t*(x-cx)).
  const m=(x-circle.cx)*(Fy-v.W-v.Pv)-(y-circle.cy)*Fx-(z-circle.cy)*v.Ph;
  const next=prior-m,xb=x+v.b/2;
  if(i<s.length-1){
   const e=a.sideRight;
   if(Math.abs(e)>1e-7){
    const h=circle.cy+r.t*(xb-circle.cx)+next/e;
    const base=circle.cy-Math.sqrt(Math.max(0,circle.R**2-(xb-circle.cx)**2)),
     top=v.z+(s[i+1].z-v.z)*(xb-v.x)/(s[i+1].x-v.x);
    const outside=Math.max(0,base-h,h-top);maxOutside=Math.max(maxOutside,outside);
    points.push({x:xb,y:h,base,top,outside,sideForce:e});
   }else{undefinedPoints++;points.push({x:xb,y:null,sideForce:e,unresolvedMoment:next});}
  }
  prior=next;
 }
 return {endMomentResidual:prior,maxThrustOutside:maxOutside,undefinedPoints,points,
  note:'Thrust-line geometry diagnostic; midpoint loads and interpolated ground. No tension-crack correction.'};
}
export function solveSpencer(slices,{initialFS,initialT,geometry=null}={}){
 validate(slices);
 const drive=sum(slices.map(v=>v.drive)),scale=Math.max(1,sum(slices.map(v=>v.W+v.Pv+v.Ph+v.u*v.b+v.c*v.b)));
 if(drive<=1e-8)return {ok:false,reason:'nonpositive driving moment'};
 const b=bishop(slices),F0=initialFS??(b.ok?b.fs:1.5);
 let best=null,attempts=0;
 for(const start of [[F0,initialT??.2],[F0,0],[F0,.6],[Math.max(.1,F0*.8),-.3],[Math.min(40,F0*1.2),1]]){
  let x=start.slice(),r=evaluate(slices,...x,scale);if(!r)continue;
  for(let j=0;j<60;j++){
   attempts++;
   if(norm(r.residual)<1e-10){
    const maxSliceResidual=Math.max(...r.rows.map(v=>Math.hypot(v.horizontalResidual,v.verticalResidual)))/scale;
    if(r.minNormal< -1e-8*scale||r.minSide< -1e-8*scale||r.rows.some(v=>v.T< -1e-8*scale))break;
    const result={ok:true,fs:r.F,thetaDegrees:Math.atan(r.t)*180/Math.PI,tanTheta:r.t,forceResidual:Math.abs(r.residual[0]),momentResidual:Math.abs(r.residual[1]),maxSliceResidual,
      minEffectiveNormal:r.minNormal,minIntersliceHorizontal:r.minSide,drive:r.drive,totalResistingShear:r.totalT,iterations:attempts,rows:r.rows};
    result.thrust=thrustAudit(geometry,r);
    if(!best||result.fs<best.fs)best=result;
    break;
   }
   const h=[1e-5*Math.max(1,Math.abs(x[0])),1e-5*Math.max(1,Math.abs(x[1]))],J=[[],[]];
   let bad=false;
   for(let k=0;k<2;k++){
    const plus=x.slice(),minus=x.slice();plus[k]+=h[k];minus[k]-=h[k];
    const a=evaluate(slices,...plus,scale),c=evaluate(slices,...minus,scale);if(!a||!c){bad=true;break;}
    for(let i=0;i<2;i++)J[i][k]=(a.residual[i]-c.residual[i])/(2*h[k]);
   }
   if(bad)break;const det=J[0][0]*J[1][1]-J[0][1]*J[1][0];if(Math.abs(det)<1e-14)break;
   const dx=[(-r.residual[0]*J[1][1]+r.residual[1]*J[0][1])/det,(-J[0][0]*r.residual[1]+J[1][0]*r.residual[0])/det];
   let next=null;
   for(let k=0;k<18;k++){const a=2**(-k),y=x.map((v,i)=>v+a*dx[i]),v=evaluate(slices,...y,scale);if(v&&norm(v.residual)<norm(r.residual)*(1-1e-4*a)){next=v;x=y;break;}}
   if(!next)break;r=next;
  }
  if(best)break; // no general root-uniqueness guarantee
 }
 return best??{ok:false,reason:'unresolved or tensile base/interslice force',iterations:attempts};
}
export function searchSpencer(p=trialProject(),{count=64}={}){
 check(Number.isInteger(count)&&count>=16&&count<=512,'Invalid slice count');
 const run=(p.crest-p.toe)*p.ratio;let tested=0,valid=0,best=null,bestThrust=null;const rejected={};
 function assess(x1,x2,sag){
  tested++;const circle=makeSlices(p,x1,x2,sag,count);
  if(!circle){rejected.geometry=(rejected.geometry??0)+1;return;}
  const r=solveSpencer(circle.slices,{geometry:circle});
  if(!r.ok){rejected[r.reason]=(rejected[r.reason]??0)+1;return;}
  valid++;const candidate={...circle,...r,bishop:bishop(circle.slices)};
  if(!best||r.fs<best.fs)best=candidate;
  if(r.thrust&&r.thrust.maxThrustOutside<=.01&&r.thrust.undefinedPoints===0&&(!bestThrust||r.fs<bestThrust.fs))bestThrust=candidate;
 }
 for(let i=0;i<=12;i++)for(let j=0;j<=10;j++){
  const x1=-8+(run*.82+8)*i/12,x2=run-4+24*j/10;if(x2-x1<5)continue;
  const g=x=>Math.max(0,Math.min(p.crest-p.toe,x/p.ratio)),L=Math.hypot(x2-x1,g(x2)-g(x1));
  for(let k=1;k<=10;k++)assess(x1,x2,L*(.035+.022*k));
 }
 if(best)for(let pass=0;pass<2;pass++){
  const seed=best,step=2/(2**pass);
  for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++)for(let k=-2;k<=2;k++)assess(seed.x1+i*step,seed.x2+j*step,seed.sag+k*step/3);
 }
 let refined=null;
 if(best){const c=makeSlices(p,best.x1,best.x2,best.sag,count*2);if(c)refined=solveSpencer(c.slices,{geometry:c,initialFS:best.fs,initialT:best.tanTheta});}
 return {tested,valid,rejected,best,bestThrust,refined,scope:'Finite circular search; prescribed hydrostatic heads, simplified layers; not certified global FS or original Slope/W reproduction.'};
}
