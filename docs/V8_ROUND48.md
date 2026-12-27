# Round 48 · Wall mechanisms and independent circular slip study

Run `npm run verify:wall48` with the project Python environment active. The offline driver saves all eight cases, rejected trials and summary.json and the Thai Round48.html report under runs/round48. It preserves the service geometry, material assumptions, staged water history and limits in [Round 47](V8_ROUND47.md). The graded meshes used for reduction have 1008 and 1400 elements. They differ from the larger service-only convergence study.

## Interface and mechanism

Use SI and one metre out of plane. x right, y up. Pressure is frozen at day 211. Reduce c, tan φ and contact friction μ by the trial factor. The maximum search factor is 8, diagnostic drift cutoff is 0.20 times footing width and factor tolerance is 0.025 (0.005 for smoothSmall). No cutoff here is a design criterion.

At each converged trial check unilateral normal stress and the local Coulomb inequality. Independently sum the horizontal plate forces from contact tractions and nodal tributary lengths. The check uses signed basal shear minus the left normal increment plus the right normal increment plus the exterior water thrust. Side increments include excess pressure and remove the initial lateral preload. Report signed shear, absolute shear integral, reduced capacity, loaded width, width at the friction bound and maximum absolute accumulated slip variable at currently loaded nodes. Slip can include relative motion during earlier opening. Opposing shear contributions can cancel in the resultant.

Track incremental engineering plastic shear at the same Gauss point across two consecutive accepted steps. Use the smaller of the two amplitudes at each point, then require an edge-connected path of cells from a basal edge to a ground-surface edge. Record first occurrence at 0.00005, 0.0001 and 0.0002. No trial rejected during step cutting contributes. This is sensitive to increment size, cell size and the early termination rule. A missing path means only that the search stopped without detecting persistence.

Resolve the minimum symmetric tangent mode before committing contact slip. Project the interface and beam tangents along that same diagonally scaled eigenvector. The remainder is the soil contribution. These are normalized work terms. A non-associated sliding tangent can have a negative symmetric part. This diagnostic alone cannot show a through-soil failure.

| Cells | μ | Initial step | Service shear use | First event interval | First persistent band at 0.0001 |
|---:|---:|---:|---:|---|---|
|104|0.45|0.5|38.89%|Friction 5.4063–5.4219|4.50|
|312|0.45|0.5|32.83%|Friction 5.0938–5.1094|4.00|
|1008|0.45|0.5|19.86%|Negative work 1.2813–1.2969|None|
|1008|0.45|0.125|19.86%|Negative work 1.2813–1.2969|None|
|1400|0.45|0.5|19.07%|Negative work 1.2813–1.2969|None|
|1008|0.30|0.5|26.08%|Unresolved after 2.65625|2.625|
|1008|0.30|0.25|26.08%|Unresolved after 2.66016|2.625|
|1008|0.60|0.5|16.87%|Negative work 1.3906–1.4063|None|

At μ = 0.30 both step sizes give a persistent path at 2.625 at all three thresholds. The last rejected factors are 2.671875 and 2.6640625, respectively. Line search failure after 2.65625 or 2.66015625 leaves collapse unresolved. Across the eight histories the absolute horizontal balance residual is below 1e−8 N/m for all converged reduction trials.

At 1008 cells and μ = 0.45, basal shear is −2.000 kN/m and available resistance 10.070 kN/m at service. Side increments of 14.964 and 7.350 kN/m carry most of the 9.614 kN/m horizontal thrust. At the upper event endpoint the basal resultant uses 25.76% of capacity. Normalized interface work is −0.022489, soil +0.020431 and beam +0.000006. The negative direction is dominated by contact. A matching interval across two meshes does not establish global collapse.

## Independent calculation

The first calculation uses only geometry, material inputs and assumed water heads. Follow the ordinary method of slices in [USACE EM 1110-2-1902, Appendix C, equation C-12](https://www.publications.usace.army.mil/Portals/76/Publications/EngineerManuals/EM_1110-2-1902.pdf). Integrate saturated soil weights with concrete replacement, a line load for the stem at x = 0 and water over the exterior. The base of every accepted circle clears the embedded foundation. Positive driving moment is clockwise. Add lateral water thrust times the vertical lever arm from the circle centre to the water resultant, divided by radius, to the driving sum.

For each slice of horizontal width b use effective normal (W − u b) cos α and cohesion times b / cos α. Use the strength of the layer at the arc and split at all layer crossings. The independent water assumption is hydrostatic plus a linear excess head transition from zero at the toe to full head at the heel, constant outside. A second sensitivity study interpolates the graded FEM excess pressures bilinearly. Only the latter shares a solved field. Exclude circles crossing the slot, exceeding the domain, having centres at or below the water thrust, having nonpositive driving or tensile effective normals. The shaft and footing move with the soil. This family cannot model interface sliding or noncircular mechanisms.

Search 1296 trial geometries, then three local refinements. Doubling initial slice counts through 640 gives the following sampled minima.

| Slices | Independent head | FEM pressure |
|---:|---:|---:|
|80|9.91050|9.76779|
|160|9.91078|9.76814|
|320|9.91086|9.76823|
|640|9.91088|9.76825|

Analytical checks include a symmetric φ = 0 soil arc with known integrated resistance and water moment, a single inclined slice, cancelling interface tractions and a synthetic indefinite interface tangent. Slice resolution does not prove that the global minimum was found.

## External comparison

Only after the searches, compare with [the published Type 3 analysis, Figure 9](https://www.ojs.kmutnb.ac.th/index.php/jote/article/download/5451/3748). It reports 6.717 at +5.20 m MSL after four months. The local +3.80 m grade remains assumed. The restricted circular results exceed the published number, while the observed FEM stopping events occur earlier. The different quantities do not bracket a verified factor. No calibration to the reference, no global relative error, globalFS remains null and designApproval remains false.
