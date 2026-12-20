"""Map public engineering requirements to an FE discretisation and a verification backlog."""
import argparse
import json
from pathlib import Path
if __package__:
    from .run import ROOT, VERSION, PIN, REPO, catalog, save
else:
    from run import ROOT, VERSION, PIN, REPO, catalog, save

# Category gives a feasible formulation, dimension, solver, time treatment and
# the corresponding engineering qualification gate. They are requirements,
# not a claim that a given adapter has implemented them.
FAMILIES = {
    "column": ("mixed u-p or constrained reduction", "1D", "coupled consolidation", "transient",
               "Verify mass balance, initial step and drainage refinement"),
    "drain": ("radial mixed u-p or constrained reduction", "axisymmetric", "coupled consolidation", "transient",
              "Verify drain flux and radial/time refinement"),
    "mandel": ("mixed displacement-pressure", "plane strain", "coupled consolidation", "transient",
               "Check plate constraint and pressure overshoot"),
    "bearing": ("continuum and footing constraints", "plane strain", "plastic collapse", "load increments",
                "Require mesh and domain convergence of collapse pressure"),
    "circular": ("radial-axial continuum and footing constraints", "axisymmetric", "plastic collapse", "load increments",
                 "Check interface limits and locking"),
    "strength": ("displacement continuum", "plane strain", "strength reduction", "quasi-static",
                 "Verify failure bracket and mode independently"),
    "wave": ("shear line with mass", "1D", "wave equation", "time domain",
             "Check phase, damping, bandwidth and time refinement"),
    "mode": ("shear line with mass", "1D", "generalized eigensolve", "modal",
             "Check eigenpairs and mass orthogonality"),
    "surface": ("in-plane continuum with mass", "plane strain", "wave equation", "time domain",
                "Check source, arrival detection and boundary reflections"),
    "site": ("shear line with mass", "1D", "base acceleration", "time domain",
             "Check component units, frequency band and sampling"),
    "excavate": ("continuum + wall, slab and interface", "plane strain", "staged plastic equilibrium", "construction stages",
                 "Qualify wall joints, interfaces and stress history"),
    "fill": ("mixed u-p continuum with activation", "plane strain", "coupled elastoplasticity", "staged transient",
             "Qualify lift activation and loss of stability"),
    "vacuum": ("mixed u-p with drain cells", "axisymmetric cells or equivalent plane strain", "coupled elastoplasticity",
               "staged transient", "Qualify smear, drainage resistance and vacuum transfer"),
    "elastic": ("displacement continuum", "plane strain", "linear equilibrium", "static",
                "Check stress recovery and outer boundary location"),
    "radial": ("radial-axial continuum", "axisymmetric", "linear equilibrium", "static",
               "Verify radial integration and domain extent"),
    "solid": ("solid continuum", "3D", "linear equilibrium", "static",
              "Verify load footprint and recovered stress"),
    "gravity": ("constrained column", "1D", "linear equilibrium", "static",
                "Verify total weight and reaction"),
    "beam": ("bending beam + distributed springs", "1D", "linear equilibrium", "static",
             "Verify moment recovery and foundation resultant"),
    "pile": ("axial bar + springs", "1D", "linear equilibrium", "static",
             "Check load transfer to shaft and toe"),
    "large": ("updated radial continuum", "radial symmetry", "finite strain plasticity", "increments",
              "Require geometric update and near-incompressibility checks"),
    "collapse": ("radial continuum", "radial symmetry", "plastic collapse", "increments",
                 "Verify yield and limit pressure"),
    "plastic": ("displacement continuum", "plane strain", "elastoplastic equilibrium", "increments",
                "Verify pressure path, plastic extent and reactions"),
    "element": ("uniform strain element", "triaxial", "constitutive equilibrium", "strain increments",
                "Verify yield residual and path refinement"),
    "oedo": ("confined element", "1D", "constitutive equilibrium", "stress increments",
             "Check K0 yield initialization and path refinement"),
    "well": ("radial head", "axisymmetric", "Darcy", "steady", "Check pumped flux and head"),
    "pump": ("radial head with storage", "axisymmetric", "Darcy", "transient", "Verify transient mass balance"),
    "flow": ("scalar head", "2D", "Darcy", "steady", "Verify flux balance and local gradient refinement"),
    "free": ("scalar head + moving seepage face", "2D", "nonlinear Darcy", "steady",
             "Verify complementarity and free surface"),
    "layer": ("layered head line", "1D", "Darcy", "steady", "Verify interlayer flux continuity"),
}

# Official slug | method family | material | essential boundaries | loading
SPECS = """terzaghi-consolidation|column|elastic porous|top drained, fixed sealed base|surcharge step
prandtl-strip-footing|bearing|Tresca|smooth punch, remote rollers|vertical penetration
soil-column-amplification|wave|elastic + Rayleigh damping|rigid base, free surface|harmonic shaking
slope-griffiths-lane|strength|nonassociated MC|toe-level fixed base|self weight
gvda-site-response|site|layered elastic + Rayleigh damping|within motion at 50 m, free surface|E and N accelerograms
excavation-sukhumvit|excavate|hardening soil + elastic structures|diaphragm wall with four slabs|top-down excavation
embankment-muar|fill|soft soil + MC fill|layer drainage per problem.json|0.5 m lifts, 8.75 d holds
vacuum-pvd-sbia|vacuum|soft soil + drains|membrane and 12 m drains|vacuum and staged fill
strip-load-stress|elastic|elastic|half-space truncation|flexible strip pressure
circular-load-stress|radial|elastic|axis, remote base and sides|flexible disc pressure
circular-load-settlement|radial|elastic|axis, remote base and sides|flexible disc pressure
rigid-circular-footing-settlement|radial|elastic|smooth rigid disc and remote ground|central force
rectangular-load-stress|solid|elastic|half-space, symmetry planes|square patch pressure
kirsch-tunnel-elastic|elastic|elastic|unsupported circular opening|biaxial far-field compression
lame-thick-cylinder|elastic|elastic|outer wall free|internal pressure
spherical-cavity-elastic|radial|elastic|remote ground, spherical cavity|internal pressure
gravity-column|gravity|elastic|smooth sides, fixed base|body force
winkler-beam-point-load|beam|elastic Winkler|long beam, distributed springs|midpoint force
winkler-lateral-pile|beam|elastic Winkler|free head rotation, shaft springs|lateral head force
winkler-axial-pile|pile|elastic Winkler|shaft and toe springs|axial head force
circular-footing-undrained|circular|Tresca|rough and smooth circular punch|vertical penetration
strip-footing-surcharge-undrained|bearing|Tresca|smooth rigid footing|surcharge then vertical push
cphi-strip-footing|bearing|associated MC|smooth rigid footing|surcharge then vertical push
strip-footing-ngamma-rough|bearing|associated MC sand|rough rigid footing|gravity then vertical push
strip-footing-ngamma-smooth|bearing|associated MC sand|smooth rigid footing|gravity then vertical push
strip-footing-inclined-undrained|bearing|Tresca|rough rigid footing|constant lateral force and vertical penetration
thick-cylinder-tresca|collapse|Tresca|plane strain cylinder, outer free|increasing internal pressure
thick-sphere-tresca|collapse|Tresca|spherical shell, outer free|increasing internal pressure
cylindrical-cavity-expansion|large|undrained Tresca|plane strain cylinder, isotropic far field|radial expansion
spherical-cavity-expansion|large|undrained Tresca|spherical cavity, isotropic far field|radial expansion
tunnel-mohr-coulomb|plastic|MC|supported circular tunnel|isotropic stress then pressure release
tunnel-undrained-tresca|plastic|undrained Tresca|supported circular tunnel|isotropic stress then pressure release
rankine-wall|plastic|associated MC|smooth wall and base|gravity and active/passive movement
infinite-slope-dry|strength|MC|periodic sides, rough bed|gravity
infinite-slope-seepage|strength|MC|rough impervious bed, saturated slope|gravity and slope-parallel flow
triaxial-mohr-coulomb|element|MC|smooth ends, drained cell|isotropic consolidation then compression
triaxial-mcc-undrained|element|modified Cam Clay|sealed, constant cell pressure|compression to critical state
triaxial-mcc-drained|element|modified Cam Clay|drained, constant cell pressure|compression to critical state
oedometer-soft-soil|oedo|modified Cam Clay or soft soil|drained, no lateral strain|double vertical stress
terzaghi-double-drainage|column|elastic porous|top and bottom drained|surcharge step
terzaghi-ramp-loading|column|elastic porous|top drained, fixed sealed base|one year ramp and hold
mandel-consolidation|mandel|elastic porous|smooth sealed plates, free drained sides|compression step
radial-consolidation-ideal-drain|drain|elastic porous|drained well, sealed exterior|surcharge step
radial-consolidation-smear|drain|elastic porous with smear|drained well, sealed exterior|surcharge step
thiem-well|well|confined aquifer|constant head at 500 m|steady pumping
theis-well|pump|confined aquifer with storage|remote unperturbed head|pumping step
sheet-pile-seepage|flow|isotropic permeable|sealed sheet and bed|head difference
dam-free-surface-seepage|free|homogeneous permeable|sealed bed, downstream seepage face|upstream and downstream water levels
tunnel-inflow|flow|saturated permeable|drained tunnel, fixed head surface|groundwater head
two-layer-seepage-column|layer|sand and silty clay|end heads|upward gradient
column-natural-frequencies|mode|elastic|rigid base and free surface|free vibration
layered-column-frequency|mode|layered elastic|rigid base and free surface|free vibration
elastic-bedrock-amplification|wave|elastic|absorbing compliant base|incident harmonic wave
rayleigh-wave-velocity|surface|elastic|free surface, remote or absorbing edges|surface impulse"""


def build(repo, summary=None):
    specs = {s.split('|')[0]: s.split('|')[1:] for s in SPECS.splitlines()}
    tasks = catalog(repo)
    if set(specs) != {t['id'] for t in tasks}:
        raise ValueError('Coverage mismatch')
    results = {}
    if summary:
        if summary['commit'] != PIN:
            raise ValueError('Benchmark version mismatch')
        results = {r['id']: r for r in summary['tasks']}
    for t in tasks:
        key, material, boundary, loading = specs[t['id']]
        formulation, dim, solver, time, gap = FAMILIES[key]
        observed = results.get(t['id'], {})
        status = observed.get('status', 'UNTESTED')
        t.update(formulation=formulation, dimension=dim, material=material, boundary=boundary,
                 loading=loading, solver=solver, time=time, gap=gap, status=status)
        for q in t['quantities'].values():
            q.pop('basis', None)
    return dict(commit=PIN, version=VERSION, tasks=tasks)


def generate(matrix):
    save(ROOT / 'reports/benchmark-readiness.json', matrix)
    lines = ['# GeoFEM-Bench readiness', '',
             'Each row describes a required or admissible method. MC means Mohr-Coulomb. Graded means the numeric grader ran. Check scores and model fidelity separately. See [machine-readable requirements](../reports/benchmark-readiness.json) for units, tolerance type, value and remaining checks per task.',
             '', '| Tier | Task | Attempt | Element / dimension | Material | Boundary | Loading | Solve / time | Requested outputs |',
             '|---|---|---|---|---|---|---|---|---|']
    for t in matrix['tasks']:
        lines.append('| {tier} | {id} | {status} | {formulation} / {dimension} | {material} | {boundary} | {loading} | {solver} / {time} | '.format(**t)
                     + ', '.join(t['quantities']) + ' |')
    (ROOT/'docs/BENCHMARK_READINESS_MATRIX.md').write_text('\n'.join(lines) + '\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--repo', type=Path, default=REPO)
    parser.add_argument('--summary', type=Path)
    args = parser.parse_args()
    generate(build(args.repo, json.loads(args.summary.read_text()) if args.summary else None))
