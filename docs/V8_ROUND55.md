# Round 55 · Water transmission, service recovery and continued reduction

Partial engineering study. Recovered service states do not certify
global stability. The [Nava Nakorn paper](https://www.ojs.kmutnb.ac.th/index.php/jote/article/download/5451/3748)
reports 6.717 at +5.20 m MSL after four months. Use the reference
only as a prescribed query in an independent static calculation.

## Replay

After setup run `npm run verify:wall55`. To parallelize histories use
`OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 python -m crossv6.study55 --workers 6`.
For existing cases use `python -m crossv6.study55 --summarize-only`.
The audit reads 60 case files and six static certificates in
runs/round55, solves six independent steady checks and writes
summary.json, service.csv, strength.csv and Round55.html.
The separate script `crossv6.test_wall55` checks series resistance,
steady energy, solver controls and pointwise constitutive equivalence.

## Scope and controls

Retain the [Round 54](V8_ROUND54.md) 1.30 m base, 64 beam spans and
three-point mechanical contact. x increases right from the left edge,
y upward from an assumed +3.80 m MSL grade. Model small strains and
saturated effective stresses. The upper layer is Mohr–Coulomb with
zero dilation. Retain the earlier deeper layer laws, no slit and μ = 0.30.
Use SI units per metre out of plane. Apply 90 days of staged loading,
a one-day ramp to 1.40 m head and 120 days at full head. During strength
reduction freeze pressure and scale c, tan φ and contact friction.

Default Newton behavior remains monotone. For optional windows of
2 through 8 iterations a proposed correction must decrease the maximum
scaled residual over the window. Reject stagnation if two adjacent
windows improve their minimum by at most 0.5%. Try the consistent
direction and a 0.001 E soil diagonal shift with six backtracks.
Only the search direction changes. A failed step is discarded entirely.
Bisect to 1/32 of the nominal time increment or 1/128 of a factor.
Allow up to 120 iterations for monotone accelerated service trials.
Every accepted state must meet the original scaled tolerance of 1e−8.
The optional batched upper-layer return uses the scalar active-set
ordering and checks multipliers, yield residuals and spectral tangent.
Unresolved or near-elastic points fall through to the scalar solver.
The comparison test covers mixed elastic/plastic fields, both tensile
limits, internal forces, history, stresses and tangents.

## Seven earlier stops

Keep each original geometry, material, length, contact and hydraulic
boundary. Count recovery only after the last hold step on day 211.
The primary reruns use window 4 and the original nominal time grid.
The r-series varies the number of ramp increments, using one or two
increments per 30-day hold. The hold-series tries a single ramp and
different hold subdivisions. The starting and final heads and durations
are invariant. The solver logs rejected attempts and all accepted times.

| Earlier case | Example reaching day 211 | Accepted time steps |
|---|---|---:|
| g05 | g05 | 15 |
| g06 | r7_g06 | 32 |
| patch146 | patch146 | 30 |
| patch216 | patch216 | 16 |
| patch226 | patch226 | 17 |
| patch246 | r7_patch246 | 15 |
| limit256_6 | matched256_6 | 15 |

Not every retry works. In particular the original nominal four-increment
ramp with the nonmonotone window is inadequate for several fine cases.
Keep failed trials in the JSON. Successful cases on different schedules
are alternative load paths. Do not infer uniqueness from agreement.

## Coupled seepage

The optional continuous saturated interface follows the left face down,
then crosses the base and climbs the right face. Each corner occurs once.
For nodal excess pressures p and q, segment length L and transmissivity T,
flow along the segment is T (p − q) / (9810 L). Add equal and opposite
flows in the coupled volume equations. Adjacent soil and interface share
pressure nodes. The line has no independent storage. Surface heads remain
prescribed. No gap-dependent permeability or measured leakage is assumed.
T in m²/s is a sensitivity input with no site calibration. The default is
zero. The mid-interface flux convention is positive from left to right
(the signed value is recorded in each JSON time row).

Use a separate steady Darcy solution at fixed head, with no storage or
deformation rate. Check inlet against outlet, free-node residuals and
power from boundary reactions against integrated soil and line dissipation
to 1e−7 relative. A second test imposes unit gradient along the 2.70 m
series path and recovers exactly T at each endpoint with zero internal
imbalance. The transient final outflow includes consolidation water.

| Level 6 T | Last 15-day outflow L/day/m | Steady L/day/m | Excess uplift kN/m | Day 211 crest mm | Crest at 2.50 mm |
|---:|---:|---:|---:|---:|---:|
| 0 | 0.447 | 0.377 | 9.052 | −29.591 | −52.716 |
| 1e−9 | 0.494 | 0.424 | 9.023 | −29.753 | −53.591 |
| 1e−8 | 0.898 | 0.828 | 8.959 | −29.478 | −53.927 |

The flow family keeps the upper tension limit c cot φ and gradient
length 1/16 of a beam span. wet6 repeats the middle T with twice the
ramp and hold counts and 0.125 factor steps. Day 211 crest is −29.764 mm
and the 2.50 result is −52.943 mm. This combines time and factor effects.

## Static reserve and arc

For each flow case reuse the final excess pressures in a separate
rigid-plate crossed-triangle MC equilibrium problem with no gradient
energy. Require the original primal and dual checks and signed margins
outside ±0.1 Pa. The level 6 discrete intervals are 3.55859–3.56250,
3.55029–3.55127 and 3.54688–3.55078 as T increases. The corresponding
positive dual bounds at 6.717 are 5.387, 5.436 and 5.455 kPa. The
middle T trial at 3.55078125 had a slack of only −0.085 Pa.
Keep the trial unresolved and check ±1/2048 around it. These two
additional solves give certified opposite signs. The
interface changes discharge significantly while the static interval
shifts little. This sweep cannot explain the published difference.

Continue both sealed flow cases past 2.50 with the relative-coordinate
pseudo-arclength corrector, iterative refinement and up to 18 steps.
Retain the diagnostic stop after crest motion exceeds 10% of width.
Levels 5 and 6 crossed this limit at factors 3.12770 and 3.13027.
On the finer grid the crest moved −138.74 mm and the maximum gap
reached 42.11 mm. Net friction mobilization was 26.79%. Both paths
were still rising. This is already a large movement for small-strain analysis. A connected
shear band or solver stop does not establish a factor plateau.
Keep globalFS null and designApproval false.

## Length sensitivity

Use a zero tensile cutoff in the upper layer only for the length study.
Lengths are 1/128 and 1/256 of the 20.3125 mm beam span. The fine series
uses window 4, matched uses monotone search and half doubles the nominal
hold count. All target 2.50 with 0.125 increments. Report relative crest
differences using the 1/128 value as denominator only for identical
accepted time and reduction histories. The matchedPrefix field stops at
the first differing step. A missing comparison cannot pass the 1% test.

## Synchronous comparison

The two additional paired runs each maintain two independent constitutive
histories. They use identical time and factor stations for both lengths
within a mesh level. Level 5 starts with four steps per 30-day hold,
level 6 with two. The two levels therefore do not provide a direct mesh
convergence comparison. Both use four ramp steps and nominal 0.125
factor steps. If either solve fails, discard both trials, including
any solution on the other side, and bisect the common step. Keep each
failed pair and reason. Commit only after both pass. Return to the
nominal grid after subdivision. The same 1/32 time and 1/128 factor
floors apply. Unit tests exercise a one-sided rejection and both histories.

The paired files are paired5.json and paired6.json. The driver includes
them after the individual studies. Run either independently with
`python -m crossv6.paired55 5` or `python -m crossv6.paired55 6`.
Each uses two worker processes. Audit service and 2.50 separately.
Only a completed joint path can report a final matched percentage.
