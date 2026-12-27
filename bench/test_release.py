"""Mutate copies of the actual public regression evidence, never the grader."""
import copy
from unittest import TestCase
from unittest.mock import patch

from bench import release


class EvidenceTests(TestCase):
    @classmethod
    def setUpClass(cls):
        evidence = release.read(release.ROOT / "reports/v7-development.json")
        cls.track = evidence["trackB"]
        cls.catalog = evidence["trackA"]["tasks"]
        if evidence["trackC"] is not None or evidence["designApproval"] is not False:
            raise ValueError("Unexpected blind or approval claim")

    def check(self, change):
        report = copy.deepcopy(self.track)
        change(report)
        # Archived evidence remains testable after the general solver evolves.
        with patch.object(release, "snapshot", return_value=self.track["source_sha256"]):
            release.check_track(report, "B", self.catalog)

    def test_archived_public_records(self):
        self.check(lambda r: None)

    def test_rejects_changed_solver_or_aggregate(self):
        for change in [lambda r: r["source_sha256"].pop("tracks/decks.py"),
                       lambda r: r["scores"].update(overall=0),
                       lambda r: r.update(commit="unpublished"),
                       lambda r: r.update(mode="blind-container")]:
            with self.assertRaises(ValueError):
                self.check(change)

    def test_rejects_partial_replay_and_failed_or_duplicate_tasks(self):
        for change in [lambda r: r["tasks"][0].update(converged=False),
                       lambda r: r["tasks"][0].update(extractionVerified=False),
                       lambda r: r["tasks"][0].update(score=float("nan")),
                       lambda r: r["tasks"].pop(),
                       lambda r: r["tasks"][0].update(r["tasks"][1])]:
            with self.assertRaises(ValueError):
                self.check(change)

    def test_synthetic_classification_is_required(self):
        catalog = release.read(release.ROOT / "reports/teamg-catalog.json")
        rows = [dict(r, status="complete", inputHash="a"*64, calculatedAt="unit") for r in catalog["cases"]]
        test = dict(version=catalog["version"], results=rows, nodeVersion="test")
        self.assertEqual(release.check_synthetic(test, catalog)["count"], 80)
        rows[0]["classification"] = "MEASURED_FIELD"
        with self.assertRaises(ValueError):
            release.check_synthetic(test, catalog)
