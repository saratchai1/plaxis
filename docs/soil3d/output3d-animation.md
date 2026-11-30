# GeoFlow v3.2.1 · Play day 1 through day 30

The coupled drawdown viewer opens at **day 1**. Press **Play 1 → 30** once to animate the model continuously through every day and stop on day 30. The day counter, timeline, deformation and contour use the same frame. At 1×, one simulated day takes about one second; 0.5×, 2× and 4× are also available. Slow rendering may extend the duration so that no integer day is skipped.

- **Pause / Resume** freezes and continues from the same time. A fresh Play after scrubbing or selecting a saved state always starts at day 1. **Replay** restarts after the final day. Reset returns to day 1; previous/next move one calendar day, including days without a saved FEM snapshot. Loop keeps day 30 visible briefly before restarting.
- Animation is independent of camera orientation, section plane and selected continuous field. Between stored accepted FEM snapshots, it linearly blends displacement vectors and continuous scalar fields for visual motion only. Displacement magnitude is recalculated from the blended vector. These frames are labelled **visual interpolation**, are **not solved states**, make no equilibrium verification claim and disable numeric probe/export. Fixed contour range is enabled by default.
- The stage selector still provides the original saved FEM states: days 0, 0.25, 1, 3, 7, 15 and 30 in the supplied data. During animation it also shows the current preview time, rather than leaving the preceding saved day selected. The main Play button no longer switches into checkpoint-only playback.
- Plastic history, Gauss point overlays and localization volume require saved FEM states. Selecting those pauses and disables the continuous player with an explanation; selecting a continuous field and view enables it again. It never silently changes animation into jumps between sparse checkpoints.
- Non-time datasets (construction phases, strength multipliers) do not display the time player. No safety factor or failure mechanism is inferred.

## Reproduce

```bash
node --test tests/soil3d/output3d*.test.mjs
# Optional: request a new actual 30-day run with one accepted snapshot per integer day.
node scripts/run-coupled-plastic.mjs --daily-frames
# K0 initial stress variant:
node scripts/run-coupled-plastic.mjs --k0 --daily-frames
# New output filenames do not overwrite earlier checkpoints.
node scripts/run-output3d.mjs --coupled=dist/S6006-Coupled-Plastic-preview-daily.json --out=dist/GeoFlow-v3.2-daily.html
```

The daily flag preserves prior output targets, adds daily integration targets and changes the numerical step schedule. Treat that as a separate numerical run, not just a new export of the old run. It must finish successfully before its daily results are used; the viewer rejects incomplete coupled exports. For safety comparisons supply a matching baseline from the same run. Existing files are not overwritten. The downloaded offline animation is built from the previously accepted S6006 checkpoint exports and does not contain a new daily solve. Research use only.
