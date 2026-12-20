"""Compare an inline CSV against predictions or a live model. No path arguments, no AI or solver dispatch."""

import json
from pathlib import Path
import sys

# The bridge invokes this fixed script with -I, even on systems with the Python
# MCP package installed. Only the local repository should supply our validator.
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from validation.monitoring import compare, compare_model  # noqa: E402


def main():
    raw = sys.stdin.buffer.read(2 * 1024**2 + 1)
    if len(raw) > 2 * 1024**2:
        raise ValueError("Input exceeds 2 MiB")
    payload = json.loads(raw.decode("utf-8"))
    if type(payload) is not dict or set(payload) != {"observations", "predictions"}:
        raise ValueError("Expected observations and predictions CSV")
    live = isinstance(payload["predictions"], dict)
    texts = [payload["observations"]] if live else payload.values()
    for csv in texts:
        if (
            type(csv) is not str
            or not csv
            or "\x00" in csv
            or len(csv.encode("utf-8")) > 256 * 1024
        ):
            raise ValueError("Expected inline UTF-8 CSV of at most 256 KiB")
    compare_fn = compare_model if live else compare
    report = compare_fn(payload["observations"], payload["predictions"])
    print(json.dumps(report, allow_nan=False, separators=(",", ":")))


if __name__ == "__main__":
    try:
        main()
    except ValueError as exc:
        print(str(exc)[:500], file=sys.stderr)
        sys.exit(2)
