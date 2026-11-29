# Saturated Biot atmospheric seepage-face gate

Stacked on the sparse saturated bank diagnostic (#26); legacy fixed-drain
calculation remains available and unchanged. The new CLI uses the same
geometry, trial materials, gravity/external loads, water schedule, and
saturated Biot operators. Only the boundary law is changed, including the
initial steady solve.

At exposed upper-surface pressure nodes, enforce gauge pressure p<=0,
inward fluid reaction r<=0, p*r=0. If p=0 the active boundary may discharge,
but may not inject water. If p<0 the node is a natural zero-flux boundary.
Reservoir and inland heads remain essential; the existing inland priority at
shared corners is preserved. No rain or evaporation. Primal-dual active-set
equality solves use the previously committed state at each transient trial;
repeated active masks trigger a feasible primal single-blocker fallback.
Every accepted state passes the original independent mechanical and fluid
balance gates plus the atmospheric constraint checks. Default maximum total
positive constrained exchange is 1e-9 m³ per transient step (or m³/day for
steady flow); maximum positive exposed gauge pressure is 1e-6 kPa.
The free-node numerical residual is logged separately and is NOT actual
boundary inflow. No clipping of the returned pressure or displacement fields.

CLI: node scripts/run-biot-seepage-face.mjs [--half-dt --one-day | --coarse --one-day].
Includes complete input capture, original trial parameter records, active
masks and iteration traces, signed gauge pressure, displacement relative to
the new steady initial state, boundary-volume components and numerical
residuals. A nonconverged target is rejected; time step is subdivided.

The initial common head (+99.10 m at river/inland) admits an exact saturated
hydrostatic no-flow solution with negative gauge pressures above the water
level. This model still assumes saturated density, compressibility and
conductivity in that region. It does NOT implement variably saturated
retention or conductivity, capillary saturation-dependent mechanical
coupling, plasticity, rainfall, exact moving-waterline cut faces, or a
field-verified phreatic surface. Negative nodal/Gauss values are flagged,
not interpreted as physically verified suction. This is a boundary
verification step and not a safety analysis. No certified FS.

Regression gates: analytical vertical slab dry and draining cases, a
heterogeneous 3D manufactured mixed-boundary problem with independently
integrated mechanical loads and fluid sources, active-set sign and guard
tests, and a full 11.7 m drop on the preview mesh. The last uses a shortened
0.25-day schedule only as a regression stress test; CI runs the original
one-day/30-day schedule separately. No native PLAXIS result comparison or
field validation is claimed.
