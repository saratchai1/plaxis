# Engineering workbench verification

The local application is available at [Calculations](http://127.0.0.1:3000/#calculate) after `npm run setup` and `npm run dev`. Reuse the same activated Python environment or set `GEOFLOW_PYTHON`. Install Playwright and a Chromium browser for the optional end-to-end tests.

```sh
python -m pip install playwright
python -m playwright install chromium
node --test --experimental-test-isolation=none scripts/workbench.test.mjs
python scripts/workbench-browser.py
python scripts/v6-browser.py
```

The original application still opens at Project. Use Calculations to select one of five templates, edit a project and click **Run calculation**. Every edit hides old results and disables stale exports. A second run of the same template overlays the previous history as orange dashes. Changing templates or resetting removes the comparison. **Save inputs** creates a small `geoflow-demo/1` JSON document. **Open project** loads these inputs only. The full JSON export is a distinct solver record.

## Observed browser results

Linux Chromium via Playwright, five fresh browser contexts. The numbers below come from the last solved state in each run. The last column is the largest absolute imbalance independently summed in the client from the edited run. The force check compares summed reactions with the applied load. For PVD the check compares surface settlement and accumulated drainage per unit area. For the bank it compares the sum of storage changes with the net flux through all boundaries at saved times.

| Case and reviewed capture | Edited input | Original mm | Edited mm | Peak imbalance |
|---|---|---:|---:|---:|
| [Synthetic Bangkok clay](v6/clay.webp) | 50 to 60 kPa surcharge | 26.989998 | 32.387997 | 5.82e-10 N |
| [Synthetic wall](v6/wall.webp) | 35 to 30 kN/m lateral load | 19.859228 | 17.022195 | 5.15e-8 N |
| [Synthetic PVD](v6/drains.webp) | 60 to 40 kPa vacuum | 1457.531210 | 1242.502755 | 6.06e-10 m |
| [S6006 elastic trial](v6/bank.webp) | 87.4 to 88.0 m final river level | 9.269865 | 9.269680 | 4.39e-8 m³ |
| [Synthetic pile](v6/pile.webp) | 500 to 600 kN head load | 2.201621 | 2.641945 | 4.37e-9 N |

- Clay uses confined, saturated linear plane-strain Q4 Biot consolidation, four columns, 16 vertical cells and 24 steps over 30 days by default. Observe top-centre settlement and bottom-centre excess pressure. The controlled Thai and English parser fills one layer using the Round 16 planner. Check the model and retain or edit the mesh and time steps before calculation.
- The retaining wall uses a 1 m beam strip, springs removed above the cut, a 100 MN/m toe spring, prescribed full-length lateral loading and one second-stage anchor. Read horizontal movement at the head, positive right. Earth loads are supplied inputs. The pile uses an axial bar with shaft and tip springs. Positive displacement denotes downward settlement.
- PVD uses a one-dimensional log-compression column with a radial drain sink, base sealed, vacuum at the surface and drain and a staged surcharge. The large predicted strains in this teaching example warrant a separate finite-strain investigation. No calibration to actual Thai sites was performed.
- The S6006 worker executes a fresh coupled, variably saturated **elastic** Tet10/Tet4 solve using the established trial geometry. It returns the spatial maximum of displacement magnitude relative to the initial state. A one-day ramp with four substeps and no hold is the default. The [six-scenario comparison](v6/comparison.webp) opens a separate precomputed **elastoplastic** investigation with its own source, dates and model assumptions. Do not infer an acceptable drawdown rate from either.
- The client re-sums balances independently of the solver's residual calculations. Neither small residuals nor input sensitivity establishes physical accuracy. Compare with the separate numerical and field validation evidence.

## Test coverage and deployment boundary

All eight focused Node tests passed. Both end-to-end scripts passed. The existing browser regression exercises site import, 3D calculation, playback, sections, audit, export, benchmark counts and mobile. The new regression tests all edited outputs, hidden stale results, Thai instructions, MCP handshake and tool listing, mobile replay and HTTP rejection of an invalid origin, a forged host, invalid model fields and an oversized body. An initial sandbox denied binding the local server. The successful runs used permission to bind loopback. Full-size captures remain in ignored `runs/browser-v6`. The six WebP images above are reduced captures inspected for chart labels, fields and layout.

Each project was checked for downloadable JSON, CSV, HTML, DOCX, PNG and VTK. The suite parses each DOCX archive and XML parts, checks the VTK connectivity and verifies the HTML calculation digest. PDF uses a browser print view. Chromium rendered that view to PDF in the test. Microsoft Word and physical printers were not tested. VTK exports final-state displacements in metres and available pressures in Pa. Bank VTK uses corner-node pressure mesh and corresponding corner displacements. The JSON retains the full mixed mesh, solver inputs and native units. The bank uses m, kPa and days. The Python models use SI. Y is up in VTK.

The web server binds 127.0.0.1 by default. The calculation, prompt and MCP routes accept only loopback same-origin JSON POSTs up to 8 KiB. The calculator accepts bounded numeric fields from four named templates and constructs ordinary engineering models before calling the same Python bridge as MCP. The bank worker runs in the browser. **Test MCP** starts a temporary local stdio client and closes it after listing registered tools. It does not check all capabilities or detect other clients. A static file server alone cannot provide these local Python or MCP features. Keep the service private. No remote deployment or external agent call was made.

## Final regression

The benchmark dashboard now switches between v5 task adapters, v6 data-only decks and isolated protocol trials. It hides provider scores for the deterministic client. The release regression checked 54 records in Track B, the isolated records separately, and the original tier filters. After mobile screenshot review, the graph canvas was made responsive. The additional 390 px test requires a chart height above 225 px, retains all labels and checks that the document fits the screen. A single-stage trace uses a centred point.
