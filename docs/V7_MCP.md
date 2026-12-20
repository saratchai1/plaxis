# GeoFlow v7 local MCP tools

Use the existing [stdio setup for Codex CLI, Claude Code or a generic SDK client](MCP_SETUP.md) with Node 22.14 or later and a private server directory. Two new tools run in the standard server. The isolated evaluation server continues to expose only `solve_model`. Neither new tool requires a provider key, network inference or a saved project.

| Tool | Input | Successful output under `structuredContent.data` |
|---|---|---|
| `run_site_study` | `model` with SI units and `analysis` set to `site` | `model` and `result` containing the base FEM history, observations, balances, warnings and two time-aligned sensitivity studies |
| `compare_monitoring` | `observations` as CSV text and `predictions` as either CSV text or a JSON model specification | `report` containing SI metrics and provenance. Live solves also return `model`. |

Both tools share the existing single-calculation slot, abort handling, 45-second subprocess timeout, 2 MiB serialized input and 8 MiB subprocess output ceilings. Use one call at a time. Inspect both `isError` and `structuredContent.ok` before reading any result. Failed calls return null data. Structural errors use `INVALID_INPUT`. Solver bounds, unmatched records and failed engineering checks use `SOLVER_REJECTED`. A failure to validate the returned data contract raises `INVALID_OUTPUT`.

## Run the examples with the official JavaScript SDK

After `npm run setup`, run this from the repository root. The example reads local synthetic files and transmits the contents over stdio. The server never receives a filesystem path.

```sh
cd mcp
node --input-type=module - <<'JS'
import {mkdtempSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js'
const read = name => readFileSync('../examples/v7-' + name, 'utf8')
const client = new Client({name:'site-check',version:'7'})
async function call(name,args) {
  const result = await client.callTool({name,arguments:args})
  if (result.isError || !result.structuredContent?.ok) throw Error(result.content[0].text)
  return result.structuredContent.data
}
try {
  const env = {GEOFLOW_MCP_HOME:mkdtempSync(join(tmpdir(),'geoflow-example-'))}
  if (process.env.GEOFLOW_PYTHON) env.GEOFLOW_PYTHON = process.env.GEOFLOW_PYTHON
  await client.connect(new StdioClientTransport({command:process.execPath,args:['server.mjs'],env}))
  const model = JSON.parse(read('site.json'))
  const {result} = await call('run_site_study',{model})
  console.log(result.history.at(-1), result.study.time.differences, result.warnings)
  const observations = read('monitoring-observations.csv')
  for (const predictions of [read('monitoring-predictions.csv'), JSON.parse(read('monitoring-model.json'))]) {
    const {report} = await call('compare_monitoring',{observations,predictions})
    console.log(report.predictionSource, report.channels.map(c => [c.quantity,c.rmse,c.unit]))
  }
} finally {
  await client.close()
}
JS
```

## Interpreting a site study

Follow [the site formulation](V7_SITE.md) and the [example model](../examples/v7-site.json). List layers from base to surface. Each stage applies its absolute surcharge in Pa at the start and holds for its specified duration in seconds. Include `depth` and `nz` only for 3D. The history uses one-based stages, settlement positive down at the top centre in m, base excess pressure in Pa, and per-step water and force balance errors in m³ and N. Plane strain uses a unit out-of-plane thickness. The vertical-mesh and time studies each double a single discretization count independently. Both finer models must fit the solver limits.

Each refinement returns final values, run hashes, maximum residuals, warnings, and differences at matching times. `finalDelta` is the refined value minus the base value. A null `relativeToPeak` means that the reference peak is zero. Convergence does not establish mesh or time independence. In the synthetic example the 40-day settlement was 24.85354 mm on the base mesh, 24.85226 mm after vertical refinement and 24.98554 mm with smaller time increments.

## Monitoring and provenance

Use the [monitoring record format](V7_MONITORING.md). Inline CSV inputs have a 256 KiB UTF-8 limit each. The validator checks the site, resolved datum, instrument, fixed coordinates, quantity, units and exact UTC sample times. Calibration samples are excluded from validation statistics. The trial S6006 datum remains blocked.

- For `DECLARED_CSV`, the caller supplies prediction values, model hash and convergence declarations. GeoFlow performs no solve in this mode. The envelope model hash is null. The hash and classification inside the report are declarations from the supplied records.
- For `GEOFLOW_FEM`, pass a specification object containing `site`, `datum`, `epoch`, ordered `instruments` and `model`. This invokes the transient solver, verifies convergence and extracts each solved observation. Q4/H8 seepage and consolidation support one channel per observation location. A layered `site` requires exactly two channels in order, top settlement then base excess pressure. Use the base model, with its original time sampling. The reported model hash comes from that solver run.

The synthetic monitoring example is a separate specimen from the site study. It gives three validation samples per channel after one calibration sample. Its live and imported results agree, with RMSE about 0.06629 mm and 1.33506 kPa. These numbers exercise unit conversion and alignment only. The server cannot authenticate measurements, independently establish the calibration split or certify a safe drawdown rate.

The audit log records digests and error codes. The transport hashes use insertion-order JSON. Solver hashes use the Python model serialization. Observation and prediction hashes refer to the raw UTF-8 records, including line endings. For a live comparison the prediction hash refers to the generated CSV. Keep inputs and raw replies in a private evidence folder because the audit digests alone cannot reproduce a run. A connected model provider or client may retain the prompts and responses. Use only authorized data.

Run `node --test --experimental-test-isolation=none mcp/v7.test.mjs` from the repository root for the positive and negative SDK contracts, or `npm run test:mcp` for the full server suite.
