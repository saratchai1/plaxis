import {solveBiotTet10Column, trialBiotTet10Column} from './soil3d/biot-tet10-column.mjs';
import {biotColumnReference} from './soil3d/consolidation-column.mjs';

import {columnModel} from './model.mjs';

export function solveColumn({text, parameters: p}) {
    const model=columnModel(p);
    const days = p.duration_s / 86400;
    const common = {
      ...trialBiotTet10Column(), height:p.thickness_m, E:p.E_Pa/1000, nu:p.nu,
      mobility:p.k_m_s * 86400 / 9.81, load:p.surcharge_Pa/1000,
      times:Array.from({length:11}, (_,i) => days*i/10),
    };
    const solve = (layers, intervals) => {
      const config = {...common, layers, timeStep: days / intervals};
      const solution = solveBiotTet10Column(config);
      const samples = solution.snapshots.map(s => {
        const analytic = biotColumnReference({...config, cells:80},0,s.time).settlement;
        const residual = Math.abs(s.supportReaction[1] + s.externalForce[1]);
        if (![analytic, residual].every(Number.isFinite) || residual > 1e-6 * Math.max(1,config.load)
            || Math.abs(s.waterBalanceError) > 1e-8 || s.displacementCheck > 1e-7) {
          throw Error('Unverified force balance, water balance or displacement. No result released.');
        }
        return {day:s.time, settlement_mm:s.settlement*1000, reference_mm:analytic*1000,
          error_mm:(s.settlement-analytic)*1000, waterResidual_m:s.waterBalanceError, forceResidual_kN:residual};
      });
      return {config, solution, samples};
    };
    const coarse = solve(8,100), spatial = solve(16,100), refined = solve(16,200);
    return {model,text, parameters:p, timestamp:new Date().toISOString(), coarse, spatial, refined,
      formulation:'Tet10 displacement / Tet4 pressure. Backward Euler. Linear saturated Biot with instantaneous loading, confined sides, drained top and sealed base. Settlement from top-face integral. Reference is a 200-term analytical series.',
      release:'Research only. Inspect convergence and series truncation near zero time. No design approval.'};
}
