"""Convert one value-only TEAMG template sheet to strict UTF-8 CSV on stdout JSON."""
import base64
from io import BytesIO
import json
import sys
from zipfile import ZipFile
from xml.etree import ElementTree

from openpyxl import load_workbook


def read(data):
    content = base64.b64decode(data["xlsx"], validate=True)
    with ZipFile(BytesIO(content)) as z:
        if (len(z.filelist) > 128 or len(set(z.namelist())) != len(z.filelist)
                or sum(f.file_size for f in z.filelist) > 8*1024**2):
            raise ValueError("Workbook exceeds size or entry limit")
        for f in z.filelist:
            if f.filename.lower().endswith(".bin") or "externallinks" in f.filename.lower():
                raise ValueError("External links or embedded binaries unsupported")
            if f.filename.lower().endswith((".xml", ".rels")):
                xml = z.read(f).lower()
                if b"\0" in xml or b"<!doctype" in xml or b"<!entity" in xml:
                    raise ValueError("Unsupported workbook XML")
                if f.filename.lower().endswith(".rels"):
                    links = ElementTree.fromstring(z.read(f))
                    if any(link.get("TargetMode", "").lower() == "external" for link in links):
                        raise ValueError("External workbook relationships unsupported")
    wb = load_workbook(BytesIO(content), read_only=True, keep_links=False, data_only=False)
    try:
        sheet = wb[data["sheet"]]
        if not (sheet.max_row and sheet.max_column and sheet.max_row <= 5001 and sheet.max_column <= 32):
            raise ValueError("Template sheet requires bounded dimensions up to 5001 rows and 32 columns")
        # Do not trust the declared rectangle to bound or truncate actual data.
        # Reused shared strings can expand well beyond the ZIP entry sizes.
        bounds = sheet.max_row, sheet.max_column
        sheet.reset_dimensions()
        rows, size = [], 0
        for row in sheet:
            if len(rows) >= bounds[0] or len(row) != bounds[1]:
                raise ValueError("Worksheet data inconsistent with dimensions")
            if any(c.data_type not in ("s", "n") or c.value is None or
                   any(ch in str(c.value) for ch in ",\r\n") for c in row):
                raise ValueError("Use plain values only, UTC timestamps as text, no formulas or missing cells")
            line = ",".join(str(c.value) for c in row)
            size += len(line.encode("utf-8")) + 1
            if size > 1_000_000:
                raise ValueError("Expanded worksheet exceeds 1 MB")
            rows.append(line)
        if len(rows) != bounds[0]:
            raise ValueError("Worksheet row count inconsistent with dimensions")
        return "\n".join(rows)
    finally:
        wb.close()


if __name__ == "__main__":
    try:
        print(json.dumps(read(json.load(sys.stdin))))
    except Exception as e:
        sys.exit(str(e)[:400])
