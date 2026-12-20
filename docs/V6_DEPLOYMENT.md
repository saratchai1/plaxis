# Local and internal engineering preview

Run the server on a trusted Linux workstation or WSL2. The tested environment used Python 3.12, Node 24, a CPU and system Chromium. Node 22.14+ is required. The preview runs on loopback with one local user. It has no remote access control or hosted data service. Use local synthetic inputs until a project owner has authorized the data and reviewed its handling.

## Clean install

~~~sh
git clone --branch feature/geoflow-ai-v6 https://github.com/saratchai1/plaxis.git
cd plaxis
python3.12 -m venv .venv
. .venv/bin/activate
npm run setup
python -m pip check
npm run dev
~~~

Open [Calculations](http://127.0.0.1:3000/#calculate). Keep the terminal open. Stop with Ctrl+C. The server serves the workbench, the browser-native S6006 solver, the four Python demo templates and the local MCP probe. A bare static copy of dist/ provides the earlier portable studios only. Run from the repository for the v6 workbench. On a Windows endpoint with WSL2 use a Linux virtual environment and Linux Node inside WSL. The vendor-specific [PowerShell scripts](../crossv6/workstation/README.md) run separately in a licensed native session.

For an offline site, provision a trusted npm cache and Python wheel directory for the exact platform in advance. Run setup against those approved mirrors. No model provider credentials or GPU are required for normal calculation. Use a fresh virtual environment to avoid conflicting solver versions. Solver imports use GEOFLOW_PYTHON when set or the local .venv interpreter. Keep GEOFLOW_MCP_HOME private. The development server provides no TLS or enterprise authentication. Do not expose its port to a network. An internal release can be distributed with the source, lockfiles, pinned wheels and reviewed build scripts. Maintain the same-origin restriction, separate per-user workspaces and independent access controls. No shared service or public site is deployed here.

## Verification commands

~~~sh
npm test
npm run verify:external
npm run benchmark:teamg
npm run profile:fem
npm run s6006:compare
python -m general < general/column.json
~~~

The portable studios build with `npm run build`. To include the desktop browser and packaging checks, use the following commands. Skip the browser download if a system chromium executable is on PATH. Fresh machines need Chromium system libraries. GitHub hosted runners use the lightweight test suite by default.

~~~sh
python -m pip install -r requirements-browser.txt
python -m playwright install chromium
npm run test:full
~~~

## Pinned benchmark checkout

From the repository root, use a new directory for the upstream copy. To reuse an existing checkout, point GEOFEM_BENCH to its absolute path and verify the pinned object is available. The coordinator reads that object with git show. Keep this checkout inaccessible to runtime agents. It contains grading data.

~~~sh
git clone https://github.com/Sompote/GeoFEM-Bench.git ../GeoFEM-Bench
git -C ../GeoFEM-Bench cat-file -t a67ea121d383f185dde19c24694849da604b08f8
npm run benchmark:all -- --report-file runs/regression.json
npm run benchmark:general
npm run benchmark:report -- --report-file reports/v6-track-b.json
~~~

The current workbench summary is generated at startup. Restart after local report changes. Development commands can rewrite compact reports in reports/. Review git diff before committing. `npm run s6006:study` runs a long CPU study, reusing local evidence after input checks. Keep an independent raw-run directory for each engineering review. Raw states, transcripts, model exports, benchmark inputs and credentials have no place in shared CI artifacts.

## Local MCP and isolated runs

Use `npm run mcp` for a console smoke start. Direct clients should launch node mcp/server.mjs so that stdout is reserved for the protocol. See [Codex CLI and Claude Code](MCP_SETUP.md) and [supported operations](V6_MCP_AUDIT.md). The [offline evaluation guide](V6_BLIND_AGENT_REPORT.md) details the separate Docker dependency and immutable image requirements. Full external agent participation requires independently reviewed images. Never place provider credentials in this checkout.

## Restarting development

Check `git status -sb`, PROJECT_STATUS.json and PROGRESS.md on the integration branch. Compare the desired commit with the latest v5 and v6 refs before making changes. Resume from a clean environment, rerun the specific numerical contract and npm test. Keep the v5 evidence for regression and the separate v6 evidence for new runs. Choosing a newer upstream problem revision requires another explicit pin and public asset review. No scheduler or automatic continuation is installed.
