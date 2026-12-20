# Periodic slopes and plane-strain rigid plates

Call `general.solve` with units SI, analysis layer and mode slope or plate. Examples in [layers.json](../tracks/layers.json) separate public input models from output extraction. Both modes use a sequence of layers with length in metres, cells, E in Pa and Poisson ratio nu. Angles are in radians. The models extend the symmetry reductions in the v5 column implementation with explicit dimensions, properties, checks and loading. They have no dependency on a task name, input catalogue or previous results.

## Periodic slope

Supply inclination β and layers in order from the surface to the fixed bed. Layer length is vertical thickness. Supply unitWeight and optional waterWeight in N/m³ and Mohr–Coulomb cohesion in Pa and friction in radians. The default water gradient is zero. For prescribed steady seepage parallel to the slope, enter the unit weight of water in saturated layers. The sum of waterWeight cos β integrated over normal depth gives pressure in Pa.

Normal cell lengths are vertical increments times cos β. With D = λ + 2G from the elastic Lamé moduli, two P1 systems use constrained normal stiffness D and shear stiffness G, consistent gravity loads (γ−γw) cos β and γ sin β per unit volume, a traction-free top and a rough fixed base. Check the free residual and integrated reaction against loading to 1e−7. Outputs include nodal displacements in m in the inward normal and downslope directions, midpoint shear and effective normal stress in Pa, base reactions per unit area and a critical cell index starting at zero.

The reported factor estimates onset of a steady shear mechanism under zero dilation and periodic tangential strain. In that mode the two in-plane normal stresses at flow are equal. Bisect the multiplier F applied to both cohesion and tan φ by finding the first nonpositive yield margin over the cells

    (c + σ′normal tan φ) / √(F² + tan² φ) − |τ|.

The reported displacements are elastic gravity displacements. This reduction assumes a slope-parallel mechanism. It does not undertake a free slip-surface search, spatially evolving plastic redistribution or a finite slope stability assessment. The result can differ from a prescribed-plane limit equilibrium factor.

## Smooth impermeable plates

Supply height in m, optional waterWeight in N/m³ (9810 by default) and layers from the centre to one free-draining vertical edge, mirrored about the centre. Their lengths add to half the specimen width. Include conductivity k in m/s, optional inverse-Pa storage and Biot alpha, defaulting to zero and one respectively. Stages specify an absolute compressive load per unit area in Pa, seconds and steps. Assume zero incremental strain and excess pressure before the first stage.

With compression positive, common vertical strain e and laterally traction-free plane strain, the horizontal compressive strain is (−αp−λe)/D. Quadratic horizontal displacement can represent the integral of that expression for linear pressure p. Eliminate this field exactly on each element. Weighted averages across the half-width give the condensed plate modulus H = mean(D−λ²/D), coupling vector g = mean(α(1−λ/D) N) with P1 shape functions N, storage matrix S = mean((storage+α²/D) NNᵀ) and Darcy matrix K = mean((k/γw) N′N′ᵀ). Solve the backward Euler equations by reusing a sparse factorization at each stage.

    H e + gᵀp = load
    (S + Δt K)p = S p_old + g(e−e_old)

The midpoint is a symmetry plane. Pressure is zero at the outer edge. State output contains stage-end nodal pressure in Pa, outward lateral displacement and downward settlement in m, pressure reaction drainage and imbalance in m of water per plan area over each stage, and the worst scaled plate and free water residual with limit 1e−7. This is a linear plane-strain reduction with smooth rigid plates and no vertical pressure gradients.

## Verification and regression

Run `.venv/bin/python -m unittest continuum.test_layers`. Seven tests include integrated gravity, parallel seepage, convergence to the limiting steady-flow condition, a weak band, Mandel's independent series, volume balance, nonuniform bands and invalid input.

For an independent 2.4 m wide plate example with ν = 0.22, use the first 50 positive roots of tan ξ = ξ(1−ν)/(0.5−ν). The excess pressure at the centre relative to the applied load is the sum of

    sin ξ (1−cos ξ) exp(−D k ξ² t/(γw a²)) / (ξ−sin ξ cos ξ)

where a is half-width. Replacing 1−cos ξ by sin ξ/ξ−cos ξ gives the mean for an independent plate-strain check. At 3600 and 38600 s the relative centre pressure errors were 0.0000971 and 0.0002984. The corresponding relative strain errors were 0.0000451 and 0.0000522. The first global water check exposed an incorrect pressure sign in reconstructed lateral movement, causing a 0.00411 m volume discrepancy. Correcting the horizontal strain recovery restored agreement to ten decimal places without changing the coupled solution or test tolerance.

The public slope decks use 320 elements. The public plate deck uses 160 elements on the half-width, 120 increments in the first hour and 920 thereafter. The separate models and verification cases provide no field validation or design acceptance.
