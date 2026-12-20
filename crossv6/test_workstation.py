"""Local synthetic transport fixtures only. Does not start the licensed packages."""

from pathlib import Path
from types import SimpleNamespace as Obj
import tempfile
import unittest
from unittest.mock import MagicMock
from crossv6.workstation import strip


def fixture():
    return strip.read(Path(strip.__file__).with_name("strip.json"))


def mock_input(status=1):
    g = MagicMock()
    g.Boreholes = g.Materials = g.Points = []
    g.Phases = [Obj(CalculationResult=Obj(value=1))]
    g.InitialPhase = g.Phases[0]
    g.Soillayers = [Obj(Zones=[Obj()])]
    g.LineLoads = []
    g.lineload.side_effect = lambda *args: g.LineLoads.append(Obj(qy_start={}))

    def phase(parent):
        assert parent is g.Phases[-1]
        p = MagicMock()
        p.CalculationResult.value = status
        g.Phases.append(p)
        return p

    g.phase.side_effect = phase
    return g


class AdapterTests(unittest.TestCase):
    def test_validate(self):
        m = fixture()
        for update in (
            dict(units="kN"),
            dict(cells=[4, 4]),
            dict(nu=0.5),
            dict(E=float("inf")),
            dict(stages=[-1]),
            dict(observations=[[7, 30]]),
            dict(extra="unsupported"),
        ):
            with self.assertRaises(ValueError):
                strip.validate(dict(m, **update))

    def test_mapping(self):
        m = fixture()
        g = mock_input()
        receipt = strip.build(g, m)
        self.assertEqual(g.Soillayers[0].Zones[0].Top, m["height"])
        self.assertIn(32000.0, g.soilmat.call_args.args)
        self.assertEqual(
            [g.LineLoads[0].qy_start[p] for p in g.Phases[1:]], [-25.0, -50.0]
        )
        self.assertEqual(receipt["phases"], strip.labels(m))
        self.assertEqual(
            strip.model(m)["stages"][0]["loads"][0]["traction"], [0, -25000]
        )
        with self.assertRaises(ValueError):
            strip.build(g, m)

    def test_reject_failed_input(self):
        with self.assertRaises(RuntimeError):
            strip.build(mock_input(2), fixture())
        g = mock_input()
        g.Points = [Obj()]
        with self.assertRaises(ValueError):
            strip.build(g, fixture())
        g.setproperties.assert_not_called()

    def test_result_mapping(self):
        m = fixture()
        g = MagicMock()
        g.Phases = [Obj(Identification=Obj(value=n)) for n in strip.labels(m)]
        receipt = strip.build(mock_input(), m)
        g.getsingleresult.side_effect = [-0.01, 0.0, -0.02, -0.01]
        rows = strip.extract(g, m, receipt, "SYNTHETIC-CONTRACT")
        self.assertEqual(len(rows), 4)
        self.assertEqual(g.getsingleresult.call_args.args[-1], (3, 5))
        with tempfile.TemporaryDirectory() as directory:
            for ext in ["csv", "json"]:
                f = Path(directory) / ("test." + ext)
                strip.write(f, rows)
                with self.assertRaises(FileExistsError):
                    strip.write(f, rows)
                data = strip.read(f)
                diff = strip.differences(m, data)
                self.assertIsNone(diff[1]["relativeError"])
                self.assertAlmostEqual(diff[0]["difference_m"], diff[0]["uy_m"] + 0.01)
                self.assertAlmostEqual(diff[0]["uy_m"] * 2, diff[2]["uy_m"])
                data[0]["phase"] = "wrong"
                with self.assertRaises(ValueError):
                    strip.differences(m, data)
        with self.assertRaises(ValueError):
            strip.extract(g, m, {}, "test")
        g.getsingleresult.side_effect = [float("nan")] * 4
        with self.assertRaises(ValueError):
            strip.extract(g, m, receipt, "test")
