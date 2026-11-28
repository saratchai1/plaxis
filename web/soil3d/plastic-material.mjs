/**
 * Independent small-strain spectral Mohr-Coulomb return mapping.
 * Stress [xx,yy,zz,xy,yz,zx], strain engineering shear, tension-positive.
 * Perfect plasticity. All material parameters are effective stress quantities.
 */
const rad=Math.PI/180;
const dot3=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const norm6=v=>Math.sqrt(v[0]**2+v[1]**2+v[2]**2+2*(v[3]**2+v[4]**2+v[5]**2));
const valid6=v=>v&&v.length===6&&Array.from(v).every(Number.isFinite);
export function elasticIncrement(e,E,nu){
  const mu=E/(2*(1+nu)),l=E*nu/((1+nu)*(1-2*nu)),v=l*(e[0]+e[1]+e[2]);
  return [v+2*mu*e[0],v+2*mu*e[1],v+2*mu*e[2],mu*e[3],mu*e[4],mu*e[5]];
}
export function eigenSymmetric(s){
  if(!valid6(s))throw Error('Invalid stress tensor');
  const A=[[s[0],s[3],s[5]],[s[3],s[1],s[4]],[s[5],s[4],s[2]]],V=[[1,0,0],[0,1,0],[0,0,1]],scale=Math.max(1,...Array.from(s,Math.abs));
  for(let n=0;n<32;n++){
    let p=0,q=1;
    if(Math.abs(A[0][2])>Math.abs(A[p][q])){p=0;q=2;}
    if(Math.abs(A[1][2])>Math.abs(A[p][q])){p=1;q=2;}
    if(Math.abs(A[p][q])<=1e-13*scale)break;
    const theta=.5*Math.atan2(2*A[p][q],A[q][q]-A[p][p]),c=Math.cos(theta),d=Math.sin(theta);
    const app=A[p][p],aqq=A[q][q],apq=A[p][q];
    A[p][p]=c*c*app-2*c*d*apq+d*d*aqq;
    A[q][q]=d*d*app+2*c*d*apq+c*c*aqq;A[p][q]=A[q][p]=0;
    for(let k=0;k<3;k++){if(k!==p&&k!==q){let x=A[k][p],y=A[k][q];A[k][p]=A[p][k]=c*x-d*y;A[k][q]=A[q][k]=d*x+c*y;}
      let x=V[k][p],y=V[k][q];V[k][p]=c*x-d*y;V[k][q]=d*x+c*y;}
  }
  const order=[0,1,2].sort((i,j)=>A[j][j]-A[i][i]);
  const values=order.map(i=>A[i][i]),vectors=order.map(i=>V.map(row=>row[i]));
  return {values,vectors};
}
export function spectralTensor(values,vectors){
  const pair=[[0,0],[1,1],[2,2],[0,1],[1,2],[2,0]];
  return pair.map(([i,j])=>values.reduce((v,s,k)=>v+s*vectors[k][i]*vectors[k][j],0));
}
function invert(A){
  const n=A.length,B=A.map((r,i)=>[...r,...Array.from({length:n},(_,j)=>Number(i===j))]);
  const scale=Math.max(1,...A.flat().map(Math.abs));
  for(let k=0;k<n;k++){
    let m=k;for(let i=k+1;i<n;i++)if(Math.abs(B[i][k])>Math.abs(B[m][k]))m=i;
    if(Math.abs(B[m][k])<1e-12*scale)return null;
    [B[k],B[m]]=[B[m],B[k]];let t=B[k][k];B[k]=B[k].map(v=>v/t);
    for(let i=0;i<n;i++)if(i!==k){t=B[i][k];B[i]=B[i].map((v,j)=>v-t*B[k][j]);}
  }
  return B.map(r=>r.slice(n));
}
export function reduceStrength(m,M){
  if(!Number.isFinite(M)||M<1)throw Error('Strength multiplier must be at least one');
  const phi=Math.atan(Math.tan(m.phi*rad)/M)/rad;
  return {...m,c:m.c/M,phi,psi:Math.min(m.psi,phi),ft:m.ft/M};
}
export function prepareMC(m){
  const {E,nu,c,phi,psi,ft}=m;
  if(![E,nu,c,phi,psi,ft].every(Number.isFinite)||E<=0||nu<=-1||nu>=.499||c<0||phi<0||phi>=60||psi<0||psi>phi||ft<0|| (phi>0&&ft>c/Math.tan(phi*rad)+1e-10))throw Error('Invalid effective material; tensile cutoff must not exceed MC apex');
  const mu=E/(2*(1+nu)),l=E*nu/((1+nu)*(1-2*nu)),s=Math.sin(phi*rad),d=Math.sin(psi*rad),k=2*c*Math.cos(phi*rad);
  const planes=[];
  for(let i=0;i<3;i++)for(let j=0;j<3;j++)if(i!==j){let a=[0,0,0],b=[0,0,0];a[i]=1-s;a[j]=-1-s;b[i]=1-d;b[j]=-1-d;planes.push({a,b,k,type:'shear'});}
  for(let i=0;i<3;i++){let a=[0,0,0];a[i]=-1;planes.push({a,b:a,k:ft,type:'tension'});}
  const D=v=>v.map(t=>2*mu*t+l*(v[0]+v[1]+v[2]));
  for(const p of planes)p.db=D(p.b);
  const sets=[];
  function add(ids){const P=ids.map(i=>planes[i]),inv=invert(P.map(p=>P.map(q=>dot3(p.a,q.db))));if(inv)sets.push({ids,P,inv});}
  for(let i=0;i<9;i++){add([i]);for(let j=i+1;j<9;j++){add([i,j]);for(let k=j+1;k<9;k++)add([i,j,k]);}}
  return {E,nu,c,phi,psi,ft,mu,l,planes,sets,associated:Math.abs(phi-psi)<1e-12};
}
export function returnMC(trial,law){
  if(!valid6(trial))throw Error('Invalid elastic trial stress');
  // Yield criterion is compression positive, while the FEM uses tension positive.
  const eig=eigenSymmetric(Array.from(trial,v=>-v)),p=eig.values,planes=law.planes;
  const f=planes.map(q=>dot3(q.a,p)-q.k),tol=1e-9*Math.max(1,...p.map(Math.abs),law.c,law.ft),max=Math.max(...f);
  if(max<=tol)return {stress:Array.from(trial),plastic:[0,0,0,0,0,0],norm:0,shearNorm:0,yieldResidual:max,active:false,tension:false};
  let chosen=null;
  for(const set of law.sets){
    const v=set.ids.map(i=>f[i]),m=set.inv.map(row=>row.reduce((a,b,i)=>a+b*v[i],0));
    if(m.some(x=>x< -tol/law.E))continue;
    const pp=[0,1,2].map(i=>set.P.reduce((a,q,j)=>a+Math.max(0,m[j])*q.b[i],0));
    const u=p.map((x,i)=>x-(2*law.mu*pp[i]+law.l*(pp[0]+pp[1]+pp[2])));
    const fy=planes.map(q=>dot3(q.a,u)-q.k),res=Math.max(...fy);
    if(res>tol*4||set.ids.some(i=>Math.abs(fy[i])>tol*4))continue;
    // A valid associated solution is the unique convex projection. Nonassociated
    // edge/apex ambiguity is rejected rather than selecting an arbitrary root.
    if(chosen&&Math.hypot(...u.map((x,i)=>x-chosen.u[i]))>tol*12)throw Error('Ambiguous nonassociated return at edge/apex');
    if(!chosen)chosen={u,pp,res,ids:set.ids,multipliers:m,yieldValues:fy,tension:set.P.some((q,i)=>q.type==='tension'&&m[i]>tol/law.E)};
    if(law.associated)break;
  }
  if(!chosen)throw Error('No admissible principal-stress return; try smaller increments or associated trial flow');
  const plastic=spectralTensor(chosen.pp.map(v=>-v),eig.vectors),stress=spectralTensor(chosen.u.map(v=>-v),eig.vectors);
  const mean=(plastic[0]+plastic[1]+plastic[2])/3,dev=plastic.map((v,i)=>i<3?v-mean:v);
  return {stress,plastic,norm:norm6(plastic),shearNorm:Math.sqrt(2/3)*norm6(dev),yieldResidual:chosen.res,active:true,tension:chosen.tension,activeSet:{ids:[...chosen.ids],multipliers:chosen.multipliers,yieldValues:chosen.yieldValues,principalStress:chosen.u}};
}
