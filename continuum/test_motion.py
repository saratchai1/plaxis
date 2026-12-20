"""Verification against continuum SH transfer functions and public-record safeguards."""

from math import pi, sin, cos, sqrt
import cmath
import hashlib
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
import numpy as np
from continuum.motion import solve
from tracks.records import prepare


def model():
    return dict(
        units="SI",
        analysis="shear_motion",
        layers=[dict(length=15.0, rho=1830.0, Vs=180.0, cells=40)],
        base=dict(kind="rigid"),
        damping=[0, 0.012],
        motions=[
            dict(
                frequency=2.4,
                cycles=30,
                window=4,
                samplesPerCycle=120,
                accelerationAmplitude=0.7,
            )
        ],
    )


class MotionTests(unittest.TestCase):
    def test_stiffness_damping(self):
        omega = 2 * pi * 2.4
        theta = omega * 15 / 180 / cmath.sqrt(1 + 1j * 0.012 * omega)
        ref = 1 / abs(cmath.cos(theta))
        errors = []
        for density in (30, 60, 120):
            data = model()
            data["motions"][0]["samplesPerCycle"] = density
            state = solve(data)["states"][0]
            errors.append(abs(state["amplification"] / ref - 1))
        self.assertGreater(errors[0], errors[1])
        self.assertGreater(errors[1], errors[2])
        self.assertLess(errors[2], 0.001)

    def test_compliant(self):
        m = model()
        m.update(base=dict(kind="compliant", rho=2270.0, Vs=660.0), damping=[0, 0])
        impedance = 1830 * 180 / (2270 * 660)
        theta = 2 * pi * 2.4 * 15 / 180
        ref = 1 / sqrt(cos(theta) ** 2 + (impedance * sin(theta)) ** 2)
        result = solve(m)["states"][0]
        self.assertLess(abs(result["amplification"] / ref - 1), 0.002)

    def test_layered_transfer(self):
        m = model()
        m["layers"].append(dict(length=7, rho=2020.0, Vs=350.0, cells=20))
        # Transfer displacement and traction through each homogeneous layer.
        omega = 2 * pi * 2.4
        displacement = 1.0
        traction = 0.0
        for layer in m["layers"]:
            g = layer["rho"] * layer["Vs"] ** 2 * (1 + 1j * omega * 0.012)
            wave = omega * cmath.sqrt(layer["rho"] / g)
            c = cmath.cos(wave * layer["length"])
            s = cmath.sin(wave * layer["length"])
            displacement, traction = (
                c * displacement + s * traction / (g * wave),
                c * traction - g * wave * s * displacement,
            )
        state = solve(m)["states"][0]
        self.assertLess(abs(state["amplification"] * abs(displacement) - 1), 0.002)

    def test_record_linearity(self):
        m = model()
        signal = np.sin(np.arange(120) * 0.1)
        m["motions"] = [
            dict(dt=0.003, substeps=2, acceleration=(signal * f).tolist())
            for f in [1, -2, 0]
        ]
        first, second, third = solve(m)["states"]
        self.assertEqual(first["steps"], 238)
        np.testing.assert_allclose(
            second["surfaceAcceleration"],
            -2 * np.array(first["surfaceAcceleration"]),
            atol=1e-12,
        )
        self.assertEqual(third["peakAcceleration"], 0)
        self.assertAlmostEqual(
            second["peakAccelerationG"] * 9.80665, second["peakAcceleration"]
        )

    def test_pinned_import(self):
        with TemporaryDirectory() as folder:
            root = Path(folder) / "environment/data"
            root.mkdir(parents=True)

            def save(name, value):
                (root / name).write_bytes(value)
                return dict(name=name, sha256=hashlib.sha256(value).hexdigest())

            profile = save("profile.json", b"{}")
            record = save("sample.txt", b"# g\n0\n1\n0\n")
            deck = dict(
                model=model(),
                records=dict(
                    profile=profile, files=[record], samples=3, dt=0.01, substeps=4
                ),
            )
            prepared = prepare(deck, folder)
            self.assertEqual(prepared["motions"][0]["acceleration"][1], 9.80665)
            (root / "sample.txt").write_bytes(b"0\n0\n0\n")
            with self.assertRaisesRegex(ValueError, "revision"):
                prepare(deck, folder)
            record["name"] = "../forbidden.txt"
            with self.assertRaisesRegex(ValueError, "record name"):
                prepare(deck, folder)

    def test_undamped_resonance(self):
        m = model()
        m["damping"] = [0, 0]
        m["motions"][0]["frequency"] = 3
        with self.assertRaisesRegex(ValueError, "Unsettled"):
            solve(m)

    def test_bad_models(self):
        for patch in [
            dict(units="g"),
            dict(damping=[-0.2, 0]),
            dict(base=dict(kind="rock")),
            dict(motions=[dict(dt=0.1, outcropVelocity=[1, 2])]),
            dict(motions=[dict(dt=0.1, acceleration=[1, True])]),
            dict(motions=[dict(dt=0.1, substeps=32, acceleration=[0] * 10000)]),
            dict(layers=[dict(length=1, rho=1, Vs=1, cells=10000)]),
        ]:
            with self.subTest(keys=list(patch)):
                with self.assertRaises(ValueError):
                    solve({**model(), **patch})
