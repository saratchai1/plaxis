# Coupled strength reduction continuation — research verification gate

Stacked on PR #32. This is a new analysis path; the previously verified
drawdown solver and user-facing offline workbenches are not changed.

## Source state and integrity checks

Only a complete accepted coupled-plastic bank result at its final output
time is eligible. The CLI reconstructs the model from captured inputs,
rechecks the input SHA-256, geometry/connectivity, element material
identities and complete material/hydraulic parameters, the external load
vector, river schedule, final accepted-step log, reservoir and atmospheric
pressure constraints, and the final snapshot vs checkpoint. It reconstructs
the actual stress at every Tet10 Gauss point as C:(total strain minus the
stored cumulative plastic tensor), with the correct factor of two for
engineering shear. It independently integrates B^T sigma and audits
force equilibrium, yield/tension admissibility, plastic history bounds,
and reconstructed volumetric fluid content.

The previous full time-step fluid state is not available in PR32 exports:
time-step acceptance is checked against the recorded diagnostics, but the
last transient flux balance cannot be reconstructed in full. The calculated
checkpoint digest is a lineage/integrity identifier, not an authenticated
signature. This does not certify project safety or native PLAXIS agreement.

## Two explicit zero-duration hydraulic paths

The external saturated load vector and stiffness remain fixed. Reduce c'
and tan(phi') by M using the original material strengths, reduce tension
cutoff by M, and cap dilation angle at reduced phi'. Hydraulic properties
and the trial equivalent-pressure closure remain unchanged. Both paths have
zero elapsed physical time:

- frozen-pressure: prescribe the initial accepted pore pressure at every
  pressure DOF, including interior DOFs. Weight and pressure load remain
  fixed; nonzero storage exchange is artificial exchange needed to hold
  pressure. This is NOT an actual drained-time or steady-seepage stage.
- sealed-fluid: all pressure DOFs are free at dt=0 with zero fluid source,
  preserving discrete nodal water content as the skeleton deforms. The
  reservoir and atmosphere are hypothetically sealed for the reduction.
  This is not the operating hydraulic boundary or a calibrated undrained
  material model. Pore pressures and saturation-dependent weight can change.

Use the existing monolithic Newton–Krylov return mapping from PR32.
Every trial references the last accepted state; rejected candidates do not
commit displacement, stress or plastic history. Each accepted candidate is
checked again against its reduced yield surface, force and content audits.
For sealed-fluid, zero boundary volume and a cumulative content L1 error
<=1e-5 m³ are additional gates; for frozen-pressure, every pressure must
remain identical. Halve multiplier increment on rejection. Log each
accepted or unresolved target. No conversion of numerical nonconvergence
into physical failure or FS.

## Initial acceptance gate and reproduction

The first CI study uses M=1.0 through 1.2 with initial increment .05 on
day-1 and day-30 accepted S6006 states under both hydraulic paths. This is
a bounded integration/verification run, not a collapse search. The
independently manufactured mixed-pressure yielded 3D fixture tests both
paths, strength scaling, preserved history, changed pressure for sealed
fluid and immutability. A complete bank checkpoint is restored and
deliberately corrupted inputs, status, accepted-step flag, stress and
water content are rejected.

    node scripts/run-coupled-plastic.mjs --one-day
    node scripts/run-coupled-safety.mjs dist/S6006-Coupled-Plastic-one-day.json --mode=frozen-pressure --max=1.2 --increment=.05

Use --mode=sealed-fluid for the alternative. For day 30 use the
unmodified 30-day bank run and dist/S6006-Coupled-Plastic-preview.json.
The CLI emits complete audited result JSON, CSV continuation log, final
accepted Gauss fields, and a numerical stopping interval or requested
ceiling; certifiedFS is always null. No accepted increment is a workflow
failure. Accepted increments do not certify failure capacity.

Remaining gates: spatial and load-step refinement of the plastic solution,
independent continuum failure benchmark, credible 3D failure mechanism
with suitable localization treatment, calibrated soil/initial stress and
native comparison. No new GUI, merge, deployment or certified design FS.
