# Small-strain applicability and independent strength-limit gate

PR #36 established that algebraically accepted strength continuation states
can still be unsuitable for the small-strain formulation: a sealed-fluid
M=3 state had more than 3 m additional displacement. This gate does not
change the force, fluid, Mohr-Coulomb, material or loading equations.

For every accepted state evaluate G=grad_X u in each straight Tet10 element
both from the original stress-free reference and for u-u_safetyBase,
using original coordinates X for both. The latter is an increment gradient,
not a finite relative deformation map. Since G is affine and its Frobenius
norm is convex, the supremum over the straight element occurs at a vertex.
Also report sym(G), skew(G), the sampled quadratic Green-strain correction
(1/2 G^T G), the bound (1/2 ||G||_F^2), and determinant J of I+G at the
four vertices, four Gauss points and centroid. J positivity at the nine
samples alone is not proof of positivity everywhere. If the global
Frobenius gradient bound is less than one, I+tG cannot become singular
for t in [0,1], and J is positive throughout the straight reference element.
All quantities are diagnostics, not a finite-deformation solve.

Default warning ||G||_F > 0.02, default outside-screen ||G||_F > 0.05
or a nonpositive sampled J. These are explicit conservative research
screening choices, NOT a code requirement, calibrated allowable strain,
collapse threshold, or safety factor. The user can select different
thresholds in the library; CLI report/stop policy is selectable. In stop
mode stop after the first converged outside-screen state; retain its
numerical output and a separate last-within-screen state. Do not silently
discard equilibrium or mislabel it as solver failure. Report mode preserves
the full research numerical path, marking outside states. The first exit
is recorded permanently; later states do not retroactively erase it.
Numerical convergence and physical applicability are separate fields.
No design FS, validated failure mechanism or material calibration.

Independent benchmark: a unit cube with traction-free lateral directions,
symmetry-compatible rollers on x=0, y=0, z=0, uniform compressive top
traction P=12.5 kPa, c=10 kPa, phi=psi=0, ft=0 and frozen zero pressure.
The continuum Tresca limit under strength scaling is M=2c/P=1.6:
uniform uniaxial stress is admissible below the limit, and the virtual work
of affine x and y stretches forces average sigma_xx=0, sigma_yy=-P.
Pointwise Tresca implies sigma_xx-sigma_yy<=2c/M, hence any equilibrium
requires P<=2c/M. This checks a known static strength limit, not merely
an FEM manufactured stress. The test independently integrates the exact
top quadratic-face traction; checks elastic displacements and stresses
then tests reduction with increment 0.1 and minimum 0.025. No analogous
analytical certificate exists for the S6006 slope.

CI repeats the earlier study with the default stop policy; additional
explicit report-policy cases preserve the PR36 extended numerical
paths. Inspect JSON/kinematics CSV and compare common multipliers.
Do not conflate the screen limit or numerical interval with FS.
