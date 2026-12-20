# GeoFlow job controller

Use Node 22.14 or newer. The deterministic controller parses English and Thai engineering terms with explicit quantity tokens. It works offline. The parser does not interpret arbitrary prose, layered profiles, changing surcharges, unsaturated conditions or stress history. Review the recognized quantities and modelling assumptions before using results. For example, the following job applies a step and holds it on a saturated confined unit-area column with a drained top.

~~~sh
npm run job -- run "consolidation H=5 m E=10 MPa nu=0.3 k=1e-8 m/s q=50 kPa duration=30 d"
npm run job -- state JOB-ID
npm run job -- cancel JOB-ID
npm run job -- resume JOB-ID
~~~

Prompts for input checks include

- Analyze consolidation settlement of a saturated clay layer under a uniform surcharge.
- วิเคราะห์การทรุดตัวของชั้นดินเหนียวอ่อน ภายใต้น้ำหนักคันทาง
- วิเคราะห์เสถียรภาพตลิ่งกรณีลดระดับน้ำ 11.7 เมตร ภายใน 30 วัน

The first two require parameters. Supply H, E, nu, hydraulic conductivity k, q and duration as in the executable example. The third requires a bank geometry, soil data and a hydraulic schedule and is unsupported by this column controller. Use the separate S6006 workflow for that specific research geometry. Unknown and incompatible quantities require review. The parser only validates recognized labels.

For integration import jobStore and intake from workflows/jobs.mjs. Pass a store, a source tag and a payload. The local adapter takes a string, codex takes {prompt}, mcp takes {arguments:{instruction}}. They accept client-provided requests and do not run provider sessions. See MCP_SETUP.md for direct project tools and COMPETITION.md for matched agent trials.

Use a trusted single-writer job directory runs/jobs. Each UUID directory records the original prompt, model, SHA-256, attempts and event history. A worker has a 192 MiB JS old-generation ceiling and a 30 s default deadline. Typed arrays can allocate outside this ceiling. Two attempts are allowed by default. Resume after a failed attempt or stopped process restarts from the persisted model. Avoid concurrent resume from different processes. Cancellation is terminal. Provide corrected input as a new job. A complete solve writes calculation.json with three meshes/time schedules, nodal arrays, reference, residuals and convergence diagnostics. REVIEW_REQUIRED is a hold for independent engineering review. There is no automated design approval.
