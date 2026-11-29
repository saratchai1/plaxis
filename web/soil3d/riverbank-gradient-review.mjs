/** Reconstruct hydraulic gradients independently of Darcy flux records
 * using original Tet4 pressure coordinates (Tet10 displacement mesh).
 * Diagnostic only; slope-normal gradient is NOT vertical heave FS. */
import {restoreBankSafety} from './coupled-safety.mjs';
const finite=Number.isFinite,check=(v,m)=>{if(!v)throw Error(m);};
const sub=(a,b)=>a.map((v,i)=>v-b[i]),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],norm=a=>Math.hypot(...a);
export function headGradient(nodes,p,gammaW){
 check(Array.isArray(nodes)&&nodes.length===4&&nodes.every(x=>Array.isArray(x)&&x.length===3&&x.every(finite))&&p.length===4&&Array.from(p).every(finite)&&finite(gammaW)&&gammaW>0,'Invalid linear pressure tet');
 const [o,...v]=nodes,a=sub(v[0],o),b=sub(v[1],o),c=sub(v[2],o),d=dot(a,cross(b,c)),scale=Math.max(norm(a),norm(b),norm(c));
 check(Math.abs(d)>1e-12*scale**3,'Degenerate pressure tet');
 // Differences before division avoid cancellation from elevation datum.
 const h=[1,2,3].map(i=>(p[i]-p[0])/gammaW+(nodes[i][1]-o[1])),g1=cross(b,c),g2=cross(c,a),g3=cross(a,b);
 return [0,1,2].map(i=>(h[0]*g1[i]+h[1]*g2[i]+h[2]*g3[i])/d);
}
export function diagnosePressureMesh({nodes,elements,surface,materialIds,pressure,active,gammaW}){
 check(nodes?.length===pressure?.length&&active?.length===pressure.length&&Array.from(active).every(x=>x===0||x===1)&&elements?.length===materialIds?.length,'Invalid pressure diagnostic topology');
 const rows=elements.map((ids,i)=>{
  check(ids.length===4&&ids.every(x=>Number.isInteger(x)&&x>=0&&x<nodes.length),'Invalid pressure element');
  const p=ids.map(x=>pressure[x]),g=headGradient(ids.map(x=>nodes[x]),p,gammaW);
  return {element:i,materialId:materialIds[i],gradient:g,magnitude:norm(g),upwardGradient:-g[1],fullyNonnegativePressure:p.every(x=>x>=-1e-8),minPressure:Math.min(...p),maxPressure:Math.max(...p)};
 });
 const map=new Map();
 const key=ids=>[...ids].sort((a,b)=>a-b).join(',');
 for(let e=0;e<elements.length;e++)for(let j=0;j<4;j++){
  const ids=elements[e].filter((_,i)=>i!==j),k=key(ids),owners=map.get(k)??[];owners.push({e,opposite:elements[e][j]});map.set(k,owners);
 }
 const faces=[];
 for(const f of surface){
  if(f.kind!=='top')continue;
  const ids=f.nodes,owners=map.get(key(ids));check(owners?.length===1,'Top face is not a unique pressure boundary');
  const {e,opposite}=owners[0],a=nodes[ids[0]],b=nodes[ids[1]],c=nodes[ids[2]],n=cross(sub(b,a),sub(c,a)),length=norm(n);
  check(length>0,'Degenerate exit face');
  const sign=dot(n,sub(nodes[opposite],a))>0?-1:1,normal=n.map(x=>sign*x/length),r=rows[e],activeCount=ids.filter(i=>active[i]).length;
  faces.push({element:e,nodes:ids,center:[0,1,2].map(i=>(a[i]+b[i]+c[i])/3),area:length/2,normal,materialId:r.materialId,activeCount,
    fullyActive:activeCount===3,fullyNonnegativePressure:r.fullyNonnegativePressure,gradient:r.gradient,outwardHeadGradient:-dot(r.gradient,normal),upwardGradient:r.upwardGradient});
 }
 const activeAdjacent=faces.filter(x=>x.activeCount>0),fullyActiveSaturated=faces.filter(x=>x.fullyActive&&x.fullyNonnegativePressure);
 return {elements:rows,topFaces:faces,summary:{elementCount:rows.length,topFaces:faces.length,activeAdjacentFaces:activeAdjacent.length,fullyActiveSaturatedFaces:fullyActiveSaturated.length,
  maxGradient:Math.max(...rows.map(r=>r.magnitude)),maxOutwardHeadGradientAtActiveAdjacent:activeAdjacent.length?Math.max(...activeAdjacent.map(f=>f.outwardHeadGradient)):null,
  maxUpwardGradientAtFullyActiveSaturated:fullyActiveSaturated.length?Math.max(...fullyActiveSaturated.map(f=>f.upwardGradient)):null},
  scope:'Gradient on original geometry, piecewise constant within pressure tetrahedra. Active-node adjacency is not proof of continuous atmospheric discharge over a face. Slope normal gradient is not Darcy flux or vertical piping/heave ratio. No mesh convergence or confirmed exit-column length.'};
}
export function diagnoseAcceptedBank(result){
 const restored=restoreBankSafety(result),m=restored.model,snapshot=result.snapshots.at(-1),mesh=m.mesh;
 return {source:restored.source,...diagnosePressureMesh({nodes:mesh.nodes.slice(0,m.n),elements:mesh.cornerElements,surface:mesh.surface,
  materialIds:mesh.elementMaterialIds,pressure:restored.state.p,active:snapshot.active,gammaW:m.gammaW}),certifiedPipingSafety:null};
}
