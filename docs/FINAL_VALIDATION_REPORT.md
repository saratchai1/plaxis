# Validation record

**Integrated command** · `npm run test:full` exited successfully on Linux x86-64, Node 24.22.3, Python 3.12.14, NumPy 2.3.5, SciPy 1.17.0 and Clarabel 0.11.1. The adjacent upstream checkout was present.

| Automated suite | Passed | Failed | Skipped |
|---|---:|---:|---:|
| Node legacy and recovered comparison | 319 | 0 | 0 |
| Node MCP integration | 3 | 0 | 0 |
| Node model and job lifecycle | 6 | 0 | 0 |
| Node TEAMG | 6 | 0 | 0 |
| Node workbench | 5 | 0 | 0 |
| Python legacy | 26 | 0 | 0 |
| Python benchmark runner | 8 | 0 | 0 |
| Python competition | 6 | 0 | 0 |
| Python numerical | 34 | 0 | 0 |
| Python field metrics | 2 | 0 | 0 |
| Python interchange | 9 | 0 | 0 |
| **Total** | **424** | **0** | **0** |

Build, benchmark executions, browser sessions and repeated checks are excluded from this count. Clean-copy setup used a new virtual environment, local wheels, the nested npm lockfile and 95 installed packages. The clean suite passed before the final additional parser regression. The integrated run includes the additional check. No LLM inference, deployment or license verification was part of this run.

- Build, legacy review and geotechnical ZIP packaging, CRC and portable comparisons passed. The reference example used 6,622 nodes, 4,125 elements and six enabled phases. Maximum solver relative residual was 9.91×10⁻⁹. Four bundled worker paths matched the source.
- Chromium exercised a trial borehole import, structural properties, six-phase Tet10 calculation, motion, sections, mesh views, images, language-specific HTML, CSV, JSON reimport, PDF printing, column job, benchmark dashboard, failure display and mobile width. Browser verification loaded the real 31-state viewer, advanced days, checked the interpolation label and selected day 30. Screenshots were inspected in runs/browser. The PDF check uses browser printing of the exported markup. Direct offline file opening and other browsers require workstation checks.
- SDK stdio requests covered every advertised tool. Invalid dimensions, unsupported capabilities, timeouts, retries, cancellation, invalid paths, evidence tampering, injection-sensitive output, mesh input and nonconvergence paths have negative tests. This is targeted defensive validation. No network-service security assessment was performed.
- The runner staged and scored both 54-task runs. See [benchmark results](FINAL_BENCHMARK_REPORT.md). Sensitivity and independent settlement comparisons are separate from task grades. CPU timings and process RSS apply to these jobs only.
- Earlier sandbox pipe restrictions blocked the original manifest check, package builder and CLI test. The fingerprint and archive lists now use positional JSON. The CLI and MCP subprocess tests were rerun with working local IPC. Earlier plastic nonconvergence records remain in the [scenario reports](TEAMG.md).

Review the [release limitations](KNOWN_LIMITATIONS.md). A passed regression suite does not authorize construction.
