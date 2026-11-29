# HS-inspired material-path laboratory (v1.5)

Stacks on PR #40. The S6006 coupled elastoplastic model is unchanged and
still uses perfect Mohr-Coulomb. This gate verifies scalar drained stress
paths before a general 3D constitutive implementation. It is deliberately
not labelled a full Hardening Soil material.

Units: kPa, dimensionless strain, positive compression. Input E50ref,
Eoedref, Eurref, m, pref, c', phi', Rf and nuUr explicitly; never silently
derive them from an earlier MC E or a borehole's undrained strength.
Pressure stiffness factor
    F(s) = [(c cos(phi) + s sin(phi))/(c cos(phi) + pref sin(phi))]^m.
For constant effective triaxial confinement s=sigma3, E50=E50ref F,
Eur=Eurref F. Compression strength qf = 2(c cos(phi)+s sin(phi))/(1-sin(phi)),
qa=qf/Rf, Ei=2E50/(2-Rf), and virgin axial strain e(q)=q/[Ei(1-q/qa)].
Thus the secant modulus at q=qf/2 is exactly E50. A maximum-q history
stores irreversible scalar axial strain e(qmax)-qmax/Eur. Unloading and
subsequent reloading at fixed confinement have slope Eur; only a new peak
adds irreversible strain. The inverse axial strain path is available within
the compression domain; no post-strength branch or extension is inferred.
No volumetric plastic potential, dilatancy, or general stress rotation.

Oedometer: a deliberately separate scalar vertical effective-stress
envelope. On virgin compression use Eoed(s)=Eoedref F(s), with s=vertical
effective stress. Below the previous maximum vertical preconsolidation
stress, use constrained reload stiffness
Mur(s)=Eurref (1-nuUr)/[(1+nuUr)(1-2nuUr)] F(s).
Using vertical stress in this reload scaling is an explicit restricted
path assumption, not the complete HS multiaxial cap law. Initialize
Pc=OCR*initialStress; only a new stress above Pc increases it. Integrate
inverse F analytically (including logarithmic m=1), splitting at Pc by
using the state-function elastic and irreversible parts. Unload/reload
does not spuriously add plastic compression. The assumed reload moduli
must exceed corresponding primary moduli. Report lower/upper scalar work
bounds on irreversible increments using stress endpoints; not total 3D
plastic dissipation. No unsupported tensile paths, zero-stiffness floors,
or clipping of beyond-strength states. Near an inverse endpoint only
floating-point roundoff is clamped after validation.

Reference for stress-dependent moduli and the standard hyperbolic curve:
Surarak et al., "Stiffness and strength parameters for hardening soil
model of soft and stiff Bangkok clays", Soils and Foundations 52(4), 2012,
DOI https://doi.org/10.1016/j.sandf.2012.07.009.
Public Bentley PLAXIS 2026.1 verification case:
https://docs.bentley.com/LiveContent/web/PLAXIS%20Verification%20Cases-v2026/Help/en/5_VerificationCases/topics/Soil-Elastoplastic/Triaxial-test-Hardening-Soil.html
It reports 3D compression failure axial stress 372.85 kPa. For c=1 kPa,
phi=35 deg and 100 kPa effective confinement, the MC analytical result
is 372.859197... kPa. The default study takes reference moduli 20,000 /
20,000 / 60,000 kPa, m=.5 and pref=100 kPa from that reference example;
Rf=.9 and nuUr=.2 are explicit assumptions for this lab. Matching the
published strength is NOT a verification of the proprietary HS stress-
strain curves; no native PLAXIS run or digitized lab curve was performed.
High strain at the strength envelope is a path diagnostic, not a credible
small-strain FE displacement prediction.

Run:
    node scripts/run-hs-lab.mjs
    node scripts/run-hs-lab.mjs --substeps=80 --input=material.json

Outputs offline HTML with actual SVG curves, full JSON, and triaxial and
oedometer CSV. Default confining stresses 50, 100, 200 kPa and initial
OCR 1,2,4. Tests check reference modulus and power law, strength limit,
E50 and tangent/inverse, memory, analytic compliance, OCR crossing,
irreversible work bounds and step-splitting invariance, offline report.
Custom parameter inputs are explicit, not calibrated.

Next gates: general 3D shear and cap surfaces with evolving independent
hardening variables, plastic potential/dilatancy, consistent or verified
directional tangent, triaxial/extension/isotropic/oedometer path checks,
then element/global equilibrium, pore-water feedback and calibrated
S6006 comparison. No FEM integration, FS, merge or deployment.
