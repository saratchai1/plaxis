# Round 32 · Saturated groundwater and soil consolidation

Use the SI JSON interface from the repository root.

    python -m general < examples/v7-consolidation-mohr_coulomb.json > mc.json
    python -m general < examples/v7-consolidation-hardening_soil.json > hs.json
    python -m unittest crossv6.test_soil32
    npm run verify:soil32

The last command needs Playwright and Chromium on PATH. Open runs/soil32.html offline to compare settlement, excess pressure and cumulative water intake. The browser check downloads runs/soil32.csv. The same numerical comparison is available without a browser via python -m crossv6.soil32.

## Input and datum

Set analysis to soil_consolidation and law to mohr_coulomb or hardening_soil. Use the [Round 31 parameters](V7_SOIL_MODELS.md) throughout a Q4 plane_strain, axisymmetric or H8 3d mesh. Each material also needs hydraulic conductivity k in m/s (scalar or positive diagonal components in coordinate order) and Biot coefficient alpha in [0,1]. Storage per unit volume storage in 1/Pa defaults to zero. Specify uniform initialPressure in Pa as the balanced isotropic effective confinement. No initial self-weight stresses are generated. Applied gravity is an incremental load and needs rho in kg/m³.

The y axis points up in all modes. The initial hydrostatic total head waterLevel in m uses the same vertical datum as the mesh. The initial excess pressure p and incremental displacement u are zero. With water unit weight 9810 N/m³, head = waterLevel + p/9810, porePressure = p + 9810(waterLevel − y). All pressures use gauge units. On a face or node set, prescribe axis head with value in m, or axis p for excess pressure in Pa. A zero excess pressure restores the original head at any elevation. A positive fluxIn on a boundary adds water in m/s. Unspecified faces are sealed.

Each stage requires positive duration in seconds and optionally steps (default 1). Stage loads and constraints independently replace their top-level lists for that stage only. Mechanical supports must keep their indices. Drainage boundaries can open or close. Targets apply immediately by default. With ramp true, force, motion and prescribed pressure interpolate from the preceding solution to the stage targets. Flux is always piecewise constant. Changing head alone holds applied mechanical traction fixed if loads are unchanged. Specify any change in external water traction separately.

## Method and results

Implicit Euler uses the existing equal-order Biot operators. Q maps displacement to integrated fluid volume. At each step solve for the free degrees of freedom together.

    internalEffectiveIncrement(u) − Qᵀ p − force = 0
    Q Δu + S Δp + Δt (H p − inflow) = 0

S includes zero-integral cell projection stabilization at the reference elastic shear modulus. H uses k/9810. The Newton matrix uses the Round 31 algorithmic material tangent. Trial evaluations start at the last committed history. Backtracking must strictly decrease the larger scaled free residual. Both residuals must reach 1e−8 within 36 evaluations of the tangent. Scales use the initial step residual and characteristic mechanical force or integrated water terms, with floors of 1 N and 1e−10 times domain volume. A failed step aborts with context. Limits include 1500 cells, 100 stages and 500 steps per stage.

- pressure is excess Pa. head and porePressure are nodal. flux is the cell-centre Darcy velocity in m/s. Observations interpolate nodal fields and report the enclosing cell flux and stresses.
- stress is absolute effective stress with tension positive. totalStress subtracts alpha times porePressure from each normal component. Both use quadrature volume means.
- water records m³ per step, per metre of thickness in plane strain. contentChange integrates volumetric deformation and physical storage. fluxIn is imposed volume and prescribedIn sums reactions at prescribed head or pressure nodes. Both are positive inward. error subtracts both inputs from contentChange. Compare cumulativeChange with cumulativeIn over the history.
- iterations and fluidIterations retain the scaled force and water residuals. relativeResidual is the larger final value.

## Verification scope

The elastic single-drainage check uses a 2 m confined column, 10 kPa step and dimensionless time 0.25. For constrained modulus M, alpha = 1, effective storage B = storage + 1/M and diffusivity k/(9810 B), the initial undrained pressure is 10000/(M B). The base pressure and mean pressure use the sine-series multipliers 2 (−1)^j / λ and 2 / λ² respectively, each times exp(−0.25 λ²), with λ = (j + 0.5) π. Settlement follows from integrating effective vertical strain. At 16 cells and 32 steps the base pressure and settlement errors were 0.489% and 0.418%. Other checks cover hydrostatics, sealed loading in three modes, steady recharge, switched drainage, unloading and invalid inputs.

The nonlinear examples use four vertical elements and 116 steps. They ramp load to 200 kPa, drain, lower the surface head by 1 m, then restore head while unloading to 100 kPa. The sensitivity measure is the maximum absolute difference across four stage ends divided by the peak absolute refined stage-end value for each quantity. Doubling the steps to 232 changed settlement and base excess pressure by 0.307% and 0.736% for MC and 0.389% and 0.505% for HS. Independent mesh doubling is reported in runs/soil32.json.

This is a saturated, small-strain research model with fixed conductivity and the Round 31 HS variant. The solver does not track a moving free surface, desaturation, cavitation, creep or a site-specific geostatic history. Check saturation and refine space and time for each application. Synthetic verification provides no field validation, commercial equivalence or design approval.
