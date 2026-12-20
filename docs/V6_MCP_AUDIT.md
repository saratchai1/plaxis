# Round 16 MCP audit and engineering workflow

## Audit boundary

At ebf61dcd the full server registered 75 names. The 37 project operations use the legacy 3D static solver or its project store. Eight workflow operations use the existing persisted column workflow. The 30 names below were unconditionally rejected. The revised server exercises each with a scoped computation. A successful operation means the example passed under the documented contract. It says nothing about general field validity, commercial equivalence, provider reasoning accuracy or engineering acceptance.

The three additional names are `solve_model`, `analyze_problem` and `import_records`. The server advertises 78 names in total. See [the machine inventory](../reports/mcp-v6.json) and [connection examples](MCP_SETUP.md). Every tool is exercised over the SDK client with at least one successful operation and an invalid schema call. Several cases additionally test solver errors, invalid states, unsupported units, tampering, cancellation, blank fields or failed convergence. External Codex and Claude Code sessions remain unverified.

## Formerly unsupported operations

All edits take an SI `model`, rerun the resulting model, and return `data.model` and `data.result`. Submit the returned model to the next edit. No change is made to a legacy project. Indices are zero-based. Use the actual required arguments from tools/list and the [general solver contract](../general/contract.md). The [executable examples](../mcp/engineering.test.mjs) cover construction and extraction.

| Names from v5 | Available operation and limits |
|---|---|
| create_volume, create_surface | Structured H8 box and prescribed top elevations. Volume replaces the entire geometry. Layer rows follow the terrain. |
| create_borehole | One vertical log of ordered base depths and material indices projected across a flat Q4 domain. Interfaces must lie on mesh rows. No spatial interpolation of logs. |
| create_embankment | Trapezoidal Q4 top profile. Existing layers stretch. Gravity and new fill materials require explicit separate inputs. |
| create_excavation, create_tunnel | Remove cells selected by centroids inside a rectangular cut or circular opening. Elastic equilibrium with a stair-step boundary. Check supports and loads manually. No lining, face support or excavation stress release history. |
| activate_element, deactivate_element | Toggle a cell list for one independent elastic stage. No transfer of internal variables. |
| change_material | Replace a material for the entire analysis, all phases. |
| set_phase_duration | Change an existing transient stage and its step count. |
| set_displacement_boundary, set_stress_boundary | Replace a face displacement component, or append traction in Pa, across stages. |
| apply_point_load, apply_line_load, apply_gravity | Nodal force in N, plane-section line load in N/m with unit thickness, or body acceleration in m/s² with density kg/m³. Added loads accumulate across calls. |
| set_phreatic_surface | Constant prescribed total head along a face of a saturated seepage model. No solved free surface. |
| set_flow_boundary, set_drainage_condition | Inward Darcy flux in m/s or zero excess pressure on a consolidation boundary. Users must check for incompatible nodal constraints and fluxes. |
| set_water_level_history | Absolute total heads in m for successive timed seepage stages. Changes are instantaneous at the start of each stage. |
| create_beam, create_plate | One-dimensional Euler–Bernoulli member or plate strip on springs. No two-dimensional plate bending. |
| create_pile, create_anchor, create_geogrid, create_interface | Axial bars with springs. Use negative tensile forces for anchor and geogrid. Interface means a bar on unilateral contact springs. No 3D pile group, membrane or continuum contact. |
| initialize_stress | Compression-positive effective material-point initialization by vertical stress and OCR. No global geostatic equilibrium claim. |
| get_groundwater_flow | Darcy velocity at an element centre over solved states. |
| get_factor_of_safety | Spencer limit equilibrium on one specified circular slip surface, with Bishop diagnostics. Uses m, kN/m, kN/m³, kPa and degrees. No global search, no FEM strength reduction. |
| check_boundary_sensitivity | Replace top-level constraints, rerun, and compare final observations in m and Pa. No implied acceptance threshold. |
| export_visualization | Legacy ASCII VTK of final Q4/H8 mesh, active flags and available nodal fields. Inactive orphan values have no physical interpretation. |

`set_permeability` retains its legacy inventory-only form under project id. In the SI form supply model, materialIndex and conductivity_m_s (scalar or positive components) for an actual rerun with revised conductivity. Coupled and seepage models use different pressure conventions. Seepage solves head times water unit weight. Consolidation reports excess pressure. Material-point mechanics uses compression-positive conventions, while continuum stresses are tension-positive.

## Controlled instructions

The deterministic planner accepts a controlled Thai and English vocabulary, rejects ambiguous numbers and missing units, and returns NEEDS_INPUT on incomplete instructions. It supports homogeneous rectangular or explicitly layered Q4 plane-strain models. A client can submit other structured JSON directly to solve_model. No model weights, network inference or external credentials are required. The caller must read the assumptions and retain the original prompt and response. Space-separated inputs are supported, including dimensionless fields such as `nu .3`. Conversion overflow and numeric underflow block execution.

- `elastic W=8m H=4m E=10MPa nu=.3 q=40kPa` solves a confined uniform surcharge.
- `น้ำซึม กว้าง 4 เมตร หนา 2 เมตร k=1e-5m/s ซ้าย 6 เมตร ขวา 1 เมตร` solves Darcy flow under fixed total heads.
- `consolidation W=5m H=2m E=10MPa nu=.3 q=40kPa k=1e-8m/s alpha=1 storage=1e-8 1/Pa duration=1d` sets top drainage, sealed sides and base, zero initial excess pressure and sudden surcharge.

A layered staged example for `analyze_problem` follows. Layer materials are SI. Depth is measured downward from the top. Each stage specifies its absolute surcharge and duration. The step count applies to each stage.

```json
{
  "problem": "อัดตัวคายน้ำ หนา 3 เมตร กว้าง 6 เมตร",
  "layers": [
    {"baseDepth_m":1,"material":{"E":15000000,"nu":0.3,"alpha":1,"storage":1e-8,"k":1e-8}},
    {"baseDepth_m":3,"material":{"E":7000000,"nu":0.3,"alpha":1,"storage":1e-8,"k":1e-8}}
  ],
  "stages": [
    {"duration_s":3600,"surcharge_Pa":30000},
    {"duration_s":7200,"surcharge_Pa":10000}
  ],
  "steps":2
}
```

If the proposed uniform mesh misses an interface, the planner increases the number of rows until every layer boundary aligns exactly, up to 32 rows. This correction is recorded under assumptions. It never changes a supplied material, force or boundary to achieve convergence. Failed calculations return an error. For a successful calculation, the JSON report includes both SI inputs, solver hashes, timestamps, residual histories, observations and the change after doubling each cell count. This comparison assesses discretization only. Review is always required. These calls are stateless. Use the v5 column job tools for persisted retries and cancellation.

## Input records

`import_records` accepts a TEAMG template kind and CSV text, or a base64 XLSX with a named sheet. The available [headers](../teamg/templates) cover borelogs, SPT, CPTu, laboratory, soils, inclinometer, settlement, piezometer, groundwater and construction records. Supply timestamp cells as UTC text. Formula cells, merged or empty values, commas inside fields, external workbook relationships and macros are unsupported. Use plain values, one record per row, up to 5,000 rows. The selected sheet must have accurate dimensions and expand to at most 1 MB of UTF-8 CSV. A UTF-8 BOM on uploaded CSV text is accepted. Inputs pass the TEAMG structural and unit-header checks. They remain unverified. Laboratory unit strings require interpretation before assigning materials. They are never treated as authenticated field measurements.

## Runtime and reproduction

Use the private local stdio server. Python calls have a 45 s per-process timeout, single-thread BLAS, 2 MiB serialized input and 8 MiB output limits. The second mesh run has a separate timeout. Set an external memory budget before processing untrusted files. General tools emit parameter digests, model digests when available, solver version and timestamp. The transport digest uses insertion-order JSON. The Python solver digest uses canonical sorted JSON. They have distinct roles. Legacy tools retain original solver version labels for historical traceability.

```sh
npm run setup
node --test --experimental-test-isolation=none mcp/*.test.mjs workflows/*.test.mjs
```

`node mcp/isolated.mjs` exposes only solve_model. The supervising evaluator must enforce process, filesystem and network restrictions and archive the transcript. Launching that server alone does not create a blind trial.
