# GeoFlow v3.3 · Visible movement from day 1 through day 30

The coupled drawdown viewer opens at **day 1**. Press **Play 1 → 30** once to animate the model continuously through every day and stop on day 30. The day counter, timeline, deformation and contour use the same frame. At 1×, one simulated day takes about one second; 0.5×, 2× and 4× are also available. Slow rendering may extend the duration so that no integer day is skipped.

- **Pause / Resume** freezes and continues from the same time. A fresh Play after scrubbing or selecting a saved state always starts at day 1. **Replay** restarts after the final day. Reset returns to day 1; previous/next move one calendar day, including days without a saved FEM snapshot. Loop keeps day 30 visible briefly before restarting.
- Animation is independent of camera orientation, section plane and selected continuous field. Between stored accepted FEM snapshots, it linearly blends displacement vectors and continuous scalar fields for visual motion only. Displacement magnitude is recalculated from the blended vector. These frames are labelled **visual interpolation**, are **not solved states**, make no equilibrium verification claim and disable numeric probe/export. Fixed contour range is enabled by default.
- The stage selector still provides the original saved FEM states: days 0, 0.25, 1, 3, 7, 15 and 30 in the supplied data. During animation it also shows the current preview time, rather than leaving the preceding saved day selected. The main Play button no longer switches into checkpoint-only playback.
- Plastic history, Gauss point overlays and localization volume require saved FEM states. Selecting those pauses and disables the continuous player with an explanation; selecting a continuous field and view enables it again. It never silently changes animation into jumps between sparse checkpoints.
- Non-time datasets (construction phases, strength multipliers) do not display the time player. No safety factor or failure mechanism is inferred.

## Displacement shown in the animation

Coupled datasets default to **Movement since day 1** with a clearly labelled **5000× display amplification**. This makes the small changes during days 1–30 visible. The day-1 displacement is the fixed reference throughout playback:

```text
physical movement Δu(t) = u(t) − u(day 1)
displayed geometry       = X + amplification × Δu(t)
```

The day-1 picture therefore starts with zero incremental displacement. The displacement contour, vertical displacement contour, displacement vectors and maximum-displacement KPI all use that same vector difference. Magnitudes are calculated from the vector difference; the viewer does not subtract the two total-displacement magnitudes. Millimeter values remain physical values and are never multiplied by 5000.

- The selector beside the player can restore **Total from initial** at the original **100×** display scale. Changing this selector changes the displacement basis and its default scale; the source results are untouched.
- Shared ranges for the relative displacement and vertical-displacement contours use stored days **1–30**. Comparisons transform both A and B to the same day-1 basis. The optional A − B contour subtracts the displayed scalar fields; for displacement magnitude this is `|Δu(A)| − |Δu(B)|`, not the magnitude of another vector difference. The separate maximum comparison is explicitly the difference of maxima.
- Pressure, stress, flux, saturation and plastic-history values retain their original scalar definitions. Choosing another scalar field changes its contour without changing the selected geometry-displacement basis.
- Earlier saved states, such as days 0 and 0.25, remain available. Selecting one returns the display to the total-displacement basis and 100× scale. Selecting day-1-relative motion from an earlier state returns to day 1.
- Probes and CSV exports use the displayed physical scalar values. CSV columns identify the field, value reference, scalar comparison, geometry basis, reference day and display scale; `numeric_values_amplified` is false. PNGs include the motion basis, amplification, field and date on the image, and their filenames identify the basis and scale. Interpolated previews still disable numerical export and probing.
- Construction-phase and strength datasets retain their existing displacement references and scale defaults. Strength displacement remains incremental from its accepted safety baseline.

The file includes a visible initialization message, a JavaScript-disabled fallback and an error message if startup fails. These messages do not establish browser compatibility; the file must still be exercised in the intended browser.

## Reproduce

Open the versioned generated animation HTML. The repository's ordinary `web/index.html`, `npm run dev` and legacy Studio build are separate entry points and do not open this output viewer. To rebuild the animation from an existing accepted coupled result, without running the solver again:

```bash
node scripts/run-output3d.mjs --coupled=dist/S6006-Coupled-Plastic-preview.json --out=dist/GeoFlow-v3.3-Day1-30-Animation.html
```

The current source is on `codex/60-s6006-time-animation` in PR #60. The earlier v3.2 source ZIP is an older patch set and should not be applied over the updated branch.

```bash
node --test tests/soil3d/output3d*.test.mjs
# Optional: request a new actual 30-day run with one accepted snapshot per integer day.
node scripts/run-coupled-plastic.mjs --daily-frames
# K0 initial stress variant:
node scripts/run-coupled-plastic.mjs --k0 --daily-frames
# New output filenames do not overwrite earlier checkpoints.
node scripts/run-output3d.mjs --coupled=dist/S6006-Coupled-Plastic-preview-daily.json --out=dist/GeoFlow-v3.3-daily.html
```

The daily flag preserves prior output targets, adds daily integration targets and changes the numerical step schedule. Treat that as a separate numerical run, not just a new export of the old run. It must finish successfully before its daily results are used; the viewer rejects incomplete coupled exports. For safety comparisons supply a matching baseline from the same run. Existing files are not overwritten. The downloaded offline animation is built from the previously accepted S6006 checkpoint exports and does not contain a new daily solve. Research use only.
