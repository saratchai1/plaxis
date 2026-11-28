# S6006 — Tet10 mesh refinement study

## Finding

The default quadratic model was solved at coarse, standard and fine resolution with all six phases. Between standard and fine, the nonzero phases' maximum **nodal** displacement magnitudes change by approximately **0.001%–0.989%** in absolute relative terms. At a fixed physical crest probe, vector differences are approximately **0.385%–2.590%**.

This is evidence of discretization sensitivity. No project-specific acceptance tolerance was supplied, and the three meshes do not establish a continuum error bound or certified mesh convergence. The linear solver residuals below `1e-8` establish algebraic solution accuracy for each discrete system; they do not establish project accuracy or equivalence to a commercial solver.

## Reproduce

From the repository root:

```sh
node scripts/mesh-study.mjs
```

The script writes `dist/S6006-Mesh-Study.json`, including the complete input project, per-mesh SHA-256 input fingerprints, runtime observations, probe coordinates, phase displacements, residuals, maximum locations and comparison formulas. It uses the current `createAdvancedProject()` default and retains every physical input while changing only `analysis.mesh`.

The recorded run uses engine `0.4.0`, `elementType: tet10`, the four assumed horizontal layers, the recorded material presets, surcharge **9.80665 kPa** on a **6 × 8 m** finite patch, and a bare-bank common reference. These material assignments and layer elevations remain trial assumptions documented in the material register. This study does not validate them.

## Meshes and algebraic checks

| Mesh | Nodes including midsides | Tet10 elements | Maximum relative residual, reference and all phases | Observed runtime |
| --- | ---: | ---: | ---: | ---: |
| Coarse | 2,682 | 1,572 | 9.997 × 10⁻⁹ | 2.03 s |
| Standard | 6,622 | 4,125 | 9.910 × 10⁻⁹ | 4.49 s |
| Fine | 13,546 | 8,730 | 9.949 × 10⁻⁹ | 12.57 s |

Times are observations from one Node run in the test environment, not a hardware performance guarantee. Every layer interface remains a conforming element boundary. The domain, supports, loads, water heads and materials are identical across the three meshes.

## Maximum nodal displacement magnitude

All entries are **mm** and are differences from the common bare-bank reference calculated on the corresponding mesh. Each maximum is taken over all corner and midside nodes. It is not a mathematical optimization of the continuous quadratic field inside every element. Maximum locations can change between meshes and are recorded in the JSON.

| Phase | Coarse | Standard | Fine | Standard → fine change |
| --- | ---: | ---: | ---: | ---: |
| Initial | 0 | 0 | 0 | Not defined at zero |
| Revetment | 5.582076 | 5.464946 | 5.459080 | −0.1073% |
| Service | 5.614137 | 5.545192 | 5.551242 | +0.1091% |
| High water | 6.420208 | 6.251171 | 6.189356 | −0.9889% |
| Low water | 19.623130 | 19.617605 | 19.603573 | −0.0715% |
| External drawdown | 11.188742 | 11.186652 | 11.186514 | −0.0012% |

These are responses of the assumed elastic model, not measured or calibrated settlement predictions for S6006.

## Fixed physical probe

The probe is at the centre of the surcharge patch on the crest:

\[
(x,y,z)=(37.5,101.0,10.0)\;\mathrm{m}.
\]

The script locates the point by the corner tetrahedron's barycentric coordinates and evaluates **all ten quadratic shape functions** there. It never snaps the point to the nearest mesh node. If the point lies on a shared face or edge, independently evaluated interpolation values must agree within `1e-5 mm`; disagreement stops the study. This avoids comparing different physical points as the mesh changes.

| Phase | Coarse probe \|Δu\|, mm | Standard, mm | Fine, mm | Magnitude change, standard → fine | Vector change, standard → fine |
| --- | ---: | ---: | ---: | ---: | ---: |
| Initial | 0 | 0 | 0 | N/A | N/A |
| Revetment | 0.719489 | 0.718412 | 0.706815 | −1.6143% | 1.7072% |
| Service | 3.488625 | 3.439641 | 3.499987 | +1.7544% | 2.1231% |
| High water | 2.776358 | 2.807231 | 2.740366 | −2.3819% | 2.4514% |
| Low water | 17.582550 | 17.550586 | 17.611183 | +0.3453% | 0.3848% |
| External drawdown | 2.530232 | 2.572359 | 2.510399 | −2.4087% | 2.5897% |

Signed scalar change is `100 × (fine − standard) / |standard|`. Vector change is `100 × ||u_fine − u_standard|| / ||u_standard||`; it captures a direction change as well as a magnitude change. The JSON records the full three-component probe vectors. A zero denominator returns `null`, not an invented percentage.

The service vector difference is **0.0730 mm** and the drawdown vector difference **0.0666 mm** between standard and fine at this probe. Whether those changes are acceptable depends on the engineering quantity and tolerance being assessed; the program does not choose one implicitly.

## Interpretation and remaining work

The maximum nodal displacement alone gives an incomplete picture. The physical probe is more sensitive than the maxima in several phases. Some sequences are non-monotonic; the study therefore makes no Richardson extrapolation or assumed convergence-order estimate.

No boundary-distance sensitivity, nonlinear-material comparison or field calibration was performed in this study. Stress peaks at corners, contact boundaries and local strength-ratio maxima are deliberately not used as convergence criteria. The model has no constitutive plasticity, pore-pressure generation, transient flow or strength-reduction FS.

The earlier Tet4 path remains available for explicit comparison, but its output must not be substituted into this quadratic table. The current default uses genuine ten-node quadratic displacement elements and four integration points. Matching an element family is only one part of matching another program: a native PLAXIS comparison still requires the same geometry, soil laws, drainage basis, initial stress, loads, stages, supports, mesh criteria and sampled outputs, followed by a real run in that program. No native PLAXIS result was used here.

See [solver formulation and verification](solver.md) for equations, load integration, integration-point output and independent analytic checks.
