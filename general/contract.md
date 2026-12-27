# General FEM interface
From repository root call `python -m general` with one JSON model on stdin or `from general import solve; result=solve(model)`. See column.json. SI units m, N, Pa, s, kg. Axes x right or radial, y up, z out of plane. Tension positive, excess pressure compression positive.

- Required units "SI", analysis "elastic", "seepage", "consolidation" or "dynamic", mode "plane_strain", "plane_stress", "axisymmetric", "3d".
- geometry {size:[width,height(,length)], cells:[nx,ny(,nz)], origin:[x0,y0(,z0)] optional}. Tensor Q4/H8. Origin defaults to zero. Optional top:[elevation at each x node] for sloped surfaces. Optional layerIds:[material index per y row from bottom]. Alternative explicit geometry {nodes:[[x,y],...],elements:[[a,b,c,d],...],materialIds:[...]} indexing nodes from zero counterclockwise, repeated front-back in H8. Faces left/right/bottom/top/front/back.
- materials array {E:Pa,nu:number,rho:kg/m³,k:m/s or array per axis,storage:1/Pa,alpha:Biot}. E and nu mechanical, rho for dynamic or gravity, k for fluid. Steady seepage solves pressure equivalent to hydraulic head times water unit weight. Consolidation solves excess pore pressure with storage, alpha and k. Water unit weight 9810 N/m³. E.g. {"E":2e7,"nu":0.3,"storage":2e-8,"alpha":0.9,"k":1e-8}.
- constraints array {face:"bottom",axis:"x"|"y"|"z"|"p",value:0} (value defaults zero). axis p in Pa. Use nodes:[i,...] instead of face for arbitrary supports. Axisymmetric constrain left x at axis.
- loads array {face:"top",traction:[0,-50000]} Pa or {node:i,force:[0,-50000]} N or {gravity:[0,-9.81]} m/s². Plane cases unit thickness, axisymmetric full ring. Optional range:[xmin,xmax] for top/bottom traction selects facets by centroid.
- observations array of points [[x,y],...]. Optional stages array [{duration:86400,steps:10,loads:[...],constraints:[...]}]. Loads and constraints replace defaults for each stage, fallback top level. Time stepping applies step changes. Optional initial:{pressure:0} in Pa. Solve excess pressure from equilibrium initial zero deformation, use positive duration for consolidation, dynamic and transient seepage. Dynamic uses zero initial u,v and Newmark.
- Result {model,sha256,mesh:{nodes,elements,materialIds},converged:true,states:[{time,u,pressure,stress,observations:[{point,u,pressure,stress}],relativeResidual}]}. u is nodal vectors, pressure nodal Pa, stress cell-centre effective stresses [xx,yy,zz,xy,yz,xz] Pa, unavailable fields null. JSON on success. Failure returns nonzero CLI code.

## Additional fields

- Zero-based indexing throughout. Structured grids run x fastest, then y, then z. Surface elevations in `top` replace the nominal height. The same section is extruded along z. With explicit meshes the face names select complete boundary facets on extreme coordinate planes. For arbitrary local faces use `{"facets":[{"element":12,"side":"left"}],"traction":[2000,0]}`. Side names refer to the local element directions in node order. Explicit facets can be internal, so check orientation and membership when modelling excavated boundaries. Loads are in global axes, never requested as local normal pressure.
- Specify `fluxIn` in m/s on a face or facets for prescribed positive inward flow. Other hydraulic boundaries default to impermeable. The pressure unknown is excess water pressure for consolidation and hydraulic potential in pressure units for seepage. Subtract 9810 times elevation above datum from hydraulic potential before interpreting a seepage solution as gauge pore pressure.
- For independent static elastic stages `inactive` is an optional list of cell IDs removed from the full model. The set is absolute for each stage. Inactive stress/strain and orphan displacement entries are zero placeholders and must be masked. Do not specify loads on a removed boundary. For transient analyses stages always share topology. Initial pressure may be scalar or one value per node. Dynamic `damping` is optional [mass coefficient in 1/s, stiffness coefficient in s]. Dynamic supports must be homogeneous and constant.
- Extra state fields include `stage`, `volume` (m³), `inactive`, `strain` (engineering shear), `totalStress` (coupled only), `flux` (Darcy velocity m/s), `reactions` (N), `forceBalanceError` (N), `fluidReaction` (m³/s), `fluidStorageChange`, `fluidDeformationChange`, `fluidInput`, `waterBalanceError` (m³ per step or m³/s at steady state). Stress, strain and flux are evaluated at the parent cell centre. For a point on a shared face the lowest-index containing cell wins. Displacement and pressure are interpolated using the cell shape functions.
- Extension analyses `line` (continuum package) and `member`, `material_point`, `soft_column` (mechanics package) have separate reduced model contracts. Their outputs are specific to each formulation.
- Run tests with `OPENBLAS_NUM_THREADS=1 python -m unittest general.test_general -v`. See [engineering notes](../docs/GENERAL_FEM.md).

## Effective stress soil analyses

For staged Q4 plane strain, axisymmetric or H8 analysis, use `mohr_coulomb` or `hardening_soil`. See [Round 31 soil model definitions](../docs/V7_SOIL_MODELS.md) for the parameter table, sign conventions, state output and limitations. External tractions are increments relative to the balanced isotropic initialPressure. Both new FEM laws report designApproval false.

- [Mohr-Coulomb strip](../examples/v7-mohr_coulomb.json)
- [Hardening Soil strip](../examples/v7-hardening_soil.json)
- [Hardening Soil triaxial material point](../examples/v7-hs-point.json)

## Drained plasticity

Set `analysis` to `plasticity` for associated perfectly plastic Drucker–Prager. Supply `c` in Pa and `phi` in degrees with each elastic material. Plane strain, axisymmetry and 3D are available. The initial state is stress free. Each stage linearly ramps its loads and prescribed motions from the previous stage over `steps` increments. Keep the same support degrees of freedom throughout. For a single reduced-strength trial, use `analysis: "strength_reduction"` with a top-level `factor` ≥ 1. This is a user-selected trial, never an automatic safety factor.

Outputs include `stress` and `plasticStrain` averaged by volume over Gauss points, `yieldingPoints` as counts of returned integration points in that increment per cell, `iterations` as free force residuals per Newton iteration and `strengthFactor` as the imposed divisor. Nonconvergence is an error. See `general/test_plastic.py` for loading, unloading, strength reduction and collapse rejection examples.

For a graded tensor-product mesh, replace geometry size, cells, origin and top with explicit metre coordinates. For example `{"axes":[[0,0.2,1,3],[-5,-1,0]],"layerIds":[0,1]}` creates six Q4 cells in two rows. Each axis must increase strictly. Add a third axis for H8. Named faces, node ordering and resource limits are unchanged. Keep all radial coordinates nonnegative in axisymmetry.

Static `elastic` models may add a top-level `"ties":[{"axis":"y","nodes":[20,21,22]}]`. Each group shares one unknown translation on that global axis for every stage. This imposes zero relative motion along the specified axis and transfers load without imposing a displacement value. Groups must be disjoint in DOF space and cannot include inactive or prescribed DOFs. A node may still have another axis restrained. The transformation u = T v gives Tᵀ K T v = Tᵀ f. Each state's `tieForces` contains the entries of Ku−f in group and node order (N). Check their sum against zero for each group. Support reactions exclude these internal forces. This linear equality does not permit separation and cannot substitute for unilateral contact. No rotational coupling, prescribed offsets, moving constraints or transient ties are implemented.

## Confined soil profiles

The [site model](../docs/V7_SITE.md) uses `analysis: "site"`, layers in bottom-up order, staged absolute surcharge and zero initial excess pressure. It returns a compact centre history. Settlement here is positive downward and stage numbers start at 1. Expand the model with `general.site.build` for full nodal fields.

## Unilateral contact

The [contact model](../docs/V7_CONTACT.md) adds a prescribed rigid coordinate plane and absolute advances to a supported elastic body. Contact compression is a nodal force in N. A plane-strain model has unit thickness. Only frictionless, small-strain contact is supported.

Use `analysis: "site_study"` on the same confined profile for independent doubling of the vertical cells and of the time increments. The returned baseline model and SHA identify the underlying `site` run. `study.requestSha256` identifies the complete study request. Time refinement is compared at the matching base times. A zero peak gives null relative error. No convergence of the discretization is certified by this sensitivity screen. See [MCP and examples](../docs/V7_MCP.md).

Use analysis soil_consolidation for coupled saturated flow with law mohr_coulomb or hardening_soil. See [inputs, outputs and reference datum](../docs/V7_COUPLED_SOIL.md).

The [Soft Soil and flood wall contract](../docs/V7_SOFT_SOIL_WALL.md) covers soft_soil, per-material laws via soil_consolidation with law layered, and flood_wall. Global FS remains unavailable. The wall returns a separate optional discrete static reduction interval.

## Round 34

[CU preparation and two-sided drawdown](../docs/V7_CU_DRAWDOWN.md) adds cu_path and optional insideHead and hydraulicTransfer for flood_wall. The remaining priorities are independent high-pressure CU measurements and mesh convergence of the wall response.

## Round 35

[Adaptive wall and CU comparison](../docs/V7_ADAPTIVE_WALL.md) documents wall_adaptive, nested mesh splits, dual checks and the four monthly comparisons. Next investigate separate error indicators under the footing and obtain raw CU pore-pressure paths. No mesh-independent safety factor.

## Round 36

[Footing resolution and nonlinear events](../docs/V7_FOOTING_EVENTS.md) covers footingTarget on wall_adaptive and optional wall.baseEI and failureSearch on flood_wall. Continue with independent pore-pressure records and mesh sensitivity of the nonlinear events. Neither the event intervals nor the static search certify global collapse.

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

[Corner stabilization and static reserve](../docs/V8_ROUND53.md) documents the optional offline gradient penalty, its length sensitivity and the independent check at 6.717. The default wall model is unchanged. Global FS remains unverified.

## Round 54

[Contact integration and arc continuation](../docs/V8_ROUND54.md) covers offline quadrature, cutoff and length sensitivity, static pressure controls and the unconfirmed failure mechanism. No design approval.

## Round 55

[Interface seepage and service recovery](../docs/V8_ROUND55.md) covers the optional line conductance, energy check, accepted time grids and drift-limited arc. Global FS remains unverified.

## Round 56

[Moving mesh and rotating contact](../docs/V8_ROUND56.md) documents the one-way pressure replay, rigid footing and fixed-geometry equilibrium controls. Research only. Global FS remains unverified.

## Round 57

[Finite footing projection and two-way service flow](../docs/V8_ROUND57.md)
covers moving contact, step refinement and configuration-specific static checks.
Use for numerical investigation only. Global FS remains unresolved.

## Round 58

[Corner transfer, nested regridding and plastic shear](../docs/V8_ROUND58.md)
describes the updated-geometry arc, state replay and static controls.
The research results do not establish global FS.

## Round 59

[Corrector recovery and rotating flood loads](../docs/V8_ROUND59.md)
