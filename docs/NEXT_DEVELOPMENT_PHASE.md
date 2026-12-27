# Continuation

Resume from feature/geoflow-ai-v7 in the local checkout or Git bundle. Inspect git status, PROJECT_STATUS.json and [the engineering record](V7_ENGINEERING.md) first. The base is the v6 head of PR #62. Check external branch history before publishing anything. Preserve uncommitted user data. Refer to [installation](INSTALLATION.md) for setup. Run npm test, npm run verify:cross and npm run benchmark:v7 before changing numerical laws. Keep the pin fixed for regression. Use separate reports for any upstream upgrade and preserve failing trials. No external scheduler is needed to read this checkpoint.

1. Prioritize field uncertainty. Reconstruct an independently checked effective-stress Soft Soil model for Muar with stage activation, localization and global fluid accounting. Verify the SBIA vacuum loss and smear conventions and the wall response to staged nonlinearity. Reserve held-out observations and do not tune to the benchmark.
2. Round 29 explained the 1.71% strip contact change as first-order edge-singularity convergence and quantified side-boundary distance. Continue the [Round 30 square footing study](V7_SQUARE_CONTACT.md) with independent validation of the normal-compliance selection against alternative interface models, further refinement of loaded corner averages and first separation under nonzero shear before considering production integration. Extend the [Round 31 drained soil laws](V7_SOIL_MODELS.md) to independently checked, coupled effective-stress and pore-pressure increments. Study mesh dependence and localization before combining these laws with unilateral contact. Add independent boundary studies for every family and rigorous mechanical and hydraulic tolerances for large cases. Verify structural transfer and gap/contact behaviour before coupling the member register.
3. Resolve S6006 datum conflicts and provenance. Require authorized monitoring, groundwater, survey, revetment and acceptance inputs before considering a drawdown recommendation. Run spatial refinements and licensed workstation checks with frozen model manifests.
4. Expand the common SI schema and MCP coverage only with negative and conservation tests. Qualify multi-stage load paths, reliability under interruptions and resource isolation. Separate general-purpose model generation from task-specific benchmark code.
5. Commission a fresh, genuinely blind agent trial with approved providers, matched hardware, budgets and records. Independently review the engineering reports. Qualify the release on target workstations before any merge or deployment.

After [Round 32](V7_COUPLED_SOIL.md), independently check layered drainage and lateral seepage under nonuniform loading before extending the saturated formulation to moving water tables.

For Nava Nakorn, resolve the surveyed datum, initial stress and pore-pressure paths, wall-interface and pipe details, and raw triaxial and compression data. Investigate bias at high confinement and the difference between equilibrium continuation and static collapse before any release. Preserve the [Round 33 study](V7_SOFT_SOIL_WALL.md) and its withheld checks.

## Round 34

[CU preparation and two-sided drawdown](V7_CU_DRAWDOWN.md) adds cu_path and optional insideHead and hydraulicTransfer for flood_wall. The remaining priorities are independent high-pressure CU measurements and mesh convergence of the wall response.

## Round 35

[Adaptive wall and CU comparison](V7_ADAPTIVE_WALL.md) documents wall_adaptive, nested mesh splits, dual checks and the four monthly comparisons. Next investigate separate error indicators under the footing and obtain raw CU pore-pressure paths. No mesh-independent safety factor.

## Round 36

[Footing resolution and nonlinear events](V7_FOOTING_EVENTS.md) covers footingTarget on wall_adaptive and optional wall.baseEI and failureSearch on flood_wall. Continue with independent pore-pressure records and mesh sensitivity of the nonlinear events. Neither the event intervals nor the static search certify global collapse.

## Rounds 37–46

See [Wall Studio beta](../docs/V8_WALL_STUDIO.md) for SI inputs, reproduction, sensitivity results and open validation gates. Global FS remains unverified.

## Round 47

See [graded wall study](../docs/V8_ROUND47.md) for the offline flood_wall mesh.grading option, prescribed static strength check and CU development results. Integer faces and below counts each range from 2 to 64. Grading excludes splits and extension. The graded limit is 9800 bounding cells and 150000 active cell-steps. The original browser budgets and global FS guard remain in force.

## Round 48

[Wall mechanism study](../docs/V8_ROUND48.md) documents interface resultants, normalized modal work and persistence of plastic zones across accepted reduction increments. The independent ordinary-slices check has a restricted circle family. Global FS and design approval remain unavailable.

## Round 49

[Continuation and noncircular surface study](../docs/V8_ROUND49.md) describes the offline secant plane corrector, alternative contact iteration, Spencer and Morgenstern–Price checks. The study never authorizes a design or publishes a global factor.

## Round 50

[Cutoff and corner study](../docs/V8_ROUND50.md) documents optional MC tensileStrength in Pa, mesh.grading.refine and the offline continuation screen. The wall static envelope excludes the cutoff. Global FS remains unresolved.

## Round 51

[Under-base resolution and crack pressure](../docs/V8_ROUND51.md) covers offline relative beam coordinates, motion checks and prescribed hydrostatic crack loads. The public mesh limit remains unchanged.

## Round 52

[Corner grading and flooded slit diagnostics](../docs/V8_ROUND52.md) covers the optional tip flag on graded wall splits and offline Python controls for a prescribed crack, guarded Newton directions and a rocking screen. Global FS remains unresolved.

## Round 53

[Corner stabilization and static reserve](V8_ROUND53.md) documents the optional offline gradient penalty, its length sensitivity and the independent check at 6.717. The default wall model is unchanged. Global FS remains unverified.

## Round 54

[Contact integration and arc continuation](V8_ROUND54.md) covers offline quadrature, cutoff and length sensitivity, static pressure controls and the unconfirmed failure mechanism. No design approval.

## Round 55

[Interface seepage and service recovery](V8_ROUND55.md) covers the optional line conductance, energy check, accepted time grids and drift-limited arc. Global FS remains unverified.

## Round 56

[Moving mesh and rotating contact](V8_ROUND56.md) documents the one-way pressure replay, rigid footing and fixed-geometry equilibrium controls. Research only. Global FS remains unverified.

## Round 57

[Finite footing projection and two-way service flow](V8_ROUND57.md)
covers moving contact, step refinement and configuration-specific static checks.
Use for numerical investigation only. Global FS remains unresolved.

## Round 58

[Corner transfer, nested regridding and plastic shear](V8_ROUND58.md)
describes the updated-geometry arc, state replay and static controls.
The research results do not establish global FS.

## Round 59

[Corrector recovery and rotating flood loads](V8_ROUND59.md)
