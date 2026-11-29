import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLocalizationTopology, describeLocalization, shearHistoryDifference, safetyLocalization } from '../../web/soil3d/safety-localization.mjs';
function fixture(){
  const corners=[[0,1,2,3],[0,1,2,4],[0,1,5,6],[7,8,9,10]];
  const nodes=Array.from({length:11},(_,i)=>[i,i%3,i%2]);
  const tets=corners.map((cornerIds,i)=>({cornerIds,volume:i+1,quadrature:Array.from({length:4},(_,j)=>({weight:.25,point:[i*3+j*.1,j*.2,i*.3]}))}));
  return {system:{tetrahedra:tets},mesh:{nodes,elementMaterialIds:['A','B','A','C'],surface:[{nodes:[0,1,3],kind:'top'},{nodes:[0,2,4],kind:'side'},{nodes:[7,8,9],kind:'bottom'}]}};
}
test('face-connected selection uses Gauss weights, not shared edges or nearest centroid',()=>{
 const top=buildLocalizationTopology(fixture());
 assert.deepEqual(top.neighbors,[[1],[0],[],[]]);assert.equal(top.domainVolume,10);
 const v=[.01,0,0,0,.005,.004,0,0,.008,0,0,0,0,0,0,0];
 const r=describeLocalization(top,v,{fractions:[.25,.75]});
 assert.equal(r.peak,.01);assert.equal(r.peakPoint.element,0);
 const a=r.thresholds[0],b=r.thresholds[1];
 assert.equal(a.selectedElements,3);assert.equal(a.selectedGauss,4);assert.equal(a.sampledVolume,2);
 assert.equal(a.componentCount,2);assert.equal(a.largestComponent.sampledVolume,1.25);
 assert.equal(a.largestSelectedVolumeFraction,.625);assert.deepEqual(a.largestComponent.selectedElementBoundaryKinds,['side','top']);
 assert.deepEqual(a.largestComponent.materialSampledVolumes,[{materialId:'A',sampledVolume:.25},{materialId:'B',sampledVolume:1}]);
 assert.equal(b.selectedElements,2);assert.equal(b.componentCount,2);assert.equal(b.largestComponent.firstElement,2);
});
test('zero and roundoff fields do not manufacture a localization zone',()=>{
 const top=buildLocalizationTopology(fixture()),r=describeLocalization(top,new Float64Array(16).fill(1e-10));
 for(const x of r.thresholds){assert.equal(x.selectedGauss,0);assert.equal(x.componentCount,0);assert.equal(x.largestComponent,null);}
 const s={shearHistory:new Float64Array(16)},v=safetyLocalization(top,s,s,s);
 assert.equal(v.certifiedFailureMechanism,false);assert.equal(v.lastIncrement.peak,0);
});
test('history reversal, nonfinite values and malformed mesh fail closed',()=>{
 assert.throws(()=>shearHistoryDifference({shearHistory:[0]},{shearHistory:[.1]},1),/Nonmonotone/);
 assert.deepEqual(Array.from(shearHistoryDifference({shearHistory:[.1,.2]},{shearHistory:[.05,.1]},2)),[.05,.1]);
 const top=buildLocalizationTopology(fixture());
 assert.throws(()=>describeLocalization(top,[NaN]),/Invalid localization/);
 const bad=fixture();bad.system.tetrahedra[2].cornerIds=[0,1,2,5];
 assert.throws(()=>buildLocalizationTopology(bad),/Nonmanifold/);
 const badFace=fixture();badFace.mesh.surface.push({nodes:[0,1,2],kind:'top'});
 assert.throws(()=>buildLocalizationTopology(badFace),/Invalid or duplicate/);
});
