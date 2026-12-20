# Tier C field case models

The development adapter in `numerical/field.py` uses only the public problem JSON and stated quantities. Pinned input hashes and output keys are checked by `numerical/solve.py`. The three cases are independent exploratory predictions from reduced models. There are no measurement series, fitted parameters or licensed solver runs in this adapter. Engineering design approval requires a separate review. Three field histories do not support generalization to other sites.

All three adapters use kN, m, kPa, days and positive-down depth internally. Permeability in the supplied data is in m/day. The vertical datum is the ground surface. Initial total stress is integrated layer by layer. Effective vertical stress subtracts supplied linearly interpolated pore pressures or hydrostatic pressure beneath the initial head. The local fields are retained by the development runner. The JSON histories document discretization and residuals.

## Sukhumvit IN4

A Hermite beam strip represents the long wall at mid-span. Its ends are free. The plate rigidity per metre is E d³ / [12(1−ν²)]. At each cut, remove pit-side reactions above formation and cap residual pit water by the new hydrostatic profile. Apply K0 pressure on the retained side. Below the cut the pit effective vertical stress decreases by the removed weight adjusted for water. Its initial horizontal stress changes by νur/(1−νur) times this effective stress change. A full-width elastic slab is represented by EA over the half-width to the symmetry plane. Each slab starts unstressed at its casting position. This leaves displacement unchanged on the final slab installation.

Spring stiffness per unit depth is E/L from the elastic transfer length L = (4EI/E)^(1/3), using Eur for unloading outside and E50 for compression inside. Both use the supplied exponent and K0 effective stress with a 10 kPa shallow reference floor. Rankine active and passive bounds constrain effective pressures independently of water. Springs act on tributary lengths. The piecewise linear residual is solved by Newton steps with backtracking. This approximates effective stress unloading, omits HS plasticity, neglects time-dependent drainage and interface slip, and cannot resolve 3D corners or column effects. Initial bilateral springs with no pressure limits and no toe unloading gave 8.86 mm on the fine mesh. These constitutive and excavation assumptions strongly influence the prediction.

## Muar

A 2D plane strain Q4 mesh spans the half-width to 80 m and the four supplied layers. Use two-by-two Gauss quadrature, symmetry, an outer roller and fixed base. The top drains only during the consolidation intervals. Other faces are impermeable. A staged strip load per lift replaces the fill. The monolithic Biot system balances effective stress and pressure forces. The storage block integrates the element pressure fluctuation about its mean, divided by 2G, to stabilize equal-order interpolation. The Darcy block uses horizontal and vertical mobilities k/9.81. Each undrained lift preserves fluid content. Backward Euler advances the following 8.75 days. Force and fluid backward errors use separate row scales. Stored fields include horizontal and vertical displacement and excess pressure at the end of consolidation under 4 m.

This is an elastic approximation to a critical-state material. For initial effective vertical stress s, use a stress increment max(s,10 kPa) and compute the logarithmic volumetric strain increment from κ* up to the preconsolidation stress s + POP and λ* thereafter. The bulk modulus is the corresponding mean effective stress change divided by the strain increment at constant K0. Recoverable shear uses G = 3(1−2νur) p′ / [2(1+νur) κ*]. A trial using the virgin compression secant to set both moduli predicted 0.660 m on the fine mesh and omitted the distinct elastic swelling response.

At each undrained lift evaluate trial circular arcs with origin-side intersections at x=0–14 m, outside intersections at x=20–34 m and sags of 2–13 m. The arc resistance uses element-average FE normal effective stress plus initial K0 confinement, zero tensile strength, c and φ. Compare its moment plus fill cohesion on the vertical trailing face below a Rankine tension crack against the exact strip load moment. The reported height is the preceding stable lift when the minimum ratio drops below one. Resolution is one 0.5 m lift. A failed screen is separate from solver nonconvergence. No full collapse solution, slip localization, consolidation plasticity or material calibration is claimed. A preliminary sensitivity using fully cracked and uncracked fill gave materially different failure brackets. A field decision would require constitutive strength reduction, parameter sensitivity and spatial refinement.

## SBIA TV2

A confined column represents the centre. Integrate vertical hydraulic conductivity with linear pressure elements and consistent compressibility mass. Pressure jumps by each uniform fill increment. Impose the stage membrane vacuum at the top and drain, seal the base and exchange pressure below the drain tip only by vertical flow. Use backward Euler with start-of-step tangent compressibility κ*/s or λ*/s above the preconsolidation threshold. The final settlement below each instrument is the depth integral of constrained logarithmic strain. No creep, unloading memory, lateral deformation or vacuum loss outside the stated drain resistance is included.

Equivalent radial exchange per unit volume is 8 kh (p + suction)/(γw D² F), where D is the tributary area diameter of the triangular grid. Hansbo's approximate resistance F is ln(D/dw) − 0.75 + (kh/ks − 1) ln(smear ratio) + π z (2L − z) kh / qw for depth z along a drain of length L. The data key dw is interpreted as diameter. Because the prose mentions radius, a second solve doubles dw and reports that sensitivity separately without overwriting primary fields.

## Numerical evidence and interpretation

| Response | Coarse | Refined |
|---|---:|---:|
| IN4 maximum mm |40.027|39.761|
| Depth m |17.000|16.875|
| Muar last stable trial lift m |6.0|6.0|
| Muar centre settlement m |0.19893|0.21359|
| SBIA surface settlement m |1.23236|1.23235|
| SBIA settlement at 3 m |0.84047|0.84006|
| SBIA settlement at 6 m |0.45622|0.45578|

Muar settlement changes by about 7% of the fine result between meshes. Its failure screen is particularly sensitive to fill resistance assumptions. The alternative SBIA radius convention gives 1.23758 m surface settlement. These differences quantify specified modelling choices only. No statistical estimate of measurement error is possible without observations and an uncertainty model.

Run `OPENBLAS_NUM_THREADS=1 python -m unittest discover -s numerical -p test_field.py` for synthetic profile, coupled patch, staged wall and drain checks. Run the Tier C development command for the actual inputs.

## Authorized observations

Use validation/observations.csv as a header for a private CSV outside the repository. Run `python validation/metrics.py FILE.csv`. Within a source, quantity and sample (station, phase and date), use a single unit and assign either calibration or validation. Repeated sample identities are rejected across splits. Fit only on calibration and freeze parameters before prediction. The tool scores validation rows only. Use the same units and sign for prediction, observation and optional positive standard uncertainty. Results include bias (prediction minus observation), mean and maximum absolute error, RMSE, range-normalized RMSE and mean absolute percentage error over nonzero observations. A zero range yields no normalized value. The RMS standardized error is available only for complete uncertainty records. It cannot separate model bias and correlated measurement noise. No raw instrumentation records were supplied here.
