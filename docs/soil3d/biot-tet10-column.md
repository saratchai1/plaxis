# Saturated two-way 3D Biot verification column

Run `node scripts/verify-biot-tet10.mjs` from the repository root. This
benchmark advances the 1D reference in #22, but does not change the riverbank
application or create a production consolidation model.

- Build six conforming affine tetrahedra per brick in 3D. Use a continuous
  quadratic (Tet10) vector displacement field and a continuous linear (Tet4)
  excess-pressure field on the common corner mesh.
- Coordinates are [x,y,z], y upwards; tension and fluid pressure are positive.
  The solid has zero normal displacement on the four vertical faces, zero
  vertical displacement at the base and a uniform compressive traction at
  the top. Gravity and background hydrostatic pressure are not part of these
  incremental equations.
- A step load first acts undrained with zero change in fluid content at all
  pressure DOFs. At positive time the top is held at zero excess pressure;
  sides and base are impermeable natural boundaries. No t=0 flux is reported.
- With K the drained elastic stiffness, Q the pressure/volumetric-strain
  coupling, M the intrinsic storage and H the Darcy mobility operator,
  mechanical equilibrium is K u − Qᵀp = f and fluid content is ζ = Q u + M p.
  The two-way system uses the exact discrete Schur operator M + Q K⁻¹ Qᵀ
  with backward Euler for flow. Only the analytical comparator uses the
  continuum 1D constrained modulus and Fourier pressure solution.
- The top discharge is obtained from the constrained pressure residual of
  the time step, not a pointwise flux gradient. Discrete water balance uses
  separately reconstructed fluid content at each reported snapshot. Verify
  force equilibrium from integrated mechanical reactions, and compare the
  dense displacement solve to the existing independent sparse solve of K
  with the reconstructed coupled load.

## Illustrative check, not project data

4 m tall × 1 m × 1 m; E=20,000 kPa, ν=0.3, α=0.9, intrinsic storage
2e−5 kPa⁻¹, mobility 1.2e−4 m²/(kPa·day), 20 kPa surface load. Sample days
0, 0.25, 1, 4, 15, 45 (pressure at the instantaneous sealed face is checked
separately; the analytical positive-time face is drained). Shorten each
fixed-size time interval as needed to align with samples.

| Layers; maximum step | Tet10 elements | Max sampled pressure error | Max sampled settlement error |
| --- | ---: | ---: | ---: |
| 8; 0.08 day | 48 | 0.460982 kPa | 0.008191 mm |
| 16; 0.02 day | 96 | 0.152988 kPa | 0.002842 mm |
| 32; 0.005 day | 192 | 0.047803 kPa | 0.000755 mm |

Fine-mesh day-1 settlement 1.965389 mm vs 1.965779 mm (analytical). Day-45
settlement 2.971428 mm; peak absolute balance residual about
3.6e−16 m³/m². Base total vertical reaction closes to 20 kN. Refinement varies
mesh and time together; this is not a separate estimate of spatial and temporal
orders or proof of general stability.

Analytical benchmark background:
[GEOS poromechanics Terzaghi example](https://geosx-geosx.readthedocs-hosted.com/en/develop/docs/sphinx/basicExamples/poromechanics/Example.html).

## Limits

Dense assembly/Schur solver is restricted to 36 layers. A confined homogeneous
column gives an effective 1D response although the discrete unknowns live
on a 3D mesh. This evidence does not cover unconfined lateral flow, stress
anisotropy, near-drain transient oscillations at arbitrarily fine time steps,
heterogeneous or unsaturated plastic soil, or the S6006 drawdown case. Pressure
is not clipped. Do not claim PLAXIS parity, factor of safety or field design
validation from this benchmark. The separately verified 1D test remains
available. Next engineering gate: a genuinely multidimensional benchmark
(e.g. Mandel consolidation) and a scalable sparse block solve before
connecting the coupled formulation to drawdown.
