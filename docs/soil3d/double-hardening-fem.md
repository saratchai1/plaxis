# Confined Tet10 double-hardening FEM verification (v1.7)

Stacks on the independent DP/flat-cap material-point research kernel of
PR #44. No change to the S6006 Mohr–Coulomb solver, unsaturated Biot,
strength continuation or user-facing bank UI.

Each straight Tet10 uses four Gauss points with independent committed
material history. The point kernel uses compression-positive stress and
engineering strain; FEM uses tension-positive conventions. Reverse all
six stress and strain components (including shear); use tensor shear
stress and engineering shear strain consistently in B^T sigma. Assemble
actual material stress at Gauss points, not an effective elastic modulus
substitution. Initial prestress is accepted only if actual supplied nodal
loads balance at zero incremental displacement. No automatic synthetic
prestress loads. Supports are homogeneous. No external checkpoint importer.

Use sparse elastic stiffness at initial mean stress as a preconditioner,
not the actual elastoplastic tangent. A matrix-free directional
finite-difference Jacobian of the true internal-force residual drives
nonsymmetric GMRES; backward perturbation fallback when the positive
perturbation leaves the constitutive domain. Line search checks the
true residual. Evaluate every trial from the same immutable previous
state. Rejected trials cannot alter that state. Acceptance recomputes
all Gauss stress/history and verifies free force residual, global force
and moment including support reactions, yield admissibility, strain
reconstruction and monotone plastic histories. Local point reconstruction
checks the incremental constitutive update; pressure-dependent moduli
do not admit reconstruction of total stress with a single elastic C.
Adaptive proportional loading commits only accepted increments. No
assumption that different load splitting yields identical plastic history.

Independent benchmarks use a unit cube in positive confinement.
Uniform external traction t=-sigma_c n is integrated analytically on
quadratic triangles: zero corner integral, area/3 per midside.
The expected homogeneous responses are closed forms at m=0, not
manufactured loads from the production B^T stress. Hydrostatic cap:
initial p=100 kPa, cap pressure=120 kPa, target p=152 kPa, Hc=10000 kPa;
expected cap history .0032, shear history zero. Simultaneous target uses
p=152 kPa, h=.0017, hc=.0032 and the explicit shear surface, expected
strain from elastic and plastic terms. Unloading reduces p and q enough
to enter both surfaces; decreasing p alone at fixed q could cause shear
yield. Compare 6 and 48 Tet10 elements for the uniform affine patch.
Additional tests use rotated normal/shear traction under six rigid-body
constraints; two elastic layers with laterally constrained compression
and independent piecewise settlement; invalid prestress and rollback;
accepted multi-increment load continuation. These are continuum patch
tests, not a spatial convergence study for a nonuniform failure mechanism.

Run:
    node --test tests/soil3d/double-hardening-fem.test.mjs
    node scripts/run-double-hardening-fem.mjs

JSON/CSV outputs include actual Gauss fields, displacement, reaction
and moment residuals, comparison to analytical values and mesh sizes.
Limitations: DP cone/flat cap research intermediate, not the actual
PLAXIS HS shear/cap functions or E50/Eoed calibration. Positive mean
compression only; free surfaces, tensile states, realistic K0/OCR
hardening initialization, nonuniform boundary/mesh convergence, fluid
coupling and calibrated S6006 use remain separate gates. No safety
factor, merge or deployment.
