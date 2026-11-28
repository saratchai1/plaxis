/**
 * Saturated, small-strain, linear Biot benchmark on a 3D mesh. Coordinates
 * [x,y,z] use upward y. Displacement Tet10, excess pore pressure Tet4.
 * Tension-positive stress: sigma = C:eps - alpha*p*I.
 * K u - Q^T p = f, Q u + M p = fluid content, with Q=∫alpha*Np*div Nu.
 * No production drawdown integration. Dense verification solver, not scalable.
 */
import {createTet10System, elevateTet10Mesh, solveTet10System} from './tet10.mjs';
import {trialBiotColumn} from './consolidation-column.mjs';

export const BIOT_TET10_SCHEMA = 's6006-biot-tet10-column/1';
export function trialBiotTet10Column() {
  const {cells, ...input} = trialBiotColumn();
  return {...input, width: 1, length: 1, layers: 16, timeStep: .02};
}

function validate(c) {
  const positive = x => Number.isFinite(x) && x > 0;
  const nonnegative = x => Number.isFinite(x) && x >= 0;
  if (!c || !['height','width','length','E','mobility','timeStep'].every(k => positive(c[k])) ||
      !nonnegative(c.load) || !nonnegative(c.intrinsicStorage) ||
      !nonnegative(c.biot) || c.biot > 1 || (c.biot === 0 && c.intrinsicStorage === 0) ||
      !Number.isFinite(c.nu) || c.nu <= -1 || c.nu >= .499 ||
      !Number.isInteger(c.layers) || c.layers < 2 || c.layers > 36)
    throw Error('Invalid 3D Biot column geometry, material or mesh.');
  if (!Array.isArray(c.times) || c.times[0] !== 0 || c.times.length > 80 ||
      c.times.some((t,i) => !nonnegative(t) || (i && t <= c.times[i-1])) ||
      Math.ceil(c.times.at(-1) / c.timeStep) + c.times.length > 20000)
    throw Error('Invalid 3D Biot column time schedule.');
}

const rows = (n,m=n) => Array.from({length:n}, () => new Float64Array(m));
function dot(a,b) {
  let v=0;
  for (let i=0;i<a.length;i++) v += a[i]*b[i];
  return v;
}
const total = a => a.reduce((s,v) => s+v,0);

// Unpivoted SPD Cholesky with failure on non-positive pivots; K and its
// pressure Schur complement are SPD for the supported benchmark inputs.
function factor(A) {
  const L = rows(A.length);
  for (let i=0;i<L.length;i++) for (let j=0;j<=i;j++) {
    let v=A[i][j];
    for (let k=0;k<j;k++) v-=L[i][k]*L[j][k];
    if (i===j) {
      if (!Number.isFinite(v) || v<=0) throw Error('Non-positive 3D Biot matrix pivot.');
      L[i][i]=Math.sqrt(v);
    } else L[i][j]=v/L[j][j];
  }
  return (b) => {
    const x=Float64Array.from(b);
    for (let i=0;i<L.length;i++) {
      for (let j=0;j<i;j++) x[i]-=L[i][j]*x[j];
      x[i]/=L[i][i];
    }
    for (let i=L.length-1;i>=0;i--) {
      for (let j=i+1;j<L.length;j++) x[i]-=L[j][i]*x[j];
      x[i]/=L[i][i];
    }
    if (!x.every(Number.isFinite)) throw Error('Nonfinite 3D Biot linear solution.');
    return x;
  };
}

function columnMesh(c) {
  const nodes=[], elements=[];
  for (let j=0;j<=c.layers;j++) for (const [x,z] of [[0,0],[c.width,0],[0,c.length],[c.width,c.length]])
    nodes.push([x,j===c.layers ? c.height : c.height*j/c.layers,z]);
  // Six tetrahedra sharing the 000→111 body diagonal per brick.
  const pattern=[[0,1,3,7],[0,1,5,7],[0,2,3,7],[0,2,6,7],[0,4,5,7],[0,4,6,7]];
  for (let j=0;j<c.layers;j++) for (const ids of pattern) elements.push(ids.map(i=>4*j+i));
  const a=4*c.layers;
  const surface=[[a,a+1,a+3],[a,a+2,a+3]].map(nodes=>({nodes,kind:'top'}));
  return elevateTet10Mesh({nodes,elements,surface});
}

export function solveBiotTet10Column(input=trialBiotTet10Column()) {
  validate(input);
  const c=input, mesh=columnMesh(c), area=c.width*c.length;
  const fixedDofs=[];
  mesh.nodes.forEach(([x,y,z], i) => {
    if (x===0 || x===c.width) fixedDofs.push(3*i);
    if (y===0) fixedDofs.push(3*i+1);
    if (z===0 || z===c.length) fixedDofs.push(3*i+2);
  });
  const system=createTet10System(mesh,c,{fixedDofs});
  const n=mesh.cornerNodeCount,d=mesh.nodes.length*3,k=system.freeDofs.length;
  const np=n-4,K=rows(k),Q=rows(n,d),M=rows(n),H=rows(n);
  for (let i=0;i<k;i++) for (let ix=system.rowPtr[i];ix<system.rowPtr[i+1];ix++)
    K[i][system.colIndex[ix]]=system.values[ix];
  for (const tet of system.tetrahedra) for (let a=0;a<4;a++) {
    const p=tet.cornerIds[a];
    for (let b=0;b<4;b++) {
      const r=tet.cornerIds[b];
      M[p][r]+=c.intrinsicStorage*tet.volume*(a===b ? 1/10 : 1/20);
      H[p][r]+=c.mobility*tet.volume*dot(tet.cornerGradients[a],tet.cornerGradients[b]);
    }
    for (const q of tet.quadrature) {
      const w=tet.volume*q.weight*c.biot*q.bary[a];
      for (let i=0;i<10;i++) for (let j=0;j<3;j++) Q[p][3*tet.ids[i]+j]+=w*q.gradients[i][j];
    }
  }

  const f=new Float64Array(d);
  // Exact integral of quadratic triangle shape functions under constant traction:
  // corner integrals are zero; the three edge nodes each carry area/3.
  for (const face of mesh.surface) for (const i of face.quadraticNodes.slice(3)) f[3*i+1]-=c.load*area/6;
  const reduced=a=>Float64Array.from(system.freeDofs,i=>a[i]);
  const solveK=factor(K), qr=Q.map(reduced), uLoad=solveK(reduced(f)), uPressure=qr.map(solveK);
  const S=rows(n);
  for (let i=0;i<n;i++) for (let j=0;j<=i;j++) S[i][j]=S[j][i]=M[i][j]+dot(qr[i],uPressure[j]);

  const displacement=p=>{
    const u=new Float64Array(d);
    for (let i=0;i<k;i++) {
      let v=uLoad[i];
      for (let j=0;j<n;j++) v+=uPressure[j][i]*p[j];
      u[system.freeDofs[i]]=v;
    }
    return u;
  };
  const loadContent=Float64Array.from(qr,row=>dot(row,uLoad));
  const content=p=>Float64Array.from(S,(row,i)=>dot(row,p)+loadContent[i]);
  // Apply the load instantaneously with all boundaries undrained (Δζ=0).
  // The top drain opens immediately afterwards, not during the t=0 solve.
  let p=factor(S)(loadContent.map(v=>-v)), old=content(p), outflow=0, steps=0;
  const initial=total(old),snapshots=[];
  const capture=(time,topOutflowRate,maxFreeFluidResidual)=>{
    const u=displacement(p),coupled=f.slice();
    for (let j=0;j<n;j++) for(let i=0;i<d;i++) coupled[i]+=Q[j][i]*p[j];
    // Check equilibrium again via the existing CSR solver and use its
    // independent elastic internal-force integration to recover reactions.
    const check=solveTet10System(system,coupled,{tolerance:1e-10});
    const support=check.solver.supportReaction;
    const displacementCheck=u.reduce((m,v,i)=>Math.max(m,Math.abs(v-check.displacements[i])),0);
    const integratedContent=total(M.map((row,i)=>dot(row,p)+dot(Q[i],u)));
    const settlement=-mesh.surface.reduce((s,face)=>s+total(face.quadraticNodes.slice(3).map(i=>u[3*i+1]))/6,0);
    if (![integratedContent,outflow,settlement,maxFreeFluidResidual].every(Number.isFinite)) throw Error('Nonfinite 3D Biot benchmark result.');
    snapshots.push({time,pressure:[...p],displacement:[...u],settlement,
      topOutflowRate,outflow:outflow/area,fluidContent:integratedContent/area,
      waterBalanceError:(integratedContent-initial+outflow)/area,maxFreeFluidResidual,
      supportReaction:support,externalForce:[0,-c.load*area,0],displacementCheck});
  };
  capture(0,null,0);
  for (let ix=1;ix<c.times.length;ix++) {
    const span=c.times[ix]-c.times[ix-1], count=Math.ceil(span/c.timeStep), dt=span/count;
    const A=S.slice(0,np).map((r,i)=>Float64Array.from(r.slice(0,np),(v,j)=>v+dt*H[i][j]));
    const solve=factor(A);
    let rate=0, maxResidual=0;
    for (let step=0;step<count;step++) {
      const b=Float64Array.from({length:np},(_,i)=>dot(S[i],p));
      p=new Float64Array(n);p.set(solve(b));
      const next=content(p);
      let drain=0;
      for (let i=0;i<n;i++) {
        const residual=next[i]-old[i]+dt*dot(H[i],p);
        if (i>=np) drain-=residual;
        else maxResidual=Math.max(maxResidual,Math.abs(residual));
      }
      outflow+=drain;
      rate=drain/(area*dt);
      old=next;
      steps++;
    }
    capture(c.times[ix],rate,maxResidual);
  }
  return {schema:BIOT_TET10_SCHEMA,
    units:{time:'day',pressure:'kPa (excess)',displacement:'m (y upward)',settlement:'m (positive down)',outflow:'m³/m²',reaction:'kN'},
    mesh:{nodes:mesh.nodes,elements:mesh.elements,pressureNodes:mesh.nodes.slice(0,n),pressureElements:mesh.cornerElements},
    steps,snapshots,limits:'Confined homogeneous saturated elastic 3D benchmark; not a riverbank model, PLAXIS comparison, or design validation.'};
}
