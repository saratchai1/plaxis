# GeoFlow v3.2 · 30-day animation

The coupled drawdown viewer now has play/pause, timeline scrubbing, 0.5×–4× speed, previous/next accepted checkpoint, reset and loop. It is independent of camera orientation, section plane and selected continuous field. The existing result datasets and engineering review are retained.

- Smooth visual preview (default): between stored accepted FEM snapshots, linearly blend displacement vectors and displayed continuous scalar fields for animation only. Recalculate displacement magnitude from the blended vector. The preview is **not a solved state**, no equilibrium verification is claimed, and no numeric probe or export is allowed. Plastic localization and Gauss point overlays require accepted frames, not interpolated plastic histories. Fixed contour range is enabled by default.
- Accepted FEM only: play or select the original solved snapshots. A seek between snapshots selects the preceding accepted state. On the provided data, the saved days within the animation range are 1, 3, 7, 15 and 30. The earlier 0 and 0.25 day snapshots remain available through the stage selector.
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
