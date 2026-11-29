# S6006 four-gate engineering review (v3.0)

The existing MC/Biot and DP/elliptic-cap research kernels are unchanged.
This work adds independent, reproducible **screening**, not construction
approval. Inputs have three distinct origins: reviewed drawing/calculation
records, explicit trial choices, or missing/user-supplied data. Unknown site
inputs remain null/blocked. No automated design acceptance is emitted.

## 1. Stability

Circular Spencer-type method, constant interslice force inclination.
Uses the existing trial section generator, midpoint integration, mixed
total/effective shear basis and prescribed hydrostatic heads; no actual
rock/toe mass or staged construction history. Coordinates x right, y up,
motion left/down, resisting shear T uphill. Let t=tan(theta), E horizontal
interslice compression, V=W+Pv, U=u*b/cos(alpha), L=b/cos(alpha).
Equilibrium gives:
  N' = [V+t Ph - U(cos alpha+t sin alpha)
        - c L/F(sin alpha-t cos alpha)]
       / [cos alpha+t sin alpha+tan(phi)/F(sin alpha-t cos alpha)]
  T = [cL+N' tan(phi)]/F
  delta E = Ph - (N'+U) sin(alpha)+T cos(alpha)
Solve sum(delta E)=0 and sum(T)=driving moment/R, reject tensile effective
normals/interslice force; report residuals and recovered thrust-line
elevations. A separate diagnostic identifies a minimum tested circle
whose approximate thrust line lies in the mass (0.01 m numerical
screen, not a design criterion). Solve independent force and moment
equilibrium, not a Bishop value relabeled. Compare Bishop on the same
circle and refine the same circle with twice as many slices. Finite
search and bounded nonlinear solve, not proof of global minimum or
root uniqueness. Independent two-slice force polygon test F=1.7,
theta=.4 rad; actual trial searches high/survey/low/drawdown. Source:
USACE EM 1110-2-1902 (2003), Appendix C-5, F force equilibrium.
https://www.publications.usace.army.mil/Portals/76/Publications/EngineerManuals/EM_1110-2-1902.pdf

## 2. Hydraulic armor and toe

Transcribe S6006 calculation PDF pages 2–3 current and wave equations
from the reviewed source register. All coefficients explicitly supplied:
D_current=.035 (phi/psi)(KT Kh/Ks) ucr²/(2g Delta_m);
D_wave=Hs sqrt(zeta_z)/(Delta_m phi cos(alpha)).
Check domain and units. No implicit coefficient defaults, no equation
validity claim, no conversion of nominal rock range/armor thickness to
D50. Actual hydraulic model and event data are missing. Toe residual
embedment = design scoured bed elevation minus actual toe bottom;
subtract specified required residual embedment to report margin.
This does not predict scour, size launching rock or check toe capacity.

## 3. Seepage, heave and filter

Restore each accepted coupled checkpoint using the existing independent
state audit. Reconstruct total hydraulic head gradients using coordinate
differences and the three-vector inverse, independently of solver flux
records. Use original mesh coordinates and linear pressure tetrahedra.
Report top boundary face normal, active-atmosphere node adjacency and
nonnegative pressure classification; a partly active face is not a
fully resolved atmospheric outlet. The outward head gradient is not
Darcy flux in anisotropic materials. Do not interpret slope-normal
gradient as a vertical heave factor. No automatic FS from a single
element or arbitrary exit distance. Separately compute ic=(gammaSat-
gammaW)/gammaW, upward i=(lowerHead-upperHead)/confirmed vertical length,
ratio=ic/i for a confirmed saturated upward path; no upward gradient
returns null rather than infinity. User supplies target ratio.
Reference: USACE EM 1110-2-2502 (2022), §7.7.5.
https://www.publications.usace.army.mil/Portals/76/Users/182/86/2486/EM%201110-2-2502.pdf
Granular adjacent-layer ratios from archived HEC-11 §4.4.1: D15 coarse /
D85 fine <5; 5<D15 coarse/D15 fine<40; coarse fines <=5%. These historical
screening ratios are not general filter design or current project
requirements. Geotextile compares actual AOS, permittivity, puncture,
gradient-ratio test values to explicitly justified criteria, not
invented defaults. Full gradations, clogging, cyclic flow, interface
shear and construction quality remain necessary.
https://www.fhwa.dot.gov/engineering/hydraulics/pubs/hec/hec11sI.pdf

## 4. BF1 and pile screening

Independent Euler-Bernoulli beam FE with exact cubic shape-function
loads for uniform and interior point loads, fixed DOFs and specified
linear springs. Sign convention downward deflection/load. Recover exact
shear/moment extrema using span equilibrium; exact in-span deflection
formula with reported maximum sampled at 41 points. Check equilibrium
and end compatibility; reject singular restraint. Supports, EI and
factored/service load cases explicitly supplied; no automated code
load combinations. Historical singly reinforced section arithmetic
reproduces the earlier BF1 workbook with trial 40 mm cover, selected
phiM=.9 and phiV=.75 (not claimed as the original report's shear
factor), simple support at 3 m and 1.4 self-weight only. Minimum
reinforcement and stirrup checks retain blocked usable flexural
capacity and reduced shear investigation cap. No minimum steel
exception, no full current RC code compliance, tension/compression
interaction, anchorage, cracking, torsion or pile bending. Axial pile
resistance = phiS sum(perimeter length unit shaft resistance) +
phiTip tipArea unit tip resistance; compare supplied factored demand
plus downdrag. Missing pile data are blocked; no group/lateral/uplift/
settlement or soil-structure interaction approval. External load and
resistance data must be provided by the responsible engineer.

## Reproduce

    node --test tests/soil3d/riverbank-design-review.test.mjs
    node scripts/run-coupled-plastic.mjs --k0 --one-day
    cp dist/S6006-Coupled-Plastic-k0-nc.json dist/S6006-Review-Day1.json
    node scripts/run-coupled-plastic.mjs --k0
    node scripts/run-riverbank-review.mjs --source=dist/S6006-Review-Day1.json --source=dist/S6006-Coupled-Plastic-k0-nc.json

Optional --input=examples/s6006-review-inputs.json (blank template;
fill only confirmed values, no assumptions silently supplied).
Optional --slices=64. Produces offline HTML, JSON, stability/gradient/
face/beam CSV. Site inputs not supplied are intentionally blocked.
All four remaining engineering gates explicitly retained, no certified
FS, hydraulic/piping/structural approval, merge or deployment. 
