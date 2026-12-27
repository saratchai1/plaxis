# Round 59 · Corrector recovery and rotating flood loads

Partial numerical investigation. The [Nava Nakorn paper](https://www.ojs.kmutnb.ac.th/index.php/jote/article/download/5451/3748)
reports 6.717 for four months at +5.20 m MSL. Use this number only to query
independent static problems. No calibration to it, design approval, global
safety factor or relative error against PLAXIS.

## Reproduction

Run `npm run verify:wall59` or, on a multi-core machine,

```sh
python -m unittest crossv6.test_wall59
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
python -m crossv6.study59 --workers 8
```

The script reconstructs missing Round 58 controls. For packaged evidence,
copy the round58 subdirectory to runs/round58 and root JSON/NPZ/NPY files to
runs/round59. Add `--checks-only` to rebuild the conic checks from saved
states, or `--summarize-only` to validate saved results and write summary.json,
adaptive*.json, history.csv and Round59.html. Keep the failed steps in each
case JSON. Old and new loading laws have separate histories.

## Fixed-load control

Resume each rejected L6 corner half-step from its committed state, with
the original plane, direction and increment. Permit temporary residual
growth below max(0.05, 5 times the current error) inside Newton, with 24
iterations and the original final tolerance of 1e-8. Require forward motion
within twice the predicted secant length. Record every iteration error.
Repeat with a secant predictor and also try halving the rejected increment
with strict descent. Compare the two step schedules at 250 mm by linear
interpolation within accepted intervals. Matching one local solution from
two starts does not establish global uniqueness.

## Moving loads

Use [Round 58](V8_ROUND58.md) plane strain, SI per metre out of plane.
Positive x points right from the toe, y upwards, rotation positive
counterclockwise in radians. Assume grade +3.80 m MSL, embedment 0.70 m,
width 1.30 m, exposed height 1.70 m, right reservoir. Apply weight over
90 days, ramp head to 1.40 m in one day, hold 120 days. Couple flow through
service with interface transmissivity 0 or 1e-8 m²/s. Freeze material
pressures in reduction. Retain the incremental rotated stress update,
zero-dilation surface MC, tension screen and corner contact. Reduce c,
tan(phi) and contact friction with F.

At each trial integrate the hydrostatic triangle on the rotated stem and
the clipped linear pressure on the rotating cover. Zero head means dry.
Reject overtopping. Keep gravity vertical, move the stem and effective plate
weight moment arms, and include the external load derivative in Newton.
This idealizes the cover as moving with the footing. Far-field soil loads
and pressure trace retain their original definitions. Verify moved resultants
by independent two-point quadrature on each wetted interval. Reassemble
free forces and moment from stored stresses and contact within 0.001 SI.

Advance F by up to 0.125 through 4 with cutbacks. Separately switch from
F=3.5 to horizontal crest displacement control, solving F as an unknown.
Compare 270 to 390 mm in 30 mm increments and bisect each interval on L6.
Allow cutbacks to 3.75 mm and stop below scaled Jacobian 0.04. A restart at
F=4 beyond the displacement window is marked outside in the summary and
contributes no displacement steps. Do not extrapolate missing stations.

At common checkpoints, select among full independent histories L6 → L5 → L4
when scaled Jacobian drops below 0.20. Require improved quality, changes below
1% for crest and F, 2% for contact normal and 5% for common-node pressure
Euclidean norm, plus equilibrium. The composite path references the selected
restart files. This approach only supports these nested meshes. It cannot
transfer local plastic history to an arbitrary new mesh.

## Independent checks

Re-solve equilibrium at the accepted F and at 6.717 with virgin strengths
reduced once, repeating 6.717 without the stabilization force. Require
primal and dual residuals below 1e-6, gap below 0.1 Pa and a resolved sign
outside ±0.1 Pa. Retain unresolved cases. These are frozen-geometry stress
problems with a fixed active set. They omit history, the full tension law
and kinematic compatibility. Inspect shared incremental plastic shear over
two steps at four thresholds. Connectivity alone cannot locate a limit point.

## Findings

Both strict descent retries at ds=0.01375 failed. At the old ds=0.0275,
the new corrector reached 4.242100 and 4.242540. The alternate start changed
F by less than 1e-12. The two schedules differed by about 0.15% at 250 mm.

For moving loads, L6 crest motion at F=3.5 increased by 98.42% and 100.82%
relative to the old model. All six load paths reached F=4 beyond 390 mm.
The eight sweeps starting at F=3.5 reached 390 mm without cutbacks.
Across the five stations the largest L4/L5, L5/L6 and L6 step-halving
differences in F were respectively 0.02081%, 0.00786% and 0.139%.
Both replays selected L5 at F=3.5 then L4 at 270 mm. By 390 mm the selected
scaled Jacobians fell to 0.161 and 0.166, below the trigger with no coarser
candidate. This is a remaining quality limitation.

At 390 mm, L6 nominal/half F was 3.932059/3.937528 (sealed) and
3.910146/3.915039 (channel). F was still increasing despite connected plastic
shear at all four thresholds. All eight endpoint stress problems admitted
their own F. At 6.717, keeping geometry fixed and scaling the stored jump
force to 0, 25, 50, 75 and 100% gave L6 infeasible, infeasible, feasible,
feasible, infeasible for both waters and step sizes. At full force L4 and
L5 were feasible. This sensitivity test changes only the static RHS.
Next isolate the stabilization term in the path itself and test independently
refined stress spaces before interpreting a limit. No global failure was
identified in the sweep.
