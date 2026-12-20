# Parameterized steady groundwater analyses

`general.solve` accepts `analysis="groundwater"`, `units="SI"`, a geometry, conductivity `k` in m/s, two prescribed `heads` in m, a `kind` and an integer `divisions`. All geometric dimensions are metres. Discharge in m³/s per metre out of plane is positive from the first prescribed head to the second. There are no body sources, moving water levels, construction stages or transient initial conditions. Every boundary other than those prescribed is impermeable. All models use homogeneous isotropic material.

```json
{
  "analysis": "groundwater",
  "units": "SI",
  "kind": "vertical_cutoff",
  "geometry": {"thickness": 8, "penetration": 2.7, "extent": 48},
  "heads": [7, 1],
  "k": 0.00006,
  "divisions": 24
}
```

Pass the object to `python -m general` on standard input or the MCP `solve_model` tool under `model`. The output includes the normalized inputs and SHA-256, solver and calculation time, nodes and connectivity, head and signed discharge, element and degree counts and residuals. `massBalanceError` is inlet minus outlet. Absolute imbalance above 10⁻⁷ times the larger boundary flow invalidates the calculation. Zero gradient must balance exactly. Equilibrium alone does not validate a mesh or hydraulic idealization.

## Formulations

- **unconfined_strip** takes `length` and `height`. Both heads are positive water depths measured above the horizontal impermeable base. The unknown is the saturated depth h(x). The depth-integrated weak form is ∫ k h h′ v′ dx = 0 for tests v vanishing at the two ends. Linear elements integrate the h factor exactly by its element mean. Each element contributes the flux k (hᵢ+hⱼ)(hᵢ−hⱼ)/(2Lₑ) with opposite signs to its two nodes. Newton iterations update internal heads using the exact derivative and backtracking. The start is a linear head profile. The free node infinity residual must be within 10⁻¹¹ times k max(h)² / length in at most 40 iterations. Between 4 and 2,000 elements are allowed. The computed outlet reaction gives discharge. This reduced Dupuit approximation leaves vertical gradients and downstream exit elevation unresolved.
- **vertical_cutoff** takes layer `thickness`, `penetration` from the surface and horizontal `extent` on each side. The wall is thin, vertical and impermeable. The two top heads are prescribed. Reflection in the wall makes head equal to their mean on the centre plane below the tip. The right half is discretized using 2n by 2n quadrilaterals with quadratic spacing toward the tip. The y coordinate is positive upward with ground at zero. The right surface reaction gives throughflow once.
- **buried_drain** takes `radius`, `depth` to the centre and horizontal and lower boundary `extent` from the centre. The two heads are ground surface and drain lining total head. The origin is the drain centre, y upward. The right half has 3n angular intervals in three sectors meeting the two rectangular outer corners and n geometric radial intervals. Linear chord segments approximate the circumference. Reflection doubles the lining reaction.

The two confined cases reuse the general 2D Q4 Darcy assembly with four Gauss points and n between 4 and 50. We subtract the second prescribed head before multiplying by 9810 N/m³ to obtain hydraulic potential in Pa. The datum is restored in the reported heads. This avoids loss of significance in flux calculations. An early equal-head test with a 5 m datum produced a nonzero roundoff flow and failed the balance check. The datum shift resolves it without relaxing the criterion. `constraints` store relative potentials and `reaction` contains unscaled nodal flows on the solved half-domain. `flux` gives cell-centre Darcy velocities in m/s.

## Verification and public inputs

Run `OPENBLAS_NUM_THREADS=1 python -m unittest continuum.test_seepage -v`. Analytical comparisons are confined to the tests. Checks use independent input combinations and the Dupuit squared-head profile, conformal modulus of a cutoff in an infinitely long strip and bipolar coordinates for an equipotential circular drain in a half-plane. With p the penetration, H the layer thickness and m = sin²(πp/(2H)), the cutoff reference is k Δh K(1−m)/(2K(m)), using the elliptic parameter convention. The drain reference is 2πk Δh / acosh(depth/radius). See Harr, *Groundwater and Seepage* (1962), and El Tani, *Circular tunnel in a semi-infinite aquifer* (2003). The tests also check reversal, head-datum invariance, zero flow, malformed inputs, mesh refinement and mass conservation.

The Track B deck in [flow.json](../tracks/flow.json) maps public geometry and hydraulic inputs only. The solver contains no task identifiers or stored answers. Numeric values below are local, ungraded FEM calculations. The chosen outer widths are six aquifer thicknesses for the cutoff and fifteen cover depths for the drain, with a local convergence check near the practical mesh cap.

| Geometry | Discharge at n = 12 | n = 24 | n = 48 | Deck mesh | Absolute mass error |
| --- | ---: | ---: | ---: | ---: | ---: |
| Strip | 3.00000e-6 | 3.00000e-6 | 3.00000e-6 | 80 P1 | 4.24e-21 |
| Cutoff | 1.73938e-5 | 1.73269e-5 | 1.73077e-5 | 9,216 Q4 | 3.30e-18 |
| Drain | 5.01014e-5 | 4.89570e-5 | 4.86107e-5 | 6,912 Q4 | 1.49e-19 |

At n = 48 with cutoff extents 40, 60 and 80 m the computed flows were 1.73057e-5, 1.73077e-5 and 1.73096e-5. For the drain with extents 200, 300 and 400 m they were 4.83825e-5, 4.86107e-5 and 4.87527e-5. Changing extent at fixed n changes mesh spacing too. Interpret this as combined truncation and mesh sensitivity. More work is needed to separate those errors, particularly for the drain.
