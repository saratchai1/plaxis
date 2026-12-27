"""Run suites in isolation to keep the different test discovery roots disjoint."""
from pathlib import Path
import os
import subprocess
import sys

root = Path(__file__).resolve().parents[1]
os.chdir(root)
os.environ.update(OPENBLAS_NUM_THREADS='1', MKL_NUM_THREADS='1', OMP_NUM_THREADS='1')
node_files = ['tests/domain.test.mjs', 'scripts/workbench.test.mjs', 'scripts/site.test.mjs']
for directory in ['tests/soil3d', 'mcp', 'workflows', 'teamg', 'investigation']:
    node_files.extend(sorted(str(p) for p in Path(directory).glob('*.test.mjs')))
node_files.append('crossv6/test_tellus.mjs')
commands = [['node', '--test', '--experimental-test-isolation=none', *node_files]]
for suite in ['tests', 'bench', 'competition', 'numerical', 'validation', 'interchange', 'general', 'continuum', 'mechanics', 'tracks', 'crossv6']:
    commands.append([sys.executable, '-m', 'unittest', 'discover', '-s', suite, '-p', 'test_*.py'])
failed = []
for command in commands:
    print('Running', *command[:7], flush=True)
    if subprocess.run(command).returncode:
        failed.append(command[:7])
if failed:
    sys.exit(f"Failed suites {failed}")
