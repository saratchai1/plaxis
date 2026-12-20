# CPU performance and sparse FEM accuracy

Run from the repository root with the project Python environment active.

```sh
python scripts/profile-fem.py --study > reports/performance-v6.json
python scripts/profile-fem.py --case coupled --cells 24 --steps 16 --repeat 1
```

The profiler accepts 2–80 cells per 2D side, 2–12 cells per brick side, 1–32 time increments, 1–5 fresh process repetitions and a per-process timeout of 2–120 seconds. A failure or timeout marks the case and makes the command exit nonzero. Inputs above the limits for `--cells`, `--brick` and `--steps` were each checked for rejection with exit code 2. No external service or accelerator is required.

## Measurements

The archived [JSON measurements](../reports/performance-v6.json) cover 21 isolated solves of seven synthetic configurations. All used a Linux x86-64 environment, Python 3.12.14, NumPy 2.3.5 and SciPy 1.17.0. BLAS and OpenMP were asked to use one thread. Timing covers the complete in-process `general.solve` operation and excludes interpreter startup, importing dependencies and exporting JSON. Instrumented subclasses time the original solver methods. Independent phase medians do not sum exactly to the wall-time median. Peak RSS includes the interpreter, dependencies, numerical workspace and retained results. The script reports RSS on Linux and macOS and returns null on platforms without these counters.

| Model | Grid | Steps | Total DOF | Median ms | Maximum RSS MiB | Relative settlement error |
|---|---|---|---|---|---|---|
| Plane strain | 24² | 1 | 1,250 | 16.78 | 51.0 | 5.44 × 10⁻¹⁵ |
| Plane strain | 48² | 1 | 4,802 | 170.48 | 71.8 | 1.04 × 10⁻¹⁴ |
| Coupled | 24² | 8 | 1,875 | 51.57 | 61.4 | 2.022% |
| Coupled | 48² | 8 | 7,203 | 346.94 | 116.8 | 2.027% |
| Coupled | 48² | 32 | 7,203 | 705.72 | 196.1 | 0.525% |
| 3D elastic | 4³ | 1 | 375 | 12.41 | 49.3 | 6.66 × 10⁻¹⁶ |
| 3D elastic | 9³ | 1 | 3,000 | 152.78 | 85.1 | 2.11 × 10⁻¹⁵ |

All cases impose 50 kPa vertical compression on a confined, 2 m deep layer with E = 20 MPa and ν = 0.3. The elastic reference is qH/M for constrained modulus M. Coupled runs use a one-day endpoint with α = 0.9, storage = 10⁻⁸ Pa⁻¹ and k = 10⁻⁸ m/s. The [single-drainage Fourier series](GENERAL_FEM.md) supplies an independent reference. Small algebraic residuals coexisted with significant time discretization error. At eight steps, doubling the mesh resolution did not improve settlement. At fixed 48² resolution, shortening the time step fourfold reduced the error to 0.525%. The largest relative algebraic residual recorded was 6.91 × 10⁻¹⁶ or less. Coupled integrated water imbalance per step remained below 7.05 × 10⁻¹⁷ m³.

## Bottlenecks and execution guidance

Scaling, elimination and sparse factorization took 105.2 ms for the 48² elastic system and 94.4 ms for the 9³ brick system. The 48² coupled matrix had 188,456 stored entries and occupied 2,290,288 bytes as CSR. Its reduced SuperLU factorization reported 1,427,593 entries. Planning RAM from CSR storage alone would substantially understate requirements. All 32 constant-step increments reused a single factorization. Extraction of full states took a median 307.4 ms in this run, exceeding the 161.3 ms for all backsolves and linear residual evaluations. A future memory reduction should stream selected fields and preserve explicit observation histories. Another candidate is a block-preconditioned iterative solve compared against direct factors at matched tolerances.

These timings describe the sampled cloud CPU under shared load. Do not extrapolate them to a project-scale nonlinear model or a specific workstation. Re-run in WSL2 or Linux with the target memory allocation before increasing mesh size. CPU execution is the measured path. GPU performance and Windows-native memory use remain unverified.
