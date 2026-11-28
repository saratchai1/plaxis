# GeoFlow v1 implementation contract

This file defines the browser-to-local-runner contract. Source repository: saratchai1/plaxis, issue #1. It is a PLAXIS automation workbench, using an engineer-reviewed existing PLAXIS 2D template. Native solver execution is not available in the development environment.

## Manifest

```json
{
  "schema_version": "1.0",
  "project": {"id": "geoflow-demo", "name": "Embankment parameter study", "engineer": "", "revision": "A"},
  "template": {"material": "Foundation", "service_phase": "Service", "safety_phase": "Safety"},
  "model": {"dimension": "2D", "soil_model": "Mohr-Coulomb", "drainage": "Drained"},
  "units": {"length": "m", "force": "kN", "stress": "kPa", "angle": "deg"},
  "criteria": {"srf_target": 1.5, "settlement_limit_mm": 50, "lateral_limit_mm": 25},
  "cases": [
    {"id": "CASE-01", "name": "Baseline", "E_ref": 15000, "c_ref": 10, "phi": 30, "nu": 0.3, "gamma_unsat": 18, "gamma_sat": 20}
  ]
}
```

The names in `template` are exact, unique native PLAXIS Identification strings, not guessed object indices. All material parameters are explicit per case; they are mapped to ERef, cRef, phi, nu, gammaUnsat, gammaSat. Drainage is effective-stress Drained only. Existing geometry, loads, interfaces, groundwater and construction phases remain defined by the reviewed template. The Safety phase must immediately follow the designated Service phase. Service must be Plastic, Consolidation or Fully coupled flow-deformation, never InitialPhase, Safety, Dynamic/Dynamics or flow-only. Reported displacements are spatial extrema at the end of that phase, not time-history envelopes. The adapter verifies the native model type and force/length units before writing properties. Never silently accept unsupported settings.

Maximum 30 cases. IDs: 1–40 ASCII letters, digits, hyphens or underscores; case IDs must be unique without regard to letter case and must not be Windows reserved device names (CON, PRN, AUX, NUL, COM1–9, LPT1–9). Text fields have no leading/trailing whitespace or control characters; names and identifications are nonempty and at most 120 UTF-16 code units, revision at most 40; engineer may be empty. Strict finite numbers; E_ref > 0; c_ref >= 0; 0 <= phi < 50; 0 <= nu < 0.49; 0 < gamma_unsat <= gamma_sat <= 35. SRF target > 1; displacement thresholds > 0. Baseline data is an example, not a site investigation. Limits are user-entered criteria, not code mandates.

## Result bundle

```json
{
  "schema_version": "1.0",
  "source": "plaxis",
  "project_id": "geoflow-demo",
  "plan_sha256": "sha256 of canonical manifest",
  "generated_at": "ISO UTC",
  "template_sha256": "sha256 of source p2dx file",
  "runner_version": "0.1.0",
  "cases": [
    {"case_id": "CASE-01", "status": "completed", "settlement_mm": 12.3, "lateral_mm": 3.4, "srf_candidate": 1.7, "review_required": true, "message": "Review safety convergence and failure mechanism in PLAXIS Output."}
  ]
}
```

Each result may include audit fields. `status` is completed or failed. Failed cases have null numeric results and a message. A completed calculation is not engineering approval. srf_candidate is a raw reached value, never an automatically accepted FoS. Service displacements must never come from Safety. Settlement is max(0, -min(Uy))*1000; lateral is max(abs(Ux))*1000. Fail on empty/nonfinite outputs. A source of illustrative is allowed in browser imports only with a prominent sample-data indication; native runner always emits plaxis. Imported results must contain every manifest case exactly once and must match plan_sha256. Reject duplicate, foreign or missing cases. Changing any input makes old results stale.

Canonical hash algorithm: JSON with object keys lexicographically sorted recursively; no spaces; unescaped UTF-8. Use the shortest decimal token of the parsed JSON number without exponent notation; normalize integral floats to integers and negative zero to zero. Within the validated range, JavaScript uses JSON.stringify(number); Python formats Decimal(str(number)) in fixed form and removes insignificant fractional zeros. Do not expand binary floating-point artifacts with toFixed(6). Validated material/criteria values have at most six decimal places, magnitudes are < 1e12, and nonzero absolute values are >= 0.000001. Browser uses SHA-256 through Web Crypto; Python uses hashlib.sha256. UTF-8 text values are preserved. No timestamp in the manifest.

## Browser core exports (root owns web/domain.mjs)

- makeDefaultManifest(): mutable deep clone of example input.
- validateManifest(manifest): {errors: [{path, message}], warnings: [{path, message}]}.
- canonicalStringify(value): string.
- manifestHash(manifest): Promise<string>.
- validateResultBundle(bundle, manifest): Promise<{errors: [{path,message}], warnings: [{path,message}]}>.
- summarizeResult(result, criteria): {label, tone, details}, with tone pending/review/exceeded/failed/sample; no design-pass status.
- resultsToCsv(bundle, manifest): string with safe CSV cells.
- embedRunner(source, manifest): string. Replace exact `EMBEDDED_MANIFEST_B64 = None` in runner source with a safe base64-encoded UTF-8 JSON literal.
- makeSweep(manifest, parameter, values): array of new cases, parameter one of E_ref/c_ref/phi; errors on >30 or invalid values. Base is first case, no overwrite until caller accepts/replaces.

## Runtime CLI

Standalone runner source is runner/geoflow_runner.py (copied to dist/runner by build). Defaults to dry-run with supplied --manifest or embedded manifest. --run --template <path.p2dx> explicitly runs a batch through localhost PLAXIS Remote Scripting. --inspect --template <path.p2dx> inspects a native template and reports exact identifications and compatibility. The password is entered locally with getpass or PLAXIS_PASSWORD, never put in manifest/output. --input-port defaults to 10000; Output connection uses port returned by g_i.view(service phase). Cases get separate models in a unique output run directory. The original template is opened then saved as a case copy before any modification. Reject output paths overlapping template and refuse overwriting files. Persist each finished case so one failure does not erase prior results. Write result JSON, CSV and an HTML review report. Live compatibility is unverified until run with installed PLAXIS.

## Ownership

- Root: web/domain.mjs, schemas/examples, build/dev scripts, JS tests, package metadata, integration, GitHub.
- UI agent: web/index.html, web/styles.css, web/app.mjs.
- Runner agent: runner/geoflow_runner.py and tests/test_runner.py.
- Review/docs agent: README.md and docs/engineering-review.md; independent review, no edits to other owners' files.

No deployment or merge in this task. No invented computed results, license claims or quantified productivity claims.
