# GeoFlow AI engineering workbench

Run `npm run dev`, then open http://localhost:3000/. Use `npm run build` to prepare the static web tree in `dist/` and standalone legacy studios. The dashboard requires HTTP hosting. The offline studio keeps its own solver version and works independently of the workbench or an AI provider.

## Riverbank

1. Inspect **Project** for the last valid inputs. The displayed section is a trial interpretation of S6006. Soil layer bases are elevations. The phase selector previews loads and prescribed water levels without solving. Drag to orbit, Shift-drag to pan and scroll to zoom.
2. In **3D studio**, open a project JSON or edit Soil, Materials, Loads & water, Mesh and Phases. Check input provenance before using the prescribed heads and stiffness values. Run all enabled cases with the green button. Editing an input invalidates results. Start with Coarse to check the setup, then compare Standard and Fine before interpreting changes.
3. Under Output choose a case, contour and deformation basis. **Actual ×1** applies unscaled displacements. Total is relative to the common reference, Increment is the difference from the parent and Absolute includes displacement from a stress-free configuration. The visual factor affects geometry and vectors. Probe and contour values remain in their labeled basis. Surface vectors are sampled and projected onto the screen. Click a surface to inspect a node and element. **Play cases** cycles through independent elastic equilibria with no time interpolation or construction memory.
4. Choose a Z station for a section normal to the bank axis. Section CSV includes a row per node per face and retains repeated nodes to preserve element stress jumps. Internal sections use the element on the lower-Z side. The CSV uses tensile-positive stress and metres for displacements. Pay attention to compression-positive normal stress plots and millimetre legends.
5. Save PNG, project JSON, full results JSON and phase CSV as needed. Use **Report EN** or **รายงาน** for an HTML calculation sheet. Open it and print to PDF. Save the session audit before reloading. The audit records selected events in memory, up to 500 entries. It is not a signed record.

## Analysis and checks

- **Assistant** accepts explicit parameters, for example `Consolidation H=5 m E=10 MPa nu=0.3 k=1e-8 m/s q=50 kPa duration=30 d`. Review the parsed SI values and assumed storage and Biot coefficient. Run to obtain a confined, single-drainage Tet10/Tet4 solution, mesh and time-step checks and an analytical settlement comparison. Export JSON before leaving. Other requests may need the CLI, additional inputs or a different formulation.
- **Drawdown** shows precomputed S6006 daily histories. Review failed attempts alongside completed scenarios. The observations are numerical model outputs. No allowable rate has been established.
- **Verification** runs five local reference checks. **Benchmarks** displays staged numeric summaries, environment, task failures and TEAMG definitions. Rebuild or restart after generating new summaries. A dash denotes missing information. Import comparison JSON to inspect authorized solver comparisons or paired agent statistics. The browser displays supplied values without attesting their source.
- The other project tools launch separate studios with independent inputs. They do not inherit edits automatically. Structural members, general borehole interpolation and full coupled 3D construction history are outside the layered elastic editor. Obtain independent engineering review before design use.

## Browser regression

With Python Playwright and Chromium installed, run `python scripts/workbench-browser.py`. It starts a temporary local server and writes evidence under ignored `runs/browser/`. Run `node scripts/workbench.test.mjs` to check section integration and report safeguards.

## Site records

**Boreholes.** Use **Site records → Load synthetic example** or import unquoted UTF-8 CSV matching `teamg/templates/borelogs.csv`. Only open data authorized for local processing. Edit the table text and select **Validate & plot**. Select the log by case and borehole ID. Input depths increase downward, start at zero and must be contiguous. The collar and all intervals of a hole must share source, coordinates and vertical datum. The editor converts each column independently using the exact header suffix. For example, `base_depth_ft` means international feet (0.3048 m) and `ground_mm` means millimetres (0.001 m). The plotted base elevation equals ground elevation minus base depth. The log JSON includes the original CSV and normalized records.

Assign a material to each interval. Only exact material IDs are preselected. Confirm the studio datum by typing the matching identifier. For the synthetic example only, this is `Trial-MSL`. The browser cannot verify a survey datum or transform geographic coordinates. Export a separate trial project and import it in **3D studio** to inspect the mesh before running. Mapping extends a single log horizontally and requires 1–8 intervals, each at least 0.25 m thick, spanning the existing crest and model base exactly. The project uses the latest valid studio geometry, loads, phases and material properties. Confirm these independently. No lateral correlation, extrapolation or calibration is attempted.

**Members.** Edit the structural CSV or import using the displayed header. Assign each member a source, start and end phase, model XYZ endpoints in m, modulus in GPa and section dimensions in mm. Active phases are the contiguous enabled list including both endpoints. Rectangular beams, struts and wall strips use A = bh and I = bh³/12 about the centroidal axis parallel to width. Solid circular piles use A = πd²/4 and I = πd⁴/64. See the standard area moments in the mechanics of materials tables of the NCEES FE Reference Handbook. The exported JSON includes SI properties, EA, EI, original input and a project hash. Review section orientation, cracking, effective stiffness, connectivity and staging separately. This is an inventory of gross properties. No structural stiffness enters the soil solution.

**S6006 retries.** The drawdown selector includes unresolved experimental plastic attempts. Plastic retries for B–F use a Krylov target of 0.02 and a limit of 64, and are separate from the initial attempts. Elastic ×2 runs are time-step sensitivity checks on the same mesh. Daily tables record the selected run only. Successful numerical convergence does not establish an allowable rate.

Run `npm run s6006:viewer` and reload Drawdown for the local 3D plastic history of scenario E. Check the displacement scale and time label. Fractional days are visual interpolation.
