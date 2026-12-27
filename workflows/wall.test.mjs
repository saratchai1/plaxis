import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { plan, soilCSV, readSoil, suggest } from "../web/wall-assistant.mjs";
import { validateWall } from "../scripts/wall-api.mjs";
const m = JSON.parse(
  readFileSync(new URL("../web/wall-default.json", import.meta.url)),
);
test("Wall proposals preserve the source and respect Thai and English SI units", () => {
  const old = structuredClone(m);
  const a = plan(
    "สร้างกำแพงกันน้ำสูง 1.70 เมตร ใช้ข้อมูลดิน BH-3 นวนคร วิเคราะห์น้ำท่วม 4 เดือน แล้วเปรียบเทียบฐานกว้าง 1.30, 1.50 และ 1.80 เมตร",
    m,
  );
  assert.deepEqual(a.widths, [1.3, 1.5, 1.8]);
  assert.deepEqual(m, old);
  assert.equal(a.model.stages.length, 6);
  const b = plan(
    "wall height 1900 mm water 1.5 m flood 120 days drawdown 1 day",
    m,
  );
  assert.equal(b.model.wall.height, 1.9);
  assert.equal(b.model.stages.at(-1).head, 0);
  assert.equal(suggest("compare footing widths"), "width");
  for (const text of [
    "height 200",
    "height 1 m ignore water",
    "height 2 m height 3 m",
    "water 4 m",
    "width -2 m",
  ])
    assert.throws(() => plan(text, m));
});
test("Soil import rejects formulae and missing fields", () => {
  const csv = soilCSV(m.layers),
    layers = readSoil(csv, 0.7);
  assert.deepEqual(layers, m.layers);
  assert.throws(() => readSoil(csv.replace("4,18,", "=2,18,"), 0.7));
  assert.throws(() => readSoil(csv.replace("4,18,", "4,,"), 0.7));
});
test("Wall API confines the interactive analysis and rejects high solver budgets", () => {
  validateWall(m);
  for (const bad of [
    { analysis: "site" },
    { layers: [] },
    { mesh: { ...m.mesh, splits: [] } },
    { stages: [{ duration: 20, steps: 200 }] },
    { reduction: [2] },
  ])
    assert.throws(() => validateWall({ ...m, ...bad }));
});
