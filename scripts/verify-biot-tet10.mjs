import {solveBiotTet10Column,trialBiotTet10Column} from '../web/soil3d/biot-tet10-column.mjs';
import {biotColumnReference} from '../web/soil3d/consolidation-column.mjs';

const trial=trialBiotTet10Column();
const results=[];
for (const [layers,timeStep] of [[8,.08],[16,.02],[32,.005]]) {
  const config={...trial,layers,timeStep};
  const {mesh,steps,snapshots}=solveBiotTet10Column(config);
  const reference={...config,cells:80};
  const samples=snapshots.map(s=>{
    const analytical=biotColumnReference(reference,0,s.time).settlement;
    const maxPressureErrorKPa=Math.max(...s.pressure.map((p,i)=>{
      const depth=config.height-mesh.pressureNodes[i][1];
      if (depth===0 && s.time===0) return 0; // instantaneous all-sealed state
      return Math.abs(p-biotColumnReference(reference,depth,s.time).pressure);
    }));
    return {day:s.time,maxPressureErrorKPa,settlementMM:s.settlement*1000,referenceMM:analytical*1000,
      settlementErrorMM:Math.abs(s.settlement-analytical)*1000,topOutflowM3PerM2:s.outflow,
      waterBalanceErrorM3PerM2:s.waterBalanceError,supportReactionKN:s.supportReaction};
  });
  results.push({layers,timeStep,steps,tet10:mesh.elements.length,displacementNodes:mesh.nodes.length,
    pressureNodes:mesh.pressureNodes.length,samples});
}
console.log(JSON.stringify({benchmark:'3D Tet10/Tet4 confined saturated linear Biot against independent analytical column',results},null,2));
