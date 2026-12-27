# Round 54 · Contact integration and strength reduction

Partial research check. No design approval. The published Type 3 factor
[6.717 at four months](https://www.ojs.kmutnb.ac.th/index.php/jote/article/download/5451/3748)
is used only as an independent query after the service solve.

## Reproduce

Run `npm run verify:wall54` after setup. For parallel histories use
`OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 python -m crossv6.study54 --workers 6`.
To audit the saved histories and regenerate the Thai HTML, paths.csv and
summary.json use `python -m crossv6.study54 --summarize-only`.
The 40 histories and six static checks live under runs/round54.
JSON records failed trials. CSV uses SI units per metre out of plane.
x increases right from the left edge, y upward from grade.

Use the [Round 53](V8_ROUND53.md) level 5 and 6 grids, 64 spans,
1.30 m width and 0.70 m embedment. Grade +3.80 m MSL is assumed.
Use the previous layered effective-stress laws and zero dilation.
After 90 days ramp water over one day to +5.20 m MSL, then hold
120 days. At fixed day 211 pore pressure reduce c, tan φ and the
initial contact coefficient 0.30 together. Use 0.25 increments to
2.50, bisect rejected reductions down to 1/128 and return to the
next quarter. Use robust service steps without time subdivision to
preserve the common grid. Residual tolerance 1e−8. Report differences
only on matched accepted schedules. Divide by the magnitude of the
second result. The reference for mesh comparisons is level 6.

## Mechanism and integration

The mechanical contact law now samples the relative normal and tangential
motions at Gauss points within each segment. Use linear soil traces,
linear plate axial displacement, cubic Hermite transverse displacement
and rigid end faces. Reconstruct initial K0 pressure at the same points.
Each has its own unilateral closure and Coulomb slip memory. The
transpose distributes the weighted reactions. Keep the existing
consistent hydraulic work matrix. For three points per segment, an
independent matrix comparison checks the mechanical normal trace against
the hydraulic integration. Additional tests check joint rigid rotation,
translation, weights and fourth moments. Fully open width uses quadrature
weights where gap exceeds 1 nm. The maximum gap is sampled.

The accelerated MC return uses cached multiplier maps to skip clearly
negative trial multipliers. Retain poorly conditioned or uncertain signs
for the original active-set test. Surviving sets retain the original
order, direct solve and yield guards. Random tests compare the full
stress, tangent, history, plastic strain and residual with screening off.
The default constitutive path and default wall contact remain unchanged.

* g0, g1, g2 and g4 keep the upper-layer MC tension limit c cot φ.
  Their gradient lengths are 0, 1/16, 1/8 and 1/4 of a 20.3125 mm span.
* short, dry0, dry1 and dry2 set the upper-layer tension cutoff to zero
  and use 1/64, 1/32, 1/16 and 1/8 span. All include flooding.
  two and four repeat dry1 with two and four Gauss points per segment.
  limit128_ and limit256_ continue the same zero-tension sequence at
  1/128 and 1/256 span. Other cases use three. Zero tensile strength is a separate hypothesis.
* patchDI keeps the original tension limit and includes only upper
  material edges whose midpoints lie less than one span divided by D
  from either underside corner. The length is one span divided by I.
  D takes 1 or 2, I takes 1, 2 or 4. Localizing the added stiffness
  causes some service failures. Exclude missing or unmatched results.
* cap repeats g1 and refined adds iterative refinement of the arc
  linear solve. Both and dry1 continue up to eight pseudo-arclength steps.
  The direction follows mean beam settlement in 10 mm units and reduction
  factor. Start at 0.15, halve on rejection to 0.01875. Stop on a rejected
  minimum step or crest drift over 130 mm. The drift limit is diagnostic.
  Relative beam coordinates remove rigid motion from internal forces.
  Apply the same gradient operator to force and tangent. For refined,
  recompute the residual of the bordered system in extended precision
  where available and reuse the LU factors for up to three corrections.
  Retain the original 1e−7 linear tolerance and 1e−8 equilibrium tolerance.
  Directional work along the accepted increment, including a comparison
  with lagged sliding capacity, is distinct from a minimum eigenvalue.
  Check connected shear over two successive increments at all three
  thresholds 0.5, 1 and 2 times 1e−4.

## Independent pressure and friction checks

Reuse only the g1 pressure field in the crossed-triangle, rigid-plate
static MC envelope. Omit gradient energy and cap history. Compare nodal
and Gauss contact at common pressure. Separately double μ while holding
all other inputs fixed and run a zero-excess-pressure counterfactual
at unchanged head and external load. This last case isolates one
algebraic contribution and is not a physical flood stage.

| Grid | Contact | Static interval at μ 0.30 | Dual bound at 6.717, μ 0.30 (kPa) | μ 0.60 (kPa) |
|---|---|---:|---:|---:|
| 5 | nodal | 3.56250–3.56641 | 5.366 | 4.800 |
| 5 | Gauss | 3.56641–3.57031 | 5.362 | 4.797 |
| 6 | nodal | 3.55859–3.56250 | 5.391 | 4.813 |
| 6 | Gauss | 3.55859–3.56250 | 5.387 | 4.810 |

The level 6 Gauss search rejected AlmostSolved at factor 1. Preserve
that rejection and independently certify both ends of [3,4] before
bisecting. Require Solved, primal and dual residuals below 1e−6 and
signed margins outside ±0.1 Pa. Zeroing the level 6 excess pressures
reduces the Gauss bound to 1.160 kPa at μ 0.30 and 0.885 kPa at μ 0.60.
All prescribed 6.717 checks remain infeasible in the discrete envelope.
These effects do not identify the actual cause of the site discrepancy.
The original PLAXIS project, stage pressures and interface data remain
unavailable. A prescribed factor, static interval, solver cutoff or
localized shear alone cannot establish a failure plateau during ongoing
deformation. See the [PLAXIS safety tutorial](https://bentleysystems.service-now.com/sys_attachment.do?sys_id=a518e36987ef0614abaf2fc6cebb356c#page=9).
Keep globalFS and relativeError null and designApproval false.

## Arc results

On g1 at 2.50 the two levels move −52.728 and −52.716 mm.
The basic corrector stops after two increments on level 5. On level 6
it reaches 2.5532 in eight increments at step size 0.01875, with
connectivity only at the two lower thresholds. The refined solve
passes all eight 0.15 steps without a cutback on both grids. Its
endpoints are 2.975680 and 2.975705, crest motions −107.969 and
−107.970 mm. The level 6 base opens by up to 32.67 mm, with effective
resultant at x = 0.187 m and net shear mobilization 18.23%.
Positive directional work and low net friction utilization do not
exclude local sliding or other unstable directions.

Both refined runs show connected plastic shear at all three thresholds
throughout these eight increments. These are absolute increment
thresholds. Larger steps can activate the screen. The factor continues
rising, with no plateau, and drift is already 8.3% of base width.
The small-strain model should not be extrapolated to a design limit.
The end of the arc budget does not supply a safety factor.

## Length and contact sensitivity

At level 6, factor 2.50 and the original tension limit the crest changes
by 11.572% when halving ℓ from 1/4 to 1/8 span and by 8.624% from 1/8
to 1/16. Turning stabilization off leaves both grids unable to finish
service. The Round 53 result of 20.53% used different lengths and
contact sampling. Differences cannot be attributed solely to integration.

With zero tensile strength at level 6, halving from 1/8 through 1/64
span yields successive changes of 4.524%, 2.901% and 1.865%.
At 1/16 span the two- to three-point contact change is 0.00433% and
three to four gives 0.000059%. Changing the tension assumption at this
same length moves the crest from −52.716 to −65.396 mm.
Zero tensile strength requires site justification. At 1/256 span level
6 stops at the first hold increment. Small changes on any subinterval
cannot certify a length-independent solution.

The audit rejects a skipped nominal factor. During development this caught
an overshoot after adaptive subdivision. The affected cases were restarted
from day zero. A final accepted 2.50 result on a different sequence of
steps is shown in the raw table but excluded from matched percentages.
