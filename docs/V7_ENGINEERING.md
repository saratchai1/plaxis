# GeoFlow AI v7 engineering record

The v7 work is a research release for supervised analysis. Its starting point is the head of [PR 62](https://github.com/saratchai1/plaxis/pull/62) at `ec0ffe4830c428f70eeebfe3befa6b4a47155599`. The older v5 and v6 evidence remains historical. No site datum, accepted safety criterion or commercial license is inferred.

## 21 · Reproducible baseline

On Debian 13, Python 3.12 and Node 24, `npm test` at the starting commit returned 363 Node and 227 Python passes with zero failures or skips. The independent mixed column run `npm run verify:cross` returned a maximum absolute settlement difference of 1.3553190e-5 m and signed relative final difference of −2.1089046e-8. No benchmark or commercial comparison score is implied by the regression count.

The optional benchmark workflow checks out a sibling named upstream. The v6 command-line grader accepted GEOFEM_BENCH but the general-deck preflight always looked for a sibling named GeoFEM-Bench. A single path resolver now covers both and preserves the original object pin `a67ea121d383f185dde19c24694849da604b08f8`. Use an absolute path when invoking from multiple directories. No change was made to task inputs, grading or score thresholds. Track B writes its latest local report to `runs/v7-track-b.json`, preserving archived v6 results.

The remaining engineering constraints in [v6](V6_KNOWN_LIMITATIONS.md) still apply except where a specific v7 scope is documented. A computed response is not design approval.
