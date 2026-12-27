export function endStates(r) {
  return r.states.filter((s, i, a) => s.stage !== a[i + 1]?.stage);
}
export function summarize(r) {
  const last = r.states.at(-1);
  if (
    !r.converged ||
    !last ||
    last.stage !== r.model.stages.length - 1 ||
    r.globalFS !== null ||
    r.designApproval !== false
  )
    throw Error("Unverified wall response");
  const peak = (fn) => Math.max(...r.states.map((s) => Math.abs(fn(s))));
  const row = {
    width: r.model.wall.width,
    crest: peak((s) => s.crestUx) * 1000,
    settlement: peak((s) => s.settlement) * 1000,
    uplift: peak((s) => s.baseUplift) / 1000,
    moment:
      peak((s) =>
        Math.max(
          ...s.baseEndForces.flatMap((f) => [Math.abs(f[1]), Math.abs(f[3])]),
        ),
      ) / 1000,
    shear:
      peak((s) =>
        Math.max(
          ...s.baseEndForces.flatMap((f) => [Math.abs(f[0]), Math.abs(f[2])]),
        ),
      ) / 1000,
    volume: peak((s) => s.water.cumulativeError),
    residual: peak((s) => s.iterations.at(-1)),
  };
  if (
    !Object.values(row).every(Number.isFinite) ||
    row.residual > 1e-8 ||
    row.volume > 1e-8
  )
    throw Error("Review equilibrium or water balance");
  return row;
}
export function sensitivity(a, b) {
  const x = endStates(a),
    y = endStates(b);
  if (
    x.length !== y.length ||
    x.some(
      (s, i) => s.stage !== y[i].stage || Math.abs(s.time - y[i].time) > 1e-5,
    )
  )
    throw Error("Mismatched stages");
  const delta = (k) =>
    Math.max(...x.map((s, i) => Math.abs(s[k] - y[i][k]))) /
    Math.max(1e-12, ...y.map((s) => Math.abs(s[k])));
  return ["crestUx", "settlement", "baseUplift"].map(delta);
}
export function refine(m, key) {
  const copy = structuredClone(m);
  // Compare service response, independently of final reduction diagnostics.
  delete copy.failureSearch;
  delete copy.staticCheck;
  if (key === "time") for (const s of copy.stages) s.steps *= 2;
  else if (key === "mesh") {
    copy.mesh.side += 2;
    copy.mesh.base += 2;
    copy.mesh.vertical++;
  } else throw Error("Unknown refinement");
  return copy;
}
