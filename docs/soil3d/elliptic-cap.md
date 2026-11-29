# Associated elliptic cap and independent shear hardening (v1.8)

Stacks on #46 (all 30 CI jobs passed). Adds a separate opt-in research
law. The original flat cap remains the default of the confined FEM pilot;
S6006 remains the verified Mohr-Coulomb/Biot solver. This is not the
commercial Hardening Soil law, and does not use the native HS shear
hardening or parameter calibration.

Compression-positive effective stress and engineering strains, tensor
shear stress, kPa. Mean pressure p>0, q=sqrt(3/2 s:s).
Drucker-Prager shear surface remains
    fs = q-r(h)(Mp+k) <= 0,
    r(h)=r0+(1-r0)h/(hs+h), g_s=q-d p.
Replace the flat cap by the origin-centered ellipse
    fc = R-pc <= 0, R=sqrt(p^2+(q/A)^2),
    pc=pc0+Hc hc,
    g_c=R.
A is the positive trial cap aspect ratio (default 1.5), not a calibrated
HS cap parameter. Cap flow is associated: the cap contributes both
volumetric and deviatoric plastic strain. Set t=lambda_c/R. For a
frozen old-state bulk and shear modulus K,G, and positive trial p,
    p=(p_trial+K d lambda_s)/(1+K t)
    q=(q_trial-3G lambda_s)/(1+3G t/A^2)
    delta hc=t p, delta h=lambda_s, delta h_cap_dev=t q/A^2.
Use the compression meridian DP envelope, not a Lode-angle-dependent
Mohr-Coulomb surface. Cap plastic strain and shear plastic strain are
recorded separately via three accumulated scalar histories and total
engineering plastic strain tensor. pc0/p0 is NOT vertical OCR.

For fixed lambda_s, cap R decreases and pc increases in x=K t. Solve
the cap root by bounded bisection if active; otherwise set t=0. Then
solve the shear residual using an outer bracket on [0,q_trial/(3G)],
evaluating the corrected cap each time. A continuous bracket and checked
complementarity are required; no claim of general uniqueness outside
the supported domain. Check both yield inequalities and active
equalities, incremental elastic reconstruction and endpoint work
    (q-d p) lambda_s + t (p^2+q^2/A^2) >= 0.
This work is an endpoint algorithmic diagnostic, not a calibrated
thermodynamic energy law. Pressure-dependent Eur uses frozen old-state
stiffness and substeps as in #44. Reject nonpositive trial mean pressure
and unsupported initial stress rather than insert a stress floor.
No tensile/free-surface constitutive extension.

Guarded numerical tangent uses two centered perturbation sizes and
requires the same ordered substep branch sequence; it can be asymmetric
and is not an analytic consistent tangent. The confined FEM accepts an
explicit record kind 'elliptic-cap', audits the matching yield law and
preserves cap deviatoric history. Existing flat-cap default unchanged.

Verification uses independent inverse analytical targets, not
production-generated loads: hydrostatic flat-cap limit, cap-only at
nonzero q, shear-only, simultaneous intersection of ellipse and shear
cone, unload/reload, rotation and history guards. The simultaneous
target is obtained from a positive quadratic root of
p^2+[r(Mp+k)/A]^2=pc^2. Prescribe exact uniform traction via area/3
midside force integrals in confined unit-cube Tet10 on 6/48 elements.
Also compare the pressure-dependent hydrostatic cap with the independent
integrated compliance, for c=0, m=.5:
    delta eps_v=2p0/K0(sqrt(p/p0)-1)+(p-p0)/Hc.
These are controlled continuum/point benchmarks, not validation of
general 3D soil response or mesh-dependent failure localization.

Run:
    node --test tests/soil3d/elliptic-cap.test.mjs
    node scripts/run-elliptic-cap.mjs

JSON + two CSV files record analytical targets, accepted Gauss fields,
stress and history errors, force/moment balance and refinement. No
native HS E50/Eoed mapping, HSsmall, tensile cutoff, bank, pore-water
coupling, calibrated design parameters or certified FS. No merge/deploy.
