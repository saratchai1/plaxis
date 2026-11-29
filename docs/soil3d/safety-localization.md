# Extended strength continuation and mesh-aware localization diagnostics

Stacked on PR #34 after all 16 CI jobs passed. The zero-duration coupled
solver, material laws, checkpoint audit, load paths and physical acceptance
tolerances are unchanged. This PR adds observation and study controls only.

## Localization quantities

For every accepted strength state, calculate the difference in accumulated
equivalent deviatoric plastic strain history (sqrt(2/3) times the norm of
each plastic deviatoric strain increment). Keep two separate fields:
accumulation since the unreduced safety baseline, and accumulation during
the most recent accepted multiplier increment. This is not the norm of
the net plastic tensor; volumetric dilation is reported separately by the
existing solver. Rejected trials cannot contribute to either field.

Evaluate four relative thresholds (0.10, 0.25, 0.50, 0.75 of the peak) with
an absolute strain floor of 1e-7. An element is selected if any of its four
Gauss points meets the threshold. Group selected elements by complete
shared Tet4 corner faces, not by touching edges or centroid distance.
The sampled volume is the sum of selected integration weights times
element volume. This is a quadrature proxy, not exact volume of a
continuum strain band. Report component count, largest component volume
fraction, selected Gauss coordinates and extent, and selected-element
boundary and material contacts. A boundary contact only indicates that
a selected element touches a classified exterior face; it does not prove
that the high strain reaches that face. A connected group does not establish
a failure surface, localization width, collapse mechanism, or design FS.
Perfect plasticity without localization regularization is mesh dependent.
Both certifiedFS and certifiedFailureMechanism remain explicitly unset/false.

The output JSON includes every accepted row with threshold statistics and
the final accepted Gauss strain fields; a separate localization CSV exposes
the threshold sensitivity. Unresolved trial targets contain a reason and
no computed accepted field. Preserve the accepted state at termination.

## Numerical study

Use the identical original S6006 high-water initialization and 11.7 m
drawdown over one day; no adjustments to trial strengths or hydraulic
properties. The original checkpoint verification and both hydraulic paths
remain mandatory. Day-1 and day-30 preview checkpoints are tested through
requested M=3.0, initial multiplier increment .10, minimum .025.
If a step cannot be accepted, halve the increment; do not claim the
numerical stopping interval as an independently verified collapse bracket.
Separately rebuild the day-1 coarse mesh (1572 elements rather than 354)
and compare both paths through common M=1.5. Compare day-1 frozen-pressure
continuation at initial increment .05 through common M=2.0.
Refinement changes the path and discretization; do not assume identical
constitutive history or error order. Inspect accepted steps and common M
values rather than comparing unmatched stopping multipliers. CI reports
numerical diagnostic completion, not design safety.

Reproduce with:
    node scripts/run-coupled-plastic.mjs --one-day
    node scripts/run-coupled-safety.mjs dist/S6006-Coupled-Plastic-one-day.json --mode=frozen-pressure --max=3 --increment=.1 --attempts=60

Use --mode=sealed-fluid for the hypothetical instantaneous sealed domain.
Use --coarse --one-day to rebuild the coarse baseline, and
dist/S6006-Coupled-Plastic-coarse.json for its source. The CLI accepts
--attempts to bound the multiplier continuation. Regression tests verify
complete-face connectivity, sampled volume and material contacts,
threshold sensitivity, roundoff floor, and malformed mesh/history guards.

## Limitations

This is not a continuum collapse benchmark, an arc-length solution, a
validated shear-band localization law, a native PLAXIS comparison, or a
certified FS. Initial stresses, strengths and hydraulic parameters remain
explicitly experimental. No design approval, GUI changes, merge or deploy.
