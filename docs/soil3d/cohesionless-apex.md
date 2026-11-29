# Cohesionless stress-free cone apex (v2.2 research)

This extends the opt-in DP/elliptic-cap/Rankine effective-stress pilot of
#54 to c=0 and phi>0. The existing cohesive version, flat cap, original
elliptic cap, and S6006 MC/unsaturated Biot model remain available.
No fictitious cohesion or residual pressure is inserted into the yield
function. A positive explicit pressure floor still regularizes only the
old-state elastic modulus and pressure-weighted hardening factors.
At p=0 a positive initial cap pressure must be supplied independently.
It is not a calibrated OCR and does not supply shear strength.

## Apex solution and limitations

Compression-positive principal stresses, engineering shear strains.
For c=0, the shear surface q-r(h) M p=0 meets Rankine at the zero
stress apex. A smooth q derivative cannot be evaluated there.
With frozen old-state modulus, let b=E D^{-1} sigma_trial / scale in
the ordered trial principal basis and L=lambda_s E/scale. At zero
returned stress the cap is inactive (pc>0). Seek

    b_i = y_i - L*d/3 - lambda_R,i
    sum(y)=0, ||y|| <= sqrt(3/2) L
    lambda_R,i >=0, L>=0.

Here y/L is an admissible subgradient of q and lambda_R is scaled
Rankine plastic opening. Pure Rankine projection is tried first.
For any fixed L, require sum(b)+d L<=0, then construct the minimum
norm zero-sum vector y subject to y_i>=b_i+d L/3 via three-component
water filling. For d=0 its norm determines the smallest L directly.
For d>0, the feasible interval is bounded by -sum(b)/d; the scalar
minimum-norm feasibility gap is convex in L. Locate its minimum
with bounded ternary search, then the left feasible root by bisection.
Check subgradient norm, trace, Rankine multiplier signs and all
yield inequalities, incremental elastic reconstruction and plastic
history bounds. Return exact zero stress from this branch, rather
than clipping a smooth return. Both surfaces have zero endpoint
plastic work at the apex. A feasible apex is preferred to a smooth
nonassociated active set. This is an explicit minimum-shear-multiplier
selection, up to numerical tolerance, not a theorem of uniqueness
for general nonassociated multiaxial plasticity. In particular, when
isochoric shear with positive dilation cannot return to zero
pressure, the smooth compression/shear solution remains possible.
No claim of tensile crack closure, strain localization regularization
or mesh-independent shear band response.

## Independent tests

At zero confinement and d=0, imposed deviatoric strain can be fully
plastic with zero stress and no artificial strength. For one positive
and two negative principal strains the independent minimum multiplier
is e1/(1-d/3) when the other two lower bounds are inactive. For two
positive strains, solve the quadratic for the minimum norm y analytically.
Verify all zero-stress returns, independent tension history, rotated
shear, positive dilation under zero volume, different pressure floors,
recompression and compression-only comparison with the old ellipse
away from the cutoff. These are mathematical fixtures, not measured
sand response.

Dry FEM tests: a laterally restrained unit cube initially stress-free,
traction-free top, gamma=10 kN/m3, m=0, nu=.4 (explicit illustrative
choice to keep the exact elastic solution inside the initial shear
surface), c=0. Independently integrated constant body force and exact
vertical stress/settlement; no fictitious cohesion. Also use the original
pressure-scaled m=.5 trial from zero mean pressure, initial cap=10 kPa,
prescribed simultaneous shear/cap histories, independently derived
positive principal stress tractions and affine solution. Verify 6 and
48 Tet10 elements. The latter is a confined traction patch, not a
plastic gravity slope benchmark or nonuniform mesh convergence study.
All paths preserve raw and weighted histories separately.

    node --test tests/soil3d/cohesionless.test.mjs
    node scripts/run-cohesionless.mjs

JSON and CSV export actual accepted results. No native Hardening Soil,
measured sand calibration, K0/actual construction history, water-solid
coupling or S6006 substitution, certified FS, merge or deployment.
