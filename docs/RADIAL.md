# Equal-strain radial consolidation

This reduced axisymmetric model solves vertical plate equilibrium together with radial pressure elements. Use `general.solve(model)` or pipe the following JSON to `.venv/bin/python -m general`.

```json
{
  "units": "SI",
  "analysis": "radial_consolidation",
  "length": 8,
  "waterWeight": 9800,
  "drainRadius": 0.03,
  "rings": [
    {"radius": 0.08, "modulus": 1200000, "k": 3.7e-10, "segments": 24},
    {"radius": 0.62, "modulus": 3500000, "k": 2.7e-9, "segments": 64}
  ],
  "stages": [{"load": 67000, "seconds": 360000, "steps": 80}]
}
```

The fixed-base saturated annulus has thickness length and inner radius drainRadius, both in m. Each ring terminates at its outer radius in m and specifies a constrained modulus in Pa and horizontal hydraulic conductivity k in m/s. Optional Biot alpha defaults to one and storage in inverse Pa defaults to zero. The water unit weight defaults to 9810 N/m³. The rigid plate prevents differential settlement. Radial displacement is restrained throughout the column. Top, bottom and outer surfaces are sealed. Pressure, strain and applied stress start from zero increments. Loading stages specify absolute compressive stress in Pa, prescribed excess drainPressure in Pa (default zero, negative for suction), duration in seconds and number of backward Euler steps. Loads change at stage start.

## Discrete balance

Use logarithmically spaced radial nodes and integrate linear pressure shape functions N exactly with normalized weight 2r/(R²−a²) between drain a and cell boundary R. With weighted average denoted by angle brackets, define mean constrained modulus E, coupling g = ⟨α N⟩, storage matrix S = ⟨storage NNᵀ⟩ and flow matrix K = ⟨(k/γw) N′N′ᵀ⟩. Solve for common compressive strain e and nodal pressures p via

    E e + gᵀp = load
    (S + Δt K)p = S p_old + g (e − e_old).

Eliminating free pressures leaves one scalar strain equation. The tridiagonal factorization and the unit strain pressure response are reused during a stage. The drain residual recovers water volume per loaded area. An absolute relative-scaled residual exceeding 1e−7 in either the free-node mass balance or plate equilibrium rejects the step. The scale is the largest of strain, strain increment, absolute load or drain pressure divided by E, L1 change of storage and 1e−9. Force normalization has a 1 Pa floor.

History reports time in s, settlement and incremental drainage and imbalance in m, and meanEffective, pressureForce and equilibrium in Pa. The pressure contribution is averaged over loaded area. The degree is settlement divided by the final drained settlement under the current loading and drain pressure. It is null for a zero denominator and can fall outside zero to one during staged unloading. Stage-end profiles contain nodal pressure in Pa. An n-element model has n+1 pressure degrees of freedom including one prescribed boundary, plus the uniform strain mode.

The scope excludes finite drain resistance, time-dependent drain impedance, vertical flow, nonuniform strain, plasticity, radial soil displacement and finite geometry change. The smear approximation assigns a lower conductivity to an inner ring. Verify these assumptions using independent site data before applying this simplification.

## Independent verification

Run `.venv/bin/python -m unittest mechanics.test_radial`. For incompressible constituents and unit Biot coefficient, continuum radial continuity under uniform compression gives the following resistance by integration of Darcy's law, consistent with Barron's equal-strain case.

    τ = γw ∫[a,R] (R² − r²)² / (r k(r)) dr / (2 E (R² − a²))
    U(t) = 1 − exp(−t/τ)

Only the unit test evaluates this reference, using independent quadrature split at every ring interface. The production routine assembles the coupled matrices for arbitrary rings and histories.

On a separate homogeneous example with 8 m thickness, a = 0.03 m, R = 0.62 m, k = 2.7e−9 m/s, modulus 3.5 MPa, γw = 9800 N/m³ and a 67 kPa step for 360000 s, joint refinement used n² increments. Absolute errors in U were 0.002565, 0.000645 and 0.000161 at n = 12, 24 and 48. The 48-element run missed the 0.0001 criterion. Adding n = 96 yielded 0.0000404 with the same criterion. A separate fixed-time-step check compares against the exact spatial continuum with backward Euler time discretization. The two-ring example above gives 0.000203 absolute U error against the continuous solution. Additional checks cover stored water, staged unloading, vacuum, equilibrium, water release and invalid inputs.

The two public radial problems in `tracks/drain.json` each use 128 radial elements with an exact node at any smear interface and 400 uniform time steps. No expected values enter either model. Verification examples above are independent of their grading.
