# S6006 · 1D Biot consolidation verification

This is an independent, saturated, laterally confined **one-dimensional** benchmark, not a coupled 3D bank implementation. It establishes a reference that can be rerun against a future three-dimensional displacement/pressure implementation. See the [GEOS Terzaghi-type analytical validation example](https://geosx-geosx.readthedocs-hosted.com/en/develop/docs/sphinx/basicExamples/poromechanics/Example.html).

## Mathematical assumptions

The column is homogeneous and linearly elastic, drained to zero **excess** pressure at the top, sealed and fixed at its base. Depth is positive down. The benchmark applies instantaneous step load q, then holds it constant. It does not model unsaturation, gravity increments, alternation of stratigraphy, plasticity or gradual water drawdown.

With positive compressive strain e and constrained modulus D = E(1−ν)/[(1+ν)(1−2ν)], equilibrium gives e = (q−αp)/D. Incremental fluid content is S₀p−αe. Eliminating e exactly gives effective storage S = S₀+α²/D. The no-flow-at-instant-of-load condition gives p₀ = αq/(DS), uniform in the interior. This shows both couplings: pressure unloads the soil skeleton, and its volume strain alters fluid storage.

After the step, p evolves by diffusion with cᵥ=mobility/S. Mobility is **m²/(kPa·day)** in flux = −mobility·∂p/∂z; it is not the hydraulic conductivity input used by the seepage tool. Cell-centred face balances use backward Euler, a half-cell distance at the top and zero flux at the base. Settlement integrates e across the column. The independent Fourier solution uses sin[(n+½)πz/L] modes and integrates them analytically for settlement. At time zero the drained-boundary step is discontinuous; no finite physical instantaneous drain rate is reported.

## Reproduce

```sh
node scripts/verify-biot-column.mjs
node --test tests/soil3d/consolidation-column.test.mjs
```

With the illustrative default column (4 m, 20 kPa load), numerical settlement is 1.186537 mm immediately, 1.963737 mm at day 1, and 2.971428 mm at day 45; analytical day 1 is 1.965779 mm. Maximum sampled settlement error is under 0.0041 mm on the default 80-cell study. Refining 30 cells/0.08 day to 120 cells/0.003 day reduces peak sampled pressure error against the Fourier solution; the fine error is under 0.035 kPa at days 0.25, 1 and 4. The five tests separately check analytical limiting cases, coupled storage, refinement, mass balance and invalid input.

Next, run this exact column through any future 3D displacement–pressure solver, preserving material constants and boundary conditions, and compare across two independent refinements before considering use on S6006. Nothing in this check makes the full riverbank drawdown case converge or replaces field parameters.
