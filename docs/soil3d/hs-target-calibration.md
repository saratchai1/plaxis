# Reference stiffness target calibration (v1.9)

This opt-in material-path calibration fits the distinct DP/associated
elliptic-cap research law from #48. It is not the PLAXIS HS material
parameter mapping. All reference inputs are the illustrative HS lab
values (not measured S6006 data). Previous S6006 MC/Biot unchanged.
Compression-positive effective stress and engineering normal strains, kPa.

## Reference paths and inverse mapping

Explicit target E50ref, Eoedref, Eurref, m, pref, c', phi', nuUr.
Rf is retained only for the separate scalar HS comparator; no equivalent
Rf mapping in the rational hardening law. Trial controls r0=.35,
d=.12, A=1.5, oedometer reference lateral stress ratio K0=.7 and
triaxial initial mean cap ratio 10. These are explicit numerical choices,
not a calibrated K0/OCR or measured dilatancy or cap shape.

Triaxial: fixed effective lateral confinement s=pref, cap inactive.
MC compression-meridian strength qf=2(c cos(phi)+s sin(phi))/(1-sin(phi)).
At q=qf/2, p=s+q/3, r=q/(M p+k). The continuous elastic axial strain
integral is 3/Eurref times the integral of 1/F(p) from s to p, where F
is the existing mean-pressure stiffness factor. The plastic axial
strain is (1-d/3)h, h=hs(r-r0)/(1-r). Thus fit hs from the required
axial strain q/E50ref. Reject inactive-shear, active-cap or nonpositive
plastic-history targets. Replay independently derived stress-path
strain increments through the actual 3D return map, including unload/
reload and held-out confining stresses. Finite old-stress stiffness
integration is not exactly reversible and converges under substeps.

Oedometer: initialize effective principal stresses (v,K0*v,K0*v),
v=pref, on the elliptical cap pc=sqrt(p^2+(q/A)^2), with shear
strictly inactive and zero lateral strain increments. This is an
explicit reference stress point, not a previously simulated NC path
or vertical OCR mapping. Let nv=p/R, nd=q/(A^2 R),
Cax=K+4G/3, Cn=K nv+2G nd, nCn=K nv^2+3G nd^2. For cap-only infinitesimal
associated flow, the axial tangent is
    Eoed = Cax - Cn^2/(nCn+Hc nv).
Invert Hc from target Eoedref. Require positive Hc and target strictly
within (Cax-Cn^2/nCn, Cax). Verify with one-sided finite strain probes.
Eurref is the elastic modulus at mean p=pref. This is not the native
HS minor-principal-stress Eur definition away from the reference state.

## Verification and honest scope

Reference E50 at 100 kPa is 20 MPa in the continuous mapping; finite
increment replay converges toward it (16/128/512 substeps). Reference
Eoed is 20 MPa, verified at finite positive strain increments. Compare
also the held-out 50 and 200 kPa confinements and independently seeded
oedometer stresses with scalar HS target moduli. DO NOT refit at these
stress levels or hide their mismatch. With default parameters expect
E50 differences of about -22% and +25%, Eoed differences of about +7.5%
and -5.7%. This demonstrates the stress-dependence of the two fitted
constant hardening parameters is not equivalent to HS. At finite
oedometer loading both surfaces can activate; only the initial tangent
is fitted. Unload/reload loop closure is not exact under finite
hypoelastic integration. No measured laboratory curves used.

Confined Tet10: independent uniform quadratic-face tractions in a
unit cube. Triaxial confinement and axial traction ramp to half qf
with fixed 16 load increments, compare actual FE strain/history and
stress to the independently replayed material path at the same
increments. Oedometer with lateral displacement restrained and actual
axial stress increment .002 kPa checks the reference tangent; lateral
reactions are allowed. Neither test establishes site accuracy.

Run:
    node --test tests/soil3d/hs-target-calibration.test.mjs
    node scripts/run-hs-target-calibration.mjs
    node scripts/run-hs-target-calibration.mjs --input=targets.json

Custom JSON shape: {"targets":{...all HS lab target fields...},
"controls":{"oedometerK0":0.7,...optional supported controls...}}.
Invalid/unreachable targets fail, not silently clipped. Output includes
explicit material, calibration assumptions, reference/held-out moduli,
triaxial/oedometer histories and confined FEM verification fields.

Next gate: pressure-dependent hardening scales and a general verified
stress integration with compatible internal variables; test multiple
stress levels and loading paths, then near-zero-pressure and tensile
domain, hydraulic coupling and realistic measured data. The current
mean-compression model cannot replace the S6006 MC solver, and no full
native HS equivalence, calibrated site parameters or design FS is
claimed. No merge/deploy.
