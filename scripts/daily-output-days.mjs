/** Request actual accepted daily FEM checkpoints; does not interpolate or change solver laws. */
export function dailyOutputDays(existing, duration) {
  if(duration!==30||!Array.isArray(existing)||existing[0]!==0||existing.at(-1)!==duration||existing.some((d,i)=>!Number.isFinite(d)||d<0||d>duration||(i&&d<=existing[i-1]))) throw Error('--daily-frames requires a valid 30-day schedule');
  return [...new Set([...existing,...Array.from({length:31},(_,i)=>i)])].sort((a,b)=>a-b);
}
