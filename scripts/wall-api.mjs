// The public wall form accepts bounded, declarative SI inputs only.
export function validateWall(m) {
  const count = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;
  const reject = () => {
    throw Error("Invalid wall model or interactive budget exceeded");
  };
  if (
    m?.units !== "SI" ||
    m.analysis !== "flood_wall" ||
    !Array.isArray(m.layers) ||
    !count(m.layers.length, 1, 12) ||
    !Array.isArray(m.stages) ||
    !count(m.stages.length, 1, 16) ||
    !m.mesh ||
    !m.wall
  )
    reject();
  const { side, base, vertical } = m.mesh;
  if (
    !count(side, 2, 8) ||
    !count(base, 2, 12) ||
    !count(vertical, 1, 3) ||
    Object.keys(m.mesh).some(
      (k) => !["reach", "side", "base", "vertical"].includes(k),
    ) ||
    !(m.mesh.reach > 0 && m.mesh.reach <= 200) ||
    !(m.wall.width >= 0.2 && m.wall.width <= 20) ||
    !(m.wall.height > 0 && m.wall.height <= 20) ||
    !(m.wall.depth >= m.wall.baseThickness && m.wall.depth > 0) ||
    m.reduction !== undefined ||
    m.stages.some(
      (s) =>
        !count(s.steps, 1, 32) ||
        s.staticCheck !== undefined ||
        !(s.duration > 0 && s.duration <= 86400 * 3650),
    )
  )
    reject();
  const cells = (side * 2 + base) * (m.layers.length + 1) * vertical;
  if (cells > 480 || cells * m.stages.reduce((n, s) => n + s.steps, 0) > 16000)
    reject();
  if (
    m.failureSearch &&
    (cells > 160 ||
      m.failureSearch.maximum > 7 ||
      m.failureSearch.step < 0.25 ||
      m.failureSearch.tolerance < 0.01)
  )
    reject();
  let depth = m.wall.depth;
  for (const l of m.layers) {
    if (
      !(l.bottom > depth && l.bottom <= 200) ||
      l.material?.substeps !== undefined ||
      !Array.isArray(l.material?.k) ||
      l.material.k.length !== 2
    )
      reject();
    depth = l.bottom;
  }
}
export async function runWall(model, signal) {
  validateWall(model);
  const { solve } = await import("../mcp/bridge.mjs");
  const r = await solve(model, signal);
  if (
    r.designApproval !== false ||
    r.globalFS !== null ||
    r.states?.length !== model.stages.reduce((a, s) => a + s.steps, 0)
  )
    throw Error("Incomplete wall response");
  return r;
}
