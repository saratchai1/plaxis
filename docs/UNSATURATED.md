# Unsaturated flow in a vertical column

Use `.venv/bin/python -m mechanics < mechanics/examples/soil_water.json` for the synthetic wetting and redistribution example. The same SI JSON input is accepted by `general.solve` under `analysis=unsaturated_flow`.

Depth z in metres increases downward. The linear two-node elements solve pressure head h in metres. Pore pressure is 9810h Pa relative to air, and total head is h − z. Internal edge flux q = K(1 − ∂h/∂z) is positive downward. Thus a water table with h = z − depth of water table is a zero-flow solution, and a uniform head gives downward gravity drainage.

Following van Genuchten (1980) with Mualem (1976) relative conductivity and pore connectivity 1/2, let m = 1 − 1/n. Effective saturation S, volumetric water content θ and conductivity K follow

    S = [1 + (α max(0,−h))ⁿ]⁻ᵐ
    θ = θr + (θs − θr) S
    K = Ks √S [1 − (1 − S^(1/m))^m]²

Input alpha is in inverse metres, n exceeds one, ks is saturated conductivity in m/s, and thetaR and thetaS are fractions. Specific storage in inverse metres is an additive compressibility term active across the full moisture range. The reported water content excludes this term. Set initialHead as a scalar or a vector of segments + 1 values. At each stage specify seconds and integer steps. Set topHead and bottomHead independently or omit either for a sealed boundary. Alternatively set infiltration in m/s at the top to impose a flux. Imposed infiltration does not automatically switch to ponding or runoff. Infiltration above soil capacity can require positive surface pressure.

The mixed Richards equation uses lumped nodal storage, harmonic edge conductivity and backward Euler. On a nodal tributary length w, water balance for a time step Δt is

    w [θnew − θold + storage (hnew − hold)] = Δt (qin − qout).

Modified Picard iteration updates the constitutive curves, linearizes the storage with the exact derivative and lags conductivity within the iteration. A tridiagonal solve gives each correction. The free-node L1 mass defect must be ≤1e−8 times the largest of the L1 storage change, peak internal flux times step duration, and 1e−6 times column thickness. Failure at 60 iterations triggers step bisection from the prior accepted state with a ten-level cap. The output records rejected attempts, accepted substep totals and the worst accepted residual. Exceeding the work budget or convergence limit fails the calculation.

Inflow, outflow, stored and imbalance are metres of water per requested interval. Prescribed-head reactions include storage at the constrained node. The last edge flux is instantaneous at the end of the interval. This is a single homogeneous vertical column without hysteresis, evaporation physics, coupled soil strain, free surface switching, preferential flow or seepage-face logic. S6006 parameters and field measurements were not used.

## Verification

Run `.venv/bin/python -m unittest mechanics.test_unsaturated`. Six checks cover the characteristic curve and its derivative, a hydrostatic water table, exact gravity drainage at constant negative pressure head, two-stage water balance, saturated transient diffusion and input rejection. The one-metre synthetic infiltration example imposes 4.32 mm of water in 12 h, followed by 12 h sealed. The stored change was 4.320000000000275 mm.

For an independent transient solution in a saturated column of unit length, prescribe h = 1+z at the ends and initialize h = 1+z+0.5 sin(πz). The sine component decays by exp(−Ks π²t/storage). With 10, 20 and 40 elements and respectively 20, 80 and 320 steps over 10 s, the maximum head errors were 0.00592, 0.00150 and 0.000378 m. This joint refinement checks the saturated limit. Unsaturated field response remains unvalidated. Rebuild the [compact evidence](../reports/mechanics-verification.json) with `.venv/bin/python -m mechanics.evidence`.
