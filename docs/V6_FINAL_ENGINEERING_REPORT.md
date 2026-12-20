# GeoFlow AI 6.0.0-rc.1 · engineering release assessment

**PARTIAL · internal research preview.** [Cumulative review](https://github.com/saratchai1/plaxis/pull/62) targets feature/geoflow-ai-v5. Base ebf61dcdfea8dc2ae34c4bef0207790899b35da0 was verified against the remote head. The earlier PR remained unmerged. Version labels are development milestones. No deployment, engineering certification or field acceptance is associated with this version.

|Round|Classification|Evidence and release boundary|
|---|---|---|
|13|COMPLETE_VERIFIED|[Numerical audit](INDEPENDENT_ENGINEERING_AUDIT.md), [54 + 80 classifications](BENCHMARK_INTEGRITY_AUDIT.md), clean reproduction of all 424 baseline tests. Fixed survey-offset sensitivity in the Tet10 midpoint check. This audit cannot prove all paths correct.|
|14|PARTIAL|[General SI solver](GENERAL_FEM.md) and [contract](../general/contract.md). Arbitrary remeshing, broad stress-history transfer and full nonlinear coupling remain limited.|
|15|PARTIAL|[Advanced mechanics](ADVANCED_MODELS.md), [unsaturated line flow](UNSATURATED.md), [field diagnosis](FIELD_DIAGNOSIS.md). Material tests and reduced members cannot establish a 3D site law.|
|16|PARTIAL|[MCP coverage](V6_MCP_AUDIT.md). 78 positive and negative tool paths. Scoped Thai and English grammar and imports. Live model-provider reasoning remains unverified.|
|17|PARTIAL|[S6006 study](V6_S6006_REPORT.md). 28 perturbations and six histories. Geometry, datum, monitoring and acceptance criteria unresolved.|
|18|PARTIAL|[Two public development runs](V6_BENCHMARK_REPORT.md) and [six isolated synthetic trials](V6_BLIND_AGENT_REPORT.md). No live autonomous AI grades.|
|19|PARTIAL|[Independent comparisons](V6_CROSS_SOLVER_REPORT.md) passed. Workstation contracts tested. Vendor execution and broad nonlinear validation pending.|
|20|PARTIAL|[Five editable projects, exports and browser evidence](V6_BROWSER.md). Existing advanced studios retain original interfaces and units. Full unrestricted editing and multi-user release controls remain future work.|

## Numerical verification

The direct JSON engine accepts model properties rather than benchmark identifiers. It supports 2D plane strain, plane stress, axisymmetry, H8 3D, graded axes, explicit cells and tied elastic displacements, sparse linear equilibrium, Darcy flow, stabilized saturated Biot problems, dynamics and restricted associated plasticity. The mixed Tet10/Tet4 bank remains an independently versioned research solver. Always review the native coordinate, unit and stress convention. Do not directly combine compression-positive specimen outputs with tension-positive continuum components.

Independent checks included the following.

* Fresh Tet4/Tet10 reference runs on four 3D meshes gave maximum displacement differences below 5.62 × 10⁻¹⁰ m. The largest stress discrepancy was below 1.84 × 10⁻⁶ kPa. Constant-stress, two-layer and quadratic patches passed. These results concern matched discretizations.
* [Pile, consolidation and tangent results](../reports/mechanics-verification.json) show relative head error 1.46 × 10⁻⁵ for 128 bar elements and absolute consolidation degree error 2.58 × 10⁻⁴ at 80 cells. Directional finite differences gave relative tangent errors of 1.48 × 10⁻¹⁰ and 2.99 × 10⁻¹⁰ in selected smooth Mohr–Coulomb and Cam Clay states.
* scikit-fem and GeoFlow used independent element assemblies in eleven synthetic examples at three levels. They share SciPy algebra. The maximum normalized history difference on the finest levels was 0.1578%. The separate Bishop verification compared a single circle to independently integrated moments.
* A consistent radial storage audit identified 5.55% element error from using a mean radius throughout the capacity term. Exact radius weighting restored agreement with numerical quadrature. A 48-ring pressure dissipation test missed the 10⁻⁴ limit at 1.61 × 10⁻⁴. The 96-ring trial reached 4.04 × 10⁻⁵ at the original tolerance. Both mesh levels remain in regression.
* [Performance measurements](V6_PERFORMANCE.md) found that output assembly and sparse LU fill can dominate. A 7,203 DOF coupled trial with 32 increments reused the factorization and required 196.1 MiB maximum RSS. No GPU test was performed.

### Model-specific evidence

[Limit loads](LIMIT_ANALYSIS.md) · [Radial cavities](CAVITY.md) · [Drainage](RADIAL.md) · [Groundwater](FLOW_MODELS.md) · [Layer mechanics and Mandel](LAYERS.md) · [Base excitation](MOTION.md) · [Slope reduction and Rayleigh waves](STABILITY_WAVES.md) · [Fill](FILL.md) · [Excavation and vacuum](EARTHWORKS.md)

All 54 Track B results were re-extracted from the fields. That establishes provenance under these particular inputs. Several models are deliberately reduced, and stability screening combines methods. Scores measure agreement with the public numeric grader. They cannot establish the accuracy of new site predictions.

## Clean application verification

A fresh Python 3.12 virtual environment, clean npm lockfile install, pip check and full release command succeeded with the pinned upstream object available locally. The [record](../reports/v6-validation.json) separates automated counts from additional release steps. Of 590 distinct automated tests, 363 ran on Node and 227 on Python. None failed or were skipped. The MCP and cross-solver tests are included in these totals. Repeats, browser journeys and benchmark rows are excluded from the count.

Portable builds and package creation passed. Chromium exercised the original 3D workflow, all five edited projects, dashboard tracks, saved state, import, audit, MCP handshake, mobile layout, seven export paths and the separate six-scenario viewer. During review the original mobile chart labels appeared too small. Chart dimensions now adapt to the visible width. The five-project regression was rerun at desktop and mobile sizes. PDF is generated by Chromium print. Native Word interoperability is pending.

## Use and next review

See [setup and restart](V6_DEPLOYMENT.md), [คู่มือภาษาไทย](V6_USER_MANUAL_TH.md), [MCP](MCP_SETUP.md) and [release limitations](V6_KNOWN_LIMITATIONS.md). Priority work is to reconcile the S6006 datum, acquire authorized observations, design an independent nonlinear mesh and contact study, reserve unseen validation measurements, and run provider and licensed-solver trials with recorded budgets and identities. Keep the general model regression separate from live agent and field validation.
