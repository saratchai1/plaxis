# Round 56 · Updated geometry and rotating contact

Partial research study. No design release. The [Nava Nakorn paper](https://www.ojs.kmutnb.ac.th/index.php/jote/article/download/5451/3748)
reports 6.717 at +5.20 m MSL for four months. The source model has
not been recovered. Global FS and its relative error remain null.

## Reproduction

After environment setup run `npm run verify:wall56`. For parallel histories use
`OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 python -m crossv6.study56 --workers 6`.
Run `python -m unittest crossv6.test_wall56` for the focused checks alone.
With the original evidence in runs/round56, use
`python -m crossv6.study56 --summarize-only` to regenerate
Round56.html, summary.json and history.csv. All 576 accepted rows are kept.
The water arrays contain seconds, gravity multiplier, head in m, prior beam
crest displacement in m, cumulative water balance error and nodal excess Pa.
JSON files retain rejects separately. NPZ files contain the last grid, cell
connectivity, displacements, effective stresses and plastic strains.

## Procedure

Use [Round 55](V8_ROUND55.md) stratigraphy, upper MC layer with zero dilation
and its tensile screen, saturated effective stress and SI units per metre.
x increases right from the toe, y upwards from assumed grade +3.80 m MSL.
Take positive rotation counterclockwise. Replay 15 coupled pressure increments
from the small-strain beam on each original mesh. Apply 90 days of loading,
a one-day ramp to 1.40 m outside and 120 days at full head. Interface
transmissivity T is either zero or 1e-8 m²/s. No feedback to flow.
Continue at fixed pressure, reducing c, tan φ and friction μ = 0.30 by F.
Each trial starts from the last accepted state with strengths scaled from
the original material. F increments by 0.125 to the research cap of 4.
Half-step controls bisect mechanical increments including strength to 2.5,
interpolating the same pressure history. They do not refine hydraulic time.

* Q4 plane strain with four Gauss points. Rebuild spatial gradients after
  acceptance. For incremental Fᵢ = R U use U − I for the corotated strain
  increment, with compression positive in the material return. Assemble
  R (σ′ − pI) adj(U) in the previous frame using tension-positive effective
  stress. Transport effective stress and engineering plastic strain by R.
  The analytic derivative includes rotation and geometric terms. This
  first-order constitutive update requires step-size checks.
* A rigid embedded block replaces the flexible beam. Surface and stem loads,
  initial equilibrium offsets and gradient stabilization (length 1.30/1024 m)
  remain referenced to the initial grid. Pressure traction follows the
  rotating normal. Three points per segment use unilateral normal springs
  and Coulomb projection. Opening releases mechanical shear and updates
  the slip reference. Material pairs and quadrature weights stay fixed.
  This experiment changes both kinematics and structural compliance.
* Reject corner Jacobian ratios or scaled determinants ≤ 0.02. Newton
  accepts a relative infinity residual ≤ 1e-8 within 32 iterations with
  backtracking. Cut failed increments down to 1/32 of a service step or
  1/128 in strength. Stop on a crest excursion above 260 mm. No cuts
  were needed. Peak accepted residual was 9.85e-9. Tests cover pure spin,
  contact reversal after separation, pressure work, rollback, inversion,
  gradient reload, tangent differences and independent nodal equilibrium.

## Results

| L6 | T = 0 | T = 1e-8 |
|---|---:|---:|
| Day 211 crest x displacement (mm) | −28.322 | −28.190 |
| Small beam, same pressure source (mm) | −29.591 | −29.478 |
| Day 211 maximum opening (mm) | 3.403 | 3.452 |
| Crest at F = 2.5 (mm) | −40.958 | −41.621 |
| Crest at F = 4 (mm) | −182.965 | −184.476 |
| L5 to L6 change (%) at day 211 / 2.5 / 4 | 0.0221 / 0.0614 / 0.0056 | 0.0195 / 0.0586 / 0.0063 |
| Half-step change (%) at day 211 / 2.5 | 0.0252 / 0.5992 | 0.0259 / 0.6048 |
| First sampled full net base friction F | 3.625 | 3.750 |
| Maximum absolute slip variable at F = 4 (mm) | 27.099 | 26.314 |
| Minimum scaled corner determinant at F = 4 | 0.164 | 0.167 |

Differences use the finer result as denominator. These are local
discretization checks of displacement only. The L6 slip variable exceeds
one 20.31 mm base span. Fixed pairing needs a sliding projection check.
All 12 paths stopped at the cap. There was no demonstrated failure plateau.

## Independent equilibrium

The original crossed-triangle static MC program brackets its own L6
transition at 3.55859–3.56250 and 3.54688–3.55078. It excludes 6.717
even with μ = 0.60. A second discretization assembles current Q4 virtual
work independently of the constitutive path. It uses the same conic
optimizer with independent stress unknowns at each Gauss point. It omits
the tensile cutoff, history compatibility and the spring traction law.
Only compressed points can supply effective contact forces. Solve again
without the frozen stabilization force as a sensitivity check.

At 6.717, undeformed L6 Q4 dual margins are +0.185 and +0.179 kPa.
On the grids reached at F = 4 they become −0.699 and −0.708 kPa,
or −0.505 and −0.516 kPa omitting stabilization. Primal and dual signs
agree outside 0.1 Pa. Thus admissibility changes with geometry and contact
state. Even at F = 4 the initial Q4 and crossed-triangle spaces disagree.
A feasible stress field under these relaxations cannot establish a reachable
displacement path. Next check contact re-pairing, hydraulic feedback,
mechanical step refinement above 2.5 and equilibrium with matching spaces
before interpreting the mechanism.
