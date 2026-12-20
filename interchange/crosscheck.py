"""Independent mixed P2/P1 line FE vs GeoFlow Tet10/Tet4 for confined-column."""
from pathlib import Path
import argparse
import json
import hashlib
import subprocess
import time


def reference(model, n, steps):
    import numpy as np
    import scipy.sparse as sp
    from scipy.sparse.linalg import splu

    p = model['parameters']
    m = model['materials'][0]['assumed']
    h, dt = p['thickness_m'] / n, p['duration_s'] / steps
    nu, scale = p['nu'], p['E_Pa']
    modulus = scale*(1-nu)/((1+nu)*(1-2*nu))
    mobility = p['k_m_s']/m['water_N_m3']
    # Scale pressure unknown p / E and mechanical rows by 1/E for conditioning.
    nu_nodes, np_nodes = 2*n+1, n+1
    k = sp.lil_matrix((nu_nodes, nu_nodes))
    q = sp.lil_matrix((np_nodes, nu_nodes))
    c = sp.lil_matrix((np_nodes, np_nodes))
    d = sp.lil_matrix((np_nodes, np_nodes))
    for i in range(n):
        u, r = slice(2*i, 2*i+3), slice(i, i+2)
        k[u,u] += modulus/(3*h*scale)*np.array([[7,-8,1],[-8,16,-8],[1,-8,7]])
        q[r,u] += m['alpha']/6*np.array([[-5,4,1],[-1,-4,5]])
        c[r,r] += m['storage_per_Pa']*h*scale/6*np.array([[2,1],[1,2]])
        d[r,r] += mobility*scale/h*np.array([[1,-1],[-1,1]])
    # Base u=0. Top pressure is initially undrained, then fixed to zero.
    k, q = k[1:,1:], q[:,1:]
    rhs = np.zeros(3*n+1)
    rhs[2*n-1] = -p['surcharge_Pa']/scale
    initial = sp.bmat([[k,-q.T],[q,c]], format='csc')
    current = splu(initial).solve(rhs)
    residual = float(np.max(abs(initial@current-rhs)))
    evolution = sp.bmat([[k,-q.T],[q,c+dt*d]], format='csc')[:-1,:-1]
    solve = splu(evolution).solve
    series = [-float(current[2*n-1])]
    for i in range(1, steps+1):
        rhs[2*n:] = initial[2*n:,:]@current
        current[:-1] = solve(rhs[:-1])
        current[-1] = 0.
        residual = max(residual, float(np.max(abs(evolution@current[:-1]-rhs[:-1]))))
        if i % (steps//10) == 0:
            series.append(-float(current[2*n-1]))
    if not (residual < 1e-10 and np.all(np.isfinite(series))):
        raise ArithmeticError('Linear solve failed verification')
    return dict(elements=n, steps=steps, settlement_m=series, maxScaledResidual=residual)


def compare(model_path=None):
    import scipy
    cmd = ['node', Path(__file__).with_name('column.mjs')]
    if model_path:
        cmd.append(model_path)
    start = time.monotonic()
    geoflow = json.loads(subprocess.check_output(cmd, timeout=120))
    elapsed = time.monotonic() - start
    start = time.monotonic()
    coarse = reference(geoflow['model'], 32, 400)
    fine = reference(geoflow['model'], 64, 800)
    delta = time.monotonic() - start
    differences = [s['settlement_m'] - ref for s, ref in zip(geoflow['samples'], fine['settlement_m'], strict=True)]
    return dict(schema='geoflow.crosscheck/1', geoflow=geoflow, scipy=scipy.__version__,
                reference='Confined 1D P2/P1 mixed FE, backward Euler, SI units',
                sourceSha256=hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
                wallSeconds={'jsWithStartup':elapsed,'pythonTwoMeshes':delta}, coarse=coarse, fine=fine,
                signedDifference_m=differences, maxAbsoluteDifference_m=max(map(abs, differences)),
                finalRelativeDifference=differences[-1]/abs(fine['settlement_m'][-1]))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('model', nargs='?')
    print(json.dumps(compare(parser.parse_args().model), indent=2, allow_nan=False))
