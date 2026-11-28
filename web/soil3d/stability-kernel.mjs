function mcStep(stress, increment, p) {
  const {E,nu,c,phi,psi=phi,ft=0}=p;
  if(!Array.isArray(stress)||stress.length!==3||!Array.isArray(increment)||increment.length!==3||![...stress,...increment,E,nu,c,phi,psi,ft].every(Number.isFinite)||E<=0||nu<=-1||nu>=0.499||c<0||phi<0||phi>=60||psi<0||psi>phi||ft<0) throw Error("Invalid material-point inputs");
  const rad=Math.PI/180,s=Math.sin(phi*rad),d=Math.sin(psi*rad),k=2*c*Math.cos(phi*rad);
  const mu=E/(2*(1+nu)),lam=E*nu/((1+nu)*(1-2*nu));
  const D=v=>v.map(t=>2*mu*t+lam*v.reduce((a,b)=>a+b,0));
  const dot=(a,b)=>a.reduce((v,t,i)=>v+t*b[i],0);
  const trial=stress.map((v,i)=>v+D(increment)[i]);
  const planes=[];
  for(let i=0;i<3;i++)for(let j=0;j<3;j++)if(i!==j){let a=[0,0,0],b=[0,0,0];a[i]=1-s;a[j]=-1-s;b[i]=1-d;b[j]=-1-d;planes.push({a,b,k,id:`MC${i+1}${j+1}`});}
  for(let i=0;i<3;i++){let a=[0,0,0];a[i]=-1;planes.push({a,b:a,k:ft,id:`T${i+1}`});}
  const tol=1e-8*Math.max(1,k,ft,...trial.map(Math.abs));
  const f=(v,q)=>dot(q.a,v)-q.k;
  const yieldMax=v=>Math.max(...planes.map(q=>f(v,q)));
  if(yieldMax(stress)>tol)throw Error("Initial stress is outside the yield surface");
  if(yieldMax(trial)<=tol)return {stress:trial,plastic:[0,0,0],trial,yield:yieldMax(trial),active:[],state:"elastic"};
  function solve(A,b) {
    A=A.map((r,i)=>[...r,b[i]]);
    for(let j=0;j<b.length;j++){let m=j;for(let i=j+1;i<b.length;i++)if(Math.abs(A[i][j])>Math.abs(A[m][j]))m=i;
      if(Math.abs(A[m][j])<E*1e-12)return null;[A[j],A[m]]=[A[m],A[j]];let div=A[j][j];A[j]=A[j].map(v=>v/div);
      for(let i=0;i<b.length;i++)if(i!==j){let f=A[i][j];A[i]=A[i].map((v,k)=>v-f*A[j][k]);}}
    return A.map(r=>r[b.length]);
  }
  const candidates=[];
  function candidate(ids) {
    const Q=ids.map(i=>planes[i]), DB=Q.map(q=>D(q.b));
    const m=solve(Q.map(q=>DB.map(v=>dot(q.a,v))),Q.map(q=>f(trial,q)));
    if(!m||m.some(v=>v< -tol/E))return;
    const plastic=[0,1,2].map(i=>Q.reduce((sum,q,j)=>sum+Math.max(0,m[j])*q.b[i],0));
    const updated=trial.map((v,i)=>v-D(plastic)[i]);
    if(yieldMax(updated)>tol||Q.some(q=>Math.abs(f(updated,q))>tol*4))return;
    if(!candidates.some(x=>Math.hypot(...x.stress.map((v,i)=>v-updated[i]))<=tol*8))candidates.push({stress:updated,plastic,trial,yield:yieldMax(updated),active:Q.map(q=>q.id),state:"plastic"});
  }
  for(let i=0;i<planes.length;i++){candidate([i]);for(let j=i+1;j<planes.length;j++){candidate([i,j]);for(let k=j+1;k<planes.length;k++)candidate([i,j,k]);}}
  if(candidates.length!==1)throw Error(`Return mapping ${candidates.length===0?"has no admissible active set":"is ambiguous"}; reduce strain step or revise parameters`);
  return candidates[0];
}

function bishop(slices) {
  if(!Array.isArray(slices)||slices.length===0)throw Error("Missing slices");
  for(const v of slices)if(![v.b,v.alpha,v.W,v.Pv,v.u,v.c,v.phi,v.drive].every(Number.isFinite)||v.b<=0||Math.abs(v.alpha)>=Math.PI/2||v.W<0||v.Pv<0||v.u<0||v.c<0||v.phi<0||v.phi>=60)throw Error("Invalid slice");
  const drive=slices.reduce((t,v)=>t+v.drive,0);
  if(drive<=1e-8)return {ok:false,reason:"nonpositive driving moment"};
  function calc(F){let sum=0,minNormal=Infinity;
    for(const v of slices){const co=Math.cos(v.alpha),si=Math.sin(v.alpha),ta=Math.tan(v.phi*Math.PI/180),m=co+si*ta/F;
      if(m<=1e-6)return null;
      const numerator=v.c*v.b+(v.W+v.Pv-v.u*v.b)*ta;
      sum+=numerator/m;
      minNormal=Math.min(minNormal,(v.W+v.Pv-v.u*v.b-v.c*v.b*si/(co*F))/m);
    }
    return {next:sum/drive,minNormal};}
  let F=1.5;
  for(let i=0;i<200;i++){
    const a=calc(F);if(!a||!Number.isFinite(a.next)||a.next<=0)return {ok:false,reason:"invalid Bishop iteration"};
    if(Math.abs(a.next-F)<=1e-8*Math.max(1,F)){
      if(a.minNormal< -1e-6)return {ok:false,reason:"tensile base normal; no tension-crack model"};
      return {ok:true,fs:a.next,iterations:i+1,minNormal:a.minNormal,residual:Math.abs(a.next-F),drive};
    }
    F=(F+a.next)/2;
  }
  return {ok:false,reason:"Bishop iteration did not converge"};
}

function makeSlices(p,x1,x2,sag,count=64) {
  const {toe,crest,ratio,base,river,head,q,gw,layers}=p;
  if(![toe,crest,ratio,base,river,head,q,gw,x1,x2,sag].every(Number.isFinite)||crest<=toe||base>=toe||ratio<=0||q<0||gw<=0||river>crest||sag<=0||x2<=x1||!Number.isInteger(count)||count<8||count>1024||!Array.isArray(layers)||!layers.length)throw Error("Invalid section/analysis inputs");
  for(let i=0;i<layers.length;i++){let l=layers[i];if(![l.bottom,l.dry,l.sat,l.c,l.phi].every(Number.isFinite)||l.dry<=0||l.sat<l.dry||l.c<0||l.phi<0||l.phi>=60||!["effective","total"].includes(l.basis)||(l.basis==="total"&&l.phi!==0)||l.bottom>=(i?layers[i-1].bottom:crest))throw Error("Invalid layers");}
  if(layers.at(-1).bottom>base+1e-9)throw Error("Layers do not cover model base");
  const run=(crest-toe)*ratio, ground=x=>toe+Math.max(0,Math.min(crest-toe,x/ratio));
  if(x1< -15||x2>run+25)return null;
  const z1=ground(x1),z2=ground(x2),dx=x2-x1,dz=z2-z1,L=Math.hypot(dx,dz);
  if(sag>=L/2)return null;
  const t=L*L/(8*sag)-sag/2,R=L*L/(8*sag)+sag/2,cx=(x1+x2)/2-t*dz/L,cy=(z1+z2)/2+t*dx/L;
  const bottom=x=>cy-Math.sqrt(Math.max(0,R*R-(x-cx)**2));
  if(cy<Math.max(z1,z2)||Math.abs(bottom(x1)-z1)>1e-6||Math.abs(bottom(x2)-z2)>1e-6||bottom(Math.max(x1,Math.min(x2,cx)))<base)return null;
  for(const x of [0,run])if(x>x1&&x<x2&&bottom(x)>ground(x)+1e-8)return null;
  const breaks=[x1,x2, ...Array.from({length:count-1},(_,i)=>x1+(i+1)*(x2-x1)/count)];
  for(const x of [0,run,(head-toe)*ratio,(river-toe)*ratio])if(x>x1&&x<x2)breaks.push(x);
  for(const l of layers){let z=l.bottom;if(cy>=z&&R*R-(cy-z)**2>=0){let u=Math.sqrt(R*R-(cy-z)**2);for(const x of [cx-u,cx+u])if(x>x1&&x<x2)breaks.push(x);}}
  breaks.sort((a,b)=>a-b);
  const slices=[];
  for(let i=1;i<breaks.length;i++){const a=breaks[i-1],b=breaks[i]-a;if(b<1e-8)continue;const x=a+b/2,z=ground(x),y=bottom(x),alpha=Math.asin((x-cx)/R);
    if(z-y<=0)return null;
    let W=0,top=crest,material=null;
    for(const l of layers){const hi=Math.min(top,z),lo=Math.max(l.bottom,y);if(hi>lo){const wet=Math.max(0,Math.min(hi,head)-lo);W+=b*((hi-lo-wet)*l.dry+wet*l.sat);}
      if(!material&&y>=l.bottom-1e-9)material=l;top=l.bottom;}
    if(!material)return null;
    W+=x>=run?q*b:0;
    const slope=x>0&&x<run?1/ratio:0, Pv=x<run?gw*Math.max(river-z,0)*b:0,Ph=Pv*slope;
    const drive=((x-cx)*(W+Pv)+(z-cy)*Ph)/R;
    slices.push({b,x,z,y,alpha,W,Pv,Ph,u:material.basis==="effective"?gw*Math.max(head-y,0):0,c:material.c,phi:material.phi,drive,basis:material.basis});
  }
  return {x1,x2,sag,cx,cy,R,slices};
}

function searchSlope(p,count=64) {
  const run=(p.crest-p.toe)*p.ratio;
  let best=null,tested=0,valid=0,rejected={};
  function assess(x1,x2,sag) {
    tested++;
    const circle=makeSlices(p,x1,x2,sag,count);
    if(!circle){rejected.geometry=(rejected.geometry||0)+1;return;}
    const r=bishop(circle.slices);
    if(!r.ok){rejected[r.reason]=(rejected[r.reason]||0)+1;return;}
    valid++;if(!best||r.fs<best.fs)best={...circle,...r};
  }
  for(let i=0;i<=12;i++)for(let j=0;j<=10;j++){
    const x1=-8+(run*0.82+8)*i/12,x2=run-4+24*j/10;
    if(x2-x1<5)continue;
    const L=Math.hypot(x2-x1,Math.max(0,Math.min(p.crest-p.toe,x2/p.ratio))-Math.max(0,Math.min(p.crest-p.toe,x1/p.ratio)));
    for(let k=1;k<=10;k++)assess(x1,x2,L*(0.035+0.022*k));
  }
  if(best)for(let pass=0;pass<2;pass++){const seed=best;const step=2/(2**pass);
    for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++)for(let k=-2;k<=2;k++)assess(seed.x1+i*step,seed.x2+j*step,seed.sag+k*step/3);
  }
  let refined=null;if(best){const c=makeSlices(p,best.x1,best.x2,best.sag,Math.min(count*2,1024));if(c)refined=bishop(c.slices);}
  return {best,tested,valid,rejected,refined};
}

function trialProject() {
  return {toe:88,crest:101,ratio:2.5,base:78,river:87.4,head:99.1,q:9.80665,gw:9.81,layers:[
    {name:"Sand fill",bottom:99,dry:18,sat:20,basis:"effective",c:0,phi:32},
    {name:"CL medium",bottom:94,dry:18,sat:20,basis:"total",c:30,phi:0},
    {name:"CL very stiff",bottom:86,dry:19,sat:21,basis:"total",c:90,phi:0},
    {name:"CL hard",bottom:78,dry:20,sat:22,basis:"total",c:500,phi:0}
  ]};
}
export { mcStep, bishop, makeSlices, searchSlope, trialProject };
