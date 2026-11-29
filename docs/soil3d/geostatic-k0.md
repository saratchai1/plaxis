# K0/OCR effective prestress — initial-state research gate

Stacked on #38. Previous proportional stress-free initialization remains
the default and its checkpoint format is accepted without change. An
optional input.initialStress={method:"k0-overburden",materials:[{id,OCR,K0?}]}
creates a deterministic effective prestress origin on the original straight
Tet10 mesh. Every material used by a horizontal layer needs a setting.
No measured site OCR/K0 exists in the reviewed source information. All
new settings are explicit trial assumptions; no c/su conversion is made.

K0NC=1−sin(phi'), K0=K0NC*OCR^sin(phi') unless an explicit positive K0 is
supplied. OCR>=1; finite supported input range, and actual seed yield
admissibility are checked. OCR times initial vertical effective stress is
reported as a preconsolidation vertical indicator only; it is NOT an
evolving hardening or yield-cap state. Retain the existing perfect
Mohr–Coulomb constitutive law and E, nu, gamma, c', phi', psi, hydraulic
retention and permeability.

At common initial hydrostatic head H, integrate material-side total
unit weight from the local ground surface down to each Gauss point.
The unsaturated weight integral uses Pi endpoints because Pi'(p)=Se.
Add vertical water overburden gammaW*max(H−surface,0) in the local
column analogy. Effective vertical compression is total overburden
minus alpha*Pi(p), with the same equivalent-pressure closure as PR30.
Horizontal effective compression is K0 times vertical effective
compression. All shear components initially zero. Reject tensile
or inadmissible stress rather than silently returning it to yield.

A K0 column on sloping ground is **not** an equilibrium field: actual
surface pressure, side forces, rock cover, surcharge and geometry must be
included. Integrate B^T sigma_origin at Gauss points and form the synthetic
starting force fStart=internal_origin−pore/weight correction; it is used
only to start incremental equilibrium at zero displacement. Ramp from
fStart to actual high-water external force with all pore pressures
prescribed; adaptive accepted mechanical/plastic states, no elapsed
hydraulic time. Report the initial mismatch and the accepted load fraction.
If the ramp fails, do not start drawdown. Rebase the water-content
displacement reference only at the accepted high-water configuration.
Keep stressOrigin unchanged through all later increments. The independent
checkpoint audit now reconstructs
sigma'=sigma_origin+C:(epsilon_total−epsilon_plastic).
For bank imports rebuild stressOrigin from input geometry/layers/parameters
and reject a changed or missing origin. Previous stress-free case still
uses zero origin. The relaxation may alter the initial K0 ratio; it is
not a calibrated tectonic stress field or actual construction history.

Verification: exact submerged two-layer column, NC and OCR=4 ratios,
zero relaxation correction, independent stress audit under subsequent
load, analytic n=2 unsaturated overburden, invalid input/yield guards,
bank relaxation and checkpoint origin tamper rejection. CI additionally
runs NC and OCR=2 assumptions on the original S6006 drawdown (day 1 and
30) and a bounded M=1.2 frozen-pressure study after accepted day-1 NC.
No Hardening Soil, calibrated OCR, native PLAXIS comparison or design FS.

CLI:
    node scripts/run-coupled-plastic.mjs --k0 --one-day
    node scripts/run-coupled-plastic.mjs --k0-ocr2 --one-day
    node scripts/run-coupled-plastic.mjs --k0
    node scripts/run-coupled-safety.mjs dist/S6006-Coupled-Plastic-k0-nc.json --mode=frozen-pressure --max=1.2 --increment=.05

The CLI names K0-NC and OCR2 runs separately; use separate working dirs
for 1-day and 30-day runs with the same setting to avoid overwriting files.
No GUI changes, merge or deployment.
