# Verification record — GeoFlow 0.1.0

Date: 28 November 2026. Scope: repository issue #1, PLAXIS 2D batch automation workbench.

## Automated checks

- `npm test`: 15 JavaScript tests and 26 Python tests passed.
- JavaScript/Python manifest fingerprints agree for Thai text, 0.000001, integral parameters, and large fractional values.
- The actual standalone runner source, embedded with a browser-format manifest, executes in dry-run mode without importing or connecting to PLAXIS.
- Native adapter tests use a mocked API. They verify Save As before parameter writes, retained source content, explicit phase selection, exact material/phase mapping, native failure handling, node-result extraction from Service, output provenance, and case failure isolation.
- `node --check web/app.mjs` and `python -m py_compile runner/geoflow_runner.py` passed.
- `npm run build` produces the static workspace and the standalone runner without external frontend packages.

## Browser verification

Performed using a live local preview in Chrome:

| Interaction | Observed outcome |
| --- | --- |
| Set baseline friction angle to 55 degrees | Field-specific error; Python and JSON export disabled |
| Restore valid angle and generate a five-value phi sweep | Five explicit cases with unique IDs appeared |
| Download Python from the workbench | Browser download completed and success message appeared |
| Import an illustrative result bundle matching the five-case manifest | Result comparison displayed; prominent sample label; failed case had no numerical values |
| Change an input after result import | Old result table withheld; stale-data explanation shown; report printing disabled |
| Import baseline manifest again | Three-case baseline restored with pending native results |
| Responsive check in a 390-pixel iframe viewport | No document-level horizontal overflow; case table/nav scroll within their own containers |
| Narrow-screen icon controls | Parameter sweep and Add case retain accessible names |

No application-origin JavaScript error was observed during these interactions. Browser extension metadata errors were unrelated to the application. Responsive iframe verification does not replace physical-device testing.

## Native verification still required

No licensed PLAXIS installation is available in the development environment. No live native model was opened, calculated, or accepted. All numerical data used in browser verification was explicitly marked `illustrative` and is excluded from repository examples.

Before adopting the runner for project work, complete the procedure in [engineering-review.md](engineering-review.md) using the team's installed PLAXIS version and one reviewed template. Verify native material validation response format, calculation scheduling/status, Service displacement extraction, and the Safety convergence/failure mechanism against a manually run baseline. Record that installed version and outcome.

Current template hashing covers only the source `.p2dx` file; see the documented companion-file limitation. A raw reached SRF is always a candidate requiring engineering review.
