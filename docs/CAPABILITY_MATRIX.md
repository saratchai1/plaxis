# Capability matrix at Round 01

This is an audit snapshot of the PR #60 baseline and the input guards added in Round 01. Verification applies only within the indicated test envelope. Consult [audit](CODE_AUDIT.md) and [results](BASELINE_RESULTS.md) for methods and caveats. Tests listed by stem live in `tests/soil3d/*.test.mjs`.

| Scope | Classification | Evidence and boundary |
|---|---|---|
| Affine Tet4 and straight Tet10 elasticity | VERIFIED | fem, tet10, advanced-fem, independent and SciPy reassembly of the same mesh, restraints and RHS |
| Clipped weight, hydrostatic pressure and crest load | PARTIALLY_VERIFIED | tet10-loads, advanced-fem. SciPy comparison shares the assembled load |
| Layered S6006 trial geometry | PARTIALLY_VERIFIED | advanced-project, advanced-report. Geometry, computed displacements and stress checks do not verify geological interpretation |
| 1D consolidation and mixed 3D confined column | VERIFIED | consolidation-column and biot-tet10-column. Independent analytical profile and conservation at sampled times |
| Sparse saturated Tet10/Tet4 | PARTIALLY_VERIFIED | sparse-biot. Dense column parity, anisotropic head and manufactured heterogeneous affine fields |
| Richards seepage, one-way drawdown | PARTIALLY_VERIFIED | seepage, drawdown-handoff. Check retention and drainage assumptions separately |
| Seepage-face and unsaturated two-way coupling | EXPERIMENTAL | biot-seepage-face, unsaturated-biot. Equivalent-pressure closure and conductivity regularization |
| K0 and OCR seed | PARTIALLY_VERIFIED | geostatic-k0. Layer overburden and equilibration, assumed OCR |
| Spectral Mohr–Coulomb and nonlinear Tet10 | PARTIALLY_VERIFIED | nonlinear, plastic-tangent. Limited prescribed paths and adaptive increments |
| Coupled plasticity and strength continuation | EXPERIMENTAL | coupled-plastic, coupled-safety, safety-kinematics, safety-localization. No certified failure multiplier |
| Shear/cap hardening, pressure scaling, tension and apex | EXPERIMENTAL | hs-lab, double-hardening-point, double-hardening-fem, elliptic-cap, hs-target-calibration, hs-pressure-hardening, no-tension, cohesionless. Restricted loading paths |
| Spencer and Bishop circular stability | PARTIALLY_VERIFIED | stability-lab and riverbank-design-review. Two-slice equilibrium, same-circle comparison and finite search |
| Filter, revetment and structural review | PARTIALLY_VERIFIED | review-calcs, review-integration, riverbank-design-review. Missing input gates retained |
| Day 1–30 saved-state and interpolated display logic | VERIFIED | output3d, output3d-motion, output3d-player and output3d-timeline regression fixtures |
| Full daily field history and real-user graphical playback | IMPLEMENTED_UNVERIFIED | Daily schedule and viewer present. Playback tests alone cannot prove a complete daily solve or browser rendering |
| Commercial solver parity and measured site validation | BLOCKED | Requires independent authorized results, instrument records and parameter provenance |
| Generic finite-strain, structural interface and dynamic FE solvers | NOT_IMPLEMENTED | No production implementation in this baseline |
| MCP, blind grading and multilingual job controller | NOT_IMPLEMENTED | Separate development rounds |

VERIFIED means reproduced within the specified numerical or software test. PARTIALLY_VERIFIED indicates incomplete coverage. EXPERIMENTAL indicates a research formulation with limited applicability. IMPLEMENTED_UNVERIFIED denotes a present path without sufficient execution evidence. BLOCKED indicates required external evidence or access is absent. NOT_IMPLEMENTED denotes no matching baseline path. No classification implies professional approval.
