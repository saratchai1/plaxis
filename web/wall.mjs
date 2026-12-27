import { plan, readSoil, soilCSV, suggest } from "./wall-assistant.mjs";
import { summarize, sensitivity, refine } from "./wall-compare.mjs";
let widths = [],
  pending = null,
  cases = [],
  checks = [],
  second = 1;
const $ = (id) => document.getElementById(id),
  day = 86400;
const base = await (await fetch("./wall-default.json")).json();
const clone = structuredClone;
let model = clone(base),
  lang = "th",
  result = null,
  index = 0,
  stage = 1,
  field = "profile",
  zoom = true,
  scale = 0,
  run = null,
  timer;
const t = (th, en) => (lang === "th" ? th : en);
const f = (x, n = 2) => (Number.isFinite(x) ? x.toFixed(n) : "—");
const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const colors = [
  "#caae87",
  "#839db4",
  "#9c8991",
  "#dcc685",
  "#aa919a",
  "#cfa56d",
  "#928992",
  "#c09b64",
];
const btn = (id, text, cls = "") =>
  '<button type="button" id="' +
  id +
  '" class="' +
  cls +
  '">' +
  text +
  "</button>";
function bind(id, fn) {
  if ($(id)) $(id).onclick = fn;
}
function download(name, data, type = "application/json") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const at = (o, path) => path.split(".").reduce((a, k) => a[k], o);
function input(path, label, unit = "", factor = 1) {
  const val = at(model, path);
  return (
    "<label>" +
    esc(label) +
    " " +
    unit +
    '<input type="number" step="any" data-path="' +
    path +
    '" data-factor="' +
    factor +
    '" value="' +
    (val == null ? "" : Number((val / factor).toPrecision(8))) +
    '"></label>'
  );
}
function table(head, rows) {
  return (
    '<div class="scroll"><table><thead><tr>' +
    head.map((h) => "<th>" + esc(h) + "</th>").join("") +
    "</tr></thead><tbody>" +
    rows
      .map(
        (r) =>
          "<tr>" + r.map((v) => "<td>" + esc(v) + "</td>").join("") + "</tr>",
      )
      .join("") +
    "</tbody></table></div>"
  );
}
function stop() {
  clearInterval(timer);
  timer = null;
}
function invalidate() {
  stop();
  run?.abort();
  run = null;
  result = null;
  field = "profile";
  scale = 0;
  index = 0;
  $("outputs").innerHTML = "";
  $("audit").innerHTML = "";
  $("notice").textContent = "";
  pending = null;
  widths = [];
  cases = [];
  checks = [];
  if ($("draft")) $("draft").replaceChildren();
  status("ready");
}
function status(kind, message = "") {
  $("status").className = kind === "error" ? "err" : "tag";
  $("status").dataset.state = kind;
  $("status").textContent =
    message ||
    {
      ready: t("แบบร่าง", "Draft"),
      busy: t("กำลังคำนวณ…", "Solving…"),
      done: t("คำนวณแล้ว", "Solved"),
    }[kind];
  $("solve").disabled = kind === "busy";
  $("cancel").hidden = kind !== "busy";
}
function update(el) {
  const parts = el.dataset.path.split("."),
    k = parts.pop(),
    o = at(model, parts.join("."));
  if (el.value === "" && ["insideHead", "surcharge", "bottomHead"].includes(k))
    delete o[k];
  else if (el.value === "") o[k] = null;
  else o[k] = el.valueAsNumber * Number(el.dataset.factor);
  invalidate();
  refresh();
}
function editor() {
  const w = (k, label, unit = "m", factor = 1) =>
    input("wall." + k, label, unit, factor);
  $("editor").innerHTML =
    "<h2>" +
    t("01　หน้าตัด", "01　Section") +
    '</h2><div class="grid">' +
    w("height", t("ความสูง", "Height")) +
    w("depth", t("ฝังลึก", "Depth")) +
    w("width", t("กว้างฐาน", "Width")) +
    w("baseThickness", t("หนาฐาน", "Thickness")) +
    w("friction", "μ", "") +
    input("mesh.reach", t("ขอบเขต", "Reach"), "m") +
    "</div>" +
    "<details><summary>" +
    t("วัสดุและรอยต่อ", "Structure & contact") +
    '</summary><div class="grid">' +
    w("E", "E", "GPa", 1e9) +
    w("area", "A", "m²") +
    w("inertia", "I", "m⁴") +
    w("unitWeight", "γ", "kN/m³", 1000) +
    w("kn", "kn", "MN/m³", 1e6) +
    w("kt", "kt", "MN/m³", 1e6) +
    "</div></details>" +
    "<h3>" +
    t("ชั้นดินจากบนลงล่าง", "Layers from grade") +
    "</h3>" +
    model.layers
      .map((l, i) => {
        const p = "layers." + i + ".",
          a = l.material;
        return (
          '<details data-layer="' +
          i +
          '"><summary><i class="dot" style="background:' +
          colors[i % 8] +
          '"></i>L' +
          (i + 1) +
          " · " +
          esc(a.law.replaceAll("_", " ")) +
          '</summary><div class="grid">' +
          input(p + "bottom", t("ลึกถึง", "Bottom"), "m") +
          input(p + "saturatedWeight", "γsat", "kN/m³", 1000) +
          Object.keys(a)
            .filter(
              (k) => !["law", "k", "alpha", "initialPressure"].includes(k),
            )
            .map((k) => {
              const stress = [
                "E",
                "E50Ref",
                "EoedRef",
                "EurRef",
                "pRef",
                "pc",
                "c",
              ].includes(k);
              return input(
                p + "material." + k,
                k,
                stress ? "kPa" : ["phi", "psi"].includes(k) ? "°" : "",
                stress ? 1000 : 1,
              );
            })
            .join("") +
          input(p + "material.k.0", "kx", "m/s") +
          input(p + "material.k.1", "ky", "m/s") +
          '</div><div class="row"><button data-split="' +
          i +
          '">' +
          t("แบ่งชั้น", "Split") +
          '</button><button data-remove="' +
          i +
          '">' +
          t("ลบ", "Delete") +
          "</button></div></details>"
        );
      })
      .join("") +
    '<details><summary>Mesh</summary><div class="grid">' +
    ["side", "base", "vertical"].map((k) => input("mesh." + k, k)).join("") +
    '</div></details><div id="phases"></div>';
  $("editor").oninput = (e) => {
    if (e.target.dataset.path) update(e.target);
  };
  $("editor").onclick = (e) => {
    const d = e.target.dataset;
    if (d.split != null && model.layers.length < 12) {
      const i = +d.split,
        l = clone(model.layers[i]);
      l.bottom =
        ((model.layers[i - 1]?.bottom ?? model.wall.depth) + l.bottom) / 2;
      model.layers.splice(i, 0, l);
    } else if (d.remove != null && model.layers.length > 1)
      model.layers.splice(+d.remove, 1);
    else return;
    invalidate();
    editor();
    refresh();
  };
  phases();
}
function phases() {
  const s = model.stages[stage],
    prefix = "stages." + stage + ".";
  const field = (k, n, u, factor = 1) => input(prefix + k, n, u, factor);
  $("phases").innerHTML =
    "<h3>" +
    t("02　ขั้นก่อสร้างและน้ำ", "02　Stages & water") +
    "</h3><label>" +
    t("แก้ขั้นที่", "Edit stage") +
    '<select id="phase">' +
    model.stages
      .map(
        (v, i) =>
          '<option value="' +
          i +
          '" ' +
          (i === stage ? "selected" : "") +
          ">" +
          (i + 1) +
          " · " +
          (i ? t("ขั้นโหลด", "Load") : t("ก่อสร้าง", "Construction")) +
          "</option>",
      )
      .join("") +
    '</select></label><div class="grid">' +
    field("duration", t("ระยะ", "Time"), t("วัน", "days"), day) +
    field("steps", t("ขั้นย่อย", "Steps"), "") +
    (stage
      ? field("head", t("นอก", "Outside"), "m") +
        field("insideHead", t("ใน", "Inside"), "m") +
        field("surcharge", t("น้ำหนักเพิ่ม", "Surcharge"), "kPa", 1000)
      : "") +
    field("bottomHead", t("น้ำขอบล่าง", "Basal head"), "m") +
    '</div><p class="note">' +
    t(
      "ว่าง = ฐานทึบน้ำ · โหลดเสริมและน้ำด้านในเริ่มที่ศูนย์ในแต่ละขั้นถ้าเว้นว่าง",
      "Blank basal head seals base. Missing interior depth and surcharge default to zero per stage.",
    ) +
    "</p>" +
    (stage
      ? '<label><input type="checkbox" id="ramp" ' +
        (s.ramp ? "checked" : "") +
        "> " +
        t("เพิ่มหรือลดเชิงเส้น", "Linear ramp") +
        "</label>"
      : "") +
    '<div class="row">' +
    btn("add", t("＋ เพิ่มขั้น", "＋ Insert")) +
    (stage ? btn("drop", t("ลบขั้น", "Delete")) : "") +
    "</div>" +
    '<label><input type="checkbox" id="static" ' +
    (model.staticCheck ? "checked" : "") +
    "> " +
    t("ตรวจสมดุลสถิตขั้นสุดท้าย", "Final static check") +
    "</label>" +
    '<label><input type="checkbox" id="search" ' +
    (model.failureSearch ? "checked" : "") +
    "> " +
    t("ลดกำลังและตรวจโซนเฉือน", "Reduction & shear zones") +
    "</label>" +
    (model.failureSearch
      ? '<div class="grid">' +
        Object.keys(model.failureSearch)
          .map((k) => input("failureSearch." + k, k))
          .join("") +
        "</div>"
      : "");
  $("phase").onchange = (e) => {
    if (field === "zones") field = "shear";
    stage = +e.target.value;
    phases();
    if (result) index = result.states.findLastIndex((v) => v.stage === stage);
    refresh();
  };
  if (stage)
    $("ramp").onchange = (e) => {
      s.ramp = e.target.checked;
      invalidate();
      refresh();
    };
  $("static").onchange = (e) => {
    model.staticCheck = e.target.checked;
    invalidate();
    refresh();
  };
  $("search").onchange = (e) => {
    if (e.target.checked)
      model.failureSearch = {
        maximum: 3,
        step: 0.5,
        tolerance: 0.025,
        drift: 0.01,
        localization: 0.0001,
      };
    else delete model.failureSearch;
    invalidate();
    phases();
    refresh();
  };
  $("add").disabled = model.stages.length >= 16;
  bind("add", () => {
    model.stages.splice(stage + 1, 0, clone(s));
    stage++;
    invalidate();
    phases();
    refresh();
  });
  bind("drop", () => {
    model.stages.splice(stage, 1);
    stage--;
    invalidate();
    phases();
    refresh();
  });
}
function timeline() {
  const states = result?.states;
  $("timeline").innerHTML =
    '<div class="row">' +
    model.stages
      .map(
        (v, i) =>
          '<button data-stage="' +
          i +
          '" class="' +
          (i === (states?.[index]?.stage ?? stage) ? "active" : "") +
          '">' +
          (i + 1) +
          " · " +
          f(v.duration / day, 1) +
          t(" วัน", " d") +
          "</button>",
      )
      .join("") +
    "</div>" +
    (states
      ? '<input aria-label="Time" id="time" type="range" min="0" max="' +
        (states.length - 1) +
        '" value="' +
        index +
        '"><div class="row">' +
        btn("play", timer ? "Ⅱ" : "▶") +
        "<b>" +
        t("วันที่ ", "Day ") +
        f(states[index].time / day, 2) +
        "</b>　 H " +
        f(states[index].head) +
        " / " +
        f(states[index].insideHead) +
        " m　 q " +
        f(states[index].surcharge / 1000) +
        " kPa</div>"
      : '<p class="note">' +
        t(
          "เลือกขั้นเพื่อแก้ระดับน้ำและน้ำหนักบรรทุก",
          "Select a stage to edit water and load",
        ) +
        "</p>");
  $("timeline").onclick = (e) => {
    if (e.target.dataset.stage != null) {
      stop();
      if (field === "zones") field = "shear";
      stage = +e.target.dataset.stage;
      phases();
      if (states) index = states.findLastIndex((s) => s.stage === stage);
      refresh();
    }
  };
  if (states) {
    $("time").oninput = (e) => {
      stop();
      index = +e.target.value;
      refresh(true);
      $("timeline").querySelector("b").parentNode.lastChild.textContent =
        " H " +
        f(states[index].head) +
        " / " +
        f(states[index].insideHead) +
        " m　 q " +
        f(states[index].surcharge / 1000) +
        " kPa";
      $("timeline").querySelector("b").textContent =
        t("วันที่ ", "Day ") + f(states[index].time / day);
    };
    $("time").onchange = () => refresh();
    bind("play", () => {
      if (timer) {
        stop();
        refresh();
        return;
      }
      timer = setInterval(() => {
        index = (index + 1) % states.length;
        refresh();
      }, 600);
      refresh();
    });
  }
}
function geometry() {
  const w = model.wall,
    b = w.width,
    h = w.height,
    d = w.depth;
  const extent = zoom ? Math.max(b + 2, 4) : model.mesh.reach;
  const depth = Math.min(
    200,
    zoom ? Math.max(d + 2.5, 4) : model.layers.at(-1).bottom,
  );
  const sx = 748 / (2 * extent + b),
    sy = 347 / (depth + h + 1);
  return {
    x: (u) => 60 + (extent + u) * sx,
    y: (v) => 32 + (h + 1 - v) * sy,
    sx,
    sy,
    b,
    h,
    d,
    extent,
    depth,
  };
}
function scene() {
  const { x, y, sx, sy, b, h, d, extent, depth } = geometry();
  const state = result?.states[index],
    s = state || model.stages[stage],
    water = s.head || 0,
    inside = s.insideHead || 0;
  let svg =
    '<svg viewBox="0 0 860 420" role="img" aria-label="Section" xmlns="http://www.w3.org/2000/svg"><defs><clipPath id="window"><rect x="60" y="30" width="748" height="350"/></clipPath></defs><g clip-path="url(#window)">';
  const rect = (l, top, r, bot, c) =>
    '<rect x="' +
    x(l) +
    '" y="' +
    y(top) +
    '" width="' +
    (r - l) * sx +
    '" height="' +
    Math.max(0, (top - bot) * sy) +
    '" fill="' +
    c +
    '"/>';
  const text = (u, v, label, fill = "#173d4e", anchor = "start") =>
    '<text x="' +
    u +
    '" y="' +
    v +
    '" fill="' +
    fill +
    '" font-size="14" text-anchor="' +
    anchor +
    '">' +
    esc(label) +
    "</text>";
  let z = 0;
  for (const [i, l] of model.layers.entries()) {
    svg += rect(-extent, -z, b + extent, -l.bottom, colors[i % 8]);
    if ((l.bottom - z) * sy > 19)
      svg += text(80, y(-z) + 18, "L" + (i + 1) + "　" + f(l.bottom) + " m");
    z = l.bottom;
  }
  svg +=
    rect(0, 0, b, -d, "#f6fafb") +
    rect(-extent, inside, 0, 0, "#75c8ea") +
    rect(0, water, b + extent, 0, "#75c8ea");
  if (water)
    svg += text(792, y(water) - 8, "H " + f(water) + " m", "#096287", "end");
  if (state && field !== "profile") {
    const mesh = result.mesh,
      loc = selectedZone(),
      disp = loc?.displacement || state.displacement;
    const range = values(result, state, field, loc),
      nodal = ["pressure", "vertical", "displacement"].includes(field);
    const extrema = nodal
      ? mesh.nodes.map((p, i) =>
          field === "pressure"
            ? state.excessPressure[i] / 1000
            : field === "vertical"
              ? 1000 * disp[i][1]
              : 1000 * Math.hypot(...disp[i]),
        )
      : range;
    const lo = field === "displacement" ? 0 : Math.min(...extrema),
      hi = Math.max(...extrema);
    const pal = ["#254d9c", "#329eca", "#79ceac", "#f9d061", "#cf4b35"];
    const fmt = (v) =>
      v !== 0 && (Math.abs(v) < 0.01 || Math.abs(v) > 9999)
        ? v.toExponential(2)
        : f(v, 3);
    const domain =
      loc?.zones[1].components
        .filter((c) => c.baseEdge && c.surfaceEdge)
        .flatMap((c) => c.cells) || [];
    const peak = Math.max(...range);
    mesh.elements.forEach((e, i) => {
      const val = range[i],
        j = Math.max(
          0,
          Math.min(4, Math.floor((5 * (val - lo)) / (hi - lo || 1))),
        );
      const pts = e.map((n) => {
        const p = mesh.nodes[n];
        return [x(p[0] + scale * disp[n][0]), y(p[1] + scale * disp[n][1])];
      });
      const highlight = domain.includes(i);
      if (nodal) {
        if (
          Math.max(...pts.map((p) => p[0])) < 60 ||
          Math.min(...pts.map((p) => p[0])) > 808 ||
          Math.min(...pts.map((p) => p[1])) > 380
        )
          return;
        const n = zoom ? 7 : 3;
        const sample = (u, v) => {
          const weights = [(1 - u) * (1 - v), u * (1 - v), u * v, (1 - u) * v];
          const sum = (fn) => weights.reduce((a, w, k) => a + w * fn(k), 0);
          return [
            sum((k) => pts[k][0]),
            sum((k) => pts[k][1]),
            field === "displacement"
              ? 1000 *
                Math.hypot(
                  sum((k) => disp[e[k]][0]),
                  sum((k) => disp[e[k]][1]),
                )
              : sum((k) => extrema[e[k]]),
          ];
        };
        for (let a = 0; a < n; a++)
          for (let b = 0; b < n; b++) {
            const ps = [
              [a, b],
              [a + 1, b],
              [a + 1, b + 1],
              [a, b + 1],
            ].map(([u, v]) =>
              sample(u / n, v / n)
                .slice(0, 2)
                .map((x) => x.toFixed(1)),
            );
            const value = sample((a + 0.5) / n, (b + 0.5) / n)[2],
              z = Math.min(4, Math.max(0, (4 * (value - lo)) / (hi - lo || 1))),
              i0 = Math.min(3, Math.floor(z));
            const col = [1, 3, 5].map((k) =>
              Math.round(
                [i0, i0 + 1].reduce(
                  (acc, j) =>
                    acc +
                    parseInt(pal[j].slice(k, k + 2), 16) *
                      (1 - Math.abs(z - j)),
                  0,
                ),
              ),
            );
            svg +=
              '<polygon points="' +
              ps.join(" ") +
              '" fill="rgb(' +
              col +
              ')" stroke="rgb(' +
              col +
              ')" stroke-width=".55"><title>' +
              fmt(value) +
              " " +
              unit() +
              "</title></polygon>";
          }
      }
      svg +=
        '<polygon points="' +
        pts.join(" ") +
        '" fill="' +
        (nodal ? "none" : pal[j]) +
        '" stroke="' +
        (highlight ? "#fcfbff" : "#173647") +
        '" stroke-opacity="' +
        (highlight ? 1 : 0.38) +
        '" stroke-width="' +
        (highlight ? 2 : 0.55) +
        '"><title>E' +
        (i + 1) +
        " · " +
        fmt(val) +
        " " +
        unit() +
        "</title></polygon>";
      if (field === "flux" && val > 0) {
        const [vx, vy] = state.flux[i],
          len = 13 * Math.sqrt(val / (peak || 1)),
          a = pts.reduce((s, p) => s + p[0] / 4, 0),
          c = pts.reduce((s, p) => s + p[1] / 4, 0);
        svg +=
          '<path transform="translate(' +
          a +
          " " +
          c +
          ") rotate(" +
          (Math.atan2(-vy * sy, vx * sx) * 180) / Math.PI +
          ')" d="M-2 0H' +
          len +
          'l-3 -2m3 2l-3 2" stroke="white" fill="none" stroke-width="1.3"/>';
      }
    });
    $("legend").innerHTML =
      "<span>" +
      fmt(lo) +
      '</span><i class="ramp"></i>' +
      fmt(hi) +
      " " +
      unit() +
      " · " +
      t("ขอบเขตทั้งโมเดล", "Full domain") +
      " · ×" +
      scale +
      (loc
        ? " · " +
          (loc.zones[1].connected
            ? t("พบโซนต่อเนื่อง", "Connected zone")
            : t("ยังไม่พบโซนต่อเนื่อง", "No through zone"))
        : "");
  }
  svg +=
    rect(0, h, Math.min(model.wall.area, b), -d, "#30495b") +
    rect(0, -d + model.wall.baseThickness, b, -d, "#30495b");
  svg += "</g>";
  for (let k = 0; k <= depth; k += depth > 12 ? 5 : 1)
    svg += text(51, y(-k) + 5, -k + " m", "#537184", "end");
  svg +=
    text(
      60,
      19,
      t("รูปตัด · ขยายแกนตามกรอบ", "Section · axes scaled independently"),
    ) + text(808, 19, "B " + f(b) + " m　 H " + f(h) + " m", "#006c65", "end");
  svg +=
    text(60, 402, "−" + f(extent, 1) + " m") +
    text(808, 402, "+" + f(extent + b, 1) + " m", "#173d4e", "end");
  const handle = (k, u, v) =>
    '<circle data-drag="' +
    k +
    '" cx="' +
    x(u) +
    '" cy="' +
    y(v) +
    '" r="8" stroke="white" stroke-width="2" fill="#00776b"/>';
  if (!state) {
    svg +=
      handle("width", b, -d) + handle("height", 0, h) + handle("depth", 0, -d);
    model.layers.forEach((l, i) => {
      if (l.bottom <= depth)
        svg += handle("bottom" + i, b + extent * 0.8, -l.bottom);
    });
  }
  $("scene").innerHTML = svg + "</svg>";
  $("scene").onpointerdown = (e) => {
    const k = e.target.dataset.drag;
    if (!k) return;
    const a = e.currentTarget,
      ctm = a.firstChild.getScreenCTM().inverse(),
      point = (ev) => new DOMPoint(ev.clientX, ev.clientY).matrixTransform(ctm);
    const start = point(e);
    a.setPointerCapture(e.pointerId);
    const path = k.startsWith("bottom")
      ? "layers." + k.slice(6) + ".bottom"
      : "wall." + k;
    const val = at(model, path),
      el = document.querySelector('[data-path="' + path + '"]');
    a.onpointermove = (ev) => {
      const p = point(ev);
      el.value = f(
        Math.max(
          0.05,
          val +
            (k === "width"
              ? (p.x - start.x) / sx
              : ((k === "height" ? -1 : 1) * (p.y - start.y)) / sy),
        ),
      );
      update(el);
    };
    a.onlostpointercapture = () => {
      a.onpointermove = null;
    };
  };
}
let stepZone = -1;
function accepted() {
  return (result?.failureSearch?.trials || []).filter(
    (r) => r.accepted && r.localization,
  );
}
function selectedZone() {
  return field === "zones" ? accepted().at(stepZone)?.localization : null;
}
function unit() {
  return (
    {
      pressure: "kPa",
      stress: "kPa",
      flux: "m/s",
      shear: "%",
      zones: "%",
      displacement: "mm",
      vertical: "mm",
    }[field] || ""
  );
}
function values(r, s, key, loc) {
  return r.mesh.elements.map((e, i) => {
    const avg = (fn) => e.reduce((sum, n) => sum + fn(n) / 4, 0);
    switch (key) {
      case "pressure":
        return avg((n) => s.excessPressure[n]) / 1000;
      case "stress":
        return -s.effectiveStress[i][1] / 1000;
      case "flux":
        return Math.hypot(...s.flux[i]);
      case "shear":
        return s.plasticShear[i] * 100;
      case "zones":
        return loc.maxShear[i] * 100;
      case "vertical":
        return avg((n) => s.displacement[n][1]) * 1000;
      default:
        return avg((n) => Math.hypot(...s.displacement[n])) * 1000;
    }
  });
}
function plot(label, points, u) {
  const lo = Math.min(0, ...points.map((p) => p[1])),
    hi = Math.max(0, ...points.map((p) => p[1])),
    last = points.at(-1)[0] || 1;
  const y = (v) => 83 - (70 * (v - lo)) / (hi - lo || 1);
  return (
    "<div><small>" +
    label +
    " · " +
    u +
    '</small><svg class="plot" viewBox="0 0 335 104"><path stroke="#c5d4db" d="M65 ' +
    y(0) +
    'H324"/><polyline points="' +
    points.map(([a, b]) => [65 + (258 * a) / last, y(b)]).join(" ") +
    '" fill="none" stroke="#06766d" stroke-width="2"/><g font-size="11" fill="#274855"><text x="2" y="16">' +
    f(hi) +
    '</text><text x="2" y="84">' +
    f(lo) +
    '</text><text x="64" y="101">0</text><text x="323" y="101" text-anchor="end">' +
    f(last) +
    "</text></g></svg></div>"
  );
}
function results(scrub) {
  const r = result,
    s = r.states[index],
    search = r.failureSearch,
    rows = accepted();
  if (field === "zones" && !rows.length) field = "shear";
  const names = {
    profile: t("ชั้นดิน", "Profile"),
    displacement: t("การเคลื่อนตัว", "Displacement"),
    vertical: t("แนวดิ่ง", "Vertical"),
    stress: "σ′y (+ compression)",
    pressure: t("แรงดันน้ำส่วนเกิน", "Excess pressure"),
    flux: t("การไหล", "Darcy flux"),
    shear: t("เฉือนพลาสติก", "Plastic shear"),
  };
  if (rows.length) names.zones = t("โซนเฉือนขั้นลดกำลัง", "Reduction zones");
  $("fields").innerHTML =
    '<select id="field" aria-label="Field">' +
    Object.entries(names)
      .map(
        ([k, n]) =>
          '<option value="' +
          k +
          '" ' +
          (k === field ? "selected" : "") +
          ">" +
          n +
          "</option>",
      )
      .join("") +
    '</select>　× <select id="scale" aria-label="Scale">' +
    [0, 1, 5, 10, 25, 50]
      .map(
        (n) =>
          "<option " + (n === scale ? "selected" : "") + ">" + n + "</option>",
      )
      .join("") +
    "</select>" +
    (field === "zones"
      ? '<select aria-label="Reduction" id="factor">' +
        rows
          .map(
            (a, i) =>
              '<option value="' +
              i +
              '" ' +
              (i === (stepZone < 0 ? rows.length - 1 : stepZone)
                ? "selected"
                : "") +
              ">F " +
              f(a.factor, 4) +
              "</option>",
          )
          .join("") +
        "</select>"
      : "");
  $("field").onchange = (e) => {
    field = e.target.value;
    if (field === "zones") {
      stop();
      index = result.states.length - 1;
      stepZone = -1;
    }
    refresh();
  };
  $("scale").onchange = (e) => {
    scale = +e.target.value;
    refresh();
  };
  if ($("factor"))
    $("factor").onchange = (e) => {
      stepZone = +e.target.value;
      refresh();
    };
  if (field === "zones") {
    $("play").disabled = true;
    $("time").disabled = true;
  }
  const fact = (n, v, u) =>
    "<small>" + n + "</small><output>" + f(v, 3) + " " + u + "</output>";
  const stat = s.staticReduction;
  $("facts").innerHTML =
    "<h2>" +
    t("ผลที่วัน ", "Results · day ") +
    f(s.time / day, 1) +
    "</h2>" +
    fact(t("ยอดกำแพงแนวราบ", "Crest x"), s.crestUx * 1000, "mm") +
    fact(t("ฐานทรุดเฉลี่ย", "Mean settlement"), s.settlement * 1000, "mm") +
    fact(t("แรงยกส่วนเพิ่ม", "Excess uplift"), s.baseUplift / 1000, "kN/m") +
    fact(
      t("โมเมนต์ผนังจากน้ำ", "Stem · water moment"),
      s.stemMoment / 1000,
      "kN·m/m",
    ) +
    fact(
      t("แรงเฉือนผนังจากน้ำ", "Stem · water shear"),
      s.stemShear / 1000,
      "kN/m",
    ) +
    (stat
      ? "<p>Static MC　" + f(stat.lower, 3) + " – " + f(stat.upper, 3) + "</p>"
      : "") +
    (search
      ? "<p>" +
        t("ขั้นสุดท้าย", "Final stage") +
        " · " +
        esc(search.status) +
        " " +
        (search.interval?.map((v) => f(v, 4)).join(" – ") || "") +
        "</p>"
      : "") +
    '<div class="warn">' +
    t("ยังไม่มีค่า Global FS ที่ยืนยันแล้ว", "Global FS remains unverified") +
    "</div>";
  if (selectedZone()) {
    const step = rows.at(stepZone);
    $("facts").insertAdjacentHTML(
      "beforeend",
      "<p>F " +
        f(step.factor, 4) +
        " · " +
        t("ใช้แรงเสียดทาน", "Friction use") +
        " " +
        (step.frictionUse == null ? "—" : f(step.frictionUse * 100) + "%") +
        " · " +
        t("ช่องเปิดมากสุด", "Peak gap") +
        " " +
        f(1000 * step.maxGap, 3) +
        " mm</p>",
    );
    const loc = selectedZone();
    const footprint = new Set(
      loc.zones[1].components.filter((c) => c.baseEdge).flatMap((c) => c.cells),
    );
    const bearing = loc.movement === "settlement" && footprint.size > 0;
    if (bearing)
      $("facts").insertAdjacentHTML(
        "beforeend",
        '<div class="warn">' +
          t(
            "พบการทรุดเด่นร่วมกับโซนเฉือนใต้ฐาน ตรวจกลไกกำลังรับน้ำหนักเพิ่มเติม",
            "Settlement dominates with basal shear. Investigate bearing response.",
          ) +
          "</div>",
      );
    $("facts").insertAdjacentHTML(
      "beforeend",
      "<h3>" +
        t("การเปลี่ยนแปลงในขั้นลดกำลัง", "Reduction increment") +
        "</h3>" +
        "<p>" +
        esc(loc.movement) +
        " · Δθ " +
        f(loc.rotation * 1000, 4) +
        " mrad</p>" +
        fact("Δx", loc.baseDx * 1000, "mm") +
        fact("Δy", loc.baseDy * 1000, "mm") +
        table(
          ["Δγ", "N", t("เชื่อม", "Link")],
          loc.zones.map((z) => [
            z.threshold.toExponential(1),
            z.components.length,
            z.connected ? "✓" : "—",
          ]),
        ) +
        "<small>" +
        t(
          "N คือจำนวนโซนที่ติดกันเต็มขอบ เชื่อมเมื่อโซนจากฐานถึงผิวดิน ตัวเลขด้านบนเป็นผลก่อนลดกำลัง",
          "N counts edge-connected zones. Link requires both footing and surface edges. Service values above precede strength reduction.",
        ) +
        "</small>",
    );
  }
  const basePoints = (k) =>
    s.baseEndForces.flatMap((v, i) => [
      [(r.model.wall.width * i) / s.baseEndForces.length, v[k] / 1000],
      [
        (r.model.wall.width * (i + 1)) / s.baseEndForces.length,
        -v[k + 2] / 1000,
      ],
    ]);
  $("outputs").innerHTML =
    "<h2>" +
    t(
      "แผนภาพแรงในฐาน · ระยะจากปลายซ้าย (ม.)",
      "Base actions · x from toe (m)",
    ) +
    '</h2><div class="grid">' +
    plot("M", basePoints(1), "kN·m/m") +
    plot("V", basePoints(0), "kN/m") +
    plot(
      t("ยอดกำแพงตามวัน", "Crest by day"),
      r.states.map((a) => [a.time / day, 1000 * a.crestUx]),
      "mm",
    ) +
    plot(
      t("ฐานทรุดตามวัน", "Settlement by day"),
      r.states.map((a) => [a.time / day, 1000 * a.settlement]),
      "mm",
    ) +
    '</div><div id="comparison"></div>';
  $("audit").innerHTML =
    "<h2>" +
    t("หลักฐานการคำนวณ", "Calculation record") +
    "</h2>" +
    r.mesh.elements.length +
    " Q4 · " +
    r.states.length +
    " steps · ΔV " +
    Math.max(
      ...r.states.map((v) => Math.abs(v.water.cumulativeError)),
    ).toExponential(3) +
    " m³/m · residual " +
    Math.max(...r.states.map((v) => v.iterations.at(-1))).toExponential(3) +
    "<br><small>SHA-256 " +
    esc(r.sha256) +
    " · " +
    esc(r.calculatedAt) +
    '</small><div id="exports" class="row"></div>';
  compareView();
  exportsView();
}
function packet() {
  return {
    cases: cases.map((r) => {
      const a = summarize(r);
      return {
        hash: r.sha256,
        peak: [
          a.width,
          a.crest,
          a.settlement,
          a.uplift,
          a.moment,
          a.shear,
          a.volume,
          a.residual,
        ],
        history: r.states.map((s) => [
          a.width,
          s.stage + 1,
          s.time / day,
          s.head,
          s.insideHead,
          s.surcharge / 1000,
          s.crestUx * 1000,
          s.settlement * 1000,
          s.baseUplift / 1000,
          s.stemMoment / 1000,
          s.stemShear / 1000,
          s.water.cumulativeError,
        ]),
      };
    }),
    checks: checks.map((c) => ({
      key: c.key,
      delta: c.deltas.map((v) => v * 100),
      hash: c.result.sha256,
    })),
  };
}
function exportsView() {
  const r = result,
    m = r.model;
  $("exports").innerHTML =
    btn("evidence", "JSON") +
    btn("history", "CSV") +
    btn("excel", "Excel") +
    btn("pdf", t("พิมพ์ / PDF", "Print / PDF")) +
    '<span id="exportState" role="status"></span>';
  $("audit").insertAdjacentHTML(
    "beforeend",
    '<div id="report"><h3>' +
      t("แบบหลัก · ขั้นวิเคราะห์", "Baseline · stages") +
      "</h3>" +
      table(
        [
          "#",
          "days",
          "H out m",
          "H in m",
          "q kPa",
          "H bottom m",
          "steps",
          "ramp",
        ],
        m.stages.map((s, i) => [
          i + 1,
          f(s.duration / day),
          f(s.head),
          f(s.insideHead ?? 0),
          f((s.surcharge ?? 0) / 1000),
          f(s.bottomHead),
          s.steps,
          s.ramp ? "✓" : "—",
        ]),
      ) +
      "<h3>" +
      t("วัสดุชั้นดิน", "Soil parameters") +
      "</h3>" +
      table(
        ["#", "m", "γsat kN/m³", "law", "c kPa", "φ°", "kx m/s", "ky m/s"],
        m.layers.map(({ bottom, saturatedWeight, material: a }, i) => [
          i + 1,
          bottom,
          saturatedWeight / 1000,
          a.law,
          a.c / 1000,
          a.phi,
          ...a.k.map((v) => v.toExponential(2)),
        ]),
      ) +
      "<h3>" +
      t("ที่มาของผล", "Result trace") +
      "</h3>" +
      cases
        .map(
          (c) =>
            '<p class="note">B ' +
            f(c.model.wall.width) +
            " m · " +
            esc(c.sha256) +
            "</p>",
        )
        .join("") +
      '<p class="note">' +
      t(
        "รูปตัดอ้างอิงแสดงตำแหน่งกำแพงเดิม แกนขยายแยกกัน แบบจำลองอิ่มน้ำทั่วทั้งโดเมน ตรวจสอบระดับพื้น ประวัติแรงดันและขอบเขตก่อนใช้งาน",
        "Wall at reference position. Axes scaled independently. Saturated domain. Verify ground datum, history and boundaries.",
      ) +
      "</p></div>",
  );
  bind("evidence", () =>
    download(
      "GeoFlow-evidence.json",
      JSON.stringify(
        {
          version: "v8-beta",
          designApproval: false,
          cases,
          checks,
          view: { field, index, scale, stepZone },
        },
        null,
        2,
      ),
    ),
  );
  bind("history", () =>
    download(
      "GeoFlow-history.csv",
      [
        "B_m,stage,day,outside_m,inside_m,surcharge_kPa,crest_mm,settlement_mm,uplift_kN_per_m,stem_M_kNm_per_m,stem_V_kN_per_m,water_error_m3_per_m",
        ...packet().cases.flatMap((c) => c.history.map((row) => row.join(","))),
      ].join("\n"),
      "text/csv",
    ),
  );
  bind("pdf", () => {
    stop();
    window.print();
  });
  bind("excel", async () => {
    const msg = $("exportState");
    msg.textContent = "…";
    try {
      const res = await fetch("/api/wall-export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(packet()),
      });
      const body = await res.json();
      if (!res.ok) throw Error(body.error);
      if (result !== r) return;
      download(
        "GeoFlow-wall.xlsx",
        Uint8Array.from(atob(body.xlsx), (v) => v.charCodeAt(0)),
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      );
      msg.textContent = "✓";
    } catch (e) {
      msg.textContent = e.message;
    }
  });
}
function compareView() {
  const summaries = cases.map(summarize);
  const card = (r, label) => {
    const s = r.states[index],
      w = r.model.wall;
    const nodes = r.mesh.nodes,
      mag = s.displacement.map(([u, v]) => Math.hypot(u, v) * 1000);
    const limit = Math.max(
      1e-12,
      ...cases.map((c) =>
        Math.max(
          ...c.states[index].displacement.map((d) => Math.hypot(...d) * 1000),
        ),
      ),
    );
    const sx = Math.min(
        19,
        280 / (Math.max(...summaries.map((c) => c.width)) + 2),
      ),
      sy = Math.min(18, 150 / (w.height + w.depth + 1));
    const x = (u) => 155 + (u - w.width / 2) * sx,
      y = (v) => 20 + (w.height - v) * sy;
    const svg = r.mesh.elements
      .map((e) => {
        const value = e.reduce((sum, i) => sum + mag[i], 0) / 4;
        return (
          '<polygon fill="hsl(' +
          (205 - (190 * value) / limit) +
          ' 60% 55%)" stroke="#ffffff66" stroke-width=".4" points="' +
          e.map((i) => [x(nodes[i][0]), y(nodes[i][1])]).join(" ") +
          '"/>'
        );
      })
      .join("");
    return (
      "<div><b>" +
      label +
      " · " +
      f(s.crestUx * 1000) +
      ' mm</b><svg class="plot" viewBox="0 0 310 180">' +
      svg +
      '<path d="M' +
      x(0) +
      " " +
      y(w.height) +
      "V" +
      y(-w.depth) +
      "H" +
      x(w.width) +
      '" fill="none" stroke="#213b4a" stroke-width="5"/></svg><small>0 – ' +
      f(limit) +
      " mm</small></div>"
    );
  };
  const sum = (r) => [
    f(r.width),
    f(r.crest, 3),
    f(r.settlement, 3),
    f(r.uplift, 3),
    f(r.moment, 3),
    f(r.shear, 3),
  ];
  const min = summaries.reduce((a, b) => (a.crest <= b.crest ? a : b));
  $("comparison").innerHTML =
    "<h3>" +
    t("ค่าสูงสุดสัมบูรณ์ตลอดการจำลอง", "Absolute peaks over history") +
    "</h3>" +
    table(
      ["B m", "|Ux| mm", "|Sy| mm", "U kN/m", "M kN·m/m", "V kN/m"],
      summaries.map(sum),
    ) +
    (cases.length > 1
      ? '<p class="note">' +
        t(
          "M และ V เป็นแรงที่ปลายชิ้นส่วนฐาน ดูความไวต่อ Mesh ก่อนนำไปเปรียบเทียบ",
          "M and V are footing end actions. Review mesh sensitivity before interpreting.",
        ) +
        "</p><p>" +
        t(
          "ยอดเคลื่อนตัวต่ำสุดในชุดนี้",
          "Lowest peak crest displacement in this set",
        ) +
        " · B " +
        f(min.width) +
        " m · " +
        f(min.crest, 3) +
        " mm</p><p>" +
        t(
          "ผลต่างระหว่างแบบสุดท้ายกับแบบหลัก",
          "Last alternative minus baseline",
        ) +
        " · Δ|Ux| " +
        f(summaries.at(-1).crest - summaries[0].crest, 3) +
        " mm · Δ|Sy| " +
        f(summaries.at(-1).settlement - summaries[0].settlement, 3) +
        ' mm</p><select id="second" aria-label="Compare">' +
        cases
          .slice(1)
          .map(
            (r, i) =>
              '<option value="' +
              (i + 1) +
              '" ' +
              (second === i + 1 ? "selected" : "") +
              ">B " +
              r.model.wall.width +
              " m</option>",
          )
          .join("") +
        '</select><div class="grid">' +
        card(result, "B " + f(summaries[0].width)) +
        card(cases[second], "B " + f(summaries[second].width)) +
        "</div>"
      : "") +
    "<h3>" +
    t(
      "ตรวจแบบหลัก · ผลต่างปลายขั้นเทียบค่าสูงสุด",
      "Baseline · peak-normalized stage-end differences",
    ) +
    "</h3>" +
    btn("verify", t("ตรวจ Mesh และเวลา", "Check mesh and time")) +
    (checks.length
      ? table(
          ["Δ %", "Ux", "Sy", "U"],
          checks.map((a) => [a.key, ...a.deltas.map((v) => f(v * 100, 3))]),
        ) +
        '<p class="warn">' +
        t(
          (checks.some((c) => c.deltas.some((v) => v > 0.01))
            ? "มีผลต่างเกิน 1% · "
            : "") + "การเทียบคู่เดียวไม่ยืนยันการลู่เข้า",
          (checks.some((c) => c.deltas.some((v) => v > 0.01))
            ? "Change exceeds 1% · "
            : "") + "A single pair cannot establish convergence",
        ) +
        "</p>"
      : "");
  if ($("second"))
    $("second").onchange = (e) => {
      second = +e.target.value;
      compareView();
    };
  bind("verify", verify);
}
async function verify() {
  if (run || !result) return;
  stop();
  const ctrl = new AbortController();
  run = ctrl;
  checks = [];
  compareView();
  try {
    for (const key of ["time", "mesh"]) {
      status("busy", t("กำลังตรวจ ", "Checking ") + key);
      const r = await calculate(refine(result.model, key), ctrl.signal);
      if (run !== ctrl) return;
      summarize(r);
      checks.push({ key, deltas: sensitivity(result, r), result: r });
    }
    status("done");
    refresh();
  } catch (e) {
    if (run === ctrl) {
      checks = [];
      status("error", e.message);
      refresh();
    }
  } finally {
    if (run === ctrl) run = null;
  }
}
function refresh(scrub = false) {
  if (!scrub) timeline();
  $("tools").innerHTML =
    btn(
      "zoom",
      zoom ? t("เต็มหน้าตัด", "Full depth") : t("ขยายฐาน", "Footing"),
    ) + '<span id="fields"></span>';
  bind("zoom", () => {
    zoom = !zoom;
    refresh();
  });
  $("legend").textContent = result
    ? "Q4 · SI"
    : t(
        "ลากจุดสีเขียวเพื่อแก้รูปตัด · x ขวา y ขึ้น",
        "Drag handles to edit · x right, y up",
      );
  $("facts").innerHTML =
    "<h2>" +
    t("ข้อมูลโครงการ", "Project") +
    "</h2><small>" +
    t("ความกว้างฐาน", "Base width") +
    "</small><output>" +
    f(model.wall.width) +
    " m</output><small>" +
    t("ชั้นดิน", "Layers") +
    "</small><output>" +
    model.layers.length +
    '</output><p class="note">' +
    t(
      "ต้นแบบนวนคร BH-3 · ค่าชั้นดินบางส่วนเป็นค่าประมาณ ตรวจสอบก่อนใช้",
      "Nava Nakorn BH-3 template · includes assumed soil inputs. Check before use.",
    ) +
    "</p>";
  if (result) results(scrub);
  scene();
}
async function calculate(m, signal) {
  const resp = await fetch("/api/wall", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: m }),
    signal,
  });
  const r = await resp.json();
  if (!resp.ok) throw Error(r.error);
  return r;
}
async function solve() {
  const requested = $("widths").value.trim();
  invalidate();
  const ctrl = new AbortController();
  run = ctrl;
  status("busy");
  try {
    const list = requested
      ? requested.split(",").map((v) => Number(v.trim()))
      : [model.wall.width];
    if (!list.includes(model.wall.width)) list.unshift(model.wall.width);
    widths = [
      model.wall.width,
      ...new Set(list.filter((v) => v !== model.wall.width)),
    ];
    if (
      widths.length > 4 ||
      widths.some((v) => !Number.isFinite(v) || v < 0.2 || v > 20)
    )
      throw Error("B · 0.2–20 m · max 4");
    const records = [];
    for (const width of widths) {
      status(
        "busy",
        t("กำลังคำนวณ", "Solving") +
          " " +
          (records.length + 1) +
          " / " +
          widths.length +
          " · B " +
          width +
          " m",
      );
      const m = clone(model);
      m.wall.width = width;
      const row = await calculate(m, ctrl.signal);
      if (run !== ctrl) return;
      summarize(row);
      records.push(row);
    }
    cases = records;
    second = 1;
    const r = records[0];
    result = r;
    index = r.states.length - 1;
    field = "displacement";
    status("done");
    refresh();
  } catch (e) {
    if (run === ctrl) status("error", e.message);
  } finally {
    if (run === ctrl) run = null;
  }
}
function render() {
  document.documentElement.lang = lang;
  $("actions").innerHTML =
    btn("lang", t("EN", "ไทย")) +
    btn("reset", t("เริ่มใหม่", "Reset")) +
    btn("load", t("เปิด", "Open")) +
    btn("save", t("บันทึก", "Save")) +
    btn("cancel", t("ยกเลิก", "Cancel")) +
    btn("solve", t("▶ คำนวณ", "▶ Solve"), "primary");
  $("title").innerHTML =
    "<div><h1>" +
    t("กำแพงป้องกันน้ำท่วม", "Flood wall") +
    "</h1><small>Plane strain · SI · " +
    t("ต้นแบบนวนคร", "Nava Nakorn template") +
    '</small></div><span id="status" role="status"></span>';
  $("foot").textContent = t(
    "ใช้ศึกษาทางเลือกเท่านั้น · ยังไม่มีการรับรองความปลอดภัยหรือ Global FS",
    "For comparative studies only · No design approval or verified global FS",
  );
  $("agent").innerHTML = '<div id="notice"></div>';
  bind("lang", () => {
    lang = lang === "th" ? "en" : "th";
    render();
  });
  bind("solve", solve);
  bind("cancel", () => {
    invalidate();
    refresh();
  });
  bind("reset", () => {
    invalidate();
    model = clone(base);
    stage = 1;
    render();
  });
  bind("save", () => download("wall.json", JSON.stringify(model, null, 2)));
  bind("load", () => $("open").click());
  $("open").onchange = async (e) => {
    try {
      if (e.target.files[0].size > 65536) throw Error("Maximum 64 KiB");
      const m = JSON.parse(await e.target.files[0].text());
      validateProject(m);
      invalidate();
      model = m;
      stage = 0;
      render();
    } catch (err) {
      status("error", err.message);
    } finally {
      e.target.value = "";
    }
  };
  editor();
  refresh();
  status(run ? "busy" : result ? "done" : "ready");
  assistant();
}
function assistant() {
  $("agent").innerHTML =
    "<h2>" +
    t("ผู้ช่วยออกแบบ", "Design assistant") +
    '</h2><p class="note">' +
    t(
      "ตัวช่วยภาษาเฉพาะงานในเครื่อง · ตรวจร่างก่อนใช้",
      "Local controlled language · review before applying",
    ) +
    '</p><textarea id="prompt" maxlength="500" aria-label="Prompt"></textarea><div class="row">' +
    btn("draftBtn", t("สร้างร่าง", "Draft")) +
    btn("csv", t("ชั้นดิน CSV", "Soil CSV")) +
    "</div><p>" +
    btn("importSoil", t("นำเข้าชั้นดิน", "Import layers")) +
    '</p><input type="file" hidden accept=".csv" id="soilFile"><div id="draft"></div><div id="notice"></div><div id="options"></div>';
  $("prompt").value = t(
    "สร้างกำแพงกันน้ำสูง 1.70 เมตร ใช้ข้อมูลดิน BH-3 นวนคร วิเคราะห์น้ำท่วม 4 เดือน แล้วเปรียบเทียบฐานกว้าง 1.30, 1.50 และ 1.80 เมตร",
    "Wall height 1.70 m BH-3 flood 4 months compare widths 1.30, 1.50 and 1.80 m",
  );
  $("prompt").oninput = () => {
    pending = null;
    $("draft").textContent = "";
  };
  function preview(d) {
    pending = d;
    if (d.site) d.model.layers = clone(base.layers);
    const m = d.model;
    $("draft").innerHTML =
      '<div class="warn">' +
      esc(d.changes.join(" · ")) +
      "<br>" +
      t("ตรวจค่าที่ใช้", "Review") +
      " · " +
      m.layers.length +
      " " +
      t("ชั้น", "layers") +
      " · " +
      m.stages.length +
      " " +
      t("ขั้น", "stages") +
      " · " +
      t(
        "หนึ่งเดือน = 30 วัน น้ำเริ่มจากแบบเดิมหากไม่ระบุ ตรวจระดับพื้นและข้อมูลดินก่อนใช้",
        "30 d/month. Unspecified exterior depth from current project. Check datum and soil.",
      ) +
      (d.site
        ? "<br>" +
          t("แทนชั้นดินด้วยต้นแบบ BH-3", "Replace layers with BH-3 template")
        : "") +
      '</div><details><summary>SI JSON</summary><pre style="overflow:auto;max-height:220px">' +
      esc(JSON.stringify(m, null, 2)) +
      "</pre></details>" +
      btn("apply", t("ใช้ร่างนี้", "Apply draft"), "primary");
    bind("apply", () => {
      const d = pending;
      invalidate();
      model = d.model;
      widths = d.widths;
      stage = Math.min(1, model.stages.length - 1);
      render();
    });
  }
  bind("draftBtn", () => {
    try {
      preview(plan($("prompt").value, model));
    } catch (e) {
      pending = null;
      const hints = {
        water: "water 1.4 m flood 120 days drawdown 1 day",
        width: "compare widths 1.3, 1.5 m",
        wall: "height 1.7 m embedment 0.70 m",
        layer: "CSV",
      };
      $("draft").textContent =
        e.message +
        " · " +
        (hints[suggest($("prompt").value)] || t("ตรวจหน่วย", "Check units"));
    }
  });
  bind("csv", () =>
    download("soil.csv", soilCSV(model.layers), "text/csv;charset=utf-8"),
  );
  bind("importSoil", () => $("soilFile").click());
  $("soilFile").onchange = async (e) => {
    try {
      const file = e.target.files[0];
      if (file.size > 65536) throw Error("CSV > 64 KiB");
      const layers = readSoil(await file.text(), model.wall.depth);
      preview({
        model: { ...clone(model), layers },
        changes: ["CSV · " + file.name],
        widths: [],
      });
    } catch (err) {
      pending = null;
      $("draft").textContent = err.message;
    } finally {
      e.target.value = "";
    }
  };
  $("options").innerHTML =
    "<label>" +
    t(
      "เทียบฐานกว้าง (ม.) คั่นด้วยจุลภาค",
      "Compare widths (m), comma-separated",
    ) +
    '<input id="widths" placeholder="1.30, 1.50, 1.80" value="' +
    widths.join(", ") +
    '"></label><p class="note">' +
    t("รวมแบบหลักสูงสุด 4 แบบ", "Up to 4 including the current design") +
    "</p>";
  $("widths").oninput = () => {
    invalidate();
    refresh();
  };
}
function validateProject(m) {
  if (
    JSON.stringify(m).length > 65536 ||
    m?.stages?.some(
      (s) => !s || !Number.isFinite(s.head) || !Number.isFinite(s.duration),
    ) ||
    Object.keys(m?.failureSearch ?? {}).some(
      (k) =>
        !["drift", "maximum", "step", "tolerance", "localization"].includes(k),
    )
  )
    throw Error("Invalid stage or search");
  if (
    m?.analysis !== "flood_wall" ||
    m.units !== "SI" ||
    !m.wall ||
    !m.mesh ||
    !Array.isArray(m.stages) ||
    !m.stages.length ||
    m.stages.length > 16 ||
    !Array.isArray(m.layers) ||
    !m.layers.length ||
    m.layers.length > 12 ||
    m.layers.some(
      (l) =>
        !["mohr_coulomb", "hardening_soil", "soft_soil"].includes(
          l?.material?.law,
        ) || !Array.isArray(l.material.k),
    )
  )
    throw Error(t("ไฟล์โครงการไม่ถูกต้อง", "Invalid project"));
  if (
    !Object.keys(base.wall).every((k) => Number.isFinite(m.wall[k])) ||
    !Object.keys(base.mesh).every((k) => Number.isFinite(m.mesh[k])) ||
    m.layers.some(
      (l) => !Number.isFinite(l.bottom) || !Number.isFinite(l.saturatedWeight),
    ) ||
    m.mesh.reach <= 0 ||
    m.layers.at(-1).bottom > 200 ||
    m.wall.height > 20 ||
    m.wall.width > 20
  )
    throw Error("Invalid project geometry");
  for (const l of m.layers)
    for (const k of Object.keys(l.material))
      if (!/^[a-zA-Z][a-zA-Z0-9]*$/.test(k)) throw Error("Invalid key");
  const check = (v) => {
    if (v && typeof v === "object") Object.values(v).forEach(check);
    else if (typeof v === "string" && !/^[a-zA-Z_]+$/.test(v))
      throw Error("Invalid field");
  };
  check(m);
}
render();
