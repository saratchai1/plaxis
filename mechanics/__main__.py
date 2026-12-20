import json
import sys
from . import solve

print(json.dumps(solve(json.load(sys.stdin)), allow_nan=False))
