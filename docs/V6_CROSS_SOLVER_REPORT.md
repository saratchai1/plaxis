# Independent numerical comparisons, Round 19

**PARTIAL**. Eleven synthetic FE fixtures were run at three levels against scikit-fem 11.0.0. One additional dry slope check concerns limit equilibrium. No field data, public benchmark grades or commercial results enter these comparisons.

## Reproduction

From the repository root after setup, run the following with the project Python environment activated.

```sh
OPENBLAS_NUM_THREADS=1 python -m crossv6.compare
python -m unittest discover -s crossv6 -p 'test_*.py' -v
node --test crossv6/test_tellus.mjs
```

The first command writes `runs/crossv6.json`. The [recorded summary](../reports/crossv6.json) includes hashes of models and scripts, dependency versions, elements, reference degrees of freedom, matched step counts, final absolute error, maximum normalized difference and timings in seconds ordered GeoFlow then reference. The regression executes every level again. Regenerate a model with `dict(crossv6.problems.problems(n))[name]` for n = 8, 16, 32. Coordinates are local metres with y positive up. SI forces, pressures, time and mass are N, Pa, s and kg. The strip and pile conventions are rightward and downward positive respectively.

GeoFlow calls `general.solve`. The [independent solver](../crossv6/reference.py) does not import any GeoFlow functions. It assembles separate variational forms on independent meshes using scikit-fem (BSD-3-Clause). Both paths use SciPy numerical algebra, which remains a shared dependency. OpenSeesPy would add a separate structural backend and native binary licensing considerations. FEniCSx would add PETSc and MPI packaging. Neither was required for this CPU-scale comparison or executed here.

## Numerical evidence

Values are at the final matched state of the finest level. The difference column uses max |u−uᵣ| / max |uᵣ| over *all* matched states for the indicated observation. The synthetic regression gates are 0.5% for the finest FE history and 10⁻⁷ for the respective system checks. They have no bearing on official benchmark scoring or field acceptance.

|Synthetic case and scalar|GeoFlow|scikit-fem|Max difference %|
|---|---:|---:|---:|
|Strip foundation, centre uy (mm)|−6.018303|−6.020692|0.03967|
|Stepped embankment pressure, centre uy (mm)|−5.443715|−5.443994|0.00513|
|Slope gravity, mid-surface uy (mm)|−2.420901|−2.420857|0.00181|
|3D confined patch, top uy (mm)|−8.574364|−8.574364|<10⁻⁹|
|Consolidation, top uy (mm)|−6.498743|−6.498499|0.06723|
|Dynamic body acceleration, top uy (mm)|−0.128001|−0.127999|0.00315|
|Steady groundwater, pressure potential (Pa)|24525|24525|<10⁻⁹|
|Sudden drawdown, pressure potential (Pa)|36108.77|36114.01|0.15776|
|Pile, axial head (mm)|4.530952|4.530958|0.000147|
|Retaining strip, wall top (mm)|7.926905|7.933420|0.08212|
|Two-stage excavation, wall top (mm)|7.280090|7.282269|0.02992|

- Foundation, idealized embankment and dry slope use plane strain Q4 versus vector P2 triangles. The 3D box compares H8 to linear tetrahedra under uniform loading. Normal rollers eliminate rigid motion. These verify displacements for finite domains rather than stress singularities or failure.
- For the confined consolidation column, symmetry gives C = λ + 2μ and axial strain (−q + αp)/C for positive compressive load q. Independent P2 pressure FE uses storage S + α²/C and initial pressure αq/(CS + α²). Integrating axial strain gives the top movement. GeoFlow uses the stabilized two-field system. Both use backward Euler with the same increments. The horizontal groundwater column independently uses P2 diffusion with conductivity divided by 9810 N/m³. The synthetic 12-hour boundary step does not represent S6006. Spatial and temporal refinements here vary together.
- The reference for constant body acceleration solves the P2 constrained column generalized K,M eigenproblem and advances the modes in continuous time. GeoFlow uses 2D consistent mass and Newmark. The reference residual concerns eigenpairs. This test does not cover damping or base motion.
- Piles use an axial bar. Wall strips use Euler–Bernoulli bending. The independent P2 bar and Hermite beam integrate the continuous Winkler foundation while GeoFlow uses nodal tributary springs. Removing the upper springs and installing a bilateral restraint at the preceding displacement idealizes excavation. Neither calculation resolves excavated soil yielding or structural contact.
- For a separate dry 5 m high 2H:1V slope, the prescribed circle from (0,0) to (16,5) with 2 m sag uses γ = 18 kN/m³, φ = 30° and c = 0. GeoFlow simplified Bishop with 256 slices gave 1.961525287. Independent continuous torque quadrature and Brent root solving gave 1.961525386. The relative difference is 5.02×10⁻⁸, within 10⁻⁴ for this comparison. This checks a single surface. It establishes neither a critical mechanism nor independent FEM strength reduction.

## Failure record and pending checks

Initial vector probes in scikit-fem 11 raised an inconsistent index/data length error. Splitting the solved vector field before interpolating its vertical component removed that failure. The initial 16³ trial exceeded the 3000-cell 3D solver guard. The recorded 3D levels use 2³, 4³ and 8³ cells within the unchanged limit. A trial cohesive, unloaded-crest Bishop surface returned tensile base normals for sag 1, 2 and 3 m. No safety factor was accepted for those trials. The recorded separate dry cohesionless regression applies to frictional material only.

See the [licensed workstation package](../crossv6/workstation/README.md) for PLAXIS input generation, phase tracking, extraction, numerical differences and Tellus3D discovery. The Python and MCP contract fixtures exercise interface behavior. Native vendor execution, PowerShell execution, Tellus3D schema mapping, nonlinear collapse comparisons and commercial validation are pending.
