# Layered shear-wave analysis

Use the SI interface with `analysis` set to `shear_motion`. The following synthetic example is independent of the public benchmark decks.

```sh
python -m general <<'JSON'
{
  "units": "SI",
  "analysis": "shear_motion",
  "base": {"kind": "rigid"},
  "layers": [
    {"length": 15, "rho": 1830, "Vs": 180, "cells": 40},
    {"length": 7, "rho": 2020, "Vs": 350, "cells": 20}
  ],
  "damping": [0, 0.012],
  "motions": [
    {"frequency": 2.4, "accelerationAmplitude": 0.7, "cycles": 30,
     "samplesPerCycle": 120, "window": 4}
  ]
}
JSON
OPENBLAS_NUM_THREADS=1 python -m unittest continuum.test_motion -v
```

## Input and physics

Layers run downward from a traction-free surface. Length is thickness in m, rho is density in kg/m³ and Vs is the shear wave velocity in m/s. Each layer contains equally sized two-node linear displacement elements with G = ρVs². Element stiffness is G/h [[1,−1],[−1,1]] and consistent mass is ρh/6 [[2,1],[1,2]] per square metre. Poisson's ratio drops out for vertically incident SH waves. Optional damping coefficients [a,b] in s⁻¹ and s give C = aM + bK. Each motion starts at rest independently.

- For a rigid base, input represents within motion. The relative-coordinate inertial force is −M1 times prescribed acceleration, formed before removing the fixed degree of freedom. Surface acceleration adds back the base acceleration. Supply an acceleration array in m/s² with dt in seconds for a recorded signal.
- For a compliant base, supply `{"kind":"compliant","rho":2270,"Vs":660}`. A Lysmer–Kuhlemeyer dashpot of impedance Z = ρVs applies Z(v_outcrop − v_base). The outcrop velocity is twice the upward incident velocity. For recordings provide an outcropVelocity array in m/s and dt in seconds. Harmonic excitation uses a sinusoidal velocity of amplitude A/(2πf), where A is acceleration amplitude in m/s².
- Recorded motions allow 1–32 linear interpolation substeps per input interval. Interpolation cannot restore frequencies absent from the source. Demeaning, filtering, orientation correction and baseline correction are not part of the solver.
- Harmonic inputs specify frequency in Hz and an integer number of cycles. Average acceleration Newmark integration uses β = 1/4 and γ = 1/2 with one sparse effective system factorization per motion. The harmonic result projects the final complete window of cycles onto the fundamental frequency. A relative complex-amplitude drift above 1% from the previous equal window rejects the result. Check additional windows and time increments near resonances.
- At most 200 layers, 2,000 elements, 20 motions, 200,000 combined samples and 20 million node samples are allowed. A relative acceleration-equation residual over 10⁻⁸ fails. The returned states include the surface acceleration history in SI, dt, peak time, peak magnitude, optional harmonic amplitude ratio, residual and source-model provenance. The additional peakAccelerationG field converts using 9.80665 m/s² per g.

These linear, small-strain models omit nonlinear hysteresis, pore pressure generation, inclined incidence, spatial variability and lateral radiation. A borehole motion and an outcrop motion are different boundary inputs. Do not interchange them.

## Verification and public problem mappings

The tests independently compare rigid and compliant harmonic solutions to continuum transfer functions and a two-layer transfer matrix. Other checks exercise time refinement, linearity and zero response, rejection of undamped resonance, invalid units, malformed histories, resource limits and modified public inputs. See also Kramer (1996), *Geotechnical Earthquake Engineering*, and Lysmer and Kuhlemeyer (1969), *Finite Dynamic Model for Infinite Media*.

The separate [Track B input decks](../tracks/motion.json) use only public statements and permitted input files. For harmonic cases the 20 m layer uses 80 elements, 160 steps per cycle, 36 cycles and a final four-cycle projection. This resolves the shortest requested wavelength of 50 m by 200 elements and leaves 28 cycles before the stability comparison. Rigid rock uses stiffness damping b = 0.010610 s. Elastic rock is undamped apart from the impedance boundary. The coarse run halves both element count and temporal resolution.

The [record importer](../tracks/records.py) requires pinned public hashes before copying accelerations into an SI model. The GVDA data are not included in this repository. Its 51 public layers were converted using ρ = 1000γ/9.81 for γ in kN/m³. The 50 m within record is imposed at a rigid base. The input metadata describes orientation preprocessing by the data provider using surface information. This public case cannot serve as an unseen holdout. The damped frequencies are 1.64 and 8.2 Hz, with 2% damping at each. For ωᵢ = 2πfᵢ the coefficients are b = 0.04/(ω₁+ω₂) and a = bω₁ω₂. The production deck uses at most 0.25 m spacing and 0.00125 s increments. A joint refinement check compares 102 and 202 elements using two and four substeps per 0.005 s recording interval.

| Computed output | Coarser | Refined |
|---|---|---|
| Rigid at 1.0 Hz | 1.235002 | 1.234791 |
| Rigid at 2.5 Hz | 7.689765 | 7.690807 |
| Rigid at 4.0 Hz | 1.194924 | 1.195522 |
| Compliant at 1.25 Hz | 1.397613 | 1.396817 |
| Compliant at 2.5 Hz | 6.253560 | 6.250900 |
| GVDA east peak (g) | 0.089413 | 0.089261 |
| GVDA north peak (g) | 0.045294 | 0.045074 |

The north peak changes by approximately 0.49% under joint refinement. This does not explain the previously reported large field discrepancy. Resolving that discrepancy requires independent checks on the input motion, site variability, damping and the one-dimensional linear assumption. No parameters were calibrated against observed surface peaks. These values are FEM predictions, with no grading or field acceptance inferred.
