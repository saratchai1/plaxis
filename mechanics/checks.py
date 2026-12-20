import math


def fields(obj, allowed):
    if not isinstance(obj, dict):
        raise ValueError("Expected object")
    extra = set(obj) - set(allowed.split())
    if extra:
        raise ValueError(f"Unsupported fields {sorted(extra)}")


def number(obj, key, default=None, lo=-math.inf, hi=math.inf):
    value = obj.get(key, default)
    if (
        type(value) not in (int, float)
        or not math.isfinite(value)
        or not lo <= value <= hi
    ):
        raise ValueError(f"{key} expected finite number in [{lo}, {hi}]")
    return float(value)


def integer(obj, key, default, lo, hi):
    n = number(obj, key, default, lo, hi)
    if not n.is_integer():
        raise ValueError(f"{key} expected integer")
    return int(n)
