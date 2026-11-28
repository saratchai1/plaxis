"""Validation and transaction tests using a deliberately small MOCK PLAXIS API.

These tests cannot establish installed-PLAXIS compatibility, native convergence,
geotechnical correctness, licensing availability, or validate() response formats.
The fake uses documented command/property shapes and adversarial result ordering.
"""
import base64
import copy
import importlib.util
import io
import json
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from contextlib import redirect_stderr, redirect_stdout
from unittest.mock import patch


MODULE_PATH = Path(__file__).resolve().parents[1] / "runner" / "geoflow_runner.py"
SPEC = importlib.util.spec_from_file_location("geoflow_runner", MODULE_PATH)
runner = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(runner)


def example():
    return {
        "schema_version": "1.0",
        "project": {"id": "demo", "name": "ทดสอบคันดิน", "engineer": "", "revision": "A"},
        "template": {"material": "Foundation", "service_phase": "Service", "safety_phase": "Safety"},
        "model": {"dimension": "2D", "soil_model": "Mohr-Coulomb", "drainage": "Drained"},
        "units": {"length": "m", "force": "kN", "stress": "kPa", "angle": "deg"},
        "criteria": {"srf_target": 1.5, "settlement_limit_mm": 50, "lateral_limit_mm": 25},
        "cases": [{"id": "CASE-01", "name": "Baseline", "E_ref": 15000, "c_ref": 10,
                   "phi": 30, "nu": 0.3, "gamma_unsat": 18, "gamma_sat": 20}],
    }


class Property:
    def __init__(self, value):
        self.value = value


class FakeObject:
    def __init__(self, key, kind, properties):
        self.key, self.kind, self.properties = key, kind, properties


def material():
    return FakeObject("Foundation", "SoilMat", {
        "Identification": '"Foundation"', "SoilModel": "Mohr-Coulomb (2)", "DrainageType": "Drained (0)",
        "ERef": "15000 kN/m²", "cRef": "10 kN/m²", "phi": "30 °", "psi": "0 °",
        "nu": "0.3", "gammaUnsat": "18 kN/m³", "gammaSat": "20 kN/m³",
    })


def phase(key, ident, number, previous, mode):
    props = {"Identification": json.dumps(ident), "Number": str(number),
             "DeformCalcType": mode, "CalculationResult": "OK (1)"}
    if previous:
        props["PreviousPhase"] = 'Phase named "' + previous + '"'
    result = FakeObject(key, "Phase", props)
    result.ShouldCalculate = Property(False)
    result.Reached = FakeObject("Reached_" + str(number), "Reached", {"SumMsf": "1.7"})
    return result


class FakeInput:
    def __init__(self):
        self.Project = SimpleNamespace(Filename=Property(""))
        self.project = {"ModelType": "Plane strain (0)", "UnitLength": "m (2)", "UnitForce": "kN (1)"}
        self.source_materials = [material()]
        self.source_phases = [phase("InitialPhase", "Initial", 0, None, "K0 procedure (0)"),
                              phase("Phase_1", "Service", 1, "InitialPhase", "Plastic (4)"),
                              phase("Phase_2", "Safety", 2, "Phase_1", "Safety (6)"),
                              phase("Phase_3", "Unrelated", 3, "InitialPhase", "Plastic (4)")]
        self.Materials, self.Phases = [], []
        self.events = []
        self.fail_cases = set()
        self.save_as_fails = False
        self.validation_feedback = ""
        self.output_port = 15431

    def open(self, path):
        self.events.append(("open", path))
        self.Project.Filename.value = path
        self.Materials = copy.deepcopy(self.source_materials)
        self.Phases = copy.deepcopy(self.source_phases)

    def echo(self, obj=None):
        if obj is None:
            return 'Project named "Project"\n' + "\n".join(k + ": " + v for k, v in self.project.items())
        props = dict(obj.properties)
        if hasattr(obj, "ShouldCalculate"):
            props["ShouldCalculate"] = str(obj.ShouldCalculate.value)
        return obj.kind + ' named "' + obj.key + '"\n' + "\n".join(k + ": " + str(v) for k, v in props.items())

    def save(self, path):
        self.events.append(("save", path))
        Path(path).write_text("native case copy", encoding="utf-8")
        if not self.save_as_fails:
            self.Project.Filename.value = path

    def setproperties(self, obj, *pairs):
        self.events.append(("setproperties", self.Project.Filename.value))
        for index in range(0, len(pairs), 2):
            obj.properties[pairs[index]] = str(pairs[index + 1])

    def validate(self, obj, mode):
        assert mode == "errors"
        return self.validation_feedback

    def gotostages(self):
        self.events.append(("stages", self.Project.Filename.value))

    def set(self, prop, value):
        prop.value = value

    def calculate(self):
        selected = [p for p in self.Phases if p.ShouldCalculate.value]
        self.events.append(("calculate", [p.key for p in selected]))
        assert [p.key for p in selected] == ["InitialPhase", "Phase_1", "Phase_2"]
        if Path(self.Project.Filename.value).stem in self.fail_cases:
            selected[-1].properties["CalculationResult"] = "Failed (2)"
            return "The calculations of the following phases failed: Phase_2"
        for item in selected:
            item.properties["CalculationResult"] = "OK (1)"
        return "OK"

    def view(self, obj):
        self.events.append(("view", obj.key))
        assert obj.properties["Identification"] == '"Service"', "Safety displacement must never be read"
        return self.output_port


class FakeOutput:
    def __init__(self, native):
        self.native = native
        # Intentionally reordered: matching by position or taking the last phase
        # would yield the wrong phase in this fixture.
        self.Phases = [phase("Phase_2", "Safety", 2, "Phase_1", "Safety (6)"),
                       phase("Phase_1", "Service", 1, "InitialPhase", "Plastic (4)"),
                       phase("InitialPhase", "Initial", 0, None, "K0 procedure (0)")]
        self.ResultTypes = SimpleNamespace(Soil=SimpleNamespace(Ux="Ux", Uy="Uy"))
        self.ux, self.uy = [0.003, -0.004], [-0.012, 0.001]

    def echo(self, obj):
        return self.native.echo(obj)

    def getresults(self, obj, result_type, location):
        assert location == "Node"
        if obj.properties["Identification"] != '"Service"':
            raise AssertionError("Read displacement from a non-Service phase")
        return self.ux if result_type == "Ux" else self.uy


class FakeConnection:
    def __init__(self):
        self.native = FakeInput()
        self.output = FakeOutput(self.native)
        self.connections = []
        self.output_closed = 0

    def close_output(self):
        self.output_closed += 1

    def new_server(self, host, port, password):
        self.connections.append((host, port))
        assert host == "localhost"
        assert password == "local-secret"
        if port == 10000:
            return SimpleNamespace(open=self.native.open), self.native
        assert port == self.native.output_port
        return SimpleNamespace(close=self.close_output), self.output

    def adapter(self):
        return runner.PlaxisAdapter(self.new_server, "local-secret", 10000)


class ManifestTests(unittest.TestCase):
    def test_rejects_bool_nonfinite_text_and_precision(self):
        for value in [True, False, float("nan"), float("inf"), "15000", 0.0000001, 1e12]:
            with self.subTest(value=value):
                plan = example()
                plan["cases"][0]["E_ref"] = value
                with self.assertRaises(runner.GeoFlowError):
                    runner.validate_manifest(plan)

    def test_numeric_and_case_bounds(self):
        for key, value in [("E_ref", 0), ("c_ref", -1), ("phi", 50), ("nu", 0.49), ("gamma_unsat", 21), ("gamma_sat", 36)]:
            with self.subTest(key=key):
                plan = example()
                plan["cases"][0][key] = value
                with self.assertRaises(runner.GeoFlowError):
                    runner.validate_manifest(plan)
        for count in [0, 31]:
            plan = example()
            plan["cases"] = [dict(plan["cases"][0], id="CASE-" + str(i)) for i in range(count)]
            with self.assertRaises(runner.GeoFlowError):
                runner.validate_manifest(plan)

    def test_unknown_models_units_fields_and_windows_ids_fail(self):
        mutations = [lambda p: p["units"].update(length="ft"),
                     lambda p: p["model"].update(drainage="Undrained A"),
                     lambda p: p["cases"][0].update(password="secret"),
                     lambda p: p["cases"].append(dict(p["cases"][0], id="case-01")),
                     lambda p: p["cases"][0].update(id="../escaped")]
        for mutation in mutations:
            plan = example()
            mutation(plan)
            with self.assertRaises(runner.GeoFlowError):
                runner.validate_manifest(plan)

    def test_windows_reserved_names_and_browser_text_rules(self):
        for value in ["CON", "Nul", "com1", "LPT9"]:
            plan = example()
            plan["cases"][0]["id"] = value
            with self.subTest(value=value), self.assertRaises(runner.GeoFlowError):
                runner.validate_manifest(plan)
        for value in [" Service", "Service ", "Bad\nname", "A" * 121, "🪨" * 61]:
            plan = example()
            plan["template"]["service_phase"] = value
            with self.subTest(value=value), self.assertRaises(runner.GeoFlowError):
                runner.validate_manifest(plan)

    def test_canonical_small_numbers_integral_floats_and_utf8(self):
        self.assertEqual(runner.canonical_stringify({"small": 0.000001, "n": 30.0, "zero": -0.0, "th": "ดิน"}),
                         '{"n":30,"small":0.000001,"th":"ดิน","zero":0}')
        plan = example()
        alternate = copy.deepcopy(plan)
        alternate["cases"][0]["phi"] = 30.0
        self.assertEqual(runner.manifest_hash(plan), runner.manifest_hash(alternate))
        alternate["cases"][0]["phi"] = 30.000001
        self.assertNotEqual(runner.manifest_hash(plan), runner.manifest_hash(alternate))

    def test_duplicate_json_keys_are_rejected(self):
        text = '{"schema_version":"1.0","schema_version":"1.0"}'
        encoded = base64.b64encode(text.encode()).decode()
        with self.assertRaisesRegex(runner.GeoFlowError, "Duplicate"):
            runner.load_manifest(embedded=encoded)

    def test_dry_run_has_no_connection_or_password_and_no_results(self):
        with tempfile.TemporaryDirectory() as temp:
            plan_file = Path(temp) / "manifest.json"
            plan_file.write_text(json.dumps(example()), encoding="utf-8")
            with patch.object(runner, "_native_factory", side_effect=AssertionError("No connection permitted")), \
                 patch.object(runner, "_password", side_effect=AssertionError("No password permitted")), \
                 redirect_stdout(io.StringIO()) as out:
                code = runner.main(["--manifest", str(plan_file), "--output-dir", str(Path(temp) / "runs")])
            self.assertEqual(code, 0)
            self.assertIn("CASE-01", out.getvalue())
            folder = next((Path(temp) / "runs").iterdir())
            self.assertTrue((folder / "dry-run.json").is_file())
            self.assertFalse((folder / "results.json").exists())


class NativeTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.template = self.root / "reviewed.p2dx"
        self.template.write_bytes(b"original reviewed template")
        self.output = self.root / "results"
        self.plan = example()
        self.fake = FakeConnection()

    def tearDown(self):
        self.temp.cleanup()

    def batch(self):
        return runner.run_batch(self.plan, self.template, self.output, self.fake.adapter, "local-secret")

    def test_completed_service_results_and_raw_srf_remain_review_only(self):
        folder, bundle, code = self.batch()
        self.assertEqual(code, 0)
        result = bundle["cases"][0]
        self.assertEqual((result["settlement_mm"], result["lateral_mm"]), (12, 4))
        self.assertEqual(result["srf_candidate"], 1.7)
        self.assertTrue(result["review_required"])
        self.assertNotIn("passed", result)
        self.assertEqual(self.fake.connections, [("localhost", 10000), ("localhost", 15431)])
        self.assertEqual(self.fake.output_closed, 1)
        self.assertEqual(self.template.read_bytes(), b"original reviewed template")
        events = self.fake.native.events
        self.assertLess(next(i for i, e in enumerate(events) if e[0] == "save"), next(i for i, e in enumerate(events) if e[0] == "setproperties"))
        self.assertNotEqual(next(e[1] for e in events if e[0] == "setproperties"), str(self.template))
        for name in ["results.json", "results.csv", "report.html", "progress-001.json", "CASE-01/result.json", "CASE-01/CASE-01.p2dx"]:
            self.assertTrue((folder / name).is_file(), name)

    def test_failed_safety_nulls_all_numbers_and_does_not_read_output(self):
        self.fake.native.fail_cases.add("CASE-01")
        _, bundle, code = self.batch()
        self.assertEqual(code, 1)
        result = bundle["cases"][0]
        self.assertEqual(result["status"], "failed")
        self.assertTrue(all(result[k] is None for k in ["settlement_mm", "lateral_mm", "srf_candidate"]))
        self.assertFalse(any(event[0] == "view" for event in self.fake.native.events))

    def test_failed_case_does_not_erase_later_or_earlier_cases(self):
        self.plan["cases"] += [dict(self.plan["cases"][0], id="CASE-02"), dict(self.plan["cases"][0], id="CASE-03")]
        self.fake.native.fail_cases.add("CASE-02")
        folder, bundle, code = self.batch()
        self.assertEqual(code, 1)
        self.assertEqual([x["status"] for x in bundle["cases"]], ["completed", "failed", "completed"])
        self.assertEqual(len(list(folder.glob("progress-*.json"))), 3)
        self.assertEqual(self.template.read_bytes(), b"original reviewed template")
        self.assertEqual(len([e for e in self.fake.native.events if e[0] == "open"]), 3)

    def test_save_as_failure_never_changes_material(self):
        self.fake.native.save_as_fails = True
        _, bundle, code = self.batch()
        self.assertEqual(code, 1)
        self.assertEqual(bundle["cases"][0]["status"], "failed")
        self.assertFalse(any(e[0] == "setproperties" for e in self.fake.native.events))
        self.assertEqual(self.template.read_bytes(), b"original reviewed template")

    def test_case_directory_failure_still_writes_complete_final_bundle(self):
        original_mkdir = Path.mkdir
        def refuse_case(path, *args, **kwargs):
            if path.name == "CASE-01":
                raise OSError("Cannot create this case directory")
            return original_mkdir(path, *args, **kwargs)
        with patch.object(Path, "mkdir", refuse_case):
            folder, bundle, code = self.batch()
        self.assertEqual(code, 1)
        self.assertEqual(bundle["cases"][0]["status"], "failed")
        self.assertTrue((folder / "results.json").is_file())
        self.assertTrue((folder / "case-001-failure.json").is_file())

    def test_template_change_stops_later_cases_and_preserves_failure_bundle(self):
        self.plan["cases"].append(dict(self.plan["cases"][0], id="CASE-02"))
        native_calculate = self.fake.native.calculate
        def changed_source():
            self.template.write_bytes(b"external template change")
            return native_calculate()
        self.fake.native.calculate = changed_source
        folder, bundle, code = self.batch()
        self.assertEqual(code, 1)
        self.assertTrue(all(r["status"] == "failed" for r in bundle["cases"]))
        self.assertFalse(bundle["cases"][1]["attempted"])
        self.assertTrue((folder / "results.json").is_file())

    def test_incompatible_units_model_drainage_and_mapping_fail_before_save(self):
        changes = [lambda: self.fake.native.project.update(UnitLength="ft (3)"),
                   lambda: self.fake.native.project.update(ModelType="Full (0)"),
                   lambda: self.fake.native.source_materials[0].properties.update(DrainageType="Undrained A (1)"),
                   lambda: self.fake.native.source_materials[0].properties.update(SoilModel="Hardening Soil (3)"),
                   lambda: self.fake.native.source_materials[0].properties.pop("ERef")]
        for mutate in changes:
            with self.subTest(change=mutate):
                self.fake = FakeConnection()
                mutate()
                _, bundle, code = self.batch()
                self.assertEqual(code, 1)
                self.assertEqual(bundle["cases"][0]["status"], "failed")
                self.assertFalse(any(e[0] == "save" for e in self.fake.native.events))

    def test_phase_type_ancestry_and_duplicate_names_fail_before_writes(self):
        changes = [lambda: self.fake.native.source_phases[1].properties.update(DeformCalcType="Safety (6)"),
                   lambda: self.fake.native.source_phases[1].properties.update(DeformCalcType="Dynamic (7)"),
                   lambda: self.fake.native.source_phases[2].properties.update(PreviousPhase='Phase named "InitialPhase"'),
                   lambda: self.fake.native.source_phases[1].properties.update(PreviousPhase='Phase named "Phase_2"'),
                   lambda: self.fake.native.source_phases[3].properties.update(Identification='"Service"')]
        for mutate in changes:
            with self.subTest(change=mutate):
                self.fake = FakeConnection()
                mutate()
                _, bundle, code = self.batch()
                self.assertEqual(code, 1)
                self.assertFalse(any(e[0] == "setproperties" for e in self.fake.native.events))

    def test_initial_phase_is_not_service(self):
        self.plan["template"]["service_phase"] = "Initial"
        _, bundle, _ = self.batch()
        self.assertIn("InitialPhase", bundle["cases"][0]["message"])

    def test_inherited_dilatancy_must_be_compatible(self):
        self.fake.native.source_materials[0].properties["psi"] = "35 °"
        _, bundle, code = self.batch()
        self.assertEqual(code, 1)
        self.assertIn("psi", bundle["cases"][0]["message"])
        self.assertFalse(any(e[0] == "setproperties" for e in self.fake.native.events))

    def test_documented_property_and_reached_aliases_are_audited(self):
        props = self.fake.native.source_materials[0].properties
        props["Eref"] = props.pop("ERef")
        props["cref"] = props.pop("cRef")
        self.fake.native.source_phases[2].Reached.properties = {"ReachedMsf": "1.65"}
        _, bundle, code = self.batch()
        self.assertEqual(code, 0)
        audit = bundle["cases"][0]["audit"]
        self.assertEqual(audit["property_mapping"]["E_ref"], "Eref")
        self.assertEqual(audit["srf_property"], "Reached.ReachedMsf")

    def test_unknown_validation_feedback_fails_closed(self):
        self.fake.native.validation_feedback = "Validation unavailable in this version"
        _, bundle, code = self.batch()
        self.assertEqual(code, 1)
        self.assertIn("validation", bundle["cases"][0]["message"])
        self.assertFalse(any(e[0] == "calculate" for e in self.fake.native.events))

    def test_no_empty_nonfinite_or_mismatched_outputs_are_completed(self):
        for ux, uy in [([], []), ([0.1], [float("nan")]), ([0.1], [float("inf")]), ([0.1], [0.2, 0.3]), ("not found", [0.1])]:
            with self.subTest(ux=ux, uy=uy):
                self.fake = FakeConnection()
                self.fake.output.ux, self.fake.output.uy = ux, uy
                _, bundle, code = self.batch()
                self.assertEqual(code, 1)
                self.assertIsNone(bundle["cases"][0]["settlement_mm"])
                self.assertEqual(self.fake.output_closed, 1)

    def test_uplift_is_not_reported_as_negative_settlement(self):
        self.fake.output.uy = [0.01, 0.02]
        _, bundle, code = self.batch()
        self.assertEqual(code, 0)
        self.assertEqual(bundle["cases"][0]["settlement_mm"], 0)

    def test_duplicate_output_service_is_rejected(self):
        self.fake.output.Phases.append(copy.deepcopy(self.fake.output.Phases[1]))
        _, bundle, code = self.batch()
        self.assertEqual(code, 1)
        self.assertIn("exactly one", bundle["cases"][0]["message"])

    def test_missing_native_dependency_yields_only_failed_nulls(self):
        def unavailable():
            raise ImportError("plxscripting unavailable; password=local-secret")
        folder, bundle, code = runner.run_batch(self.plan, self.template, self.output, unavailable, "local-secret")
        self.assertEqual(code, 1)
        self.assertEqual(bundle["cases"][0]["status"], "failed")
        self.assertIsNone(bundle["cases"][0]["srf_candidate"])
        self.assertNotIn("local-secret", (folder / "results.json").read_text())
        self.assertIn("[redacted]", bundle["cases"][0]["message"])

    def test_inspection_does_not_save_or_calculate(self):
        result = self.fake.adapter().inspect(self.template, self.plan)
        self.assertTrue(result["compatible"])
        self.assertEqual([e[0] for e in self.fake.native.events], ["open"])
        self.assertEqual(result["materials"][0]["identification"], "Foundation")

    def test_output_overlap_and_existing_files_rejected(self):
        for output in [self.template, self.root, Path(str(self.template) + "dat") / "results"]:
            with self.subTest(path=output), self.assertRaises(runner.GeoFlowError):
                runner.validate_paths(self.template, output)
        existing = self.root / "do-not-overwrite.txt"
        existing.write_text("kept", encoding="utf-8")
        with self.assertRaises(FileExistsError):
            runner.write_new(existing, "overwritten")
        self.assertEqual(existing.read_text(), "kept")

    def test_csv_formula_and_html_injection_are_escaped(self):
        self.plan["cases"][0]["name"] = '=HYPERLINK("https://invalid")'
        self.plan["project"]["name"] = '<script>alert("x")</script>'
        folder, bundle, _ = self.batch()
        report = (folder / "report.html").read_text()
        self.assertNotIn('<script>', report)
        self.assertIn('&lt;script&gt;', report)
        csv_text = (folder / "results.csv").read_text()
        self.assertIn("'=HYPERLINK", csv_text)
        self.assertNotIn("local-secret", csv_text)


if __name__ == "__main__":
    unittest.main()
