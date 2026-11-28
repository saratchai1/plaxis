# Experimental global elastoplastic Tet10 and strength continuation

Version 0.5-experimental. This is a separate research solver with the verified 0.4 elastic app and 0.4 material/Bishop lab unchanged. Use the **Nonlinear Tet10 / SR Lab** link or the offline HTML package.

## Material law and algorithm

- Small strain isotropic linear elasticity plus perfectly plastic effective stress Mohr–Coulomb in full 3D tensors. Stress is tension positive in FE; principal-space criterion uses compression positive. Jacobi eigensystem, spectral reconstruction, six oriented shear planes and three tensile cutoff planes. Convex associated flow returns uniquely; nonassociated edge/apex ambiguity is explicitly blocked.
- Element-wise elastic constants; four Gauss points per straight-sided quadratic Tet10. Local return mapping is evaluated from the last committed stress and total displacement increment; rejected global iterates never mutate stress or accumulated plastic state.
- Global residual r = Fext - sum(integral B^T sigma dV). Elastic tangent K is used as a modified Newton correction (PCG); backtracking accepts reduced residual. The residual norm on free DOFs and global reaction balance are checked. Adaptive load substeps interpolate equivalent nodal load vectors; parent phase path is followed. The gravity state is stress-free initialization, not calibrated K0.
- Strength continuation starts from an accepted service/selected parent state, keeps the force vector constant, reduces c′ and tan(phi′) by M, reduces tensile strength by M, clamps psi to reduced phi; stiffness is unchanged. No arc-length or displacement-control collapse identification. Halve increment if equilibrium cannot be found. Report the last accepted and first unresolved multiplier; **never return a certified FS**. An unresolved step may be a solver limitation. No failure mechanism is asserted.
- Plastic point visualization is computed from actual Gauss-point history: tensor increment Frobenius norm accumulated over converged steps, equivalent deviatoric plastic norm, last accepted increment, and active flags. These are numerical diagnostics, not an observed slip surface. Surface is colored by max of 4 Gauss values; dots are reference Gauss coordinates. Deformation displays strength-study increment from service with user-chosen scale.
- The preview mesh overrides target subdivisions to 8×5×2; it is a research mesh, not a mesh-converged project result. Coarse and standard are available. Model geometry is the project preset (or explicitly imported nonlinear config), not live-synchronized with the earlier workbench.

## Parameter decisions

The source p16 clay c cannot be established as c′. All nonlinear materials are explicit **effective trial** values, separate from S6006 source strength parameters. Defaults: sand fill c′ 5 kPa, phi′ 32°; CL medium 15 kPa/25°; CL very stiff 35 kPa/28°; CL hard 100 kPa/32°. ψ defaults to phi′ for an associated algorithmic trial (not calibrated or recommended). ft=0. E/ν/unit weights follow the prior trial material registry. No automatic conversion from su. Water and geometry follow the earlier S6006 preset, including unresolved source water datum discrepancy. Riprap is an equivalent surface weight, not a separate solid.

## Actual preliminary numerical execution

V8 execution of committed modules with a JSON-compatible structuredClone shim: default service trial, 710 nodes / 354 Tet10 / 1416 Gauss points. All reference, initial, revetment, service load steps accepted. Strength multipliers 1.1, 1.2, 1.3, 1.4, 1.5 accepted with free residual below 0.0002. At 1.50, 73 active points, max nodal increment from service 0.287447 mm, max accumulated plastic norm increment since service 0.0002025385, reaction balance 2.44e-7. Termination: requested ceiling reached; no failure bracket, no FS. Time measured in that V8 execution about 14.6 s; no performance claim.
A single Tet10 affine plastic fixture and tensor/Tresca/tension checks passed in V8. Node regression includes independent analytical affine stresses/forces and the actual S6006 preview at M=1.2. A stricter tolerance/mesh convergence study, independent full nonlinear FE benchmark, native PLAXIS comparison and browser interaction test remain required.

## Engineering limitations

No consistent elastoplastic tangent, large strain, strain softening or localization regularization, general construction activation/contact, calibrated K0, transient or steady groundwater PDE, excess pore pressure, consolidation, Hardening Soil, interfaces, plates or piles. Associated default may overstate dilation. A computational stopping interval is not an engineering bound on FoS. No approval of actual project safety, and no measured field parameters claimed. 
References: [Bentley PLAXIS safety analysis](https://bentleysystems.service-now.com/community?id=kb_article_view&sysparm_article=KB0110027), [verification – strength reduction](https://bentleysystems.service-now.com/community?id=kb_article_view&sysparm_article=KB0047728), [Huang & Griffiths 2008, return mapping](https://doi.org/10.1061/(ASCE)1532-3641(2008)8:4(253)).
