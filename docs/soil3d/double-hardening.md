# 3D double-hardening material point (research intermediate)

Stacks on PR #42, but does not claim to extend its scalar hyperbolic curves
into a full Hardening Soil model. The new material-point kernel implements
an explicitly different, simplified Drucker–Prager/flat-cap law with two
independent hardening variables. The existing S6006 FE solver is unchanged.

## Sign convention and equations

Compression-positive effective stress and normal strain; engineering shear
strains and tensor shear stresses; order xx, yy, zz, xy, yz, zx.
p=tr(sigma)/3, q=sqrt(3/2 s:s), s=dev(sigma).
The compression domain requires p>0. No tensile/extension-specific strength
calibration, no stress floor. The ultimate DP envelope q=M p+k uses
compression-meridian MC matching:
M=6 sin(phi)/(3-sin(phi)), k=6 c cos(phi)/(3-sin(phi)).
It does not reproduce the MC hexagon or general Lode-angle dependence.
Shear yield f_s=q-r(h)(M p+k), r(h)=r0+(1-r0)h/(h+hScale).
Flat cap f_c=p-pc, pc=pc0+Hc hc. h and hc are nonnegative histories.
The mean cap ratio pc0/p0 is **not** the scalar vertical oedometer OCR.
r0, hScale and Hc are explicit trial parameters, not calibrated from E50/Eoed.
At reference p, unload/reload stiffness Eurref and nuUr define K,G;
Eur(p)=Eurref[(c cos(phi)+p sin(phi))/(c cos(phi)+pref sin(phi))]^m.
Stiffness is frozen at each old substep stress. The explicit integration
is not hyperelastic and is not step-size invariant when m != 0.
The separate closed-form elastic hydrostatic refinement test quantifies
the convergence as the substeps increase.

The shear potential is g=q-d p (constant dilation ratio d); cap potential
g_c=p. The shear multiplier ls adds h; cap multiplier lc adds hc.
Plastic volumetric increment is lc-d ls. Plastic deviatoric increment is
ls times dq/dsigma; this is expressed using the engineering shear convention.
Require 0<=d<=r0 M to ensure q-d p>=0 on the compression shear surface.
Endpoint stress times plastic strain increment is checked nonnegative.
The exported endpoint plastic work sum is an algorithmic diagnostic,
not a proof of continuous dissipation or a measured material energy.

## Simultaneous return

For a frozen K,G, trial p_t,q_t:
    p = p_t + K d ls - K lc
    q = q_t - 3G ls
    lc = max(0,(p_t + K d ls - pc_old)/(K+Hc))
    h = h_old + ls, pc = pc_old + Hc lc.
Eliminate lc. Since d,Hc>=0 and r is increasing, the shear residual is
monotone decreasing on the admissible compression part of
[0,q_t/(3G)]; solve by bounded bisection. Check final p>0, both yield
inequalities and active equalities, incremental stress reconstruction,
plastic history bounds, and nonnegative endpoint work. Failed attempts
cannot mutate the frozen previous state. No sequential clipping/projection
of one surface after the other. General tensile states are unsupported.

The guarded numerical algorithmic tangent uses centered differences at
two perturbation sizes, requires identical ordered active branch sequences,
and rejects unstable derivatives. Non-associated flow gives a nonsymmetric
tangent; this is not a claimed analytic consistent tangent or a validated
FE Newton method.

## Verification

Seven tests: elastic closed forms and tangent; hydrostatic cap and
unload/reload; independent quadratic shear root; simultaneous shear/cap
manufactured multipliers; arbitrary 3D rotation and engineering shear
conversion; pressure-dependent hydrostatic exact integration and
refinement; failure guards and active-branch changes.
Study exports actual four stress paths, refinement and simultaneous
return evidence as JSON/CSV. Run:
    node scripts/run-double-hardening.mjs
    node scripts/run-double-hardening.mjs --substeps=80

## Limits and next gate

This is an independent research model, not Bentley's full HS
hyperbolic shear hardening/elliptic cap, HSsmall, a site-specific
constitutive law, or a verified general 3D FE model. It has a flat cap
and a DP cone, no native E50/Eoed parameter mapping, no calibrated
dilatancy, no tensile cutoff, and no large deformation.
Before FE/flow integration, verify triaxial compression/extension,
oedometer, stress reversal and nonproportional loading against the
desired continuum model; develop the correct HS shear/cap surfaces,
hardening law and tangent. Do not substitute the experimental model for
the verified MC bank calculations. No S6006 prediction or certified FS.
No merge/deploy.
