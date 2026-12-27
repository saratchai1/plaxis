# GeoFlow integration
Use feature/geoflow-ai-v7 as the cumulative review branch. Check status and PROJECT_STATUS.json first. Preserve S6006 data and existing portable applications. Avoid generated meshes, commercial model files, credentials and benchmark keys in git. Run npm test and focused checks before committing. Update PROGRESS.md and PROJECT_STATUS.json together. No force push, automated design release or merge.

Engineering changes require explicit units, coordinates, constitutive assumptions, convergence guards, and independent checks with a stated scope. Preserve failed steps in logs. Separate development from blind grading, and numerical verification from field validation. Use the upstream grader unchanged. A failed or unavailable solver must never return plausible surrogate numbers.

Use docs/V7_ENGINEERING.md for the v7 release scope. Preserve archived v5/v6 reports. Regenerate development scores in runs/ with the pinned public benchmark.
