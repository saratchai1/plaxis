"""Synthetic fixtures shared only at the level of model inputs and outputs."""


def problems(n):
    # n=8,16 spatial divisions per four metres. Conform all load edges.
    support = [
        dict(face=face, axis=axis)
        for face, axis in [("bottom", "y"), ("left", "x"), ("right", "x")]
    ]
    elastic = dict(E=28e6, nu=0.27)
    common = dict(units="SI", mode="plane_strain")
    slab = dict(
        **common,
        analysis="elastic",
        materials=[elastic],
        constraints=support,
        geometry=dict(size=[8, 4], cells=[2 * n, n]),
        observations=[[4, 4]],
    )

    def patch(a, b, p):
        return dict(face="top", traction=[0, -p], range=[a, b])

    yield "elastic foundation", dict(slab, loads=[patch(3, 5, 75000)])
    yield (
        "embankment",
        dict(slab, loads=[patch(1, 2, 25000), patch(2, 6, 50000), patch(6, 7, 25000)]),
    )
    yield (
        "slope under gravity",
        dict(
            slab,
            materials=[dict(elastic, rho=1900)],
            geometry=dict(
                size=[8, 4], cells=[2 * n, n], top=[2 + i / n for i in range(2 * n + 1)]
            ),
            observations=[[4, 3]],
            loads=[dict(gravity=[0, -9.81])],
        ),
    )
    yield (
        "three-dimensional confinement",
        dict(
            slab,
            mode="3d",
            geometry=dict(size=[4, 4, 4], cells=[n // 4] * 3),
            observations=[[2, 4, 2]],
            constraints=support
            + [dict(face=face, axis="z") for face in ("front", "back")],
            loads=[dict(face="top", traction=[0, -75000, 0])],
        ),
    )
    col = dict(slab, geometry=dict(size=[1, 4], cells=[2, n]), observations=[[0.5, 4]])
    yield (
        "consolidation",
        dict(
            col,
            analysis="consolidation",
            materials=[dict(elastic, alpha=0.94, k=2e-8, storage=1e-8)],
            constraints=support + [dict(face="top", axis="p")],
            loads=[dict(face="top", traction=[0, -65000])],
            stages=[dict(duration=172800, steps=4 * n)],
        ),
    )
    yield (
        "dynamic response",
        dict(
            col,
            analysis="dynamic",
            materials=[dict(elastic, rho=1850)],
            loads=[dict(gravity=[0, -1])],
            stages=[dict(duration=0.016, steps=8 * n)],
        ),
    )
    flow = dict(
        **common,
        analysis="seepage",
        geometry=dict(size=[4, 1], cells=[n, 2]),
        constraints=[
            dict(face="left", axis="p", value=0),
            dict(face="right", axis="p", value=98100),
        ],
        observations=[[1, 0.5]],
        materials=[dict(k=[1e-7, 2e-8], storage=2e-7)],
    )
    yield "groundwater flow", flow
    yield (
        "rapid drawdown",
        dict(
            flow,
            initial=dict(pressure=98100),
            stages=[dict(duration=43200, steps=4 * n)],
        ),
    )
    member = dict(
        units="SI",
        analysis="member",
        length=8,
        segments=2 * n,
        E=26e9,
        A=0.38,
        soil=1.5e7,
        tip=7e7,
    )
    yield (
        "pile loading",
        dict(member, kind="pile", stages=[dict(force=4e5), dict(force=8e5)]),
    )
    wall = dict(member, kind="plate", I=0.008)
    yield "retaining wall", dict(wall, stages=[dict(load=22000, excavation=2)])
    yield (
        "deep excavation",
        dict(
            wall,
            stages=[
                dict(load=15000, excavation=1),
                dict(
                    load=32000,
                    excavation=4,
                    supports=[dict(depth=1, kind="spring", stiffness=2e7)],
                ),
            ],
        ),
    )
