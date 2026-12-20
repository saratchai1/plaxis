"""Translate public example statements into data-only model decks. SI, 365-day years."""

from pathlib import Path
import json

year = 365 * 86400
decks = {}


def line(slug, model, extract):
    n = sum(l["cells"] for l in model["layers"])
    decks[slug] = dict(
        model=dict(units="SI", analysis="line", **model),
        extract=extract,
        elements=n,
        dofs=n + 1,
    )


def obs(i, *path, scale=1):
    return [["states", i, *path], scale]


def clay(h, k, M, times, point, double=False, ramp=False):
    stages = []
    for a, b in zip([0, *times], times):
        stages.append(
            dict(
                surcharge=100e3 * (min(1, b) if ramp else 1),
                ramp=ramp,
                duration=(b - a) * year,
                steps=1200,
            )
        )
    return dict(
        physics="consolidation",
        layers=[dict(length=h, cells=180, k=k, M=M)],
        constraints={"start": 0, "end": 0} if double else {"start": 0},
        observations=[point],
        stages=stages,
    )


line(
    "terzaghi-consolidation",
    clay(10, 1e-9, 2e6, [0.5, 2, 10], 10),
    dict(
        settlement_0p5yr=obs(0, "settlement"),
        settlement_2yr=obs(1, "settlement"),
        settlement_10yr=obs(2, "settlement"),
        excess_pore_pressure_base_2yr=obs(1, "observations", 0, scale=0.001),
    ),
)
line(
    "terzaghi-double-drainage",
    clay(8, 2e-9, 3e6, [0.25, 1], 4, double=True),
    dict(
        settlement_0p25yr=obs(0, "settlement"),
        settlement_1yr=obs(1, "settlement"),
        excess_pore_pressure_mid_0p25yr=obs(0, "observations", 0, scale=0.001),
    ),
)
line(
    "terzaghi-ramp-loading",
    clay(10, 1e-9, 2e6, [0.5, 1, 3], 10, ramp=True),
    dict(
        settlement_0p5yr=obs(0, "settlement"),
        settlement_1yr=obs(1, "settlement"),
        settlement_3yr=obs(2, "settlement"),
    ),
)
line(
    "two-layer-seepage-column",
    dict(
        physics="flow",
        layers=[dict(length=3, cells=30, k=1e-7), dict(length=2, cells=20, k=1e-5)],
        constraints=dict(start=5, end=0),
        observations=[3],
        stages=[{}],
    ),
    dict(
        specific_discharge=obs(0, "discharge", 0),
        head_loss_sand=obs(0, "observations", 0),
    ),
)
line(
    "thiem-well",
    dict(
        physics="flow",
        layers=[dict(length=499.9, cells=400, k=1e-4)],
        constraints=dict(end=0),
        observations=[0.1, 10],
        radius=0.1,
        thickness=10,
        stages=[dict(inflow=-0.005)],
    ),
    dict(
        drawdown_well=obs(0, "observations", 0, scale=-1),
        drawdown_10m=obs(0, "observations", 1, scale=-1),
    ),
)
line(
    "theis-well",
    dict(
        physics="flow",
        layers=[dict(length=9999.99, cells=600, k=1e-4, storage=1e-5)],
        constraints=dict(end=0),
        observations=[20],
        radius=0.01,
        thickness=10,
        stages=[dict(inflow=-0.005, duration=t, steps=1000) for t in [3600, 23 * 3600]],
    ),
    dict(
        drawdown_20m_1h=obs(0, "observations", 0, scale=-1),
        drawdown_20m_1d=obs(1, "observations", 0, scale=-1),
    ),
)
line(
    "column-natural-frequencies",
    dict(
        physics="shear_modes",
        layers=[dict(length=30, cells=400, rho=1900, Vs=250)],
        constraints={"end": 0},
        modes=3,
    ),
    {f"f{i + 1}": [["frequencyHz", i], 1] for i in range(3)},
)
line(
    "layered-column-frequency",
    dict(
        physics="shear_modes",
        layers=[
            dict(length=10, cells=200, rho=1800, Vs=150),
            dict(length=20, cells=200, rho=2000, Vs=400),
        ],
        constraints={"end": 0},
        modes=1,
    ),
    dict(f1=[["frequencyHz", 0], 1]),
)


def elastic(mode, origin, size, cells, mat, constraints, load, observation, extract):
    nx, ny = cells
    return dict(
        model=dict(
            units="SI",
            analysis="elastic",
            mode=mode,
            geometry=dict(origin=origin, size=size, cells=cells),
            materials=[mat],
            constraints=[dict(face=f, axis=a) for f, a in constraints],
            loads=[load],
            observations=[observation],
        ),
        extract=extract,
        elements=nx * ny,
        dofs=2 * (nx + 1) * (ny + 1),
    )


decks["gravity-column"] = elastic(
    "plane_strain",
    [0, 0],
    [1, 20],
    [2, 101],
    dict(E=1e7, nu=0.3, rho=18000 / 9.81),
    [("left", "x"), ("right", "x"), ("bottom", "y")],
    dict(gravity=[0, -9.81]),
    [0.5, 10],
    dict(
        top_settlement=obs(0, "u", -1, 1, scale=-1),
        sigma_h_10m=obs(0, "observations", 0, "stress", 0, scale=-0.001),
    ),
)
decks["lame-thick-cylinder"] = elastic(
    "axisymmetric",
    [1, 0],
    [2, 1],
    [600, 1],
    dict(E=2e7, nu=0.3),
    [("bottom", "y"), ("top", "y")],
    dict(face="left", traction=[1e5, 0]),
    [1, 0],
    dict(
        u_inner=obs(0, "observations", 0, "u", 0, scale=1000),
        hoop_stress_inner=obs(0, "observations", 0, "stress", 2, scale=0.001),
    ),
)
if __name__ == "__main__":
    Path(__file__).with_suffix(".json").write_text(json.dumps(decks, indent=2) + "\n")
