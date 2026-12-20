# S6006 trial interpretation

**PARTIAL · no recommended rate.** The 354-element geometry reproduces all 122 previous daily states across six ramps. The 9.696–9.753 mm endpoint maxima describe total movement in a coupled elastoplastic model. They do not measure plastic strain. The horizontal component dominates at a constrained end section. All ramps remove the same external water traction. Hydraulic effects at a fixed interior pressure probe vary little at the endpoint. The maximum vertical displacement and local plastic strain respond much more strongly to duration.

The one-day plastic trial changes from 9.71879 to 9.9070 to 9.8245 mm with 354, 462 and 576 elements. Spatial differences exceed the 0.05712 mm duration spread. The 6, 3 and 1.5 hour step trials also show discharge sensitivity. A tenfold storage trial moved the maximum to a different boundary and produced 37.657 mm uplift. Resolving these effects precedes any ranking by drawdown duration.

* [Root cause and vector components](S6006_ROOT_CAUSE_ANALYSIS.md) and [time and space](S6006_MESH_CONVERGENCE.md)
* [Hydraulics and recovery](S6006_HYDRAULIC_SENSITIVITY.md) and [engineering interpretation, conflicts and limits](S6006_ENGINEERING_REVIEW.md)
* [164 solved daily ramp and hold snapshots](../reports/s6006-history.json), [60 synthetic recovery states](../reports/s6006-recovery.json), [28 one-day variants](../reports/s6006-sensitivity.json) and [frozen-pressure strength trials](../reports/s6006-strength.json)

Run `npm run s6006:compare` for the compact offline viewer and `npm run s6006:study` for the CPU-intensive reproduction. Distinguish the coupled plastic comparison from the editable elastic demo. The strength screen reached its iteration or movement limits without identifying a certified collapse load. A circular search is a separate limit-equilibrium comparison. The drawing and calculation levels conflict, response measurements are unavailable and site criteria are unresolved.
