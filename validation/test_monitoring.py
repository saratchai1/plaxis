"""Synthetic fixtures only. Verify the observation boundary independently of the FE solver."""

import csv
import hashlib
import io
import json
import math
from pathlib import Path
import subprocess
import sys
import unittest
from unittest.mock import patch

from validation.monitoring import compare, compare_model, predict

ROOT = Path(__file__).resolve().parents[1]
EX = ROOT / "examples"
OBSERVATIONS = (EX / "v7-monitoring-observations.csv").read_text()
PREDICTIONS = (EX / "v7-monitoring-predictions.csv").read_text()


def spec():
    return json.loads((EX / "v7-monitoring-model.json").read_text())


def changed(text, index=0, **values):
    reader = csv.DictReader(io.StringIO(text))
    rows = list(reader)
    rows[index].update(values)
    out = io.StringIO()
    writer = csv.DictWriter(out, fieldnames=reader.fieldnames)
    writer.writeheader()
    writer.writerows(rows)
    return out.getvalue()


class TestMonitoring(unittest.TestCase):
    def test_mixed_units_uncertainty_and_zero(self):
        obs = changed(OBSERVATIONS, 1, value="3", unit="mm", uncertainty="1")
        obs = changed(obs, 2, value="0", unit="m", uncertainty="0.001")
        obs = changed(obs, 3, value="0.4", unit="cm", uncertainty="0.1")
        predictions = changed(PREDICTIONS, 2, value="4", unit="mm")
        predictions = changed(predictions, 4, value="-0.003")
        predictions = changed(predictions, 6, value="0.4", unit="cm")
        report = compare(obs, predictions)
        plate, piezo = report["channels"]
        self.assertEqual(plate["samples"], 3)
        self.assertEqual(plate["calibrationSamples"], 1)
        self.assertEqual(plate["relativeSamples"], 2)
        self.assertAlmostEqual(plate["mapePercent"], 100 / 6)
        self.assertAlmostEqual(plate["bias"], -0.002 / 3)
        self.assertAlmostEqual(plate["mae"], 0.004 / 3)
        self.assertAlmostEqual(plate["maxAbsolute"], 0.003)
        self.assertAlmostEqual(plate["rmse"], 0.001 * math.sqrt(10 / 3))
        self.assertAlmostEqual(plate["nrmseByRange"], math.sqrt(10 / 3) / 4)
        self.assertAlmostEqual(plate["rmsInUncertaintyUnits"], math.sqrt(10 / 3))
        self.assertAlmostEqual(plate["withinTwoSigmaFraction"], 2 / 3)
        self.assertEqual(piezo["validation"][0]["observed"], 12000)
        self.assertEqual(piezo["unit"], "Pa")
        self.assertEqual(report["firstValidationUTC"], "2030-01-02T17:00:00+00:00")
        self.assertEqual(report["classification"], "SYNTHETIC")
        self.assertEqual(report["predictionSource"], "DECLARED_CSV")
        self.assertFalse(report["designApproval"])
        self.assertIsNone(report["safeDrawdownRate"])

    def test_calibration_excluded_and_digests_change(self):
        obs = changed(OBSERVATIONS, value="200000")
        baseline = compare(OBSERVATIONS, PREDICTIONS)
        output = compare(obs, PREDICTIONS)
        self.assertEqual(baseline["channels"], output["channels"])
        self.assertNotEqual(
            output["observationsSha256"], baseline["observationsSha256"]
        )
        self.assertEqual(
            output["observationsSha256"], hashlib.sha256(obs.encode()).hexdigest()
        )
        self.assertEqual(output["predictionsSha256"], baseline["predictionsSha256"])

    def test_no_unreported_drops_or_interpolation(self):
        for text in (
            "",
            PREDICTIONS.splitlines()[0],
            PREDICTIONS.replace("SP-01", "SP-02"),
            PREDICTIONS.replace(",2,2,0,", ",2,3,0,"),
            changed(PREDICTIONS, 1, timestamp="2030-01-01T17:00:01Z"),
            changed(PREDICTIONS, 1, quantity="pore_pressure"),
            "\n".join(PREDICTIONS.splitlines()[:-1]),
        ):
            with self.subTest(test=text[:96]), self.assertRaises(ValueError):
                compare(OBSERVATIONS, text)

    def test_fail_closed_on_corrupt_predictions(self):
        for case in (
            dict(converged="false"),
            dict(model_sha256="pending"),
            dict(model_sha256="0" * 64),
            dict(x_m="3.1"),
            dict(unit="kPa"),
            dict(value="5e-888"),
        ):
            with self.subTest(case=case), self.assertRaises(ValueError):
                compare(OBSERVATIONS, changed(PREDICTIONS, **case))

    def test_invalid_inputs(self):
        for case in (
            dict(uncertainty="0"),
            dict(uncertainty="nan"),
            dict(uncertainty="-1"),
            dict(split="fit"),
            dict(unit="MM"),
            dict(classification="MEASURED_FIELD"),
            dict(value="1_000"),
            dict(value="inf"),
            dict(y_m="foo"),
            dict(instrument="=1"),
        ):
            with self.subTest(case=case), self.assertRaises(ValueError):
                compare(changed(OBSERVATIONS, **case), PREDICTIONS)
        for csv_text in (
            OBSERVATIONS.replace("unit,value", "unit,unit"),
            OBSERVATIONS + "\n",
            OBSERVATIONS.replace("0.2", "0.2,0.3", 1),
            'field,"',
        ):
            with self.assertRaises(ValueError):
                compare(csv_text, PREDICTIONS)

    def test_timestamp_order_and_offset_duplicates(self):
        for t in (
            "2030-02-30T10:00:00Z",
            "2030-01-01",
            "2030-01-02T17:00:00",
            "2030-01-01T17:00:00Z",
            "2030-01-01T16:59:59Z",
            "2030-01-02T17:00:00-00:00",
            "2030-01-02T17:00:00+00:99",
            "2030-01-02T17:00:00.0000001Z",
        ):
            with self.subTest(t=t), self.assertRaises(ValueError):
                compare(changed(OBSERVATIONS, 1, timestamp=t), PREDICTIONS)

    def test_global_holdout_and_minimum_sample_size(self):
        # A later split on the pressure instrument leaks across the shared model.
        for index in (5, 7):
            with self.assertRaisesRegex(ValueError, "precede"):
                compare(changed(OBSERVATIONS, index, split="calibration"), PREDICTIONS)
        with self.assertRaisesRegex(ValueError, "two validation"):
            compare(
                changed(
                    changed(OBSERVATIONS, 1, split="calibration"),
                    2,
                    split="calibration",
                ),
                PREDICTIONS,
            )

    def test_datum_and_s6006_block(self):
        with self.assertRaisesRegex(ValueError, "datum"):
            compare(OBSERVATIONS, PREDICTIONS.replace("SYNTHETIC-LOCAL-01", "OTHER"))
        with self.assertRaisesRegex(ValueError, "datum"):
            compare(OBSERVATIONS.replace("SYNTHETIC-LOCAL-01", "UNKNOWN"), PREDICTIONS)
        with self.assertRaisesRegex(ValueError, "S6006 datum"):
            compare(
                OBSERVATIONS.replace("DEMO-01", "s-6006"),
                PREDICTIONS.replace("DEMO-01", "s-6006"),
            )
        blocked = EX / "v7-monitoring-s6006-blocked.json"
        with (
            patch("general.solve") as solver,
            self.assertRaisesRegex(ValueError, "S6006 datum"),
        ):
            predict(json.loads(blocked.read_text()))
        solver.assert_not_called()

    def test_live_biot_and_serialized_export(self):
        live = compare_model(OBSERVATIONS, spec())
        saved = compare(OBSERVATIONS, PREDICTIONS)
        self.assertEqual(live["predictionSource"], "GEOFLOW_FEM")
        self.assertEqual(live["modelSha256"], saved["modelSha256"])
        self.assertLess(live["solver"]["maxResidual"], 1e-7)
        for a, b in zip(live["channels"], saved["channels"], strict=True):
            self.assertAlmostEqual(a["rmse"], b["rmse"], delta=1e-9)
        changed_model = spec()
        changed_model["model"]["loads"][0]["traction"][1] *= 2
        result = compare_model(OBSERVATIONS, changed_model)
        self.assertNotEqual(result["modelSha256"], live["modelSha256"])
        for a, b in zip(live["channels"], result["channels"], strict=True):
            self.assertAlmostEqual(
                a["validation"][1]["predicted"] * 2,
                b["validation"][1]["predicted"],
                delta=1e-9,
            )

    def test_layered_site_and_3d_head_extraction(self):
        config = spec()
        config["model"] = json.loads((EX / "v7-site.json").read_text())
        export, provenance = predict(config)
        rows = list(csv.DictReader(io.StringIO(export)))
        self.assertEqual(
            len(rows), 2 * sum(stage["steps"] for stage in config["model"]["stages"])
        )
        self.assertTrue(
            all(row["model_sha256"] == provenance["modelSha256"] for row in rows)
        )
        config["model"] = dict(
            analysis="seepage",
            mode="3d",
            units="SI",
            geometry=dict(size=[3, 2, 1], cells=[2, 2, 2]),
            materials=[dict(k=1e-6, storage=1e-7)],
            initial=dict(pressure=19620),
            constraints=[dict(face="left", axis="p", value=19620)],
            stages=[dict(duration=240, steps=2)],
            observations=[[1.5, 1, 0.5]],
        )
        config["instruments"] = [dict(instrument="GW1", quantity="head")]
        output, _ = predict(config)
        for row in csv.DictReader(io.StringIO(output)):
            self.assertAlmostEqual(float(row["value"]), 2)
            self.assertEqual(float(row["z_m"]), 0.5)
        config["instruments"][0]["quantity"] = "pore_pressure"
        with self.assertRaisesRegex(ValueError, "Quantity"):
            predict(config)

    def test_reject_unconverged_and_duplicate_channels(self):
        from general import solve

        cfg = spec()
        result = solve(cfg["model"])
        result["converged"] = False
        with patch("general.solve", return_value=result), self.assertRaises(ValueError):
            predict(cfg)
        cfg["instruments"][1] = cfg["instruments"][0]
        with self.assertRaises(ValueError):
            predict(cfg)

    def test_cli(self):
        command = [sys.executable, "-m", "validation.monitoring"]
        result = subprocess.run(
            command
            + [
                EX / "v7-monitoring-observations.csv",
                EX / "v7-monitoring-predictions.csv",
            ],
            cwd=ROOT,
            capture_output=True,
            check=True,
        )
        self.assertEqual(len(json.loads(result.stdout)["channels"]), 2)
        rejected = subprocess.run(
            command + ["--export", EX / "v7-monitoring-s6006-blocked.json"],
            cwd=ROOT,
            capture_output=True,
        )
        self.assertEqual(rejected.returncode, 2)
        self.assertFalse(rejected.stdout)
        self.assertIn("S6006", json.loads(rejected.stderr)["error"])
