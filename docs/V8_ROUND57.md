# Round 57 · Finite sliding and coupled service

Research only. Global FS and its relative error remain unset.
The [Nava Nakorn study, pp. 7–9](https://www.ojs.kmutnb.ac.th/index.php/jote/article/download/5451/3748)
reports 6.717 and discusses 2.78 cm horizontal movement. An equivalent
observation point, displacement reset and original PLAXIS model are missing.
Report the crest, toe, soil under the base and whole-soil extrema separately.

## Repeat the experiment

Run `npm run verify:wall57` after setup. To parallelize run
`python -m unittest crossv6.test_wall57` and
`OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 python -m crossv6.study57 --workers 6`.
For saved runs use `python -m crossv6.study57 --summarize-only`.
Outputs in runs/round57 include raw histories, rejected trials, NPZ
snapshots, independent equilibrium checks, summary.json, history.csv,
and a Thai report with the shear field at the final accepted geometry.

## Mechanical and hydraulic assumptions

Follow [Round 56](V8_ROUND56.md) for geometry, material returns, plane
strain, K0 offsets, gradient stabilization and frozen external loads.
SI per metre out of plane. x right from toe, y up from assumed grade
+3.80 m MSL. Staged weight for 90 days, one day to +5.20 m outside,
then 120 days of constant level. No inside head. Use μ = 0.30.
The upper layer is zero-dilation Mohr–Coulomb with the existing tensile
screen. The 1.30 m rigid base has 64 equal spans with three stations each.

* Project each soil quadrature point onto the rotating straight underside.
  Evaluate the lever arm continuously and recompute its master span.
  For a straight rigid master the interior force is independent of span ID.
  Anchor friction history on the soil. At each end use a cubic smoothstep
  on the inner 0.1 span (2.03125 mm), including its derivative. Outside
  the base, eliminate mechanical traction and reset slip. This regularized
  edge rule needs a width sensitivity study. It does not switch stations
  onto side faces. Side pairing, full saturated pressure trace and material
  integration weights are unchanged.
* Solve displacement and excess pressure together during service. Integrate
  det(I + grad Δu) − 1 with Q4 weights on the previous accepted grid.
  Subtract the weighted change of normal closure on the interface.
  The volume derivative is the negative transpose of the mechanical
  pressure block. Hold storage and pressure stabilization in reference
  coordinates. Rebuild bulk Darcy and line conduction on the last
  accepted grid, using T = 0 or 1e-8 m²/s. Apply backward Euler.
  The fixed-flow controls change only the conductivity geometry.
  No evolving permeability law, cavitation or unsaturated flow.
* During reduction hold day-211 pressure fixed and divide c, tan φ and μ
  by the prescribed F. Compare L5/L6 with steps of 0.125 and bisect the
  L6 increments above F = 2.5. Compare only common accepted factors,
  with the finer crest value as denominator. Stop at 260 mm absolute crest
  excursion, F = 4.75 or exhausted cuts. The last F is a diagnostic.
* Require scaled equilibrium residual ≤ 1e-8, minimum scaled corner
  determinant and Jacobian ratio above 0.02 and absolute per-step
  fluid imbalance below 1e-7 m². Reject invalid trials before mutation,
  halve increments down to 1/64 service or 1/128 strength and retain
  failed attempts. Reassemble saved stresses, pressure and contact slip
  to check every free equation to 1e-3 N or N m per metre. Also sum the
  rigid free body directly in global coordinates about the toe.

## Mechanism and independent comparison

The incremental principal stretch difference per increment of F is a
kinematic shear measure. Take the minimum at matching Gauss stations
across F = 2.5 to 4 and 4 to the last accepted point. Require an
edge-connected chain of selected elements from the underside to the ground
at thresholds 0.01, 0.02 and 0.04 per unit F. This includes elastic strain.
Neither connected deformation nor fully mobilized base friction is a
sufficient collapse criterion.

The crossed-triangle control uses the initial geometry with final coupled
pressure. Separately solve weak Q4 equilibrium at saved configurations,
using active compressed stations only, at the actual F and at 6.717.
Repeat the latter without the frozen stabilization force. The MC stress
program omits history, tensile screening and spring compatibility.
Both discretizations share the same optimizer. Accept only checked primal
and dual signs outside 0.1 Pa. Keep rejected trials and uncertain signs
unresolved. Geometry-specific admissibility cannot certify a reachable
failure path or a design value.

## Results for the two L6 nominal paths

| Observable | T = 0 | T = 1e-8 |
|---|---:|---:|
| Service crest displacement, mm | −28.331 | −28.190 |
| Toe displacement, mm | −14.316 | −14.275 |
| Largest absolute underside soil displacement, mm | 14.427 | 14.377 |
| Largest absolute soil displacement, mm | 17.774 | 17.682 |
| Peak nodal pressure change from fixed flow at day 211, Pa | 25.105 | 16.740 |
| First sampled full net base friction F | 3.625 | 3.750 |
| F = 4 crest displacement, mm | −182.386 | −183.820 |
| F = 4 remapped load-bearing stations | 61 | 58 |
| Last accepted crest displacement, mm | −272.185 | −273.417 |
| Final peak loaded slip variable, mm | 48.052 | 46.757 |
| Minimum scaled determinant on final grid | 0.067 | 0.069 |
| Final Q4 dual margin at 6.717, kPa | −1.094 | −1.098 |
| Same check excluding stabilization, kPa | −0.826 | −0.834 |

The four nominal L5/L6 paths reached the drift stop at F = 4.625.
Seven stations moved outside the underside at that point. At the 4%
threshold the L6 repeated shear region extends from near the toe to
x = −0.93 m and depth 1.81 m in initial coordinates. It connects at 8%
but disconnects at 16%. Full net friction first occurred at different
sampled factors on L5 and L6 in the sealed case. Small displacement
differences do not guarantee a converged slip onset.

With matched day-211 pressures the crossed triangles exclude 6.717.
L6 Q4 at day 211 also excludes it (+0.110 and +0.096 kPa). On the
F = 4 configurations Q4 admits it (−0.700 and −0.710 kPa). This change
is conditional on geometry and the compressed set. Follow-up work should
resolve side-to-base transitions, rotation of applied loads, remeshing
and a path-following check near the limit before interpreting global FS.

All 296 accepted states passed the guards. No cuts were needed. For
T = 0 and T = 1e-8 respectively, peak L5/L6 differences above F = 2.5
were 0.467% and 0.464%, through F = 4.625. Peak L6 step differences
were 0.876% and 0.866% through the last common F = 4.5. Both refined
paths crossed the drift stop at 4.5625. These relative differences measure sensitivity of crest motion only.
