/** Small, left-preconditioned GMRES. The caller still checks the true nonlinear residual. */
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const norm=a=>Math.sqrt(dot(a,a));
export function solveTangentKrylov(apply,rhs,{limit=24,target=.12}={}){
  if(!Number.isInteger(limit)||limit<1||limit>80||!(target>0&&target<1))throw Error('Invalid GMRES controls');
  const beta=norm(rhs);if(!(beta>0&&Number.isFinite(beta)))return null;
  const basis=[Float64Array.from(rhs,x=>x/beta)],cols=[],c=[],s=[],g=new Float64Array(limit+1);
  g[0]=beta;
  for(let j=0;j<limit;j++){
    const v=apply(basis[j]),h=new Float64Array(j+2);
    if(v.length!==rhs.length||!v.every(Number.isFinite))return null;
    const inputNorm=norm(v);
    for(let pass=0;pass<2;pass++)for(let i=0;i<=j;i++){
      const d=dot(v,basis[i]);h[i]+=d;
      for(let k=0;k<v.length;k++)v[k]-=d*basis[i][k];
    }
    h[j+1]=norm(v);
    const breakdown=h[j+1]<=1e-12*Math.max(inputNorm,Number.MIN_VALUE);
    if(!breakdown)basis.push(Float64Array.from(v,x=>x/h[j+1]));
    for(let i=0;i<j;i++){const a=h[i],b=h[i+1];h[i]=c[i]*a+s[i]*b;h[i+1]=-s[i]*a+c[i]*b;}
    const rho=Math.hypot(h[j],h[j+1]);
    if(!(rho>1e-14*Math.max(inputNorm,Number.MIN_VALUE)))break;
    c.push(h[j]/rho);s.push(h[j+1]/rho);h[j]=rho;cols.push(h);
    g[j+1]=-s[j]*g[j];g[j]*=c[j];
    if(Math.abs(g[j+1])<=target*beta||breakdown)break;
  }
  const n=cols.length;
  if(!n||Math.abs(g[n])>.95*beta)return null;
  const x=Float64Array.from(g.subarray(0,n));
  for(let i=n-1;i>=0;i--){for(let j=i+1;j<n;j++)x[i]-=cols[j][i]*x[j];x[i]/=cols[i][i];}
  const correction=Float64Array.from(rhs,(_,k)=>x.reduce((v,w,i)=>v+w*basis[i][k],0));
  return correction.every(Number.isFinite)?correction:null;
}
