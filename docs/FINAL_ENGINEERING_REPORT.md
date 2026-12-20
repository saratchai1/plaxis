# GeoFlow AI engineering report

**Disposition** · Research and engineering review only. Version 5.0.0-rc.1 is the integration target. Hold professional release pending independent verification, calibration and acceptance criteria.

## Numerical evidence

The browser family retains the S6006 model and portable workers. Independent NumPy/SciPy recomputation on four bank meshes gave maximum displacement and stress differences of 5.611×10⁻¹⁰ m and 1.830×10⁻⁶ kPa. The external force vectors are common. This comparison checks stiffness, solution and field recovery. It cannot validate site loads. In the saturated column, joint refinement from 8 to 32 layers and 0.08 to 0.005 day steps reduced maximum settlement error from 0.00819 to 0.000755 mm. Maximum sampled excess-pressure error fell from 0.461 to 0.0478 kPa. The independent mixed P2/P1 solver differed by up to 0.01355 mm across a separate 11-sample study.

The Python family adds verified problem-specific reductions and research implementations, including plane-strain T6 strength reduction, mixed pressure and contact limits, radial mixed large expansion and consistent-mass Newmark dynamics. The dry slope bracket was 1.3500–1.35625. The reported end is the last equilibrated state. The failed attempt, incremental flexibility, force and plasticity checks remain in the calculation history. The calculation does not certify physical failure. Across 23 controlled sensitivity pairs, maximum relative change from time stepping was 1.18% for Mandel. A 4,000-step Newmark test had 1.16×10⁻¹² relative work-energy mismatch. See [numerics](NUMERICS.md) and [independent review](NUMERICAL_REVIEW.md).

## S6006 rapid drawdown

All six trials used the same 11.7 m drop and a 354-element mesh. Elasticity converged for all six. The default coupled plasticity run completed A only. Five line-search failures remain in reports/teamg-drawdown-plastic.json. The B–F rerun used an inner Krylov target of 0.02 and limit of 64 without relaxing physical acceptance. Each family includes 122 observations counting day zero in each ramp. The 30-day plastic trial has 31 actual saved states. At the endpoint the maximum displacement from high water was 9.70336 mm, the probe pressure was 111.714 kPa, and 228 points had plastic history. The maximum displayed change since day 1 differs because the displacement reference is different. Fractional playback is explicitly interpolated.

Review the [scenario table](TEAMG.md) for pressure probe coordinates, hydraulic gradients, revetment proxy, timestep checks and stability-screen assumptions. An inland head, conflicting datums, missing measured soil and interface data, and incomplete spatial convergence preclude recommending a safe drawdown rate.

## Review record

| Item | Disposition |
|---|---|
| Source, units and constitutive assumptions | Documented for research. Confirm on project data |
| Independent engineering reviewer and date | Pending |
| Field calibration and withheld validation | Pending |
| Design release | Withheld |

Use [assumptions](ENGINEERING_ASSUMPTIONS.md), [verification](VERIFICATION_MATRIX.md) and [limitations](KNOWN_LIMITATIONS.md) together with the raw job record.
