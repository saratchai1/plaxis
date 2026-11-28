import {trialBiotColumn,solveBiotColumn,biotColumnReference} from '../web/soil3d/consolidation-column.mjs';
const cfg=trialBiotColumn(),r=solveBiotColumn(cfg);
const summary=r.snapshots.map(s=>{
  const bench=r.depth.map(z=>biotColumnReference(cfg,z,s.time));
  return {day:s.time,numericalSettlementMm:s.settlement*1e3,analyticalSettlementMm:bench[0].settlement*1e3,
    maxPressureErrorKPa:Math.max(...s.pressure.map((p,i)=>Math.abs(p-bench[i].pressure))),waterBalanceM3PerM2:s.waterBalanceError};
});
console.log(JSON.stringify({config:cfg,results:summary,limits:r.limits},null,2));
