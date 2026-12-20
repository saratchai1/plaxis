import { trialUnsaturatedBank, runUnsaturatedBank } from '../web/soil3d/biot-bank-unsaturated.mjs';
import { trialCoupledPlasticBank, runCoupledPlasticBank } from '../web/soil3d/biot-bank-plastic.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export const scenarios = Object.freeze({ A: 1, B: 3, C: 7, D: 15, E: 30, F: 60 });

export function bankInputs(id, mode = 'elastic', refinement = 1) {
  if (!Object.hasOwn(scenarios, id) || !['elastic', 'plastic', 'tight'].includes(mode)
      || ![1, 2, 4].includes(refinement)) throw Error('Invalid scenario, constitutive mode or refinement');
  const input = mode !== 'elastic' ? trialCoupledPlasticBank() : trialUnsaturatedBank();
  if (mode === 'tight') Object.assign(input, { krylovTarget:0.02, krylovLimit:64 });
  const days = scenarios[id];
  input.flow.durationDays = input.flow.drawdownDays = days;
  input.drawdownDt = Math.min(1, days / 4) / refinement;
  input.outputDays = Array.from({ length: days + 1 }, (_, i) => i);
  return input;
}

export function solveBank(id, mode = 'elastic', refinement = 1) {
  const input = bankInputs(id, mode, refinement);
  const started = performance.now();
  const solver = mode !== 'elastic' ? runCoupledPlasticBank : runUnsaturatedBank;
  const result = solver(input);
  return { ...result, id, calculatedAt: new Date().toISOString(),
    elapsedMs: performance.now() - started, nodeVersion: process.version };
}

export function bankPath(id, mode, refinement) {
  return 'runs/teamg/' + mode + '-' + id + '-x' + refinement + '.json';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode = 'elastic', ids = 'ABCDEF', level = '1'] = process.argv.slice(2);
  if (!/^[A-F]+$/.test(ids)) throw Error('Specify one or more ids A through F');
  await mkdir('runs/teamg', { recursive: true });
  for (const id of ids) {
    const result = solveBank(id, mode, Number(level));
    await writeFile(bankPath(id, mode, Number(level)), JSON.stringify(result));
    console.log(id, mode, result.status, result.lastTime, result.elapsedMs, result.reason);
    if (result.status !== 'complete') process.exitCode = 1;
  }
}
