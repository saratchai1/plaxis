# GeoFlow architecture

The integration maintains separate browser-native, benchmark-adapter and SI model solver paths. Results cannot be exchanged solely by matching array dimensions.

| Component | Responsibility | Evidence boundary |
|---|---|---|
| general/, continuum/, mechanics/ | General SI model service, sparse assembly, constitutive paths and reduced models | Model family determines dimensions and admissible fields. See GENERAL_FEM.md |
| tracks/ | Immutable model input manifests, isolated roles, MCP transcripts and field extraction replay | Agent evaluation and public model deck scoring are separate |
| investigation/ | Coupled S6006 campaigns, recovery and solved-state viewer | Numerical trials only |
| crossv6/ | Independent scikit-fem comparisons and commercial scripting contracts | Local synthetic tests and external execution are distinct |
| scripts/v6-api.mjs and scripts/site-api.mjs | Bounded same-origin calculations and MCP handshake | Four Python templates, a browser-native bank worker and a dedicated layered study |
| web/site*.mjs | Editable layered study, observed time matching, report exports | Server recomputes all solutions and observations. Every edit invalidates the previous packet |
| general/site.py, study.py and contact.py | Profile expansion, sensitivity, unilateral elastic contact | Separate restricted analysis families. See V7_ENGINEERING.md |
| web/soil3d | Inherited browser-native elasticity, seepage, coupled research branches, stability and postprocessing | Each worker or CLI identifies the model and fields it actually computes |
| web/model.mjs, web/intent.mjs, web/column-solve.mjs | Explicit SI column profile, limited EN/TH extraction and three mixed FEM discretizations | Full schedules, mesh and analytical comparison in the result |
| workflows/ | Provider-neutral worker, UUID storage, budgets and cancellation | Atomic state, history and SHA-256 linkage under runs/jobs |
| mcp/ | SDK stdio tools, model validation and one active numerical worker | Per-user project and audit directory, capability errors for unsupported operations |
| numerical/ | Python/SciPy/Clarabel task-specific FE implementations | Public asset hashes, source digests, mesh levels, residuals and extracted quantities |
| bench/ | Public task staging, subprocess or container control, independent grade process | Grading is outside the solver. Published scores remain separate |
| competition/ | Repeated paired trials with matched controls | Requires reviewed offline agents, identity and resource configuration |
| teamg/ | Synthetic definitions, daily bank calculations and CSV headers | No measured TEAMG data. Raw accepted states under runs/teamg |
| interchange/, validation/ | Model translation, independent column solve, authorized import and calibration split | Compare only compatible quantities and units |
| web/index.html, scripts/workbench.mjs | Dashboard with embedded layered studio, staged summaries and local export | Numerical job, static phases and precomputed bank histories are separate datasets |

The original static editor uses a layered geometry schema. MCP and the editor share the normalizer and result validator. The separate column profile has its own fixed boundary and constitutive semantics. Python benchmark cases verify the SHA-256 of permitted files before calculation. They do not translate arbitrary editor projects. The grade process stages a fresh copy of the official grader after solver exit. Docker mode has no source checkout or network mount in the solver. Development mode shares host permissions.

The calculation record must include original inputs, constitutive law, geometry, boundary and initial conditions, phases, time settings, mesh, solver identity, convergence and extraction convention. For benchmark replay keep the entire local run directory and matching commit. Summary tables are indexes to evidence. They do not contain all raw fields. Only curated summaries and reproducible scripts belong in Git.
