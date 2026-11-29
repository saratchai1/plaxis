# Variably saturated elastic two-way Biot: research constitutive gate

Stacked on PR #28; old fixed-drain, atmospheric saturated and one-way
Richards/mechanics solvers are untouched. The bank keeps the S6006 trial
geometry, mesh levels, E, nu, gamma endpoints, assumed k, Ss, thetaR,
thetaS, VG alpha/n, kr floor and Biot coefficient from earlier models.
The river drops from +99.1 to +87.4 m in one day. Equal initial reservoir and
inland heads give exact hydrostatic initialization; unequal heads are
explicitly rejected for this entry point pending verified nonlinear steady
initialization. Gravity initialization is not calibrated K0.

## Explicit constitutive choice (not PLAXIS parity)

p is gauge water pressure in kPa, with air pressure fixed at zero.
Effective saturation Se=(theta-thetaR)/(thetaS-thetaR) follows the previous
van Genuchten retention law. Mualem kr uses the earlier explicit positive
floor. Define equivalent pressure Pi(p)=integral from 0 to p of Se(s) ds,
with Pi=p in saturated soil. For negative p, numerical integration uses
8-point Gauss-Legendre on entry-scale panels, verified against the analytic
asinh integral for n=2. This is an explicit equivalent-pressure research
closure with Pi'=Se, not Bishop's chi=Se times p or PLAXIS's proprietary
implementation. It avoids silently using full negative water pressure as
saturated effective stress.

Mechanical equilibrium retains drained elastic K. The stress contribution
is -alpha Pi I, with material-side nodal Pi interpolated on each Tet4.
Saturation-dependent total weight uses previous gammaDry/gammaSat endpoints
and Se, not a measured density/porosity evolution law. The existing
external water pressure, submerged riprap and surcharge loads are unchanged.
No separate air phase or large deformation.

Water content relative to thetaS: lumped retention term at each material
corner, consistent intrinsic compressibility M max(p,0), and reciprocal
volumetric strain contribution Se_i Q_ei (u-u_ref). Here Q_ei is the
integrated Biot divergence row at that element pressure corner. The initial
hydrostatic mechanical configuration defines u_ref. The deformation-content
derivative equals the transpose of the derivative of the Pi pressure-force
term, excluding the separate gravity-weight term. This simplified small
strain closure is not a general unsaturated soil constitutive theory.
Each material side of shared pressure nodes has its own hydraulic law.
Darcy mobility is element mean kr times anisotropic saturated mobility;
the head gradient includes gravity. The zero-pressure kink and consistent
compressibility discretization are handled by a frozen-coefficient
correction, not a fully consistent constitutive Jacobian.

## Nonlinear solution

For each prescribed pressure mask, eliminate displacement by solving actual
sparse drained elastic equilibrium. Evaluate retention, compression,
deformation content and nonlinear Darcy flux; use their full backward-Euler
residual. A frozen reciprocal Se-weighted Schur correction includes
retention capacity, active positive-pressure storage, Darcy operator and
two-way elastic feedback. Derivatives of conductivity and gravity weight
are omitted from the correction, never from the accepted residual.
Capacity floor is a correction-only regularization. Line search accepts
only reduced true residual or converged states. Independently recover
absolute Tet10 equilibrium and reconstruct fluid storage before accepting
a step; verify reaction balance and total fluid balance. Do not clip a
returned negative pressure. Prior nodal atmospheric active-set audit
enforces zero positive exposed pressure and no inflow within tolerance.
Subdivide failed time steps, preserve committed states.

## Verification

- Closed-form equivalent-pressure integral and derivative.
- Saturated heterogeneous mixed FEM step vs sparse Biot with identical
  mesh/loads/boundaries; no retention change.
- Independently manufactured heterogeneous 3D state containing positive
  and negative pressures, analytical n=2 Pi, independent integrated
  mechanical force and fluid source (including gravity).
- Reciprocal pressure-force/deformation-content derivative check.
- Hydrostatic mixed saturated/unsaturated equilibrium without load change.
- S6006 full-drop short regression and original one-day/30-day workflow
  with time and spatial refinement through day one.

CLI: node scripts/run-unsaturated-biot.mjs [--half-dt --one-day | --coarse --one-day].
Export full inputs, solver trace, mass ledger, nodal pressure/displacement,
Gauss pressure/equivalent pressure/effective saturation, element Darcy flux,
and snapshots. Accepted results only; unresolved targets are logged.

## Limitations

Small-strain elastic skeleton; no plasticity, Hardening Soil, independently
calibrated hydraulic/mechanical parameters, field validation, PLAXIS
numerical equivalence, or certified FS. The discrete nodal waterline and
atmosphere remain approximate. Retention and equivalent pressure require
further independent unsaturated consolidation benchmark and spatial/time
verification before engineering use. The constitutive choice and initial
head restriction are explicit. No GUI integration, merge or deployment.
