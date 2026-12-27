# Round 52 · No-tension equilibrium, corner refinement and flooded slits

Run `npm run verify:wall52` after setup. For parallel offline histories use
`OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 python -m crossv6.wall52 --workers 4`.
The driver preserves failed trials and writes cases, summary.json, motion.csv
and a self-contained Thai HTML viewer in runs/round52. The option
`--summarize-only` audits a saved set and rebuilds the tables. The driver
uses relative beam coordinates and load control. The optional slit and
search direction controls are exposed to the Python wall system only.
All data are SI, per metre normal to the 2D plane. x points right and
y points up, with grade at y = 0 and the left base edge at x = 0.

## Trial singularities

The two 64-span, zero-tension cases keep the original Round 51 grids,
including uniform-coordinate rounding. zero2 doubles the stage counts
after the initial 90 days. No-tension return can remove a trial tangent
pivot before Newton reaches a feasible state. In robust mode first try
the ordinary reduced solve. After failed factorization or backtracking
try successive diagonal shifts of 1e−7, 1e−5, 1e−3, 0.01 and 0.1 times
the upper layer E on soil displacement DOFs only (unit thickness).
A shift changes the correction direction only. Every step needs strict
decrease of the original scaled force and volume residual norm. The
cap is 60 iterations and 15 line-search evaluations per direction.
Reject stagnation if eight consecutive iterations reduce the residual by no more than 1%.
Acceptance still requires 1e−8, with original water and contact checks.
Rejected directions and successful retries appear under retries. This
does not imply positive stiffness or uniqueness of the converged state.
The legacy algorithm is retained when robust is off.

## Mesh study

All primary cases use a base width of 1.30 m, 64 spans, friction 0.30
and top layer MC with either zero tension or c cot φ = 64.335 kPa.
The latter histories bisect existing intervals to keep parent nodes.
tip1 starts from eight face intervals. tip2 through tip6 bisect only
the end segment nearest the underside, the nearest exterior column on
each side and the first row below the base. Contact tributary lengths
and consistent water-pressure transfer use the actual segment lengths.

The alternative patch series starts at tip3. At this point the
smallest exterior spacing is 13.248 mm horizontally and 13.532 mm
vertically, less than the 20.313 mm beam span. Instead of halving those
spacings again, bisect adjacent columns and rows in bands numbered
[2,3], [4,5,6] and [8,9,10] from the corner, zero based on each parent.
halo1 and halo2 smooth the outer transition further. Both split strips
[2,3,4,5] then [4..8] or [4..9], then [8..11]. Comparing the last pair
is a sensitivity test for one outer strip per axis, not a global error bound.
The expansion check measures sensitivity to the extent of the fine
region. It cannot establish convergence as the minimum cell size tends
to zero. Use the finer case as denominator. The 1% check is per quantity
at a common load and does not certify the full model.

## Hydraulic crack

The flood is held at 1.40 m for 120 days following a one-day ramp.
closed and controlFine are intact controls. shallow and deep use
0.35 and 0.70 m vertical slits at x ≈ 2.229 m. deepFine uses 16 face
intervals at the same physical location. The slit is a prescribed
frictionless seam with paired Q4 nodes, shared tip and compression-only
penalty 100 MPa/m. Effective initial contact follows the original
K0 state. The initial hydrostatic field is balanced. Only the excess
pressure increment acts as an additional pair of opposite tractions.
The integrated total water force on each face is γw d (h + d/2).

Both traces and the tip have prescribed reservoir head, even during
closure. The surface load is split between the two mouth nodes.
Each transient solve records the crack boundary flux integral separately
from the rest of the surface, plus reservoir exchange for aperture
volume changes. The latter uses positive nodal gaps and tributary widths.
Frozen-pressure reduction advances by 0.25 up to 2.50 and by 0.125
thereafter, bisecting a rejected factor increment down to 1/64. It holds the last head and soil pressure. The
reported change in crack volume in this phase is geometric, not a time
rate. This models an ideal, permeable, pre-existing crack. There is no
fracture propagation, crack flow resistance or field calibration.
See [USACE EM 1110-2-1902, chapter 2](https://www.publications.usace.army.mil/Portals/76/Publications/EngineerManuals/EM_1110-2-1902.pdf)
for water loading in tension cracks. The discrete FEM formulation here
is a development assumption.

## Rocking and loss of support

Reintegrate normal pressure, check unilateral contact, and calculate the
moment of the vertical contact resultant about the nearest edge. This
is a contact diagnostic, not a total resisting moment. A prescribed
0.002 rad tilt of a rigid 1.30 m base resting on compression springs over
half the width gives a triangular force of 42.250 kN/m at 216.667 mm.
The 64-span numerical integration gives 42.250 kN/m at 216.455 mm.
The check covers contact only.

Require two successive accepted increments of chord rotation above
10 μrad directed toward the loaded end and opposite end gap increases
above 10 μm. A full sliding signal requires net use of at least 99.9%
twice with signed slip increments whose product exceeds 1e−10 m².
A joint candidate additionally requires the persistent shear band at
all three Round 50 thresholds for both increments and either full sliding
or rocking with the resultant at the edge twice (relative tolerance 1e−9).
This conservative screen can miss other mechanisms. Loss of all contact
is a separate stop. A failed step, a kinematic warning and the path end
are never design factors. The small-strain approximation limits the
interpretation of large displacements. The user-provided PLAXIS value
6.717 is only a reference. No design approval or global FS is released.

## Findings

Both no-tension time grids reached 2.50. For zero2 the first hold step
had a singular original search matrix at iteration 1. Two shifted
directions helped reach 9.20e−11 scaled residual. Halving the time step
changed day 211 crest motion by 0.101% and motion at 2.50 by 0.059%.

At day 211 the 0.70 m slit opens up to about 1.29 mm and stores about
0.546 litres per metre. Crest movement magnitudes are 28.617, 28.939
and 29.626 mm for closed, shallow and deep. At reduction 2.50 these
become 40.037, 41.466 and 44.623 mm. At 3.50 the deep case retains an
effective resultant 146 mm from the left edge and net friction use
of 66.26%. The finer deep case shows stronger displacement sensitivity.
These observations do not confirm a site failure mechanism.

Direct tip2 to tip3 changes crest displacement by 11.62% at 2.50.
At fixed minimum spacing patch5 to patch6 differs by 0.172% on day
211 and 3.191% at 2.50. The 1% target does not hold throughout the
study. No missing solver output is substituted.

With the stagnation guard, tip4 rejected the first 1.75 attempt,
accepted 1.625 and then advanced through 1.75 to 2.50. tip3 to tip4
changes crest movement by 0.955% at service and 7.320% at 2.50.
Corresponding settlement changes are 0.098% and 0.526%. The 2.50
comparison includes the extra accepted step, so the observed difference
combines discretization and load path. tip5 failed in the first hold
increment and tip6 during the ramp. These stress tests do not supply a
service state. All reported shifts and cutbacks use the original deck
strength and acceptance threshold.

The final transition tests give 0.010% at service and 0.580% at 2.50
for halo1 to halo2. Only one outer strip on each axis changes between
these grids. This is not convergence of the corner stress singularity.
