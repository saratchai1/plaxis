# Independent numerical and integrity review

Scope is the GeoFlow Python development adapter and benchmark coordinator. This review used public problem statements, permitted input profiles, implementation code and classical engineering solutions. No benchmark answer keys or reference files were consulted. The checks below do not invoke benchmark grading. They verify specific outputs under the stated reductions. They do not establish validation against measured field data or approve any design.

## Independent checks

Largest absolute relative difference in percent over the requested quantities. Level 2 is the submitted refinement used by the adapter. Mesh spacing, domain extent and integration step can change together. This limits interpretation of each trend.

| Case | Independent reference | Level 1 | Level 2 |
| --- | --- | ---: | ---: |
| Flexible strip, three centreline stresses | Integrated half-space strip stress | 0.54953 | 0.28540 |
| Smooth circular plate settlement | Flat punch compliance | 1.49345 | 0.60514 |
| Circular tunnel discharge | Bipolar coordinates, constant-head plane | 0.51348 | 0.09800 |
| Rigid base, three harmonic frequencies | Complex wave speed with stiffness-proportional damping | 0.07918 | 0.05611 |
| Compliant base, two harmonic frequencies | Elastic half-space impedance transfer | 0.06013 | 0.01700 |
| Translating wall, active and passive | Rankine smooth wall | 0.000125 | 0.000245 |
| Smooth strip capacity | Prandtl weightless undrained solution | 5.44151 | 2.28914 |

The wall comparison becomes slightly worse on refinement, even at small absolute errors. No extrapolated value is used. The footing shows material discretization error. Mesh and domain studies are still needed before interpreting a capacity.

### Reproduce

Install `numerical/requirements.txt` and use the following from the repository root. This is an independent verification script. Keep it outside any solver image or blind task context.

```sh
cd numerical
OPENBLAS_NUM_THREADS=1 python - <<'PY'
import numpy as np
import core, elastic, flow, waves, footings
z = np.array([1., 2., 4.])
w = 2*np.pi*np.array([1., 2.5, 4.])
a = 2*np.pi*np.array([1.25, 2.5])*20/200
s = np.sin(np.pi/6)
cases = [
    (elastic.analyse, "strip-load-stress",
     200/np.pi*(np.arctan(1/z)+z/(1+z*z)), ()),
    (elastic.analyse, "rigid-circular-footing-settlement",
     1000*np.pi*(1-.3**2)*100/(2*20000), ()),
    (flow.analyse, "tunnel-inflow", 2*np.pi*1e-6*20/np.arccosh(20/3), ()),
    (waves.analyse, "soil-column-amplification",
     1/abs(np.cos(w*20/200/np.sqrt(1+1j*w*.010610))), (None,)),
    (waves.analyse, "elastic-bedrock-amplification",
     1/abs(np.cos(a)+1j*.16*np.sin(a)), (None,)),
    (footings.analyse, "rankine-wall",
     .5*18*5**2*np.array([(1-s)/(1+s), (1+s)/(1-s)]), ()),
    (footings.analyse, "prandtl-strip-footing", 50*(np.pi+2), ())]
for solver, task, reference, args in cases:
    for level in [1, 2]:
        trace = {}
        fe = np.array(solver(task, level, trace, *args))
        print(task, level, float(np.max(abs(fe/reference-1))*100), trace['dofs'])
K, _ = core.line(np.array([0., 1., 2.]), 1.)
np.testing.assert_allclose(core.solve(K, np.zeros(3), {}, [2,0], [7.,3.]), [3.,5.,7.])
PY
```

## Review findings

- Prescribed displacements in the original Python sparse solve were assigned through a sorted mask. Unsorted DOF/value pairs could be permuted silently. The corrected solver preserves pair order and rejects invalid or duplicate indices. The last line above independently verifies this on a linear patch.
- Kirsch modal residuals previously retained only the last solve. The corrected trace takes the maximum. The explicit Rayleigh receiver times now record the advanced step, with a sampled residual check. The common arrival time correction cancels in the computed velocity difference.
- Linear elastic tensor-product assembly integrates derivatives using Gauss quadrature and includes axisymmetric hoop terms. Axis stresses are recovered by differencing, so their error can exceed the equilibrium residual. The prescribed-head discharge check for the dam solves a depth-integrated Dupuit approximation. It does not resolve the height of the seepage face.
- The condensed Biot columns retain Darcy stiffness and a discrete mechanical storage operator. The Mandel reduction uses lateral variation and a common platen strain. This is narrower than general plane-strain consolidation. Repeat spatial, temporal and boundary refinements independently to isolate each source of error.
- Small-strain principal-stress return and homogeneous axisymmetric triaxial models are specialized to monotone paths. The radial shell checks include yielding and force equilibrium. Neither establishes cyclic unloading performance. Infinite-slope reduction uses linear periodic stresses and a zero-dilation limiting state. It does not track a complete nonlinear strength-reduction path.
- The mixed triangular footing analysis maximizes admissible contact loading with nodal equilibrium and conic yield constraints. The stress field can jump between cells, so the result is an estimate without a rigorous static lower-bound guarantee. Associated limit analysis omits elastic approach, K0 initialization and load-displacement history. A successful capacity score cannot verify these parts of a staged experiment.
- Dynamic models use either modal analysis, average-acceleration Newmark or explicit central differences. Residual checks are sampled for time histories. The steady harmonic checks above use frequency-domain references solely for verification. The field record calculation uses the supplied motion at depth as a prescribed within motion.
- The adapter's convergence flag records discrete solver completion with task-specific checks. Neither small equilibrium residuals nor agreement between two refinements proves physical validity. Review the recorded differences, contact assumptions and failure indicators separately.

### Additional T6 patch

For the dry Griffiths and Lane reduction, an affine displacement patch reproduced compression-positive engineering strain within 3.75 × 10⁻¹⁶. The 300 m² section carried 6,000 kN per metre out of plane at 20 kN/m³. The check below also reproduces a maximum active yield residual below 4 × 10⁻¹³ kPa on a deterministic set of 10,000 trial states. This exercises local algebra. Global loss of Newton convergence can result from ill conditioning or localization, so the last equilibrated reduction factor remains a numerical bracket.

```python
# Run in numerical/
import numpy as np
import slope
nodes, cells = slope.mesh(4, 4)
B, w, F, free = slope.system(nodes, cells, 20.)
disp = nodes @ np.array([[.03,.02],[.04,-.05]])
strain = (B @ disp.ravel()).reshape(-1,3)
print(abs(strain - [-.03,.05,-.06]).max(), F.sum())
trial = np.random.default_rng(43).uniform(-100., 500., (10000,4))
angle = np.radians(20.)
t, active, apex = slope.mc(trial, 10., angle)
p = .5*(t[:,0]+t[:,1])
r = np.hypot(t[:,2], .5*(t[:,0]-t[:,1]))
top, low = np.maximum(p+r,t[:,3]), np.minimum(p-r,t[:,3])
f = (1-np.sin(angle))*top - (1+np.sin(angle))*low - 20*np.cos(angle)
print(abs(f[active]).max())
```

## Field cases

The excavation idealizes the wall as a beam supported by bilateral, pressure-dependent springs. Slab activation carries the cast position. Three-dimensional corner and nonlinear soil effects remain unresolved. Vacuum preloading uses lagged logarithmic compressibility and equivalent radial drainage. The public statement describes a well radius while the file names the field `dw`. The diameter interpretation is the baseline. The radius sensitivity run changed predicted settlement at 0, 3 and 6 m by +0.424%, +0.574% and +0.736%, respectively, at level 2. Muar uses a stabilized plane-strain Biot solve with trial slip arcs. A deficit in the arc moment balance estimates a failure bracket. The constitutive model does not reproduce post-collapse response. The original mixed residual used one denominator across incompatible units. The revised check uses force and fluid blocks separately. The level 2 rerun gave respective maxima of 5.95 × 10⁻¹⁵ and 3.49 × 10⁻¹¹. These are scaled equation residuals. Remaining physical checks include global water balance, storage and field comparison.

To reproduce, call `field.analyse(slug, 2, trace, data)` from the numerical directory with an empty dictionary and a Path to the public `tasks/<slug>/environment/data` at the pinned commit. Use `embankment-muar` for `forceError` and `fluidError`. Use `vacuum-pvd-sbia` and compare `trace["ifDwWereRadiusSettlement_m"]` to the three returned settlements by dividing changes by the baseline.

## Isolation and scoring

The solver selects task-specific models by slug and checks public asset hashes. It uses prescribed parameters transcribed from pinned statements. This is development integration and presupposes knowledge of problem definitions. The development path shares host filesystem access. It cannot demonstrate blind agent performance.

For isolated trials, review the image contents, permissions, storage quotas and immutable digest. The runtime limits one container to a read-only public input mount, a new output mount and ephemeral scratch, with networking disabled. Public wall-clock budgets vary from 30 to 240 minutes. The corrected runner applies each task limit and any shorter operator cap. The coordinator independently stages grading after solver exit. The harness rejects linked and oversized submissions, malformed dimensions, unmatched solver identity and unconverged attempts. Missing tasks remain visible. Host package versions, actual image layers and model identity still need independent checks. Numerical comparisons must stay separate from provider comparisons and published leaderboard results.
