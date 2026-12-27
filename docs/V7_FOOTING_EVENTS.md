# Round 36 · Footing resolution and nonlinear events

    python -m general < examples/v7-footing.json > mesh.json
    python -m general < examples/v7-wall-search.json > search.json
    npm run verify:soil36

The last command runs ten unit tests, rebuilds runs/soil36 and checks the offline Thai report in Chromium. Use single-threaded BLAS for repeatable timings. See [Round 33](V7_SOFT_SOIL_WALL.md) for the Nava Nakorn sources and assumptions, [Round 34](V7_CU_DRAWDOWN.md) for hydraulic work and [Round 35](V7_ADAPTIVE_WALL.md) for the static reduction. SI input. Plane strain, x right, y up. Resultants per metre out of plane. The examples assume 1.40 m external water depth and zero interior depth for 120 days after the one-day filling ramp. No design approval or verified global safety factor.

## Resolution under the footing

Optional positive footingTarget (m) in wall_adaptive adds geometric passes after the requested sensitivity levels. Bisect every overlong row starting within one footing width below the underside and mirrored overlong side strips starting within one width of either face. Double the number of uniform beam segments if their length exceeds the target. Preserve original nodes, corner connections, all layer boundaries and the hydraulic reach. Each mesh starts from the original balanced state and repeats the full service history. The combined six-split budget and existing mesh limits apply. An unreachable target raises an error.

The example specifies three sensitivity levels and 0.21 m. mesh.csv gives elapsed seconds, zero-based stage, static reduction bounds, crestUx in m and baseUplift in N/m. The 432-cell interval was 5.297–5.301. The last two grids, 924 and 1120 cells, gave 3.949–3.953 and 3.855–3.859. Crest displacement changed by 0.009 mm to −25.066 mm. The interval midpoint changed by roughly 2.4%. This is still an unresolved mesh dependence. The target controls spacing, without an error guarantee. The rigid static problem and flexible nonlinear path have different admissible fields.

## Nonlinear search

Optional failureSearch on flood_wall takes dimensionless maximum (above 1 through 30), step, tolerance (at least 1e−5 and smaller than step), and drift (positive through 0.2). At most 100 nominal steps, 160 trials and 1200 mechanical unknowns. Status and interval belong to the search. The main converged flag describes the service history. Inspect the full trial log before use.

Freeze final pore pressures and continue on copies of the accepted stress, cap, displacement and slip histories. Divide original c, tan φ and contact friction by the current factor. Soft Soil keeps the cohesion shift c cot φ. For each trial require the usual Newton residual and unchanged pressures. Reject and halve a step on solver failure or a detected event. Retain the reduced increment after a successful retry. Only accepted states advance history. Failure at tolerance returns unresolved without a numerical interval. A trial budget exit reports trial_limit. A successful sweep to maximum returns no_event. An initial trigger returns initial_event with its cause in initial.event.

In order, the monitored events are loss of all compressive underside reaction, mobilization of the integrated underside friction capacity in one direction (within 1e−8 of unity), negative second-order work and the requested change in crest displacement magnitude |ux−ux_service| divided by footing width. Compute the smallest eigenvalue of the symmetric free mechanical tangent after diagonal congruence scaling by inverse square roots of absolute diagonal entries floored at 1e−12. Require eigenpair residual below 1e−7. Values below −1e−8 flag negative work. This is a local diagnostic on the converged active set. It does not establish a global mechanism. Neither loss of nonlinear convergence nor friction saturation proves collapse. collapseConfirmed remains false, globalFS remains null.

searches.json contains the factor history on a 104-cell screening grid, crestUx and maxGap in m, baseNormal in N/m, normalized frictionUse, drift and residuals. The 1% additional drift screen triggered at 2.734375–2.75. With an exploratory 8% drift ceiling the friction limit arrived first at 5.40625–5.421875 for both 0.5 and 0.25 initial steps. The side faces can still transmit load. The two drift ceilings are study controls, without a project acceptance criterion. No negative work was required to trigger these events. Small-strain and mesh limitations apply.

## Contact sensitivity

wall.baseEI optionally overrides only footing bending rigidity (N·m² per metre strip). Default E t³/12. Keep axial stiffness, weight, geometry, wall stem and soil unchanged. The 312-cell study varies one parameter at a time by 0.5 and 2 about EI = 136 MN·m² per metre, kn = 100 MN/m³, kt = 50 MN/m³ and friction coefficient 0.45. contact.csv gives the maximum absolute beam end moment, signed crest, maximum bottom opening, uplift and underside contact response. Cumulative water error uses m³/m.

The baseline crest was −21.936 mm. Halving and doubling kn gave −23.921 and −20.850 mm. The corresponding EI cases gave −21.947 and −21.930 mm. Across this sample the largest crest range was due to normal interface stiffness. This ranking is conditional on geometry, mesh and the input range.

## Intermediate CU pressure

cu_kPa.csv uses kPa for p, plot, old, new and final excess pressure. The five holes and approximate peak readings come from the [SUT project](https://sutir.sut.ac.th/jspui/handle/123456789/7734) via crossv6/soil33.py. Use an initial cap equal to the initial 50 kPa confinement (OCR 1). For each omitted hole fit M separately at 50 and 200 kPa by minimizing mean squared plateau error on four other holes in [0.95, 2]. Interpolate M linearly with target confinement between these endpoints and keep it constant throughout each specimen history. The fitting excludes all 100 kPa peaks. The excluded specimen still uses its own compression and shear parameters. Check all 15 coupled peaks against the constant-volume plateau within 0.0001 kPa.

| Confinement kPa | Round 35 MAE kPa | Round 36 MAE kPa |
|---|---:|---:|
| 50 | 4.76 | 4.22 |
| 100 | 7.99 | 1.59 |
| 200 | 5.42 | 4.08 |
| All | 6.05 | 3.30 |

Both the assumed initial cap and the empirical choice of M changed. These curves informed development. The same-site data and related estimates of c and φ preclude blind validation. Do not extrapolate the interpolation outside the tested range. The wall and default material parameters remain unchanged.
