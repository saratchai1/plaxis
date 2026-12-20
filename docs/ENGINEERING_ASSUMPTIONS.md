# Modelling assumptions

| Path | Axes and positive signs | Model and controls |
|---|---|---|
| Layered S6006 studio | X landward, Y up, Z longitudinal. Stress positive in tension, pore pressure positive in compression | Small-strain isotropic elasticity. Tet4 constant strain or straight-sided Tet10 with four Gauss points. Separate load equilibria with hydrostatic heads. Local strength indicators do not update plastic strains |
| Column assistant | Y up, settlement down, excess pressure positive in compression | Saturated linear Biot. Confined 1 m² cross-section, sealed base and sides, top drained after the sealed step, constant α=0.9 and storage 2×10⁻⁸ Pa⁻¹. Unit water weight 9810 N/m³. Top settlement from surface integration |
| TEAMG riverbank | Survey elevation in m. Gauge pressure and its difference from current river hydrostatic pressure | Trial 99.1 to 87.4 m, fixed inland head, unsaturated seepage face with mixed Tet10/Tet4 elasticity or coupled plasticity. Trial properties and stress origin require independent review |
| Python development models | Problem-specific local axes. Plasticity often compression positive, radial displacement sign follows each reduction | See NUMERICS, CAPACITY, PLASTIC, SLOPE and FIELD for variational reductions, support, material and extraction conventions |

The new column boundary accepts explicit units, converts to m, N, Pa, s and rejects inconsistent dimensions. Legacy JS routines retain m, kN, kPa, days and hydraulic conductivity inputs in m/s where specified. Hydraulic mobility for the column is k × 86400 / 9.81 in m²/(kPa day). The adapter passes height unchanged and divides Pa by 1000. The benchmark FE family uses coherent kN, m, s, tonne, with day-based field models. The legacy codebase has not been globally migrated to base SI. Do not combine unlabelled arrays across engines.

Borehole conversion extends a single horizontal profile. Datum matching requires operator confirmation. Water level and excavation history in separate datasets cannot be inferred from a matching date. Validate effective versus total stress, displacement origin, trial initial stress, yield, mesh orientation and boundary reactions before interpretation. Review the actual model inputs and convergence log with each exported calculation.
