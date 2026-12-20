# Solver qualification backlog

Round 03 snapshot, prior to task-specific numerical development. The [readiness matrix](BENCHMARK_READINESS_MATRIX.md) maps all 54 public questions to admissible methods and independent checks. It names requirements even where reduction by symmetry or another FE formulation is defensible. Use `python bench/readiness.py --summary reports/benchmark-summary.json` after a complete run to refresh observed statuses. A numeric pass tests particular outputs. It cannot certify the entire method or the suitability of a constitutive model.

The order below considers reusable coverage, engineering consequence and implementation effort. S means a bounded verification or adapter, M a new element or constitutive path, L a new solver or nonlinear boundary treatment and XL coupled staged or finite-strain work. These are technical estimates. Several families share prerequisites. Counts cannot be added.

| Priority | Capability at audit | Missing formulation or next change | Size | Depends on | Independent check |
|---|---|---|---|---|---|
| 1 | Linear elasticity in existing 3D elements | Map public material and unit inputs, recover stresses consistently | S | constitutive conventions | affine displacement and constant stress patch |
| 1 | Consolidation in mixed Tet10/Tet4 columns | Constrained reductions, drain cells with permeability jumps | M | mixed mass balance | Terzaghi, Barron radial drain, Mandel |
| 1 | Steady seepage available | Radial flow and impermeable internal cuts | M | conservative boundary fluxes | Thiem drawdown and layer resistance |
| 1 | Transient groundwater available | Check radial storage, remote radius and start-up | M | Darcy line element | Theis transient drawdown |
| 1 | Coupled hydro-mechanical paths experimental | Quantify early-time overshoot and volumetric error | L | mixed inf-sup stability, drainage | Mandel and sealed undrained patch |
| 1 | Plane strain reductions needed | Triangles or quadrilaterals with out-of-plane stress | M | elasticity, integration | Kirsch opening and strip stress |
| 1 | Axisymmetry needed | Hoop strain, axis constraints, radial quadrature | M | plane continuum | Lamé cylinder and circular load |
| 1 | 3D elasticity available | Large-domain truncation and quadrature recovery | M | sparse solve | Boussinesq square footprint |
| 2 | Dynamics missing at audit | Mass, damping, transient and modal operators, absorbing base | L | generalized eigenpairs, time stepping | shear column modes, reflection coefficient, energy |
| 2 | Structural elements incomplete | Bending interpolation and distributed springs | M | line elements | long Winkler beam, axial bar |
| 2 | Soil-structure interaction incomplete | Couple beam, shaft and soil without double-counting stiffness | L | beam and interface DOFs | pile force balance, settlement bounds |
| 2 | Elastoplastic paths experimental | MCC consistency, flow rule and stress integration | L | invariant conventions, step control | drained and undrained triaxial, oedometer |
| 2 | Bearing capacity missing | Collapse bracket, contact and near-incompressibility | L | plasticity, domain constraints | Prandtl and upper/lower bounds |
| 2 | Slope checks present | Verify independent FE failure criterion | L | strength paths | infinite slope and Griffiths–Lane |
| 2 | Strength reduction experimental | Distinguish solver breakdown from localization | L | equilibrium and continuation | Bishop/Spencer and bracket sensitivity |
| 3 | Interface elements missing | Unilateral contact and Coulomb sliding | L | slip and gap constraints | patch, pullout, no tensile traction |
| 3 | Excavation partial | Deactivation, reaction release, wall and slab joints | XL | plastic state transfer and contact | stage force checks then Sukhumvit observations |
| 3 | Embankment partial | Activate lifts and drains preserving pore pressure and stresses | XL | saturation, consolidation, plasticity | lift mass checks, Muar and vacuum cases |
| 3 | Large deformation missing | Updated geometry, objective stress integration and volume conservation | XL | finite strain kinematics | cylindrical and spherical cavity expansion |
| 4 | Plane stress outside direct task demand | Condense out-of-plane stress for thin bodies | M | continuum assembly | uniaxial free-sided patch |

Reserve calibration data before any field comparison. The three published field tasks cannot establish population-level generality. Their geometric inputs and model substitutions must be recorded separately from predictive errors. No commercial model equivalence is implied.
