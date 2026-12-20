# Verification evidence

| Claim | Reproduction | Scope |
|---|---|---|
| Linear Tet4 and Tet10 consistency | npm run verify:independent | Independent stiffness and stress recovery on shared bank loads plus analytical patches |
| Saturated confined settlement | node scripts/verify-biot-tet10.mjs and npm run verify:cross | Fourier and independent P2/P1 mixed FE comparisons |
| Elastic, plastic, flow, stability and dynamics primitives | npm test and npm run verify:sensitivity | Synthetic patches, load and mass residuals, monotone paths, energy and sensitivity |
| Public tasks | npm run benchmark:all | 45 A, 6 B, 3 C, official numeric grader. No judge |
| Repeatable execution | python scripts/audit-runs.py | Requires both local runs named by reports/benchmark-summary.json and reports/benchmark-isolated.json |
| S6006 schedule | TEAMG.md and npm run s6006:viewer | Daily accepted checkpoints, separate plastic retry evidence and playback |
| Application and MCP | npm run test:full | SDK stdio, job state, real browser and portable exports |
| AI performance | competition/test_evaluate.py | Contract and statistical tests only. No provider inference |
| Commercial comparison | interchange/test_import.py | Fixture import, mapping and workstation contracts. No licensed comparison |
| Experimental and field validation | validation/metrics.py | Calculation-only metrics. Three upstream field tasks do not qualify a site |
| Engineering approval | External review | No release by software |

See [baseline](BASELINE_RESULTS.md), [numerical review](NUMERICAL_REVIEW.md) and [final validation](FINAL_VALIDATION_REPORT.md). VERIFIED labels in the inherited capability matrix apply to the named checks alone.
