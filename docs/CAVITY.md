# Radial cavity finite elements

The general API accepts homogeneous, weightless cylindrical (plane strain) or spherical continua. The formulation adapts the radial FE kernels from `numerical/elastic.py` and `numerical/plastic.py` to data-driven controls and incremental stress integration. It uses symmetry reduction. There is no representation of arbitrary 3D geometry, layering, gravity, seepage, anisotropic soil, stress reversals or nonzero plastic dilation.

```python
from general import solve
result = solve(dict(units="SI", analysis="cavity", kind="mohr_coulomb",
    symmetry="cylinder", inner=1.4, outer=140, elements=640, E=150e6, nu=.26,
    cohesion=90e3, phi=20, initial=1.3e6, control=dict(pressure=160e3, steps=30)))
print(result["plasticRadius"], result["history"][-1]["contraction"])
```

Lengths are m, pressures and elastic moduli Pa, friction angle degrees. Supply 4–5000 logarithmically spaced elements. Every result retains the input, SHA-256, timestamp, radial mesh, residuals and computed fields. Input selections for eight public exercises are recorded in `tracks/cavity.json`. Benchmark identifiers remain outside the solver.

## Weak forms

- **Elastic.** Linear radial elements use midpoint strain and radial weight r^(d−1) dr for dimension d. Spherical hoop strain has multiplicity two. Control `pressure` is the inner pressure. Outer compression is `outside` on a sphere, or `outsideX` and `outsideY` for a cylinder, default zero. For a biaxial exterior, solve Fourier order 0 and 2 radial cosine and tangential sine systems with exact traction decomposition. Extrapolate hoop stresses linearly from the first two midpoints. Mean wall displacement is positive outward. Hoop stress is positive in compression.
- **Tresca and Mohr-Coulomb.** Start in isotropic compression `initial`. Use compression-positive strain [du/dr, u/r, 0] in plane strain or [du/dr, u/r, u/r] for spherical symmetry, with u positive inward. The radial and tangential active faces satisfy (1−sin φ)σmax − (1+sin φ)σmin = 2c cos φ. Flow uses principal differences without dilation. Solve one- or two-face consistency and differentiate the return for the sparse Newton solve. The previous accepted loading tangent seeds each increment. Check all principal pairs and plastic multipliers at equilibrium. Controls are `steps` and either final wall `pressure` below initial confinement or positive wall `expansion` in metres. Outer traction stays constant. A requested Tresca `stopAtFullYield` requires all cells currently yielding. Report wall reaction there. First-yield pressure extrapolates the initial elastic increment to the first integration-point yield, if available. Plastic radius is the outer edge of the connected yielded cells. This front is mesh dependent.
- **Finite expansion.** For `incompressible_tresca`, give `G`, `cohesion`, `initial`, and control `stretch`, `steps`, optionally `requirePlateau`. Use P1 radial volume displacement in X = r^d/d and P0 pressure multipliers. Each element enforces zero volume change. The centroid Hencky hoop strain sets the stress difference capped at 2cu. Solve the transposed discrete constraint for pressure and recover inner reaction. A plateau check requires at least doubling radius and successive total-pressure change within 0.1%. Very small increments or large confinement can mask continued growth, so inspect full history and boundary sensitivity.

## Verification and limitations

Run `python -m unittest -v continuum.test_cavity`. Tests use independent Lamé and Kirsch elasticity, thick shell plastic pressure 2cu(d−1) ln(b/a), the circular Mohr-Coulomb interface solution, incompressible limit pressure, a directional derivative of the return and invalid or unfinished models. References include Hill (1950) *The Mathematical Theory of Plasticity* and Yu (2000) *Cavity Expansion Methods in Geomechanics*. The first incremental pressure-unloading probes stalled at the elastic predictor on a yield surface. Reusing the last converged tangent for the first Newton prediction resolved both stalls without changing the residual threshold.

On the eight public decks, doubling radial elements at fixed boundaries changed the extracted quantities by at most 0.219% (the Mohr-Coulomb front), with peak recorded normalized residual 2.70e−11 or less on the original grids. Finite boundaries truncate the ideal infinite medium. For the public choices, elastic exterior boundaries lie 50–60 radii away, tunnel boundaries 80 radii and mixed expansion boundaries 3000 initial radii. These checks describe selected idealized paths only.
