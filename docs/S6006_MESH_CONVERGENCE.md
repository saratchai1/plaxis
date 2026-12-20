# S6006 · Space and time discretization

**PARTIAL.** The deformation maximum changes less with step size than with spatial resolution. There is no demonstrated mesh-independent local gradient, plastic localization or drawdown-rate ranking.

## Spatial study

One-day linear ramp with 0.25 d maximum step. Elastic and coupled Mohr-Coulomb controls use the same hydraulic materials. Plastic controls use the tighter existing Krylov target 0.02 and 64-vector limit across all variants. Relative force and fluid acceptance limits remain 1e−6 and 1e−7. At this resolution the tighter baseline changes the original A endpoint from 9.71879057 to 9.71879064 mm.

The mesher inserts slope and layer breaks before triangulation and extrusion. The intermediate mesh splits existing layers at 89.5 and 97 m. The fine mesh adds 87 and 94.5 m. This concentrates vertices in the toe shear region near the 86 m interface, at the receding water boundary, and above the 94 m interface. Splits retain the parent material. A test checks volume by material. The meshes are non-nested sectional refinements. The along-bank subdivision count remains two. No uniform 3D refinement or asymptotic rate is inferred.

| Tet count | Elastic peak mm | Plastic-model peak mm | Peak vertical mm | Probe kPa | Peak gradient | Maximum plastic history increment |
|---:|---:|---:|---:|---:|---:|---:|
|354|9.26986|9.71879|5.6666|112.170|1.960|0.003412|
|462|9.23154|9.90695|5.6383|112.020|2.008|0.003722|
|576|9.21547|9.82447|6.1884|111.661|2.998|0.006257|

All columns except the elastic control come from coupled plastic solves. Pressure is sampled at fixed coordinates (21.25, 86, 10) m by Tet4 interpolation. The two refined models' native nearest node would shift x to 22.5 m. The envelope moves from (21.25, 96.5, 20) m to (18.75, 95.5, 0) m to (19.375, 95.75, 15) m. The last displacement change, −0.08248 mm, alone exceeds the six-duration spread. Increasing local gradient and peak plastic history warrant more local resolution and regularization studies. The 576-element case took about 205 s against 44 s for 354 elements under concurrent CPU load. These are wall times, not scaling estimates.

## Subdaily step study

| Max step h | Accepted steps | Elastic peak mm | Plastic-model peak mm | Probe kPa | Peak gradient | Face outflow m³ |
|---:|---:|---:|---:|---:|---:|---:|
|6|4|9.26986|9.71879|112.170|1.960|1.1465|
|3|8|9.26983|9.72125|112.177|1.963|1.0256|
|1.5|16|9.27006|9.73288|112.185|1.974|0.9677|

The plastic peak differs by about 0.145% from 6 to 1.5 h. The last difference is larger than the first. The exposed-face discharge changes by about 16%, as the moving river and atmospheric boundary exchange nodes. A small displacement change does not establish hydraulic time independence. Resolve node emergence times, refine the exit region and compare reaction ledgers before extending conclusions to all six durations.

Two initial mesh setup attempts failed validation before assembly. Decimal-point layer IDs were invalid and an attempted ten-layer model exceeded the eight-layer mesh cap. The failed inputs remain locally in `runs/r17/failed-mid.json` and `failed-fine.json`. Integer decimetre identifiers and four additional breaks obey the unchanged validator. No acceptance thresholds were relaxed.

See `reports/s6006-sensitivity.json` and [reproduction](S6006_ENGINEERING_REVIEW.md).
