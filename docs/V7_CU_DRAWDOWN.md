# Round 34 · CU preparation and drawdown

The [Round 33 data notes](V7_SOFT_SOIL_WALL.md) specify the wall, material proxies and graph readings from the [SUT study](https://sutir.sut.ac.th/jspui/handle/123456789/7734). These sensitivity studies preserve those inputs. Both use small strains, SI units and designApproval false.

    python -m general < examples/v7-cu-path.json > cell.json
    python -m general < examples/v7-drawdown.json > section.json
    npm run verify:soil34

The last command runs tests, builds runs/soil34 and checks report.html offline in Chromium. The report contains all displayed data. The CSV files use the units below.

## CU pressure history

cu_path takes one Soft Soil material and an ordered pressurePath of positive pressure targets (Pa), duration (s) and integer steps. Use at most 98 legs and 99 total preparation increments. shear takes positive compression strain up to 0.20, duration (s) and steps. A unit axisymmetric Q4 specimen has radius x and vertical coordinate y in metres. Fix radial motion at the axis and vertical motion at the base.

During preparation the excess pressure vanishes at every node. Change total radial pressure and prescribe axial contraction equal to a third of isotropic contraction. With shifted pressures from Round 33, each contraction increment is κ* ln(Pnew/Pold) + (λ*−κ*) max(0, ln(Pnew/Pc_old)). Retain cap history across unloading. Check all normal stresses and cap pressure within one part per million of the larger target and integrated water change within 1e−7 m³. This ideal drained endpoint procedure gives no drainage timescale. Seal the sample with unit Biot coefficient and zero storage during shear. Hold radial total stress and check volume. shearPath reports additional axial compression, q, excessPressure and meanEffective (Pa), positive in compression. peakQ is the largest sampled q.

Use initial confinement 50 kPa and cap 62.5 kPa in separate specimens, then prepare at each target. This is a hypothesis about history. The control reinitializes OCR to 1.25 at each target. Both use the original slope estimates. No peak fitting. The 20 and 40 increment peaks agree with the constant-volume plateau formula in Round 33 within 0.0001 kPa. The 200 to 100 kPa unload test independently checks OCR 2 and the MC limit.

| Confinement (kPa) | Mean absolute q discrepancy, reset (kPa) | Prepared (kPa) |
|---|---:|---:|
|50|5.80|5.80|
|100|17.36|4.17|
|200|53.47|27.14|
|All 15|25.54|12.37|

cu_kPa.csv records pressure p, plotted peak, both estimates, coarse peak and theoretical limit in kPa. At BH-3 and 200 kPa the prepared estimate is 144.56 against about 122. The nominal strains, uncertain digitization, missing specimen histories and absent post-peak law limit interpretation.

## Two water levels

For flood_wall each stage accepts insideHead on the left (default zero each stage) alongside head on the right, both depths in metres above grade. Begin at zero and stay within wall height. ramp interpolates both depths. Positive x points right and y upward. Soil surface pressures and downward loads follow each side. The cover remains on the right. The signed stem shear is γw (hR²−hL²)/2. Each side contributes a moment with arm depth + h/3. Both reduction methods preserve the two water loads at frozen pore pressure. The static bracket is skipped with both heads zero. globalFS remains null.

hydraulicTransfer defaults to lumped. The consistent option integrates pressure times relative normal displacement at three Gauss points per segment with linear soil and pressure traces, cubic Hermite bottom plate and rigid end faces. The resulting U replaces H Bn in Qeff for both force and volume. Consistent base end forces subtract the distributed underside load. baseUplift is the upward resultant from excess pressure (N/m). Equal heads cancel the net horizontal load but retain opposite end thrusts and couples. Tests check both ends and the moment of a triangular pressure distribution.

Assume 90 days of construction, 1 day of filling and 120 days at 1.4 m. Raise the interior to 0.4 m over one day. Day zero starts exterior drawdown. Keep the interior fixed through day 60. All six cases run frozen-pressure reduction probes at 1.25 and 1.5. CSV columns day, outer and inner use days and metres. uplift and shear use kN/m, crest uses signed mm, moment and base use kN·m/m for the signed stem and maximum absolute plate end moment. balance is cumulative water error and rightIn and leftOut are signed step volumes in m³/m. residual is the maximum free mechanical residual in SI.

| Case | Day 1 uplift | Day 30 uplift | Day 60 crest |
|---|---:|---:|---:|
|fast, 1 day|3.194|2.380|−1.820|
|slow, 30 days|unsampled|2.132|−1.899|
|time, 8 steps per hold and drawdown leg|3.140|2.381|−1.811|
|coarse|2.739|2.450|−0.958|
|fine|3.296|2.391|−2.176|
|lumped|3.186|2.376|−1.800|

The baseline uses four steps per hold and drawdown leg. Side and base counts are 4, 6 and 8 with 1, 2 and 3 vertical subdivisions respectively. Water discrepancy stays below 8e−12 m³/m. At day 1 the medium to fine crest magnitude changes from 5.635 to 6.421 mm. Mesh convergence remains open. The signed stem actions after drawdown are −0.7848 kN/m and −0.654 kN·m/m from hydrostatics. The assumed interior depth, fully saturated boundaries and simplified wall prevent PLAXIS equivalence or field safety conclusions.
