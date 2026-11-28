import test from 'node:test';
import assert from 'node:assert/strict';
import { TET10_EDGES } from '../../web/soil3d/tet10.mjs';
import { tet10WetIntegrals, assembleTet10Forces } from '../../web/soil3d/tet10-loads.mjs';

const close=(a,b,tol=2e-11)=>assert.ok(Math.abs(a-b)<=tol*Math.max(1,Math.abs(b)),`${a} != ${b}`);
const corners=[[0,0,0],[1,0,0],[0,1,0],[0,0,1]];
const nodes=[...corners,...TET10_EDGES.map(([a,b])=>corners[a].map((v,j)=>(v+corners[b][j])/2))];

test('Tet10 full-volume consistent weights retain negative corner loads',()=>{
  const r=tet10WetIntegrals(corners,2);
  close(r.volume,1/6);
  r.shapeIntegrals.forEach((v,i)=>close(v,i<4?-1/120:1/30));
  close(r.headIntegral,7/24);
  for(let axis=0;axis<3;axis++)close(r.pressureGradientIntegrals.reduce((s,v)=>s+v[axis],0),0);
});

test('clipped Tet10 quadratic volume integrals match independent polynomial antiderivatives',()=>{
  for(const h of [.01,.2,.6,.99]){
    const r=tet10WetIntegrals(corners,h),V=(1-(1-h)**3)/6,Mx=(1-(1-h)**4)/24,My=h*h/4-h**3/3+h**4/8,Mxx=(1-(1-h)**5)/60,Mxy=h*h/12-h**3/6+h**4/8-h**5/30;
    const integral=fn=>r.shapeIntegrals.reduce((s,v,i)=>s+v*fn(nodes[i]),0);
    close(r.volume,V);close(integral(()=>1),V);close(integral(p=>p[0]),Mx);close(integral(p=>p[1]),My);
    close(integral(p=>p[0]**2),Mxx);close(integral(p=>p[0]*p[1]),Mxy);
    close(r.headIntegral,h*V-My);
    close(r.pressureGradientIntegrals.reduce((s,v,i)=>s+nodes[i][0]*v[0],0),h*V-My);
    close(r.pressureGradientIntegrals.reduce((s,v,i)=>s+nodes[i][0]**2*v[0],0),2*(h*Mx-Mxy));
  }
  const dry=tet10WetIntegrals(corners,-1);close(dry.volume,0);assert.ok(dry.shapeIntegrals.every(v=>v===0));
});

// Integrals of x^a z^b over 0<=x<=h, 0<=z<=1-x; independent symbolic expansion.
function moment(a,b,h){let sum=0,choose=1;for(let k=0;k<=b+1;k++){if(k)choose*= (b+2-k)/k;sum+=(-1)**k*choose*h**(a+k+1)/(a+k+1);}return sum/(b+1);}

test('clipped quadratic hydrostatic face loads match cubic nodal polynomial integrals',()=>{
  const faceCorners=[[0,0,0],[1,1,0],[0,0,1]],faceNodes=[...faceCorners,...[[0,1],[1,2],[2,0]].map(([a,b])=>faceCorners[a].map((v,j)=>(v+faceCorners[b][j])/2))];
  const mesh={nodes:faceNodes,elements:[],surface:[{nodes:[0,2,1],quadraticNodes:[0,2,1,5,4,3],kind:'top'}]};
  const p={geometry:{toeElevation:0,crestElevation:1,slopeHV:1,rockThickness:0,segmentLength:1},water:{gammaW:9.81},loads:{surcharge:0,surchargeWidth:.5,surchargeOffset:0,surchargeLength:1,rockUnitWeight:22}};
  const polynomials=[[[1,0,0],[-3,1,0],[-3,0,1],[2,2,0],[4,1,1],[2,0,2]],[[2,2,0],[-1,1,0]],[[2,0,2],[-1,0,1]],[[4,1,0],[-4,2,0],[-4,1,1]],[[4,1,1]],[[4,0,1],[-4,1,1],[-4,0,2]]];
  for(const h of [.1,.6,1]){
    const f=assembleTet10Forces(p,mesh,{riverLevel:h,groundwaterLevel:-1});
    for(let i=0;i<6;i++){
      const integral=polynomials[i].reduce((s,[c,a,b])=>s+c*(h*moment(a,b,h)-moment(a+1,b,h)),0),expected=9.81*integral;
      close(f[i*3],expected);close(f[i*3+1],-expected);close(f[i*3+2],0);
    }
    close(f.filter((_,i)=>i%3===0).reduce((s,v)=>s+v,0),9.81*(h*h/2-h**3/6));
  }
});

test('quadratic clipped body weights and pore forces preserve resultant and moment',()=>{
  const project={geometry:{toeElevation:0,crestElevation:1,slopeHV:1,rockThickness:0,segmentLength:1},material:{gammaDry:18,gammaSat:20},water:{gammaW:9.81},loads:{surcharge:0,surchargeWidth:.5,surchargeOffset:0,surchargeLength:1,rockUnitWeight:22}};
  const mesh={nodes,elements:[[0,1,2,3,4,5,6,7,8,9]],surface:[]};
  for(const h of [-1,.4,2]){
    const f=assembleTet10Forces(project,mesh,{riverLevel:-1,groundwaterLevel:h});
    const wet=h<0?0:h>=1?1/6:(1-(1-h)**3)/6,totals=[0,0,0];f.forEach((v,i)=>totals[i%3]+=v);
    close(totals[0],0);close(totals[2],0);close(totals[1],-(18/6+2*wet));
    const M=[0,0,0];nodes.forEach((p,i)=>{const F=[f[3*i],f[3*i+1],f[3*i+2]];M[0]+=p[1]*F[2]-p[2]*F[1];M[1]+=p[2]*F[0]-p[0]*F[2];M[2]+=p[0]*F[1]-p[1]*F[0];});
    const wetX=h<0?0:h>=1?1/24:(1-(1-h)**4)/24;
    close(M[0],18/24+2*wetX);close(M[1],0);close(M[2],-18/24-2*wetX);
  }
});
