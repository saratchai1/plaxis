# Low-compression and principal no-tension research gate (v2.1)

Stacks on #52 (all 30 jobs passed). Adds an opt-in material kind
"no-tension-elliptic-cap" to the dry/effective-stress FEM pilot, not to
the S6006 coupled MC solver. Existing flat and elliptic cap laws remain
unchanged. This is a cohesive DP/ellipse/Rankine research law, NOT
commercial HS, a crack/contact law, or a calibrated free-surface model.

## Domain and initialization

Compression-positive stress and engineering strain, tensor shear stress.
Require positive effective cohesion (cohesionless shear apex not yet
implemented), principal compression stresses >=0, and explicitly specify
initialCapPressure>0 when initial mean stress is zero. This is a new
independent initial cap parameter, not an inferred OCR. The zero
stress state is admissible. An explicit pFloor>0 (trial 1 kPa) is used
ONLY in old-state stiffness and pressure-weighted hardening increments:
Eur and weights evaluate at max(p_old,pFloor). Actual effective stress,
shear strength and cap yield use unmodified p. No artificial residual
confinement or post-return stress clipping.

## Simultaneous return

Sort the elastic trial principal stresses and work in their spectral
basis. Isotropic stiffness and coaxial invariant plastic flow permit
the assumed ordered principal representation. Enumerate the number
of free positive principal stresses (remaining trailing ones fixed
at zero) and whether shear/cap are active. First attempt the exact
elastic-compliance orthant projection. If it violates another surface,
solve a simultaneous smooth system for the free principal stresses
and active shear/cap multipliers. Rankine plastic strain is negative
normal strain in active principal directions, with multipliers
reconstructed from the remaining stationarity equations. No tension
surface is imposed by clipping the result of another return.

At fixed old stress and positive stiffness, the dimensionless free
stationarity equations are E D^-1 (sigma-trial)/scale + L n_s + T n_c=0,
where L=lambda_s E/scale, T=t E, t=lambda_cap/R.
The shear potential q-d p, associated cap potential R, and weighted
hardening law remain as in #52. n_c in scaled coordinates is
p/3 + 1.5 dev/A^2; cap volumetric strain increment is t p, cap
deviatoric history increment is t q/A^2. Rankine stationarity on
fixed zero principal stresses must yield nonnegative multipliers.
The local solver uses pivoted finite-difference Newton with damped
line search and bounded candidate/iteration counts. All active
equalities, inactive inequalities, ordering, incremental stress
reconstruction and endpoint plastic work are independently checked.
If no admissible root is found, throw and retain the prior state.
No claim of general uniqueness or convergence for arbitrary paths.
Near switching surfaces or repeated eigenvalues the global FEM
uses its existing directional residual differences rather than a
claimed analytical consistent tangent.

Keep raw shear, cap volumetric and cap deviatoric plastic histories,
pressure-weighted shear and cap histories, and the new summed
Rankine tensile plastic history. Volumetric plastic strain equals
h_cap - d*h_shear - h_tension. Rankine work at zero principal
stress is zero. This does not represent irreversible damage,
tensile softening, fracture energy, localization, crack closure
or reopening mechanics. Elastic compression after an opening
increment is the response of this idealized plastic cutoff law.

## Verification

Independent inverse active-surface targets constructed from specified
final principal stresses and plastic multipliers, not from production
returns: elastic; Rankine-only (one and three active planes);
shear+Rankine; cap+Rankine; shear+cap+Rankine. Validate rotated stress
and engineering shear convention, stress-free tensile increments
and compression, positive-pressure comparison against prior
elliptic-cap law, unsupported inputs and history tamper rejection.

Stress-free gravity Tet10 unit cube with traction-free top, lateral
normal rollers and fixed base normal displacement. Constant modulus
m=0; gamma=10 kN/m3. Analytic constrained elastic solution:
sigma_yy=gamma(1-y), sigma_xx=sigma_zz=nu/(1-nu)*sigma_yy,
u_y=-gamma*(y-y^2/2)/M_oed. Independently integrate the constant
body force using exact Tet10 shape integrals (-V/20 at corners,
V/5 at midsides). Test 6 and 48 elements, including initially zero
Gauss stresses and the top free surface. Require exact equilibrium,
no artificial plasticity and no tensile stress. Reject unsupported
upward tensile loading with rollback. Gravity is an elastic
free-surface verification, not a plastic slope failure benchmark.

Run:
    node --test tests/soil3d/no-tension.test.mjs
    node scripts/run-no-tension.mjs

Exports JSON and point/gravity CSV. Initial cap, positive c,
pressure floor and all material values are experimental choices.
No cohesionless sand apex, full HS, coupled pore-water flow, calibrated
bank simulation, certified factor of safety, GUI changes, merge or deploy.
