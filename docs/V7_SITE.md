# Round 22 • Staged consolidation of confined soil layers

`analysis="site"` expands a bounded project into a [general SI](../general/contract.md) consolidation deck. The same sparse displacement–pressure solver runs every step in Q4 plane strain or H8 three dimensions. The synthetic example represents a 9 m section with 4 m of lower soil and 2 m of upper soil. The specified surcharge increases from 35 kPa to 70 kPa on day 10.

## Reproduce a calculation

From the repository root, after installation, use the project Python environment.

~~~sh
python -m general < examples/v7-site.json
python -m unittest general.test_site -v
~~~

To retrieve the full mesh, stress fields and nodal history, reconstruct the expanded deck. Compare its digest to the compact result. A full run can be large. Keep it outside source control.

~~~python
import json
from pathlib import Path
from general import solve
from general.site import build

model = json.loads(Path("examples/v7-site.json").read_text())
model.update(mode="3d", depth=4, nz=2)
summary = solve(model)
fields = solve(build(model))
assert fields["sha256"] == summary["deckSha256"]
print(summary["history"][-1])
~~~

## Input and units

Set `units="SI"` and use JSON numbers. Supply every field in the [example](../examples/v7-site.json). Layers are ordered **from the base upward**. The local origin is the lower left front corner, x points right, y points up and z is the extrusion direction. Plane strain represents a 1 m section. Three-dimensional models additionally require `depth` along z and `nz` cells. The plane model rejects those fields.

| Quantity | SI interpretation | Permitted range |
| --- | --- | --- |
| width, depth | x and z dimensions in m | 0.01–10,000 |
| nx, nz | horizontal element counts | 1–40 and 1–12 |
| layers | from bottom to top | 1–12 |
| thickness, cells | layer thickness in m and number of vertical elements | 0.001–1,000 and 1–160 |
| E, nu | drained Young modulus in Pa and Poisson ratio | 1,000–10¹² and 0–0.49 |
| k | isotropic saturated hydraulic conductivity in m/s | 10⁻¹⁴–0.1 |
| storage, alpha | constrained fluid storage in Pa⁻¹ at fixed strain and Biot coefficient | 0–0.001 and 0 < α ≤ 1 |
| stages | sequential chronological entries | 1–24 |
| duration, steps | seconds and uniform increments within a stage | 1–10¹¹ and 1–1,000 |
| surcharge | absolute downward pressure in Pa | 0–10⁹ |

Counts are integers. These numerical bounds do not establish physical suitability. The model rejects unsupported keys, over 1,500 total increments, over 3,000 Q4 nodes or 1,500 H8 nodes, and more than 240,000 node-increment pairs before assembly. The underlying solver may also reject a singular or poorly conditioned system.

## Governing equations and state transfer

Small-strain isotropic Biot consolidation uses tensile stress and extensional strain positive, compressive excess pore pressure p positive, and effective skeleton stress σ′ = C ε. The total stress is σ = σ′ − αpI. The incremental reference state has zero displacement and excess pressure. The top is drained and receives downward traction q. All other faces are impermeable. The base restrains y displacement. The side faces restrain their outward normal component. Layer interfaces share nodes and align with element rows.

Each stage replaces the previous surcharge at its start. Backward Euler advances the solution without resetting p or u. The discrete equations are

~~~text
K u(n+1) − Qᵀ p(n+1) = f(n+1)
Q [u(n+1) − u(n)] + S [p(n+1) − p(n)] + Δt H p(n+1) = 0
~~~

K is the skeleton stiffness. Q integrates Biot coupling with volumetric strain. H integrates Darcy flow with k/9810, using water unit weight 9,810 N/m³. S contains physical fluid storage and the parent solver's cell-mean projection stabilization. The stabilization integrates to zero for a constant test function. The pressure and displacement use equal-order interpolation with full Gauss integration. See [the assembly](../general/system.py) and Biot (1941), *General theory of three-dimensional consolidation*, Journal of Applied Physics 12, 155–164, doi:10.1063/1.1712886.

## Reading and checking results

The compact result includes canonical input and deck SHA-256 digests, original model, solver version, UTC timestamp, element count, node count and total displacement plus pressure DOFs before restraints. Each history row is a solved increment. The first row is at the end of the first step. Compact stage numbers start at 1. The raw deck uses zero-based indices.

- Settlement in m is minus the interpolated y displacement at the top centre. Excess pressure in Pa is interpolated at the base centre. The final settlement of each layer uses the displacement difference between mean interface elevations.
- Positive outflow is water leaving through the drained top during the increment, in m³. A negative value represents inflow, which can occur during unloading. An excess pressure below zero need not imply negative absolute pressure.
- The dimensionless free-equation residual must be at most 10⁻⁷. The reported force error is the larger of the norm of the assembled resultant and the discrepancy between base reaction and q times footprint area A. The limit is 10⁻⁷ times the maximum of 1 N and the largest imposed load in N.
- Independent fluid accounting integrates fluid content directly from mean nodal p and u. For each row of height h the contribution is A times [α Δuᵧ + h storage (p_top + p_bottom)/2], where Δuᵧ is upper minus lower displacement. Trapezoidal horizontal weights are exact for the interpolants on this uniform footprint. The fixed side normals make the lateral divergence integral zero. The physical change in content plus integrated outward reaction must vanish. The reported error is the larger absolute imbalance of this check and the assembled fluid equation. Its limit is 10⁻¹² m³ plus 10⁻⁷ times the largest previously or currently observed magnitude of step outflow or summed absolute storage and deformation terms.
- Incomplete stages, failed convergence, nonfinite data and failed balances produce an error. Warnings flag vertical strain above 5% and appreciable negative mean pressure before any unloading. These screening checks cannot detect every pressure oscillation.

## Numerical verification

The confined homogeneous reference uses constrained modulus M = E(1−ν)/[(1+ν)(1−2ν)], C = storage + α²/M, diffusivity c = k/(9810 C), and initial undrained pressure p₀ = αq/(MC). For height H, dimensionless time T = ct/H² and bⱼ = (j+½)π, the single-drainage Fourier solution gives

~~~text
p_base / p₀ = Σ 2 (−1)ʲ exp(−bⱼ² T) / bⱼ
mean_p / p₀ = Σ 2 exp(−bⱼ² T) / bⱼ²
settlement = H (q − α mean_p) / M
cumulative outflow = A (α settlement − storage H mean_p)
~~~

The tests use these series only as independent references. At T = 0.36 they check 40 terms and require the finest relative error of each quantity to be below 0.1%. Selected absolute relative errors from the synthetic model are shown as percentages.

| Vertical cells | Increments | Settlement | Base pressure | Net outflow |
| ---: | ---: | ---: | ---: | ---: |
| 4 | 512 | 0.36742% | 0.12284% | 0.58744% |
| 8 | 512 | 0.07277% | 0.08979% | 0.11635% |
| 16 | 512 | 0.000066% | 0.07906% | 0.000105% |
| 36 | 8 | 1.49647% | 4.41540% | 2.39260% |
| 36 | 64 | 0.18857% | 0.59764% | 0.30150% |
| 36 | 512 | 0.01949% | 0.07603% | 0.03117% |

Spatial and temporal errors can cancel. The very small settlement error at 16 cells illustrates why a single endpoint is insufficient. Additional tests exercise independent drained layer compression, Q4 versus H8, section-width scaling, staged unloading, continuity across an artificial stage split, invalid inputs and deliberately corrupted balance records.

For the two-layer example, the day 40 settlement is 24.85354 mm and base excess pressure is 6.43352 kPa. Doubling just the vertical rows gives 6.43190 kPa. Doubling just the time steps gives 5.88883 kPa, a change of 8.47% relative to the original endpoint. Peak-normalized whole-history comparisons use a different denominator. Review both the load changes and the end state. The example requires further time refinement before pressure-sensitive use.

## Scope

This family assumes constant properties, saturation, linear elasticity, uniform step loading, no gravity increment, no lateral drainage and perfectly bonded horizontal layers. Three-dimensional elements allow an independent check of the constrained response but the loading remains laterally uniform. This formulation excludes finite-width footing effects, soil yielding, creep, construction-induced changes of geometry, cavitation and seepage-face switching. There is no field calibration or design approval.
