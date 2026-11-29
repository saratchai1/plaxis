# Pressure-weighted hardening histories v2.0 (research)
 
PR #50 showed a one-reference fit with constant hardening scales did not
recover the scalar analytical modulus targets away from reference stress.
This optional law retains the DP shear cone and associated elliptic cap,
but introduces pressure-weighted accumulated histories. Default constant
hardening, prior flat-cap tests and S6006 MC/Biot solver remain unchanged.

## Constitutive extension

Define positive effective mean pressure p, shifted pressure factor
w=(c cos(phi)+p sin(phi))/(c cos(phi)+pref sin(phi)), elastic modulus
Eur=Eurref w^m. The dimensionless shear strain scale factor S=w^(1-m)
and cap modulus factor F=w^m are evaluated at the **old** stress of each
constitutive substep, as is the elastic stiffness. Freeze them throughout
the simultaneous return; do not rescale the previous histories.

    d kappa_s = d lambda_s / S
    d kappa_c = F d eps_v^cap
    r = r0 + (1-r0) kappa_s/(hs_ref+kappa_s)
    pc = pc0 + Href kappa_c

Retain actual raw plastic histories h_s, h_c, h_cap_dev and plastic
strain tensor independently. The cap radius and shear yield function
depend on the weighted histories; the plastic volume reconstruction
uses the raw histories. This is a pressure-dependent hardening law,
not an exact hyperelastic or thermodynamic energy model. The physical
history, weighted history, cap pressure, yield and incremental work are
checked; elastic steps do not change either history. FE assembly
uses the matching state-aware yield audit and exports weighted fields.
The old-mode state remains compatible. Direct ellipticCapYield accepts
the **yield-driving** shear history; use point.auditYield(state) to
avoid mixing raw and weighted histories.

## Calibration, holdouts and independent checks

Fit once at pref. For fixed confinement, derive the reference physical
shear strain from the continuous elastic compliance and specified E50.
Write z=kappa_s/hs_ref=(r-r0)/(1-r). Integrate S(p(z)) dz with composite
Simpson at 512/1024 panels. Match the reference physical shear history
by choosing hs_ref. The cap hardening reference modulus Href is the
previous reference constrained-tangent fit divided by F(p_initial).
This construction gives exact continuous E50 similarity across
confinements for the specified shifted-pressure DP model: qf scales
with shifted confinement, and strains with shifted confinement^(1-m).
It is a mathematical similarity result, not measured test accuracy.

Hold out stress levels 25/50/75/150/200/400 kPa, with reference 100 kPa.
Replay actual constitutive updates using independent stress-path strain
increments and old-state weights; compare to scalar E50 targets.
Probe initial constrained Eoed at chosen K0=.7 and initial active cap
with inactive shear. Eoed targets scale by vertical stress while the
3D model uses mean stress, so small cohesive-shift mismatch remains.
Finite oedometer curves are not calibrated. Compare the actual old
constant-scale errors at 50/100/200 kPa; do not fit each case. Refinement
16/128/512 steps separates discrete error from continuous similarity.
Test simultaneous shear/cap return at nonreference mean pressure,
raw/weighted history preservation on unloading, incorrect state
rejection, alternative exponent/reference and independent Tet10
external tractions at confinement 50/200 and constrained compression
at 200 kPa. FE results are confined affine checks, not a bank validation.

Run:
    node --test tests/soil3d/hs-pressure-hardening.test.mjs
    node scripts/run-hs-pressure-hardening.mjs

Exports complete JSON and modulus, triaxial, oedometer CSV. All material
parameters remain illustrative. This is a research DP/ellipse similarity
extension, not a native PLAXIS HS model, not a measured calibration,
not an HSsmall model, not a tensile/free-surface or coupled-flow model.
Positive mean trial compression is still required. No S6006 substitution,
safety factor, GUI changes, merge or deployment.
