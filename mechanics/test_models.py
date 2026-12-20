"""Independent closed-form and perturbation checks. No benchmark data."""

import unittest
import numpy as np
from mechanics import solve

BAR = dict(
    units="SI",
    analysis="member",
    kind="pile",
    length=8.0,
    segments=16,
    E=30.0e9,
    A=0.3,
    fixedTip=True,
    stages=[dict(force=120.0e3)],
)
COLUMN = dict(
    units="SI",
    analysis="soft_column",
    length=5.0,
    segments=40,
    stress=50.0e3,
    ocr=1.2,
    kappa=0.03,
    kv=1.0e-8,
    **{"lambda": 0.12},
)
POINT = dict(
    units="SI",
    analysis="material_point",
    kind="mohr_coulomb",
    vertical=100.0e3,
    E=30.0e6,
    nu=0.25,
    phi=30.0,
    cohesion=10000.0,
    K0=1.0,
)
CAM = {k: v for k, v in POINT.items() if k not in ("E", "cohesion")}
CAM.update(kind="cam_clay", kappa=0.025, **{"lambda": 0.15})


def run(model, **parameters):
    return solve({**model, **parameters})["history"]


def drive(model, *strains, **parameters):
    return run(
        model,
        stages=[
            dict(strain=list(np.asarray(v, dtype=float).tolist())) for v in strains
        ],
        **parameters,
    )


def derivative(model, strain):
    e = np.array(strain)
    g = np.eye(6) * 1e-8
    v = drive(model, e)[0]

    def calc(increment):
        return np.array(drive(model, increment)[0]["effective"])

    num = np.column_stack([(calc(e + b) - calc(e - b)) / 2e-8 for b in g])
    return float(np.linalg.norm(num - v["tangent"]) / np.linalg.norm(num))


def wave_error(n):
    # Uniform step, one drained end, linearized logarithmic compressibility.
    T = 0.3
    q = 1.0
    H = 5
    sigma = 50000
    t = T * H**2 * 9810 * 0.03 / (1e-8 * sigma)
    h = run(COLUMN, ocr=2, segments=n, stages=[dict(load=q, seconds=t, steps=n * 5)])[
        -1
    ]
    m = (np.arange(1000) + 0.5) * np.pi
    exact = 1 - np.sum(2 * np.exp(-m * m * T) / (m * m))
    return abs(h["displacement"][0] / (H * 0.03 * q / sigma) - exact)


def pile_error(n):
    EA = BAR["E"] * BAR["A"]
    L = BAR["length"]
    P = BAR["stages"][0]["force"]
    k = 3.0e8
    beta = np.sqrt(k / EA)
    theory = P / (beta * EA * np.tanh(beta * L))
    top = run(BAR, segments=n, fixedTip=False, soil=k)[0]["displacement"][0]
    return abs(top / theory - 1)


class MemberTests(unittest.TestCase):
    def test_axial_transfer(self):
        for kind, sign in (("pile", 1), ("anchor", -1), ("strut", 1), ("geogrid", -1)):
            result = run(BAR, kind=kind, stages=[dict(force=sign * 120000)])[0]
            self.assertAlmostEqual(
                result["displacement"][0], sign * 120000 * 8 / (30e9 * 0.3), places=12
            )
            np.testing.assert_allclose(result["axial"], -sign * 120000, rtol=1e-8)

    def test_slack(self):
        for kind, force in (("geogrid", 5e3), ("anchor", 5e3), ("strut", -5e3)):
            with self.assertRaises(ValueError):
                run(BAR, kind=kind, stages=[dict(force=force)])

    def test_cantilever_mixed_load(self):
        for kind in ("beam", "plate"):
            P = 12.0e3
            q = 4.0e3
            L = 8.0
            EI = 30e9 * 0.03
            result = run(BAR, kind=kind, I=0.03, stages=[dict(force=P, load=q)])[0]
            self.assertAlmostEqual(
                result["displacement"][0], (P * L**3 / 3 + q * L**4 / 8) / EI, places=10
            )
            self.assertAlmostEqual(
                abs(result["moment"][-1]), P * L + q * L**2 / 2, places=4
            )
            self.assertAlmostEqual(result["reaction"][-1], -P - q * L, places=4)

    def test_continuous_pile(self):
        self.assertLess(pile_error(64), 0.0001)
        self.assertLess(pile_error(64), pile_error(16) / 10)

    def test_staged_transfer(self):
        anchor = dict(depth=1.45, stiffness=1e7, kind="anchor")
        result = run(
            BAR,
            kind="plate",
            I=0.01,
            soil=2.0e7,
            stages=[
                dict(load=20000),
                dict(load=20000, supports=[anchor]),
                dict(load=45000, excavation=2),
                dict(load=-10000),
            ],
        )
        self.assertEqual(result[1]["supportForce"], [0])
        self.assertGreater(result[2]["supportForce"][0], 0)
        self.assertAlmostEqual(result[3]["supportForce"][0], 0)
        self.assertLess(max(abs(s["momentImbalance"]) for s in result), 1e-3)

    def test_gap_opening_closure(self):
        r = run(
            BAR,
            kind="interface",
            gap=0.00001,
            soil=1e7,
            stages=[dict(force=p) for p in (2e4, 1e5, -1e5, 1e5)],
        )
        self.assertLess(sum(r[1]["reaction"][:-1]), 0)
        self.assertEqual(sum(r[2]["reaction"][:-1]), 0)
        np.testing.assert_allclose(r[1]["reaction"], r[3]["reaction"], atol=1e-6)

    def test_rigid_motion_rejected(self):
        with self.assertRaises(ValueError):
            run(BAR, fixedTip=False)
        with self.assertRaises(ValueError):
            run(BAR, fixedTip=False, kind="beam", I=0.01, tip=10000)


class ColumnTests(unittest.TestCase):
    def test_terzaghi(self):
        self.assertLess(wave_error(40), 0.002)
        self.assertLess(wave_error(40), wave_error(10) / 2)

    def test_oedometer_history(self):
        r = run(
            COLUMN,
            kv=0.001,
            stages=[dict(load=p, seconds=1.0e8, steps=2) for p in (5.0e4, 0.0, 5.0e4)],
        )
        for step, p in zip((1, 3, 5), (1.0e5, 5.0e4, 1.0e5)):
            exact = (
                0.03 * np.log(1.2) + 0.12 * np.log(1e5 / 6e4) + 0.03 * np.log(p / 1e5)
            )
            self.assertAlmostEqual(r[step]["displacement"][0] / 5.0, exact, places=7)

    def test_pvd_water_balance(self):
        r = run(
            COLUMN,
            kh=1e-8,
            radius=0.03,
            spacing=1.1,
            kExponent=0.9,
            gradient=10000,
            stages=[dict(load=2e4, vacuum=4e4, steps=20, seconds=8640000)],
        )
        water = sum(s["surfaceDrainage"] + s["radialDrainage"] for s in r)
        self.assertAlmostEqual(water, r[-1]["displacement"][0], places=7)
        self.assertGreater(r[-1]["radialDrainage"], 0)

    def test_creep(self):
        r = run(COLUMN, creep=0.002, stages=[dict(load=0, steps=20, seconds=864000)])
        self.assertAlmostEqual(r[-1]["strain"][0], 0.002 * np.log(11), places=10)

    def test_suction_equivalence(self):
        def d(load, vacuum):
            return run(COLUMN, stages=[dict(load=load, vacuum=vacuum, seconds=864000)])[
                -1
            ]["displacement"]

        np.testing.assert_allclose(d(5e4, 0), d(0, 5e4))


class PointTests(unittest.TestCase):
    def test_k0_ocr(self):
        m = {k: v for k, v in POINT.items() if k != "K0"}
        np.testing.assert_allclose(
            drive(m, np.zeros(6), ocr=2)[0]["effective"][:3],
            [1e5 / np.sqrt(2)] * 2 + [1.0e5],
        )

    def test_triaxial_extension_and_compression(self):
        for direction in (-1, 1):
            z = direction * 0.02
            r = drive(POINT, [-z / 2, -z / 2, z, 0, 0, 0])[0]
            self.assertTrue(r["yielded"])
            p = r["effective"][:3]
            self.assertAlmostEqual(
                max(p), 3 * min(p) + 2 * np.sqrt(3) * 1.0e4, places=5
            )
            self.assertAlmostEqual(p[0], p[1], places=5)

    def test_direct_shear_and_cyclic(self):
        ds = [0, 0, 0, 0.005, 0, 0]
        r = drive(POINT, ds, -np.array(ds), ds, phi=0.0)
        np.testing.assert_allclose(
            [s["effective"][3] for s in r], [1e4, -1e4, 1e4], atol=1.0e-6
        )

    def test_pressure_stiffening(self):
        r = drive(POINT, [0.001] * 3 + [0] * 3, [0] * 6, exponent=0.5)
        self.assertAlmostEqual(r[1]["E"] / r[0]["E"], np.sqrt(1.6))

    def test_dilatancy(self):
        r = drive(POINT, [0, 0, 0, 0.02, 0, 0], psi=10)[0]
        self.assertGreater(r["p"], 1.0e5)

    def test_consistent_tangent_mc(self):
        self.assertLess(
            derivative(
                {**POINT, "psi": 5, "hardening": 2e5},
                [0.002, -0.003, 0.001, 0.006, 0.001, 0],
            ),
            1e-6,
        )

    def test_isotropic_cam_clay(self):
        r = drive(CAM, [0.005] * 3 + [0] * 3, [-0.001] * 3 + [0] * 3)
        self.assertAlmostEqual(r[0]["p"] / 1e5, np.exp(0.015 / 0.15), places=8)
        self.assertAlmostEqual(r[1]["p"] / r[0]["p"], np.exp(-0.003 / 0.025), places=8)
        self.assertEqual(r[1]["preconsolidation"], r[0]["preconsolidation"])

    def test_consistent_tangent_mcc(self):
        self.assertLess(derivative(CAM, [0.002, -0.003, 0.001, 0.006, 0.001, 0]), 1e-6)

    def test_undrained_compatibility(self):
        r = run(
            CAM,
            fluidModulus=1.0e8,
            stages=[
                dict(strain=[0.0001, 0, 0, 0, 0, 0], drainage="undrained"),
                dict(strain=[0] * 6),
            ],
        )
        self.assertAlmostEqual(r[0]["pressure"], 10000.0)
        self.assertAlmostEqual(r[0]["total"][0] - r[0]["effective"][0], 10000.0)
        self.assertEqual(r[1]["pressure"], 0.0)

    def test_invalid(self):
        for extra in (
            {"units": "kPa"},
            {"benchmark": "abc"},
            {"phi": 91},
            {"psi": 40},
            {"vertical": -4},
            {"nu": 0.5},
        ):
            with self.assertRaises(ValueError):
                drive(POINT, [0] * 6, **extra)


class HomogeneousTests(unittest.TestCase):
    def test_node_point_load(self):
        q = run(
            BAR,
            kind="beam",
            I=0.012,
            soil=2e7,
            segments=80,
            fixedTip=False,
            stages=[dict(force=25000, forceDepth=4)],
        )[0]
        np.testing.assert_allclose(
            q["displacement"], q["displacement"][::-1], rtol=1e-7
        )
        self.assertAlmostEqual(q["peakMoment"], abs(q["moment"][40]), places=5)
        self.assertLess(abs(q["momentImbalance"]), 1e-3)

    def test_mohr_constant_cell(self):
        q = run(POINT, stages=[dict(axial=0.001, cell=1e5, repeat=15)])[-1]
        self.assertAlmostEqual(q["q"], 2e5 + 2e4 * np.sqrt(3), places=5)
        self.assertAlmostEqual(q["effective"][0], 1e5, places=5)

    def test_mcc_constant_cell(self):
        q = run(CAM, stages=[dict(axial=0.002, cell=1e5, repeat=15)])[-1]
        self.assertAlmostEqual(q["effective"][0], 1e5, places=3)
        self.assertAlmostEqual(
            q["volumeStrain"],
            0.025 * np.log(q["p"] / 1e5) + 0.125 * np.log(q["preconsolidation"] / 1e5),
            places=8,
        )

    def test_mcc_undrained_critical(self):
        q = run(
            CAM, stages=[dict(axial=0.005, cell=1e5, repeat=80, drainage="undrained")]
        )[-1]
        self.assertAlmostEqual(q["volumeStrain"], 0)
        self.assertAlmostEqual(q["total"][0], 1e5, places=6)
        self.assertLess(abs(q["p"] / 1e5 - 2 ** (-0.125 / 0.15)), 0.001)
        self.assertLess(abs(q["q"] / q["p"] - 1.2), 0.001)

    def test_refuse_mode_errors(self):
        for fail in (
            dict(axial=0.001, cell=0.0),
            dict(axial=0.001, cell=1.0e5, repeat=501),
            dict(strain=[0] * 6, drainage="undrained"),
        ):
            with self.assertRaises(ValueError):
                run(CAM, stages=[fail])


if __name__ == "__main__":
    unittest.main()
