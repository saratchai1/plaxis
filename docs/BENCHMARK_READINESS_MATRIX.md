# GeoFEM-Bench readiness

Each row describes a required or admissible method. MC means Mohr-Coulomb. Graded means the numeric grader ran. Check scores and model fidelity separately. See [machine-readable requirements](../reports/benchmark-readiness.json) for units, tolerance type, value and remaining checks per task.

| Tier | Task | Attempt | Element / dimension | Material | Boundary | Loading | Solve / time | Requested outputs |
|---|---|---|---|---|---|---|---|---|
| A | terzaghi-consolidation | GRADED | mixed u-p or constrained reduction / 1D | elastic porous | top drained, fixed sealed base | surcharge step | coupled consolidation / transient | settlement_0p5yr, settlement_2yr, settlement_10yr, excess_pore_pressure_base_2yr |
| A | prandtl-strip-footing | GRADED | continuum and footing constraints / plane strain | Tresca | smooth punch, remote rollers | vertical penetration | plastic collapse / load increments | ultimate_bearing_pressure |
| A | soil-column-amplification | GRADED | shear line with mass / 1D | elastic + Rayleigh damping | rigid base, free surface | harmonic shaking | wave equation / time domain | amplification_1p0Hz, amplification_2p5Hz, amplification_4p0Hz |
| B | slope-griffiths-lane | GRADED | displacement continuum / plane strain | nonassociated MC | toe-level fixed base | self weight | strength reduction / quasi-static | factor_of_safety |
| B | gvda-site-response | GRADED | shear line with mass / 1D | layered elastic + Rayleigh damping | within motion at 50 m, free surface | E and N accelerograms | base acceleration / time domain | pga_E, pga_N |
| C | excavation-sukhumvit | GRADED | continuum + wall, slab and interface / plane strain | hardening soil + elastic structures | diaphragm wall with four slabs | top-down excavation | staged plastic equilibrium / construction stages | wall_max_deflection_final, depth_of_max_deflection_final |
| C | embankment-muar | GRADED | mixed u-p continuum with activation / plane strain | soft soil + MC fill | layer drainage per problem.json | 0.5 m lifts, 8.75 d holds | coupled elastoplasticity / staged transient | failure_height, centre_settlement_H4m |
| C | vacuum-pvd-sbia | GRADED | mixed u-p with drain cells / axisymmetric cells or equivalent plane strain | soft soil + drains | membrane and 12 m drains | vacuum and staged fill | coupled elastoplasticity / staged transient | settlement_surface_145d, settlement_3m_145d, settlement_6m_145d |
| A | strip-load-stress | GRADED | displacement continuum / plane strain | elastic | half-space truncation | flexible strip pressure | linear equilibrium / static | sigma_z_1m, sigma_z_2m, sigma_z_4m |
| A | circular-load-stress | GRADED | radial-axial continuum / axisymmetric | elastic | axis, remote base and sides | flexible disc pressure | linear equilibrium / static | sigma_z_1m, sigma_z_2m |
| A | circular-load-settlement | GRADED | radial-axial continuum / axisymmetric | elastic | axis, remote base and sides | flexible disc pressure | linear equilibrium / static | settlement_centre, settlement_edge |
| A | rigid-circular-footing-settlement | GRADED | radial-axial continuum / axisymmetric | elastic | smooth rigid disc and remote ground | central force | linear equilibrium / static | footing_settlement |
| A | rectangular-load-stress | GRADED | solid continuum / 3D | elastic | half-space, symmetry planes | square patch pressure | linear equilibrium / static | sigma_z_1m, sigma_z_2m |
| A | kirsch-tunnel-elastic | GRADED | displacement continuum / plane strain | elastic | unsupported circular opening | biaxial far-field compression | linear equilibrium / static | hoop_stress_springline, hoop_stress_crown |
| A | lame-thick-cylinder | GRADED | displacement continuum / plane strain | elastic | outer wall free | internal pressure | linear equilibrium / static | u_inner, hoop_stress_inner |
| A | spherical-cavity-elastic | GRADED | radial-axial continuum / axisymmetric | elastic | remote ground, spherical cavity | internal pressure | linear equilibrium / static | u_wall |
| A | gravity-column | GRADED | constrained column / 1D | elastic | smooth sides, fixed base | body force | linear equilibrium / static | top_settlement, sigma_h_10m |
| A | winkler-beam-point-load | GRADED | bending beam + distributed springs / 1D | elastic Winkler | long beam, distributed springs | midpoint force | linear equilibrium / static | deflection_max, moment_max |
| A | winkler-lateral-pile | GRADED | bending beam + distributed springs / 1D | elastic Winkler | free head rotation, shaft springs | lateral head force | linear equilibrium / static | head_deflection, moment_max |
| A | winkler-axial-pile | GRADED | axial bar + springs / 1D | elastic Winkler | shaft and toe springs | axial head force | linear equilibrium / static | head_settlement, base_load |
| B | circular-footing-undrained | GRADED | radial-axial continuum and footing constraints / axisymmetric | Tresca | rough and smooth circular punch | vertical penetration | plastic collapse / load increments | q_ult_smooth, q_ult_rough |
| A | strip-footing-surcharge-undrained | GRADED | continuum and footing constraints / plane strain | Tresca | smooth rigid footing | surcharge then vertical push | plastic collapse / load increments | q_ult |
| A | cphi-strip-footing | GRADED | continuum and footing constraints / plane strain | associated MC | smooth rigid footing | surcharge then vertical push | plastic collapse / load increments | q_ult |
| B | strip-footing-ngamma-rough | GRADED | continuum and footing constraints / plane strain | associated MC sand | rough rigid footing | gravity then vertical push | plastic collapse / load increments | q_ult |
| B | strip-footing-ngamma-smooth | GRADED | continuum and footing constraints / plane strain | associated MC sand | smooth rigid footing | gravity then vertical push | plastic collapse / load increments | q_ult |
| B | strip-footing-inclined-undrained | GRADED | continuum and footing constraints / plane strain | Tresca | rough rigid footing | constant lateral force and vertical penetration | plastic collapse / load increments | V_ult |
| A | thick-cylinder-tresca | GRADED | radial continuum / radial symmetry | Tresca | plane strain cylinder, outer free | increasing internal pressure | plastic collapse / increments | p_first_yield, p_collapse |
| A | thick-sphere-tresca | GRADED | radial continuum / radial symmetry | Tresca | spherical shell, outer free | increasing internal pressure | plastic collapse / increments | p_collapse |
| A | cylindrical-cavity-expansion | GRADED | updated radial continuum / radial symmetry | undrained Tresca | plane strain cylinder, isotropic far field | radial expansion | finite strain plasticity / increments | p_limit |
| A | spherical-cavity-expansion | GRADED | updated radial continuum / radial symmetry | undrained Tresca | spherical cavity, isotropic far field | radial expansion | finite strain plasticity / increments | p_limit |
| A | tunnel-mohr-coulomb | GRADED | displacement continuum / plane strain | MC | supported circular tunnel | isotropic stress then pressure release | elastoplastic equilibrium / increments | plastic_radius, wall_convergence |
| A | tunnel-undrained-tresca | GRADED | displacement continuum / plane strain | undrained Tresca | supported circular tunnel | isotropic stress then pressure release | elastoplastic equilibrium / increments | plastic_radius, wall_convergence |
| A | rankine-wall | GRADED | displacement continuum / plane strain | associated MC | smooth wall and base | gravity and active/passive movement | elastoplastic equilibrium / increments | thrust_active, thrust_passive |
| A | infinite-slope-dry | GRADED | displacement continuum / plane strain | MC | periodic sides, rough bed | gravity | strength reduction / quasi-static | factor_of_safety |
| A | infinite-slope-seepage | GRADED | displacement continuum / plane strain | MC | rough impervious bed, saturated slope | gravity and slope-parallel flow | strength reduction / quasi-static | factor_of_safety |
| A | triaxial-mohr-coulomb | GRADED | uniform strain element / triaxial | MC | smooth ends, drained cell | isotropic consolidation then compression | constitutive equilibrium / strain increments | q_failure |
| A | triaxial-mcc-undrained | GRADED | uniform strain element / triaxial | modified Cam Clay | sealed, constant cell pressure | compression to critical state | constitutive equilibrium / strain increments | q_failure, excess_pore_pressure_failure |
| A | triaxial-mcc-drained | GRADED | uniform strain element / triaxial | modified Cam Clay | drained, constant cell pressure | compression to critical state | constitutive equilibrium / strain increments | q_failure, volumetric_strain_failure |
| A | oedometer-soft-soil | GRADED | confined element / 1D | modified Cam Clay or soft soil | drained, no lateral strain | double vertical stress | constitutive equilibrium / stress increments | compression |
| A | terzaghi-double-drainage | GRADED | mixed u-p or constrained reduction / 1D | elastic porous | top and bottom drained | surcharge step | coupled consolidation / transient | settlement_0p25yr, settlement_1yr, excess_pore_pressure_mid_0p25yr |
| A | terzaghi-ramp-loading | GRADED | mixed u-p or constrained reduction / 1D | elastic porous | top drained, fixed sealed base | one year ramp and hold | coupled consolidation / transient | settlement_0p5yr, settlement_1yr, settlement_3yr |
| A | mandel-consolidation | GRADED | mixed displacement-pressure / plane strain | elastic porous | smooth sealed plates, free drained sides | compression step | coupled consolidation / transient | p_centre_1h, p_centre_24h, vertical_strain_24h |
| A | radial-consolidation-ideal-drain | GRADED | radial mixed u-p or constrained reduction / axisymmetric | elastic porous | drained well, sealed exterior | surcharge step | coupled consolidation / transient | settlement_10d, settlement_40d |
| A | radial-consolidation-smear | GRADED | radial mixed u-p or constrained reduction / axisymmetric | elastic porous with smear | drained well, sealed exterior | surcharge step | coupled consolidation / transient | U_5d, U_20d |
| A | thiem-well | GRADED | radial head / axisymmetric | confined aquifer | constant head at 500 m | steady pumping | Darcy / steady | drawdown_well, drawdown_10m |
| A | theis-well | GRADED | radial head with storage / axisymmetric | confined aquifer with storage | remote unperturbed head | pumping step | Darcy / transient | drawdown_20m_1h, drawdown_20m_1d |
| A | sheet-pile-seepage | GRADED | scalar head / 2D | isotropic permeable | sealed sheet and bed | head difference | Darcy / steady | flow_rate |
| A | dam-free-surface-seepage | GRADED | scalar head + moving seepage face / 2D | homogeneous permeable | sealed bed, downstream seepage face | upstream and downstream water levels | nonlinear Darcy / steady | discharge |
| A | tunnel-inflow | GRADED | scalar head / 2D | saturated permeable | drained tunnel, fixed head surface | groundwater head | Darcy / steady | inflow |
| A | two-layer-seepage-column | GRADED | layered head line / 1D | sand and silty clay | end heads | upward gradient | Darcy / steady | specific_discharge, head_loss_sand |
| A | column-natural-frequencies | GRADED | shear line with mass / 1D | elastic | rigid base and free surface | free vibration | generalized eigensolve / modal | f1, f2, f3 |
| A | layered-column-frequency | GRADED | shear line with mass / 1D | layered elastic | rigid base and free surface | free vibration | generalized eigensolve / modal | f1 |
| A | elastic-bedrock-amplification | GRADED | shear line with mass / 1D | elastic | absorbing compliant base | incident harmonic wave | wave equation / time domain | amplification_1p25Hz, amplification_2p5Hz |
| A | rayleigh-wave-velocity | GRADED | in-plane continuum with mass / plane strain | elastic | free surface, remote or absorbing edges | surface impulse | wave equation / time domain | rayleigh_velocity |
