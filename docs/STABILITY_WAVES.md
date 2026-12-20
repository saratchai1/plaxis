# Dry slope reduction and surface-wave propagation

The [public model examples](../tracks/stability.json) supply geometry, material, loading and solver settings. The models can be changed without modifying `continuum/stability.py`. The solver uses only the model object and no task identifiers or score information. The T6 formulation follows the existing `numerical/slope.py` method with SI inputs, parameterized dimensions and a bounded search. The Q4 wave formulation uses analytical tensor-product element integrals and a parameterized finite time window. These migrations share numerical ideas with the previous solvers and do not constitute independent cross-platform verification.

```sh
OPENBLAS_NUM_THREADS=1 python -m unittest continuum.test_stability -v
OPENBLAS_NUM_THREADS=1 python - <<'PY'
import json
from general import solve
for deck in json.load(open('tracks/stability.json')).values():
    r=solve(deck['model'])
    print(r['model']['analysis'], r.get('bracket'), r.get('velocity'), r['relativeResidual'])
PY
```

## Dry homogeneous slope

Set `analysis` to `slope`. Geometry in metres defines height, horizontal run from toe to crest and horizontal crest extension behind the slope. The toe is at (0,0). The base lies at the toe elevation and is fixed in both directions. The distant vertical face is restrained horizontally. The upper surface is free. No material extends below the toe or in front of it. The inputs divisions and crestDivisions specify the number of partitions along the slope and extension. The cross section consists of six-node straight-sided triangles in plane strain with three-point area quadrature. The vertical weight per unit volume is unitWeight in N/m³. E and c are in Pa, nu is dimensionless and phi and psi are in degrees. Only positive cohesion and zero dilatancy are supported. Displacement axes are x right and y up. Stress and strain are compression positive. Gauss point stress order is xx, yy, xy, zz.

Gravity is incremented before reduction. At factor F the strengths are c/F and atan(tan φ/F). In the principal frame the Mohr–Coulomb surface is (1−sin φ)σ₁ − (1+sin φ)σ₃ − 2c cos φ = 0, with σ₁ the highest compression. The shear return preserves stress trace, treats double principal values explicitly and caps tension at the vertex where a zero-dilation return is impossible. Newton iteration uses a finite-difference tangent at active points and residual-decreasing backtracking. Accepted states require relative free force residual below 10⁻⁶. The final state also checks both global force components against total weight.

The search first advances in increments of step up to maximum and then bisects the bracket to the specified resolution. Failed trials never replace the committed stress state. The full history records their residuals and rejection reasons. A bracket is reported only if the increase in maximum displacement per factor increment is at least tenfold relative to the first successful reduction and peak plastic shear exceeds 10⁻⁴. These diagnostics can reject a usable trial, or detect solver difficulty unrelated to physical failure. The returned lastEquilibratedFactor is a numerical estimate mapped to the public problem's requested scalar. The upper bound is an unsuccessful numerical trial. Neither endpoint proves a safe operating limit or the actual failure mechanism.

### Mesh and boundary checks

The dry public model uses 10 m height, 20 m run, 20,000 N/m³ unit weight, E = 100 MPa, ν = 0.3, c = 10 kPa and φ = 20°. The bracket width below is determined by search resolution. Spatial discretization and the nonlinear procedure introduce separate uncertainty.

| Slope partitions | Crest extension (m) | Elements | Last equilibrated | Rejected upper | Free relative residual |
|---|---|---|---|---|---|
| 6 | 40 | 180 | 1.40625 | 1.41250 | 3.89 × 10⁻⁸ |
| 8 | 40 | 320 | 1.39375 | 1.40000 | 6.64 × 10⁻¹⁰ |
| 12 | 30 | 576 | 1.36875 | 1.37500 | 2.76 × 10⁻⁸ |
| 12 | 40 | 720 | 1.36875 | 1.37500 | 6.73 × 10⁻⁸ |
| 16 | 40 | 1,280 | 1.35000 | 1.35625 | 5.60 × 10⁻⁷ |

At 12 partitions, extending the crest by 10 m left the bracket unchanged. The last mesh refinement shifted the lower factor by 0.01875, larger than the bracket width. Mesh independence has not been established. On the finest mesh, line search stalled at 1.4, 1.3625 and 1.35625. The iteration limit was reached at 1.375. The last accepted state had a flexibility ratio of 17.28 and peak plastic shear 0.00884. Horizontal and vertical imbalances were −0.0037 N and 0.0050 N for one metre thickness. No water, softening or strain localization regularization is included. A separate limit-equilibrium assessment is appropriate before interpreting the mechanism.

## Rayleigh velocity

Set `analysis` to `rayleigh`. A symmetric half-section uses horizontal distance x and positive depth z in metres. The homogeneous isotropic medium is specified by rho in kg/m³, Vs in m/s and nu. The code builds the plane strain tensor-product Q4 stiffness with G = ρVs² and λ = 2Gν/(1−2ν), and lumps consistent mass by row sums. The surface and remote edges are traction free. Motion at x = 0 is constrained horizontally. A positive-downward Ricker line pulse at the surface origin has peak force amplitude in N per unit out-of-plane thickness, frequency in Hz and delay in seconds. Zero initial velocity is imposed. The solver stores vertical histories at two surface nodes and interpolates the positive peaks using their adjacent samples. Velocity is distance divided by the peak-time difference.

The central-difference step must satisfy Vp Δt √(1/Δx²+1/Δz²) ≤ 0.95. A geometric check conservatively excludes the earliest reflected compressional wave during the analysis window. The shortest shear wavelength at the pulse centre frequency needs at least ten cells. The residual check samples force imbalance every 25 increments and on the final increment. Source shape, near-field body waves, a short time window and numerical dispersion can bias peak selection. No absorbing boundary is assumed.

The public deck uses Vs = 200 m/s, ν = 0.25, ρ = 2,000 kg/m³, 10 Hz and receivers at 20 m and 40 m. A 110 m by 100 m domain leaves the first possible reflection after the 0.4 s interval. A 1 m grid and 320 steps gave 180.561 m/s. A 0.5 m grid and 640 steps gave arrivals 0.246431 s and 0.356585 s, or 181.564 m/s. The independent Rayleigh cubic in x = (Vᵣ/Vs)² is x³ − 8x² + (24−16z)x − 16(1−z) = 0 with z = (Vs/Vp)². Its physical root predicts about 183.88 m/s. The refined FEM result differs by about 1.26%.

The included tests exercise a T6 affine patch and gravity integral, 1,000 stress returns with principal checks, a scaled slope and unresolved search, independent Rayleigh wave speed for a different material and geometry, and instability, reflection and input rejection. See Griffiths and Lane (1999), *Slope stability analysis by finite elements*, and Rayleigh (1885), *On waves propagated along the plane surface of an elastic solid*.
