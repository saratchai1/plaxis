"""Deterministic protocol fixture for isolated evaluation. No model weights."""

import sys, json, re


def propose(statement):
    p = {
        key: float(value) for key, value in re.findall(r"(\w+)=([0-9.+e-]+)", statement)
    }
    if "settlement" in statement:
        model = dict(
            units="SI",
            analysis="elastic",
            mode="plane_strain",
            geometry=dict(size=[p["width"], p["height"]], cells=[5, 8]),
            materials=[dict(E=p["E"], nu=p["nu"])],
            constraints=[
                dict(face="left", axis="x"),
                dict(face="right", axis="x"),
                dict(face="bottom", axis="y"),
            ],
            loads=[dict(face="top", traction=[0, -p["q"]])],
            observations=[[p["width"] / 2, p["height"]]],
        )
        return model, ["states", -1, "observations", 0, "u", 1], -1
    model = dict(
        units="SI",
        analysis="line",
        physics="flow",
        layers=[dict(length=p["length"], k=p["k"], cells=40)],
        constraints=dict(start=p["head"], end=0),
        stages=[{}],
    )
    return model, ["states", 0, "discharge", 0], 1


if __name__ == "__main__":
    job = json.loads(sys.stdin.readline())
    model, path, sign = propose(job["statement"])
    print(
        json.dumps(
            dict(
                jsonrpc="2.0",
                id=1,
                method="tools/call",
                params=dict(name="solve_model", arguments=dict(model=model)),
            )
        ),
        flush=True,
    )
    result = json.loads(sys.stdin.readline())["result"]
    if result.get("isError"):
        sys.exit(2)
    print(json.dumps(dict(submit=1, outputs={"value": [path, sign]})))
