# Plane-strain strength reduction

The `slope-griffiths-lane` adapter in `numerical/slope.py` follows the public dry homogeneous D = 1 problem. It reports the **last equilibrated factor** preceding loss of numerical convergence. This is an estimate of a limit under the stated constitutive and geometric assumptions. It is unsuitable as a certified factor of safety.

## Model

The slope rises from (0, 0) to (20, 10) m. Soil extends 30 or 40 m behind the crest. For D = 1 the rigid base starts at the toe and there is zero soil thickness in front of it. Empty ground outside the section carries no traction. The base is fixed in both coordinates and the rear edge has a horizontal roller. Weight is 20 kN/m³ per metre of out-of-plane width. E = 100,000 kPa, ν = 0.3, c = 10 kPa and φ = 20°. Stress starts at zero. Gravity is applied in two equal steps at full strength. There is no pore pressure, external surcharge or artificial prestress.

A six-node quadratic triangle uses the three permutations of (2/3, 1/6, 1/6) at equal weight. The consistent weight load enters the three edge midpoints. Displacement is positive right and up. The B matrix converts displacement to compression-positive engineering strain. Principal stresses include the independent out-of-plane component under plane strain. The stress order in the saved arrays is xx, yy, xy, zz. The effective stress equals total stress.

## Return, stepping and rejection

At reduction m, cₘ = c/m and φₘ = atan(tan φ/m). Set a = 1 − sin φₘ, b = 1 + sin φₘ and k = 2cₘ cos φₘ. In compression-positive major and minor principals, f = a σ₁ − b σ₃ − k. For positive f and zero dilation the smooth correction subtracts f/2 from σ₁ and adds it to σ₃. At edges, impose the repeated principal stress together with f = 0 and constant trace. Where the trial mean is more tensile than −cₘ cot φₘ, a zero-volume-change shear correction is impossible. The explicit apex cap is a modelling assumption. The history records all affected stations.

Each Newton step starts from the last committed stress plus the trial elastic increment. The numerical local tangent uses forward perturbations of 10⁻⁹ strain on active stations. A sparse unsymmetric LU solve and backtracking seek decreasing free-force residual. An accepted state must have a residual norm below 10⁻⁶ times the free load norm. A rejected state leaves the stresses and displacements unchanged. Increase m by 0.1 until rejection, then bisect to a factor interval below 0.0063. Evidence retains the entire residual history, iteration-limit and stalled-line-search diagnostics.

The final state also requires force balance, peak in-plane plastic shear above 10⁻⁴ and an increase by at least tenfold in maximum incremental displacement per unit reduction relative to the first strength step. These are numerical safeguards chosen to exclude isolated solver errors. They are neither geological acceptance criteria nor a proof of failure. In particular, local perfect plasticity and finite mesh orientation affect the failure mode. A different nonlinear strategy could equilibrate the rejected upper factor.

## Reproduced numerical study

| Cells through height | Crest extension (m) | Last accepted | First rejected above it |
|---:|---:|---:|---:|
| 8 | 30 | 1.39375 | 1.40000 |
| 12 | 30 | 1.36875 | 1.37500 |
| 16 | 30 | 1.35000 | 1.35625 |
| 16 | 40 | 1.35000 | 1.35625 |

The final 1,280-element mesh had 5,346 displacement DOFs. The free-force residual ratio was 5.60 × 10⁻⁷ and its vertical support resultant was 10,000.000005 kN/m against weight of 10,000 kN/m. The flexibility ratio reached 17.28. Peak plastic shear was 0.00884. The wide and narrower fine meshes gave the same bracket. The coarsest result differs by 3.24% of the fine factor, with local plastic shear exceeding 9% in the coarse run. Treat the coarse run as a mesh-sensitivity warning. The study does not demonstrate mesh independence.

Reproduce the mesh and boundary sensitivity separately from grading.

```sh
cd numerical
OPENBLAS_NUM_THREADS=1 python - <<'PY'
from slope import solve
for n, extension in [(8,12), (12,18), (16,24), (16,32)]:
    trace = {}
    solve(n,extension,trace)
    print(n, trace["crestExtension"], trace["bracket"], trace["relativeResidual"])
PY
python -m unittest test_slope -v
```

The regression suite checks a quadratic patch, constant-stress boundary traction, integrated gravity, Mohr–Coulomb faces and corners, the pure-shear Tresca limit, state rejection and reduction bracketing. Additional independent algebra checks appear in [the numerical review](NUMERICAL_REVIEW.md). The problem source is Griffiths and Lane (1999), *Slope stability analysis by finite elements*, Géotechnique 49(3), 387–403. No published outcome enters the FE solution.
