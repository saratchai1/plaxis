# Round 58 · Regridding, corner transfer and plastic shear

Partial investigation only. No design release. Use the
[Nava Nakorn study](https://www.ojs.kmutnb.ac.th/index.php/jote/article/download/5451/3748)
value of 6.717 at +5.20 m MSL over four months as an independent static
query. Neither this target nor its proximity enters the path solver.
Global FS and its relative error remain null.

## Reproduce

Run `npm run verify:wall58` after setup. Parallel alternative:

```sh
python -m unittest crossv6.test_wall58
OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 python -m crossv6.study58 --workers 8
```

Use `--checks-only` to resolve the independent stress problems on stored
histories, or `--summarize-only` to validate equilibrium, connectivity,
selection and evidence without solving new paths. Outputs under
runs/round58 include 8 load histories, 10 arc histories, numeric restart
arrays, pressure, stress, plastic strain, Gauss-point histories, geometry,
independent checks, selected adaptive paths, history.csv, summary.json and
Round58.html. No pickle or generated meshes are required in source control.

## Model

Follow [Round 57](V8_ROUND57.md). Plane strain, SI per metre out of plane.
Positive x is right from the toe and y is up from assumed grade +3.80 m MSL.
The rigid base is 1.30 m wide. MC surface layer, zero dilation and the
existing tensile screen. Effective stresses and engineering plastic strains
are transported by the incremental polar rotation. The small-increment
constitutive update and original loading directions remain assumptions.
Ramp the external head to 1.40 m after 90 days of weight loading, then hold
120 days after the one-day ramp. T0 and T1e-08 identify interface
transmissivities in m²/s. Couple pressure and displacement through service.
Freeze pressure during subsequent c, tan φ and friction reduction.

### Contact

The C suffix enables the two lower corners. In the rotating frame, x
starts at the left edge and y at the underside. Smooth the minimum of
y and the nearest side distance over a 1 mm band on either side of the
bisector. Use the normalized gradient for pressure direction of the
mechanical spring. The preload stays with the soil station. A continuous
perimeter coordinate blends the three tangential coordinates. Project
shear onto μN/F with μ = 0.30. Opening releases shear and resets slip.
Differentiate the local tractions with centered 1 nm perturbations and
include analytic rotational terms. The saturated pressure trace stays
on its original material faces. The model does not handle the top corners,
self-contact, evolving permeability or cavitation.

For C paths, friction utilization is reported on the flat underside only.
The switch count classifies a point as basal if its local normal y
component exceeds 0.5. It includes unloaded points. A switch count is
not the number of points sliding at the Coulomb limit.

### Adaptive mesh selection

At F = 4, test the minimum scaled corner determinant. Below 0.20, remove
one nested refinement around the tips (3,596 to 3,366 Q4 cells). Rebuild
the state by replaying the complete load and pressure history on that
grid. Require identical accepted times and factors, exact nesting to
1e-11 m, free residual below 1e-3 in SI, increased minimum quality, less
than 1% change in crest displacement, 2% in normal force and 5% in the
relative L2 norm of pressure differences on shared nodes. Otherwise
retain the original state. These are research controls, not design limits.

`crossv6.adapt58.adaptive(t, corner=True)` builds the alternative only
on demand. The matched study caches both replays, selects a continuation
and also evaluates the unselected controls. The adaptive JSON includes
the state change at the same F so no artificial arc step is counted.
This is a single regrid checkpoint on two nested grids. It does not
interpolate stress to arbitrary new cells. Replay is more expensive but
retains each material return and its history.

### Path and mechanism

Solve a bordered pseudo-arclength system in (−crest displacement / 0.15 m,
F) using the previous secant. Both coordinates are unknown. Central
differences in F use a relative perturbation of 1e-6 from the same
committed state. Nominal ds = 0.22 and L6 corner controls use 0.11.
Newton and the plane constraint require residual ≤ 1e-8. On rejection
restore strength and halve ds to 0.0275. Retain all failed steps. Reject
scaled determinants or Jacobian ratios ≤ 0.02. Stop after acceptance at
quality below 0.04, crest excursion above 390 mm or the 9/18 step budget.
The stop, the first fully mobilized friction point and a connected zone
are distinct observations. Compare branches at common crest excursions
by local linear interpolation. Do not extrapolate beyond the last point.

Rotate the previous plastic strain before subtracting it from the new
tensor. Evaluate maximum in-plane engineering plastic shear. Divide by
ΔF before the arc, then by ds on the arc. Do not mix the two rates.
Use the lower rate at identical Gauss stations in two consecutive steps,
then check edge-connected cell paths from the underside to grade. The
thresholds are diagnostic. This is an incremental plastic-strain field,
unlike the total stretch indicator from Round 57.

### Independent checks

Reassemble free equilibrium from saved Cauchy stresses, actual pressure,
slip and current normals. Rotate the contact columns of the Q4 equilibrium
operator onto the local corner basis. Separately seek statically admissible
MC stresses at the path factor and 6.717 with and without frozen
stabilization at the reference query. Always start the conic check from
unreduced material strengths. The earlier trial using already reduced
restart laws was discarded. Require primal and dual tolerances and keep
uncertain signs unresolved within 0.1 Pa. The stress relaxation omits
spring compatibility, tensile screening and history. Its sign depends
on the compressed set and the chosen geometry.

## Observations at F = 4

| L6 corner case | T = 0 | T = 1e-8 |
|---|---:|---:|
| Day 211 crest displacement, mm | −28.327 | −28.187 |
| Crest at F = 4, mm | −184.306 | −185.860 |
| First sampled flat base friction limit | 3.875 | 3.875 |
| Initial minimum scaled determinant at transfer | 0.19390 | 0.19450 |
| Replayed minimum scaled determinant | 0.21974 | 0.22012 |
| Change in crest displacement, % | 0.00668 | 0.00717 |
| L6 dual at 6.717, kPa | −0.258 | −0.272 |
| L5 dual at 6.717, kPa | −0.666 | −0.675 |

The static margins are considerably more mesh-sensitive than crest displacement.
The 1 mm corner blend and tributary weights still need sensitivity checks.


## Predictor control

Record all secant starts, including failed backtracking. On exhaustion,
repeat the last rejected plane at the identical ds with the same predicted
factor but the last committed displacement instead of the extrapolation.
Use a fresh copy of the committed material and slip state. The force
tolerance and plane do not change. Recheck all free equations after
acceptance. Eight nominal starts recovered. Neither half-step control
recovered. At 200 mm leftward excursion the interpolated L6 corner
factors are 4.11218 and 4.10156, versus 4.11563 and 4.10506 in the
half-step runs. The shared range ends near 215 mm. The original
nominal endpoint around 4.78 and half-step endpoint around 4.22
are solver stops. Neither provides a certified strength limit.

For recovered corner cases, keep the last accepted displacement as the
next initial estimate. Try up to six further planes at ds = 0.22 with
halving to 0.0275, preserving rejected attempts. The drift and quality
stops remain active. The first arc and resumed branch have separate
history files and terminal static checks. The standalone adaptive
function returns the selected initial arc. The full study also runs the
predictor control and follow-up. Do not interpret values beyond the
matched range as step-converged.

All four resumed corner branches crossed the 390 mm diagnostic stop
on the fifth additional plane. The selected L5 branches ended at
F = 5.62905 and 5.62959 with 406.02 and 407.49 mm of leftward movement.
L6 gave 5.62897 and 5.62954. Final scaled slopes were 0.772–0.773.
An edge-connected plastic shear region persisted at all four thresholds.
The static Q4 program admits 6.717 with the relaxed constraints at those
terminal geometries. None of these observations establishes a collapse
plateau. Before interpreting larger movements, validate load rotation,
corner blend sensitivity and independent step convergence. The 414 CSV
rows include shared prefixes of separate branches and the accepted retries.
