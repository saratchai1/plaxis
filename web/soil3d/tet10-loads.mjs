/** Consistent quadratic Tet10 loads. Geometry is affine (midsides at midpoints).
 * Soil uses total unsaturated/saturated weight, +∫grad(N) p, and external -p n.
 * Clipped volume quadrature is exact to degree two; surface quadrature degree five.
 */
import { tetraGeometry } from './fem.mjs';
import { tet10Shape, tet10Gradients, TET10_QUADRATURE } from './tet10.mjs';

const EPS = 1e-10;
const EDGES4 = [[0,1],[0,2],[0,3],[1,2],[1,3],[2,3]];
const FACES4 = [[1,2,3],[0,3,2],[0,1,3],[0,2,1]];
const TRI_QUADRATURE = [
  { bary: [1/3,1/3,1/3], weight: 0.225 },
  ...[[0.059715871789770,0.470142064105115,0.470142064105115],[0.470142064105115,0.059715871789770,0.470142064105115],[0.470142064105115,0.470142064105115,0.059715871789770]].map(bary=>({bary,weight:0.132394152788506})),
  ...[[0.797426985353087,0.101286507323456,0.101286507323456],[0.101286507323456,0.797426985353087,0.101286507323456],[0.101286507323456,0.101286507323456,0.797426985353087]].map(bary=>({bary,weight:0.125939180544827})),
];
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const length=v=>Math.hypot(...v);
const interpolate=(a,b,t)=>({p:a.p.map((v,i)=>v+t*(b.p[i]-v)),n:a.n.map((v,i)=>v+t*(b.n[i]-v))});
const blend=(vertices,weights)=>({p:[0,1,2].map(j=>weights.reduce((s,w,i)=>s+w*vertices[i].p[j],0)),n:vertices[0].n.map((_,j)=>weights.reduce((s,w,i)=>s+w*vertices[i].n[j],0))});
const finite=(v,name)=>{if(typeof v!=='number'||!Number.isFinite(v))throw new Error(`${name} must be finite.`);return v;};

function clean(vertices) {
  const result=[];
  for(const v of vertices)if(!result.length||length(sub(v.p,result.at(-1).p))>EPS)result.push(v);
  if(result.length>1&&length(sub(result[0].p,result.at(-1).p))<=EPS)result.pop();
  return result;
}

/** Keep one physical half-space, carrying parent barycentric coordinates. */
function clip(vertices,axis,level,greater=false) {
  if(vertices.length<3)return [];
  const output=[],side=v=>(greater?level-v.p[axis]:v.p[axis]-level);
  for(let i=0;i<vertices.length;i++){
    const a=vertices[i],b=vertices[(i+1)%vertices.length],da=side(a),db=side(b);
    const ia=da<=EPS,ib=db<=EPS;
    if(ia)output.push(a);
    if(ia!==ib){const denominator=da-db;if(Math.abs(denominator)>Number.EPSILON)output.push(interpolate(a,b,da/denominator));}
  }
  return clean(output);
}

function wetSubTetrahedra(points,head) {
  const vertices=points.map((p,i)=>({p,n:[0,1,2,3].map(j=>Number(i===j))}));
  const ys=points.map(p=>p[1]);
  if(head<=Math.min(...ys))return [];
  if(head>=Math.max(...ys))return [vertices];
  const faces=FACES4.map(ids=>clip(ids.map(i=>vertices[i]),1,head)).filter(f=>f.length>=3);
  const cap=[];
  const addUnique=(list,v)=>{if(!list.some(w=>length(sub(w.p,v.p))<=EPS))list.push(v);};
  for(const [i,j]of EDGES4){
    const a=vertices[i],b=vertices[j],da=a.p[1]-head,db=b.p[1]-head;
    if(Math.abs(da)<=EPS)addUnique(cap,a);
    if(Math.abs(db)<=EPS)addUnique(cap,b);
    if(da*db<0)addUnique(cap,interpolate(a,b,da/(da-db)));
  }
  if(cap.length>=3){
    const center=[0,2].map(j=>cap.reduce((s,v)=>s+v.p[j],0)/cap.length);
    cap.sort((a,b)=>Math.atan2(a.p[2]-center[1],a.p[0]-center[0])-Math.atan2(b.p[2]-center[1],b.p[0]-center[0]));
    faces.push(cap);
  }
  const all=[];for(const f of faces)for(const v of f)addUnique(all,v);
  if(all.length<4)return [];
  const center=blend(all,all.map(()=>1/all.length)),tets=[];
  for(const face of faces)for(let i=1;i<face.length-1;i++){
    const tet=[center,face[0],face[i],face[i+1]];
    const v=Math.abs(dot(sub(tet[1].p,center.p),cross(sub(tet[2].p,center.p),sub(tet[3].p,center.p))))/6;
    if(v>1e-18)tets.push(tet);
  }
  return tets;
}

/** Exact clipped ∫Ni and ∫grad(Ni)*(head-y) for an affine quadratic tetrahedron. */
export function tet10WetIntegrals(points,head,cornerGradients=null) {
  finite(head,'groundwater head');
  const geometry=tetraGeometry(points),gradients=cornerGradients||geometry.gradients;
  const shapeIntegrals=Array(10).fill(0),pressureGradientIntegrals=Array.from({length:10},()=>[0,0,0]);
  let volume=0,headIntegral=0;
  for(const subTet of wetSubTetrahedra(points,head)){
    const v=Math.abs(dot(sub(subTet[1].p,subTet[0].p),cross(sub(subTet[2].p,subTet[0].p),sub(subTet[3].p,subTet[0].p))))/6;
    volume+=v;
    for(const q of TET10_QUADRATURE){
      const point=blend(subTet,q.bary),weight=v*q.weight,N=tet10Shape(point.n),B=tet10Gradients(point.n,gradients),h=Math.max(0,head-point.p[1]);
      headIntegral+=weight*h;
      for(let i=0;i<10;i++){
        shapeIntegrals[i]+=weight*N[i];
        for(let a=0;a<3;a++)pressureGradientIntegrals[i][a]+=weight*B[i][a]*h;
      }
    }
  }
  if(volume>geometry.volume*(1+1e-8)||volume<0||!Number.isFinite(headIntegral))throw new Error('Invalid clipped quadratic volume.');
  return {volume,headIntegral,shapeIntegrals,pressureGradientIntegrals};
}

function triGeometry(points){const v=cross(sub(points[1],points[0]),sub(points[2],points[0])),n=length(v);return {area:n/2,normal:v.map(x=>x/n)};}
const triShape=L=>[L[0]*(2*L[0]-1),L[1]*(2*L[1]-1),L[2]*(2*L[2]-1),4*L[0]*L[1],4*L[1]*L[2],4*L[2]*L[0]];
function integrateTrianglePolygon(polygon,callback){
  for(let i=1;i<polygon.length-1;i++){
    const vertices=[polygon[0],polygon[i],polygon[i+1]],geometry=triGeometry(vertices.map(v=>v.p));
    if(!(geometry.area>1e-16))continue;
    for(const q of TRI_QUADRATURE){const point=blend(vertices,q.bary);callback(point.p,triShape(point.n),geometry.area*q.weight,geometry.normal);}
  }
}

/** Full nodal force vector, consistent with 10-node volume / 6-node faces. */
export function assembleTet10Forces(project,mesh,{riverLevel,groundwaterLevel,includeSurcharge=true},tetrahedra=null){
  finite(riverLevel,'riverLevel');finite(groundwaterLevel,'groundwaterLevel');
  const gammaW=finite(project.water.gammaW,'gammaW'),g=project.geometry,load=project.loads;
  for(const key of ['surcharge','surchargeWidth','surchargeOffset','surchargeLength','rockUnitWeight'])finite(load[key],`loads.${key}`);
  finite(g.rockThickness,'rockThickness');
  if(!(gammaW>0&&g.rockThickness>=0))throw new Error('Invalid water/rock properties.');
  const lookup=new Map((project.materials||[]).map(m=>[m.id,m]));
  const tets=tetrahedra||mesh.elements.map((ids,e)=>{
    const cornerIds=ids.slice(0,4),geometry=tetraGeometry(cornerIds.map(n=>mesh.nodes[n]));
    return {ids,cornerIds,volume:geometry.volume,cornerGradients:geometry.gradients,material:lookup.get(mesh.elementMaterialIds?.[e])||project.material};
  });
  const forces=new Float64Array(mesh.nodes.length*3);
  for(const tet of tets){
    const material=tet.material||project.material;
    if(tet.ids.length!==10)throw new Error('Quadratic load integration requires ten node IDs.');
    const dry=finite(material?.gammaDry,'gammaDry'),sat=finite(material?.gammaSat,'gammaSat');
    if(!(dry>=0&&sat>=dry))throw new Error('Invalid total unit weights.');
    const cornerIds=tet.cornerIds||tet.ids.slice(0,4),wet=tet10WetIntegrals(cornerIds.map(n=>mesh.nodes[n]),groundwaterLevel,tet.cornerGradients);
    for(let i=0;i<10;i++){
      // Consistent Tet10 loads have negative corner weights; do not lump them.
      const fullShape=tet.volume*(i<4?-1/20:1/5),offset=3*tet.ids[i];
      forces[offset+1]-=dry*fullShape+(sat-dry)*wet.shapeIntegrals[i];
      for(let a=0;a<3;a++)forces[offset+a]+=gammaW*wet.pressureGradientIntegrals[i][a];
    }
  }
  const run=(g.crestElevation-g.toeElevation)*g.slopeHV;
  const patch={x0:run+load.surchargeOffset,x1:run+load.surchargeOffset+load.surchargeWidth,z0:(g.segmentLength-load.surchargeLength)/2,z1:(g.segmentLength+load.surchargeLength)/2};
  for(const face of mesh.surface){
    if(face.kind!=='top')continue;
    if(!Array.isArray(face.quadraticNodes)||face.quadraticNodes.length!==6)throw new Error('Quadratic surface requires six face nodes.');
    const vertices=face.nodes.map((node,i)=>({p:mesh.nodes[node],n:[0,1,2].map(j=>Number(i===j))}));
    const {normal}=triGeometry(vertices.map(v=>v.p));
    const add=(N,vector,weight)=>{for(let i=0;i<6;i++)for(let a=0;a<3;a++)forces[3*face.quadraticNodes[i]+a]+=N[i]*vector[a]*weight;};
    integrateTrianglePolygon(clip(vertices,1,riverLevel),(point,N,w)=>{
      const p=gammaW*Math.max(0,riverLevel-point[1]);add(N,normal.map(n=>-p*n),w);
    });
    if(g.rockThickness>0&&normal[0]<-EPS&&vertices.every(v=>v.p[0]>=-EPS&&v.p[0]<=run+EPS)){
      const dryRock=g.rockThickness*load.rockUnitWeight,wetRock=g.rockThickness*(load.rockUnitWeight-gammaW);
      if(wetRock<0)throw new Error('Submerged rock weight must be nonnegative.');
      integrateTrianglePolygon(clip(vertices,1,riverLevel,true),(_,N,w)=>add(N,[0,-dryRock,0],w));
      integrateTrianglePolygon(clip(vertices,1,riverLevel),(_,N,w)=>add(N,[0,-wetRock,0],w));
    }
    if(includeSurcharge&&load.surcharge>0){
      let polygon=clip(vertices,0,patch.x0,true);polygon=clip(polygon,0,patch.x1);polygon=clip(polygon,2,patch.z0,true);polygon=clip(polygon,2,patch.z1);
      integrateTrianglePolygon(polygon,(_,N,w)=>add(N,[0,-load.surcharge*Math.abs(normal[1]),0],w));
    }
  }
  if(forces.some(v=>!Number.isFinite(v)))throw new Error('Nonfinite quadratic force.');
  return forces;
}
