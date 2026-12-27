# Installation and operation

Use a local Linux workstation or WSL2, Git, Node 22.14+ with npm and Python 3.12 with venv. The benchmark runner uses POSIX resource limits and wait4. Windows users can run the commercial export script separately on a licensed workstation. No CUDA, external API account or proprietary software is required for the open solver paths.

Extract the GeoFlow-v7 source ZIP into a private directory. Alternatively, clone the local bundle using `git clone --branch feature/geoflow-ai-v7 /path/to/GeoFlow-v7.bundle plaxis`. Start in the directory containing package.json. Use `bash scripts/local-v7.sh setup` and `bash scripts/local-v7.sh start` for the application. For manual installation including the optional benchmark checkout, use a new workspace.

~~~sh
python -m venv .venv
. .venv/bin/activate
npm run setup
git clone https://github.com/Sompote/GeoFEM-Bench.git ../GeoFEM-Bench
git -C ../GeoFEM-Bench checkout --detach a67ea121d383f185dde19c24694849da604b08f8
npm test
npm run dev
~~~

Run the commands from the repository root. Activate .venv in each new shell. Setup installs the nested MCP lockfile and pinned numerical requirements. The dev server uses port 3000 on loopback. Use `npm run dev -- --host 127.0.0.1` for a private local session. Open http://127.0.0.1:3000/ or http://127.0.0.1:3000/site.html. Do not expose the development server on an untrusted network. It serves web/ and an explicit legacy Python download. Keep sensitive records outside these paths. Use Ctrl+C to stop it.

| Command | Action |
|---|---|
| npm run mcp | Launch stdio. Client examples in [MCP setup](MCP_SETUP.md) |
| npm run job -- run "consolidation H=5 m E=10 MPa nu=0.3 k=1e-8 m/s q=50 kPa duration=30 d" | Create and execute a persistent trial |
| npm test | Combined Node and Python suites. One upstream test skips if the adjacent checkout is absent |
| npm run build | Rebuild dist/ from source, overwriting generated files there |
| npm run test:full | Tests, build, portable worker equivalence, independent FE, ZIP checks and browser exercise |
| npm run verify:site | Independent quadratic FE and modal time checks |
| npm run verify:monitoring | Synthetic comparison using fresh solver output |
| npm run benchmark:v7 | Both public tracks, 80 synthetic exercises and integrity checks under runs/v7 |
| npm run benchmark:list | Discover public tasks |
| npm run benchmark:all | All 54 development tasks, official numeric grading, JSON and HTML history |
| npm run benchmark:report | Render the current summary in runs/benchmark.html |
| npm run benchmark:figures | Plot local raw numerical results |
| npm run benchmark:teamg | Generate and execute 80 synthetic trials |
| npm run s6006:elastic | Recompute all six elastic histories |
| npm run s6006:viewer | Generate the 30-day plastic viewer, then reload Drawdown |
| npm run verify:sensitivity | Recompute 23 paired numerical checks |
| npm run verify:cross | Run the independent mixed FE check |

For browser and plotting dependencies run `python -m pip install playwright==1.62.0 matplotlib==3.10.8` then `python -m playwright install chromium` if no system chromium is present. Linux Chromium also needs its usual shared libraries. The browser suite uses port 3748 by default and accepts WORKBENCH_TEST_PORT. For daily playback coverage generate the local viewer first. Full raw results and browser exports are in ignored runs/. Store selected outputs securely outside generated directories before rebuilding. Staging report summaries for the web happens at dev startup or build.

For offline containers, limits, upstream structure and reproduction see [benchmark setup](BENCHMARK_SETUP.md). Use [TEAMG](TEAMG.md) for nonlinear retries, [interchange](INTERCHANGE.md) for PLAXIS and file imports, and [continuation](NEXT_DEVELOPMENT_PHASE.md) for changes after this checkpoint.
