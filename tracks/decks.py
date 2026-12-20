"""Track B. Only data mapping/extraction is outside the model API."""

import sys, json, hashlib, math
from pathlib import Path

folder = Path(__file__).resolve().parent
sys.path.insert(0, str(folder.parent))


def load():
    decks = {}
    for file in (
        "lines.json",
        "loads.json",
        "members.json",
        "motion.json",
        "drain.json",
        "cavity.json",
        "limits.json",
        "layers.json",
        "flow.json",
        "stability.json",
        "earthworks.json",
        "fill.json",
    ):
        items = json.loads((folder / file).read_text())
        if decks.keys() & items.keys():
            raise ValueError("Duplicate model")
        decks.update(items)
    return decks


def take(output, path, scale):
    if type(scale) not in (int, float) or scale not in (
        1,
        -1,
        0.001,
        -0.001,
        1000,
        -1000,
    ):
        raise ValueError("Invalid unit factor")
    for part in path:
        output = output[part]
    if type(output) not in (int, float) or not math.isfinite(output):
        raise ValueError("Missing scalar")
    return output * scale


def main(slug, public, out):
    deck = load().get(slug)
    if not deck:
        return 3
    fingerprint = hashlib.sha256((public / "instruction.md").read_bytes()).hexdigest()
    if fingerprint != json.loads((folder / "public-hashes.json").read_text())[slug]:
        raise ValueError("Unexpected statement revision")
    from general import solve

    model = deck["model"]
    if "records" in deck:
        from tracks.records import prepare

        model = prepare(deck, public)
    if deck.get("site"):
        from tracks.earthworks import prepare

        model = prepare(deck, public)
    if deck.get("fillProfile"):
        from tracks.fill import prepare

        model = prepare(deck, public)
    result = solve(model)
    if result.get("converged") is not True:
        return 4
    quantities = {k: take(result, *v) for k, v in deck["extract"].items()}
    software = "GeoFlow general 7.0.0-rc.1"
    raw = json.dumps(result, allow_nan=False, separators=(",", ":")).encode()
    (out / "fields.json").write_bytes(raw)
    evidence = dict(
        task=slug,
        software=software,
        statementSha256=fingerprint,
        converged=True,
        fieldsSha256=hashlib.sha256(raw).hexdigest(),
        **deck,
    )
    evidence["model"] = model
    (out / "answer.json").write_text(
        json.dumps(
            dict(task=slug, software=software, quantities=quantities), allow_nan=False
        )
    )
    (out / "evidence.json").write_text(json.dumps(evidence, allow_nan=False))
    (out / "report.md").write_text(
        f"# {slug}\n\nTrack B public model. General solver analysis {model['analysis']}. See evidence.json for model, units, extraction and fields checksum. Reduced members, line and homogeneous material models have no 3D interpretation.\n"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1], Path(sys.argv[2]), Path(sys.argv[3])))
