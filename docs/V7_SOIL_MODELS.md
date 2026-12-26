# Round 31 · Drained effective stress soil models

This research implementation adds two explicit analyses to the SI solver. The existing plasticity and strength_reduction analyses retain their associated Drucker–Prager law. Neither new analysis computes a safety factor. The strip example is an imposed pressure patch, without an interacting footing or interface elements. The results do not qualify a site or reproduce a commercial implementation.

## Run

Use the repository environment with NumPy and SciPy. Set OPENBLAS_NUM_THREADS=1 and OMP_NUM_THREADS=1 for reproducible local timings.

~~~sh
python -m general < examples/v7-mohr_coulomb.json > mc-result.json
python -m general < examples/v7-hardening_soil.json > hs-result.json
python -m general < examples/v7-hs-point.json > cell-result.json
python -m unittest crossv6.test_soil31
npm run verify:soil31
python scripts/soil31-browser.py
~~~

The verification command generates runs/soil31.json and runs/soil31.html. The latter is self-contained and includes a load-step slider, three cell pressures and CSV export. The last command requires Playwright and chromium on PATH.

## Conventions

Use m, N, s, kg, Pa and degrees. FEM uses tension-positive stress and strain with Voigt order xx, yy, zz, xy, yz, xz, engineering shear strain and physical shear stress. The material-point interface and constitutive integration use compression positive. FEM signs are converted on entry and exit. The axisymmetric model takes x radial and y axial. Uniform isotropic initialPressure is a balanced effective confinement at zero incremental displacement. Reactions, external loads and displacement increments are relative to that state. Reported stresses include the confinement. Multiple materials may share the same confinement and law. No gravity spin-up is inferred.

Choose analysis mohr_coulomb or hardening_soil with plane_strain, axisymmetric or 3d. The usual supports, traction, nodal forces, density-based gravity and staged ramps apply. The same support degrees of freedom must remain constrained. Plane stress, strength reduction for these laws, hydraulic coupling, rate effects and finite rotations are outside this implementation.

| FEM property | Meaning |
|---|---|
| c, phi, psi | Effective cohesion in Pa, friction angle, dilation angle. Default psi = 0. Require 0 ≤ psi ≤ phi ≤ 80°, nonnegative c and positive strength. HS requires phi ≥ 1°. |
| nu, rho | Poisson ratio in [0, 0.49], unloading value for HS. Optional mass density required for gravity. |
| initialPressure | Uniform confinement in Pa, default 0. HS requires positive confinement shifted by c cot(phi). |
| E | Mohr-Coulomb elastic Young modulus in Pa. |
| E50Ref, EurRef, EoedRef | HS secant modulus at half failure, unloading/reloading modulus and constrained primary tangent at the respective reference paths, in Pa. |
| pRef, m, Rf | HS reference pressure (default 100000 Pa), stiffness exponent in [0, 1], failure ratio in [0.01, 0.999] (default 0.9). |
| K0nc, pc | Normally consolidated lateral ratio (default 1 − sin(phi)) and initial equivalent cap radius in Pa. Supply pc explicitly. It must contain the initial stress. |

For analysis material_point, kind hardening_soil uses vertical effective stress, K0 and cohesion in place of initialPressure and c. The initial shear history is the minimum consistent with the initial principal stress spread. The point interface retains its existing cell, strain and drainage conventions, including prescribed pressure and local undrained constraints. The independent reference curves here are drained. FEM results include shearHistory, plasticStrain, constitutiveResidual and initialPressure. HS also reports capPressure and capVolumetricStrain. Histories are volume averages over quadrature points, with a maximum local residual for the stage. The MC history is the accumulated facet multiplier. The HS history is a shear strain. Their numerical values are not directly comparable.

## Constitutive specification

The reference hyperbola, stress-dependent stiffness and mobilized dilation follow the framework in the [Material Models Manual, chapter 5](https://www.civil.iitb.ac.in/~ajuneja/Plaxis%20program/Version%208%20Introductory/Manuals/English/V84-4_MaterialModels.pdf#page=49). The cap shape, calibration and integration below specify the GeoFlow variant.

**Mohr-Coulomb.** In ordered compression-positive principal stresses s1 ≥ s2 ≥ s3 enforce (1−sin φ)s1 − (1+sin φ)s3 ≤ 2c cos φ. The existing point return enumerates the six permutations and independent active subsets of up to three facets. Replace φ by ψ in the plastic flow gradient. The solver rejects inconsistent or singular returns, including unsupported tensile apex states. No separate fracture law is applied.

**Hardening Soil shear.** Write a = c cot φ, w = ((s3+a)/(pRef+a))^m, q = s1−s3, qf = 2(s3+a)sin φ/(1−sin φ). Use Ei = 2 E50Ref w/(2−Rf) and Eur = EurRef w, with Eur > Ei. Elastic increments freeze Eur at the preceding committed minor stress. The shear boundary at the updated stress inverts

    gamma = 2 q [1/(Ei (1−Rf q/qf)) − 1/Eur]

up to qf. Use the nonnegative quadratic root. The sum of shear multipliers advances gamma. In the principal frame, flow per unit gamma is half of (1−sin ψm, 0, −1−sin ψm), shared between the adjacent faces at a repeated extreme. The mobilized sine is q/(s1+s3+2a). Dilation is zero below 0.75 sin φ and otherwise follows the bounded Rowe relation using the critical-state angle inferred from φ and ψ. Nonzero dilation changes the axial strain curve. The hyperbolic check uses ψ = 0 with no active cap.

**Compression cap.** With mean pressure p and von Mises equivalent stress Q, use radius sqrt(p² + Q²/α²) ≤ pc. The associated cap flow per unit cap compression is I/3 + 1.5 dev(s)/(α² p). The model uses an invariant circular deviatoric cap section. Define pcRef at stresses (pRef, K0nc pRef, K0nc pRef). The integrated law is dpc/dv = H (pc/pcRef)^m for cumulative cap compression v, with an exponential limit for m = 1. Calibrate α and H by subtracting the elastic and shear contributions from the target axial and zero lateral strain rates along that reference stress ray. For remaining axial and lateral rates A and L per Pa, V = A+2L, k = K0nc and b = (1+2k)/3, use α² = 1.5(1−k)V/[b(A−L)] and H = pcRef/(pRef V). Reject nonpositive V, A ≤ L or a reference ray beyond failure. This matches a local reference tangent, without imposing a measured compression curve elsewhere.

**Integration.** Check elastic, cap-only, shear-only and coupled returns. Solve scaled principal-stress and consistency equations and check finite values, ordered stresses, multiplier signs, inactive surfaces, shifted confinement and normalized error ≤ 1e−9. The tangent uses implicit differentiation of each active branch plus spectral rotation. At branch changes or coincident surfaces a classical two-sided derivative need not exist. The global solver uses the nonsymmetric tangent and backtracking with relative force tolerance 1e−8. Each trial reads committed stress, plastic strain and histories. Only an equilibrated increment commits. A rejected model returns an error. Reduce the increment if needed and inspect the material domain before retrying.

## Verification results

The axisymmetric cells use effective confinement of 50, 100 and 200 kPa, φ = 30°, c = 5 kPa and 36 increments to 1.2% axial compression. Compare both lateral stresses and the axial increment with independent closed-form constant-cell predictions. Maximum absolute errors were below 0.005 Pa across 216 states. A reference one-dimensional strain perturbation recovered Eoed = 25.000009 MPa and K0 = 0.49999996. Additional tests exercise plastic dilation, reversal in H8, unloading slope, cap expansion, combined returns, tangent differences away from switches, invalid data and discarded trials.

The separate Q4 strip has a 4 m by 2 m section with 6 by 3 elements, a central loaded width of 4/3 m, roller boundaries and 50 kPa initial confinement. Both models use ψ = 5°, ν = 0.2, c = 5 kPa and φ = 30°. MC uses E = 90 MPa. HS uses E50Ref = 30 MPa, EoedRef = 25 MPa, EurRef = 90 MPa, pc = 140 kPa, m = 0.5 and Rf = 0.9.

| Centre settlement (mm) | First 240 kPa | Partial unload to 60 kPa | Reload to 240 kPa |
|---|---:|---:|---:|
| Mohr-Coulomb | 3.74539 | 1.03307 | 3.74539 |
| Hardening Soil | 9.40628 | 6.62046 | 9.48833 |

The HS maximum endpoint change from 10 to 20 increments per stage was 1.006%. At 20 to 40 it fell to 0.507% (MC 0.00388%). The strip test checks vertical reaction balance to 0.1 N per metre and requires a nonzero plastic shear history. Settlement at 60 kPa includes the remaining load. These comparisons measure time-step sensitivity on one fixed synthetic mesh. They do not establish spatial convergence, in-situ parameters, field accuracy or equivalence to proprietary software.
