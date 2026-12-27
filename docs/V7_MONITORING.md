# Round 24 · Comparing instrument histories with transient FEM

**Scope** — Exact-time, single-site comparisons. The bundled examples are synthetic. No field series, survey correction, design approval or safe drawdown rate is supplied. Use private records only with authorization and keep both input and output files outside Git. Validation rows in the response include observation values and coordinates.

## Run from the repository root

Activate the Python environment installed with `npm run setup`. The first command computes predictions with `general.solve`. The second compares a saved numerical export. The third writes a new prediction CSV to standard output.

```sh
python -m validation.monitoring examples/v7-monitoring-observations.csv examples/v7-monitoring-model.json
python -m validation.monitoring examples/v7-monitoring-observations.csv examples/v7-monitoring-predictions.csv
python -m validation.monitoring --export examples/v7-monitoring-model.json
python -m unittest validation.test_monitoring
```

A nonzero exit and a diagnostic on standard error indicate rejection. A model input records `predictionSource=GEOFLOW_FEM`, the solver model digest, calculation timestamp, engine, maximum free-row residual, maximum absolute water imbalance, warnings and the specification digest. Imported numerical series record `predictionSource=DECLARED_CSV`. Their hash and convergence declarations require separate source review. Both paths hash the exact UTF-8 observation and numerical CSV texts. The specification digest uses Python JSON serialization with sorted keys. Archive the inputs and original calculation report together.

Python callers use `validation.monitoring.compare(observations_text, predictions_text)`, `compare_model(observations_text, specification_dict)` or `predict(specification_dict)` returning the numerical CSV and provenance. The local MCP tool `compare_monitoring` takes an observations CSV string and either a predictions CSV string or a supported model specification in `predictions`. Each CSV is limited to 256 KiB on MCP. The CLI accepts up to 8 MB per file and 50,000 data records per CSV.

## Records and pairing

Use [the observation example](../examples/v7-monitoring-observations.csv) and [the prediction example](../examples/v7-monitoring-predictions.csv) as header templates. Keep header order, UTF-8 encoding and decimal points. Empty fields, duplicate records, non-finite values, extra columns and mismatched SI dimensions cause rejection.

| Fields | Contract |
|---|---|
| `site,datum` | One matching site and coordinate datum per file. Use reviewed identifiers for the same spatial frame, reference epoch and instrument zero. No offset is inferred. |
| `instrument,x_m,y_m,z_m` | Fixed instrument identifier and local coordinates in metres. Use z = 0 for a plane model. Each instrument can have multiple quantity channels at one point. |
| `quantity,unit,value` | `settlement` positive down. `displacement_x`, `displacement_y`, `displacement_z` follow the model axes with y up. `head` is hydraulic head. Use m, cm or mm. `pore_pressure` and `excess_pressure` are separate compression-positive channels using Pa, kPa or MPa. |
| `timestamp` | ISO calendar time with seconds, explicit Z or UTC offset and at most six fractional digits. Times must increase strictly within a channel. Equivalent offsets are normalized to UTC. |
| `uncertainty,split,classification` | Observation only. Supply a positive instrumental standard uncertainty in the same unit as the observation. Split is `calibration` or `validation`. Declare a single `SYNTHETIC` or `MEASURED_FIELD` classification. The declaration does not establish authenticity. |
| `model_sha256,converged` | Prediction only. Include the same lowercase 64-digit SHA-256 model identifier and literal `true` on every row. |

Every channel must have identical times and locations on both sides, including the calibration subset. A missing step, extra step or shifted time blocks the comparison. There is no interpolation or nearest-station substitution. Select observation-aligned model steps before evaluation. Clean and document any raw instrument clock drift or sensor re-zeroing separately.

The [synthetic Q4 model](../examples/v7-monitoring-model.json) uses an explicit UTC+07 epoch. Each timestamp is the epoch plus an actual elapsed solver time in seconds. The instrument list maps in order to the SI model observation points. Supported live analyses are plane-strain Q4 and 3D H8 for transient consolidation, seepage and the layered site model. In consolidation, settlement is −uy and pressure represents excess above the reference state. In seepage, the hydraulic potential is divided by 9810 N/m³ to obtain head in metres. Total pore pressure is accepted only in external CSV pairs. For `analysis=site`, map two instruments in order to top-centre settlement and base-centre excess pressure. Live extraction rejects non-converged or non-increasing states and relative residuals above 10⁻⁷. For 2D, water imbalance is per metre of out-of-plane thickness. A coarse grid or time step may still produce unacceptable discretization errors.

## Holdout and interpretation

Freeze a calibrated model and a validation cutoff before inspecting holdout values. This tool never fits parameters. Every calibration time must precede every validation time across the entire site. At least two validation records per channel are required to compute the summary. This minimum does not establish statistical independence or adequacy. The import cannot detect previous human exposure to validation data.

Only validation rows enter [the metrics](../validation/metrics.py). For each instrument and quantity, residual e = prediction − observation in SI. Bias is mean e. MAE, maximum absolute error and RMSE use the same paired samples. NRMSE divides RMSE by the observed range and is null for a constant series. MAPE uses only nonzero observations and exposes its denominator as `relativeSamples`. The uncertainty-adjusted RMS is √mean((e/u)²) for declared standard uncertainties u. The fraction with |e| ≤ 2u is descriptive. Neither statistic estimates model-form uncertainty, confidence intervals or probability of safety. Serial dependence and shared datum errors can affect all samples together.

The synthetic example retains one calibration record and three validation records for each channel. The Q4 rerun gave RMSE 0.066293 mm at SP-01 and 1.33506 kPa at P-01. The pressure MAPE was 69.03%, sensitive to the last 1 kPa observation. This is an import and extraction check using invented instrument values. The tests also double the applied load, check the linear response, exercise H8 constant head and verify rejection of split leakage and mismatched timestamps.

## S6006 remains blocked

The [source review](S6006_ENGINEERING_REVIEW.md) records drawing high, survey and low levels 99.10, 97.30 and 87.40 m against calculation-section levels 128.16, 124.01 and 122.01 m. Their differences are inconsistent with a single vertical shift. The guard rejects S6006 by site identifier even if the CSV files agree on a datum label. The following negative fixture deliberately has no solver data or readings.

```sh
python -m validation.monitoring --export examples/v7-monitoring-s6006-blocked.json
```

Expect exit 2 before model execution. Independent survey and station reconciliation, approved drawing revision and authorized monitoring records are needed before revisiting the guard. Matching identifier strings on another site cannot verify actual geodetic equivalence. Never use these results as a drawdown-rate recommendation.
