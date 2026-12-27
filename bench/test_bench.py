import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from bench import run


class HarnessTests(unittest.TestCase):
    def setUp(self):
        self.tmp = TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.out = self.root / 'output'
        self.out.mkdir()
        self.task = dict(id='unit-test-contract', quantities={'force': {}})

    def test_split_checkout_location(self):
        with patch.dict("os.environ", GEOFEM_BENCH=str(self.root)):
            self.assertEqual(run.repository(), self.root.resolve())
        with patch.dict("os.environ", GEOFEM_BENCH=""):
            self.assertEqual(run.repository(), run.ROOT.parent / "GeoFEM-Bench")

    def test_docker_contains_no_checkout_or_host_network(self):
        with patch('os.getuid', return_value=2000):
            cmd = run.docker_command('sha256:' + 'a'*64, '/public', '/empty', 'example', 512, 'test')
            for arg in ['--network=none', '--read-only', '--pull=never', '--cap-drop=ALL',
                        'type=bind,source=/public,target=/public,readonly',
                        'type=bind,source=/empty,target=/app/output']:
                self.assertIn(arg, cmd)
            self.assertEqual(2, cmd.count('--mount'))
            self.assertNotIn(str(run.ROOT), ' '.join(cmd))
            with self.assertRaises(ValueError):
                run.docker_command('latest', '/public', '/empty', 'example', 512, 'test')

    def test_file_link_rejected(self):
        (self.out / 'answer.json').symlink_to(__file__)
        with self.assertRaises(ValueError):
            run.safe_read(self.out / 'answer.json')

    def test_bad_submission_rejected(self):
        (self.out / 'report.md').write_text('Fixture')
        (self.out / 'evidence.json').write_text('{}')
        for bad in [True, '12', None, float('nan'), float('inf')]:
            answer = dict(task=self.task['id'], software='Test', quantities={'force':bad})
            (self.out / 'answer.json').write_text(json.dumps(answer))
            with self.assertRaises(ValueError):
                run.submission(self.out, self.task)

    def test_ambiguous_or_incomplete_submission(self):
        (self.out / 'report.md').write_text('Fixture')
        (self.out / 'answer.json').write_text(json.dumps(dict(task=self.task['id'], software='Test', quantities={'force':2})))
        for raw in ['{"residual":1e400}', '{"a":1,"a":2}']:
            (self.out / 'evidence.json').write_text(raw)
            with self.assertRaises(ValueError):
                run.submission(self.out, self.task)
        (self.out / 'evidence.json').write_text('{}')
        self.task['quantities']['settlement'] = {}
        with self.assertRaises(ValueError):
            run.submission(self.out, self.task)

    def test_denominator(self):
        rows = [dict(status="GRADED", score=.5, tier='B'), dict(status="TIMEOUT", score=None, tier='B'),
                dict(status="UNSUPPORTED", score=None, tier='A')]
        s = run.summarize(rows)
        self.assertAlmostEqual(s['overall'], .5/3)
        self.assertEqual(s['B'], .25)
        self.assertIsNone(s['A'])
        self.assertIsNone(s['C'])

    def test_timeout(self):
        result = run.execute([sys.executable, '-c', 'import time; time.sleep(5)'], self.out, .15, 256)
        self.assertTrue(result['timeout'])
        self.assertLess(result['runtime_s'], 2)

    def test_process_meter(self):
        r = run.execute([sys.executable, '-c', 'import sys;sys.exit(3)'], self.out, 5, 256)
        self.assertEqual(3, r['exit_code'])
        self.assertGreater(r['peak_rss_kib'], 0)

    def test_grading_is_independent(self):
        # Contract fixture for the *grader* only. No official task input or expected value here.
        def fixture(repo, path):
            if path.endswith('reference.json'):
                return b'{}'
            return b'''import json,sys
assert "--no-judge" in sys.argv
print(json.dumps({"task":"unit-test-contract","numeric":0,"quantities":[
    {"reported":2,"reference":5,"score":0,"unit":"N","quantity":"force"}]}))
'''
        with patch.object(run, 'blob', side_effect=fixture):
            result = run.grade(self.root, self.task['id'], {})
        self.assertEqual(result['score'], 0)
        self.assertEqual(result['errors']['force']['absolute'], 3)
        self.assertEqual(result['errors']['force']['relative'], .6)
        self.assertNotIn('reference', json.dumps(result))

    @unittest.skipUnless(run.REPO.is_dir(), "optional GeoFEM-Bench checkout")
    def test_catalog_and_public_assets(self):
        tasks = run.catalog(run.REPO)
        for t in tasks:
            manifest = run.prepare(run.REPO, t['id'], self.root / t['id'])
            self.assertIn('instruction.md', manifest)
            self.assertTrue(all(k=='instruction.md' or k.startswith('environment/data/') for k in manifest))


if __name__ == '__main__':
    unittest.main()
