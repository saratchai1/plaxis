# Sparse mixed 3D Biot and S6006 saturated bank diagnostic

## Scope and physical basis

Independent saturated small-strain linear Biot with Tet10 vector displacement and Tet4 gauge pore pressure. This generalizes PR #24 to arbitrary supported straight conforming tetrahedral meshes, homogeneous displacement supports and heterogeneous materials. In m/kN/kPa/day:

- Mechanical equilibrium: K u = f + Q^T p.
- Fluid content: ζ = Q u + M p.
- Backward Euler: ζ_new − ζ_old + Δt H(p_new + γw y) = nodal fluid input plus constrained boundary inflow.
- Consistent storage M = integral Np^T S Np, mobility tensor H = integral grad(Np)^T (k/γw) grad(Np), Q = integral α Np div(Nu).
- Schur operator M + Δt H + Q K^-1 Q^T applied matrix-free. All K, Q, M, H sparse CSR. PCG inner elastic solve; sparse approximate compressibility preconditioner for pressure iteration; true Schur residual and separately reconstructed absolute Tet10 force equilibrium checked. No dense global Schur assembly. This is not yet a performance-qualified industrial solver.
- Fluid residual normalized by the individual mechanical content change, intrinsic storage change, diffusive transport and source terms, rather than a near-cancelled net change. Signed total fluid imbalance and constrained boundary volumes checked separately. Head differences remove arbitrary elevation offset.
- dt=0 sealed load increment supports verification. Steady Darcy requires prescribed pressure. No pressure clipping; gauge pressures are signed. Negative gauge pressures signal a saturated mathematical extrapolation wherever desaturation is plausible.

## S6006 integration and limits

Same project geometry, previous trial elastic stiffness, trial layers, saturated weights and previously assumed hydraulic k and Ss; intrinsic storage = Ss/γw, mobility = k·86400/γw; α=1 is a new explicit trial assumption (not measured). Initial river/inland head +99.10 m; river falls to +87.40 m over one day. Initial steady saturated flow and mechanical equilibrium; retained existing exact external water traction, submerged riprap approximation and finite crest surcharge. No initial K0 calibration. Internal pore load enters only via Q^T p. Saturated density is fixed.

For this diagnostic only, exposed upper surface is fixed p=0 and may admit artificial inflow (logged separately); submerged river nodes prescribed p=γw(level−y); inland fixed total head; remaining boundaries impermeable. Inland wins at shared boundary nodes. This is NOT the previously verified Richards atmospheric complementarity law. Above the water table the saturated model is physically inadequate; negative pressures are retained and counted at nodes and Gauss points, not clipped into a different equation. No plasticity or unsaturated two-way coupling, no field predictions and no certified FS. Do not compare the resulting displacement directly to field settlement or use for safety approval.

## Reproduction

Run \`node scripts/run-biot-bank.mjs\` (30 days, preview), \`--one-day\`, \`--half-dt\` or \`--coarse\`. It emits full captured input/hash, signed pressure, reference-increment displacement, effective stress at accepted output steps, boundary-volume and residual ledger, and summary CSV in dist/. Failed targets are not published as results. Earlier app and PR stack unchanged; CLI research solver, not a GUI feature.

Tests: sparse vs PR #24 dense column at identical mesh/time, independently integrated manufactured affine 3D displacement/pressure on two materials, anisotropic hydrostatic no-flow, short S6006 saturated bank with negative-pressure flags, invalid inputs. A genuine Mandel analytical benchmark, separate spatial/time convergence, and scalable nonlinear/unsaturated coupling remain next gates.
