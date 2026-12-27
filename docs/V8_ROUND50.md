# Round 50 · Tensile limits and corner sensitivity

Run `npm run verify:wall50` with OPENBLAS_NUM_THREADS and OMP_NUM_THREADS
set to 1. It reruns seven histories and writes individual JSON, a summary,
paths.csv and a Thai HTML report under runs/round50. Checkpoints include
rejected continuation trials. A failed fixed stage aborts that path.
Only a complete compatible set can be summarized.

## Constitutive scope

Optional `tensileStrength` (Pa, positive magnitude) adds three associated
principal tension planes to perfect Mohr–Coulomb. The material integrator
uses positive compression, so each constraint is −σᵢ ≤ T. Solve one to
three active equations including MC intersections with nonnegative
multipliers, test all inequalities and differentiate the spectral return
on the selected branch. The tangent at a switch is one-sided. No change
to the legacy law when omitted. This volumetric plastic flow can return
a hydrostatic trial beyond the tip even with zero shear dilation.
The zero limit is a no-tension assumption. The upper limit c cot φ is
a geometric bound, not measured tensile strength. See the
[Itasca MC formulation](https://docs.itascacg.com/itasca950/common/models/mohr/doc/modelmohr.html)
for the tensile bound. The active-set implementation here is independent.
Static wall envelopes with this option are rejected. No crack opening
law, hydraulic crack coupling or tensile softening is represented.

## Experiment

Use the Round 47 staged scenario, grade assumed +3.80 m, water head
1.40 m sustained 120 days after a one-day ramp and 90 days of preparation.
Positive x is right, y up. The reported corner value is tensile-positive
effective principal stress in the exterior cell ending at x=0, y=−0.70 m
at its bottom right corner. Only the upper layer gets the cutoff.
Freeze pressures and divide cohesion, tan φ and interface μ by the
continuation factor. The ratio c/tan φ stays constant.

The refinement driver bisects the nearest exterior strip on both sides,
the first row under the footing and the end-face spacing if the monitored
corner reaches half the cap (1e−6 Pa tolerance) at a saved service or
fixed reduction stage. Every mesh restarts from the initial state.
The seven evidence runs were scheduled in parallel and the indicators
checked afterwards. This is structured strip refinement with a preset
budget. Base element spacing stays fixed. The test does not bound
discretization error or resolve a corner singularity.

## Mechanism screen

Use accepted arc steps with final scaled residual below 1e−8. Require
two consecutive increments with settlement growth above 10 μm each
and factor increase no greater than 1e−5 each. Require persistent
edge connectivity at all three incremental shear thresholds
(0.00005, 0.0001, 0.0002) on both steps plus either nonpositive
minimum scaled symmetric tangent eigenvalue on both or net underside
friction use at least 99.9% on both. These are screening assumptions.
Compare first onsets across three meshes and a halved step with
less than 1% spread. Isolated sliding and mechanisms without settlement
may escape this screen. An event never releases a global FS.

The independent horizontal sliding example imposes 50 kPa effective
compression over 1.30 m and 10 kN/m drive. Bisection on integrated
underside reactions gives 1.950 and 2.925 for μ=0.30 and 0.45,
matching μN/H within 1e−10. This checks contact only. Point tests also
cover hydrostatic tip return, elastic unloading and mixed-plane tangents.

## Findings

At μ=0.30 with T=64.335 kPa the 1008, 1238 and 1632 cell meshes
give crest x −26.417, −27.429 and −28.224 mm on day 211.
The last mesh pair changes settlement by 0.26% and crest motion by
2.82% relative to the finer result. At factor 2.50 crest motion
changes by 17.46%. The 1008-cell no-tension result is −31.756 mm
on day 211. Neither tensile assumption is calibrated for this site.

The 1008-cell apex runs with 22 × 0.08 and 44 × 0.04 accepted
arc steps end at 3.14033 and 3.13952. The old local return failure
is passed. Path endpoints depend on budget and cutbacks. Do not
interpret them as collapse or compare them as relative errors against
the user-supplied PLAXIS reference 6.717. Global stability remains open.
Next vary the underside element spacing independently and track
rotation and sliding at common reduction factors before extending paths.
