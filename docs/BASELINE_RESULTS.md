# Round 01 baseline

Checked out f559b17 on Linux with Node 24.22.3 and Python 3.12.14. The original npm test stopped after 39 of 40 Node files passed. The Python fingerprint subprocess timed out waiting for stdin EOF under sandbox restrictions. The same pattern blocked geotechnical packaging. Passing the small UTF-8 JSON as a positional argument preserves the fingerprint and ZIP CRC checks. Direct solver guards and three new regressions are described in CODE_AUDIT.md. After fixes, 298 Node and 26 Python tests passed, none skipped.

Run from repository root with NumPy 2.3.5 and SciPy 1.17.0.

~~~sh
node --test --test-isolation=none tests/domain.test.mjs tests/soil3d/*.test.mjs
python -m unittest discover -s tests -p 'test_*.py'
node scripts/verify-biot-column.mjs
node scripts/verify-biot-tet10.mjs
npm run verify:independent
npm run build && npm run verify:portable
npm run package:review && npm run package:geotech
~~~

The NumPy/SciPy stiffness and recovery checks passed on 4 bank meshes, 7 states each, plus two layered columns, two constant-stress patches and a quadratic-displacement patch. Across bank cases maximum displacement difference was 5.611e-10 m and maximum stress difference 1.830e-6 kPa. The forces are shared with JS. This does not independently check load modelling. Portable verification reproduced bundled elastic, review, quadratic and drawdown worker fields. Packaging passed with 66 entries and a maximum example phase residual of 9.91e-9.

The saturated Tet10/Tet4 column, compared with the independent Fourier solution, gave the following maxima over saved times.

Layers | dt (day) | Settlement error (mm) | Pressure error (kPa)
---|---|---|---
8 | 0.08 | 0.008191 | 0.4610
16 | 0.02 | 0.002842 | 0.1530
32 | 0.005 | 0.0007555 | 0.04781

These are joint mesh and time refinements. The maximum absolute water balance discrepancy was 3.55e-16 m³/m² or less. See CAPABILITY_MATRIX.md for K0/OCR, hardening and stability scope. Historical daily animations were exercised through fixtures. Full historical nonlinear CI matrices were not reproduced. Actual daily drawdown checkpoints are a separate round 11 study.
