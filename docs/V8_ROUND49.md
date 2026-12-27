# Round 49 · Nonlinear continuation and noncircular equilibrium

Run `npm run verify:wall49` in the project Python environment. This offline investigation writes six histories, all surface trials, summary.json and the Thai Round49.html report under runs/round49. The interactive wall still stops at its first event. Use [Round 48](V8_ROUND48.md) for the service case and previous stopping rules.

## Wall continuation

The 1008-cell plane-strain case uses SI, x right and y up. Settlement is positive downward. Integrate the 15 service increments with a 1.40 m exterior head at the end of 120 days of flooding. Freeze the final excess pressure and keep the load fixed. Reduce friction tangent, cohesion and interface μ by the factor. The fixed-factor starting paths are 1.125 and 1.25 at μ = 0.45, and 1.25 through 2.50 in increments of 0.25 followed by 2.625 at μ = 0.30.

Use a secant predictor in the plane of mean base settlement divided by 10 mm and dimensionless strength reduction. Correct the full free displacement vector and factor together on the hyperplane perpendicular to the secant. The bordered sparse solve uses a forward factor derivative with increment 1e−6 from committed history. Require both scaled equilibrium and hyperplane errors below 1e−8, a projected step shorter than twice its requested length, preserved pressure and admissible Coulomb tractions. Backtrack, then cut the step if the trial fails. Retain rejected trials without committing soil or slip. The fold test uses the analytical path x² + factor = 1. No fold is presumed for the wall.

For the alternative contact iteration, omit the derivative of sliding capacity with respect to closure in the search direction. Always recompute the traction using the true compressive force, including on opening. Compare the minimum work with the full and lagged tangents at the same accepted state. A positive lagged value cannot override a negative exact value. Neither proves collapse. At μ = 0.45 with step 0.05 the two algorithms reached 1.499974 and crest displacements differed by less than 1e−8 m. The exact minimum work remained negative there. Step 0.025 reached 1.499964.

The longer μ = 0.45 path (initial step 0.1) reached 2.942037 after 37 accepted and five rejected steps. The last accepted state had −37.581 mm crest motion, 33.208 mm settlement and 59.35% resultant friction utilization. Subsequent cutbacks reached the same constitutive obstruction as the μ = 0.30 runs. The projected arclength was cut below 1/16 of its starting value. This endpoint has no independent step-size convergence claim.

At μ = 0.30 initial steps 0.04 and 0.02 reached 2.662153 and 2.662568. The rejected predictors encountered a Mohr–Coulomb return failure at cell 111, point 2 (zero-based), beside the left footing corner. With zero dilation, the plastic correction cannot change mean stress. The compression-positive trial means of approximately −64.341 kPa are more tensile than the apex −64.335 kPa. These are rejected trial states. No strength cap was moved and no final collapse factor was inferred.

## Independent surface search

See the [USACE slope stability manual, Appendix C](https://www.publications.usace.army.mil/Portals/76/Publications/EngineerManuals/EM_1110-2-1902.pdf) and [comparison of Spencer and Morgenstern–Price](https://www.jstage.jst.go.jp/article/jls1964/34/1/34_1_15/_article/-char/en). The implementation uses effective interslice forces with known hydrostatic water forces separated. Spencer uses constant inclination. The MP shear-to-normal ratio is λ times a half sine over the horizontal span.

For each slice, take a compressive effective base normal N and upslope shear (c L + N tan φ) / F. Solve vertical and horizontal equilibrium recursively for N and the right interslice force. Close the final horizontal force and total moment by solving for F and λ. Reconstruct the effective thrust line and reject negative normals, noncompressive interior forces, thrust outside the mass, singular denominators or scaled residuals above 1e−8. A two-block test gives the known factor 2 and horizontal interslice force 1. The root search uses three initial guesses and reports the first numerically resolved root. Other roots may exist.

Each six-vertex polyline has separate left and right offsets and bend positions. It can follow the frictional underside without cohesion, descend through the upper soil, or reach the clay. Add knots at layer boundaries and footing edges. Use saturated weight, concrete replacement, a stem line load, exterior water and linear head transition below the base, independent of the FEM stress field. Resolve water resultants and moments on vertical faces. Treat the 0.50 m flooded vertical crack on the exterior as an unverified sensitivity case. Check nominal slice counts 48, 96, 192, 384 and 768, requiring changes below 1% at every successive comparison. Rejected, unresolved and sensitive paths stay in surfaces.json.

| Crack depth (m) | Method | Tested | Accepted | Smallest accepted factor |
|---:|---|---:|---:|---:|
|0|Spencer|1107|0|Unavailable|
|0|MP|1107|0|Unavailable|
|0.50|Spencer|1107|86|15.0809|
|0.50|MP|1107|62|14.9930|

43 paths passed both methods. Minimizing the larger factor on the shared set selected a surface 4.25 m deep with factors 15.1533 and 14.9930. No path following the underside survived all checks. High rejection and the restricted geometry prevent a claim of a critical global surface. The cracked case is not evidence that the real structure has a crack.

## Comparison boundary

The [published Type 3 wall](https://www.ojs.kmutnb.ac.th/index.php/jote/article/download/5451/3748) reports 6.717 at four months. The local ground datum of +3.80 m MSL is assumed. No admissible uncracked factor is available for a direct comparison. Neither the arc endpoints nor the conditional slice minima are design values. globalFS stays null and designApproval false.
