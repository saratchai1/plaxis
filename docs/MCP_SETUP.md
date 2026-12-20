# GeoFlow MCP

## Install and connect

Use Node 22 or newer in a trusted single-user directory. Run these commands at the repository root.

```sh
npm ci --prefix mcp --ignore-scripts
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
```

### Claude Code

```sh
claude mcp add --transport stdio geoflow -- node /absolute/path/plaxis/mcp/server.mjs
```

### Generic client

```json
{
  "mcpServers": {
    "geoflow": {
      "command": "node",
      "args": ["/absolute/path/plaxis/mcp/server.mjs"]
    }
  }
}
```

## Example analysis

Every tool accepts a project `id` starting with an ASCII letter, followed by up to 59 letters, digits, underscores or hyphens. The server supplies typed schemas via `tools/list`. For an illustrative static riverbank run, use these calls sequentially.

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
| export_mesh | `{"id":"bank","table":"nodes","offset":0,"limit":50}` |
| export_results | `{"id":"bank"}` |
| export_calculation_report | `{"id":"bank"}` |

Check `data.passed` separately from transport success. Review warnings, mesh dependence and stress assumptions before interpreting a result. Exported summaries contain convergence and reaction balance by phase. Displacements use zero-based node numbers and the common reference. Stress and strain use zero-based element indices and element averages. Pore pressure is prescribed hydrostatically at nodes. Coordinates use metres with Y vertical. Reactions use kN, stress and moduli kPa, unit weights kN/m³, conductivity m/s and angles degrees. The solver uses positive tension and tensor order xx, yy, zz, xy, yz, zx with engineering shear strains.

## Scope and storage

- The 36 executable calls expose the layered Tet4/Tet10 elasticity path. Other 35 names return `UNSUPPORTED_CAPABILITY`. Direct use of the repository's research solvers through this server remains pending.
- `create_project` accepts a complete `riverbank-geotechnical/1` object under `project`. Omitting it loads the S6006 trial assumptions. Supplied evidence claims are rebuilt by the canonical model normalizer. Material strength is a local diagnostic. Permeability, dilation and K0 remain inactive inventory. Static phases solve independently. No drawdown time integration or global stability factor is inferred.
- Set the server process variable `GEOFLOW_MCP_HOME` to a dedicated, private writable directory. Default storage is `geoflow-runs/mcp/` under this checkout. Use a separate directory per user and concurrent session. Do not share it with untrusted writers. Saves replace the normalized input for the selected ID atomically. A fresh server uses `open_project` to load it. Export inputs before editing if you need past revisions. Results are volatile and invalidated on model changes or rerun.
- One analysis can run at once per server, with at most two solved projects in memory. The worker's old-generation heap is limited to 1024 MiB. This excludes typed arrays, transferred results and process overhead. Use OS memory limits for untrusted workloads. Timeout range is 1 to 600 seconds. Input and result metadata are recorded locally in `audit.jsonl` with timestamps, parameter hashes, solver version and job identifiers. Archive the returned data with the project. The log alone cannot reproduce every edit.
- The server has no network listener or user-selectable filesystem paths. Restrict access to its standard streams, audit directory and reports. This is a local engineering review tool. Human approval and independent validation remain necessary.
