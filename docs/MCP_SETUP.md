# GeoFlow MCP

## Install and connect

Use Node 22.14 or newer in a trusted single-user directory. Run these commands at the repository root.

```sh
python -m venv .venv
. .venv/bin/activate
npm run setup
node --test mcp/*.test.mjs
node mcp/server.mjs
```

The last process waits for MCP JSON-RPC messages on standard input. Clients launch it themselves. Use an absolute checkout path and replace `node` with the full executable path if the desktop client has no shell PATH. No LLM keys are needed. HTTP is disabled. The CLI configurations below are examples. The interoperability tests use the official JavaScript SDK client and a separate server process. Environments that restrict local IPC must permit stdio between parent and child.

### Codex CLI

Add to the private user configuration at `~/.codex/config.toml`.

```toml
[mcp_servers.geoflow]
command = "node"
args = ["/absolute/path/plaxis/mcp/server.mjs"]
startup_timeout_sec = 30
tool_timeout_sec = 120

[mcp_servers.geoflow.env]
GEOFLOW_PYTHON = "/absolute/path/plaxis/.venv/bin/python"
GEOFLOW_MCP_HOME = "/absolute/private/path/geoflow-codex"
```

### Claude Code

```sh
claude mcp add --transport stdio --scope local \
  --env GEOFLOW_PYTHON=/absolute/path/plaxis/.venv/bin/python \
  --env GEOFLOW_MCP_HOME=/absolute/private/path/geoflow-claude \
  geoflow -- node /absolute/path/plaxis/mcp/server.mjs
claude mcp get geoflow
```

### Generic client

```json
{
  "mcpServers": {
    "geoflow": {
      "command": "node",
      "args": ["/absolute/path/plaxis/mcp/server.mjs"],
      "env": {
        "GEOFLOW_PYTHON": "/absolute/path/plaxis/.venv/bin/python",
        "GEOFLOW_MCP_HOME": "/absolute/private/path/geoflow-generic"
      }
    }
  }
}
```

On Windows use the absolute .venv/Scripts/python.exe executable or run from WSL2. The launcher checks GEOFLOW_PYTHON, then the checkout virtual environment, then python on PATH. Keep credentials in your MCP client. Configure a private storage location for each writer. Codex and Claude configuration examples are for workstation use. Live provider sessions require separate authorization and have not been exercised here.

## General solver and bilingual analysis

Call `solve_model` with a single argument `model` containing the entire JSON object from [the column example](../general/column.json). See [the general contract](../general/contract.md) and [the MCP audit and workflow manual](V6_MCP_AUDIT.md). A successful call returns the calculation in `structuredContent.data`. General models use SI, including Pa and N. The legacy project API below uses kPa and kN.

```json
{"problem":"วิเคราะห์ยืดหยุ่น กว้าง 4 เมตร หนา 2 เมตร E=20 MPa nu=.3 q=50 kPa"}
```

Send this object as arguments to `analyze_problem`. Check `status`, inspect assumptions and archive the full response. English equivalent input is `elastic W=4m H=2m E=20MPa nu=.3 q=50kPa`.

## Example analysis

Static project tools accept a project `id` starting with an ASCII letter, followed by up to 59 letters, digits, underscores or hyphens. The server supplies typed schemas via `tools/list`. For an illustrative static riverbank run, use these calls sequentially.

| Tool | Arguments |
| --- | --- |
| create_project | `{"id":"bank"}` |
| export_project | `{"id":"bank"}` |
| generate_mesh | `{"id":"bank","mesh":"coarse","elementType":"tet4"}` |
| validate_mesh_quality | `{"id":"bank"}` |
| save_project | `{"id":"bank"}` |
| run_analysis | `{"id":"bank","timeoutSeconds":120}` |
| get_analysis_status | `{"id":"bank"}` |

Poll until the status leaves `running`. Continue only on `complete`. A timeout, user cancellation, convergence failure or invalid result blocks all field extraction. Call `cancel_analysis` to stop the worker. Recheck the hash and job ID after each operation.

| Tool | Arguments |
| --- | --- |
| validate_results | `{"id":"bank"}` |
| get_displacement | `{"id":"bank","phase":"service","index":12}` |
| get_effective_stress | `{"id":"bank","phase":"service","index":4}` |
| get_cross_section | `{"id":"bank","phase":"service","axis":"y","coordinate_m":78,"offset":0,"limit":50}` |
| export_mesh | `{"id":"bank","table":"nodes","offset":0,"limit":50}` |
| export_results | `{"id":"bank"}` |
| export_calculation_report | `{"id":"bank"}` |

Check `data.passed` separately from transport success. Review warnings, mesh dependence and stress assumptions before interpreting a result. Exported summaries contain convergence and reaction balance by phase. Displacements use zero-based node numbers and the common reference. Stress and strain use zero-based element indices and element averages. Pore pressure is prescribed hydrostatically at nodes. Coordinates use metres with Y vertical. Reactions use kN, stress and moduli kPa, unit weights kN/m³, conductivity m/s and angles degrees. The solver uses positive tension and tensor order xx, yy, zz, xy, yz, zx with engineering shear strains.

A cross section samples existing mesh nodes on one X, Y or Z plane within 10⁻⁸ m. It returns coordinates, displacement and prescribed pore pressure. An empty plane raises an error. There is no interpolation between nodes.

## English and Thai consolidation jobs

Call `create_workflow_job` with an instruction such as

```json
{
  "instruction": "วิเคราะห์การทรุดตัว H=5 m E=10 MPa nu=0.3 k=1e-8 m/s q=50 kPa duration=30 d",
  "timeoutMs": 30000,
  "maxAttempts": 2
}
```

The same inputs following the word `consolidation` work in English. Check `data.status`. For `NEEDS_INPUT`, inspect `data.intent.errors` and `data.intent.missing` and create a corrected job. Unsupported analyses are marked `UNSUPPORTED_CAPABILITY`. Only the homogeneous confined saturated Biot column profile can run. The intake uses the deterministic parser without a remote inference API.

Use `{"workflowId":"<returned UUID>"}` for all seven following calls. A static project ID is invalid here.

1. Call `run_workflow_job` on a ready job. Poll `get_workflow_status`. Reuse the run tool to retry a failed or interrupted attempt if budget remains. The timeout range is 1–120,000 ms per attempt and the attempt limit is 1–3. Call `cancel_workflow_job` to stop a pending or active job.
2. Only `REVIEW_REQUIRED` enables result extraction. `get_time_history` returns the SI model, assumptions, 11 solved output times and the analytical comparison. The model uses Tet10/Tet4 consolidation with sealed sides and base, an instantly applied surcharge and top drainage. Output settlement is positive downward in mm.
3. `check_mass_balance` reports the maximum absolute integrated water residual in metres across all output times and three discretizations. The threshold is 10⁻⁸ m. `check_mesh_sensitivity` compares 8 and 16 layers at fixed time step. `check_time_step_sensitivity` compares 100 and 200 nominal steps at 16 layers. Both return signed changes in final settlement. Independent engineering acceptance criteria are still required.

The workflow worker uses a 192 MiB old-generation limit and shares the single-analysis slot with the static solver. Its persistent records live in the private `workflows/` subdirectory of MCP storage. Calculations and model hashes are checked before returning results. Keep one server writer per storage directory. No tool can authorize a design release.

## Scope and storage

- The full server has 80 tools. [Two v7 operations](V7_MCP.md) add matched refinement and instrument comparisons. The 37 static project operations and eight persisted workflow tools remain available. Thirty former placeholders now run scoped analyses. Three additions provide general model solving, controlled language analysis and tabular ingestion. Check the scope in [the audit](V6_MCP_AUDIT.md) before selecting an operation.
- `create_project` accepts a complete `riverbank-geotechnical/1` object under `project`. Omitting it loads the S6006 trial assumptions. Supplied evidence claims are rebuilt by the canonical model normalizer. Material strength is a local diagnostic. Permeability, dilation and K0 remain inactive inventory. Static phases solve independently. No drawdown time integration or global stability factor is inferred.
- Set the server process variable `GEOFLOW_MCP_HOME` to a dedicated, private writable directory. Default storage is `geoflow-runs/mcp/` under this checkout. Use a separate directory per user and concurrent session. Do not share it with untrusted writers. Saves replace the normalized input for the selected ID atomically. A fresh server uses `open_project` to load it. Export inputs before editing if you need past revisions. Results are volatile and invalidated on model changes or rerun.
- One analysis can run at once per server, with at most two solved projects in memory. The worker's old-generation heap is limited to 1024 MiB. This excludes typed arrays, transferred results and process overhead. Use OS memory limits for untrusted workloads. Timeout range is 1 to 600 seconds. Input and result metadata are recorded locally in `audit.jsonl` with timestamps, parameter hashes, solver version and job identifiers. Archive the returned data with the project. The log alone cannot reproduce every edit.
- The server has no network listener or user-selectable filesystem paths. Restrict access to its standard streams, audit directory and reports. This is a local engineering review tool. Human approval and independent validation remain necessary.

## Local v7 launcher

After `bash scripts/local-v7.sh setup`, a Linux or WSL2 client can launch the included script to select the checkout's Python interpreter and limit BLAS threads. Use an absolute path visible inside the client environment. The server communicates over stdio. Keep `GEOFLOW_MCP_HOME` private and outside the web root. Choose one configuration per client.

~~~toml
[mcp_servers.geoflow]
command = "bash"
args = ["/absolute/path/plaxis/scripts/local-v7.sh", "mcp"]
startup_timeout_sec = 30
tool_timeout_sec = 120

[mcp_servers.geoflow.env]
GEOFLOW_MCP_HOME = "/absolute/private/path/geoflow-v7"
~~~

For Claude Code in the same environment, use the equivalent local registration.

~~~sh
claude mcp add --transport stdio --scope local geoflow -- bash /absolute/path/plaxis/scripts/local-v7.sh mcp
~~~

The SDK launcher test enumerates the tools and calls `solve_model` with [the contact example](../examples/v7-contact.json). Model-provider authentication and competitive trials remain separate.
