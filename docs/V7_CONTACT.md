# Frictionless contact with a prescribed rigid plane

Round 23 adds a unilateral boundary condition to the small-strain elastic Q4 and H8 continuum. Examples include a footing driven into soil, uplift against a ceiling and one-sided restraint by a rigid wall. The plane can push on a selected surface and lift away again. All data in the example and tests are synthetic.

## Reproduce

From the project root, activate the project's Python environment and run

```sh
python -m general < examples/v7-contact.json
python -m unittest general.test_contact -v
```

The same JSON model is accepted by MCP `solve_model` inside its `model` field. The solver returns the original SI model, stable input digest, calculation timestamp, engine version, mesh and ordered static states. A failed stage rejects the calculation. The CLI returns a nonzero exit code and a diagnostic on stderr.

## Input and conventions

Start from the [elastic SI model](../general/contract.md) and [example](../examples/v7-contact.json). Set `analysis` to `contact`. Use `plane_strain` or `plane_stress` with a 1 m thickness, or `3d`. Coordinates and displacements are in m, modulus and tractions in Pa, density in kg/m³, gravity in m/s², forces in N. Tension is positive in the elastic stress output. The open elastic body must be restrained against rigid motion. A candidate contact direction must be free of prescribed displacement.

| Field | Interpretation |
|---|---|
| `contact.face` | Required coordinate face. The outward plane normal is −x for left, +x for right, −y for bottom, +y for top, −z for front and +z for back. |
| `contact.gap` | Nonnegative distance in m from the most outward coordinate on the whole mesh to the initial plane. Defaults to zero. On sloping ground, lower nodes start with additional clearance to a horizontal top plane. |
| `contact.nodes` | Optional distinct zero-based node IDs on facets of that face. Omit to include all its facet nodes. Nodes outside this selection are unconstrained by the plane. |
| `stages[].advance` | Absolute motion of the rigid plane in m, positive inward, zero by default. A smaller value than in the preceding stage retracts the plane. |
| `stages[].loads` | Optional complete replacement for top-level loads. An empty list removes all external loads. Ordinary supports and materials remain fixed. |
| `maxIterations` | 1 to 200 active-set trials per stage. Default 128. Up to 512 trials in total across at most 100 stages. |

Use the zero-based `stage` for ordering. Static `time` remains zero. The displacements and stresses are referenced to the initial undeformed body. Elastic stages have no irreversible memory. The ordinary mesh, observation and solver limits still apply. The output budget caps stage count times the largest of node, cell and sensor counts at 300,000.

## Formulation

Let **n** be the unit coordinate normal pointing out of the soil, **x** the nodal coordinates, δ the starting gap and a the prescribed inward advance. At candidate node i the allowable outward displacement is

    bᵢ = maxⱼ(n · xⱼ) − n · xᵢ + δ − a
    gᵢ = bᵢ − n · uᵢ

The discrete elastic potential is ½ uᵀ K u − fᵀ u, minimized subject to the ordinary essential constraints and the Signorini conditions

    gᵢ ≥ 0,  λᵢ ≥ 0,  λᵢ gᵢ = 0.

Each compressive multiplier λᵢ gives the force −λᵢ **n** applied by the plane to the solid. Tangential displacement receives no contact restraint. Standard displacement constraints can independently restrict a tangential direction. Bulk stiffness uses the existing isoparametric Q4 or H8 assembly with two Gauss points per coordinate. Mortar integration, a penalty stiffness and a numerical adhesion law are absent.

1. Solve the unconstrained contact problem with all ordinary supports applied. Project violating nodal normal displacements onto their bounds. These nodes form the initial active set.
2. Solve the sparse symmetric elasticity system with the active normal displacements prescribed exactly. For each active normal, compute λᵢ = −**n** · (K u − f)ᵢ.
3. If the trial minimizer crosses any open bound, move only to the first blocking bound, activate it and repeat. Otherwise release the most tensile active node, if any, and repeat.
4. Accept only after checking nonpenetration, nonadhesion, complementarity, free equilibrium and global force and moment closure. Singular open models, ill conditioning and exhausted trial budgets yield errors.

The stationarity residual uses the infinity norm of free rows of K u − f divided by the maximum component of |K| |u| + |f|, with denominator floor 10⁻²⁰ N. Its upper bound is 10⁻⁷. Maximum admissible penetration is 10⁻¹¹ m, tensile reaction 10⁻⁸ N and absolute complementarity product 10⁻¹⁰ N m. With R containing ordinary support and contact reactions, each global force imbalance component must be within 10⁻⁷ N + 10⁻⁸ (‖f‖₁ + ‖R‖₁). The corresponding moment tolerance uses this value times the maximum coordinate span, with moments computed about the mean nodal coordinate.

The `contact` record contains candidate `nodes`, outward `normal`, stage `advance`, the solver's equality mask `active`, remaining clearances `gap`, nodal compressions `compression`, their scalar sum `resultant`, `iterations`, and `history` of trial-set sizes and violations. A touching node with zero reaction can be either active or inactive. The diagnostics `maxPenetration`, `maxTension` and `maxComplementarityError` refer to the accepted state. `reactions` already includes contact forces. Adding them again would double-count them. `momentBalanceError` has one component about z in a 2D model or three components in 3D. Nodal compressions are forces. Edge force divided by a nominal element area can be misleading near a sharp punch.

## Numerical evidence

For the confined example, H = 2 m, B = 4 m, E = 20 MPa and ν = 0.25. The independent uniaxial-strain modulus M = E (1−ν) / [(1+ν)(1−2ν)] is 24 MPa. For uniform closure, the elastic reference resultant is B M max(0, a−δ) / H for one metre thickness. With a 1 mm starting clearance, the tested 0, 4, 2 and 0 mm advances gave 0, 144, 48 and 0 kN by FEM. The 3D H8 patch, allowed lateral expansion on the free faces, produced 135 kN over 4.5 m² at 3 mm net closure. Other tests check a side wall in plane stress, a layered body with bottom contact and opening under load removal.

A second reference uses scikit-fem's vector Q4 assembly on a skew six-element strip, with its own coordinates and connectivity. It enumerates all 16 candidate sets, solves their dense linear systems and selects the unique feasible nonadhesive solution for each load. Both implementations share Python numerical libraries. The three stages required 2, 3 and 1 active-set trials. The largest absolute differences were below 1.11 × 10⁻¹⁶ m in displacement and 1.78 × 10⁻⁹ N in nodal compression. The first stage required releasing a tensile constraint. The second required activating initially open nodes. A separate one-trial test verifies rejection instead of accepting an intermediate result.

For a central 1 m strip on the same 4 m wide example, the `test_midstrip_refinement` study selects top nodes at 1.5 ≤ x ≤ 2.5 m.

| Q4 grid | Candidate nodes | Resultant at 3 mm closure |
|---|---:|---:|
| 8 × 4 | 3 | 70.115 kN |
| 16 × 8 | 5 | 65.620 kN |
| 32 × 16 | 9 | 63.448 kN |
| 64 × 32 | 17 | 62.381 kN |

The last two reactions differ by 1.71% relative to the finest result despite algebraic residuals below 10⁻¹⁵. This illustrates sensitivity to discretization around a sharp footing edge. The sequence alone does not establish a continuum limit.

## Limits

One axis-aligned plane, a fixed list of possible contact nodes and infinitesimal strains. No evolving search, rotation, Coulomb friction, second deformable body, force-controlled free punch, nonlinear constitutive integration, pore-pressure coupling, dynamics, axisymmetry, element activation or displacement ties in this branch. Validate load signs, boundary distance, mesh dependence and admissibility of small strains for every application. No field data, licensed solver comparison or design approval is inferred.
