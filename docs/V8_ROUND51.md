# Round 51 · Strip resolution, rotation and prescribed crack pressure

Run `npm run verify:wall51` with OPENBLAS_NUM_THREADS and OMP_NUM_THREADS
set to 1. The offline driver runs histories independently. Files under
runs/round51/relative include SI records for every completed stage and
every reduction trial, mechanism events, motion.csv and Round51.html.
The saved deck describes the wall. Reproduction requires the Round 51
relative-beam driver, not the public deck endpoint.

## Beam and mesh

The wall is the Round 50 scenario at μ = 0.30. Head is 1.40 m above
assumed grade for 120 days after 90 days preparation and a one-day ramp.
Coordinates x right and y up. Positive rotation is counterclockwise.
At equal corner refinement, vary uniform spacing along the 1.30 m base
and corresponding soil columns. At fixed base count, repeat the Round 50
corner splits. Neither experiment estimates error against a true solution.

The assembled Euler–Bernoulli bending stiffness scales with the inverse
cube of the span. Multiplication by the full displacement can lose the
small restoring force carried by relative deflections. Direct 48 and 64
span runs stopped in line search during preparation. The optional offline
formulation stores the first node's rigid motion and subtracts its
linearized rigid field from each remaining node in **each increment**.
Use K on the deformational component, reconstruct physical displacements
for contact, soil coupling and outputs, and solve the unmodified tangent
in physical coordinates. The rigid field lies in the beam nullspace.
The relative state is committed only after convergence. The residual
threshold stays 1e−8. This is load control only. Arc continuation rejects
the new state. Only graded offline relative models allow up to 128 spans.
The regular application limit remains 64. Unit tests check rigid modes,
agreement of both formulations on a small wall and dense mesh guards.

## Motion diagnostics

At day 211 freeze pressures. Reduce c, tan φ and interface μ by the same
factor in increments of 0.25 to 2.50 and 0.125 thereafter, with bisection
on failed trials up to a 1/64 step floor. The standard sweep ends at 3.50.
The densest bases, third corner level and no-tension studies target 2.50.
The latter double the number of time steps after preparation because
the original relative no-tension cases hit a nonpositive tangent diagonal.
Compare only like grids in time, at equal factors. Failed trials do not
provide motion values. Settlement is the trapezoidal mean downward
movement of the plate. Round 50 used an unweighted node mean.

Net friction use is the absolute shear resultant divided by integrated
capacity. Local use integrates absolute traction before division.
They differ if shear reverses. Slip is pressure weighted. Flag sliding
when net use ≥99.9% twice and successive signed slip increments have
product >1e−10 m². Flag rotation with opening when gaps exceed 10 μm on
both steps, grow twice and chord rotation increments have product >1e−10
rad². Record two-step persistence of all three Round 50 band thresholds
separately. These are kinematic signals, not collapse criteria. Large
displacements are exploratory in this small-strain model.

## Independent limit equilibrium

A vertical crack of prescribed depth at the right exit cuts off the last
slice. Replace the previous exterior pressure resultant and moment there.
For depth coordinate z positive downward and water level h above grade,
integrate 9810 max(0,z+h) and its first moment about grade (N/m and N m/m).
Independent Gauss quadrature checks partial filling. Flood connection
recovers the Round 49 boundary exactly. See [USACE EM 1110-2-1902,
chapter 2](https://www.publications.usace.army.mil/Portals/76/Publications/EngineerManuals/EM_1110-2-1902.pdf)
for tension cracks and water loads. The depth, isolation and filling
choices are sensitivity inputs. Dry and grade-level isolation under
ponding require hypothetical separation. Internal pore pressure uses
the Round 49 assumed head field. No crack propagation or coupled fracture
flow is solved in FEM.

Each scenario tests 1,107 polylines with Spencer and half-sine
Morgenstern–Price. Both must pass force and moment checks, effective
compression and admissible thrust position at five resolutions from
48 to 768 nominal slices. Changes must stay below 1% at every doubling.
The local sweep varies left and right reach, central depth and two bend
ratios by ±10% or zero around each method's best shared path. Each
method's reported minimum can occur on a different path. The search
does not guarantee a global optimum or identify a field crack.

## Results

At 64 spans and first corner refinement, factor 2.50 gives −40.037 mm
at the crest. Translation contributes −7.994 mm, rotation −31.233 mm
and stem bending −0.810 mm. The maximum underside gap is 10.985 mm.
Net mobilization is 42.85% versus 87.61% integrating absolute shear.
Contact reversal matters. At 3.50 the maximum gap is 53.83 mm and
net use is 64.46%. Growing rotation does not establish full sliding.

Only the flood-connected 0.50 and 0.70 m cracks yield shared paths
(43 and 275 respectively). The additional 729 local evaluations lower
the 0.70 m minima from 10.987 and 11.231 to 10.769 and 10.890 for
Spencer and Morgenstern–Price respectively. These minima are conditional.
No global FS or relative error against the supplied 6.717 is released.

No-tension at 64 spans still stops after the ramp on a singular or
ill-conditioned tangent with doubled time resolution. Preserve the
failure without replacement or extrapolation.

With the first corner split, crest movement changes by 0.582% at
day 211 and 1.694% at factor 2.50 between 96 and 128 spans. Doubling
64 to 128 instead gives 1.323% and 3.597%. At 64 spans, corner levels
two and three differ by 1.604% and 12.098%. Settlement differences for
the latter pair are 0.062% and 0.758%. The 1% crest goal remains open.
Further investigation should address localization and opening near the
corner before interpreting dense-base results as mesh independent.
