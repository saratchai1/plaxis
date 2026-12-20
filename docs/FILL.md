# Staged foundation loading and circular stability screen

**PARTIAL · HYBRID_METHOD.** The staged settlement uses a plane-strain finite element model. An optional effective-stress moment screen estimates a bracket between lifts. It cannot certify stability, identify a true collapse load or model post-failure displacement. The implementation generalizes the Q4 assembly and slip-arc quadrature in `numerical/field.py`. The general solver accepts only model data, without task selectors, benchmark files or grading information.

## Example

```python
from general import solve
soil = dict(thickness=2, cells=4, dryWeight=16000, satWeight=19810,
            kx=1e-7, ky=1e-8, nu=.2, cohesion=50e3, phi=20,
            kappa=.02, K0=.5, POP=0, **{"lambda": .1})
r = solve(dict(analysis="fill", units="SI", x=[0, 1, 2, 3, 4, 5, 6],
    waterDepth=0, layers=[soil], observe=[0],
    fill=dict(weight=17500, cohesion=0, phi=28),
    stages=[dict(width=2.5, thickness=.2, seconds=86400, steps=8)],
    search=dict(entry=[0, 0.5], exit=[4, 5], sag=[1], samples=80)))
print(r["history"], r["screenBracket"])
```

The x nodes start at the centreline, depth increases downwards, and the out-of-plane thickness is one metre. Supply top-down layers, half-widths and lift thicknesses in m, unit weights in N/m³, stress and cohesion in Pa, angles in degrees, conductivity in m/s and holds in seconds. Give modified natural-log compression and swelling slopes, unloading Poisson ratio, effective K0 and positive or zero pre-overburden pressure POP. Use nonincreasing widths. Omit `search` to solve settlement without stability screening. Use `observe` to save fields after up to six zero-based completed holds. Each frame includes downward-positive displacement, positive compressive excess pore pressure and cell-average effective stress increments [xx, depth-depth, x-depth] with tension positive.

## Formulation

The soil profile starts in hydrostatic equilibrium with γw = 9810 N/m³. Above the water level, use unsaturated weight and zero initial pore pressure. The incremental flow equation treats the entire foundation as saturated. For effective vertical compression s at the element centre define t = max(s, stressProbeFloor), default floor 10,000 Pa. Integrate κ* and λ* in natural log stress across s to s+t, switching at s+POP. With resulting strain e and p′ = s(1+2K0)/3, use a fixed bulk secant K = p′t/(s e) and G = 3(1−2ν)p′/[2(1+ν)κ*]. This approximation omits cap evolution, deviatoric yielding, creep, and stress-dependent conductivity.

Each rectangular Q4/Q4 element uses 2×2 Gauss integration with local pressure projection stabilization ∫(N−mean N)ᵀ(N−mean N)/(2G). The centre and far side restrain horizontal motion and the base is fixed. Each lift adds a uniform vertical surface load with exact consistent nodal integration, including partial edges. First solve a sealed undrained increment. For each subsequent backward Euler step, impose zero excess pressure at the surface and no-flow elsewhere. Symmetric diagonal equilibration precedes sparse LU. Check free force and fluid residuals, total support reactions, and integrated volume change against drainage reactions. A converged FE increment can still fail the moment screen. In that case the history ends before consolidation, `scheduleComplete` is false and no post-failure fields are emitted.

For each circular foundation arc, integrate c + max(0, σ′n) tan φ using cell stress projected at equal angular midpoint intervals. Compression includes initial K0 stresses. Compare its resisting moment plus the cohesive vertical fill cut below a Rankine tension crack against placed strip moments. The first ratio below one brackets the preceding and current lift heights. The search excludes arcs deeper than a semicircle. No positive driving moment produces an error when screening is requested. This simplified screen omits detailed slice equilibrium, structural reinforcement, construction equipment and failure through the fill interior.

## Public mapping and independent checks

`tracks/fill.py` pins the permitted public problem JSON by SHA-256, maps kN, kPa and days to SI and checks the lift/hold sequence. The Muar profile uses a centre section, 0.5 m lifts and 8.75-day holds. The finite out-of-plane extent is neglected. Settlement comes from the centre surface node at the end of the eighth hold. The failure-height submission uses the lower lift in the moment bracket. No field observation was used for calibration.

| Cells | Steps per hold | Secant floor Pa | Settlement at 4 m, m | Screen bracket m |
|---:|---:|---:|---:|---:|
|1,150|4|10,000|0.198934|6.0–6.5|
|4,545|8|10,000|0.213586|6.0–6.5|
|4,545|16|10,000|0.213680|6.0–6.5|
|4,545|8|5,000|0.220666|6.0–6.5|
|4,545|8|20,000|0.204272|6.5–7.0|

The public deck retains the original 10 kPa secant assumption with eight hold steps. The 4,545-cell result had maximum normalized force error 3.57e−15, fluid error 7.12e−16 and volume imbalance 2.66e−15 m³/m or less. Doubling hold steps changed settlement by less than 0.1 mm. The combined spatial and time refinement changed it by 14.65 mm. Varying the secant assumption can shift the screen by a full lift. These sensitivities warrant more spatial refinement and independent constitutive validation before interpreting field accuracy.

Run `python -m unittest -v mechanics.test_fill` for six checks covering long-time constrained compression, sealed response, outflow volume, effective overburden, partial strip forces, variable time steps, constant-cohesion circular moment, stopping behavior, input limits and revision mismatch.
