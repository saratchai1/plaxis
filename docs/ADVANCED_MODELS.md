# Reduced mechanics and constitutive verification

Round 15 is **PARTIAL**. The following SI calculations run inside `general.solve` and expose their formulation in the result. They are component models. No spatially varying 3D elastoplastic response or site calibration follows from these checks. Use the original JSON alongside the result. The result includes an input hash, UTC timestamp, solver revision, history and convergence evidence.

```sh
.venv/bin/python -m general < mechanics/examples/wall.json
.venv/bin/python -m general < mechanics/examples/pvd.json
.venv/bin/python -m general < mechanics/examples/cell.json
.venv/bin/python -m unittest discover -s mechanics
.venv/bin/python -m mechanics.evidence > reports/mechanics-verification.json
```

## Material point and homogeneous triaxial element

`analysis=material_point` uses compression-positive effective stresses in Pa and engineering strains ordered xx, yy, zz, xy, yz, xz. Angles are degrees. Initial vertical stress is effective. Horizontal stress is K0 times vertical. The default trial estimate is (1−sin φ) OCR^sin φ. Supply a measured K0 where available. The stress must fit the yield envelope. Pore pressure adds to effective normal stresses to obtain total stress.

Each stage supplies either six strain increments or an axial increment and a total cell pressure. Optional repeat applies that increment repeatedly. In strain control, drained pressure resets to the input pressure. Undrained control requires a specified finite fluidModulus and adds that modulus times volumetric compression to pressure with Biot coefficient one. In cell control the displacement is affine in radius and height, with a single homogeneous integration state and two generalized strain modes. For drained tests, Newton iteration enforces lateral equilibrium at constant pressure with a relative tolerance of 1e−9. For undrained tests, impose zero volume change and recover pressure as the lateral constraint reaction. The latter assumes incompressible constituents. Long strain paths probe asymptotic constitutive states without updating physical specimen geometry.

* `mohr_coulomb` uses isotropic elasticity and a principal-stress active set. Every ordered pair obeys (1−sin φ)σᵢ − (1+sin φ)σⱼ ≤ 2c cos φ + HΣγ. The flow direction uses ψ in place of φ. Simultaneous facet equations include edge returns. Tangents differentiate the active equations and the stress eigenspaces, with no uniqueness guarantee at switching surfaces. Failed apex returns raise an error. Optional hardening H in Pa multiplies the sum of nonnegative plastic multipliers. Optional stiffness scales E by (p/reference)^exponent and by 1+(smallStrain−1)/(1+accumulatedShear/strainScale). Accumulated shear sums √2 times the deviatoric strain increment norm. Factors use the previous accepted state. This phenomenological law lacks cyclic memory, cap and separate loading surfaces.
* `cam_clay` uses effective p = tr σ/3, q² = 1.5 s:s and associated Modified Cam Clay f = q²/M² + p(p−pc). Supply modified natural-log indices λ* and κ* in lambda and kappa. The elastic predictor uses pₜ = p₀ exp(Δεᵥ/κ*) and shear modulus from previous p/κ* and ν. For a plastic step solve f=0 with q=qₜ/(1+6Gγ/M²) and κ* ln(pₜ/p) = γ(2p−pc) = (λ*−κ*) ln(pc/pc₀). The algorithmic effective-stress tangent uses implicit differentiation of these three equations. Residual limit 1e−9 is applied to the scaled system. Provide pc explicitly when vertical OCR does not give the appropriate isotropic intercept.

## Soft clay and drainage

`analysis=soft_column` uses downward depth z in metres and compression-positive settlement from a fixed base. Initial effective stress is stress + gradient × z (Pa). For absolute stage load Q and excess pressure u, σ′ = σ′₀ + Q − u. With pc initially OCR × σ′₀, incremental constrained strain is

    κ* ln(σ′/σ′old) + (λ*−κ*) ln max(1, σ′/pc) + μ* ln(1+Δt/(t₀+t)).

Update pc to the largest effective stress attained. Optional creep and creepTime specify μ* and t₀ in seconds. This simple secondary compression law starts at the calculation origin and continues on unloading. It is unsuitable for history-sensitive creep forecasts without validation.

Linear depth elements use lumped storage and backward Euler. Prescribe u = −vacuum at the top and an impermeable base. The residual equates nodal water release to Darcy outflow and optional radial drainage. Water unit weight is 9810 N/m³. For ideal full-depth drains on a square grid, D=2 spacing/√π, n=D/(2 radius), F=n² ln(n)/(n²−1)−(3n²−1)/(4n²). The Barron equal-strain exchange is 8 kh (u+vacuum)/(9810 D² F) per second. It is a radial closure with no smear or well resistance. Horizontal and vertical conductivities in m/s scale by (σ′old/σ′₀)^−kExponent, lagged one step. Harmonic averages give vertical edge conductivity. The tridiagonal Newton solve limits corrections to retain positive stress. Stopping uses the L1 water defect divided by the largest of flow, strain-volume norm and 1e−5 × thickness, below 1e−8. Drainage and imbalance are volumes per unit area per step in metres. Saturation, maintained suction and small displacements are assumptions. No unsaturated retention law is used here.

## Staged structural members

`analysis=member` takes E in Pa, A in m², I in m⁴, length in m and a uniform mesh. The stage specifies absolute point force in N at an existing mesh node (forceDepth defaults to zero), uniform load in N/m and excavation depth in m. Positive motion follows the point load axis, downward for piles and rightward for walls. Axial force is tension positive.

* Piles, anchors, geogrids, struts and interface strips use linear bars EA/L. Anchors and geogrids reject compression, struts reject tension. The interface is a scalar one-sided elastic foundation on an axial member. Gap permits closure and reopening. Frictional slip, scour and soil continuum displacement compatibility remain outside the model.
* Beam and plate use cubic Hermite Euler–Bernoulli bending EI over a line or an explicitly dimensioned strip. Plate action transverse to the strip, shear deformation, rebar design and buckling are excluded. Winkler stiffness soil in N/m² is multiplied by each remaining tributary length below excavation. Soil pressure and load histories must be prescribed. The tip can be fixed or have a translational spring in N/m.
* Supports are installed stress-free at the preceding displacement at their requested depth using element shape functions. A spring acts bilaterally. An anchor extending behind a wall or strut shortening in front resists positive incremental movement. Negative movement releases it. The tangent includes the corresponding rank-one stiffness. Forces in N and moments in N m come from element end actions, averaging adjacent ends at nodes. Peak moment is the maximum absolute nodal value. Refine around concentrated loads.
* A sparse active-set solve checks the free residual scaled by the load infinity norm with floor one, tolerance 1e−7. Global force and beam moment checks use 1e−6 relative tolerance with floor one. Mechanisms, disconnected contact and failed iteration reject the step.

## Independent checks and failed trials

The reproducible evidence is in [mechanics-verification.json](../reports/mechanics-verification.json). For a free-toe axial pile the independently integrated solution is P/(EA β tanh βL), β²=k/(EA). Relative head error fell from 0.00370 at 8 elements to 0.0000146 at 128. Against Terzaghi's Fourier series at dimensionless time 0.3 and infinitesimal loading, absolute consolidation-degree error fell from 0.00116 at 10 elements with 50 increments to 0.000258 at 80 with 400 increments. This is combined spatial and temporal refinement.

Perturbation of all six engineering components by ±1e−8 gave relative Frobenius tangent errors 1.48e−10 for the active Mohr–Coulomb case and 2.99e−10 for Cam Clay. Tests also compare cantilever deflections, reactions, triaxial stress ratios, isotropic compression slopes, unloading, direct shear cycles, prescribed pressure, contact release and cumulative water balance.

The first distributed-load assembly using implicit multidimensional scatter broadcasting produced nonfinite entries or a failed force balance. Explicit tiling and flattened scatter fixed the mixed-load cantilever regression. A near-drained oedometer test originally stalled with 1.28e−8 m water defect from subtracting nearly equal effective stresses. Solving directly for pressure relative to the drain retained gradient precision. Both cases reran at their original tolerances.

Background references include Roscoe and Burland (1968) for Cam Clay, Wood (1990) for critical-state paths, Barron (1948) for radial consolidation, Terzaghi (1943) for one-dimensional consolidation and Hetényi (1946) for beams on elastic foundations. These checks establish bounded numerical behaviour and provide no field or design approval.
