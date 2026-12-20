/** Axisymmetric linear two-node ring elements. Positive radial displacement
 * points outward. Length m, time days, pressure kPa. Equations and limits in
 * docs/TEAMG.md. Solves the symmetric band by LDL^T with a residual check. */
function positive(...a) {
  if (a.some(x=>!Number.isFinite(x)||x<=0)) throw Error('Expected positive finite input');
}
function mesh({inner,outer,elements}) {
  positive(inner,outer);
  if (inner>=outer || !Number.isInteger(elements) || elements<2 || elements>2048)
    throw Error('Invalid annulus mesh');
  return Array.from({length:elements+1},(_,i)=>inner*(outer/inner)**(i/elements));
}
function operator(r, kernel) {
  const diag = new Float64Array(r.length), off = new Float64Array(r.length-1);
  for (let i=0;i<off.length;i++) {
    const h=r[i+1]-r[i], derivative=[-1/h,1/h];
    for (const xi of [-Math.sqrt(1/3),Math.sqrt(1/3)]) {
      const N=[(1-xi)/2,(1+xi)/2], radius=r[i]+N[1]*h;
      const contribution=(j,k)=>Math.PI*h*radius*kernel(N,derivative,radius,j,k);
      diag[i]+=contribution(0,0);
      diag[i+1]+=contribution(1,1);
      off[i]+=contribution(0,1);
    }
  }
  return {diag,off};
}
function multiply({diag,off},u) {
  return diag.map((v,i)=>v*u[i]+(i?off[i-1]*u[i-1]:0)+(i<off.length?off[i]*u[i+1]:0));
}
function solve(A,b) {
  const d=A.diag.slice(), o=A.off, u=b.slice();
  for(let i=1;i<d.length;i++) {
    const l=o[i-1]/d[i-1];
    d[i]-=l*o[i-1];
    u[i]-=l*u[i-1];
  }
  if(!d.every(v=>Number.isFinite(v)&&v>0)) throw Error('Invalid radial pivot');
  for(let i=d.length-1;i>=0;i--) u[i]=(u[i]-(i<o.length?o[i]*u[i+1]:0))/d[i];
  const residual=Math.max(...multiply(A,u).map((v,i)=>Math.abs(v-b[i])))/Math.max(1,...b.map(Math.abs));
  if (!(residual<1e-8)) throw Error('Radial system failed residual audit');
  return {u,residual};
}

export function ring(input) {
  const r=mesh(input), {E,nu,internalPressure,externalPressure}=input;
  positive(E);
  if (![nu,internalPressure,externalPressure].every(Number.isFinite)||nu<=-1||nu>=.499) throw Error('Invalid radial loading/material');
  const G=E/(2*(1+nu)), lambda=2*G*nu/(1-2*nu);
  const K=operator(r,(N,d,x,j,k)=>2*G*(d[j]*d[k]+N[j]*N[k]/x**2)+lambda*(d[j]+N[j]/x)*(d[k]+N[k]/x));
  const f=new Float64Array(r.length);
  f[0]=2*Math.PI*r[0]*internalPressure;
  f[r.length-1]=-2*Math.PI*r.at(-1)*externalPressure;
  const {u,residual}=solve(K,f);
  return {radius_m:r,radialDisplacement_m:Array.from(u),innerDisplacement_m:u[0],residual};
}

export function drain(input) {
  const r=mesh(input), {ch,dt,steps,initialPressure,drainPressure}=input;
  positive(ch,dt);
  if (![initialPressure,drainPressure].every(Number.isFinite) || initialPressure<=drainPressure ||
      !Number.isInteger(steps)||steps<1||steps>1e4) throw Error('Invalid drain conditions');
  const M=operator(r,(N,d,x,j,k)=>N[j]*N[k]);
  const A=operator(r,(N,d,x,j,k)=>N[j]*N[k]+dt*ch*d[j]*d[k]);
  const B={diag:A.diag.slice(1),off:A.off.slice(1)};
  // Shift by the imposed drain pressure. Before t=0+ the annulus is uniform.
  let p=new Float64Array(r.length).fill(initialPressure-drainPressure);
  const total=multiply(M,p).reduce((s,v)=>s+v);
  let residual=0,integratedOutflow=0;
  for (let n=0;n<steps;n++) {
    const b=multiply(M,p);
    const q=solve(B,b.slice(1));
    p[0]=0;
    p.set(q.u,1);
    residual=Math.max(residual,q.residual);
    integratedOutflow+=b[0]-A.off[0]*p[1];
  }
  const remaining=multiply(M,p).reduce((s,v)=>s+v);
  const balance=(total-remaining-integratedOutflow)/total;
  if (!(Math.abs(balance)<1e-8)) throw Error('PVD pressure-integral balance failed');
  return {radius_m:r,time_days:steps*dt,pressure_kPa:Array.from(p,x=>x+drainPressure),
    meanDissipation:1-remaining/total,relativeBalance:balance,residual};
}
