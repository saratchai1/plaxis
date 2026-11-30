/** Derive physical displacement for display without changing saved FEM results. */
export function displayMotionState(state, baseline = null, mode = 'total') {
  if (mode === 'total') return state;
  if (mode !== 'day1') throw Error('Unknown displacement display basis');
  const valid = u => Array.isArray(u) && u.length > 0 && u.length % 3 === 0 && u.every(Number.isFinite);
  if (!baseline || baseline.time !== 1 || !valid(state?.u) || !valid(baseline.u) || state.u.length !== baseline.u.length || !state.fields?.u || !state.fields?.uy) {
    throw Error('Movement since day 1 requires compatible finite displacement vectors and a day-1 baseline');
  }
  const u = state.u.map((value, i) => value - baseline.u[i]);
  const magnitude = Array.from({ length: u.length / 3 }, (_, i) => 1000 * Math.hypot(u[3 * i], u[3 * i + 1], u[3 * i + 2]));
  const vertical = u.filter((_, i) => i % 3 === 1).map(value => 1000 * value);
  // No visual amplification enters these values. Geometry applies its own scale.
  return {
    ...state, u, max: Math.max(...magnitude), motionBasis: 'day1', motionReferenceDay: 1,
    fields: {
      ...state.fields,
      u: { ...state.fields.u, label: 'Movement since day 1 |Δu|', unit: 'mm', values: magnitude },
      uy: { ...state.fields.uy, label: 'Vertical movement since day 1 ΔUy', unit: 'mm', values: vertical },
    },
  };
}
