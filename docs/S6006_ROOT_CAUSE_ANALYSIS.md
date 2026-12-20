# S6006 · Why the endpoint maximum changes little

**PARTIAL · FIELD_DATA_PENDING.** The six previous values reproduce for the specified trial. They measure the maximum norm of **total nodal displacement since the high-water equilibrium** in a coupled elastoplastic analysis. The name “plastic displacement” can incorrectly suggest a measure of irreversible strain.

## Controlled comparison

The reruns retained the original inputs through low water, then held 87.40 m for seven days. All nodal pressures and displacements on the original 122 daily states, including the six initial states, matched the endpoint-only runs to absolute 1e−10 in kPa and metres. Original and extended input hashes appear in `reports/s6006-history.json`. Values below use the 354-element mesh.

| Ramp d | Day 1 maximum mm | End maximum mm | ux at peak mm | uy at peak mm | Max abs vertical anywhere mm | Peak plastic history increment | Affected Gauss points | Hold +7 maximum mm |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
|1|9.719|9.71879|−9.718|−0.082|5.667|0.003412|233|9.748|
|3|7.232|9.71174|−9.710|−0.204|5.579|0.003322|228|9.747|
|7|4.230|9.70333|−9.694|−0.414|5.411|0.003076|233|9.747|
|15|2.106|9.69637|−9.670|−0.715|5.122|0.002691|232|9.747|
|30|1.065|9.70336|−9.646|−1.052|4.713|0.002083|228|9.759|
|60|0.534|9.75349|−9.654|−1.389|4.411|0.001145|214|9.812|

All six end maxima lie at (21.25, 96.5, 20) m on the along-bank end restraint. The lateral component dominates and the growing downward component offsets part of its decrease. The 0.05712 mm spread conceals a 1.26 mm range in maximum vertical motion and a roughly threefold ratio of peak accumulated plastic increments. The peak increment lies below the toe near (−1.66, 86.28, 18.62) m. Counts use a 1e−12 threshold above high-water history at 1,416 Gauss points. The affected element counts are 84, 82, 83, 83, 83 and 78 respectively. Position and strain localization change with discretization.

Equal elapsed time gives a different question. By day 1 reservoir levels range from 87.40 to 98.905 m. At equal final reservoir level, all cases have removed the same external hydrostatic traction and lost the same armor buoyancy. Every daily maximum over ramp and hold occurs at the last sampled day. The series has no demonstrated long-term peak.

## Load and pressure attribution

For an elastic control, recompute equilibrium on the same Tet10 stiffness with (1) high-water pressures and high-water external load, (2) high-water pressures and final external load, (3) final pressures and high-water external load. Sum the differences from (1) and compare to the fully coupled endpoint. Project both vector differences onto that endpoint's displacement direction at its peak node. For A the external contribution is 6.790 mm and the internal contribution 2.480 mm. For F they are 5.810 and 3.635 mm. The projection direction changes by case. The external vector for identical end tractions and stiffness is fixed. The internal term includes saturation-dependent weight. Component-wise superposition mismatch is below 1e−8 m across all six controls. These counterfactual static solves isolate elastic effects only. Path-dependent plastic response cannot be superposed.

The low clay conductivity, sealed base and ends, persistent inland supply and finite drainage distances maintain substantial excess relative to the falling river. A pressure probe at (21.25, 86, 10) m ends within a 0.71 kPa range. Other observables change appreciably. Peak local gradient drops from 1.960 to 1.653. The most compressive effective principal stress changes from −254.05 to −252.64 kPa, and maximum tensile principal stress is near the tension cutoff. Principal ranges are taken over integration points with tension positive. The fixed probe, local plastic maximum, global motion envelope and 2D centerline stability circle sample distinct regions.

## Conditional interpretation

The high state uses proportional equilibrium loading with hydrostatic pressure fixed, followed by displacement rebasing. A trial OCR 1 K0 initialization and relaxation shifts the one-day peak to 9.9244 mm. Doubling inland crest width gives 10.1781 mm, jointly changing lateral support distance, hydraulic path and mesh. Both shifts and the spatial refinement changes exceed the duration spread. The duration ordering is unresolved at engineering accuracy. Neither the spread nor the pressure response verifies actual site behavior.

See [mesh and step tests](S6006_MESH_CONVERGENCE.md), [hydraulics](S6006_HYDRAULIC_SENSITIVITY.md) and [engineering review](S6006_ENGINEERING_REVIEW.md).
