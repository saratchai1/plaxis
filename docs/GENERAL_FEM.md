# General-purpose small-strain FEM

From the repository root, use the Python environment with NumPy and SciPy installed.

```sh
python -m general < general/column.json
OPENBLAS_NUM_THREADS=1 python -m unittest general.test_general -v
```

The executable [example](../general/column.json) defines an elastic layer in SI units. The [input and result contract](../general/contract.md) documents JSON fields. The library entry point is `general.solve(model)`. The solver does not accept task names, answer files, paths or grading instructions. Domain-specific adapters must prepare the model outside this package.

## Model and conventions

- Bilinear four-node quadrilaterals and trilinear eight-node bricks support explicit conforming connectivity and rectangular grids. Input node IDs and cell IDs start at zero. Structured grids permit piecewise linear topography and a material per row. Explicit meshes can represent irregular layers, openings, retaining inclusions and sloping surfaces. Independent static elastic stages can remove or restore whole cells. This does not simulate stress transfer during excavation or the installation of a stress-free support.
- Coordinates and lengths are in metres. The y axis is up. Plane models have one metre of thickness. Axisymmetric x measures radius, y measures axial distance and the z component of stress is hoop stress. Axisymmetry requires zero radial motion on the axis. Loads and reactions for a complete ring include circumferential integration. Positive normal stress and normal strain indicate tension, positive hydraulic pressure indicates compression.
- Initial displacements and velocities are zero. Pressures default to zero. The coupled model computes increments from a reference state. It does not generate in-situ equilibrium, topographic groundwater loading, K₀ prestress or unsaturated conditions automatically. Apply initial pressures, hydraulic potentials and external tractions consistently. A free surface or reservoir load needs a separate problem formulation.
- Piecewise constant stage loads and boundary values change at the beginning of the stage. Requests with unsupported modes, geometry, units, invalid Jacobians at inspected locations, conflicting conditions, poor linear pivots or excessive residuals fail. Values are raw SI numbers. A mistyped magnitude that is physically possible cannot be detected automatically.

## Formulation

The parent element has coordinates from −1 to +1. Each nodal shape function is the product of `(1 + sign_i ξ_i)/2` over local directions. Gradients use the inverse geometric Jacobian. Element integration uses two Gauss points per direction, with the determinant of the Jacobian and, for axisymmetric cells, a factor of 2πr. The hoop strain is uᵣ/r. The engineering strain vector is [εxx, εyy, εzz, γxy, γyz, γxz]. A three-dimensional Hooke matrix supplies effective stress. Static condensation imposes zero transverse normal stress in plane stress. Plane strain imposes zero transverse strain.

The sparse elastic stiffness is the integral of BᵀCB. Consistent body and surface loads use shape function integration. Dynamic analysis uses a consistent mass matrix and Rayleigh damping aM + bK. Newmark average acceleration uses β = 1/4 and γ = 1/2. Acceleration is recomputed at stage boundaries for step changes. Ground acceleration can be represented by an equivalent negative body acceleration in relative coordinates when all dynamic supports move together. Incident wave boundary conditions and radiation damping are outside this model.

Saturated Darcy flow uses a diagonal hydraulic conductivity tensor k and water unit weight γw = 9810 N/m³. A steady solution satisfies Hp = q where H integrates ∇Nᵀ (k/γw) ∇N and q is positive inward. In standalone seepage p means hydraulic head multiplied by γw. In coupled consolidation p means excess pressure relative to hydrostatic equilibrium. Flux is −(k/γw)∇p. Backward Euler integrates hydraulic storage.

The coupled update solves both fields in a single linear system

```text
K u(n+1) − Qᵀ p(n+1)                 = f(n+1)
Q Δu + S Δp + Δt H p(n+1)           = Δt q(n+1)
Q = ∫ α Nᵀ div(Nu) dV
S = ∫ storage Nᵀ N dV + ∑ ∫ α²/(2G) (N−N̄)ᵀ(N−N̄) dV
```

The second storage term penalizes pressure fluctuations about each cell mean. It vanishes for a constant pressure increment and contributes zero integrated fluid volume. This stabilization is mesh dependent. Short-time pressure gradients need independent mesh and time refinement before interpretation. Plane stress coupling is rejected. Total stress is σ′ − αpI. Fluid balance is checked by integrating physical storage change and skeleton dilation and subtracting net prescribed inflow plus pressure-boundary reactions. At steady state this check uses volume rates. Global force balance adds applied forces and support reactions and subtracts inertia and damping. For axisymmetry only the axial sum represents a rigid translation.

Dirichlet values are eliminated. Each stage uses diagonal scaling and a reusable SciPy SuperLU factorization. Reported relative residuals use free-row maximum imbalance divided by the maximum absolute matrix action plus absolute RHS for the respective physical block. The rejection threshold is 10⁻⁷. This algebraic criterion does not certify discretization accuracy. CLI input is limited to 4 MB, mesh size to 10,000 Q4 or 3,000 H8 cells and 40,000 displacement coordinates, and output history to 300,000 node steps. These are size limits, not a memory guarantee for sparse factorization. CPU execution is sufficient.

## Independent checks

`general/test_general.py` evaluates variable dimensions, loads, moduli and observation positions, layered compression, 2D plane stress, uniaxial axisymmetry, H8 axial extension, rotated local node order, sloping traction integration, gravity, exposed excavation facets, anisotropic Darcy flux, transient injection, Biot consolidation and an axial wave. It rejects malformed and singular models and exercises the CLI. These checks use mechanics and diffusion solutions independent of the element assembly.

For the singly drained, confined 2 m layer in the test, M = E(1−ν)/[(1+ν)(1−2ν)], S* = storage + α²/M and c = k/(γw S*). With downward traction magnitude q, the initial undrained pressure is qα/(M S*). The average excess pressure ratio at time t is the sum over n ≥ 0 of 2 exp(−λ²ct/H²)/λ² where λ = (n+1/2)π. Settlement is H(q−αp̄)/M. At one day the reference is 3.131594 mm.

| Vertical cells | Steps | FEM settlement (mm) | Relative error | Maximum volume imbalance (m³) |
|---|---|---|---|---|
| 4 | 10 | 3.089190 | 1.3541% | 4.88 × 10⁻¹⁹ |
| 8 | 40 | 3.120537 | 0.3531% | 1.67 × 10⁻¹⁹ |
| 16 | 160 | 3.128800 | 0.0892% | 4.95 × 10⁻¹⁹ |

These are joint refinements. They do not separate temporal and spatial errors. For the fixed-base axial wave test with a free-end traction step, after a round trip the exact displacement magnitude is twice the static displacement, 10 mm. Forty cells with 240 time steps gave 9.86791 mm. Front dispersion is visible even with small equilibrium residuals. No field or commercial validation follows from these checks.

## Scope and cautions

Corner and quadrature checks cannot exclude every folded 3D cell. Explicit meshes require independent review for intersections, nonconforming nodes and loaded face orientation. The elastic displacement-only formulation can lock near incompressibility. Hydraulic anisotropy is aligned with global axes. Saturation, small displacements, perfectly bonded layers and constant coefficients are assumptions. Arbitrary staged construction with evolving permeability, opening interfaces and soil yielding needs dedicated models. Use the separate structural, material and one-dimensional analyses only within their documented limits.

Reference formulations include Biot (1941), “General Theory of Three-Dimensional Consolidation”, Newmark (1959), “A Method of Computation for Structural Dynamics”, and the classical one-dimensional consolidation and wave equations.

## Layered lines and radial flow

With analysis `line`, specify layers in increasing depth or radius. Each has length in m and a positive cells count. Constraints set start or end values. Observations are coordinates inside the mesh. See [executable examples](../continuum/test_line.py). Linear interpolation produces an element stiffness b/h [[1,−1],[−1,1]] and consistent capacity c h/6 [[2,1],[1,2]]. Shared-endpoint contributions sum to sparse tridiagonal matrices. Direct factors are reused within each stage.

* shear_modes uses density rho and Vs in m/s, b = rho Vs² and c = rho. Prescribe homogeneous displacement and request modes. The generalized eigensystem is checked against the rigid-base quarter-wave solution. With H = 18 m and Vs = 134 m/s the third-mode error of 0.000598 Hz at 200 cells failed the 3-decimal criterion. Doubling the cell count reduces dispersion approximately fourfold. The test retains both mesh sizes.
* flow solves total head in m with b = k in m/s and c = specific storage in 1/m. Stage inflow is positive inwards at start, in m/s per unit area. For radial flow supply positive inner radius and aquifer thickness in m. Integrate circumference times thickness exactly in both terms. Inflow becomes m³/s. Use a nonzero inner radius and check outer truncation. No unconfined surface tracking.
* consolidation eliminates strain in confined Biot equilibrium with incompressible constituents. b = k/9810 and c = 1/M using constrained modulus M in Pa. A step surcharge or linear ramp creates an excess pressure increment via the consistent capacity. Integrate effective stress divided by M elementwise to recover positive settlement. Initial excess pressure is zero. Prescribed drains are at zero excess pressure. This reduction cannot resolve lateral strain.
* Use stage duration in s and steps for backward Euler. Omit duration for steady flow. values is the nodal primary field, discharge follows increasing coordinate, and imbalance sums free residuals integrated over the stage (rate for steady flow). absoluteExchange integrates absolute boundary reactions. Check mesh and time step dependence separately from algebraic residuals.

## Associated Drucker–Prager extension

`general/nonlinear.py` provides small-strain drained plasticity for Q4 plane strain, Q4 axisymmetry and H8. The strength-reduction interface applies one trial divisor F to c and tan φ before the entire loading history. It does not compute a factor of safety, run a failure search or preserve geostatic stresses from a pre-reduction stage. Singular tangent or iteration failure means an unresolved calculation.

With tension positive, define mean stress p = tr(σ)/3, deviator s = σ − pI, and q = √(3s:s/2). The yield function is q + βp − k. The compression-meridian fit to Mohr–Coulomb uses β = 6 sin φ / (3 − sin φ) and k = 6c cos φ / (3 − sin φ). Associated flow assumes dilation equal to friction. This can overpredict dilation in soils. Tangential response away from the compression meridian differs from Mohr–Coulomb. There is no hardening, strain softening, cap, pore pressure or residual strength.

At each integration point an elastic trial stress gives a smooth return multiplier Δλ = max(0, f_trial)/(3G + Kβ²). The corrected mean is p_trial − KβΔλ, and deviatoric stress scales by 1 − 3GΔλ/q_trial. If this crosses the apex with β > 0, the result is kI/β with zero tangent. The smooth consistent tangent differentiates the corrected stress with respect to engineering strain. For v = 3G s_trial/q_trial and n = v + KβI it is the sum of the volumetric modulus, the scaled elastic deviatoric modulus, Δλ vvᵀ/q_trial and −nnᵀ/(3G + Kβ²). Here I in vector products denotes [1,1,1,0,0,0]. Newton iterations with backtracking restart constitutive updates from the last committed stress until the free force norm is below 10⁻⁸ times the maximum of 1 N and the applied and internal force norms. The nonlinear limit is 1,500 elements and 100,000 output rows per field. Both linear and nonlinear history limits apply to the largest of node, element and observation counts multiplied by step count.

Run `OPENBLAS_NUM_THREADS=1 python -m unittest general.test_general general.test_plastic`. The additional tests exercise a finite-difference tangent check, hydrostatic apex, pure shear plateau (11.547005 kPa for c = 10 kPa and φ = 0), factor-two strength reduction, elastic unloading, confined compression, axisymmetric compression-meridian friction, 3D shear and rejection of an unsupported load beyond the shear mechanism. These homogeneous tests do not validate a full slope failure calculation.

## Cross-component numerical review

`OPENBLAS_NUM_THREADS=1 python -m unittest discover -s tests -p test_v6_review.py -v` compares a uniaxial pile bar to a plane-stress specimen, the elastic part of a compression-positive Mohr–Coulomb point increment to a tension-positive H8 increment, and a zero-storage coupled column to the scalar constrained-modulus column. The latter comparison passes a 0.2% difference criterion on settlement and base pressure after one day on the tested mesh. These are component consistency checks within GeoFlow. Cross-platform evidence is separate. The same suite rejects incompatible physics, excessive indices, mixed units, boolean counts, unstable supports and conflicting constraints.

The initial two-element transient radial-flow check failed direct quadrature by up to 5.55% in head. Multiplying the ordinary P1 capacity by the area at each element midpoint omits radial weighting of the squared shape functions. On [r₁,r₂] with h = r₂−r₁, layer thickness b and specific storage c, the exact element capacity is

```text
2π b c h / 12 × [[3r₁ + r₂, r₁ + r₂],
                  [r₁ + r₂, r₁ + 3r₂]]
```

The corrected diagonals reproduce direct numerical integration at relative tolerance 10⁻¹². Steady radial conductance is unchanged. In this scalar flow model the unknown is head in metres and storage is per metre. In the coupled continuum the pressure unknown is in Pa and storage is per Pa. Conversion is required when exchanging models.
