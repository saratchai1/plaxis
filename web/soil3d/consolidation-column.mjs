/**
 * Saturated, laterally confined 1-D linear Biot column. z is depth down (m);
 * pressure/load/moduli in kPa; time days; alpha dimensionless.
 * Mechanics is exactly eliminated: compressive strain=(q-alpha p)/M.
 * Storage is S p-alpha*strain, so its pressure derivative is S+alpha²/M.
 * Cell-centred finite volume with backward Euler, drained top and sealed base.
 */
const positive=v=>Number.isFinite(v)&&v>0;
const nonnegative=v=>Number.isFinite(v)&&v>=0;
export const COLUMN_SCHEMA='s6006-biot-column/1';

export function trialBiotColumn(){
  return {height:4,E:20000,nu:.3,biot:.9,intrinsicStorage:2e-5,
    mobility:1.2e-4,load:20,cells:80,timeStep:.02,times:[0,.25,1,4,15,45]};
}

function parameters(input){
  const c=input??{}, numeric=['height','E','mobility','timeStep'];
  if(!numeric.every(k=>positive(c[k]))||!nonnegative(c.intrinsicStorage)||!nonnegative(c.load)||
    !Number.isFinite(c.nu)||c.nu<=-1||c.nu>=.499||!nonnegative(c.biot)||c.biot>1||
    !Number.isInteger(c.cells)||c.cells<2||c.cells>2000)throw Error('Invalid Biot column geometry, material or discretization');
  if(!Array.isArray(c.times)||!c.times.length||c.times.length>1000||c.times[0]!==0||
    c.times.some((t,i)=>!nonnegative(t)||(i>0&&t<=c.times[i-1])))throw Error('Snapshot times must start at zero and increase strictly');
  if(Math.ceil(c.times.at(-1)/c.timeStep)+c.times.length>200000||c.cells*(Math.ceil(c.times.at(-1)/c.timeStep)+c.times.length)>2e7)
    throw Error('Column time/grid limit exceeded');
  const M=c.E*(1-c.nu)/((1+c.nu)*(1-2*c.nu)),S=c.intrinsicStorage+c.biot**2/M,C=c.mobility/S;
  if(!positive(M)||!positive(S)||!positive(C))throw Error('Invalid constrained modulus or effective storage');
  const p0=c.biot*c.load/(M*S);
  if(!nonnegative(p0))throw Error('Invalid undrained pressure');
  return {M,S,C,p0};
}
const sum=v=>v.reduce((s,x)=>s+x,0);

// Solve a single implicit cell balance. Top has distance dz/2 to the
// zero-pressure boundary; bottom outward flux is exactly zero.
function step(before, dt, dz, S, mobility){
  const n=before.length,r=dt*mobility/(S*dz*dz);
  if(!nonnegative(r))throw Error('Invalid implicit flow coefficient');
  const upper=new Float64Array(n), c=new Float64Array(n);
  for(let i=0;i<n;i++){
    const diag=1+(i===0?3:i===n-1?1:2)*r, pivot=diag+(i?r*upper[i-1]:0);
    if(!positive(pivot))throw Error('Invalid consolidation matrix pivot');
    upper[i]=i===n-1?0:-r/pivot;
    c[i]=(before[i]+(i?r*c[i-1]:0))/pivot;
  }
  for(let i=n-2;i>=0;i--)c[i]-=upper[i]*c[i+1];
  return c;
}

export function solveBiotColumn(input=trialBiotColumn()){
  const {M,S,C,p0}=parameters(input),{height,cells,load,mobility,biot}=input,dz=height/cells;
  const depth=Array.from({length:cells},(_,i)=>(i+.5)*dz);
  let p=new Float64Array(cells).fill(p0),t=0,outflow=0,steps=0;
  const initialStorage=S*height*p0;
  const capture=()=>{const fluidStorage=S*dz*sum(p)-biot*load*height/M;
    return {time:t,pressure:Array.from(p),settlement:dz*sum(p.map(v=>(load-biot*v)/M)),
      topOutflowRate:t>0?2*mobility*p[0]/dz:null,outflow,fluidStorage,waterBalanceError:S*dz*sum(p)-initialStorage+outflow};
  };
  const snapshots=[capture()];
  for(const target of input.times.slice(1)){
    while(t<target){
      const dt=Math.min(input.timeStep,target-t);
      if(!(dt>0)||t+dt===t||++steps>200000)throw Error('Unresolvable consolidation timestep');
      p=step(p,dt,dz,S,mobility);outflow+=dt*2*mobility*p[0]/dz;
      if(!p.every(nonnegative)||!Number.isFinite(outflow))throw Error('Nonphysical or nonfinite consolidation state');
      t=dt===target-t?target:t+dt;
    }
    snapshots.push(capture());
  }
  return {schema:COLUMN_SCHEMA,units:{pressure:'kPa',settlement:'m (positive down)',time:'day',outflow:'m³/m²'},
    constrainedModulus:M,effectiveStorage:S,consolidationCoefficient:C,initialPressure:p0,drainedSettlement:height*load/M,depth,steps,snapshots,
    limits:'Homogeneous saturated confined 1D verification benchmark, not a 3D site model or design validation.'};
}

/** Independent constant-load Fourier reference, not used by the solver. */
export function biotColumnReference(input, depth, time,{terms=200}={}){
  const {M,C,p0}=parameters(input),{height:L,biot,load}=input;
  if(!nonnegative(depth)||depth>L||!nonnegative(time)||!Number.isInteger(terms)||terms<1||terms>10000)throw Error('Invalid analytical coordinates');
  if(!time)return {pressure:depth===0?0:p0,settlement:L*(load-biot*p0)/M};
  let pressure=0, integral=0;
  for(let i=0;i<terms;i++){
    const k=(i+.5)*Math.PI/L,B=2*p0/(L*k)*Math.exp(-k*k*C*time);
    pressure+=B*Math.sin(k*depth);
    integral+=B/k;
  }
  return {pressure,settlement:(L*load-biot*integral)/M};
}
