/** Mesh-aware localization diagnostics for accepted plastic increments.
 * These are sampled Gauss strain zones, NOT a slip surface or collapse proof.
 * An element is selected if at least one Gauss point exceeds the threshold.
 * Two selected elements are connected only if they share a complete Tet4 face.
 * Report selected quadrature volume and bounding coordinates, not a physical
 * shear-band width. Boundary contact means selected element touches a boundary.
 */
const finite=Number.isFinite;
const faceKey=ids=>[...ids].sort((a,b)=>a-b).join(',');
const F=[[0,1,2],[0,1,3],[0,2,3],[1,2,3]];
const sum=a=>a.reduce((s,v)=>s+v,0);
export function buildLocalizationTopology(model){
  const tets=model.system?.tetrahedra,mesh=model.mesh;
  if(!Array.isArray(tets)||!tets.length||!mesh||!Array.isArray(mesh.nodes)||!Array.isArray(mesh.surface))throw Error('Invalid localization mesh');
  const faces=new Map(),neighbors=tets.map(()=>[]),contacts=tets.map(()=>new Set());
  let domainVolume=0,pointCount=0;
  tets.forEach((t,i)=>{
    if(!Array.isArray(t.cornerIds)||t.cornerIds.length!==4||new Set(t.cornerIds).size!==4||t.cornerIds.some(id=>!Number.isInteger(id)||id<0||id>=mesh.nodes.length)||!finite(t.volume)||t.volume<=0||
      !Array.isArray(t.quadrature)||t.quadrature.length!==4||t.quadrature.some(q=>!finite(q.weight)||q.weight<=0||!Array.isArray(q.point)||q.point.length!==3||!q.point.every(finite))||Math.abs(sum(t.quadrature.map(q=>q.weight))-1)>1e-10)throw Error('Invalid Tet10 localization geometry at '+i);
    domainVolume+=t.volume;pointCount+=4;
    for(const f of F){
      const key=faceKey(f.map(j=>t.cornerIds[j])),owners=faces.get(key)??[];
      owners.push(i);if(owners.length>2)throw Error('Nonmanifold localization face '+key);
      faces.set(key,owners);
    }
  });
  for(const owners of faces.values())if(owners.length===2){
    const [a,b]=owners;neighbors[a].push(b);neighbors[b].push(a);
  }
  const seen=new Set();
  for(const f of mesh.surface){
    if(!Array.isArray(f.nodes)||f.nodes.length!==3||typeof f.kind!=='string'||!f.kind)throw Error('Invalid localization boundary face');
    const k=faceKey(f.nodes),owners=faces.get(k);
    if(!owners||owners.length!==1||seen.has(k))throw Error('Invalid or duplicate exterior localization face '+k);
    seen.add(k);contacts[owners[0]].add(f.kind);
  }
  const ids=mesh.elementMaterialIds??model.materials?.map(m=>m.id)??tets.map(()=>null);
  if(ids.length!==tets.length)throw Error('Localization material mapping mismatch');
  return {tets,neighbors,contacts,materialIds:[...ids],domainVolume,pointCount,exteriorFaces:seen.size,
    unlabelledExteriorFaces:[...faces.values()].filter(a=>a.length===1).length-seen.size};
}
function bounds(points){
  if(!points.length)return null;
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  for(const p of points)for(let j=0;j<3;j++){min[j]=Math.min(min[j],p[j]);max[j]=Math.max(max[j],p[j]);}
  return {min,max,extent:max.map((v,i)=>v-min[i])};
}
/** values are nonnegative scalar plastic strain history differences, in
 * strain units, exactly four values per element in solver quadrature order.
 * Threshold = max(absoluteFloor, relativeFraction * peak). The absolute
 * floor prevents roundoff-level strain from being shown as a mechanism.
 */
export function describeLocalization(topology,values,{fractions=[.1,.25,.5,.75],absoluteFloor=1e-7}={}){
  const {tets,neighbors,contacts,materialIds,pointCount,domainVolume}=topology;
  if(!values||values.length!==pointCount||Array.from(values).some(v=>!finite(v)||v<0)||
    !finite(absoluteFloor)||absoluteFloor<=0||!Array.isArray(fractions)||!fractions.length||fractions.some((v,i)=>!finite(v)||v<=0||v>1||(i>0&&v<=fractions[i-1])))throw Error('Invalid localization field or threshold');
  let peak=0,peakIndex=0;
  for(let i=0;i<values.length;i++)if(values[i]>peak){peak=values[i];peakIndex=i;}
  const peakPoint=peak>0?{element:Math.floor(peakIndex/4),gauss:peakIndex%4,xyz:[...tets[Math.floor(peakIndex/4)].quadrature[peakIndex%4].point]}:null;
  const thresholds=fractions.map(fraction=>{
    const threshold=Math.max(absoluteFloor,fraction*peak),selected=new Uint8Array(tets.length),weights=new Float64Array(tets.length),counts=new Uint8Array(tets.length);
    let sampledVolume=0,selectedElements=0,selectedGauss=0;
    for(let e=0;e<tets.length;e++){
      const t=tets[e];
      for(let q=0;q<4;q++)if(values[4*e+q]>=threshold){
        weights[e]+=t.volume*t.quadrature[q].weight;counts[e]++;
      }
      if(counts[e]){selected[e]=1;selectedElements++;selectedGauss+=counts[e];sampledVolume+=weights[e];}
    }
    const visited=new Uint8Array(tets.length),components=[];
    for(let root=0;root<tets.length;root++)if(selected[root]&&!visited[root]){
      const todo=[root],points=[],elements=[],types=new Set(),material=new Map();visited[root]=1;
      let volume=0,gaussCount=0,componentPeak=0;
      while(todo.length){
        const e=todo.pop(),t=tets[e];elements.push(e);volume+=weights[e];gaussCount+=counts[e];
        for(const v of contacts[e])types.add(v);
        const id=materialIds[e]??'unassigned';material.set(id,(material.get(id)??0)+weights[e]);
        for(let q=0;q<4;q++)if(values[4*e+q]>=threshold){points.push(t.quadrature[q].point);componentPeak=Math.max(componentPeak,values[4*e+q]);}
        for(const n of neighbors[e])if(selected[n]&&!visited[n]){visited[n]=1;todo.push(n);}
      }
      elements.sort((a,b)=>a-b);
      components.push({firstElement:elements[0],elementCount:elements.length,gaussCount,sampledVolume:volume,
        peak:componentPeak,gaussBounds:bounds(points),selectedElementBoundaryKinds:[...types].sort(),
        materialSampledVolumes:[...material].sort((a,b)=>String(a[0]).localeCompare(String(b[0]))).map(([materialId,sampledVolume])=>({materialId,sampledVolume}))});
    }
    components.sort((a,b)=>b.sampledVolume-a.sampledVolume||a.firstElement-b.firstElement);
    const largest=components[0]??null;
    return {fraction,threshold,selectedElements,selectedGauss,sampledVolume,
      sampledDomainFraction:sampledVolume/domainVolume,componentCount:components.length,
      largestSelectedVolumeFraction:largest?largest.sampledVolume/sampledVolume:0,
      largestComponent:largest,otherLargestComponents:components.slice(1,3)};
  });
  return {peak,peakPoint,absoluteFloor,thresholds};
}
/** Difference in accumulated equivalent deviatoric plastic strain (not the
 * norm of net plastic strain tensor). Reject material history reversal. */
export function shearHistoryDifference(state,reference,n){
  if(!state?.shearHistory||!reference?.shearHistory||state.shearHistory.length!==n||reference.shearHistory.length!==n)throw Error('Missing shear history');
  return Float64Array.from(state.shearHistory,(v,i)=>{
    const old=reference.shearHistory[i];
    if(!finite(v)||!finite(old)||old<0||v<0||v<old-1e-12)throw Error('Nonmonotone plastic shear history');
    return Math.max(0,v-old);
  });
}
export function safetyLocalization(topology,state,baseline,previous){
  return {field:'accumulated equivalent deviatoric plastic strain difference',
    connectivity:'selected Tet4 corner-face adjacency; Gauss quadrature volume proxy',
    sinceBaseline:describeLocalization(topology,shearHistoryDifference(state,baseline,topology.pointCount)),
    lastIncrement:describeLocalization(topology,shearHistoryDifference(state,previous,topology.pointCount)),
    certifiedFailureMechanism:false};
}
