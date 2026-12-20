import { readFileSync } from 'node:fs';
import { columnModel, validateModel } from '../web/model.mjs';
import { solveColumn } from '../web/column-solve.mjs';

const model = process.argv[2] ? validateModel(JSON.parse(readFileSync(process.argv[2],'utf8'))) :
  columnModel({thickness_m:4,E_Pa:2e7,nu:.3,k_m_s:1.3625e-8,surcharge_Pa:20000,duration_s:3888000});
const {refined} = solveColumn({parameters:model.parameters,text:'Numerical cross-check'});
console.log(JSON.stringify({model, elements:refined.solution.mesh.elements.length, steps:refined.solution.steps,
  samples:refined.samples.map(s=>({time_s:s.day*86400, settlement_m:s.settlement_mm/1000,
    forceResidual_N:s.forceResidual_kN*1000, waterResidual_m:s.waterResidual_m}))}));
