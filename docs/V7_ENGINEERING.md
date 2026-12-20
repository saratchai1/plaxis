# GeoFlow AI v7 engineering record

The v7 work is a research release for supervised analysis. Its starting point is the head of [PR 62](https://github.com/saratchai1/plaxis/pull/62) at `ec0ffe4830c428f70eeebfe3befa6b4a47155599`. The older v5 and v6 evidence remains historical. No site datum, accepted safety criterion or commercial license is inferred.

## 21 · Reproducible baseline

On Debian 13, Python 3.12 and Node 24, `npm test` at the starting commit returned 363 Node and 227 Python passes with zero failures or skips. The independent mixed column run `npm run verify:cross` returned a maximum absolute settlement difference of 1.3553190e-5 m and signed relative final difference of −2.1089046e-8. No benchmark or commercial comparison score is implied by the regression count.

The optional benchmark workflow checks out a sibling named upstream. The v6 command-line grader accepted GEOFEM_BENCH but the general-deck preflight always looked for a sibling named GeoFEM-Bench. A single path resolver now covers both and preserves the original object pin `a67ea121d383f185dde19c24694849da604b08f8`. Use an absolute path when invoking from multiple directories. No change was made to task inputs, grading or score thresholds. Track B writes its latest local report to `runs/v7-track-b.json`, preserving archived v6 results.

The remaining engineering constraints in [v6](V6_KNOWN_LIMITATIONS.md) still apply except where a specific v7 scope is documented. A computed response is not design approval.

## 22 · Staged confined soil profiles

[Reproduce the staged example](V7_SITE.md). Horizontal strata, a drained top and a sealed base reduce the confined problem to an independent 1D check. Both Q4 and H8 are assembled in full. In the 40-day example the base pressure changes by 8.47% on time refinement. Near-zero equilibrium residual alone cannot establish the temporal accuracy.

## 23 · Frictionless contact

[Independent active set enumeration](V7_CONTACT.md) checks nonuniform contact against scikit-fem. A rigid platen closes and reopens in the patch example. Force-controlled or frictional soil–structure interfaces require other formulations. Midstrip reaction still changed by 1.71% on the last refinement.

## 24 · Instrument records

[The monitoring workflow](V7_MONITORING.md) checks UTC alignment, units, datum identity and calibration chronology. The demonstration uses synthetic data with three validation times per channel. Its RMSE is 0.0663 mm for settlement and 1.335 kPa for excess pressure. Relative errors may be large near zero. No measurements are authenticated here. The S6006 conflict is a hard rejection.

## 25 · Reproducible site studies

Each study preflights all three solver budgets before assembling a system. Matching uses elapsed seconds, chronological stage and absolute load. The result preserves absolute peak difference, time of peak difference, signed final change and peak-normalized error for both settlement and pressure. The pressure at the last step can differ much less than an earlier transient peak. See [the two new MCP tools](V7_MCP.md). The restricted evaluation service retains its one-tool boundary.

There are 80 standard stdio tool definitions. Coverage tests include numerical calls and invalid inputs. This does not establish the engineering range or autonomous reasoning quality of an agent.

## 26 · Independent temporal and spatial verification

[Independent reference](V7_INDEPENDENT.md) · [solver evidence](../reports/v7-independent.json)

A scikit-fem quadratic line discretization uses confined symmetry and its own banded solver. A separate modal exponential propagator removes backward-Euler bias from the reference in the time study. At 304 increments the peak-normalized base pressure difference of 0.59096% exceeded the 0.5% criterion. At 608 increments it was 0.29745%. The same Q4 history compared against a 1,216-step backward Euler calculation differed by only 0.14853%. The discrepancy illustrates why comparisons with matching integration methods can overstate accuracy.
