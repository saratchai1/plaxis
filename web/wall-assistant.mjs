// Local text classification suggests a workflow. Only a fully parsed command can edit a draft.
const intents = {
  width: [
    "compare footing widths",
    "compare base alternatives",
    "เปรียบเทียบความกว้างฐาน",
    "เลือกฐานที่เคลื่อนตัวน้อยที่สุด",
  ],
  water: [
    "drawdown flood depth days months",
    "ระดับน้ำลดในกี่วัน",
    "น้ำท่วมขัง 4 เดือน",
    "น้ำสูงเท่าไหร่",
  ],
  layer: ["soil profile borehole csv", "หลุมเจาะชั้นดิน", "นำเข้าข้อมูลดิน"],
  wall: ["flood wall height embedment", "สร้างกำแพงกันน้ำสูง", "ความลึกฝังดิน"],
};
function vector(s) {
  const freq = new Map(),
    txt = s.toLowerCase().replace(/\s+/g, " ");
  for (let i = 1; i < txt.length; i++) {
    const g = txt.slice(i - 1, i + 1);
    freq.set(g, (freq.get(g) || 0) + 1);
  }
  return freq;
}
const corpus = Object.entries(intents).flatMap(([k, a]) =>
  a.map((s) => [k, vector(s)]),
);
const norm = (m) => Math.hypot(...m.values()) || 1;
export function suggest(text) {
  const v = vector(text.slice(0, 500));
  const matches = corpus.map(([k, w]) => [
    k,
    [...w].reduce((s, [g, n]) => s + n * (v.get(g) || 0), 0) /
      norm(w) /
      norm(v),
  ]);
  const [key, score] = matches.sort((a, b) => b[1] - a[1])[0];
  return score > 0.12 ? key : null;
}
export function plan(text, original) {
  let s = text.trim().toLowerCase();
  const out = structuredClone(original),
    changes = [],
    seen = new Set();
  let widths = [],
    hold = 0,
    head = null,
    draw = 0;
  if (!s || s.length > 500) throw Error("1–500 characters");
  const take = (re, key, fn) => {
    const match = s.match(re);
    if (!match) return false;
    if (seen.has(key)) throw Error("Duplicate " + key);
    seen.add(key);
    s = s.slice(match[0].length).trim();
    fn(match);
    return true;
  };
  const length = (m) => Number(m[1]) / (m[2] === "mm" ? 1000 : 1);
  while (s) {
    if (
      take(
        /^(?:สร้างกำแพงกันน้ำ|กำแพงป้องกันน้ำท่วม|กำแพงกันน้ำ|flood wall|wall)\s*/,
        "wall",
        () => {},
      )
    )
      continue;
    if (
      take(
        /^(?:ใช้ข้อมูลดิน\s*)?(?:bh-3|bh3)\s*(?:นวนคร|nava nakorn)?/,
        "site",
        () => {
          changes.push("BH-3");
        },
      )
    )
      continue;
    if (
      take(
        /^(?:ความสูง|สูง|height)\s*(\d+(?:\.\d+)?)\s*(mm|m|เมตร|ม\.?)/,
        "height",
        (m) => {
          out.wall.height = length(m);
          changes.push("H = " + out.wall.height + " m");
        },
      )
    )
      continue;
    if (
      take(
        /^(?:ฝังลึก|ลึกฝัง|embedment|ฝัง)\s*(\d+(?:\.\d+)?)\s*(mm|m|เมตร|ม\.?)/,
        "depth",
        (m) => {
          out.wall.depth = length(m);
          changes.push("D = " + out.wall.depth + " m");
        },
      )
    )
      continue;
    if (
      take(
        /^(?:ระดับน้ำ|น้ำสูง|water|head)\s*(\d+(?:\.\d+)?)\s*(mm|m|เมตร|ม\.?)/,
        "head",
        (m) => {
          head = length(m);
          changes.push("Water = " + head + " m");
        },
      )
    )
      continue;
    if (
      take(
        /^(?:วิเคราะห์น้ำท่วม|น้ำท่วม|flood|hold)\s*(\d+(?:\.\d+)?)\s*(เดือน|วัน|months?|days?)/,
        "hold",
        (m) => {
          hold = Number(m[1]) * (/เดือน|month/.test(m[2]) ? 30 : 1);
          changes.push("Hold = " + hold + " d");
        },
      )
    )
      continue;
    if (
      take(
        /^(?:น้ำลด(?:ใน)?|drawdown)\s*(\d+(?:\.\d+)?)\s*(วัน|days?)/,
        "draw",
        (m) => {
          draw = +m[1];
          changes.push("Drawdown = " + draw + " d");
        },
      )
    )
      continue;
    if (
      take(
        /^(?:แล้ว)?(?:เปรียบเทียบ)?(?:ความกว้างฐาน|ฐานกว้าง|ฐาน|compare widths|widths?|compare)\s*(\d+(?:\.\d+)?(?:\s*(?:,|และ|and)\s*\d+(?:\.\d+)?)*)\s*(mm|m|เมตร|ม\.?)/,
        "width",
        (m) => {
          widths = m[1]
            .split(/,|และ|and/)
            .map((a) => Number(a) / (m[2] === "mm" ? 1000 : 1));
          if (
            widths.length > 4 ||
            new Set(widths).size !== widths.length ||
            widths.some((v) => v < 0.2 || v > 20)
          )
            throw Error("1–4 unique widths (0.2–20 m)");
          out.wall.width = widths[0];
          changes.push("B = " + widths.join(" / ") + " m");
        },
      )
    )
      continue;
    throw Error("Unknown input · " + s.slice(0, 70));
  }
  if (
    !changes.length ||
    (seen.has("hold") && !hold) ||
    (seen.has("draw") && !draw)
  )
    throw Error("Missing dimensions or duration");
  if (head !== null || hold) {
    const h = head ?? out.stages[1]?.head;
    if (!Number.isFinite(h) || h > out.wall.height)
      throw Error("Check flood depth");
    if (hold) {
      out.stages = [
        out.stages[0],
        { head: h, duration: 86400, steps: 4, ramp: true },
      ];
      const n = Math.min(10, Math.ceil(hold / 30));
      for (let i = 0; i < n; i++)
        out.stages.push({ head: h, duration: (hold * 86400) / n, steps: 2 });
      changes.push("H₂O = " + h + " m · ramp 1 d · replace stages 2+");
    } else for (const row of out.stages.slice(1)) row.head = h;
  }
  if (draw)
    out.stages.push({
      ...out.stages.at(-1),
      head: 0,
      duration: draw * 86400,
      ramp: true,
      steps: 4,
    });
  if (
    out.stages.length > 16 ||
    out.wall.height <= 0 ||
    out.wall.depth < out.wall.baseThickness ||
    out.wall.depth >= out.layers[0].bottom ||
    out.stages.some(
      (s) => Math.max(s.head, s.insideHead || 0) > out.wall.height,
    )
  )
    throw Error("Check stages, height and embedment");
  return { model: out, widths, changes, site: seen.has("site") };
}
const fields = [
  "bottom_m",
  "weight_kNm3",
  "law",
  "c_kPa",
  "phi_deg",
  "nu",
  "kx_ms",
  "ky_ms",
  "storage_PaInv",
  "E_kPa",
  "M",
  "lambdaStar",
  "kappaStar",
  "pc_kPa",
  "E50Ref_kPa",
  "EoedRef_kPa",
  "EurRef_kPa",
  "pRef_kPa",
  "m",
  "Rf",
  "K0nc",
  "p0_kPa",
];
const optional = {
  mohr_coulomb: ["E"],
  soft_soil: ["M", "lambdaStar", "kappaStar", "pc"],
  hardening_soil: [
    "pc",
    "E50Ref",
    "EoedRef",
    "EurRef",
    "pRef",
    "m",
    "Rf",
    "K0nc",
  ],
};
export function soilCSV(layers) {
  return [
    fields.join(","),
    ...layers.map(({ bottom, saturatedWeight, material: a }) =>
      [
        bottom,
        saturatedWeight / 1000,
        a.law,
        a.c / 1000,
        a.phi,
        a.nu,
        ...a.k,
        a.storage,
        ...fields.slice(9, -1).map((k) => {
          const v = a[k.split("_")[0]];
          return v == null ? "" : v / (k.endsWith("_kPa") ? 1000 : 1);
        }),
        a.initialPressure / 1000,
      ].join(","),
    ),
  ].join("\n");
}
export function readSoil(csv, depth) {
  const [h, ...rows] = csv.trim().split(/\r?\n/);
  if (h !== fields.join(",") || !rows.length || rows.length > 12)
    throw Error("Use the GeoFlow CSV header and 1–12 layers");
  let last = depth;
  return rows.map((r, i) => {
    const col = r.split(",").map((v) => v.trim()),
      law = col[2];
    const fail = () => {
      throw Error("Check soil CSV · row " + (i + 2));
    };
    if (col.length !== fields.length || !Object.hasOwn(optional, law)) fail();
    function val(j) {
      if (
        !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(col[j]) ||
        !Number.isFinite(+col[j])
      )
        fail();
      return +col[j];
    }
    const bottom = val(0),
      a = {
        law,
        c: val(3) * 1000,
        phi: val(4),
        nu: val(5),
        k: [val(6), val(7)],
        storage: val(8),
        alpha: 1,
        initialPressure: val(fields.length - 1) * 1000,
      };
    if (
      bottom <= last ||
      val(1) <= 9.81 ||
      Math.min(...a.k) <= 0 ||
      a.storage < 0 ||
      a.nu < 0 ||
      a.nu >= 0.5 ||
      a.c < 0 ||
      a.phi < 0 ||
      a.phi >= 80
    )
      fail();
    last = bottom;
    fields.slice(9, -1).forEach((k, j) => {
      const key = k.split("_")[0];
      if (optional[law].includes(key)) {
        if (
          law === "hardening_soil" &&
          !col[j + 9] &&
          ["m", "Rf", "K0nc", "pRef"].includes(key)
        )
          return;
        a[key] = val(j + 9) * (k.endsWith("_kPa") ? 1000 : 1);
      } else if (col[j + 9]) fail();
    });
    return { bottom, saturatedWeight: val(1) * 1000, material: a };
  });
}
