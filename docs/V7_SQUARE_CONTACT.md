# Round 30 · Square footing contact study

Run `npm run verify:square` from the repository root with the standard Python dependencies. The command writes `runs/v7-square-contact.json` after all checks pass. Run `python -m unittest crossv6.test_square` for failure cases and limiting solutions.

## Current verification

Run the commands below using the repository dependencies with OPENBLAS_NUM_THREADS=1 and OMP_NUM_THREADS=1. The last section gives the current adaptive settings and limitations. Earlier tables document successive experiments.

- npm run verify:square:resolution measures n = 4, 5 and 6 with the original Bernstein controls, checks two complete cycles, integrates pressure over six regions and compares two contact solvers.
- npm run verify:square:uniqueness tests minimum norm shear on the subdivided n = 2 and 3 fixtures. The direct experiments deliberately omit selection.
- npm run verify:square:friction checks the coupled cone solution against the independent Newton baseline.
- npm run verify:square:review writes an offline HTML viewer. npm run test:browser:contact exercises live edits, maps, mobile layout and export.

## Model and scope

A rigid 1 m × 1 m square is pressed vertically by 0.003 m into a 4 m × 4 m × 2 m homogeneous isotropic elastic layer (E = 20 MPa, ν = 0.25). Coordinates x and z are horizontal, y increases upward from the base. Vertical movement vanishes at y = 0. Each vertical outer wall constrains its normal displacement. Symmetry planes x = 0 and z = 0 pass through the centre of the square. Forces below are four times the quarter reaction. The mesh uses trilinear H8 elements with quadratic spacing toward the footprint edges and top.

The production unilateral solver supplies the smooth case. The research script imposes full normal closure for two comparisons, perfect tangential restraint and Coulomb friction with μ = 0.1. It rejects any loss of compression. For one proportional stroke from the undeformed state, the tangential displacement is the total slip. Each iteration solves normal equilibrium and projects the previous nodal shear minus a positive scalar times slip onto a disk of radius μ times the current nodal compression. The scalar is 0.2 times the smaller tangential stiffness diagonal at that node. Symmetry reactions are excluded from the shear. The script requires a scaled projection change at most 1e-12 m within 1,000 trials, checks the cone and opposing slip direction, and rejects relative free-force residual above 1e-10 or vertical imbalance above 1e-9 of the quarter reaction.

## Numerical results

| Quarter H8 cells | Smooth (N) | μ = 0.1 (N) | Fully restrained (N) | Sliding quarter nodes |
|---:|---:|---:|---:|---:|
| 32 | 131,646.80 | 133,019.40 | 134,587.52 | 8 / 9 |
| 256 | 106,979.40 | 108,349.42 | 110,653.98 | 24 / 25 |
| 2,048 | 99,340.32 | 100,688.75 | 103,290.33 | 78 / 81 |

An independent scikit-fem H8 assembly solves both endpoints and replays the computed shear for μ = 0.1. It checks compression, vertical equilibrium, the Coulomb bound and local dissipation. Resultant agreement is required within 1e-9 relative on each identical mesh. Replay depends on the supplied shear. It does not independently solve the friction iteration or quantify continuum error.

The initial μ = 0.1 mesh increment was 7.61% of the finest reaction, larger than the 1.36% friction effect. The following study investigates that uncertainty.

## Higher-order reference and lateral boundaries

Run `npm run verify:square:study` for `runs/v7-square-study.json` and `python -m unittest crossv6.test_square_study` for the regression cases. The reference uses quadratic 27-node bricks in scikit-fem. It solves for its own nodal shear with the same Coulomb projection law. The two discretizations share the idealized geometry, material and friction model.

At 4 m width, fit F(n) = F∞ + C n⁻ᵖ to three graded meshes. Each horizontal half-axis has 2n cells and depth has n. The study rejects a nondecreasing force sequence, an order outside 0.1 to 5, nonpositive limits, disagreement above 1% between limits or a quadratic correction exceeding 2% of the finest force. These are study diagnostics. They do not establish a rigorous error bound.

| Case | n | Finest force (N) | Order | Estimated limit (N) | Correction / finest |
|---|---|---:|---:|---:|---:|
| Smooth H8 | 4, 6, 9 | 98,718.12 | 1.680 | 95,873.67 | 2.88% |
| Smooth H27 | 3, 4, 6 | 96,892.79 | 2.050 | 95,959.84 | 0.96% |
| μ = 0.1 H8 | 4, 6, 9 | 100,063.81 | 1.675 | 97,196.97 | 2.87% |
| μ = 0.1 H27 | 3, 4, 6 | 98,235.18 | 2.043 | 97,285.54 | 0.97% |

The frictional limits differ by 0.091%. The 0.97% correction is an extrapolation estimate. The earlier 7.61% measured a change between meshes.

Extend both horizontal axes while preserving all nodes in the 4 m core. Depth, contact area and stroke remain fixed. Both smooth and frictional forces must decrease by smaller increments as width doubles. The table gives μ = 0.1 forces in N on fixed core meshes.

| Core | Width 4 m | Width 8 m | Width 16 m |
|---|---:|---:|---:|
| H8 n = 4 | 108,349.42 | 104,955.02 | 104,500.48 |
| H8 n = 6 | 102,851.38 | 99,871.00 | 99,449.50 |
| H27 n = 3 | 101,198.88 | 98,383.86 | 97,968.20 |
| H27 n = 4 | 99,459.77 | 96,735.75 | 96,333.93 |

The roller distance from the footing edge increases from 1.5 to 3.5 to 7.5 m. For H27 n = 4 the changes are −2.74% then −0.42%, or −3.14% overall. The finite 16 m domain has no infinite-width qualification.

## Reversal, separation and recontact

Horizontal motion breaks symmetry. The cycle uses the full 4 m wide H8 mesh at n = 4 (1,024 cells, 81 contact candidates). Positive indentation acts along −y. Tangential force is the force on the layer. The footprint stays fixed in the small-displacement approximation.

The condensed surface compliance C maps nodal forces to displacements. Each iteration projects the normal force onto the nonnegative half-line and shear onto the updated friction disk using incremental soil motion relative to the punch. The diagonal weight W repeats the reciprocal of each node's largest diagonal compliance for all three components. The step is 0.9 W divided by the largest eigenvalue of √W C √W. A scaled force change below 1e−13 m is required within 5,000 trials. Each stage checks normal complementarity, cone admissibility, frictional dissipation, force and moment balance and an independent scikit-fem free-DOF residual. A failed stage raises an error.

1. Press 3 mm, translate +2 mm and reverse to −2 mm. With 32 increments per leg the shear reaches +10,696.50 N, sticks for four reverse increments, then slides again and reaches −10,696.45 N.
2. Reduce indentation to 1 mm, return to zero and lift 1 mm. Traverse 4 mm while open. Normal and shear forces vanish throughout the open traverse.
3. Return to touch and press 3 mm at the new position. The normal force recovers to 108,349.42 N with negligible net shear, matching the quarter model at the same resolution.

Total incremental frictional dissipation is 58.4845 J with 16 lateral increments per leg and 58.5092 J with 32 (0.042% change, study guard 0.5%). This baseline used one increment per vertical stroke.

## Cyclic refinement and partial opening

Run `npm run verify:square:cycle` to generate `runs/v7-square-cycle.json`. The mesh series uses eight subdivisions per vertical stroke and 32 per lateral leg. The separate rocking path uses eight subdivisions per segment. Force and absolute work increments must contract across the tested levels. This check does not bound the remaining discretization error.

| Full H8 cells | Forward shear (kN) | Cycle dissipation (J) | Tilt reaction (kN) | Normal first moment (kN·m) |
|---:|---:|---:|---:|---:|
| 128 | 13.164 | 70.186 | 95.448 | 40.336 |
| 432 | 11.385 | 61.314 | 80.133 | 31.921 |
| 1,024 | 10.697 | 57.834 | 74.349 | 28.767 |
| 2,000 | 10.349 | 56.117 | 71.433 | 27.220 |

Using the finer value as denominator, the last spatial increments are 3.36% for forward shear, 3.06% for cycle dissipation, 4.08% for tilt reaction and 5.68% for the normal first moment. At 1,024 cells, refining vertical subdivisions from 4 to 8, 16 and 32 gives 57.9131, 57.8342, 57.7987 and 57.7822 J. The final change is 0.028%. Dissipation sums end-of-increment shear times opposing relative slip.

For rocking, indent the centre by 1.5 mm and hold its depth while increasing downward slope toward +x to 0.006, then level the footing. The prescribed indentation is 0.0015 + slope × x in metres. Normals remain vertical in this linearized model. The reported first moment is Σ xᵢ Pᵢ for positive compressive nodal forces, with positive sign toward +x. It is not the signed external z torque.

With 2,000 cells and 32 increments per segment, 55 of 121 candidates open at maximum tilt with no shear on open nodes. The maximum gap is 1.990 mm. Node counts on this graded mesh do not represent area fractions. All 121 carry compression again on leveling. A residual first moment of −0.321 kN·m remains with friction. Rocking dissipation changes from 2.21376 to 2.21090 J on doubling 16 to 32 increments. Reclosure is evaluated at step endpoints, so the onset of local sticking or slip within a step is unresolved.

For μ = 0, separate scikit-fem Dirichlet active sets at n = 2 and 4 agree within 1.1e−6 N per node and 1e−13 m gap at full tilt. The frictional case also checks mirrored slopes and equilibrium. The independent frictional reference below extends these checks. This synthetic research model excludes finite rotations, moving footprint search, plasticity and pore pressure. No field validation or design approval is implied. The production API remains frictionless.

## Independent cyclic verification and H27 refinement

Run `npm run verify:square:validation` with the standard dependencies. The report is `runs/v7-square-validation.json`. Run `python -m unittest crossv6.test_square_newton` for the small fixtures. The study uses the same SI problem, stroke sequence and nodal Coulomb law as above. The H8 projection solver and production API are unchanged.

The separate reference assembles a scikit-fem half domain at z ≥ 0. It restrains z motion on the symmetry plane and excludes those constrained components from the shear solve. The compliance must be reciprocal and positive definite on mobile components. Unit load residuals must stay below 1e−9 N. Full forces, normal first moments and work are twice the half-domain values. Counts in the report refer to the half domain.

A damped semismooth Newton iteration simultaneously solves the normal positive-part equation and the tangential disk equation. It uses a generalized derivative including the pressure dependence of the slip radius. The residual must decrease under backtracking and drop below 1e−8 N within 60 trials. Each accepted increment also checks gap, complementarity, compression, shear limits and dissipation. This reference shares the prescribed increments and contact assumptions with the earlier solver, but constructs its own mesh, stiffness and nonlinear solution.

On H8 n = 3, 113 travel and 24 rocking stages were checked against the full domain. Maximum absolute differences were 7.17e−7 N normal, 2.994e−6 N shear, 4.98e−7 N·m first moment, 1.04e−9 J incremental dissipation and 9.95e−14 m maximum gap. Comparison guards are 1e−4 N, 1e−4 N·m, 1e−7 J and 1e−10 m respectively. A failed equilibrium or path comparison stops the study.

| H27 n | Half cells | Forward shear (kN) | Cycle work (J) | Tilt force (kN) | Normal moment (kN·m) | Rocking work (J) |
|---|---:|---:|---:|---:|---:|---:|
| 2 | 64 | 10.468 | 57.056 | 73.040 | 28.444 | 2.1885 |
| 3 | 216 | 9.981 | 54.453 | 68.538 | 25.826 | 2.4433 |
| 4 | 512 | 9.808 | 53.535 | 66.982 | 24.928 | 2.4499 |
| 5 | 1,000 | 9.730 | 53.110 | 66.258 | 24.510 | 2.4431 |

With eight vertical or rocking subdivisions and 32 per translation leg, the final spatial changes relative to n = 5 are 0.81% in shear, 0.80% in cyclic work, 1.09% in tilt force and 1.71% in normal first moment. Rocking work is nonmonotone. The checks are nodal and do not guarantee pointwise nonpenetration between quadratic nodes or continuum accuracy.

### Local reclosure

If a gap above 1e−10 m becomes compressive above 1e−6 N, discard the trial and bisect the interval until the requested local depth. Only accepted steps update motion and work. At H27 n = 4, depths 0, 2, 4 and 6 used 24, 42, 93 and 186 accepted increments. The largest edge stroke in an interval containing reclosure fell from 0.375 to 0.005859 mm. Work changed from 2.44993 to 2.45706 J and the residual normal first moment from −337.909 to −338.667 N·m. This bounds the step size for detected events. Exact first contact, events hidden within a step and between-node contact still require investigation. The reference accepts only the stated symmetric geometry and loading assumptions. No commercial or field comparison was performed.

## Between-node contact and energy audit

Run `npm run verify:square:faces` to write `runs/v7-square-faces.json`. Run `python -m unittest crossv6.test_square_faces` for analytic and regression tests. The earlier nodal reference remains available as a comparison. This experiment retains the H27 mesh, small-slope kinematics and nominal footprint.

### Gap bounds

Each top face has a biquadratic gap. In one dimension the three Bernstein coefficients are g₀, 2gₘ − (g₀ + g₁)/2 and g₁. Apply that map on both axes. A patch is bounded below by its smallest coefficient and its minimum is bounded above by its smallest corner value. Midpoint subdivision discards patches that cannot improve the upper bound and stops at a bracket width of 1e−9 m. The implementation rejects nonfinite data and exhausted subdivision budgets. These are floating-point numerical checks.

All nodal inequalities passed in the old formulation. On the n = 5 mesh at slope 0.00525, the edge at z = 0.480 m has gaps 245.223, 0 and 0 µm at x = −180, −90 and 0 mm. At x = −45 mm, interpolation gives −30.653 µm. This is penetration between two nominally closed nodes.

The alternative solves contact in Bernstein coordinates. With block transform B, displacement becomes B u, nodal force becomes Bᵀ f and compliance becomes B C Bᵀ. Nonnegative gap coefficients suffice to prevent penetration throughout the face. The control constraints can be more restrictive than pointwise contact. Friction is imposed on the transformed variables. The multipliers are generalized forces, not measurements of local pressure. Every accepted state reconstructs displacements in the original basis and checks gap bounds, force, first moment and work transfer. The run fails if a controlled lower bound falls below −1e−11 m.

| n | Original maximum penetration (µm) | Controlled rocking work, 8 steps (J) | 16 steps (J) | 32 steps (J) |
|---|---:|---:|---:|---:|
| 2 | 52.460 | 2.23452 | 2.22574 | 2.22291 |
| 3 | 46.570 | 2.45394 | 2.44468 | 2.44112 |
| 4 | 46.332 | 2.46658 | 2.45788 | 2.45473 |
| 5 | 30.653 | 2.43891 | 2.43288 | 2.43055 |

Original maxima use eight increments per rocking segment. Controlled gap checks passed at all 1,693 accepted states across the rocking, travel and local refinement runs. At the old worst point the controlled gap was +13.388 µm. At n = 5 the eight-step peak moment changed from 24.510 to 24.525 kN·m. The 32-step moment was 24.5246 kN·m. Work remains nonmonotone across meshes even with the new gap constraint.

### Energy and local events

At n = 5, 32 increments per segment give 39.11402 J of trapezoidal punch work, 36.68995 J of final elastic energy and 2.43055 J of incremental end-force friction work. The signed difference is −0.00647 J, down in magnitude from −0.04994 J at eight increments. The two quadratures differ. This residual is reported explicitly and is not credited as dissipation.

At n = 3, refining both opening and reclosure intervals by up to eight bisections used 430 accepted states. The first detected control opening was bracketed between slopes 0.00179883 and 0.00180176. A change in control activity does not necessarily identify first physical separation. Local subdivision alone left a −0.04177 J work difference. Refinement of all three segments to 32 steps reduced its magnitude to 0.00836 J. No exact event time or continuum convergence is claimed. Assess the additional restraint of the control basis before production use.

## Restraint, first separation and the 3D review

Run `npm run verify:square:review` from the project root. Open `runs/v7-square-review.html` offline. Its data are also available in `runs/v7-square-review.json`. The review is a separate research tool. The production API is unchanged.

### Independent frictionless bounds

This check reuses the scikit-fem normal compliance of the symmetric H27 half model. A separate Clarabel quadratic program minimizes strain energy for μ = 0 with 1.5 mm central indentation and a 6 mrad downward slope toward +x. K is the inverse surface compliance in kN/mm. Displacements are in mm, so kN times mm gives J. The half-domain energy factor of 1/2 cancels reflection. The normal restriction is A(u−d) ≥ 0.

Sampling gap at a nested grid of points relaxes continuous nonpenetration. Its dual feasible solution bounds the optimal energy below. Nonnegative Bernstein coefficients on every subdivided patch suffice for nonpenetration. A feasible solution bounds the energy above. Subdividing the patch relaxes the original coefficient restriction without changing the underlying volume mesh. A uniform displacement correction covers tiny primal inequality residuals. The guards reject solver failure, loss of feasibility or equilibrium and reversed intervals. Bounds describe this finite element space in floating-point arithmetic. They do not bound point stresses, mesh error, or frictional work.

For first separation the fully closed state has u = d. An independent HiGHS linear program maximizes the slope for which Aᵀλ = Kd with λ ≥ 0. The sampled dual cone is contained in the continuous one, which is contained in the coefficient dual cone. Thus both estimates bracket the last closed slope on the fixed mesh. This calculation assumes zero shear.

| Subdivisions per H27 face direction, n = 5 | Last closed slope (mrad) | Strain energy at 6 mrad (J) |
|---|---|---|
| 1 | 1.799977 to 1.811421 | 121.817977 to 121.827298 |
| 2 | 1.808417 to 1.811421 | 121.823307 to 121.827298 |
| 4 | 1.810194 to 1.811421 | 121.825300 to 121.827299 |
| 8 | 1.810710 to 1.811286 | 121.826275 to 121.827287 |

At n = 5 the original control upper bound exceeds the most refined sampled lower bound by about 0.001023 J, less than 0.00085%. This supports a small global energy bias in this frictionless fixture only.

### Frictional work by segment

The following separate μ = 0.1 experiment retains the original Bernstein control law. Values in J use 32 increments per segment.

| n | Seat | Tilt | Return | Total |
|---|---:|---:|---:|---:|
| 2 | 0.33378 | 1.20274 | 0.68639 | 2.22291 |
| 3 | 0.31908 | 1.34974 | 0.77229 | 2.44112 |
| 4 | 0.31351 | 1.36183 | 0.77940 | 2.45473 |
| 5 | 0.31057 | 1.35283 | 0.76715 | 2.43055 |

The return segment accounts for about half the final decrease from n = 4 to 5. Both tilt and return are nonmonotone. The cause remains unresolved. The frictionless energy bound cannot certify the frictional law.

### Display conventions

The viewer reflects a 231-control half footprint. Height and colour encode the selected field, with square-root scaling for mean pressure. The plotted surface connects controls for visualization. Mean pressure divides the generalized normal force by the integral of its basis, one ninth of each incident patch area. It is sensitive to the sharp footing edge. Slip is the relative control increment in compression. Gap shows Bernstein coefficients. Energy shows paired contributions mirrored to both sides, so the display must not be summed over both halves. Side-panel resultants and cumulative work already include symmetry. No value is a design capacity.

## Frictional restraint and edge slip

Run `npm run verify:square:friction` to write `runs/v7-square-friction.json`. This is a separate estimate of sensitivity to how contact is constrained. The frictionless energy bound above does not apply to this frictional experiment.

For a square of side 1 m, E = 20 MPa, ν = 0.25 and μ = 0.1, hold the H27 volume mesh fixed. Compare the original Bernstein constraints with controls on four child patches per face. Each child has its own generalized contact forces. This changes the discrete shear law as well as relaxing the normal restriction. No one-sided error bound follows. The loading is the 24-stage rocking path.

### Initial Clarabel experiment (superseded)

The conic solver uses kN and mm. With the previous slip magnitude estimate l, solve for normal gap g and relative tangential increment s under the second-order cone g + μ l ≥ μ ‖s‖. Iterate until the maximum change in l is below 1e−7 mm, at most 40 trials. At a fixed point the normal dilation term cancels. The dual cone supplies compression and tangential force. Compare baseline stage forces, moments and work against Newton within 1e−4 in kN, kN·m and J. Reject failed solves or violations of equilibrium, the continuous gap check, complementarity, friction cone or opposing slip work.

| n | Original tip force (kN) | Subdivided (kN) | Original work (J) | Subdivided (J) |
|---|---:|---:|---:|---:|
| 2 | 72.83554 | 72.82545 | 2.234517 | 2.231647 |
| 3 | 68.42890 | 68.42583 | 2.453936 | 2.454210 |

The original tip force exceeded the subdivided force by 0.014% and 0.0045% respectively. Work changed in opposite directions. Clarabel returned AlmostSolved at the final inner solve of 20 out of 24 child-patch stages on each mesh. The independent physical checks passed, with maximum free equilibrium residual below 1.3e−10 kN. The JSON records reduced-precision counts and final statuses. Treat these subdivided values as preliminary. The first dual formulation and intermediate primal trials exhausted the outer iteration budget. They were not used as results.

### Coupled correction and independent checks (direct initialization experiment)

Run the same friction command above with one OpenBLAS thread. The original controls use Clarabel for initialization and reject any status other than Solved, even on intermediate calls. Changing linear solvers or regularization alone did not reliably eliminate AlmostSolved on the redundant child controls. These now use diagonally scaled projected iteration for initialization. The JSON separates predictorStatus and iterations from the final status and corrections. The former reducedPrecisionSolves field is retired.

Both paths solve the unregularized Coulomb equations with a semismooth Newton correction, pivoted QR and backtracking. For force vector z = (p, t/μ) and displacement vector s = (g + μ‖slip‖, μ slip), require z = projection(z − s) on each Lorentz cone in numerical kN/mm units. The maximum of the projection infinity norm and absolute dot product divided by max(1, elastic energy) must be below 1e−12. Independently reconstruct displacements and check free equilibrium, pressure, control gap, cone excess, normal complementarity and opposing slip work to 1e−9 in kN, mm or J. The continuous face check retains its 2e−7 mm allowance. Baseline shear joins normal force, moment and work in the stagewise independent Newton comparison.

| n | Child tip normal (kN) | Child tip shear (kN) | Child cycle work (J) | Max child cone residual |
|---|---:|---:|---:|---:|
| 2 | 72.791359 | −0.997221 | 2.235499 | 7.02e−13 |
| 3 | 68.421206 | −1.165609 | 2.455648 | 4.75e−13 |

All 96 stages passed, including 48 child stages. At n = 3 level-1 the seed reached its 12,000 iteration budget. Nine Newton corrections brought the residual to 2.66e−15. This is convergence of the discrete equations only. At n = 2 changing the predictor scale from 100 to 10 gave tip shear −0.983452 kN and work 2.233900 J with the same acceptance criteria. Resolve solution selection before using child shear as a reference.

### Branch selection and uniqueness audit

Run npm run verify:square:friction and npm run verify:square:uniqueness with OPENBLAS_NUM_THREADS=1 and OMP_NUM_THREADS=1. Use the same side, elastic properties, μ and 24 rocking stages as the original conic experiment. These commands concern the research comparison only. The live H27 solver is unchanged.

**Which equations admit different solutions?** In the direct n = 2 experiment, β controls the projected predictor and does not enter the contact law. With independent histories, β = 10 and 100 differed by 0.01376949 kN in total x shear at tip. The first seating step already produced different normal forces. To isolate the effect of history, replay each stage with exactly the same target vector from the β = 100 path, including the previous tangential displacement. Compare the two solutions before moving to the next prescribed target. These replays are individual problems, so summing their work would not describe a physical cycle.

The direct fixed-target tip shear difference was 0.00758721 kN. At tip-4 the difference reached 0.01617105 kN with maximum control displacement difference 0.00877517 mm and both cone residuals below 4.5e−13. At tip the active normal transfer map has 81 rows and numerical rank 25 (compression above 1e−8 kN, singular value cutoff 1e−10). Redundancy alone cannot establish nonuniqueness of total shear. The replay provides numerical evidence of distinct admissible solutions even with the same prior displacement.

**Selection rule.** For each load increment, hold history fixed and add temporary independent normal compliance to the child controls, beginning at 0.001 mm/kN and halving five times. The numerical schedule is a selection convention, without a calibrated interface stiffness. Tangential compliance stays unchanged. Scale dual displacements by 50 during these intermediate Newton iterations to improve conditioning. A stalled correction triggers a fresh projection from the last committed force at the same compliance (β = 100 then 30 if necessary). Log failed attempts and reject an exhausted solve. Extrapolate the final two force vectors linearly to zero added compliance. Correct with the original matrix and accept only after all original equation and physical checks. No intermediate displacement or work enters history.

| n | Selected tip normal (kN) | Selected tip shear (kN) | Cycle work (J) |
|---|---:|---:|---:|
| 2 | 72.792584 | −0.965511 | 2.232291 |
| 3 | 68.419861 | −1.184396 | 2.453345 |

The repeatability gate for each stage is an absolute difference at most 1e−7 in normal force and x shear (kN), moment (kN·m), incremental work (J) and control displacement (mm). For n = 2 the tip shear difference fell to 4.20e−12 kN. Across 24 stages the largest shear difference was 8.28e−10 kN, below 7.56e−9 kN with a zero force start at every stage, and below 8.0e−10 kN with one extra compliance halving. The selection changes the tip force from both earlier estimates. Repeatability does not establish physical accuracy, global uniqueness, or convergence to a unique limit under other regularizations.

At n = 3 the maximum total shear difference was 1.11e−11 kN. At level-3 the β = 10 predictor led to a stalled correction at 0.001 mm/kN. Reprojection with β = 100 exhausted the seed budget but the intermediate correction converged in two iterations. This comparison includes one restart with the reference scale. It is not evidence of uninterrupted convergence at β = 10.

**Local force ambiguity before minimum norm selection.** At n = 2 level-1, 69 controls have friction margin above 1e−6 kN and slip below 1e−11 mm. Their transfer matrix M has rank 25. The 44-dimensional kernel of Mᵀ permits changes in sticking x shear without changing nodal load. Perturb both ways along a kernel vector using at most half the available margin. The two distributions differ locally by 0.000488 kN while each changes nodal load by less than 1.4e−19 kN. This example establishes local force ambiguity to numerical precision. The maximum individual force component difference between the selected warm starts over the full cycle was 0.12782 kN. Individual child forces are excluded from the resultant repeatability gate and should not be used as unique local design tractions.

### Edge accounting

Count a control as an edge control when its distance to the nearest footprint boundary is at most 10% of side length. The tributary area is the integral of the basis function, so the weighted edge area varies with mesh. This is a control-group diagnostic, not a geometric integral over an exact strip. Mean incremental slip weights by this area and includes open controls at zero. Work sums opposing shear times relative slip once, with symmetry already included.

At n = 5 the edge group carries 40.20% of the weight. Rocking produces 1.42570 J at the edge and 1.00484 J in the core. Translation with reversal produces 35.11843 J and 17.99675 J respectively. The edge accounts for 58.66% and 66.12% of total friction work. The largest single rocking slip increment was 0.02049 mm at the edge and 0.02204 mm in the core. High work at the edge is not evidence of larger slip everywhere.

## Live Workbench

Run `npm run dev -- --host 127.0.0.1 --port 3876` in a configured environment and open Contact 3D in the Workbench. Run `npm run test:browser:contact` for the live browser regression. The separate `npm run verify:square:review` report embeds the fixed n = 5 results for offline use. Opening a static HTML file does not provide a Python solver.

The local POST route /api/contact accepts only side (0.6–1.6 m), layer depth (1–4 m), E (5–80 MPa), ν (0.1–0.4), μ (0–0.4), and integer n = 2 or 3. These are UI and runtime limits, not a validated material envelope. The square layer remains 4 m wide. The same roller conditions, homogeneous linear elasticity and small-slope loading are used. The viewer runs the Bernstein Newton model, not the experimental conic comparison. Edits invalidate both paths and disable JSON export. A failed or incomplete calculation does not substitute a reference case. Each valid packet includes all inputs, the 96 rocking frames, 113 travel frames, energy and face checks and designApproval set to false.

### Uniform integration experiment before adaptive stepping

The initial refined live path took four equal substeps per displayed interval, 384 rocking and 452 travel states. Each substep updates slip history and passes the full contact audit. Maps show endpoint pressure and gap, accumulated active slip distance and summed dissipation. The offline review retains its original resolution. Run python -m crossv6.square_precision for the 1, 2, 4 and 8 substep comparison and the n = 2 seed check. The 8-substep result is a finer numerical comparison only.

| n | Path | Absolute energy imbalance, 1 → 4 (J) | Work at 4 / 8 (J) |
|---|---|---:|---:|
| 2 | Rock | 0.006415 → 0.001459 | 2.221516 / 2.221366 |
| 2 | Travel and reverse | 0.168830 → 0.033800 | 57.061736 / 57.054665 |
| 3 | Rock | 0.008356 → 0.001741 | 2.439210 / 2.438969 |
| 3 | Travel and reverse | 0.158858 → 0.030998 | 54.436823 / 54.430567 |

For each row both work and shear at the prescribed peak stage moved closer to the 8-substep result. Load refinement does not resolve spatial convergence or field uncertainty.


## Final adaptive study

**Minimum norm shear.** For the subdivided conic study only, hold the normal forces, sliding forces and converged displacement history fixed. At controls with slip at most 1e−10 mm and compression above 1e−9 kN, minimize the sum of squared tangential forces subject to the local Coulomb disks and preservation of every free nodal tangential load. The fixed z symmetry reactions can change. Constraining those reactions in the first trial left a 0.0428 kN local difference. The final solve uses a singular value decomposition to remove redundant transfer equations. It requires Clarabel Solved, checks the physical residuals and verifies that the norm cannot increase beyond rounding tolerance. Strict convexity selects a unique vector for this feasible fixed-state subproblem. The original contact law still allows multiple distributions.

Local spread is the largest absolute change of a shear component divided by the largest absolute reference component in the same stage. The gate is 0.1% across every stage, including unloading. For β = 10 versus 100 the maximum absolute spread at n = 2 fell from 0.127816 kN to 7.86e−8 kN. The largest normalized difference including the zero-start case was 0.000335%. At n = 3 the normalized difference was 0.0000161%, including the single predictor retry described above. The selected n = 2 level-1 state has 53 strictly sticking controls and a 29-dimensional x shear nullspace. The witness still finds alternatives satisfying equilibrium, outside the minimum norm convention.

**Integration.** The live and resolution studies use four base increments per displayed rocking frame and eight for translation. Bisect up to twice more when a control opens or closes, unloads from its Coulomb limit or reverses x shear. Commit only accepted states. Per-frame slip and work sum the increments, while shear magnitude, pressure and gap use endpoint values. The live field count is five. The offline n = 5 viewer retains the 32-step rocking segments of the earlier comparison. A cached Newton operator reuses the identity, scaling and projection matrix throughout each path. Two local 24-stage n = 4 timing pairs took 0.310–0.312 s with reuse versus 0.334–0.375 s with reconstruction. All stage records agreed exactly. Timings are machine dependent.

**Pressure.** Divide normal control forces by integrated Bernstein weights and reconstruct a continuous biquadratic pressure field. Integrate the clipped basis polynomials exactly over the central square, both x edge strips, the two z strips together, and the two pairs of corners. Each strip width is 10% of the footprint side. The reflected region loads sum to the full applied normal force. This analysis is distinct from grouping control points by edge distance for the slip ledger.

| n | Core (kPa) | Side edges (kPa) | +x edge (kPa) | +x corners (kPa) |
|---|---:|---:|---:|---:|
| 4 | 30.38 | 77.65 | 305.16 | 534.17 |
| 5 | 30.58 | 76.66 | 301.56 | 514.27 |
| 6 | 30.49 | 76.14 | 300.51 | 506.40 |

At tip the opposite edge and corners are unloaded. The loaded corner mean changed by 1.55% from n = 5 to 6. These averages do not establish convergence of point stresses at the singular edge.

**Independent iteration.** A diagonally scaled projection using the inverse of I + G for the scaled compliance G follows its own displacement history. It uses no Newton corrections or imported contact forces. Compare all force components and work against Newton on identical fixed paths of 24 rocking and 113 translation stages for each mesh. Maximum differences over 411 stages were below 9.55e−7 N and 1.76e−9 J. The two methods share the condensed elastic response and footprint mapping. This isolates the contact iteration and does not validate the constitutive law or field conditions.

**Mesh and energy checks.** Compare tip and forward-32 resultants and normal moments, and full cycle dissipation. Divide each absolute change by the absolute finer value. Energy imbalance is the absolute difference between trapezoidal external work and the sum of final strain energy and friction work, divided by cycle friction work.

| n | Rock states | Rock work (J) | Rock imbalance | Travel states | Travel work (J) | Travel imbalance |
|---|---:|---:|---:|---:|---:|---:|
| 4 | 768 | 2.45460 | 0.09152% | 1145 | 53.50776 | 0.03761% |
| 5 | 838 | 2.43034 | 0.08769% | 1231 | 53.07928 | 0.04158% |
| 6 | 915 | 2.41718 | 0.09301% | 1284 | 52.84313 | 0.04407% |

| n = 5 to 6 | Normal | Shear x | Moment | Work |
|---|---:|---:|---:|---:|
| Rock | 0.580% | 0.676% | 0.956% | 0.544% |
| Travel | 0.438% | 0.438% | 0.482% | 0.447% |

The final pair passes the 1% change check. All six cases pass the 0.1% energy check and the 0.001 mm penetration bound (largest computed bound below 1.4e−14 mm). The earlier n = 4 to 5 rocking shear change was 15.69% and the moment changed by 1.71%. Passing one fine pair cannot establish an asymptotic error bound. The unrefined travel pilot at four base subdivisions gave 0.1016% imbalance at n = 6, motivating eight on all travel meshes. These checks concern synthetic elastic contact only. Design approval remains false.
