# Round 53 · Corner mesh sensitivity and static reserve

**Partial.** The stabilized cases reach 2.50. The local equations remain
sensitive to corner refinement. Displacement depends strongly on the
stabilization length. No field accuracy, global safety factor or design
approval follows from the mesh test.

## Reproduction

Run `npm run verify:wall53` after setup. For parallel execution use
`OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 python -m crossv6.wall53 --workers 6`.
Use `python -m crossv6.wall53 --summarize-only` to audit saved histories in
runs/round53 and rebuild summary.json, motion.csv and the Thai HTML report.
The command fails if any adjacent primary mesh pair has different accepted
schedules, lacks a 2.50 measurement or changes crest motion by at least 1%.
Cases ending in cutback are retained as negative controls. The CSV covers
day 211 and accepted reduction states. JSON includes failed trials.

## Experiment

Repeat the Round 52 tip3 through tip6 grids with the same 64 spans.
x increases rightward from the left edge, y increases upward from grade.
Use SI units per metre out of plane. The 1.30 m plate is embedded 0.70 m.
Grade +3.80 m MSL is assumed. After 90 days, ramp 1.40 m over one day
and hold 120 days. Freeze excess pressure while reducing c, tan φ and
contact friction (initially 0.30). Keep zero dilation, top-layer MC at the
c cot φ tension limit and the existing deeper layer laws. Day 211 and
2.50 displacements include all stages. Percentages use the absolute
difference divided by the magnitude on the finer grid.

The optional stabilization adds energy on interior edges of rectangular
Q4 elements within the upper material only. For each edge integrate
G ℓ² |[∂u/∂n]|² / (2 h) along its length, with shear modulus G, mean
normal cell width h and the jump of both displacement derivatives.
Two Gauss points integrate the squared linear trace. The same matrix
enters the residual and tangent. Tests check affine motion, a known
piecewise-linear kink, symmetry, positive energy and quadratic scaling.
The fixed length ℓ changes the equilibrium model and can suppress
localization. It has no site calibration. The primary length is one
existing beam span, 20.3125 mm. This option stays outside the default
wall solver and the static strength envelope.

The batched path handles strictly elastic MC and Soft Soil points.
Near yield, substepping, HS and plastic returns use the scalar path.
Tests compare mixed elastic and yielded stresses, internal forces,
tangents, strain history and local errors. The offline Newton search
tries the original direction then a 0.001 E soil diagonal shift, up to
six step lengths each. The shift only affects search. A slow correction
(less than or equal to 5% improvement over four iterations) or failure
discards the trial and bisects from committed history. Stop after a
failed step at or below 1/128 of a nominal time step or 1/512 in
factor. Retain the original 1e−8 scaled residual and water checks.

## Results

| Level | Cells | Day 211 crest mm | Crest at 2.50 mm | Settlement at 2.50 mm | Change from prior crest at 2.50 |
|---|---:|---:|---:|---:|---:|
| 3 | 2930 | −28.341 | −30.792 | 20.724 | — |
| 4 | 3144 | −28.318 | −30.715 | 20.728 | 0.251% |
| 5 | 3366 | −28.307 | −30.681 | 20.730 | 0.111% |
| 6 | 3596 | −28.303 | −30.667 | 20.731 | 0.045% |

All primary grids took identical steps with nominal factor increments
of 0.25. The prior 7.320% included an additional accepted load step on
level 4 and used no stabilization. This is a new convergence test.
At level 6 the combined finer time and factor grid changes the 2.50
crest result by 0.769%. Its level 5 to 6 difference is 0.045%.
Peak scaled residual over all 22 histories is below 9.79e−9.

| ℓ / span | 3→4 | 4→5 | 5→6 | Level 6 crest mm at 2.50 |
|---|---:|---:|---:|---:|
| 1 | 0.251% | 0.111% | 0.045% | −30.667 |
| 1/2 | 0.278% | 0.192% | 0.087% | −36.964 |
| 1/4 | 0.191% | 0.167% | 0.105% | −42.582 |
| 1/8 | 1.206% | 0.024% | 0.101% | −47.807 |

At level 6 halving ℓ changes the displacement magnitude by 20.53%
relative to the primary value. At one eighth it changes by 55.89%.
For ℓ = 0, level 5 stalls after day 91 and level 6 stops at 1.25
(local, increment 0.25) or 1.57350 (tip, increment 0.125).
Subdividing steps alone is insufficient. The physical length scale,
uncertainty from the contact geometry and the local limit remain open.

## Independent check at 6.717

[The published Type 3 study](https://www.ojs.kmutnb.ac.th/index.php/jote/article/download/5451/3748)
reports 6.717 for four months at +5.20 m MSL. This number enters only
a separate prescribed-factor check. Using each primary day 211 pressure
field, solve the crossed-triangle MC static problem with a rigid plate,
weak equilibrium and the initial stresses. The shear envelope ignores
cap history. There is no gradient term in this calculation. Independently
bisect the admissible factor from 1 with interval tolerance 0.005.
The static and displacement methods share geometry, materials and
pressure. They have different kinematics and constitutive constraints.

| Level | Static interval | Primal slack at 6.717 kPa | Dual bound kPa |
|---|---:|---:|---:|
| 3 | 3.58594–3.58984 | 5.256 | 5.256 |
| 4 | 3.57031–3.57422 | 5.328 | 5.328 |
| 5 | 3.56250–3.56641 | 5.366 | 5.366 |
| 6 | 3.55859–3.56250 | 5.392 | 5.392 |

Positive dual bounds beyond 0.1 Pa exclude equilibrium at 6.717 in these
discrete problems. The peak dual weight lies near (−0.529, −0.044) m,
about 2.5% in one cell. This is a sensitivity indicator. At 2.50 the
finest primary mesh shows rocking, an 8.18 mm maximum base opening
and 63.78% mobilization of net friction. The persistent shear-band
screen does not confirm a mechanism. The paths stop at a prescribed
factor and cannot establish a plateau during ongoing deformation as
described in the [PLAXIS safety tutorial](https://bentleysystems.service-now.com/sys_attachment.do?sys_id=a518e36987ef0614abaf2fc6cebb356c#page=9).
Keep globalFS and relativeError null and designApproval false.
The discrepancy is specific to the model. No conclusion about the
as-built wall is supported.
