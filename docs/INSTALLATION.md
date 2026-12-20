# Installation and operation

Use a local Linux workstation or WSL2, Git, Node 22.14+ with npm and Python 3.12 with venv. The benchmark runner uses POSIX resource limits and wait4. Windows users can run the commercial export script separately on a licensed workstation. No CUDA, external API account or proprietary software is required for the open solver paths.

~~~sh
git clone -b feature/geoflow-ai-v5 https://github.com/saratchai1/plaxis.git
cd plaxis
python -m venv .venv
. .venv/bin/activate
npm run setup
git clone https://github.com/Sompote/GeoFEM-Bench.git ../GeoFEM-Bench
git -C ../GeoFEM-Bench checkout --detach a67ea121d383f185dde19c24694849da604b08f8
npm test
npm run dev
~~~

Run the commands from the repository root. Activate .venv in each new shell. Setup installs the nested MCP lockfile and pinned numerical requirements. The dev server uses port 3000 and binds all interfaces. Use `npm run dev -- --host 127.0.0.1` for a private local session. Open http://localhost:3000/. Do not expose the development server on an untrusted network. It serves web/ and an explicit legacy Python download. Keep sensitive records outside these paths. Use Ctrl+C to stop it.

| Command | Action |
|---|---|
| npm run mcp | Launch stdio. Client examples in [MCP setup](MCP_SETUP.md) |
| npm run job -- run "consolidation H=5 m E=10 MPa nu=0.3 k=1e-8 m/s q=50 kPa duration=30 d" | Create and execute a persistent trial |
| npm test | Combined Node and Python suites. One upstream test skips if the adjacent checkout is absent |
| npm run build | Rebuild dist/ from source, overwriting generated files there |
| npm run test:full | Tests, build, portable worker equivalence, independent FE, ZIP checks and browser exercise |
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
