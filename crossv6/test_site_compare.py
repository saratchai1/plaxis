import copy
import math
import unittest

from crossv6.site_compare import differences, run, specimen
from crossv6.site_reference import modal_reference, reference


class ConfinedColumn(unittest.TestCase):
    def test_homogeneous_terzaghi_with_nonzero_storage(self):
        model = specimen(24, "plane_strain")
        layer = model["layers"][0]
        model["layers"] = [layer]
        a, nu, h = layer["alpha"], layer["nu"], layer["thickness"]
        m = layer["E"] * (1 - nu) / ((1 + nu) * (1 - 2 * nu))
        cap = layer["storage"] + a**2 / m
        q = 62000
        tv = 0.4
        model["stages"] = [
            dict(steps=600, duration=tv * h**2 * cap * 9810 / layer["k"], surcharge=q)
        ]
        result = reference(model)
        final = result["history"][-1]
        b = [(i + 0.5) * math.pi for i in range(80)]
        p0 = q * a / (m * cap)
        p_base = p0 * sum(
            2 * (-1) ** i * math.exp(-tv * r**2) / r for i, r in enumerate(b)
        )
        p_mean = p0 * sum(2 * math.exp(-tv * r**2) / r**2 for r in b)
        exact = {
            "pressure": p_base,
            "settlement": h * (q - a * p_mean) / m,
            "cumulativeOutflow": model["width"] * h * cap * (p0 - p_mean),
        }
        modal = modal_reference(model)["history"][-1]
        for key, target in exact.items():
            self.assertLess(abs(modal[key] / target - 1), 1e-6, key)
            self.assertLess(abs(final[key] / target - 1), 0.002, key)
        self.assertLess(result["maxWaterDefect_m3"], 1e-10)
        self.assertLess(result["maxResidual"], 1e-10)

    def test_modal_decay_unchanged_by_step_partition(self):
        coarse = modal_reference(specimen(8, "plane_strain"))
        fine = modal_reference(specimen(8, "plane_strain", time=4))
        diff = differences(fine["history"][3::4], coarse["history"])
        self.assertLess(max(diff.values()), 1e-10)
        self.assertLess(fine["orthogonalityError"], 1e-9)
        with self.assertRaises(ValueError):
            modal_reference(specimen(80, "plane_strain"))

    def test_layer_order_and_discharge_scaling(self):
        plane = specimen(8, "plane_strain")
        brick = specimen(8, "3d")
        a, b = (reference(model)["history"] for model in (plane, brick))
        for x, y in zip(a, b):
            self.assertEqual(x["pressure"], y["pressure"])
            self.assertEqual(x["settlement"], y["settlement"])
            self.assertAlmostEqual(
                x["cumulativeOutflow"] * brick["depth"], y["cumulativeOutflow"]
            )
        self.assertLess(a[-1]["pressure"], 0)
        self.assertLess(a[-1]["cumulativeOutflow"], a[-13]["cumulativeOutflow"])
        plane["layers"].reverse()
        reverse = reference(plane)["history"]
        self.assertGreater(abs(reverse[-1]["pressure"] - a[-1]["pressure"]), 1000)

    def test_superposed_step_and_release(self):
        load = specimen(4, "plane_strain")
        load["stages"] = [dict(steps=20, duration=360000, surcharge=28000)]
        pulse = copy.deepcopy(load)
        pulse["stages"] = [
            dict(steps=10, duration=180000, surcharge=q) for q in (28000, 0)
        ]
        a, b = (reference(model)["history"] for model in (load, pulse))
        for key in ("settlement", "pressure", "cumulativeOutflow"):
            self.assertAlmostEqual(a[-1][key] - a[9][key], b[-1][key], delta=1e-8)

    def test_reference_rejects_units_nonphysical_and_overbudget_input(self):
        model = specimen(16, "plane_strain")
        for changes in (dict(units="kPa"), dict(mode="plane_stress"), dict(depth=1)):
            with self.assertRaises(ValueError):
                reference(dict(model, **changes))
        for changes in (
            dict(k=0),
            dict(cells=True),
            dict(storage=float("nan")),
            dict(nu=0.5),
        ):
            with self.assertRaises(ValueError):
                reference(dict(model, layers=[dict(model["layers"][0], **changes)]))
        with self.assertRaises(ValueError):
            reference(specimen(160, "3d", time=16), space=16, time=32)

    def test_matching_rejects_shifted_partial_and_nonfinite_data(self):
        rows = reference(specimen(4, "plane_strain"))["history"]
        with self.assertRaises(ValueError):
            differences(rows[:-1], rows)
        for key in (
            "time",
            "stage",
            "surcharge",
            "settlement",
            "pressure",
            "cumulativeOutflow",
        ):
            with self.assertRaises(ValueError):
                differences([dict(rows[0], **{key: math.nan}), *rows[1:]], rows)

    def test_graded_reference_matches_two_coupled_models_under_refinement(self):
        data = run()
        self.assertTrue(data["passed"])
        self.assertEqual(len(data["spatial"]["3d"]), 3)
        self.assertEqual(len(data["timeRefinement"]), 5)
        for mode in ("plane_strain", "3d"):
            row = data["spatial"][mode][-1]
            self.assertEqual(row["matchedStates"], 38)
            self.assertLess(max(row["peakNormalizedErrors"].values()), 0.005)
