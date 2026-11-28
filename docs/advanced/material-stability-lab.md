# S6006 material and stability lab (experimental)

Open [standalone HTML](../../web/soil3d/stability-lab.html) in a browser. No external libraries. The new independent module is deliberately separate from the verified Tet10 elastic solver; it does not modify its constitutive model.

## Actual calculations
- Compression-positive principal stresses, isotropic elastic predictor, six oriented Mohr–Coulomb planes plus three tension cutoffs. Active-set return with a plastic potential using ψ, up to three active independent normals. Ambiguous or infeasible updates are rejected. Coaxial strain increments only; not general tensor rotation, global Newton iteration, consistent tangent or SSR. Default lab values are illustrative, not site material parameters.
- Simplified Bishop circular 2D search (per unit out-of-plane width), layers and midpoint slice integration with breaks at terrain, water and base-layer intersections. W uses total weights and uniform crest surcharge; prescribed internal head contributes u only in effective strength slices. River surface traction is included in vertical equilibrium and signed moment around the circle. Base normal is checked; negative normals and nonconvergent iterations are rejected. No tensile crack correction. Search over finite endpoints/sagitta grid with two local refinements; minimum of valid tested circles, not proof of global minimum. Recompute the same circle at twice nominal slice count.
- Bishop equation from vertical equilibrium (USACE Appendix F, equations F-4 to F-6; horizontal force equilibrium is not enforced): mα = cosα + sinα tanφ/F; F = sum[(c b + (W+Pv-u b)tanφ)/mα] / sum[(x-cx)(W+Pv)+(z-cy)Ph]/R, with denominator interpreted as total signed moment divided by R. Total stress slices set u=0 and φ=0. River pressure is inward normal traction. No seismic, seepage PDE, reinforcement, filter/toe geometry, or construction history. Source/assumption boundaries remain explicit.

## Sources
- S6006 calculation PDF page 16, drawing SD-02; values and provenance detailed in [parameters](parameters.md). All material interpretations, horizontal interfaces and internal heads are illustrative. The source reports a different water-level set on p16; reconcile before applying any results. Original Slope/W FS 3.378 / 2.588 / 2.164 are not reproduced.
- USACE EM 1110-2-1902, Appendix C and F: https://www.publications.usace.army.mil/Portals/76/Publications/EngineerManuals/EM_1110-2-1902.pdf
- Principal-space return mapping context: https://doi.org/10.1155/2020/8823988

## Numerical verification
The kernel was executed before commit in V8 with the following checks: elastic hydrostatic; Tresca return and isochoric plastic flow; nonassociated triaxial return, zero dilation; tension cutoff; associated dilation; Bishop phi=0 closed-form; nonpositive driving moment rejected; four default search cases and repeatability. Additional automated tests run in the existing Node test glob. Actual default search results (trial, not design validation):

| Scenario | Tested | Admissible | Minimum | Same-circle twice slices |
|---|---:|---:|---:|---:|
| high | 1650 | 1595 | 2.307107 | 2.307506 |
| survey | 1650 | 1566 | 1.949362 | 1.949597 |
| low | 1650 | 1491 | 1.824445 | 1.824578 |
| drawdown | 1650 | 1490 | 1.725661 | 1.725764 |

No PLAXIS run, no independent site model verification, no direct browser UI test in this turn. Do not interpret computed minima as global SSR or approval. The new feature is a review/learning module while the full nonlinear solver is still absent.

The automated regression suite additionally covers friction-only dry sliding, integrated external hydrostatic forces on the inclined face, elastic unloading, and parseability of the embedded JavaScript. A complete published multi-slice benchmark and UI smoke test remain pending.
