import json
import sys
from . import solve


def unique_items(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("Duplicate JSON key")
    return result


try:
    raw = sys.stdin.buffer.read(4000001)
    if len(raw) > 4000000:
        raise ValueError("Input exceeds 4 MB")
    print(
        json.dumps(
            solve(json.loads(raw, object_pairs_hook=unique_items)),
            allow_nan=False,
            separators=(",", ":"),
        )
    )
except Exception as exc:
    print(json.dumps(dict(converged=False, error=str(exc)[:500])), file=sys.stderr)
    sys.exit(2)
