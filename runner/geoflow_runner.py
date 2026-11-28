#!/usr/bin/env python3
"""GeoFlow: local, template-based PLAXIS automation. Python 3.9+, stdlib only.

Dry-run has no PLAXIS dependency. Native execution additionally needs the
plxscripting wrapper supplied for the installed PLAXIS version. Live integration
has NOT been verified in this repository's development environment.

Official API references (not an assertion of tested version compatibility):
  Bentley KB0108870: new_server / localhost Input and Output connections
  Bentley KB0108825: s_i.open(), g_i.save(path)
  Bentley KB0108707: echo(), property names, CalculationResult = OK (1)
  Bentley KB0108598: PreviousPhase, Reached.ReachedMsf
  Bentley KB0109399: gotostages(), calculate(), Project.Filename
  Bentley KB0108883: validate(material, 'errors')
  Bentley KB0108976: getresults(phase, ResultTypes.Soil.Ux, 'Node')
  Bentley KB0107771: Output Identification / legacy Caption
  Bentley KB0050025: reached SRF requires plateau/mechanism review

Unrecognized native labels/properties fail explicitly; they are never replaced
with guessed indices or default values. Tests exercise a mock API, not PLAXIS.
"""

import argparse
import base64
import csv
import datetime as dt
from decimal import Decimal
import getpass
import hashlib
import html
import io
import json
import math
import os
from pathlib import Path
import re
import sys
import tempfile


EMBEDDED_MANIFEST_B64 = None
RUNNER_VERSION = "0.1.0"
ID_RE = re.compile(r"[A-Za-z0-9_-]{1,40}\Z", re.ASCII)
RESERVED_ID_RE = re.compile(r"(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])\Z", re.IGNORECASE)
JS_TRIM_CHARS = " \t\n\r\v\f\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"
PROPERTY_ALIASES = {
    "E_ref": ("ERef", "Eref"),
    "c_ref": ("cRef", "cref"),
    "phi": ("phi",),
    "nu": ("nu",),
    "gamma_unsat": ("gammaUnsat",),
    "gamma_sat": ("gammaSat",),
}
SERVICE_TYPES = {
    "plastic", "consolidation", "fully coupled flow-deformation",
    "fully coupled flow deformation",
}
REVIEW_MESSAGE = (
    "Review Safety convergence, the SRF plateau, mesh sensitivity and failure "
    "mechanism in PLAXIS Output. Raw reached SRF is not an accepted factor of safety."
)


class GeoFlowError(Exception):
    """Expected validation, compatibility or execution failure."""


def utc_now():
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def _text(value, path, allow_empty=False, max_length=120):
    if not isinstance(value, str) or (not allow_empty and not value.strip(JS_TRIM_CHARS)):
        raise GeoFlowError(path + ": expected a nonempty string")
    try:
        value.encode("utf-8")
    except UnicodeEncodeError as exc:
        raise GeoFlowError(path + ": invalid Unicode text") from exc
    if len(value.encode("utf-16-le")) // 2 > max_length:
        raise GeoFlowError(path + ": text exceeds the maximum length of " + str(max_length))
    if value != value.strip(JS_TRIM_CHARS) or re.search(r"[\x00-\x1f\x7f]", value):
        raise GeoFlowError(path + ": remove surrounding whitespace and control characters")
    return value


def _number(value, path, precision=True):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise GeoFlowError(path + ": expected a JSON number, not text or boolean")
    if not math.isfinite(value) or abs(value) >= 1e12:
        raise GeoFlowError(path + ": expected a finite number with magnitude below 1e12")
    if precision and Decimal(str(value)).normalize().as_tuple().exponent < -6:
        raise GeoFlowError(path + ": use at most six decimal places")
    return value


def _object(value, path, required, optional=()):
    if not isinstance(value, dict):
        raise GeoFlowError(path + ": expected an object")
    missing = set(required) - set(value)
    extra = set(value) - set(required) - set(optional)
    if missing:
        raise GeoFlowError(path + ": missing " + ", ".join(sorted(missing)))
    if extra:
        raise GeoFlowError(path + ": unsupported fields " + ", ".join(sorted(extra)))


def validate_manifest(plan):
    """Fail closed before imports, connections, file writes or native mutations."""
    _object(plan, "manifest", ("schema_version", "project", "template", "model", "units", "criteria", "cases"))
    if plan["schema_version"] != "1.0":
        raise GeoFlowError("schema_version: only 1.0 is supported")
    _object(plan["project"], "project", ("id", "name", "engineer", "revision"))
    for key, value in plan["project"].items():
        _text(value, "project." + key, allow_empty=(key == "engineer"), max_length=40 if key in ("id", "revision") else 120)
    if not ID_RE.fullmatch(plan["project"]["id"]) or RESERVED_ID_RE.fullmatch(plan["project"]["id"]):
        raise GeoFlowError("project.id: use 1–40 ASCII letters, digits, hyphens or underscores")
    _object(plan["template"], "template", ("material", "service_phase", "safety_phase"))
    for key, value in plan["template"].items():
        _text(value, "template." + key)
    if plan["template"]["service_phase"] == plan["template"]["safety_phase"]:
        raise GeoFlowError("template: Service and Safety must be distinct phases")
    expected_model = {"dimension": "2D", "soil_model": "Mohr-Coulomb", "drainage": "Drained"}
    if plan["model"] != expected_model:
        raise GeoFlowError("model: only 2D / Mohr-Coulomb / Drained is supported")
    if plan["units"] != {"length": "m", "force": "kN", "stress": "kPa", "angle": "deg"}:
        raise GeoFlowError("units: require m, kN, kPa and deg")
    _object(plan["criteria"], "criteria", ("srf_target", "settlement_limit_mm", "lateral_limit_mm"))
    for key, value in plan["criteria"].items():
        _number(value, "criteria." + key)
        if value <= (1 if key == "srf_target" else 0):
            raise GeoFlowError("criteria." + key + ": value is below the permitted lower bound")
    cases = plan["cases"]
    if not isinstance(cases, list) or not 1 <= len(cases) <= 30:
        raise GeoFlowError("cases: provide 1–30 cases")
    seen = set()
    for i, case in enumerate(cases):
        path = "cases[{}]".format(i)
        _object(case, path, ("id", "name", *PROPERTY_ALIASES))
        _text(case["id"], path + ".id", max_length=40)
        _text(case["name"], path + ".name")
        if not ID_RE.fullmatch(case["id"]) or RESERVED_ID_RE.fullmatch(case["id"]) or case["id"].casefold() in seen:
            raise GeoFlowError(path + ".id: IDs must be valid and unique (including on Windows)")
        seen.add(case["id"].casefold())
        for key in PROPERTY_ALIASES:
            _number(case[key], path + "." + key)
        valid = (case["E_ref"] > 0 and case["c_ref"] >= 0 and
                 0 <= case["phi"] < 50 and 0 <= case["nu"] < 0.49 and
                 0 < case["gamma_unsat"] <= case["gamma_sat"] <= 35)
        if not valid:
            raise GeoFlowError(path + ": invalid stiffness, strength, Poisson ratio or unit weights")
    return plan


def canonical_stringify(value):
    """Contract encoding: fixed numeric decimals, UTF-8 strings, sorted keys."""
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, str):
        return json.dumps(value, ensure_ascii=False)
    if isinstance(value, (int, float)):
        _number(value, "canonical number")
        if value == 0:
            return "0"
        return format(Decimal(str(value)), "f").rstrip("0").rstrip(".") if not float(value).is_integer() else str(int(value))
    if isinstance(value, list):
        return "[" + ",".join(canonical_stringify(item) for item in value) + "]"
    if isinstance(value, dict) and all(isinstance(k, str) for k in value):
        return "{" + ",".join(canonical_stringify(k) + ":" + canonical_stringify(value[k]) for k in sorted(value)) + "}"
    raise GeoFlowError("Cannot canonically encode this value")


def manifest_hash(plan):
    validate_manifest(plan)
    return hashlib.sha256(canonical_stringify(plan).encode("utf-8")).hexdigest()


def _reject_duplicate_keys(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise GeoFlowError("Duplicate JSON object key: " + key)
        result[key] = value
    return result


def load_manifest(path=None, embedded=None):
    if path is not None:
        text = Path(path).read_text(encoding="utf-8-sig")
    elif embedded is not None:
        try:
            text = base64.b64decode(embedded, validate=True).decode("utf-8")
        except (ValueError, UnicodeError) as exc:
            raise GeoFlowError("Embedded manifest is not valid base64 UTF-8 JSON") from exc
    else:
        raise GeoFlowError("Provide --manifest plan.json or download a runner with an embedded plan")
    try:
        plan = json.loads(text, object_pairs_hook=_reject_duplicate_keys,
                          parse_constant=lambda item: (_ for _ in ()).throw(GeoFlowError("Invalid JSON number: " + item)))
    except (ValueError, TypeError) as exc:
        raise GeoFlowError("Cannot parse manifest JSON: " + str(exc)) from exc
    return validate_manifest(plan)


def file_sha256(path):
    digest = hashlib.sha256()
    with Path(path).open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _within(path, parent):
    try:
        path.relative_to(parent)
        return True
    except ValueError:
        return False


def validate_paths(template, output_dir):
    template = Path(template).expanduser().resolve(strict=True)
    if not template.is_file() or template.suffix.lower() != ".p2dx":
        raise GeoFlowError("Template must be an existing .p2dx file")
    base = Path(output_dir).expanduser().resolve()
    # Native files may have a .p2dxdat companion folder. Never write into it,
    # the template itself, or an output tree which contains the source template.
    companions = (Path(str(template) + "dat"), template.with_suffix(".p2dxdat"))
    if base == template or _within(template, base) or any(_within(base, p) for p in companions):
        raise GeoFlowError("Output directory overlaps the template or its companion data; choose a separate directory")
    if base.exists() and not base.is_dir():
        raise GeoFlowError("Output directory is not a directory")
    return template, base


def create_run_dir(output_dir):
    base = Path(output_dir).expanduser().resolve()
    base.mkdir(parents=True, exist_ok=True)
    stamp = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    return Path(tempfile.mkdtemp(prefix="geoflow-" + stamp + "-", dir=str(base)))


def write_new(path, text):
    """Exclusive creation protects prior runs and case checkpoints."""
    with Path(path).open("x", encoding="utf-8", newline="") as handle:
        handle.write(text)
        handle.flush()
        os.fsync(handle.fileno())


def write_json(path, value):
    write_new(path, json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + "\n")


def _echo_properties(text):
    if not isinstance(text, str):
        raise GeoFlowError("Native echo returned an unsupported response type")
    properties = {}
    for line in text.splitlines():
        match = re.match(r"^\s*([A-Za-z][A-Za-z0-9_]*)\s*:\s*(.*?)\s*$", line)
        if match and match.group(2):
            key, value = match.groups()
            if key in properties and properties[key] != value:
                # Unrelated nested values can share names. Relevant ambiguous
                # values are rejected when selected rather than guessed.
                properties[key] = None
            else:
                properties[key] = value
    return properties


def _required(properties, name):
    value = properties.get(name)
    if value is None:
        raise GeoFlowError("Missing or ambiguous native property: " + name + "; run --inspect with the installed PLAXIS version")
    return value


def _label(text):
    value = re.sub(r"\s*\(-?\d+\)\s*$", "", str(text)).strip()
    if value.startswith('"') and value.endswith('"'):
        try:
            value = json.loads(value)
        except ValueError as exc:
            raise GeoFlowError("Unsupported quoted native label") from exc
    return value


def _alias(properties, names):
    found = [name for name in names if name in properties]
    if not found:
        raise GeoFlowError("No supported native property found: " + "/".join(names))
    values = [_required(properties, name) for name in found]
    if any(value != values[0] for value in values[1:]):
        raise GeoFlowError("Conflicting native aliases: " + "/".join(found))
    return found[0], values[0]


def _echo_number(text, name):
    match = re.match(r"^([-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?)(?:\s|$)", str(text))
    if not match:
        raise GeoFlowError("Invalid native numeric value for " + name)
    return _number(float(match.group(1)), name, precision=False)


def _object_key(text):
    match = re.search(r'^\s*\w+\s+named\s+"([^"\r\n]+)"', text, flags=re.MULTILINE)
    if not match:
        raise GeoFlowError("Native echo has no recognized object name; cannot map phases safely")
    return match.group(1)


def _previous_key(properties):
    text = properties.get("PreviousPhase", "")
    if not text or text in ("None", "", '""'):
        return None
    match = re.search(r'named\s+"([^"\r\n]+)"', text)
    if match:
        return match.group(1)
    raise GeoFlowError("Unsupported PreviousPhase representation; run --inspect")


def _read_value(obj, name):
    value = getattr(obj, name)
    return value.value if hasattr(value, "value") else value


class PlaxisAdapter:
    """Narrow documented API adapter; every native write targets a new copy."""

    def __init__(self, new_server, password, input_port=10000):
        self.new_server = new_server
        self.password = password
        self.s_i, self.g_i = new_server("localhost", input_port, password=password)

    def _record(self, obj, material=False):
        echo = self.g_i.echo(obj)
        properties = _echo_properties(echo)
        name_alias, name = _alias(properties, ("Identification", "MaterialName") if material else ("Identification",))
        return {"object": obj, "native_name": _object_key(echo), "identification": _label(name),
                "identification_property": name_alias, "properties": properties}

    def open_template(self, template):
        self.s_i.open(str(template))
        current = Path(str(_read_value(self.g_i.Project, "Filename"))).resolve()
        if os.path.normcase(str(current)) != os.path.normcase(str(template)):
            raise GeoFlowError("PLAXIS did not open the requested template; no properties were changed")

    def inventory(self):
        project = _echo_properties(self.g_i.echo())
        # Some versions list model settings under Model rather than Project.
        # Both are native objects; absent/ambiguous labels remain hard errors.
        if "ModelType" not in project:
            try:
                model = _echo_properties(self.g_i.echo(self.g_i.Model))
            except Exception as exc:
                project["ModelTypeReadError"] = _safe_error(exc, self.password)
            else:
                if "ModelType" in model:
                    project["ModelType"] = model["ModelType"]
        materials = [self._record(item, material=True) for item in self.g_i.Materials[:]]
        phases = [self._record(item) for item in self.g_i.Phases[:]]
        return project, materials, phases

    def inspect(self, template, plan=None):
        self.open_template(template)
        project, materials, phases = self.inventory()
        report = {
            "runner_version": RUNNER_VERSION,
            "live_integration": "unverified by this project's development tests",
            "project_properties": project,
            "materials": [{k: v for k, v in item.items() if k != "object"} for item in materials],
            "phases": [{k: v for k, v in item.items() if k != "object"} for item in phases],
            "compatible": None,
            "compatibility_scope": "Native labels, mappings, units, phase ancestry and selected material validation only; calculation and Output integration are not verified by inspection.",
            "message": "Use exact Identification values in the manifest. No calculation or model write was performed.",
        }
        if plan is not None:
            try:
                context = self.validate_native(plan, (project, materials, phases))
                self._validate_material(context["material"]["object"])
                report["compatible"] = True
                report["mapping"] = context["audit"]
            except GeoFlowError as exc:
                report["compatible"] = False
                report["message"] = str(exc)
        return report

    def validate_native(self, plan, inventory=None):
        project, materials, phases = inventory or self.inventory()
        model_type = _label(_required(project, "ModelType"))
        if model_type.lower() not in ("plane strain", "planestrain", "axisymmetry", "axisymmetric"):
            raise GeoFlowError("Unsupported native ModelType: " + model_type + "; a 2D model is required")
        if _label(_required(project, "UnitLength")) != "m" or _label(_required(project, "UnitForce")) != "kN":
            raise GeoFlowError("Native model units must be m and kN before any parameter write")

        def exact(items, identification, role):
            matches = [item for item in items if item["identification"] == identification]
            if len(matches) != 1:
                raise GeoFlowError(role + " Identification must match exactly one native object: " + identification)
            return matches[0]

        target = plan["template"]
        material = exact(materials, target["material"], "Material")
        props = material["properties"]
        if _label(_required(props, "SoilModel")) != "Mohr-Coulomb":
            raise GeoFlowError("Selected native material is not Mohr-Coulomb")
        if _label(_required(props, "DrainageType")) != "Drained":
            raise GeoFlowError("Selected native material is not Drained")
        mapping = {key: _alias(props, names)[0] for key, names in PROPERTY_ALIASES.items()}
        psi = _echo_number(_required(props, "psi"), "psi")
        if any(psi > case["phi"] for case in plan["cases"]):
            raise GeoFlowError("Inherited material psi exceeds a case phi; review template dilatancy or adjust the study")
        service = exact(phases, target["service_phase"], "Service phase")
        safety = exact(phases, target["safety_phase"], "Safety phase")
        if service["native_name"] == "InitialPhase" or _echo_number(_required(service["properties"], "Number"), "phase Number") == 0:
            raise GeoFlowError("InitialPhase cannot be the Service phase")
        if _label(_required(service["properties"], "DeformCalcType")).lower() not in SERVICE_TYPES:
            raise GeoFlowError("Service must be a supported physical deformation phase, never Safety or flow-only")
        if _label(_required(safety["properties"], "DeformCalcType")) != "Safety":
            raise GeoFlowError("Designated Safety phase is not a native Safety calculation")
        if _previous_key(safety["properties"]) != service["native_name"]:
            raise GeoFlowError("Safety must start directly from the designated Service phase")
        by_key = {item["native_name"]: item for item in phases}
        if len(by_key) != len(phases):
            raise GeoFlowError("Duplicate native phase names")
        chain, seen, current = [], set(), safety
        while current is not None:
            key = current["native_name"]
            if key in seen:
                raise GeoFlowError("Native phase ancestry contains a cycle")
            seen.add(key)
            chain.append(current)
            if current is not safety and _label(_required(current["properties"], "DeformCalcType")) == "Safety":
                raise GeoFlowError("Service ancestry includes a Safety phase; physical results are not usable")
            prev = _previous_key(current["properties"])
            if prev is None:
                if key != "InitialPhase" and _echo_number(_required(current["properties"], "Number"), "phase Number") != 0:
                    raise GeoFlowError("Phase ancestry does not terminate at InitialPhase")
                break
            if prev not in by_key:
                raise GeoFlowError("Unknown ancestor phase: " + prev)
            current = by_key[prev]
        chain.reverse()
        return {"material": material, "service": service, "safety": safety, "phases": phases,
                "chain": chain, "mapping": mapping,
                "audit": {"model_type": model_type, "unit_length": "m", "unit_force": "kN",
                          "material_identification": material["identification"], "property_mapping": mapping,
                          "retained_psi_deg": psi, "service_phase": service["identification"],
                          "safety_phase": safety["identification"],
                          "calculation_chain": [item["identification"] for item in chain]}}

    def _save_copy(self, case_path):
        if case_path.exists() or any(case_path.parent.iterdir()):
            raise GeoFlowError("Refusing to overwrite an existing native case model")
        self.g_i.save(str(case_path))
        self._assert_copy(case_path)

    def _assert_copy(self, case_path):
        current = Path(str(_read_value(self.g_i.Project, "Filename"))).resolve()
        if not case_path.is_file() or os.path.normcase(str(current)) != os.path.normcase(str(case_path)):
            raise GeoFlowError("Native Save As did not create the expected case copy; no material write is permitted")

    def _validate_material(self, material):
        feedback = self.g_i.validate(material, "errors")
        # Empty filtered feedback has no error entries. Unknown nonempty feedback
        # is rejected rather than guessed to mean success in another version.
        if feedback not in ("", [], ()):
            raise GeoFlowError("Native material validation returned errors or an unrecognized response: " + str(feedback))

    def run_case(self, plan, case, template, case_dir):
        self.open_template(template)
        context = self.validate_native(plan)
        case_path = case_dir / (case["id"] + ".p2dx")
        self._save_copy(case_path)
        material = context["material"]["object"]
        arguments = []
        for key, native_name in context["mapping"].items():
            arguments.extend((native_name, case[key]))
        self._assert_copy(case_path)
        self.g_i.setproperties(material, *arguments)
        self._validate_material(material)
        # Read back all six writes. Rounding in the native UI is not assumed to
        # mean the requested value has been accepted by the scripting API.
        after = _echo_properties(self.g_i.echo(material))
        for key, native_name in context["mapping"].items():
            actual = _echo_number(_required(after, native_name), native_name)
            if not math.isclose(actual, case[key], rel_tol=1e-10, abs_tol=1e-10):
                raise GeoFlowError("Native property readback differs for " + native_name)
        self.g_i.gotostages()
        selected = {item["native_name"] for item in context["chain"]}
        for item in context["phases"]:
            desired = item["native_name"] in selected
            self.g_i.set(item["object"].ShouldCalculate, desired)
            if _read_value(item["object"], "ShouldCalculate") is not desired:
                raise GeoFlowError("Cannot verify native ShouldCalculate for " + item["identification"])
        feedback = self.g_i.calculate()
        self._assert_copy(case_path)
        self.g_i.save(str(case_path))
        statuses = {}
        for item in context["chain"]:
            properties = _echo_properties(self.g_i.echo(item["object"]))
            status = _required(properties, "CalculationResult")
            statuses[item["identification"]] = status
            if str(status).strip() not in ("OK (1)", "1"):
                raise GeoFlowError("Calculation not converged for " + item["identification"] + ": " + status)
        if str(feedback).strip() != "OK":
            raise GeoFlowError("PLAXIS calculation returned an unrecognized or failed response: " + str(feedback))
        safety_obj = context["safety"]["object"]
        reached = _echo_properties(self.g_i.echo(safety_obj.Reached))
        srf_name, raw_srf = _alias(reached, ("SumMsf", "ReachedMsf"))
        srf = _echo_number(raw_srf, "Reached." + srf_name)
        if srf <= 0:
            raise GeoFlowError("Reached SRF must be positive and finite")
        # g_i.view returns the actual Output port. Never assume Input+1.
        output_port = self.g_i.view(context["service"]["object"])
        if isinstance(output_port, bool) or not isinstance(output_port, int) or not 1 <= output_port <= 65535:
            raise GeoFlowError("PLAXIS view() did not return a valid Output server port")
        s_o, g_o = self.new_server("localhost", output_port, password=self.password)
        try:
            output_phases = []
            for phase in g_o.Phases[:]:
                props = _echo_properties(g_o.echo(phase))
                alias, identification = _alias(props, ("Identification", "Caption"))
                if _label(identification) == plan["template"]["service_phase"]:
                    output_phases.append((phase, alias))
            if len(output_phases) != 1:
                raise GeoFlowError("Output Service Identification must match exactly one phase")
            output_phase, phase_alias = output_phases[0]
            ux = self._results(g_o, output_phase, "Ux")
            uy = self._results(g_o, output_phase, "Uy")
            if len(ux) != len(uy):
                raise GeoFlowError("Service Ux/Uy result arrays have inconsistent node counts")
        finally:
            s_o.close()
        audit = dict(context["audit"])
        audit.update({"native_model": str(case_path), "calculation_statuses": statuses,
                      "srf_property": "Reached." + srf_name, "output_phase_property": phase_alias,
                      "service_soil_node_count": len(ux),
                      "displacement_scope": "all soil nodes in the designated physical Service phase; relative to template reset settings"})
        return {"case_id": case["id"], "status": "completed", "settlement_mm": max(0.0, -min(uy)) * 1000,
                "lateral_mm": max(abs(value) for value in ux) * 1000, "srf_candidate": srf,
                "review_required": True, "attempted": True, "message": REVIEW_MESSAGE, "audit": audit}

    @staticmethod
    def _results(g_o, phase, direction):
        raw = g_o.getresults(phase, getattr(g_o.ResultTypes.Soil, direction), "Node")
        if isinstance(raw, (str, bytes)):
            raise GeoFlowError("No numeric Service " + direction + " results were returned")
        try:
            values = list(raw)
        except TypeError as exc:
            raise GeoFlowError("Unsupported Service result collection") from exc
        if not values:
            raise GeoFlowError("Service result arrays are empty")
        return [_number(value, "Service " + direction, precision=False) for value in values]


def failed_case(case_id, message, attempted=False):
    return {"case_id": case_id, "status": "failed", "settlement_mm": None, "lateral_mm": None,
            "srf_candidate": None, "review_required": True, "attempted": attempted, "message": message}


def _safe_error(error, password=""):
    message = str(error) or error.__class__.__name__
    if password:
        message = message.replace(password, "[redacted]")
    return message[:4000]


def _csv_cell(value):
    if value is None:
        return ""
    if isinstance(value, str) and (value.lstrip().startswith(("=", "+", "-", "@")) or value.startswith(("\t", "\r", "\n"))):
        return "'" + value
    return value


def results_csv(bundle, plan):
    stream = io.StringIO(newline="")
    writer = csv.writer(stream)
    writer.writerow(["case_id", "case_name", "status", "settlement_mm", "lateral_mm", "srf_candidate", "review_required", "message"])
    names = {case["id"]: case["name"] for case in plan["cases"]}
    for result in bundle["cases"]:
        row = [result["case_id"], names[result["case_id"]], result["status"], result["settlement_mm"],
               result["lateral_mm"], result["srf_candidate"], True, result["message"]]
        writer.writerow([_csv_cell(value) for value in row])
    return "\ufeff" + stream.getvalue()


def report_html(bundle, plan):
    escape = lambda value: html.escape(str(value), quote=True)
    rows = []
    for item in bundle["cases"]:
        cells = [item["case_id"], item["status"], item["settlement_mm"], item["lateral_mm"], item["srf_candidate"], item["message"]]
        rows.append("<tr>" + "".join("<td>" + ("—" if v is None else escape(v)) + "</td>" for v in cells) + "</tr>")
    return """<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>GeoFlow engineering review</title><style>body{font:16px/1.5 system-ui,sans-serif;margin:36px;color:#173b39;max-width:1200px}h1{font-size:30px}aside{padding:18px;background:#fff2d7;border-left:4px solid #ac6b00}table{border-collapse:collapse;width:100%;margin:24px 0}td,th{padding:10px;border:1px solid #ccd8d5;text-align:left;vertical-align:top}code{overflow-wrap:anywhere}dt{font-weight:700}dd{margin:0 0 12px}@media print{body{margin:12px;font-size:11px}}</style>
<h1>GeoFlow · Engineering review</h1><h2>""" + escape(plan["project"]["name"]) + """</h2><aside><strong>Engineering review required for every case.</strong>
Completed means native calculations were reported as converged. It is not design approval. Raw reached SRF is a candidate value requiring plateau and failure-mechanism review. Displacements are extrema over all soil nodes in the selected Service phase, relative to the template's displacement-reset settings. They do not identify a particular asset or monitoring point.</aside>
<dl><dt>Generated (UTC)</dt><dd>""" + escape(bundle["generated_at"]) + "</dd><dt>Manifest SHA-256</dt><dd><code>" + escape(bundle["plan_sha256"]) + "</code></dd><dt>Template file SHA-256 (.p2dx only)</dt><dd><code>" + escape(bundle["template_sha256"]) + """</code></dd></dl>
<p>The template file hash does not include companion data, solver version or the full execution environment. Live integration is unverified by the repository's mock tests.</p>
<p>User-entered review criteria: SRF target """ + escape(plan["criteria"]["srf_target"]) + "; settlement limit " + escape(plan["criteria"]["settlement_limit_mm"]) + " mm; lateral limit " + escape(plan["criteria"]["lateral_limit_mm"]) + """ mm. These are project inputs, not code-mandated acceptance limits.</p>
<table><thead><tr><th>Case</th><th>Calculation</th><th>Settlement (mm)</th><th>Lateral (mm)</th><th>Raw SRF candidate</th><th>Review / failure message</th></tr></thead><tbody>""" + "".join(rows) + """</tbody></table>
<h2>Review before use</h2><p>Check the geometry, loads, groundwater, material assignment, drainage assumptions, construction sequence, mesh convergence, displacement references and the physical failure mechanism in the saved native case models. Consult the JSON audit for native property and phase mappings.</p></html>"""


def save_bundle(run_dir, bundle, plan):
    write_json(run_dir / "results.json", bundle)
    write_new(run_dir / "results.csv", results_csv(bundle, plan))
    write_new(run_dir / "report.html", report_html(bundle, plan))


def run_batch(plan, template, output_dir, adapter_factory, password=""):
    """Persist each case before continuing; infrastructure failures never make numbers."""
    validate_manifest(plan)
    template, base = validate_paths(template, output_dir)
    original_hash = file_sha256(template)
    run_dir = create_run_dir(base)
    write_json(run_dir / "manifest.json", plan)
    bundle = {"schema_version": "1.0", "source": "plaxis", "project_id": plan["project"]["id"],
              "plan_sha256": manifest_hash(plan), "generated_at": utc_now(), "template_sha256": original_hash,
              "template_hash_scope": "source .p2dx file only; excludes companion files and solver environment",
              "runner_version": RUNNER_VERSION,
              "cases": [failed_case(case["id"], "Not attempted") for case in plan["cases"]]}
    exit_code, adapter = 0, None
    try:
        adapter = adapter_factory()
    except Exception as exc:
        message = "Native connection unavailable: " + _safe_error(exc, password)
        bundle["cases"] = [failed_case(case["id"], message) for case in plan["cases"]]
        exit_code = 1
    if adapter is not None:
        for index, case in enumerate(plan["cases"]):
            interrupted = False
            case_dir = run_dir / case["id"]
            case_dir_created = False
            try:
                case_dir.mkdir(exist_ok=False)
                case_dir_created = True
                if file_sha256(template) != original_hash:
                    raise GeoFlowError("Source template changed during the batch; execution stopped")
                result = adapter.run_case(plan, case, template, case_dir)
                if file_sha256(template) != original_hash:
                    raise GeoFlowError("Source template changed during native execution; results require investigation")
            except KeyboardInterrupt:
                result = failed_case(case["id"], "Interrupted. The native solver may still be running; inspect PLAXIS before another run.", True)
                interrupted, exit_code = True, 130
            except Exception as exc:
                result = failed_case(case["id"], _safe_error(exc, password), True)
                exit_code = 1
            bundle["cases"][index] = result
            result_path = case_dir / "result.json" if case_dir_created else run_dir / ("case-{:03d}-failure.json".format(index + 1))
            write_json(result_path, result)
            write_json(run_dir / ("progress-{:03d}.json".format(index + 1)), bundle)
            try:
                source_changed = file_sha256(template) != original_hash
            except OSError:
                source_changed = True
            if interrupted or source_changed:
                for remaining in range(index + 1, len(plan["cases"])):
                    bundle["cases"][remaining] = failed_case(plan["cases"][remaining]["id"], "Not attempted after interruption or source-template change")
                break
    bundle["generated_at"] = utc_now()
    save_bundle(run_dir, bundle, plan)
    return run_dir, bundle, exit_code


def _native_factory(password, input_port):
    try:
        from plxscripting.easy import new_server
    except ImportError as exc:
        raise GeoFlowError("plxscripting is unavailable. Run with the Python environment supplied for your installed PLAXIS version; no native results were generated.") from exc
    return PlaxisAdapter(new_server, password, input_port)


def _password():
    password = os.environ.get("PLAXIS_PASSWORD")
    if password is None:
        password = getpass.getpass("Local PLAXIS Remote Scripting password: ")
    if not password:
        raise GeoFlowError("A nonempty Remote Scripting password is required")
    return password


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--manifest", help="UTF-8 manifest JSON; overrides an embedded manifest")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true", help="Validate and write a plan without connecting (default)")
    mode.add_argument("--inspect", action="store_true", help="Read exact template identifications and compatibility; no model write")
    mode.add_argument("--run", action="store_true", help="Explicitly calculate native copies of an engineer-reviewed template")
    parser.add_argument("--template", help="Full path to an existing reviewed .p2dx template")
    parser.add_argument("--input-port", type=int, default=10000, help="Local Input Remote Scripting port (default: 10000)")
    parser.add_argument("--output-dir", default="geoflow-runs", help="Separate output parent directory; a new unique run folder is always created")
    args = parser.parse_args(argv)
    secret = ""
    try:
        if not 1 <= args.input_port <= 65535:
            raise GeoFlowError("--input-port must be between 1 and 65535")
        if (args.inspect or args.run) and not args.template:
            raise GeoFlowError("--template is required for --inspect and --run")
        has_manifest = args.manifest is not None or EMBEDDED_MANIFEST_B64 is not None
        plan = load_manifest(args.manifest, EMBEDDED_MANIFEST_B64) if has_manifest or not args.inspect else None
        if args.inspect:
            template, base = validate_paths(args.template, args.output_dir)
            before = file_sha256(template)
            secret = _password()
            adapter = _native_factory(secret, args.input_port)
            result = adapter.inspect(template, plan)
            if file_sha256(template) != before:
                raise GeoFlowError("Template file changed while being inspected")
            run_dir = create_run_dir(base)
            write_json(run_dir / "inspection.json", result)
            print(json.dumps({"mode": "inspect", "output_dir": str(run_dir), "inspection": result}, ensure_ascii=False, indent=2, allow_nan=False))
            return 0 if result["compatible"] is not False else 1
        if args.run:
            # Validate local paths before prompting for a secret or connecting.
            validate_paths(args.template, args.output_dir)
            secret = _password()
            run_dir, bundle, code = run_batch(plan, args.template, args.output_dir,
                lambda: _native_factory(secret, args.input_port), password=secret)
            print(json.dumps({"mode": "native", "output_dir": str(run_dir),
                              "completed": sum(item["status"] == "completed" for item in bundle["cases"]),
                              "failed": sum(item["status"] == "failed" for item in bundle["cases"]),
                              "review_required": True}, ensure_ascii=False))
            return code
        run_dir = create_run_dir(args.output_dir)
        write_json(run_dir / "manifest.json", plan)
        summary = {"mode": "dry-run", "native_execution": False, "plan_sha256": manifest_hash(plan),
                   "case_count": len(plan["cases"]), "case_ids": [case["id"] for case in plan["cases"]],
                   "material_property_aliases": PROPERTY_ALIASES,
                   "message": "Manifest validated. No PLAXIS connection, model write or engineering results were generated.",
                   "next_step": "Inspect an engineer-reviewed native template, then invoke --run --template <path.p2dx>."}
        write_json(run_dir / "dry-run.json", summary)
        print(json.dumps(dict(summary, output_dir=str(run_dir)), ensure_ascii=False, indent=2))
        return 0
    except (GeoFlowError, OSError, ValueError) as exc:
        print("GeoFlow: " + _safe_error(exc, secret), file=sys.stderr)
        return 2
    except KeyboardInterrupt:
        print("GeoFlow: interrupted; no success is asserted. Check the native solver before continuing.", file=sys.stderr)
        return 130
    except Exception as exc:
        print("GeoFlow native compatibility failure: " + _safe_error(exc, secret), file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
