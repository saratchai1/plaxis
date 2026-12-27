/** Stateless site studies and instrument alignment for the local MCP server. */
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {define, execute, reject, solve} from './bridge.mjs';

const positive = z.number().positive();
const count = z.int().positive();
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const number = z.number();
const layer = z.strictObject({
  thickness: positive.describe('Layer thickness in m'),
  cells: count.describe('Vertical cells in this layer'),
  E: positive.describe('Drained Young modulus in Pa'),
  nu: number.describe('Drained Poisson ratio'),
  k: positive.describe('Isotropic hydraulic conductivity in m/s'),
  storage: number.nonnegative().describe('Storage coefficient in 1/Pa'),
  alpha: positive.max(1).describe('Biot coefficient'),
});
const stage = z.strictObject({
  duration: positive.describe('Stage duration in s'),
  steps: count.describe('Equal time increments'),
  surcharge: number.nonnegative().describe('Absolute compressive surface load in Pa'),
});
const shared = {
  units: z.literal('SI'),
  analysis: z.literal('site'),
  width: positive.describe('Width along x in m'),
  nx: count.describe('Number of horizontal cells'),
  layers: z.array(layer).min(1).max(12).describe('Layers from base to surface'),
  stages: z.array(stage).min(1).max(24).describe('Chronological step loads'),
};
const site = z.discriminatedUnion('mode', [
  z.strictObject({...shared, mode: z.literal('plane_strain')}),
  z.strictObject({
    ...shared, mode: z.literal('3d'),
    depth: positive.describe('Out-of-plane extent along z in m'),
    nz: count.describe('Number of cells along z'),
  }),
]);
const balance = number.nonnegative();
const residual = balance.max(1e-7);
const mesh = z.looseObject({type: z.enum(['Q4', 'H8']), nodes: count, elements: count, dof: count});
const difference = z.looseObject({
  maxAbs: balance, atTime: positive, finalDelta: number, relativeToPeak: balance.nullable(),
});
const endpoint = z.looseObject({
  settlement: number, pressure: number, steps: count, mesh, sha256: digest, deckSha256: digest,
  maxResidual: residual, maxForceError: balance, maxWaterError: balance,
  differences: z.looseObject({settlement: difference, pressure: difference}),
});
const studyData = z.strictObject({
  model: site,
  result: z.looseObject({
    converged: z.literal(true), designApproved: z.literal(false), units: z.literal('SI'),
    history: z.array(z.looseObject({
      time: positive, stage: count, settlement: number, pressure: number,
      surcharge: number, relativeResidual: residual, outflow: number,
      forceBalanceError: balance, waterBalanceError: balance,
    })).nonempty(),
    mesh,
    study: z.looseObject({
      mesh: endpoint, time: endpoint, matchedSteps: count, requestSha256: digest,
      designApproved: z.literal(false),
    }),
    sha256: digest, deckSha256: digest, warnings: z.array(z.string()),
    calculatedAt: z.string().min(1),
  }),
});

// Keep the shared execution slot, provenance, audit and error envelope. Provide
// stronger per-tool data contracts both at runtime and to tools/list clients.
function registered(name, description, input, units, schema, run) {
  const tool = define(name, description, input, async (args, signal) => {
    const checked = schema.safeParse(await run(args, signal));
    if (!checked.success) reject('INVALID_OUTPUT', 'Invalid result from ' + name);
    return checked.data;
  }, units);
  const data = z.toJSONSchema(schema.nullable(), {target:'draft-7'});
  delete data.$schema;
  tool.spec.outputSchema.properties.data = data;
  return tool;
}

const study = registered(
  'run_site_study',
  'Solve a confined, top-drained layered Biot site. Use absolute surcharge per stage. ' +
  'Returns each base run step, with final values from separate vertical-mesh and time refinements. ' +
  'Settlement is positive down at the top centre. Excess pressure is sampled at the base centre.',
  {model: site},
  'SI, m, Pa, s, m/s, storage 1/Pa, balance errors N and m³',
  studyData,
  async ({model}, signal) => ({
    model,
    result: await solve({...model, analysis:'site_study'}, signal),
  }),
);

const csv = z.string().min(1).max(256 * 1024);
const textHash = value => createHash('sha256').update(value, 'utf8').digest('hex');
const record = z.record(z.string(), z.unknown());
const transientModel = z.union([site, z.strictObject({
  units: z.literal('SI'),
  analysis: z.enum(['consolidation', 'seepage']),
  mode: z.enum(['plane_strain', '3d']),
  geometry: record,
  materials: z.array(record).nonempty(),
  constraints: z.array(record).optional(),
  loads: z.array(record).optional(),
  initial: record.optional(),
  stages: z.array(record).nonempty(),
  observations: z.array(z.array(number).min(2).max(3)).min(1).max(500),
})]);
const specification = z.strictObject({
  site: z.string().min(1),
  datum: z.string().min(1),
  epoch: z.string().describe('ISO 8601 model start with explicit UTC offset'),
  instruments: z.array(z.strictObject({
    instrument: z.string().min(1),
    quantity: z.enum(['head', 'excess_pressure', 'settlement',
      'displacement_x', 'displacement_y', 'displacement_z']),
  })).min(1).max(500).describe('One channel per observation point in order. A site uses top settlement then base excess pressure.'),
  model: transientModel,
});
const reportSchema = z.looseObject({
  site: z.string(), datum: z.string(), modelSha256: digest,
  classification: z.enum(['SYNTHETIC', 'MEASURED_FIELD']),
  observationsSha256: digest, predictionsSha256: digest,
  predictionSource: z.enum(['GEOFLOW_FEM', 'DECLARED_CSV']),
  scoredSplit: z.literal('validation'),
  channels: z.array(z.looseObject({
    instrument: z.string(), quantity: z.string(), unit: z.enum(['m', 'Pa']),
    calibrationSamples: z.int().nonnegative(),
    samples: count, rmse: number.nonnegative(), mae: number.nonnegative(),
    bias: number, withinTwoSigmaFraction: number.min(0).max(1),
    validation: z.array(z.looseObject({
      timeUTC: z.string(), observed: number, predicted: number,
      uncertainty: positive, residual: number,
    })).min(2),
  })).nonempty(),
  solver: z.looseObject({
    modelSha256: digest, maxResidual: residual, engine: z.string(), calculatedAt: z.string(),
  }).optional(),
  designApproval: z.literal(false), safeDrawdownRate: z.null(),
});
const comparison = registered(
  'compare_monitoring',
  'Compare a monitoring CSV with a transient FEM specification or a declared predictions CSV. ' +
  'Supply inline UTF-8 text, up to 256 KiB per CSV. Exact UTC time, position and datum required. ' +
  'Only the validation split is scored. No authentication of field records or design approval.',
  {
    observations: csv.describe('CSV columns site,datum,instrument,x_m,y_m,z_m,quantity,timestamp,unit,value,uncertainty,split,classification'),
    predictions: z.union([
      csv.describe('CSV columns site,datum,instrument,x_m,y_m,z_m,quantity,timestamp,unit,value,model_sha256,converged'),
      specification,
    ]),
  },
  'm, cm, mm or Pa, kPa, MPa in CSV, SI model and SI output (m, Pa)',
  z.strictObject({model: transientModel.optional(), report: reportSchema}),
  async (args, signal) => {
    const live = typeof args.predictions !== 'string';
    for (const text of live ? [args.observations] : Object.values(args)) {
      if (!text.isWellFormed() || text.includes('\0') || Buffer.byteLength(text) > 256 * 1024) {
        reject('INVALID_INPUT', 'Expected inline UTF-8 CSV of at most 256 KiB');
      }
    }
    const report = await execute(['-I', 'mcp/v7_monitor.py'], args, signal);
    if (report?.observationsSha256 !== textHash(args.observations) ||
        report.predictionSource !== (live ? 'GEOFLOW_FEM' : 'DECLARED_CSV') ||
        (live ? report.solver?.modelSha256 !== report.modelSha256 :
          report.predictionsSha256 !== textHash(args.predictions))) {
      reject('INVALID_OUTPUT', 'Monitoring provenance mismatch');
    }
    return live ? {model: args.predictions.model, report} : {report};
  },
);

export const v7Tools = [study, comparison];
