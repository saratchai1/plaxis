# Staged earthwork reductions

Use `general.solve(model)` or pipe JSON to `python -m general`. These two families accept arbitrary layered profiles and staging without site identifiers. Run `python -m unittest mechanics.test_earthworks -v` for complete synthetic examples and five independent regression tests. The input adapter in `tracks/earthworks.py` is separate from the solver and verifies the SHA-256 of public problem data before translating kPa, kN, m/day and days into SI.

Both models have `units="SI"`, `analysis`, `length`, `maxStep` (target element size), `waterDepth`, `layers` from top down and `stages`. Positive depth is down. Supply layer `thickness` in metres and `gammaDry`, `gammaSat` in N/m³. Integrate total overburden piecewise, then subtract pore pressure. Water unit weight is 9810 N/m³. Optional `pressureProfile` contains ascending [depth in m, pressure in Pa] pairs with linear interpolation and constant extension. Otherwise use hydrostatic pressure below waterDepth. Tension and observations outside the specified column are rejected.

## Excavation

`analysis="excavation"` models a free-ended one metre wall strip with flexural rigidity `EI` in N m². The displacement field is cubic Hermite with two DOFs per node. Displacement is positive towards the cut. Set each stage's absolute nondecreasing `cut` depth, optional uniform net lateral `pressureIncrement` in Pa, and optional new `supports` with `depth` in m and bilateral `stiffness` in N/m. Each support starts unstressed at the prior displacement. New stations split the wall mesh exactly at each support.

Layer inputs use `K0`, `Eur`, `E50`, `reference` (all three moduli or pressures in Pa), `exponent`, unloading `nu`, `cohesion` in Pa and `phi` in degrees. Scale the two moduli by (max(confinementFloor, K0 σ′v)/reference)^exponent. Derive each Winkler stiffness from the elastic transfer length (4 EI/E)^(1/3) for the unit strip. Soil reactions integrate over tributary lengths, with uncovered pit springs removed. Retained pressure starts at K0 σ′v and unloads with Eur. Pit pressure unloads under the removed overburden by ν/(1−ν), then recompresses with E50. Rankine active and passive stress envelopes bound both sides. The pit water profile is capped at the hydrostatic head below the cut. Newton iterations update the active slopes with residual-decreasing backtracking. Reject relative nodal residual above 1e−7 or global lateral imbalance above 1e−6.

This is a reduced beam model. It omits corners, floor bending, shaft interaction, nonlinear continuum stress paths, interface slip and transient coupled flow. The selected wall output is the largest signed nodal movement towards the cut in metres with its depth.

## Vertical drainage and vacuum

`analysis="vacuum_column"` uses linear pressure elements with consistent storage and backward Euler. Specify observation depths in `observations`. Layers use modified compression and swelling indices `lambda`, `kappa`, `ocr`, `pop` in Pa and vertical and horizontal conductivities `kv`, `kh` in m/s. Each stage has `seconds`, `steps`, incremental `loadIncrement` in Pa and positive absolute `vacuum` in Pa. Load changes act as instantaneous undrained pressure increments. Excess pressure equals negative vacuum at the surface. The base is sealed.

Optional triangular `drain` inputs are spacing, length and diameter in metres, `smearRatio`, `permeabilityRatio` (kh/ks) and discharge `capacity` in m³/s. For triangular cells of diameter D = spacing × √(2√3/π), the Hansbo-type sink coefficient is 8 kh/(γw D² F). Here F = ln(D/diameter) − 0.75 + (kh/ks − 1) ln(smearRatio) + π z (2L − z) kh/capacity at element centre z within drain length L.

The vertical equation is M Δp + Δt [K p + R (p + vacuum)] = 0 on free nodes. M integrates the lagged tangent compressibility (κ* or λ*)/σ′ and K integrates Darcy conductivity divided by γw. R integrates the radial coefficient. Reject free-node relative residual above 1e−7. Recover settlement by integrating incremental logarithmic compression from the fixed base upwards, retaining the historical maximum preconsolidation stress. The time-lagged storage tangent is approximate on load reversal and yield crossing. A small algebraic pressure residual does not establish exact nonlinear volume balance. This is small-strain, one-dimensional consolidation with equivalent drainage. Creep, lateral spreading, well hydraulics outside the stated approximation and large-strain changes in drainage length remain excluded.

## Reproduction and sensitivity

The pinned public models were run without reading grades or measurements. The extraction deck records nominal discretization. The refinements below divide both the maximum spatial step and the drain time increment by the listed factor.

| Refinement | Wall elements | Peak mm | Depth m | Column elements | Day 145 settlement at 0 / 3 / 6 m, m |
|---|---:|---:|---:|---:|---|
| 1 | 112 | 39.93784 | 17.0000 | 72 | 1.323976 / 0.870750 / 0.473710 |
| 2 | 224 | 39.67852 | 16.8750 | 144 | 1.323473 / 0.869564 / 0.472608 |
| 4 | 447 | 39.60307 | 16.8125 | 288 | 1.323473 / 0.869435 / 0.472513 |

The first 4× wall run stalled during the active set line search. A uniform subdivision per support span removed short end elements but the solve still stalled. The L⁻³ bending product amplified cancellation between large translations. The corrected residual removes a rigid element translation before forming the local forces, using extended precision where available. The sparse tangent solve remains double precision. Repeated 4× checks passed the unchanged tolerance with maximum relative residual 8.16e−10 on Linux. Peak depth still depends on nodal spacing.

The public instruction describes a well radius while the field is named `dw`. Track B treats it as a radius. Repeating the nominal calculation with a diameter interpretation yielded 1.314074 / 0.862349 / 0.468343 m. This difference represents input ambiguity. No parameter fitting was performed. Refinement and algebraic convergence alone cannot validate these predictions against field conditions.
