"""Exact-time comparison of private monitoring exports to a single SI model run."""

import argparse
import csv
from datetime import datetime, timedelta, timezone
import hashlib
import io
import json
from decimal import Decimal
from pathlib import Path
import re
from statistics import fmean
import sys

from validation.metrics import metrics

COMMON = "site datum instrument x_m y_m z_m quantity timestamp unit value".split()
OBSERVATIONS = COMMON + ["uncertainty", "split", "classification"]
PREDICTIONS = COMMON + ["model_sha256", "converged"]
LENGTH = {"m": 1, "cm": 0.01, "mm": 0.001}
PRESSURE = {"Pa": 1, "kPa": 1000, "MPa": 1_000_000}
DISPLACEMENTS = ("displacement_x", "displacement_y", "displacement_z")
UNITS = {
    **{k: LENGTH for k in (*DISPLACEMENTS, "settlement", "head")},
    "excess_pressure": PRESSURE,
    "pore_pressure": PRESSURE,
}
MAX_BYTES = 8_000_000
MAX_ROWS = 50_000


def _require(ok, error):
    if not ok:
        raise ValueError(error)


def _number(raw, factor=1):
    _require(
        re.fullmatch(r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?", raw),
        "Expected decimal number",
    )
    try:
        value = float(Decimal(raw) * Decimal(str(factor)))
    except ArithmeticError as exc:
        raise ValueError("Invalid decimal") from exc
    if value == 0:
        _require(not re.search("[1-9]", raw.lower().split("e")[0]), "Numeric underflow")
    else:
        _require(1e-30 <= abs(value) <= 1e30, "Number outside SI import range")
    return value


def _utc(raw):
    _require(
        isinstance(raw, str)
        and re.fullmatch(
            r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}"
            r"(?:\.[0-9]{1,6})?(?:Z|[+-](?:[01][0-9]|2[0-3]):[0-5][0-9])",
            raw,
        )
        and not raw.endswith("-00:00"),
        "Timestamp requires an explicit UTC offset",
    )
    try:
        return datetime.fromisoformat(raw).astimezone(timezone.utc)
    except (ValueError, OverflowError) as exc:
        raise ValueError("Invalid timestamp") from exc


def _identity(site, datum):
    for label in (site, datum):
        _require(
            isinstance(label, str)
            and re.fullmatch("[A-Za-z0-9][A-Za-z0-9_.-]{0,63}", label),
            "Invalid site or datum identifier",
        )
    _require(
        datum.upper() not in {"PENDING", "UNKNOWN", "UNRESOLVED", "NONE", "NA"},
        "Unresolved datum",
    )
    # Do not let matching labels substitute for the missing S6006 survey reconciliation.
    _require(
        "S6006" not in re.sub("[^A-Z0-9]", "", site.upper()),
        "S6006 datum conflict. Drawing and section 8 levels require survey review.",
    )


def _sha(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _parse(text, columns):
    _require(
        isinstance(text, str) and len(text.encode()) <= MAX_BYTES, "CSV size limit"
    )
    reader = csv.reader(
        io.StringIO(text.removeprefix("\ufeff"), newline=""), strict=True
    )
    series, identities, locations = {}, set(), {}
    try:
        _require(next(reader, None) == columns, "Incorrect CSV header")
        for n, fields in enumerate(reader, 1):
            _require(
                n <= MAX_ROWS
                and len(fields) == len(columns)
                and all(f and f == f.strip() and f.isprintable() for f in fields),
                f"Invalid record or row limit at record {n}",
            )
            row = dict(zip(columns, fields))
            _identity(row["site"], row["datum"])
            name = row["instrument"]
            _require(re.fullmatch(r"\w[\w.-]{0,63}", name), "Invalid instrument name")
            point = tuple(_number(row[k]) for k in ("x_m", "y_m", "z_m"))
            _require(
                locations.setdefault(name, point) == point,
                "Instrument location changed",
            )
            quantity = row["quantity"]
            factor = UNITS.get(quantity, {}).get(row["unit"])
            _require(factor is not None, "Unsupported quantity or incompatible unit")
            value = _number(row["value"], factor)
            t = _utc(row["timestamp"])
            if columns == OBSERVATIONS:
                tag = row["classification"]
                _require(
                    tag in {"SYNTHETIC", "MEASURED_FIELD"}, "Missing classification"
                )
                sigma = _number(row["uncertainty"], factor)
                _require(sigma > 0, "Positive standard uncertainty required")
                split = row["split"]
                _require(split in {"calibration", "validation"}, "Invalid split")
                item = value, sigma, split
            else:
                tag = row["model_sha256"]
                _require(
                    re.fullmatch("[0-9a-f]{64}", tag) and row["converged"] == "true",
                    "Require a model SHA-256 and converged numerical results",
                )
                item = value
            identities.add((row["site"], row["datum"], tag))
            samples = series.setdefault((name, quantity), {})
            _require(
                not samples or t > next(reversed(samples)),
                "Duplicate or unordered sample",
            )
            samples[t] = item
    except csv.Error as exc:
        raise ValueError("Malformed CSV") from exc
    _require(
        len(identities) == 1, "Empty or mixed site, datum, classification or model"
    )
    return identities.pop(), locations, series


def compare(observations_csv, predictions_csv):
    """Both arguments are UTF-8 CSV text. Reject incomplete pairings before scoring."""
    observed = _parse(observations_csv, OBSERVATIONS)
    simulated = _parse(predictions_csv, PREDICTIONS)
    return _score(observed, simulated, _sha(observations_csv), _sha(predictions_csv))


def _score(observations, predictions, observed_hash, predicted_hash):
    (site, datum, kind), points, observed = observations
    (site2, datum2, digest), points2, simulated = predictions
    _require((site, datum) == (site2, datum2), "Site or datum mismatch")
    _require(
        points == points2 and observed.keys() == simulated.keys(),
        "Station or channel mismatch",
    )
    before, after = [], []
    channels = []
    for (name, quantity), samples in observed.items():
        expected = simulated[name, quantity]
        _require(
            samples.keys() == expected.keys(),
            "Timestamps differ. No implicit resampling.",
        )
        unit = "Pa" if UNITS[quantity] == PRESSURE else "m"
        rows, pairs = [], []
        for timestamp, (actual, sigma, split) in samples.items():
            if split == "calibration":
                before.append(timestamp)
                continue
            after.append(timestamp)
            stamp = timestamp.isoformat()
            prediction = expected[timestamp]
            rows.append(
                dict(
                    source=name,
                    sample=stamp,
                    split=split,
                    quantity=quantity,
                    unit=unit,
                    observed=str(actual),
                    predicted=str(prediction),
                    uncertainty=str(sigma),
                )
            )
            pairs.append(
                dict(
                    timeUTC=stamp,
                    observed=actual,
                    predicted=prediction,
                    uncertainty=sigma,
                    residual=prediction - actual,
                )
            )
        _require(len(pairs) >= 2, "Require at least two validation samples per channel")
        channels.append((name, points[name], len(samples) - len(rows), rows, pairs))
    _require(
        not before or max(before) < min(after),
        "Calibration must precede validation across all instruments",
    )
    results = []
    for name, point, count, rows, pairs in channels:
        (stats,) = metrics(rows)
        stats.pop("source")
        results.append(
            dict(
                instrument=name,
                point_m=list(point),
                calibrationSamples=count,
                validation=pairs,
                **stats,
                withinTwoSigmaFraction=fmean(
                    abs(p["residual"]) <= 2 * p["uncertainty"] for p in pairs
                ),
            )
        )
    return dict(
        site=site,
        datum=datum,
        classification=kind,
        classificationBasis="USER_DECLARED",
        modelSha256=digest,
        observationsSha256=observed_hash,
        predictionsSha256=predicted_hash,
        predictionSource="DECLARED_CSV",
        scoredSplit="validation",
        lastCalibrationUTC=max(before).isoformat() if before else None,
        firstValidationUTC=min(after).isoformat(),
        channels=results,
        designApproval=False,
        safeDrawdownRate=None,
    )


def _extract(quantity, reading, analysis):
    if analysis == "seepage" and quantity == "head":
        return "m", reading["pressure"] / 9810
    if analysis == "consolidation":
        if quantity == "excess_pressure":
            return "Pa", reading["pressure"]
        if quantity == "settlement":
            return "m", -reading["u"][1]
        if quantity in DISPLACEMENTS[: len(reading["u"])]:
            return "m", reading["u"][DISPLACEMENTS.index(quantity)]
    raise ValueError("Quantity not provided by this model")


def _predict(spec):
    from general import solve

    _require(
        isinstance(spec, dict)
        and set(spec) == {"site", "datum", "epoch", "instruments", "model"},
        "Expected site, datum, epoch, instruments and model",
    )
    _identity(spec["site"], spec["datum"])
    epoch = _utc(spec["epoch"])
    model, instruments = spec["model"], spec["instruments"]
    _require(
        isinstance(model, dict)
        and model.get("analysis") in ("seepage", "consolidation", "site")
        and model.get("mode") in ("plane_strain", "3d"),
        "Require transient Q4 or H8 model",
    )
    site = model["analysis"] == "site"
    _require(
        isinstance(instruments, list)
        and instruments
        and (
            site
            or (
                isinstance(model.get("observations"), list)
                and len(instruments) == len(model["observations"])
            )
        ),
        "Map each observation point",
    )
    for item in instruments:
        _require(
            isinstance(item, dict)
            and set(item) == {"instrument", "quantity"}
            and all(isinstance(v, str) for v in item.values()),
            "Invalid instrument mapping",
        )
    if site:
        _require(
            [item["quantity"] for item in instruments]
            == ["settlement", "excess_pressure"],
            "Site needs top settlement then base excess pressure",
        )
    result = solve(model)
    states = result["history" if site else "states"]
    _require(
        result["converged"] is True and states[0]["time"] > 0, "No transient solution"
    )
    _require(len(instruments) * len(states) <= MAX_ROWS, "Too many predictions")
    out = io.StringIO()
    writer = csv.writer(out, lineterminator="\n")
    writer.writerow(PREDICTIONS)
    previous = 0
    for state in states:
        _require(
            state["time"] > previous and 0 <= state["relativeResidual"] <= 1e-7,
            "Non-increasing time or unresolved residual",
        )
        previous = state["time"]
        elapsed = timedelta(seconds=previous)
        _require(
            elapsed.total_seconds() > 0
            and abs(elapsed.total_seconds() - previous) <= 1e-9,
            "Submicrosecond state time",
        )
        stamp = (epoch + elapsed).isoformat()
        if site:
            values = [("m", state["settlement"]), ("Pa", state["pressure"])]
            points = result["observations"]
        else:
            readings = state["observations"]
            values = [
                _extract(item["quantity"], reading, model["analysis"])
                for item, reading in zip(instruments, readings, strict=True)
            ]
            points = [reading["point"] for reading in readings]
        for item, point, (unit, value) in zip(instruments, points, values, strict=True):
            q = item["quantity"]
            xyz = [*point, 0] if len(point) == 2 else point
            writer.writerow(
                [
                    spec["site"],
                    spec["datum"],
                    item["instrument"],
                    *xyz,
                    q,
                    stamp,
                    unit,
                    value,
                    result["sha256"],
                    "true",
                ]
            )
    return out.getvalue(), dict(
        engine=result["engine"],
        calculatedAt=result["calculatedAt"],
        maxResidual=max(s["relativeResidual"] for s in states),
        maxAbsWaterBalanceError_m3=max(abs(s["waterBalanceError"]) for s in states),
        warnings=result.get("warnings", []),
        modelSha256=result["sha256"],
    )


def predict(spec):
    """Return exact-state numerical CSV and provenance for a validated SI input."""
    text, provenance, _ = _validated_prediction(spec)
    return text, provenance


def _validated_prediction(spec):
    try:
        text, provenance = _predict(spec)
        return text, provenance, _parse(text, PREDICTIONS)
    except (IndexError, KeyError, TypeError, ArithmeticError) as exc:
        raise ValueError("Invalid solver model, time range or extraction") from exc


def compare_model(observations_csv, spec):
    """Run general.solve for mapped model observations and score the exact timestamps."""
    parsed = _parse(observations_csv, OBSERVATIONS)
    identity, _, _ = parsed
    _require(
        isinstance(spec, dict)
        and identity[:2] == (spec.get("site"), spec.get("datum")),
        "Site or datum mismatch",
    )
    predictions, provenance, simulated = _validated_prediction(spec)
    report = _score(
        parsed,
        simulated,
        _sha(observations_csv),
        _sha(predictions),
    )
    report.update(
        predictionSource="GEOFLOW_FEM",
        solver=provenance,
        specificationSha256=_sha(json.dumps(spec, sort_keys=True, allow_nan=False)),
    )
    return report


def _unique(items):
    _require(len(dict(items)) == len(items), "Duplicate specification key")
    return dict(items)


def _read(path):
    with path.open("rb") as file:
        data = file.read(MAX_BYTES + 1)
    _require(len(data) <= MAX_BYTES, "File size limit")
    return data.decode("utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--export", action="store_true", help="Emit an SI model spec as numerical CSV"
    )
    parser.add_argument(
        "observations",
        type=Path,
        help="Observation CSV, or model spec JSON with --export",
    )
    parser.add_argument(
        "predictions",
        nargs="?",
        type=Path,
        help="Model spec JSON or private numerical CSV",
    )
    args = parser.parse_args()
    try:
        if args.export:
            _require(args.predictions is None, "Use --export with one JSON file")
            csv_text, _ = predict(
                json.loads(_read(args.observations), object_pairs_hook=_unique)
            )
            sys.stdout.buffer.write(csv_text.encode("utf-8"))
            return 0
        _require(
            args.predictions is not None, "Numerical CSV or model spec JSON required"
        )
        series, source = _read(args.observations), _read(args.predictions)
        if args.predictions.suffix.lower() == ".json":
            report = compare_model(
                series, json.loads(source, object_pairs_hook=_unique)
            )
        else:
            report = compare(series, source)
        print(json.dumps(report, allow_nan=False, indent=2))
    except (ValueError, OSError, RuntimeError) as exc:
        print(json.dumps(dict(error=str(exc), designApproval=False)), file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
