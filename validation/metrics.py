"""Local, authorized observation data only. Never enters a benchmark image."""
from collections import defaultdict
from math import isfinite, sqrt
from statistics import fmean
import csv
import json
import sys

COLUMNS = ['source', 'sample', 'split', 'quantity', 'unit', 'observed', 'predicted', 'uncertainty']


def metrics(rows):
    seen = set()
    series = defaultdict(list)
    for row in rows:
        if set(row) != set(COLUMNS) or any(not (row[k] or '').strip() for k in COLUMNS[:-1]):
            raise ValueError("Incomplete observation or unexpected column")
        group = row["source"], row["quantity"], row["unit"]
        key = (*group[:2], row["sample"])
        if key in seen or row["split"] not in {"calibration", "validation"}:
            raise ValueError("Duplicate, overlapping or unspecified split")
        seen.add(key)
        y, pred = float(row["observed"]), float(row["predicted"])
        noise = float(row['uncertainty']) if row['uncertainty'] else None
        if not all(map(isfinite, [y, pred, pred-y])) or noise is not None and not 0 < noise < float('inf'):
            raise ValueError("Invalid observation")
        if row["split"] == "validation":
            series[group].append((y, pred-y, noise))
    if not series:
        raise ValueError("No validation observations")
    results = []
    for (source, quantity, unit), values in series.items():
        actual, errors, noise = zip(*values)
        width = max(actual) - min(actual)
        rms = sqrt(fmean(e*e for e in errors))
        nonzero = [abs(e/y) for y,e,_ in values if y]
        results.append(dict(source=source, quantity=quantity, unit=unit, samples=len(values),
                            mae=fmean(map(abs, errors)), rmse=rms, bias=fmean(errors),
                            maxAbsolute=max(map(abs, errors)), nrmseByRange=rms/width if width else None,
                            mapePercent=100*fmean(nonzero) if nonzero else None,
                            relativeSamples=len(nonzero),
                            rmsInUncertaintyUnits=sqrt(fmean((e/u)**2 for _,e,u in values))
                            if all(noise) else None))
    return results


if __name__ == "__main__":
    with open(sys.argv[1], newline='', encoding='utf-8-sig') as f:
        reader=csv.DictReader(f)
        if reader.fieldnames != COLUMNS:
            raise ValueError("Mismatched observation header")
        print(json.dumps(metrics(reader), indent=2, allow_nan=False))
