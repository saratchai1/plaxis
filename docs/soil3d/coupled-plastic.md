# Coupled unsaturated elastoplastic Tet10/Tet4 — research gate

Version 1.0-coupled-elastoplastic-research. Stacks on #30, reuses its explicitly
defined variably saturated equivalent-pressure closure. Previous independent
elastic, one-way plastic and saturated Biot solvers remain unchanged.

## Equations and nonlinear iteration

Displacement Tet10, water pressure Tet4; tension-positive effective stress.
At every Gauss point the spectral Mohr–Coulomb return map uses the committed
stress plus C:incremental total strain. Plastic strain, its accumulated
Frobenius norm and equivalent deviatoric history are stored only on acceptance.
Use the actual integrated effective stress in the force residual:
R_u = f_sat + f_weight(Se) + Q^T Pi(p) - internal(u, old_solid).
Use exactly PR30 fluid closure, with total (elastic plus plastic) deformation
in the reciprocal Se-weighted volumetric content:
R_p = zeta(u,p)-zeta(old)+dt*H(kr)(p+gammaW*y)-fluidInput.
No independently calibrated plastic porosity/damage/permeability law; no
double-counting of plastic strain in storage. Hydro and mechanical trial
fields are solved simultaneously, not transferred once from flow to solid.

A matrix-free finite-difference Jacobian of both residuals is applied to
left-preconditioned GMRES directions. Elastic sparse stiffness, material
retention/storage, Darcy and approximate reciprocal compressibility form a
block preconditioner; it is not the actual nonlinear tangent. True coupled
residual line search accepts the update, with elastic block fallback. Pressure
and displacement scaling apply to Krylov coordinates only. Constitutive or
line-search errors block acceptance. The default relative tolerances are
1e-6 mechanical and 1e-7 free fluid (not relaxed to pass); reaction-balance
gate 1e-6 and total fluid balance and yield residual are independently
recomputed from the same immutable old state. This is a finite-difference
Newton–Krylov research implementation, not a consistent analytic tangent.
The nodal atmospheric active set from #28 wraps the nonlinear equality
solver. A rejected pressure mask or time trial cannot modify prior arrays.

## S6006 initialization and scope

Identical geometry, trial strengths, elastic constants, hydraulic values,
gamma endpoints, alpha, and river/inland schedule from #30 and #14. The
previous clay source c/su has not been converted to c-prime. The associated
Mohr–Coulomb flow assumption is retained; not site calibrated.
At equal initial heads, use exact hydrostatic pressure. Proportionally ramp
the combined high-water equilibrium load with all nodal pressures prescribed;
the fraction-zero compensating force cancels the pore/weight load, so the
initial mechanical state is stress free. This is an explicitly artificial
mechanical initialization, not an actual construction sequence or K0
calibration; initialization fluid exchange is excluded from drawdown
accounting. Rebase the volumetric content reference only after accepted
high-water equilibrium; keep stress/plastic history. Then use the actual
unchanged 11.7 m drop in 1 day and transient flow/solid time steps.
Failed time targets are subdivided; minimum 0.001 day and maximum 200
attempts. Only accepted complete snapshots are exported, plus the most
recent accepted checkpoint for future research. No automatic resume yet.
No FS is assigned to nonconvergence. The separate 2.2 m mild run is a
comparison, not a substitute for the original severe drop.

## Verification

Four new automated tests: elastic limit versus #30; independently
manufactured 3D mixed pressure/heterogeneous yielded state using a closed
form associated single-plane return, checking stress, displacement, plastic
dilation and fluid content; zero-change hydrostatic/atmosphere; failed
trial rollback and state guards. The yielded fixture also checks repeat
equilibrium does not double-count plastic history.
CI runs full 30-day S6006, half-time-step first day, and mild 2.2 m first
day separately. CLI writes JSON/CSV, accepted checkpoint and logs even when
unresolved: node scripts/run-coupled-plastic.mjs [--one-day | --half-dt --one-day | --mild --one-day | --coarse].
A nonzero exit status records unresolved numerical targets; inspect actual
artifacts, not only workflow status.

No native PLAXIS validation, measured site parameters, verified failure
mechanism, certified FS, mesh convergence of a plastic failure zone,
Hardening Soil, large deformation or interface elements. No GUI changes,
merge or deployment. Further independent continuum benchmarks and physical
calibration are required before any design use.
