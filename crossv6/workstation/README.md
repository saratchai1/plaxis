# Windows engineering workstation

Use only with a local authorized installation. No vendor package, key or customer data is distributed. The PowerShell launcher forwards arguments to `strip.py`. The export and comparison workflow requires the repository checkout. Run from its root and keep private files outside the repository.

## Synthetic 2D strip

The SI profile `strip.json` admits one plane-strain elastic layer, dry conditions, x right, y up, vertical sides restrained horizontally, fixed base, positive absolute stage pressure and observation pairs in local metres. Width, height, strip limits, cells, Young's modulus (Pa), Poisson ratio, observation points and pressures (Pa) are editable. Both paths sample total Uy (m). Interpret negative values as settlement. PLAXIS receives E in kPa, negative uniform qy in kN/m per metre out of plane and chained phase identifiers containing a model digest. GeoFlow solves each absolute load. This equivalence requires linear elasticity, unchanged geometry and no displacement resets.

1. Install Python with the project dependencies for the local calculation. Separately locate the vendor Python executable with `plxscripting.easy`. Check the installed PLAXIS 2D Command Reference for `soilmat`, `lineload`, `activate`, `phase` and `getsingleresult` and Bentley Remote Scripting guidance KB0108870 and KB0108707. Start a dedicated empty disposable Input project. Never use an existing design session. The Input command **changes the blank model and submits calculations**. It does not close a project, overwrite a file, or save the new native project.
2. Enable only localhost Remote Scripting. Choose local ports and the actual vendor version. Enter credentials only in the password prompt. Replace the example paths below. Use fresh destination names on each attempt.

```powershell
$run = ".\crossv6\workstation\Run-GeoFlow.ps1"
$local = ".\.venv\Scripts\python.exe"
$vendor = "C:\VendorPython\python.exe"
$build = "REPLACE_WITH_INSTALLED_VERSION"
& $run local C:\Private\geo.csv -Python $local
& $run input C:\Private\receipt.json -Port 10000 -Version $build -Python $vendor -EmptyInput
```

3. Inspect and save the native project privately. Verify the material and drained setting, m and kN, lateral fixity, bottom fixity, water head −1 m, dry K₀ initialization, active loads and negative qy at both ends. GeoFlow computes incremental displacement about the reference. PLAXIS initializes with γunsat = 18 and γsat = 20 kN/m³. Confirm zero initial movement and unchanged body loads. Native mesh coarseness 0.05 does not imply identical cells. Review phase logs for successful full loading and no displacement reset before comparing. Open that calculated model in Output and enable its separate loopback server.

```powershell
& $run output C:\Private\vendor.json -Source C:\Private\receipt.json -Port 10001 -Version $build -Python $vendor
& $run compare C:\Private\differences.csv -Source C:\Private\vendor.json -Python $local
```

Use `-Fixture` with the same custom JSON at every step. CSV and JSON table formats are selected by filename extension. Both require matching phase, sensor order, coordinates, digest, consistent software version and finite responses. The difference is GeoFlow minus PLAXIS. Relative error is absent for a zero denominator. A receipt records the Input calculation check, but cannot authenticate an exported file. Verify releases manually and retain original exports. Any unsupported wrapper property or API failure requires version-specific review. Native commands have only been exercised against synthetic contract objects. For existing PLAXIS 3D results use [the read-only adapter](../../docs/INTERCHANGE.md). 3D project generation is unsupported.

## Tellus3D

No authorized Tellus3D service or tool schema was exposed here. After repository setup, the following discovery command accepts an operator-provided loopback Streamable HTTP MCP endpoint. Supply the optional `TELLUS_MCP_TOKEN` via a local credential manager. Use the actual configured port. The client initializes and lists tool schemas only.

```powershell
node crossv6/workstation/tellus.mjs http://127.0.0.1:5260/mcp
```

Check response names, units, output contracts, capabilities and license before writing a vendor mapping. No solver calls are guessed. Until a schema is reviewed, use [authorized tabular exports](../../docs/INTERCHANGE.md).
