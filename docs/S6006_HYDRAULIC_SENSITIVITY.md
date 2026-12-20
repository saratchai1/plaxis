# S6006 · Hydraulic response and sensitivity

**Trial assumptions only.** The model starts with a hydrostatic common head 99.10 m including suction above the reference surface. The inland vertical face stays at this head. The river falls linearly by 11.70 m. The submerged bench and slope have imposed water pressure. Exposed faces switch between zero pressure with outward discharge and inactive suction without prescribed infiltration. When the level falls below the 88 m bench the river no longer supplies submerged nodes. The sealed ends, base and outer river-side vertical face constrain the drainage paths.

The trial uses van Genuchten retention and relative conductivity with a 1e−7 floor. The equivalent pressure integrates effective saturation. Two-way coupling includes skeleton strain, retention and pressure storage. The bank uses metres, days, kN and kPa. Input conductivities in m/s are multiplied by 86400 and divided by 9.81 kN/m³ for pressure mobility. Specific storage in 1/m is divided by 9.81. Positive pressure denotes compression. Solid effective stress uses tension positive. All hydraulic inputs are unmeasured.

| Material | kx = kz m/s | ky m/s | Specific storage 1/m |
|---|---:|---:|---:|
|Sand fill|1e−4|5e−5|1e−4|
|Medium clay|2e−9|1e−9|3e−4|
|Very stiff clay|6e−10|3e−10|1e−4|
|Hard clay|2e−10|1e−10|5e−5|

## Trial perturbations

One-day coupled elastoplastic ramp, 354 elements, six-hour steps. Conductivity factors multiply all directions and active layers. Anisotropy changes vertical conductivity only. Storage factors change only specific storage. Elastic controls are also recorded in `reports/s6006-sensitivity.json`.

| Change | Peak mm | Vertical peak mm | Pressure kPa | Peak gradient | Cumulative exposed outflow m³ |
|---|---:|---:|---:|---:|---:|
|k ×0.01|9.7424|5.715|112.362|1.966|0.256|
|k ×0.1|9.7359|5.710|112.343|1.966|0.372|
|Reference, kx/ky = 2|9.7188|5.667|112.170|1.960|1.147|
|k ×10|9.6960|5.301|111.558|1.907|8.493|
|k ×100|9.9089|4.677|110.501|1.553|81.023|
|kx/ky = 1|9.7189|5.617|111.991|1.954|1.166|
|kx/ky = 10|9.7191|5.706|112.335|1.965|1.100|
|Storage ×0.1|10.2889|5.524|102.401|1.662|0.969|
|Storage ×10|37.6570|37.657|125.109|2.143|2.796|

The high-storage trial shifts the maximum to upward displacement at the restrained bench corner (−12, 88, 0) m and a maximum accumulated plastic increment of 0.02379. Investigate domain effects, saturation law, mesh and kinematic validity before interpreting that extreme. Increasing conductivity accelerates discharge but can draw more water from the prescribed inland face. Flow through that boundary is not measured recharge.

## Balance and recovery

At the endpoint the A/F probe pressures are 112.170/111.859 kPa. Subtracting the instantaneous river hydrostatic value at elevation 86 m gives excess 98.436/98.125 kPa. This definition retains the inland head contribution. A/F inland inflows are 0.821/47.845 m³, river outflows 0.313/1.407 m³ and exposed outflows 1.147/48.327 m³. The corresponding storage changes are −0.638/−1.888 m³. Maximum local Darcy flux magnitudes are 0.0500/0.0498 m/day. Initial water flux was zero.

All six ramp and hold histories close the cumulative ledger to within 2.82e−7 m³, computed as compression plus retention plus strain storage minus net inward volume. Maximum absolute step imbalance is 6.99e−8 m³ or less. Peak relative force, support-reaction and free-fluid errors are below 6.32e−7, 1.12e−9 and 9.68e−8. These checks verify discrete balance. Boundary flux accuracy still depends on spatial and temporal resolution.

A separate **synthetic refill** continues each audited low-water checkpoint after the seven-day hold. The reservoir rises linearly to 99.10 m over seven days, then remains high for three days. All 60 daily coupled states were accepted without step rejection. Final peak displacement relative to original high water was 2.782, 2.700, 2.482, 2.145, 1.615 and 1.804 mm for A through F. Probe pressure returned to 128.08–128.47 kPa versus 128.511 kPa initially. Unrecovered displacement includes transient effects and plasticity. The short follow-up cannot identify permanent settlement. Each refill ledger closed within 3.69e−8 m³. See `reports/s6006-recovery.json` and [engineering review](S6006_ENGINEERING_REVIEW.md).

## Failed closure check and correction

The first elastic k ×100 control passed the solver's relative residual criterion but failed the study's absolute 1e−6 m³ closure check. High throughflow yielded 2.1734e−6 m³ cumulative error with a 9.54e−8 relative fluid residual. Input hash `9235b64f954ef7ffee926dcaec2c011d06e1fd596e696e0e1776b684a2b943be` remains in the local raw record `runs/r17/failed-closure-high2.json`. Tightening that elastic trial's relative tolerance from 1e−7 to 1e−9 reduced cumulative error to 6.0864e−8 m³. All 28 reported perturbations now meet the original absolute check. Plastic trials use their existing separate force and fluid tolerances.
