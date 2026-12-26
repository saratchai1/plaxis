# Round 35 · Adaptive reduction and CU calibration

    python -m general < examples/v7-adaptive-wall.json > adaptive.json
    npm run verify:soil35

The second command runs seven focused tests and rebuilds runs/soil35. Open report.html offline. The two JSON files retain the numerical evidence, cells.csv contains fifteen CU comparisons and months.csv contains four monthly checkpoints for each of four nested meshes. The lab study never changes the wall inputs.

## Adaptive section

Use wall_adaptive with units SI, a section containing the entire [flood_wall model](V7_CU_DRAWDOWN.md), levels from 2 through 6 including the original mesh and a fraction strictly between 0 and 1. Use an unextended unsplit section. Stage staticCheck flags select wet checkpoints. The final stage defaults to checked. The example uses the [Round 33 layer and geometry assumptions](V7_SOFT_SOIL_WALL.md), consistent transfer, positive x to the right, positive y upward, water depth 1.4 m outside and zero inside. Each pass replays 90 construction days, one filling day and four 30-day holds from the original K0 state. No interpolation of plastic history.

Each static trial solves a plane-strain Mohr–Coulomb equilibrium problem over the whole section, reducing c, tan φ and interface friction by the same factor. Fix pore pressure and use a rigid footing at collapse. The additive shear-strength slack is the optimization objective. The new dual checks recompute stationarity, second-order and nonnegative cone feasibility, the strength multiplier sum and the objective gap in scaled units with a 1e−6 tolerance. Keep a negative primal slack below the transition and positive dual objective above it. Report both in Pa. Only Solved is accepted. These numerical tests support a discrete interval, without a rigorous continuum bound.

Stationarity in the common slack gives a unit sum for the first dual coordinates of the yield cones. Sum the four triangles per cell at the upper endpoint, then average across the selected stages. These sensitivities indicate where changing shear strength matters. They do not estimate displacement error. Rank the horizontal and vertical bands separately by summed sensitivity, taking the shortest prefix reaching the requested fraction (0.55 here). Pair symmetric exterior strips. Keep uniform beam segments and uniform vertical end faces, doubling each group if marked.

refinedSection is the final standalone flood_wall input. mesh.splits records zero-based side indices outward from the base and rows downward from its underside, relative to the mesh before each split. base and faces are Boolean doubling flags. Refinement preserves the wetted extent, layer interfaces and original grid points. Fail on invalid indices, duplicate cuts, more than 64 side, base or face intervals or a bounding rectangle above 1500 elements. refinement records the SHA-256 of each deck, cell count, stage index, elapsed seconds, crest displacement in m, excess uplift in N/m and static interval. The last mesh retains all coupled states.

## Monthly comparison

Reference values follow [SUT project](https://sutir.sut.ac.th/jspui/handle/123456789/7734) figures 4.28–4.31 on printed page 87. See the Round 33 notes for the conflicting fourth-month text and the [Thai article](https://www.ojs.kmutnb.ac.th/index.php/jote/article/view/5451). Reported FS and the GeoFlow static interval use different models. midpointGap is simple subtraction for comparison. Original PLAXIS phase files are unavailable.

| Month | Reported FS | 672-cell static interval | Crest mm | Uplift kN/m |
|---|---:|---:|---:|---:|
| 1 | 6.730 | 5.230–5.234 | −22.79 | 9.081 |
| 2 | 6.692 | 5.184–5.188 | −23.19 | 9.133 |
| 3 | 6.657 | 5.191–5.195 | −23.28 | 9.088 |
| 4 | 6.717 | 5.199–5.203 | −23.31 | 9.050 |

Month 4 midpoints at 276, 336, 432 and 672 cells were 7.018, 5.592, 5.299 and 5.201. Marking concentrated on the faces and adjacent strips. A separate test doubled the base discretization and bisected the first two rows beneath the footing. With 828 cells the interval moved to 4.660–4.664 and crest displacement to −24.95 mm. This shift exceeds the last adaptive change. The mesh is unresolved. globalFS remains null and designApproval false.

## CU screening

Keep the [Round 34 stress history](V7_CU_DRAWDOWN.md) and hole-specific material inputs. Fit one dimensionless M in [1.01, 2.5] by minimizing mean squared q discrepancy in kPa² over twelve peaks from four holes. Use the constant-volume plateau to fit. Run the excluded hole through the coupled cell solver at all three pressures. Require peak agreement with its analytical plateau within 0.0001 kPa. Repeat for every hole. ratio is M divided by the MC compression slope. excess_kPa is final excess pore pressure.

| Confinement kPa | Original MAE kPa | Shared M, omitted-hole MAE kPa |
|---|---:|---:|
| 50 | 5.80 | 4.76 |
| 100 | 4.17 | 7.99 |
| 200 | 27.14 | 5.42 |
| All | 12.37 | 6.05 |

A trial sharing M divided by the MC slope gave 7.35 kPa overall. Choosing a shared M after inspecting these data makes this exploratory. The omitted peaks do not enter the corresponding fit, but c and φ come from related tests and all five holes share one site. Peak readings are approximate. The 100 kPa error increased. Independent pressure histories, raw pore-pressure curves and external validation remain necessary. Preserve the original default M.
