# Round 26 · Independent checks for staged confined consolidation

**Result on the synthetic example.** The largest difference between the graded P2 reference and the finest Q4/H8 results using the same 38 increments was 0.01852% of the peak reference value. Changing the reference to one with exact time integration on its FE mesh revealed a 4.36360% pressure discrepancy for the 38-increment Q4 model. At 608 increments the latter fell to 0.29745%. The short run is inadequate for the specified 0.5% temporal check despite small algebraic residuals.

[Compact results and input parameters](../reports/v7-independent.json) · [Reference implementation](../crossv6/site_reference.py) · [Comparison](../crossv6/site_compare.py) · [Tests](../crossv6/test_site_compare.py)

## Reproduction

Run in the activated project environment with the pinned scikit-fem and SciPy dependencies.

~~~sh
python -m unittest crossv6.test_site_compare -v
python -m crossv6.site_compare
python -m crossv6.site_compare --output reports/v7-independent.json
~~~

The second command writes to the ignored runs directory. The third regenerates the tracked numerical report with source, model and expanded deck hashes, library versions, timestamps, solver diagnostics and normalized differences. Use the third command only when updating evidence. Exiting with an error means the study did not qualify.

## Physical model

The same horizontally uniform two-layer problem runs in Q4 plane strain with 1 m out-of-plane extent and H8 three dimensions with depth 2.65 m. Width is 5 m. The base prevents vertical displacement and side faces prevent normal motion. Only the top drains. The drain fixes excess pressure at zero. The initial fields are zero. The vertical coordinate increases upward from the base. Pressures below zero during unloading represent negative **excess** pore pressure in a saturated linear model.

| Layer from base | Thickness (m) | E (MPa) | ν | Conductivity (m/s) | Storage (1/Pa) | Biot α |
|---|---:|---:|---:|---:|---:|---:|
| Lower | 2.40 | 7.3 | 0.34 | 1.6 × 10⁻⁸ | 2.0 × 10⁻⁸ | 0.96 |
| Upper | 1.45 | 11.6 | 0.28 | 4.2 × 10⁻⁸ | 1.5 × 10⁻⁸ | 0.88 |

The applied uniform compression is 47.5 kPa for one day, 84 kPa for the following ten days and 14 kPa for two more days. Each change takes effect at stage start. Values are absolute. The original schedule has 6, 20 and 12 increments respectively.

## Independent finite element equations

The reference exploits symmetry and solves the stratified one-dimensional pressure problem using scikit-fem quadratic line elements. Its module imports no production solver. The production path retains coupled displacement and pressure unknowns and stabilized equal-order elements. Both implementations depend on NumPy and SciPy.

For each layer the constrained modulus is
$M=E(1-\nu)/[(1+\nu)(1-2\nu)]$.
Uniform positive compression $q$ gives vertical strain
$\epsilon_y=(\alpha p-q)/M$ using tensile-positive strain. With $D=S+\alpha^2/M$, the weak form reduces to
$C\dot p+Kp=g\dot q$.
For quadratic basis functions $N_i$, assemble

- $C_{ij}=\int D N_i N_j\,dy$
- $K_{ij}=\int (k/9810) N'_i N'_j\,dy$
- $g_i=\int (\alpha/M)N_i\,dy$

Here 9810 N/m³ is water unit weight. Each material has its own integration interval. A shared degree of freedom at an interface enforces pressure continuity and the weak form transmits the flux. Vertical line elements use twice the production cell count per layer. A local coordinate map $s(\xi)=\xi-\sin(2\pi\xi)/(4\pi)$ clusters elements at layer ends and the drain while keeping positive spacing.

Backward Euler solves $(C+\Delta t K)p_{n+1}=Cp_n+g\Delta q$ on free DOF using a banded Cholesky factorization in height order. Net outflow over a step is the negative drained-node residual times plan area. An independent volume check evaluates $A\,\mathbf{1}^T(C\Delta p-g\Delta q)$ plus that outflow. Downward settlement is $q\sum H_i/M_i-g^Tp$. The base-node pressure is reported in Pa.

A second time integration solves the free generalized eigenproblem $K V=C V\Lambda$ with $V^TCV=I$. Each load jump adds $V^Tg\Delta q$ to the modal coefficients. Every mode then decays exponentially at its own rate while the load is constant. The cumulative water discharge follows the integrated storage change from the zero initial state. This integrates the semidiscrete P2 equations exactly in time up to floating-point error. The P2 spatial approximation remains. The dense eigenanalysis is restricted to 512 free DOF and verifies positive rates, eigen-equilibrium and mass orthogonality.

## Evidence and acceptance

For each quantity we use the maximum absolute difference over the 38 matched timestamps divided by the maximum absolute reference history. Zero reference scale, nonfinite observations, missing records, different times, loads or stage indices invalidate comparison. The discharge comparison uses signed **cumulative** m³ through each sampled time, including inflow during unloading.

Both spatial paths yield the same percentages to the precision shown. Horizontal resolution stays at two elements per horizontal axis because the analytical loading is uniform.

| Cells per layer | Settlement | Base pressure | Net discharge |
|---:|---:|---:|---:|
| 4 | 0.23009% | 0.25846% | 0.29463% |
| 8 | 0.05776% | 0.06475% | 0.07398% |
| 16 | 0.01446% | 0.01622% | 0.01852% |

The time study keeps 16 vertical cells per layer in plane strain. It compares each Q4 history with the same 128-free-DOF P2 modal solution.

| Total increments | Settlement | Base pressure | Net discharge |
|---:|---:|---:|---:|
| 38 | 2.25253% | 4.36360% | 2.80480% |
| 76 | 1.16501% | 2.27107% | 1.45294% |
| 152 | 0.58407% | 1.16650% | 0.72927% |
| 304 | 0.28594% | 0.59096% | 0.35714% |
| 608 | 0.13546% | 0.29745% | 0.16905% |

The 1,216-step P2 backward Euler reference still differs from the modal reference by 0.14903% in pressure. The 608-step Q4 comparison with this backward Euler reference gives 0.14853% in pressure. Common time-discretization error can therefore make agreement look closer. The first exploratory 608-step P2 comparison with 38 Q4 steps gave 4.07625% pressure difference. The additional temporal refinements retain the same stage boundaries and physical parameters.

Each error sequence must decrease strictly. The finest spatial and temporal comparisons, including P2 backward Euler self-refinement and modal comparison, must remain below 0.5%. Spatial studies additionally require normalized residual below 10⁻⁷, water balance error below 10⁻⁹ m³ per increment, and force imbalance below 0.1 N. The site and reference solvers enforce further internal checks. The tests also compare the homogeneous case with the one-sided Terzaghi Fourier series using nonzero storage, test superposition of a finite load pulse and test time-partition invariance of the modal solution.

These criteria apply to this synthetic verification study only. The two production dimensions exercise the same physical symmetry. Partial loads, irregular geology, anisotropic multidirectional drainage, large strains, desaturation and plasticity require other checks. The study supplies no field validation, proprietary solver comparison, safety classification or design approval.
