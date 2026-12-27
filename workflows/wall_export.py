"""Produce a values-only workbook from bounded numeric results, without formulas."""

import base64
import json
import math
import re
import sys
from io import BytesIO

from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill
from openpyxl.utils import get_column_letter


def workbook(data):
    book = Workbook()
    summary = book.active
    summary.title = "Alternatives"
    summary.append(
        [
            "B (m)",
            "Peak |Ux| mm",
            "Peak |settlement| mm",
            "Peak |uplift| kN/m",
            "Peak |M| kN m/m",
            "Peak |V| kN/m",
            "Max water error m³/m",
            "Max residual",
            "Input SHA-256",
        ]
    )
    history = book.create_sheet("Steps")
    history.append(
        [
            "B (m)",
            "Stage",
            "Day",
            "Outside m",
            "Inside m",
            "Surcharge kPa",
            "Crest mm",
            "Settlement mm",
            "Uplift kN/m",
            "Water moment kN m/m",
            "Water shear kN/m",
            "Water error m³/m",
        ]
    )
    evidence = book.create_sheet("Checks")
    evidence.append(
        [
            "Refinement",
            "Crest Δ %",
            "Settlement Δ %",
            "Uplift Δ %",
            "Refined input SHA-256",
        ]
    )
    info = book.create_sheet("Scope")
    info.append(["GeoFlow AI • Wall studio v8 beta"])
    info.append(["Comparative research only. No global FS or design approval."])
    info.append(["ใช้ศึกษาทางเลือกเท่านั้น ยังไม่มีการรับรองความปลอดภัย"])
    info.append(
        [
            "Positive x to right. Positive settlement downward. Peak actions in Alternatives are footing end forces."
        ]
    )
    info.append(
        [
            "See accompanying evidence JSON for inputs, mesh, sign convention and individual states."
        ]
    )

    def values(row, n):
        if (
            type(row) is not list
            or len(row) != n
            or not all(type(v) in (int, float) and math.isfinite(v) for v in row)
        ):
            raise ValueError("Expected finite numeric records")
        return row

    def digest(s):
        if not isinstance(s, str) or not re.fullmatch("[a-f0-9]{64}", s):
            raise ValueError("Invalid input digest")
        return s

    if not 1 <= len(data["cases"]) <= 4 or len(data["checks"]) > 2:
        raise ValueError("Invalid case count")
    for case in data["cases"]:
        summary.append(values(case["peak"], 8) + [digest(case["hash"])])
        if not 1 <= len(case["history"]) <= 500:
            raise ValueError("Invalid history")
        for row in case["history"]:
            history.append(values(row, 12))
    for c in data["checks"]:
        if c["key"] not in ("time", "mesh"):
            raise ValueError("Unknown check")
        evidence.append([c["key"]] + values(c["delta"], 3) + [digest(c["hash"])])
    for sheet in book:
        sheet.freeze_panes = "A2"
        sheet.auto_filter.ref = sheet.dimensions
        for c in sheet[1]:
            c.fill = PatternFill("solid", fgColor="10504F")
            c.font = Font(bold=True, color="FFFFFF")
            sheet.column_dimensions[get_column_letter(c.column)].width = (
                105
                if sheet is info
                else 70
                if "SHA" in c.value
                else max(17, len(c.value) + 4)
            )
        sheet.row_dimensions[1].height = 24
    buf = BytesIO()
    book.save(buf)
    return buf.getvalue()


if __name__ == "__main__":
    data = json.load(sys.stdin)
    print(json.dumps({"xlsx": base64.b64encode(workbook(data)).decode("ascii")}))
