/* The River Returns
   One paused master timeline (0..100) is driven by an unbounded, eased
   progress value fed from scroll. Progress 0 and 100 are the same frame
   (the cloud bank over the peaks, snow falling), so the loop has no start
   and no end.

   The artwork is generated exactly as in the DOM version (same code, same
   random sequence), but each piece is baked once into a texture and drawn by
   gl.js. GSAP only tweens plain numbers now. */

gsap.registerPlugin(ScrollTrigger);

const NS = "http://www.w3.org/2000/svg";
const $ = (s) => document.querySelector(s);
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const calm = reduced ? 0 : 1;

/* ---------- helpers ---------- */
function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const R = rng(11);
const rand = (a, b) => a + (b - a) * R();
const pick = (a) => a[Math.floor(R() * a.length)];
const clamp = gsap.utils.clamp;

// SVG elements are still used to describe artwork, but they are never put in
// the page: they are serialised and baked, or drawn into a 2D canvas.
function el(name, attrs, parent) {
  const e = document.createElementNS(NS, name);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}
function box(x, y, w, h) { return { x, y, w, h, svg: el("svg", { viewBox: `${x} ${y} ${w} ${h}` }) }; }
function group(b, filter) {
  const g = el("g", filter ? { filter: `url(#${filter})` } : {}, b.svg);
  if (filter) el("rect", { x: b.x, y: b.y, width: b.w, height: b.h, fill: "none" }, g);
  return g;
}

/* ---------- baking ---------- */
const ser = new XMLSerializer();
const xmlOf = (n) => ser.serializeToString(n);
const defsOf = (ids) => ids.map((i) => xmlOf(document.getElementById(i))).join("");
let pending = 0, dirty = true;
// Phones and tablets bake at most two thirds as fine as their screen can show
// (device pixels per world unit: layout()'s scale times the capped pixel ratio,
// in whichever orientation is larger, so turning the device needs no new bake).
// Watercolour is soft, so this hardly shows, and it nearly halves the memory an
// iPhone ran out of. Desktops keep every resolution as it is. ?res=<n> sets
// the cap by hand (debugging).
const RES_CAP = (() => {
  const q = +new URLSearchParams(location.search).get("res");
  if (q > 0) return q;
  if (!matchMedia("(pointer: coarse)").matches || matchMedia("(any-pointer: fine)").matches) return Infinity;
  const a = screen.width, b = screen.height, dpr = Math.min(2, devicePixelRatio || 1);
  return Math.max(0.75, (2 / 3) * dpr * Math.max(a / 1400, b / 1100, b / 1400, a / 1100));
})();
const capRes = (res) => Math.min(res, RES_CAP);
const fitRes = (w, h, res) => Math.min(capRes(res), (Paint.MAXTEX - 2) / w, (Paint.MAXTEX - 2) / h, 4096 / w, 4096 / h);
// an SVG string rendered into a canvas. At most RASTER_JOBS at a time: each
// filtered SVG needs several full-size buffers while it is drawn, and starting
// all of them at once ran phones out of memory before anything was baked.
const RASTER_JOBS = 2, rasterQueue = [];
let rasterRunning = 0;
function rasterNext() {
  while (rasterRunning < RASTER_JOBS && rasterQueue.length) {
    const { xml, W, H, ok } = rasterQueue.shift();
    rasterRunning++;
    const im = new Image();
    const done = (c) => {
      im.onload = im.onerror = null; im.src = ""; // let the decoded bitmap go now
      rasterRunning--; pending--; ok(c); rasterNext();
    };
    im.onload = () => {
      const c = document.createElement("canvas");
      c.width = W; c.height = H;
      try { c.getContext("2d").drawImage(im, 0, 0, W, H); done(c); } catch (e) { done(null); }
    };
    im.onerror = () => done(null);
    im.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(xml);
  }
}
function rasterize(xml, W, H) {
  pending++;
  return new Promise((ok) => { rasterQueue.push({ xml, W, H, ok }); rasterNext(); });
}
// a box's artwork as a texture on sprite s (s gets the box's rectangle)
function bakeTo(s, x, y, w, h, inner, res) {
  res = fitRes(w, h, res);
  const W = Math.max(1, Math.round(w * res)), H = Math.max(1, Math.round(h * res));
  const xml = `<svg xmlns="${NS}" viewBox="${x} ${y} ${w} ${h}" width="${W}" height="${H}">${inner}</svg>`;
  rasterize(xml, W, H).then((c) => { if (c && !s.gone) { s.tex = Paint.texFrom(c); dirty = true; } });
  return s;
}
function bakeBox(s, b, filterIds, res) {
  const inner = `<defs>${defsOf(filterIds)}</defs>` + [...b.svg.childNodes].map(xmlOf).join("");
  Object.assign(s, { x: b.x, y: b.y, w: b.w, h: b.h });
  return bakeTo(s, b.x, b.y, b.w, b.h, inner, res);
}
// Bake a large area into ONE bitmap, in horizontal bands (each with a margin
// so filters see their neighbours) pasted at whole-pixel rows.
function bakeLarge(s, x, y, w, h, defsIds, artXml, res, bandPx = 600) {
  res = fitRes(w, h, res);
  const PW = Math.round(w * res), PH = Math.round(h * res), pad = 40;
  const c = document.createElement("canvas");
  c.width = PW; c.height = PH;
  const ctx = c.getContext("2d");
  const defs = defsOf(defsIds), jobs = [];
  for (let r0 = 0; r0 < PH; r0 += bandPx) {
    const rows = Math.min(bandPx, PH - r0), by = y + r0 / res, bh = rows / res;
    const xml = `<svg xmlns="${NS}" viewBox="${x} ${by - pad} ${w} ${bh + 2 * pad}" width="${PW}" height="${rows + Math.round(2 * pad * res)}">` +
      `<defs>${defs}</defs>${artXml}</svg>`;
    jobs.push(rasterize(xml, PW, rows + Math.round(2 * pad * res)).then((im) => {
      if (im) { ctx.drawImage(im, 0, Math.round(pad * res), PW, rows, 0, r0, PW, rows); im.width = im.height = 0; }
    }));
  }
  Object.assign(s, { x, y, w, h });
  Promise.all(jobs).then(() => { s.tex = Paint.texFrom(c); dirty = true; });
  return s;
}

/* ---------- vector parts drawn with a 2D canvas (no filter needed) ---------- */
// draws an SVG subtree (paths, circles, ellipses, groups) into ctx
function draw2D(ctx, n, op = 1) {
  const A = (k, d) => (n.getAttribute(k) ?? d);
  const o = op * +A("opacity", 1);
  if (n.tagName === "g" || n.tagName === "svg") { for (const c of n.children) draw2D(ctx, c, o); return; }
  let p;
  if (n.tagName === "path") p = new Path2D(A("d", ""));
  else if (n.tagName === "circle") { p = new Path2D(); p.arc(+A("cx", 0), +A("cy", 0), +A("r", 0), 0, Math.PI * 2); }
  else if (n.tagName === "ellipse") { p = new Path2D(); p.ellipse(+A("cx", 0), +A("cy", 0), +A("rx", 0), +A("ry", 0), 0, 0, Math.PI * 2); }
  else return;
  const fill = A("fill", "#000"), stroke = A("stroke", "none");
  if (fill !== "none") { ctx.globalAlpha = o * +A("fill-opacity", 1); ctx.fillStyle = fill; ctx.fill(p); }
  if (stroke !== "none") {
    ctx.globalAlpha = o * +A("stroke-opacity", 1);
    ctx.strokeStyle = stroke; ctx.lineWidth = +A("stroke-width", 1);
    ctx.lineCap = A("stroke-linecap", "butt"); ctx.lineJoin = A("stroke-linejoin", "miter");
    ctx.stroke(p);
  }
}
// bounding box of absolute "x y" pairs in path data / shapes (control points included)
function bboxOf(nodes, pad = 0) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x, y, r = 0) => { x0 = Math.min(x0, x - r); y0 = Math.min(y0, y - r); x1 = Math.max(x1, x + r); y1 = Math.max(y1, y + r); };
  const walk = (n) => {
    if (n.tagName === "g") { [...n.children].forEach(walk); return; }
    const sw = (n.getAttribute("stroke") && n.getAttribute("stroke") !== "none" ? +(n.getAttribute("stroke-width") || 1) : 0) / 2;
    if (n.tagName === "path") {
      const d = n.getAttribute("d");
      if (/[a-z]/.test(d.replace(/e-?\d/g, ""))) { for (const s of samplePath(d).subs) for (const q of s) add(q[0], q[1], sw); return; }
      for (const m of d.matchAll(/(-?[\d.]+)[ ,](-?[\d.]+)/g)) add(+m[1], +m[2], sw);
    } else if (n.tagName === "circle") add(+n.getAttribute("cx"), +n.getAttribute("cy"), +n.getAttribute("r") + sw);
    else if (n.tagName === "ellipse") { add(+n.getAttribute("cx") - +n.getAttribute("rx"), +n.getAttribute("cy") - +n.getAttribute("ry"), sw); add(+n.getAttribute("cx") + +n.getAttribute("rx"), +n.getAttribute("cy") + +n.getAttribute("ry"), sw); }
  };
  [].concat(nodes).forEach(walk);
  return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad };
}
// the nodes drawn with a 2D canvas into their own texture on sprite s
function bake2D(s, nodes, res = 3, pad = 2) {
  const b = bboxOf(nodes, pad);
  res = fitRes(b.w, b.h, res);
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.ceil(b.w * res)); c.height = Math.max(1, Math.ceil(b.h * res));
  const ctx = c.getContext("2d");
  ctx.setTransform(res, 0, 0, res, -b.x * res, -b.y * res);
  [].concat(nodes).forEach((n) => draw2D(ctx, n));
  Object.assign(s, b, { tex: Paint.texFrom(c) });
  return s;
}
// many small parts packed into one texture (shelf packing)
function atlas2D(items, res = 3) { // items: { s: sprite, nodes, pad }
  res = capRes(res);
  const W = 2048, P = 2, places = [];
  let x = 0, y = 0, rowH = 0;
  for (const it of items) {
    const b = bboxOf(it.nodes, it.pad ?? 2), w = Math.ceil(b.w * res), h = Math.ceil(b.h * res);
    if (x + w + P > W) { x = 0; y += rowH + P; rowH = 0; }
    places.push({ it, b, px: x, py: y, w, h });
    x += w + P; rowH = Math.max(rowH, h);
  }
  const H = y + rowH;
  const c = document.createElement("canvas");
  c.width = W; c.height = Math.max(1, H);
  const ctx = c.getContext("2d");
  for (const p of places) {
    ctx.setTransform(res, 0, 0, res, p.px - p.b.x * res, p.py - p.b.y * res);
    [].concat(p.it.nodes).forEach((n) => draw2D(ctx, n));
  }
  const tex = Paint.texFrom(c);
  for (const p of places) Object.assign(p.it.s, p.b, { tex, u0: p.px / W, v0: p.py / H, u1: (p.px + p.w) / W, v1: (p.py + p.h) / H });
}
// many small filtered parts in ONE SVG rasterisation. cells: { s, x, y, w, h
// (own coordinates), inner (SVG markup), res }. Sprites get their rectangle now
// and the texture when it is ready.
function atlasSVG(cells, defsXml) {
  const W = 2048, P = 4, places = [];
  let x = 0, y = 0, rowH = 0;
  for (const c of cells) {
    const w = Math.ceil(c.w * capRes(c.res)), h = Math.ceil(c.h * capRes(c.res));
    if (x + w + P > W) { x = 0; y += rowH + P; rowH = 0; }
    places.push({ c, px: x, py: y, w, h });
    x += w + P; rowH = Math.max(rowH, h);
  }
  const H = Math.max(1, y + rowH);
  const xml = `<svg xmlns="${NS}" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs>${defsXml}</defs>` +
    places.map((p) => `<svg x="${p.px}" y="${p.py}" width="${p.w}" height="${p.h}" viewBox="${p.c.x} ${p.c.y} ${p.c.w} ${p.c.h}" preserveAspectRatio="none">${p.c.inner}</svg>`).join("") + "</svg>";
  // a cell may be drawn in other units than its sprite uses (rect: [x, y, w, h])
  for (const p of places) { const r = p.c.rect || [p.c.x, p.c.y, p.c.w, p.c.h];
    Object.assign(p.c.s, { x: r[0], y: r[1], w: r[2], h: r[3], u0: p.px / W, v0: p.py / H, u1: (p.px + p.w) / W, v1: (p.py + p.h) / H }); }
  rasterize(xml, W, H).then((cv) => {
    if (!cv) return;
    const tex = Paint.texFrom(cv);
    for (const p of places) p.c.s.tex = tex;
    dirty = true;
  });
}

/* ---------- paths, sampled (for draw-on reveals) ---------- */
const meas = el("svg", { width: 0, height: 0, style: "position:absolute;visibility:hidden;width:0;height:0" });
document.body.appendChild(meas);
const measPath = el("path", {}, meas);
function samplePath(d, step = 1.5) {
  const subs = [];
  for (const part of d.split(/(?=M)/)) {
    if (!part.trim()) continue;
    measPath.setAttribute("d", part);
    const L = measPath.getTotalLength();
    if (!(L > 0)) continue;
    const n = Math.max(2, Math.ceil(L / step)), P = [];
    for (let i = 0; i <= n; i++) { const p = measPath.getPointAtLength((L * i) / n); P.push([p.x, p.y]); }
    P.L = L;
    subs.push(P);
  }
  return { subs, len: subs.reduce((a, s) => a + s.L, 0) };
}
const EASE_INV = { none: (u) => u, "sine.in": (u) => (Math.acos(1 - u) * 2) / Math.PI, "sine.out": (u) => (Math.asin(u) * 2) / Math.PI };
// time-map strokes that draw a path on (like DrawSVG from 0% to 100%)
function drawOn(d, t0, dur, width, ease = "none", soft = 0.04) {
  const { subs, len } = samplePath(d), inv = EASE_INV[ease], out = [];
  let acc = 0;
  for (const P of subs) {
    const T = [];
    for (let i = 0; i < P.length; i++) {
      const l = acc + (P.L * i) / (P.length - 1);
      T.push(t0 + dur * inv(clamp(0, 1, l / len)));
    }
    acc += P.L;
    out.push({ P, T, hw: width / 2, soft });
  }
  // miter tips at sharp joins reach past the stroke's width: let the time
  // map's gap closing reach them (they appear once the join is drawn)
  out.close = width * 0.6;
  return out;
}
const strokeW = (n) => +(n.getAttribute("stroke-width") || 1);
// draw-on for an ink element (path or circle)
function inkOn(n, t0, dur, ease) {
  let d = n.getAttribute("d");
  if (n.tagName === "circle") {
    const cx = +n.getAttribute("cx"), cy = +n.getAttribute("cy"), r = +n.getAttribute("r");
    d = `M${cx + r} ${cy}A${r} ${r} 0 0 1 ${cx - r} ${cy}A${r} ${r} 0 0 1 ${cx + r} ${cy}`;
  }
  return drawOn(d, t0, dur, strokeW(n) + 3, ease);
}
// an opacity fade from t over dur, as a time-map disc
const fadeDisc = (x, y, r, t, dur) => ({ disc: [x, y, r], t0: t + dur / 2, dur: 0, ease: 0, soft: dur });
// Brush strokes ({ P, w, ts, dur }) as time-map strokes. The DOM version
// blurred its brush mask by about soft/2: that softness now comes from the
// shader's soft brush (reveal(..., { blur })), and the strokes are a little
// wider so that small gaps between neighbouring strokes close, as the blur did.
function brushPrims(strokes, soft) {
  const out = strokes.map((s) => {
    const L = [0];
    for (let i = 1; i < s.P.length; i++) L.push(L[i - 1] + Math.hypot(s.P[i][0] - s.P[i - 1][0], s.P[i][1] - s.P[i - 1][1]));
    const len = L[L.length - 1] || 1;
    return { P: s.P, T: L.map((l) => s.ts + (s.dur * l) / len), hw: s.w / 2, soft: (0.15 * soft * s.dur) / len, butt: true };
  });
  // The DOM version drew the mask at soft/2 units per pixel, blurred it by one
  // pixel and scaled it up: about a Gaussian of sigma 0.55 soft. The shader
  // reaches 2.5 sigma; in time that is up to this long.
  out.blur = 0.55 * soft;
  out.blurT = Math.max(...strokes.map((s) => (2.5 * out.blur * s.dur) / (Math.hypot(s.P[s.P.length - 1][0] - s.P[0][0], s.P[s.P.length - 1][1] - s.P[0][1]) || 1)));
  return out;
}
// attach a time map to sprite s once it has its rectangle
function reveal(s, prims, res, time, blur = prims.blur || 0) {
  if (blur) { res = Math.max(res, 3 / blur); s.blur = blur; s.blurT = prims.blurT || 0; }
  res = capRes(res);
  const tm = Paint.timeMap({ x: s.x, y: s.y, w: s.w, h: s.h }, res, prims, blur || prims.close || 0);
  if (tm) s.tm = tm;
  else {
    let a = Infinity, b = -Infinity;
    for (const p of prims) { if (p.T) { a = Math.min(a, ...p.T); b = Math.max(b, ...p.T); } else { a = Math.min(a, p.t0); b = Math.max(b, p.t0 + p.dur); } }
    s.tmLate = (a + b) / 2;
  }
  if (time) s.time = time;
  // In the DOM version every reveal was a tween, and the timeline is as long as
  // its last tween: the peaks at the end of a lap run on to 102.55. Keep the
  // same length, or every position (and the loop's seam) would shift.
  const end = s.tm ? s.tm.end : s.tmLate;
  if (end > 99.999) tl.to({}, { duration: 0.001 }, end - 0.001);
  return s;
}

function blob(cx, cy, rx, ry, n = 12, jit = 0.3, rot = 0) {
  const p = [], ph = R() * 6.283, c = Math.cos(rot), s = Math.sin(rot);
  for (let i = 0; i < n; i++) {
    const a = ph + (i / n) * 6.283, k = 1 + (R() * 2 - 1) * jit;
    const x = Math.cos(a) * rx * k, y = Math.sin(a) * ry * k;
    p.push([cx + x * c - y * s, cy + x * s + y * c]);
  }
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const f = (v) => v[0].toFixed(1) + " " + v[1].toFixed(1);
  let d = "M" + f(mid(p[0], p[1]));
  for (let i = 1; i <= n; i++) {
    const a = p[i % n], b = p[(i + 1) % n];
    d += `Q${f(a)} ${f(mid(a, b))}`;
  }
  return d + "Z";
}

/* ---------- layers (draw order) ---------- */
const sprite = (o) => Object.assign({ x: 0, y: 0, w: 1, h: 1, tex: null, alpha: 1 }, o);
const LY = { far: [], near: [], river: [], details: [], light: [], bridge: [], mist: [] };
const FAR = 0.85;
const PAPER = "#f6f0e3";
const updaters = []; // per frame, after the timeline: f(T)

const tl = gsap.timeline({ paused: true, defaults: { ease: "none" } });
const state = { r: 0, cam: 0 };
const CAM0 = -110, CAM1 = -60;

/* ---------- the river centreline ---------- */
const RY0 = 540, RY1 = 3560, STEP = 8;
const RS = 9, RE = 76;

function riverX(y) {
  const t = (y - RY0) / (RY1 - RY0);
  const env = Math.sin(Math.PI * clamp(0, 1, t));
  const a = 36 + 135 * Math.pow(env, 1.3);
  return 500 + a * Math.sin(t * 6.283 * 3.6 + 0.5) + 22 * Math.sin(t * 6.283 * 8.3 + 1.7) * env;
}
const pts = [], cum = [0];
for (let y = RY0; y <= RY1; y += STEP) pts.push({ x: riverX(y), y });
for (let i = 1; i < pts.length; i++)
  cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
const TOTAL = cum[cum.length - 1];

function pointAt(r) {
  const L = clamp(0, 1, r) * TOTAL;
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= L) lo = m; else hi = m; }
  const f = (L - cum[lo]) / (cum[hi] - cum[lo] || 1);
  return { x: pts[lo].x + (pts[hi].x - pts[lo].x) * f, y: pts[lo].y + (pts[hi].y - pts[lo].y) * f };
}
const tOfR = (r) => RS + r * (RE - RS);
function pOfY(y) {
  const i = clamp(0, pts.length - 1, Math.round((y - RY0) / STEP));
  return tOfR(cum[i] / TOTAL);
}
const widthAt = (y) => 7 + 38 * Math.pow(clamp(0, 1, (y - RY0) / (RY1 - RY0)), 1.35);

const STOPS = [[0, "#8cc0dc"], [0.16, "#6fb1c9"], [0.32, "#3f8f8a"], [0.62, "#2f6f6b"], [0.85, "#2d5c8c"], [1, "#2b3a7a"]];
(function gradients() {
  const defs = $("#defs defs");
  const make = (id, fn) => {
    const g = el("linearGradient", { id, gradientUnits: "userSpaceOnUse", x1: 0, y1: RY0, x2: 0, y2: RY1 }, defs);
    STOPS.forEach(([o, c]) => el("stop", { offset: o, "stop-color": fn(c) }, g));
  };
  make("g-body", (c) => c);
  make("g-edge", (c) => gsap.utils.interpolate(c, "#0f1c33", 0.4));
})();

/* ---------- washes ---------- */
// A wash: baked once, painted in by brush strokes (its time map), then it
// keeps drifting, turning and spreading slowly as the pigment pools.
function wash(o) {
  const pad = o.soft ? 90 : 70;
  const w = o.rx * 2.7 + pad * 2, h = o.ry * 2.7 + pad * 2;
  const b = box(o.x - w / 2, o.y - h / 2, w, h);
  const filt = o.filter || (o.soft ? "f-soft" : "f-crisp");
  const g = group(b, filt);
  const d = blob(o.x, o.y, o.rx, o.ry, 12, o.jit ?? 0.3, o.rot || 0);
  el("path", { d, fill: o.c, "fill-opacity": o.a }, g);
  el("path", {
    d: blob(o.x + rand(-0.25, 0.25) * o.rx, o.y + rand(-0.25, 0.25) * o.ry, o.rx * 0.62, o.ry * 0.62, 9, o.jit ?? 0.35),
    fill: o.c, "fill-opacity": o.a * 0.7,
  }, g);
  if (!o.soft) {
    el("path", { d, fill: "none", stroke: o.c, "stroke-opacity": Math.min(1, o.a * 1.35), "stroke-width": 3.5 }, g);
    el("path", {
      d: blob(o.x + rand(-0.4, 0.4) * o.rx, o.y + rand(-0.4, 0.4) * o.ry, o.rx * 0.25, o.ry * 0.25, 8, 0.4),
      fill: PAPER, "fill-opacity": 0.32,
    }, g);
  }
  const k = o.k || 1;
  const s = sprite({ node: new Paint.Node(), oy: (b.y + b.h / 2) * (k - 1) });
  bakeBox(s, b, [filt], o.soft ? 0.5 : 1.25);
  return { s, b, o };
}
const WASH = { rows: 2, overlap: 0.35, soft: 30, farSoft: 60, angle: -73, angleJit: 12, zigzag: true, bow: 0.28, wander: 22, seed: 3 };
let washN = 0;
// drift: GSAP tweens a plain object; the node follows it each frame
function driftNode(s, p) {
  const cx = s.x + s.w / 2, cy = s.y + s.h / 2;
  updaters.push(() => s.node.set(p.x, p.y, p.rotation, p.scale, cx, cy));
}
function washReveal(w, t0, t1) {
  const { s, o } = w;
  reveal(s, brushPrims(washStrokes(w, t0, t1, WASH), o.soft ? WASH.farSoft : WASH.soft), o.soft ? 0.2 : 0.35);
  const rot = rand(-9, 9) * calm, dx = rand(-30, 30) * calm, dy = rand(-20, 30) * calm;
  const p = { scale: 1, rotation: 0, x: 0, y: 0 };
  tl.fromTo(p, { scale: 1, rotation: 0, x: 0, y: 0 },
    { scale: 1.1, rotation: rot * 0.6, x: dx * 0.6, y: dy * 0.6, duration: 14, ease: "sine.inOut", immediateRender: false }, t1);
  driftNode(s, p);
}
function washStrokes({ b, o }, t0, t1, B) {
  const BR = rng(B.seed * 1000 + washN++), r = (a, c) => a + (c - a) * BR();
  const th = ((B.angle + r(-B.angleJit, B.angleJit)) * Math.PI) / 180, ct = Math.cos(th), st = Math.sin(th);
  const hx = b.w / 2, hy = b.h / 2, ex = Math.abs(hx * ct) + Math.abs(hy * st), ey = Math.abs(hx * st) + Math.abs(hy * ct);
  const cx = b.x + hx, cy = b.y + hy, n = Math.max(1, B.rows);
  const sw = ((2 * ey) / n) * (1 + B.overlap), T = Math.max(0.5, t1 - t0);
  const d = T / (1 + 0.7 * (n - 1)), strokes = [], soft = o.soft ? B.farSoft : B.soft;
  const sgn = r(0, 1) < 0.5 ? -1 : 1, ph = r(0, 6);
  for (let i = 0; i < n; i++) {
    const v = -ey + ((i + 0.5) * 2 * ey) / n, dir = (B.zigzag && i % 2 ? -1 : 1) * sgn, P = [];
    const bow = B.bow * 2 * ex * (r(0, 1) < 0.5 ? -1 : 1), fr = r(0.008, 0.016);
    for (let j = 0; j <= 24; j++) {
      const f = j / 24, u = dir * (-ex - soft + f * 2 * (ex + soft));
      const vv = v + bow * (1 - (u / ex) ** 2) * 0.5 + B.wander * Math.sin(u * fr + ph + i);
      P.push([cx + u * ct - vv * st, cy + u * st + vv * ct]);
    }
    strokes.push({ P, w: sw, ts: t0 + i * 0.7 * d, dur: d });
  }
  return strokes;
}
const addWash = (w, t0, t1) => washReveal(w, Math.max(1.5, t0), t1);
function farWash(x, y, rx, ry, c, a, t) {
  const p = pOfY(y);
  const w = wash({ x, y, rx, ry, c, a, soft: true, k: FAR, rot: rand(-0.4, 0.4) });
  LY.far.push(w.s);
  addWash(w, t ? t[0] : p - 9, t ? t[1] : p + 2);
}
function nearWash(x, y, rx, ry, c, a, t) {
  const p = pOfY(y);
  const w = wash({ x, y, rx, ry, c, a, rot: rand(-0.5, 0.5) });
  LY.near.push(w.s);
  addWash(w, t ? t[0] : p - 6, t ? t[1] : p + 1.5);
}

const ICE = ["#b9d6e6", "#cfe3ee", "#8fa3b3", "#a9b8c6"];
const ALP = ["#b9d6e6", "#a9b8c6", "#9db08a", "#b9cdb0"];
const VAL = ["#6f8a4e", "#8aa05a", "#c9a24a", "#b98a3e", "#2f6f6b", "#57764a"];
const EST = ["#c9a24a", "#d8c08a", "#2f6f6b", "#4fb7b3", "#3b5a8f"];
const zone = (y) => (y < 1200 ? ICE : y < 1500 ? ALP : y < 2750 ? VAL : EST);

farWash(500, 430, 430, 230, "#cfe3ee", 0.8, [2, 9]);
farWash(250, 760, 300, 200, "#b9d6e6", 0.5);
farWash(760, 1000, 320, 220, "#a9b8c6", 0.4);
farWash(300, 1320, 340, 230, "#b9cdb0", 0.45);
farWash(720, 1650, 380, 260, "#8aa05a", 0.45);
farWash(260, 2000, 360, 260, "#c9a24a", 0.4);
farWash(740, 2350, 380, 250, "#6f8a4e", 0.45);
farWash(280, 2650, 340, 230, "#2f6f6b", 0.3);
farWash(700, 3000, 380, 240, "#d8c08a", 0.5);
farWash(300, 3300, 360, 220, "#4fb7b3", 0.35);

const SEA = {
  coastY: 3640, coastAmp: 18, wobble: 18,
  shallow: "#4fb7b3", mid: "#2d5c8c", deep: "#1b2a5c",
  depth: 600, alpha: 0.85, rim: 0.35, pools: 0.2, texture: 0.25,
  streaks: 40, streakA: 0.35, foam: 3, foamA: 0.7, glints: 60, glintA: 0.8, glintX: 640,
  lobeH: 110, lobeW: 210,
  depthMax: 4, spread: 24, segLen: 75, chW: 0.64,
  land: "#cdb98a", landA: 0.45, plume: "#d8c49a", plumeA: 0.4,
  deltaA: 0.9, reach: 80, brushSoft: 8,
  res: 0.9, seed: 77, dseed: 31,
  brush: { width: 75, overlap: 0.3, soft: 24, wander: 10, tilt: 2, offset: -1, dur: 4.5, rowDelay: 0.4, jitter: 0.8, seed: 5 },
};

nearWash(512, 500, 130, 70, "#b9d6e6", 0.6, [3, 9]);
for (let y = 680; y <= 3400; y += 175) {
  for (const side of [-1, 1]) {
    if (R() < 0.12) continue;
    const rx = rand(110, 230), ry = rand(75, 150);
    nearWash(riverX(y) + side * (rx * 0.55 + rand(60, 230)), y + rand(-60, 60), rx, ry, pick(zone(y)), rand(0.38, 0.6));
  }
}

/* ---------- across the seam ---------- */
const SEAM = {
  fadeT: 87, fadeDur: 6.25, fadeMid: 0.6, fade2T: 92, fade2Dur: 4,
  peakT: 95.75, peakGap: 1.55, peakDur: 3.5,
  snow: 70, flake: 2.4, fall: 45, sway: 27,
  snowFrom: 94, snowTo: 5.5,
  thick: 3, texture: 0.6, puffs: 5, band1: 0.33, band2: 0.5,
};
function mistView() {
  const W = innerWidth, H = innerHeight, ms = (Math.max(W, H) / 1000) * 1.08;
  const hw = W / ms / 2, hh = H / ms / 2;
  return { left: 500 - hw, top: 500 - hh, w: 2 * hw, h: 2 * hh };
}
const SEAM_DY = (pointAt(1).y + CAM1) - (pointAt(0).y + CAM0);

/* ---------- glacier: peaks ---------- */
const PEAK = { strokes: 5, width: 1.5, soft: 16, dur: 4.5, gap: 0.7, t0: 2.2 };
function peakStrokes(ax, ay, L, Rt, i) {
  const B = PEAK, n = B.strokes, foot = (L[1] + Rt[1]) / 2 + 30, span = Rt[0] - L[0] + 60;
  const w = (span / n) * B.width, d = B.dur / (1 + 0.5 * (n - 1)), t0 = B.t0 + i * B.gap;
  return [...Array(n).keys()].map((j) => {
    const fx = L[0] - 30 + ((j + 0.5) / n) * span;
    return { P: [[ax + (fx - ax) * 0.05, ay - 40], [fx, foot]], w, ts: t0 + j * 0.5 * d, dur: d };
  });
}
// Each peak exists twice: at the summit, always painted, and SEAM_DY down in
// the sea scene, painted in from the summit down as the sea fades out.
[[330, 300, 170, 560], [545, 238, 230, 575], [735, 322, 160, 560]].forEach(([ax, ay, hb, by], i) => {
  const hgt = by - ay;
  const L = [ax - hb, by], Rt = [ax + hb * 1.1, by];
  const k1 = [ax + hb * 0.18, ay + hgt * 0.35], k2 = [ax - hb * 0.05, ay + hgt * 0.62], k3 = [ax + hb * 0.2, by];
  const P = (...a) => "M" + a.map((p) => p.join(" ")).join("L");
  const t0 = SEAM.peakT + i * SEAM.peakGap;
  // The wash is baked once at the summit for both: the filter's noise lies in
  // user space, so a twin baked SEAM_DY further down would get a different
  // grain and the seam would show it. The twin is the same bitmap, moved down.
  const b = box(ax - hb - 60, ay - 60, hb * 2.1 + 120, hgt + 120);
  const g = group(b, "f-facet");
  el("path", { d: P([ax, ay], L, k3, k2, k1) + "Z", fill: "#cfe3ee", "fill-opacity": 0.4 }, g);
  el("path", { d: P([ax, ay], k1, k2, k3, Rt) + "Z", fill: "#8fa3b3", "fill-opacity": 0.55 }, g);
  for (const dy of [0, SEAM_DY]) {
    const sh = (p) => [p[0], p[1] + dy], Q = (...a) => P(...a.map(sh));
    const ink = { fill: "none", stroke: "#62788a", "stroke-linecap": "round", "stroke-linejoin": "round" };
    const l1 = el("path", { ...ink, d: Q(L, [ax, ay], Rt), "stroke-width": 1.7, "stroke-opacity": 0.75 });
    const l2 = el("path", { ...ink, d: Q([ax, ay], k1, k2, k3), "stroke-width": 1.1, "stroke-opacity": 0.6 });
    const ws = bakeBox(sprite({}), b, ["f-facet"], 1.5);
    ws.y += dy;
    if (!dy) { // the original: always painted (wash and ink as two sprites, like the twin)
      LY.bridge.push(ws, bake2D(sprite({}), [l1, l2], 3, 3));
      continue;
    }
    // the twin: painted in at the end of the lap, outlines follow
    const st = peakStrokes(ax, ay + dy, sh(L), sh(Rt), i), d = SEAM.peakDur / (1 + 0.5 * (st.length - 1));
    reveal(ws, brushPrims(st.map((s, j) => ({ ...s, ts: t0 + j * 0.5 * d, dur: d })), PEAK.soft), 0.3);
    const is = bake2D(sprite({}), [l1, l2], 3, 3);
    reveal(is, [...inkOn(l1, t0 + 0.6, SEAM.peakDur * 0.8), ...inkOn(l2, t0 + 1.6, SEAM.peakDur * 0.6)], 1.5);
    LY.bridge.push(ws, is);
  }
});

for (let i = 0; i < 168; i++) R(); // the rain this replaced drew 168 numbers: keep later shapes as they were
// Snow: grey-blue flakes in the screen-fixed mist layer, falling straight on
// across the seam.
const snowDot = (() => {
  const c = document.createElement("canvas"); c.width = c.height = 32;
  const x = c.getContext("2d"); x.fillStyle = "#8fa3b3"; x.beginPath(); x.arc(16, 16, 15, 0, Math.PI * 2); x.fill();
  return Paint.texFrom(c);
})();
let snowFlakes;
{
  const SR = rng(17), r = (a, b) => a + (b - a) * SR(), S = SEAM;
  snowFlakes = [...Array(Math.round(S.snow))].map(() => {
    const rad = +(S.flake * r(0.5, 1.3)).toFixed(2);
    const s = sprite({ x: -rad, y: -rad, w: 2 * rad, h: 2 * rad, tex: snowDot, node: new Paint.Node(), alpha: 0 });
    LY.mist.push(s);
    return { s, x0: r(0, 1), y0: r(0, 1), v: r(0.7, 1.3), w: r(0.6, 1.4), ph: r(0, 6), delay: r(0, 2.5), a: r(0.45, 0.85) };
  });
}
function snowAt(t) {
  // The lap is the whole timeline, which runs on past 100 while the peaks are
  // painted (to 102.55): measure from its true end, so the snow keeps falling
  // until the seam and goes on from there without a jump.
  const S = SEAM, D = tl.duration(), a = S.snowFrom - D, b = S.snowTo;
  const on = t >= S.snowFrom || t <= b;
  const s = t >= 50 ? t - D : t;
  const V = mistView();
  for (const f of snowFlakes) {
    if (!on) { f.s.alpha = 0; continue; }
    const u = s - a - f.delay;
    const y0 = V.top + V.h * S.band2 * (0.6 + 0.35 * f.y0), run = V.top + V.h + 20 - y0;
    const fall = u * S.fall * f.v, y = y0 + (((fall % run) + run) % run);
    const x = V.left - 20 + f.x0 * (V.w + 40) + S.sway * Math.sin(u * f.w + f.ph);
    const op = u < 0 ? 0 : Math.min(1, u / 1.2, (b - s) / 2, (y - y0) / 40) * f.a;
    f.s.node.set(x, y);
    f.s.alpha = Math.max(0, op);
  }
}
updaters.push(snowAt);

/* ---------- the river: one continuous stroke, baked, then wiped in ---------- */
function bandPath(wf) {
  const L = [], Rr = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let nx = -(b.y - a.y), ny = b.x - a.x;
    const n = Math.hypot(nx, ny) || 1, h = wf(pts[i].y) / 2;
    nx /= n; ny /= n;
    L.push([pts[i].x + nx * h, pts[i].y + ny * h]);
    Rr.push([pts[i].x - nx * h, pts[i].y - ny * h]);
  }
  const f = (p) => p[0].toFixed(1) + " " + p[1].toFixed(1);
  const h0 = wf(pts[0].y) / 2, h1 = wf(pts[pts.length - 1].y) / 2;
  return "M" + L.map(f).join("L") + `A${h1} ${h1} 0 0 1 ${f(Rr[Rr.length - 1])}` +
    "L" + Rr.slice().reverse().map(f).join("L") + `A${h0} ${h0} 0 0 1 ${f(L[0])}Z`;
}
// The river only ever flows downward, so "everything above the brush head" is
// exactly the painted part: each layer (wet halo, pigment) is shown above a
// cut line that follows the head, with a soft front.
const RIVER = { soft: 40, front: 20, lead: 0.35, mouthFade: 120, res: 1.5, haloW: 2.6, haloBlur: 9 };
const riverLayers = [];
function continuousRiver() {
  const W = widthAt, defs = $("#defs defs");
  el("feGaussianBlur", { stdDeviation: RIVER.haloBlur },
    el("filter", { id: "f-halo", x: "-30%", y: "-10%", width: "160%", height: "120%" }, defs));
  const fade = `<defs><linearGradient id="mfg" gradientUnits="userSpaceOnUse" x1="0" y1="${RY1 - RIVER.mouthFade}" x2="0" y2="${RY1}">` +
    `<stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient>` +
    `<mask id="mf" maskUnits="userSpaceOnUse" x="-2000" y="-2000" width="6000" height="9000">` +
    `<rect x="-2000" y="-2000" width="6000" height="9000" fill="url(#mfg)"/></mask></defs>`;
  const faded = (inner) => `${fade}<g mask="url(#mf)">${inner}</g>`;
  const halo = faded(`<g filter="url(#f-halo)"><path d="${bandPath((y) => W(y) * RIVER.haloW)}" fill="url(#g-body)" fill-opacity="0.28"/></g>`);
  const body = faded(`<g filter="url(#f-river)">` +
    `<path d="${bandPath((y) => W(y) + 3)}" fill="url(#g-edge)"/>` +
    `<path d="${bandPath(W)}" fill="url(#g-body)"/>` +
    `<path d="${bandPath((y) => W(y) * 0.3)}" fill="#ffffff" fill-opacity="0.13"/></g>`);
  const reach = (W(RY1) * RIVER.haloW) / 2 + RIVER.haloBlur * 3 + 20;
  const xs = pts.map((p) => p.x), x = Math.min(...xs) - reach, w = Math.max(...xs) + reach - x;
  const y = RY0 - reach, h = RY1 + reach - y;
  for (const [art, lead] of [[halo, RIVER.lead], [body, 0]]) {
    const s = bakeLarge(sprite({ cut: -1e9, cutSoft: RIVER.soft }), x, y, w, h, ["f-river", "f-halo", "g-body", "g-edge"], art, RIVER.res);
    LY.river.push(s);
    riverLayers.push({ s, lead: lead / (RE - RS), y, h });
  }
}
function renderRiver(r) {
  for (const L of riverLayers) {
    const rr = r + L.lead;
    const c = rr <= 0 ? 0 : rr >= 1 ? L.h + RIVER.soft : pointAt(rr).y - L.y + RIVER.front;
    L.s.cut = L.y + c;
  }
}

(function river() {
  continuousRiver();
  // tributaries arrive at their confluence as the brush passes it
  [[1010, -1], [1520, 1], [2060, -1], [2620, 1]].forEach(([y, side]) => {
    const x1 = riverX(y), x0 = x1 + side * rand(260, 340), y0 = y - rand(240, 300);
    const d = `M${x0} ${y0}C${x0 - side * 40} ${y0 + 120} ${x1 + side * 150} ${y - 70} ${x1} ${y}`;
    const w = widthAt(y) * 0.45;
    const b = box(Math.min(x0, x1) - 90, y0 - 60, Math.abs(x0 - x1) + 180, y - y0 + 120);
    const g = group(b, "f-river");
    const base = { d, fill: "none", "stroke-linecap": "round" };
    el("path", { ...base, stroke: "url(#g-edge)", "stroke-width": w + 2.5 }, g);
    el("path", { ...base, stroke: "url(#g-body)", "stroke-width": w }, g);
    const t1 = pOfY(y);
    const s = bakeBox(sprite({}), b, ["f-river", "g-body", "g-edge"], 1.5);
    reveal(s, drawOn(d, t1 - 3.5, 3.5, w + 2.5 + 14, "sine.in"), 1);
    LY.river.push(s);
  });
})();

/* ---------- the delta ---------- */
function seaColAt(y) {
  const C = SEA, t = clamp(0, 1, (y - (C.coastY - C.coastAmp)) / (C.depth + C.coastAmp));
  return t < 0.45 ? gsap.utils.interpolate(C.shallow, C.mid, t / 0.45) : gsap.utils.interpolate(C.mid, C.deep, (t - 0.45) / 0.55);
}
let DG;
function deltaGeom() {
  const C = SEA, DR = rng(C.dseed), r = (a, b) => a + (b - a) * DR();
  const k = pts.length - 1 - Math.round(80 / STEP), S = pts[k], tS = tOfR(cum[k] / TOTAL);
  const E = pts[pts.length - 1], deg = Math.PI / 180;
  const chans = [], mouths = [];
  (function grow(x, y, ang, w, depth, parent) {
    const P = [[x, y]];
    const len = depth >= C.depthMax ? 9999 : C.segLen * r(0.7, 1.3), ph = r(0, 6);
    let a = ang, done = false;
    for (let s = 0; s < len; s += 6) {
      a = ang + Math.sin(s * 0.05 + ph) * 0.18;
      x += Math.cos(a) * 6; y += Math.sin(a) * 6;
      P.push([x, y]);
      if (y >= seaCoast(x) + 14) { done = true; break; }
    }
    const c = { P, w, depth, parent, t0: 0, t1: 0, mouth: done };
    chans.push(c);
    if (done) { mouths.push({ x, y, w, c }); return; }
    const sp = C.spread * deg * r(0.7, 1.3);
    const clampA = (v) => Math.min(150 * deg, Math.max(30 * deg, v));
    grow(x, y, clampA(ang - sp), w * C.chW, depth + 1, c);
    grow(x, y, clampA(ang + sp), w * C.chW, depth + 1, c);
  })(S.x, S.y, Math.atan2(E.y - pts[k - 3].y, E.x - pts[k - 3].x), widthAt(S.y), 0, null);
  const speed = TOTAL / (RE - RS);
  for (const c of chans) {
    c.t0 = c.parent ? c.parent.t1 : tS - RIVER.lead;
    c.t1 = c.t0 + (c.P.length * 6) / speed;
  }
  return { chans, mouths, S, k, tS, E };
}
const fpt = (p) => p[0].toFixed(1) + " " + p[1].toFixed(1);
function chanShape(c, extra, from = 0, longer = 0, to = Infinity) {
  const P = c.P.slice();
  if (longer) { const a = P[P.length - 2], b = P[P.length - 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    for (let i = 1; i <= longer / 6; i++) P.push([b[0] + ((b[0] - a[0]) / l) * 6 * i, b[1] + ((b[1] - a[1]) / l) * 6 * i]); }
  const n = c.P.length, ws = c.w, we = c.w * 0.85, L = [], Rr = [];
  for (let i = from; i < Math.min(P.length, to + 1); i++) {
    const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)];
    let nx = -(b[1] - a[1]), ny = b[0] - a[0]; const len = Math.hypot(nx, ny) || 1; nx /= len; ny /= len;
    const j = Math.min(i, n - 1), fl = c.mouth ? 1 + 0.9 * Math.max(0, 1 - (n - 1 - i) / 5) ** 2 : 1;
    const h = ((ws + (we - ws) * (j / Math.max(1, n - 1))) * Math.min(fl, 1.9) + extra) / 2;
    L.push([P[i][0] + nx * h, P[i][1] + ny * h]); Rr.push([P[i][0] - nx * h, P[i][1] - ny * h]);
  }
  return "M" + L.map(fpt).join("L") + "L" + Rr.reverse().map(fpt).join("L") + "Z";
}
// the brush path that uncovers a channel: starts a step back inside its parent
const brushPts = (c) => (c.parent ? [c.parent.P[Math.max(0, c.parent.P.length - 3)], ...c.P] : c.P);
// soft brushes along every channel (a blurred mask in the DOM version)
function channelPrims(widthOf) {
  const speed = TOTAL / (RE - RS);
  const prims = DG.chans.map((c) => {
    const P = brushPts(c), L = [0];
    for (let i = 1; i < P.length; i++) L.push(L[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    const len = L[L.length - 1] || 1;
    return { P, T: L.map((l) => c.t0 + ((c.t1 - c.t0) * l) / len), hw: widthOf(c) / 2, soft: (0.5 * SEA.brushSoft) / speed, butt: true };
  });
  // the DOM version blurred these brushes with a Gaussian of sigma brushSoft
  return Object.assign(prims, { blur: SEA.brushSoft, blurT: (2.5 * SEA.brushSoft) / speed });
}
const deltaFade = { a: 0 };
function buildDelta() {
  const C = SEA, { chans, mouths, S, k, tS } = DG;
  const xs = chans.flatMap((c) => c.P.map((p) => p[0])), ys = chans.flatMap((c) => c.P.map((p) => p[1]));
  const bx = Math.min(...xs) - 160, by = S.y - 150, bw = Math.max(...xs) + 160 - bx, bh = Math.max(...ys) + 160 - by;
  const b = box(bx, by, bw, bh), lb = box(bx, by, bw, bh);
  // the artwork, under a light blur (as maskedArt in the DOM version)
  const blurred = (bb, sd) => {
    el("feGaussianBlur", { stdDeviation: sd }, el("filter", { id: "fb", x: "-20%", y: "-20%", width: "140%", height: "140%" }, el("defs", {}, bb.svg)));
    const art = el("g", { filter: "url(#fb)" }, bb.svg);
    el("rect", { x: bb.x, y: bb.y, width: bb.w, height: bb.h, fill: "none" }, art);
    return art;
  };
  const art = blurred(b, 1.2), LAart = blurred(lb, 1.2);
  const f = (p) => p[0].toFixed(1) + " " + p[1].toFixed(1);
  const pathOf = (P) => "M" + P.map(f).join("L");
  const discs = [];
  const softDot = (cx, cy, Rr, t0, dur) => discs.push({ disc: [cx, cy, Rr], t0, dur, ease: 1, soft: dur * 0.35 });

  const adefs = el("defs", {}, art);
  const blurF = (id, sd) => el("feGaussianBlur", { stdDeviation: sd }, el("filter", { id, x: "-50%", y: "-50%", width: "200%", height: "200%" }, adefs));
  blurF("dcoastblur", 9);
  const ldefs = el("defs", {}, LAart);
  for (const [id, sd] of [["dland", 10], ["dplume", 16]])
    el("feGaussianBlur", { stdDeviation: sd }, el("filter", { id, x: "-50%", y: "-50%", width: "200%", height: "200%" }, ldefs));
  let land = `M${bx} ${by}`;
  for (let x = bx; x <= bx + bw; x += 15) land += `L${x.toFixed(1)} ${(seaCoast(x) - C.reach).toFixed(1)}`;
  const cm = el("mask", { id: "dcoast", maskUnits: "userSpaceOnUse", x: bx, y: by, width: bw, height: bh }, adefs);
  el("path", { d: land + `L${bx + bw} ${by}Z`, fill: "#fff", filter: "url(#dcoastblur)" }, cm);
  const gl = el("g", { filter: "url(#dland)", opacity: C.landA }, LAart);
  for (const c of chans)
    el("path", { d: pathOf(c.P), fill: "none", stroke: C.land, "stroke-width": 46 + c.w * 2.2,
      "stroke-linecap": "round", "stroke-linejoin": "round" }, gl);
  const lx0 = Math.min(...xs) - 30, lx1 = Math.max(...xs) + 30;
  const gp = el("g", { filter: "url(#dplume)" }, LAart);
  for (const m of mouths)
    el("ellipse", { cx: m.x, cy: m.y + 34, rx: 40 + m.w * 2.2, ry: 26 + m.w * 1.2, fill: C.plume, "fill-opacity": C.plumeA }, gp);
  const t01 = (S.y - RY0) / (RY1 - RY0), yMax = Math.max(...ys);
  let riverCol = STOPS[STOPS.length - 1][1];
  for (let i = 1; i < STOPS.length; i++) if (t01 <= STOPS[i][0]) {
    riverCol = gsap.utils.interpolate(STOPS[i - 1][1], STOPS[i][1], (t01 - STOPS[i - 1][0]) / (STOPS[i][0] - STOPS[i - 1][0])); break; }
  const colAtPt = ([x, y], dark) => {
    const d = seaCoast(x) - y, u = clamp(0, 1, (d - (C.reach + 20)) / 110), k = u * u * (3 - 2 * u);
    const c = gsap.utils.interpolate(seaColAt(y), riverCol, k);
    return dark ? gsap.utils.interpolate(c, "#0f1c33", 0.4 * k) : c;
  };
  const gc = el("g", { mask: "url(#dcoast)" }, art);
  for (const [extra, dark] of [[1.6, true], [0, false]])
    for (const c of chans) {
      const n = c.P.length;
      for (let i = 0; i < n - 1; i += 2)
      { const last = c.mouth && i + 3 >= n - 1;
        el("path", { d: chanShape(c, extra, i, last ? 30 : 0, last ? Infinity : Math.min(n - 1, i + 3)), fill: colAtPt(c.P[Math.min(n - 1, i + 1)], dark) }, gc); }
      const e = c.P[n - 1];
      el("circle", { cx: c.P[0][0], cy: c.P[0][1], r: (c.w + extra) / 2, fill: colAtPt(c.P[0], dark) }, gc);
      if (!c.mouth) el("circle", { cx: e[0], cy: e[1], r: (c.w * 0.85 + extra) / 2, fill: colAtPt(e, dark) }, gc);
    }
  const tEnd = Math.max(...chans.map((c) => c.t1));
  softDot(S.x, S.y + (Math.max(...ys) - S.y) * 0.4, Math.max(lx1 - lx0, Math.max(...ys) - S.y) * 0.75, tS + 0.3, tEnd - tS + 1);
  for (const m of mouths) softDot(m.x, m.y + 34, 90 + m.w * 3, m.c.t1 - 0.2, 2.5);

  const ds = bakeBox(sprite({}), b, [], 1), ls = bakeBox(sprite({}), lb, [], 1);
  reveal(ds, channelPrims((c) => c.w * (c.mouth ? 1.9 : 1) + 12 + 3 * SEA.brushSoft), 0.5);
  reveal(ls, discs, 0.25);
  // under the river: its fading end flows over the first channel
  LY.river.unshift(ls, ds);
  tl.fromTo(deltaFade, { a: 0 }, { a: 1, duration: 0.2 }, tS - 0.4);
  updaters.push(() => { ds.alpha = deltaFade.a * C.deltaA; ls.alpha = deltaFade.a; });
}

/* ---------- small things: stones, trees, reeds ---------- */
// Each band is a group of small things; they are turned into sprites below.
const bands = {}, bandOrder = [], stipples = new Map(), reedT = new Map();
function band(y) {
  const i = Math.floor((y - 560) / 240);
  if (!bands[i]) { bands[i] = el("g", {}); bandOrder.push(bands[i]); }
  return bands[i];
}
function stipple(node, t) { stipples.set(node, t); }
for (let y = 620; y <= 1500; y += 70) {
  const n = 2 + Math.floor(R() * 3);
  for (let j = 0; j < n; j++) {
    const side = R() < 0.5 ? -1 : 1, yy = y + rand(-25, 25), rx = rand(4, 11);
    stipple(el("path", {
      d: blob(riverX(yy) + side * (widthAt(yy) / 2 + rand(8, 44)), yy, rx, rx * rand(0.55, 0.8), 7, 0.22, rand(-0.6, 0.6)),
      fill: pick(["#8fa3b3", "#6d7f8e", "#a9b8c6"]), "fill-opacity": 0.78,
    }, band(yy)), pOfY(yy) - 1.4 + R());
  }
}
for (let y = 1450; y <= 2750; y += 110) {
  for (const side of [-1, 1]) {
    const cx = riverX(y) + side * rand(70, 215), n = 5 + Math.floor(R() * 4);
    for (let j = 0; j < n; j++) {
      const yy = y + rand(-30, 30);
      const r = rand(7, 17);
      stipple(el("path", {
        d: blob(cx + rand(-42, 42), yy, r, r * rand(0.75, 1.1), 7, 0.25),
        fill: pick(["#4d6b3a", "#6f8a4e", "#3f5a3c", "#8aa05a", "#2f6f6b"]), "fill-opacity": rand(0.5, 0.85),
      }, band(yy)), pOfY(y) - 4.2 + R() * 2.6);
    }
  }
}
for (let y = 2800; y <= 3420; y += 80) {
  for (const side of [-1, 1]) {
    const cx = riverX(y) + side * (widthAt(y) / 2 + rand(12, 70)), n = 4 + Math.floor(R() * 4);
    for (let j = 0; j < n; j++) {
      const x = cx + rand(-16, 16), yy = y + rand(-14, 14);
      const p = el("path", {
        d: `M${x} ${yy}q${rand(-6, 6)} ${-rand(14, 30)} ${rand(-10, 10)} ${-rand(30, 56)}`, fill: "none",
        stroke: pick(["#8a7a3a", "#6f8a4e", "#b98a3e"]), "stroke-width": 1.5, "stroke-opacity": 0.85, "stroke-linecap": "round",
      }, band(yy));
      reedT.set(p, pOfY(y) - 3 + R() * 2);
    }
  }
}
// bands -> sprites: stones and trees pop up (scale and fade, back.out), reeds draw on
{
  const atlasItems = [], st = [];
  for (const g of bandOrder) {
    let reeds = [];
    const flushReeds = () => {
      if (!reeds.length) return;
      const s = bake2D(sprite({}), reeds, 3, 3);
      reveal(s, reeds.flatMap((p) => inkOn(p, reedT.get(p), 0.9)), 1.5);
      LY.details.push(s);
      reeds = [];
    };
    for (const n of [...g.children]) {
      if (reedT.has(n)) { reeds.push(n); continue; }
      flushReeds();
      const s = sprite({ node: new Paint.Node(), alpha: 0, sc: 0 });
      atlasItems.push({ s, nodes: n, pad: 2 });
      LY.details.push(s);
      st.push(s);
      tl.fromTo(s, { sc: 0, alpha: 0 }, { sc: 1, alpha: 1, duration: 0.9, ease: "back.out(2)" }, stipples.get(n));
    }
    flushReeds();
  }
  atlas2D(atlasItems, 3);
  updaters.push(() => { for (const s of st) if (s.alpha > 0) s.node.set(0, 0, 0, s.sc, s.x + s.w / 2, s.y + s.h / 2); });
}

/* ---------- vapour ---------- */
(function vapour() {
  const BLUR = 4;
  const b = box(0, 3180, 1000, 960);
  el("feGaussianBlur", { stdDeviation: BLUR }, el("filter", { id: "fv", x: "-20%", y: "-20%", width: "140%", height: "140%" }, el("defs", {}, b.svg)));
  const art = el("g", { filter: "url(#fv)" }, b.svg);
  el("rect", { x: b.x, y: b.y, width: b.w, height: b.h, fill: "none" }, art);
  const prims = [];
  for (let i = 0; i < 13; i++) {
    const x = rand(140, 860), y = rand(3720, 4060), s = rand(24, 44) * (R() < 0.5 ? -1 : 1);
    const d = `M${x} ${y}c${s} -60 ${-s} -120 0 -180s${-s} -120 0 -180`;
    const col = pick(["#c9c2dc", "#b8bcc6", "#dfeef5"]), w = rand(6, 15);
    el("path", { d, fill: "none", stroke: col, "stroke-width": w, "stroke-opacity": rand(0.4, 0.65), "stroke-linecap": "round" }, art);
    prims.push(...drawOn(d, 80 + R() * 6, 6, w * 2.2 + BLUR * 4, "sine.out", 0.15));
  }
  const s = bakeBox(sprite({}), b, [], 0.75);
  reveal(s, prims, 0.4);
  LY.details.push(s);
})();

/* ---------- the sea: one baked wash ---------- */
let seaCoast = (x) => SEA.coastY;
let seaSprite, inletSprite;
function buildSea() {
  const C = SEA, SR = rng(C.seed), r = (a, b) => a + (b - a) * SR();
  const gauss = () => (SR() + SR() + SR() + SR() - 2) / 2;
  const X0 = -350, X1 = 1350, Y1 = 4500, top = C.coastY - 90;
  const p1 = r(0, 6), p2 = r(0, 6);
  const mx = pts[pts.length - 1].x;
  const coast = (x, off = 0) => C.coastY + off + C.coastAmp * (0.6 * Math.sin(x * 0.006 + p1) + 0.4 * Math.sin(x * 0.017 + p2)) +
    C.lobeH * Math.exp(-(Math.abs((x - mx) / C.lobeW) ** 3));
  seaCoast = coast;
  DG = deltaGeom();
  const mxs = DG.mouths.map((m) => m.x), fx0 = Math.min(...mxs) - 50, fx1 = Math.max(...mxs) + 50;
  const line = (off, jit = 0) => { let d = ""; for (let x = X0; x <= X1; x += 20) d += (d ? "L" : "M") + x + " " + (coast(x, off) + r(-jit, jit)).toFixed(1); return d; };
  const water = line(0) + `L${X1} ${Y1}L${X0} ${Y1}Z`;
  let art = `<defs>
    <linearGradient id="sg" gradientUnits="userSpaceOnUse" x1="0" y1="${C.coastY - C.coastAmp}" x2="0" y2="${C.coastY + C.depth}">
      <stop offset="0" stop-color="${C.shallow}"/><stop offset="0.45" stop-color="${C.mid}"/><stop offset="1" stop-color="${C.deep}"/></linearGradient>
    <filter id="fsea" x="-5%" y="-5%" width="110%" height="110%">
      <feTurbulence type="fractalNoise" baseFrequency="0.004 0.012" numOctaves="4" seed="${C.seed}" result="n"/>
      <feDisplacementMap in="SourceGraphic" in2="n" scale="${C.wobble}" xChannelSelector="R" yChannelSelector="G" result="d"/>
      <feGaussianBlur in="d" stdDeviation="1.2" result="b"/>
      <feTurbulence type="fractalNoise" baseFrequency="0.018 0.05" numOctaves="3" seed="${C.seed + 1}" result="t"/>
      <feColorMatrix in="t" type="matrix" result="ta"
        values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  ${(-1.6 * C.texture).toFixed(3)} 0 0 0 ${(1 + 0.5 * C.texture).toFixed(3)}"/>
      <feComposite in="b" in2="ta" operator="in"/></filter>
    <linearGradient id="fwin" gradientUnits="userSpaceOnUse" x1="${X0}" y1="0" x2="${X1}" y2="0">
      <stop offset="${((fx0 - 70 - X0) / (X1 - X0)).toFixed(4)}" stop-color="#fff"/><stop offset="${((fx0 - X0) / (X1 - X0)).toFixed(4)}" stop-color="#000"/>
      <stop offset="${((fx1 - X0) / (X1 - X0)).toFixed(4)}" stop-color="#000"/><stop offset="${((fx1 + 70 - X0) / (X1 - X0)).toFixed(4)}" stop-color="#fff"/></linearGradient>
    <mask id="mwin" maskUnits="userSpaceOnUse" x="${X0}" y="${top - 200}" width="${X1 - X0}" height="${Y1 - top + 400}">
      <rect x="${X0}" y="${top - 200}" width="${X1 - X0}" height="${Y1 - top + 400}" fill="url(#fwin)"/></mask>
    <filter id="finlet" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="9"/></filter>
    <mask id="minlet" maskUnits="userSpaceOnUse" x="${X0}" y="${top - 400}" width="${X1 - X0}" height="${Y1 - top + 600}">
      <path d="${line(-C.reach)}L${X1} ${Y1}L${X0} ${Y1}Z" fill="#fff" filter="url(#finlet)"/></mask>
    <filter id="fpool" x="-50%" y="-200%" width="200%" height="500%"><feGaussianBlur stdDeviation="22"/></filter>
    <filter id="fstreak" x="-5%" y="-300%" width="110%" height="700%"><feGaussianBlur stdDeviation="1.4"/></filter>
  </defs>`;
  const defsXml = art;
  const inlets = DG.chans.map((c) => {
    const e = c.P[c.P.length - 1];
    return `<path d="${chanShape(c, 0, 0, c.mouth ? 30 : 0)}"/>` +
      `<circle cx="${c.P[0][0]}" cy="${c.P[0][1]}" r="${c.w / 2}"/>` +
      (c.mouth ? "" : `<circle cx="${e[0]}" cy="${e[1]}" r="${(c.w * 0.85) / 2}"/>`);
  }).join("");
  const inletArt = defsXml + `<defs><mask id="mabove" maskUnits="userSpaceOnUse" x="${X0}" y="${top - 400}" width="${X1 - X0}" height="${Y1 - top + 600}">` +
    `<path d="${line(0)}L${X1} ${top - 400}L${X0} ${top - 400}Z" fill="#fff"/></mask></defs>` +
    `<g filter="url(#fsea)"><g opacity="${C.alpha}" fill="url(#sg)" mask="url(#mabove)"><g mask="url(#minlet)">${inlets}</g></g></g>`;
  art += `<g filter="url(#fsea)"><g opacity="${C.alpha}" fill="url(#sg)"><path d="${water}"/></g>` +
    `<path d="${line(1)}" fill="none" stroke="${C.mid}" stroke-opacity="${C.rim}" stroke-width="5" mask="url(#mwin)"/></g>`;
  art += `<g filter="url(#fpool)">`;
  for (let i = 0; i < 8; i++)
    art += `<ellipse cx="${r(X0, X1)}" cy="${r(C.coastY + 80, Y1 - 100)}" rx="${r(180, 420)}" ry="${r(22, 55)}" ` +
      `fill="${SR() < 0.6 ? C.deep : C.shallow}" fill-opacity="${(C.pools * r(0.6, 1.2)).toFixed(3)}"/>`;
  art += `</g><g filter="url(#fstreak)" stroke-linecap="round" fill="none">`;
  for (let i = 0; i < C.streaks; i++) {
    const x = r(X0, X1 - 120), y = r(C.coastY + 40, Y1 - 60), len = r(60, 380), dark = SR() < 0.5;
    const t = r(1.5, 6), bow = r(-4, 4), f = (n) => n.toFixed(1);
    art += `<path d="M${f(x)} ${f(y)}Q${f(x + len * r(0.35, 0.65))} ${f(y + bow - t)} ${f(x + len)} ${f(y + r(-2, 2))}` +
      `Q${f(x + len * r(0.35, 0.65))} ${f(y + bow + t)} ${f(x)} ${f(y)}Z" stroke="none" ` +
      `fill="${dark ? C.deep : PAPER}" fill-opacity="${(C.streakA * r(0.35, 1)).toFixed(3)}"/>`;
  }
  art += `<g mask="url(#mwin)">`;
  for (let k = 0; k < C.foam; k++) {
    let dash = []; for (let i = 0; i < 40; i++) dash.push(r(20, 130).toFixed(0), r(8, 45).toFixed(0));
    art += `<path d="${line(10 + k * 15 + r(0, 6), 1.5)}" stroke="${PAPER}" stroke-width="${Math.max(0.8, 2.4 - k * 0.45)}" ` +
      `stroke-dasharray="${dash.join(" ")}" stroke-dashoffset="${r(0, 300).toFixed(0)}" stroke-opacity="${(C.foamA * (1 - k * 0.22)).toFixed(3)}"/>`;
  }
  art += `</g>`;
  for (let i = 0; i < C.glints; i++) {
    const x = C.glintX + gauss() * 260, y = C.coastY + 50 + Math.abs(gauss()) * 420, len = r(5, 18);
    art += `<path d="M${x.toFixed(1)} ${y.toFixed(1)}h${len.toFixed(1)}" stroke="${PAPER}" stroke-width="${r(1.2, 2.6).toFixed(1)}" stroke-opacity="${(C.glintA * r(0.5, 1)).toFixed(3)}"/>`;
  }
  art += `</g>`;
  const w = X1 - X0, h = Y1 - top;
  seaSprite = bakeLarge(sprite({}), X0, top, w, h, [], art, C.res);
  reveal(seaSprite, brushPrims(seaStrokes(X0, X1, Y1, coast), C.brush.soft), 0.2);
  // the inlets: the sea reaching up into the channels, uncovered with them
  const iy = top - 160;
  inletSprite = bakeLarge(sprite({}), X0, iy, w, h + 160, [], inletArt, C.res);
  reveal(inletSprite, channelPrims((c) => c.w * 1.9 + 30 + 3 * C.brushSoft), 0.25);
}
function seaStrokes(X0, X1, Y1, coast) {
  const B = SEA.brush, BR = rng(B.seed), r = (a, b) => a + (b - a) * BR();
  const mx = DG.mouths.reduce((a, m) => a + m.x, 0) / DG.mouths.length;
  const t0 = Math.min(...DG.mouths.map((m) => m.c.t1)) + B.offset;
  const step = B.width * (1 - B.overlap), maxLen = Math.max(mx - X0, X1 - mx) + 100;
  const tilt = Math.tan((B.tilt * Math.PI) / 180), strokes = [];
  for (let i = 0, o = B.width * 0.35; coast(mx) + o - B.width / 2 < Y1; i++, o += step) {
    const sx = mx + r(-30, 30);
    for (const dir of [-1, 1]) {
      const ph = r(0, 6), fr = r(0.006, 0.012), end = dir < 0 ? X0 - 100 : X1 + 100, P = [];
      for (let x = sx - dir * 30; dir < 0 ? x >= end : x <= end; x += 20 * dir)
        P.push([x, coast(x) + o + B.wander * Math.sin(x * fr + ph) + Math.abs(x - mx) * tilt]);
      const len = Math.abs(end - sx) + 30;
      strokes.push({ P, w: B.width, ts: t0 + i * B.rowDelay + r(0, B.jitter), dur: (B.dur * len * r(0.8, 1.2)) / maxLen });
    }
  }
  return strokes;
}
buildSea();
buildDelta();

/* ---------- clouds: the frame the loop passes through ---------- */
const MIST = {
  rows: 2, overlap: 0.35, soft: 31, farSoft: 31, angle: -10, angleJit: 15, zigzag: true, bow: 0.2, wander: 20, seed: 11,
  gather: 88, spread: 91, gatherDur: 3, stagger: 0.3,
  thin: 1, thinDur: 6.5, rise: 70, turn: 7,
};
const cloudFilter = document.getElementById("f-cloud");
{
  const tx = SEAM.texture;
  cloudFilter.querySelector("#cl-density").setAttribute("values", `0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  ${(2.2 * tx).toFixed(3)} 0 0 0 ${(1 - 1.1 * tx).toFixed(3)}`);
  cloudFilter.querySelector("#cl-edge").setAttribute("scale", (30 + 60 * tx).toFixed(0));
}
let CR = rng(23);
const cr = (a, b) => a + (b - a) * CR();
function blobR(cx, cy, rx, ry, n, jit) {
  const p = [], ph = CR() * 6.283;
  for (let i = 0; i < n; i++) {
    const a = ph + (i / n) * 6.283, k = 1 + (CR() * 2 - 1) * jit;
    p.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]);
  }
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], f = (v) => v[0].toFixed(1) + " " + v[1].toFixed(1);
  let d = "M" + f(mid(p[0], p[1]));
  for (let i = 1; i <= n; i++) { const a = p[i % n], b = p[(i + 1) % n]; d += `Q${f(a)} ${f(mid(a, b))}`; }
  return d + "Z";
}
function cloudPuff(x, y, rx, ry, row) {
  const pad = 80, w = rx * 2.5 + pad * 2, h = ry * 3 + pad * 2;
  const b = box(x - w / 2, y - h / 2, w, h);
  const g = group(b, "f-cloud"), A = Math.min(0.9, 0.3 * SEAM.thick);
  const body = ["#c9c2dc", "#cfd6e4", "#dfeef5", "#b8bcc6"][Math.floor(cr(0, 4))];
  el("path", { d: blobR(x, y + ry * 0.2, rx, ry * 0.55, 12, 0.2), fill: body, "fill-opacity": A }, g);
  const n = 3 + Math.floor(cr(0, 2));
  for (let j = 0; j < n; j++) {
    const lx = x - rx * 0.7 + ((j + 0.5) / n) * rx * 1.4 + cr(-0.1, 0.1) * rx, lr = rx * cr(0.28, 0.42);
    el("path", { d: blobR(lx, y - ry * cr(0.05, 0.4), lr, Math.min(lr, ry * 0.75), 10, 0.25), fill: body, "fill-opacity": A * 0.8 }, g);
  }
  el("path", { d: blobR(x, y + ry * 0.5, rx * 0.85, ry * 0.3, 10, 0.2), fill: "#9ea3bd", "fill-opacity": A * (row ? 0.75 : 0.6) }, g);
  const s = bakeBox(sprite({ node: new Paint.Node() }), b, ["f-cloud"], 0.5);
  return { w: { s, b, o: { soft: true } }, row, rot: cr(-7, 7) * calm };
}
let MISTS = [], cloudView = null;
function makeClouds() {
  // a rebuild (the screen changed shape): drop the old clouds and free their
  // textures now, instead of leaving that to the garbage collector
  MISTS.forEach(({ w: { s } }) => {
    const i = LY.mist.indexOf(s); if (i >= 0) LY.mist.splice(i, 1);
    s.gone = true; // a bake still under way must not give it a texture
    Paint.free(s.tex); if (s.tm) Paint.free(s.tm.tex);
    s.tex = s.tm = null;
  });
  MISTS = []; CR = rng(23);
  const V = (cloudView = mistView()), n = Math.max(1, Math.round(SEAM.puffs));
  for (const row of [0, 1]) {
    const bot = row ? SEAM.band2 : SEAM.band1, topF = row ? SEAM.band1 * 0.6 : -0.05;
    const ry = (V.h * (bot - topF)) / 2.2, cy = V.top + V.h * (topF + bot) / 2 - ry * 0.15;
    const rx = (V.w / n) * 0.75;
    for (let i = 0; i < n; i++) {
      const x = V.left + ((i + 0.5 + (row ? 0.5 : 0) + cr(-0.2, 0.2)) / n) * V.w;
      MISTS.push(cloudPuff(x, cy + cr(-0.15, 0.15) * ry, rx * cr(0.9, 1.25), ry * cr(0.85, 1.1), row));
    }
  }
  MISTS.forEach(({ w }) => LY.mist.push(w.s));
}
makeClouds();
for (let i = 0; i < 156; i++) R(); // the six old mist washes drew 156 numbers: keep later shapes (the suns) as they were
let mistTweens = [], mistWashN = -1;
// across the seam (100 = 0) a cloud is fully painted until it thins
const seamTime = (t) => (t < 50 ? t + 100 : t);
function buildMist() {
  mistTweens.forEach((t) => tl.remove(t)); mistTweens = [];
  // the brush strokes are seeded by a running count: start from the same
  // count on every rebuild, so the same screen always gets the same clouds
  if (mistWashN < 0) mistWashN = washN; else washN = mistWashN;
  const before = new Set(tl.getChildren(false, true, true)), M = MIST;
  let k = [0, 0];
  MISTS.forEach((m, i) => {
    const { w, rot, row } = m, s = w.s;
    const rest = { alpha: 1, scale: 1, x: 0, y: 0, rotation: 0 };
    const p = (m.p = { ...rest });
    const j = k[row]++, tg = (row ? M.spread : M.gather) + j * M.stagger, tt = M.thin + i * M.stagger * 0.5;
    tl.fromTo(p, rest, { alpha: 0, y: -M.rise * calm, rotation: (rot * M.turn) / 7, duration: M.thinDur, ease: "sine.inOut" }, tt);
    tl.fromTo(p, { alpha: 1, scale: 1, x: 0, y: 0, rotation: 0 }, { ...rest, duration: 0.01, immediateRender: false }, tg);
    reveal(s, brushPrims(washStrokes(w, tg, tg + M.gatherDur, M), M.soft), 0.15, seamTime);
  });
  mistTweens = tl.getChildren(false, true, true).filter((t) => !before.has(t));
}
buildMist();
updaters.push(() => MISTS.forEach(({ w: { s }, p }) => {
  s.alpha = p.alpha;
  s.node.set(p.x, p.y, p.rotation, p.scale, s.x + s.w / 2, s.y + s.h / 2);
}));
let cloudTimer;
window.addEventListener("resize", () => {
  clearTimeout(cloudTimer);
  cloudTimer = setTimeout(() => {
    const V = mistView(), o = cloudView;
    if (Math.abs(V.w / o.w - 1) < 0.12 && Math.abs(V.h / o.h - 1) < 0.12) return;
    makeClouds(); buildMist();
    const p = tl.progress(); tl.progress(0, true).progress(p, true);
    dirty = true;
  }, 300);
});

/* ---------- small painted things: shared helpers ---------- */
// wash parts (filter f-small) go into one SVG atlas; ink parts are drawn with
// a 2D canvas, each with a time map that draws its lines on
const smallCells = [];
function smallWash(nodes, node, pad = 4) {
  const b = bboxOf(nodes, pad), s = sprite({ node });
  const inner = `<g filter="url(#f-small)"><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="none"/>` +
    [].concat(nodes).map(xmlOf).join("") + "</g>";
  smallCells.push({ s, ...b, inner, res: 3 });
  return s;
}
// ink lines drawn on: lines [[node, t0, dur]], plus fades [[x, y, r, t, dur]]
function inkPart(lines, node, fades = []) {
  const nodes = lines.map((l) => l[0]);
  const s = bake2D(sprite({ node }), nodes, 3, 3);
  reveal(s, [...lines.flatMap(([n, t, d]) => inkOn(n, t, d)), ...fades.map((f) => fadeDisc(...f))], 2);
  return s;
}

/* ---------- animals drinking (tuned in experiment 11) ---------- */
const DEER = { where: 44.25, side: 1, gap: 3, apart: 55, size: 44, wash: 0.75, ink: 1.1, appear: -1.25, period: 8, dip: 0.9, tilt: 78 };
const yAtTime = (T) => { let best = 1450; for (let y = 1450; y <= 2750; y += 2) if (Math.abs(pOfY(y) - T) < Math.abs(pOfY(best) - T)) best = y; return best; };
{
  const D = DEER, S = D.size, y0 = yAtTime(D.where), dir = -D.side;
  const poses = [];
  [0, 1].forEach((i) => {
    const fy = y0 + i * 14, fx = riverX(fy) + D.side * (widthAt(fy) / 2 + D.gap + i * D.apart);
    const T = (x, y) => [fx + dir * S * (x - 0.5), fy + S * y];
    const path = (str) => str.replace(/(-?[\d.]+) (-?[\d.]+)/g, (m, x, y) => T(+x, +y).map((v) => v.toFixed(1)).join(" "));
    const tan = i ? "#a8794a" : "#b0814f", dark = "#7a5634", inkC = "#4a3626";
    const iw = { fill: "none", stroke: inkC, "stroke-width": D.ink, "stroke-linecap": "round", "stroke-linejoin": "round" };
    const legs = ["M-0.36 -0.52 L-0.38 -0.25 L-0.33 0", "M-0.27 -0.5 L-0.24 -0.26 L-0.26 0", "M0.28 -0.5 L0.3 -0.25 L0.34 0", "M0.36 -0.52 L0.42 -0.26 L0.47 0"];
    const bodyW = [
      ...legs.map((d) => el("path", { d: path(d), fill: "none", stroke: tan, "stroke-width": S * 0.06, "stroke-linecap": "round" })),
      el("path", { d: path("M-0.47 -0.62 C-0.47 -0.79 -0.2 -0.81 0.1 -0.79 C0.3 -0.78 0.44 -0.73 0.45 -0.62 C0.46 -0.5 0.3 -0.46 0.1 -0.47 C-0.15 -0.47 -0.41 -0.45 -0.47 -0.56 Z"), fill: tan }),
      el("path", { d: path("M-0.43 -0.7 C-0.2 -0.8 0.2 -0.8 0.41 -0.7 C0.2 -0.73 -0.2 -0.73 -0.43 -0.66 Z"), fill: dark, "fill-opacity": 0.55 }),
    ];
    // head and neck turn about the shoulder; the head tilts at the top of the neck
    const [px, py] = T(0.36, -0.7), [hx, hy] = T(0.47, -1.16);
    const head = new Paint.Node(), headIn = new Paint.Node(head);
    const neckW = el("path", { d: path("M0.36 -0.7 L0.47 -1.16"), fill: "none", stroke: tan, "stroke-width": S * 0.12, "stroke-linecap": "round" });
    const headW = el("path", { d: path("M0.43 -1.2 C0.48 -1.25 0.59 -1.2 0.67 -1.11 C0.69 -1.07 0.65 -1.05 0.6 -1.07 C0.53 -1.08 0.45 -1.1 0.43 -1.15 Z"), fill: tan });
    const lines = [el("path", { ...iw, d: path("M-0.47 -0.6 C-0.45 -0.78 -0.2 -0.8 0.1 -0.79 C0.28 -0.78 0.36 -0.74 0.4 -0.7") }),
      el("path", { ...iw, "stroke-opacity": 0.6, d: path("M-0.3 -0.47 C-0.1 -0.45 0.1 -0.46 0.3 -0.49") }),
      ...legs.map((d) => el("path", { ...iw, "stroke-width": D.ink * 0.8, d: path(d) })),
      el("path", { ...iw, d: path("M-0.46 -0.7 C-0.52 -0.68 -0.53 -0.62 -0.51 -0.58") })];
    const ears = el("path", { ...iw, d: path("M0.46 -1.19 L0.41 -1.3 M0.5 -1.21 L0.5 -1.32") });
    const throat = el("path", { ...iw, "stroke-opacity": 0.7, d: path("M0.44 -0.8 L0.5 -1.05") });
    const [ex, ey] = T(0.56, -1.14), er = Math.max(0.8, S * 0.018);
    const eye = el("circle", { cx: ex, cy: ey, r: er, fill: inkC });
    const t0 = pOfY(fy) + D.appear + i * 0.6, at = (j) => [t0 + 0.8 + j * 0.12, 1.2];
    // the wash fades in as one group (its parts overlap); then the ink draws on
    const washG = { items: [smallWash(bodyW, null), smallWash(neckW, head), smallWash(headW, headIn)], alpha: 0 };
    tl.fromTo(washG, { alpha: 0 }, { alpha: D.wash, duration: 1.6, ease: "sine.inOut" }, t0);
    const earsEye = bake2D(sprite({ node: headIn }), [ears, eye], 3, 3);
    reveal(earsEye, [...inkOn(ears, ...at(7)), fadeDisc(ex, ey, er + 1.5, t0 + 2, 0.5)], 2);
    LY.details.push(washG, earsEye, inkPart([[throat, ...at(8)]], head), inkPart(lines.map((l, j) => [l, ...at(j)]), null));
    poses.push({ head, headIn, px, py, hx, hy, i });
  });
  // one drinks, the other watches; driven by the timeline so it stays seekable
  const t0 = pOfY(y0) + D.appear, t1 = t0 + 30;
  updaters.push((T) => {
    const t = clamp(t0, t1, T);
    for (const { head, headIn, px, py, hx, hy, i } of poses) {
      const s = Math.sin((2 * Math.PI * (t - t0)) / D.period + i * Math.PI - Math.PI / 2);
      const k = Math.min(1, Math.max(0, 0.5 + 0.9 * s)), e = k * k * (3 - 2 * k);
      head.set(0, 0, dir * 140 * e * D.dip, 1, px, py);
      headIn.set(0, 0, -dir * D.tilt * e * D.dip, 1, hx, hy);
    }
  });
}

/* ---------- a village with a water wheel (tuned in experiment 12) ---------- */
const VIL = { where: 49, side: -1, gap: 9, houses: 5, size: 35, spread: 0.95, field: 1, wash: 0.8, ink: 0.95, wheel: 17, speed: 40, appear: -3, stagger: 0.5 };
{
  const V = VIL, sd = V.side, S = V.size, VR = rng(61), r = (a, b) => a + (b - a) * VR();
  const y0 = yAtTime(V.where), edge = riverX(y0) + sd * widthAt(y0) / 2;
  const inkC = "#4a3626";
  const iw = { fill: "none", stroke: inkC, "stroke-width": V.ink, "stroke-linecap": "round", "stroke-linejoin": "round" };
  const P = (pts) => "M" + pts.map((p) => p[0].toFixed(1) + " " + p[1].toFixed(1)).join("L");
  const wob = (p, k = 0.6) => [p[0] + r(-k, k), p[1] + r(-k, k)];
  let t = pOfY(y0) + V.appear;
  const paint = (washNodes, inks, node = null) => {
    const ws = smallWash(washNodes, node);
    ws.alpha = 0;
    tl.fromTo(ws, { alpha: 0 }, { alpha: V.wash, duration: 1.4, ease: "sine.inOut" }, t);
    LY.details.push(ws, inkPart(inks.map((l, j) => [l, t + 0.7 + j * 0.1, 1]), node));
    t += V.stagger;
  };
  const house = (x, y, w, wallC, roofC, mill) => {
    const h = w * (mill ? 0.75 : 0.6), rh = w * 0.5, o = w * 0.12;
    const wall = [[x - w / 2, y], [x - w / 2, y - h], [x + w / 2, y - h], [x + w / 2, y]].map((p) => wob(p));
    const roof = [[x - w / 2 - o, y - h], [x + r(-0.1, 0.1) * w, y - h - rh], [x + w / 2 + o, y - h]].map((p) => wob(p));
    const washN = [el("path", { d: P(wall) + "Z", fill: wallC }), el("path", { d: P(roof) + "Z", fill: roofC })];
    const dw = w * 0.18, dx = x + r(-0.25, 0.1) * w;
    const lines = [el("path", { ...iw, d: P(roof) }), el("path", { ...iw, d: P([wall[1], wall[0], wall[3], wall[2]]) }),
      el("path", { ...iw, "stroke-width": V.ink * 0.8, d: P([[dx - dw / 2, y], [dx - dw / 2, y - h * 0.55], [dx + dw / 2, y - h * 0.55], [dx + dw / 2, y]]) })];
    if (w > 18) { const wx = x + w * 0.25 * (dx < x ? 1 : -1), wy = y - h * 0.6, ws = w * 0.11;
      lines.push(el("path", { ...iw, "stroke-width": V.ink * 0.7, d: P([[wx - ws, wy - ws], [wx + ws, wy - ws], [wx + ws, wy + ws], [wx - ws, wy + ws]]) + "Z" })); }
    paint(washN, lines);
  };
  const mx = edge + sd * (V.gap + S * 0.75);
  const Rw = V.wheel, wx = edge - sd * Rw * 0.15, wy = y0 - Rw * 0.55;
  house(mx, y0, S * 1.3, "#e6d3ad", "#8a4a3a", true);
  const wheel = new Paint.Node();
  const ww = [el("circle", { cx: wx, cy: wy, r: Rw, fill: "none", stroke: "#a8794a", "stroke-width": Rw * 0.22 }),
    el("circle", { cx: wx, cy: wy, r: Rw * 0.2, fill: "#7a5634" })];
  const wl = [el("circle", { ...iw, cx: wx, cy: wy, r: Rw })];
  const sp = []; for (let j = 0; j < 8; j++) { const a = (j / 8) * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a);
    sp.push(`M${(wx + c * Rw * 0.2).toFixed(1)} ${(wy + s * Rw * 0.2).toFixed(1)}L${(wx + c * Rw * 1.18).toFixed(1)} ${(wy + s * Rw * 1.18).toFixed(1)}`); }
  wl.push(el("path", { ...iw, d: sp.join("") }));
  paint(ww, wl, wheel);
  const n = Math.max(0, Math.round(V.houses)), roofs = ["#a4553a", "#8a4a3a", "#9a6a4a", "#7f5a48"], walls = ["#e3cfa8", "#ead9b8", "#dcc49a"];
  for (let j = 0; j < n; j++) {
    const row = j % 2, k = Math.floor(j / 2);
    const hx = mx + sd * (S * 1.5 + k * S * 1.35 * V.spread + row * S * 0.6 * V.spread + r(-4, 4));
    const hy = y0 + (row ? 1 : -1) * S * 0.8 * V.spread + r(-6, 6);
    house(hx, hy, S * r(0.8, 1.05), walls[j % walls.length], roofs[j % roofs.length]);
  }
  if (V.field) {
    const fx = mx + sd * S * 1.2, fy = y0 + S * 2.2 * V.spread, fw = S * 4, fh = S * 1.5, sk = S * 0.5;
    const x0 = Math.min(fx, fx + sd * fw), corners = [[x0 + sk, fy], [x0 + fw + sk, fy], [x0 + fw, fy + fh], [x0, fy + fh]].map((p) => wob(p, 1.5));
    const fieldW = el("path", { d: P(corners) + "Z", fill: "#9bb36a" });
    const rows = []; for (let j = 1; j < 6; j++) { const f = j / 6;
      rows.push(el("path", { ...iw, "stroke-width": V.ink * 0.7, stroke: "#5a6b32", d: P([[x0 + sk * (1 - f) + 3, fy + f * fh], [x0 + fw + sk * (1 - f) - 3, fy + f * fh]]) })); }
    const ey = fy + fh * 0.5, near = sd < 0 ? x0 + fw + sk * 0.5 : x0 + sk * 0.5, rx = riverX(ey) + sd * widthAt(ey) / 2;
    const ditch = el("path", { fill: "none", stroke: "#3f7f8f", "stroke-width": V.ink * 1.6, "stroke-linecap": "round",
      d: `M${rx.toFixed(1)} ${ey.toFixed(1)}Q${((rx + near) / 2).toFixed(1)} ${(ey + 8).toFixed(1)} ${near.toFixed(1)} ${ey.toFixed(1)}` });
    paint([fieldW], [ditch, ...rows]);
  }
  // the wheel turns with the current
  const t0 = pOfY(y0) + V.appear, t1 = t0 + 40;
  updaters.push((T) => wheel.set(0, 0, (clamp(t0, t1, T) - t0) * V.speed * -sd, 1, wx, wy));
}

/* ---------- fish in the river and the sea (tuned in experiment 13) ---------- */
const FISH = {
  rWhere: 58.5, rN: 4, rSize: 13, rDrift: 15, rPeriod: 6.5, rAppear: -1,
  sX: 410, sY: 3910, sN: 7, sSize: 26, sSpeed: 6, sDir: 1, sAppear: 79.5,
  wiggle: 10, wash: 0.35, ink: 0.7,
};
{
  const F = FISH, FR = rng(71), r = (a, b) => a + (b - a) * FR();
  // one fish, nose along +x in its own frame, length 1
  const fish = (L, col) => {
    const sc = (d) => d.replace(/(-?[\d.]+) (-?[\d.]+)/g, (m, x, y) => (+x * L).toFixed(2) + " " + (+y * L).toFixed(2));
    const bodyW = el("path", { d: sc("M0.5 0 C0.36 -0.19 -0.08 -0.21 -0.3 -0.04 L-0.3 0.04 C-0.08 0.21 0.36 0.19 0.5 0 Z"), fill: col });
    const tailW = el("path", { d: sc("M-0.28 0 L-0.5 -0.17 L-0.44 0 L-0.5 0.17 Z"), fill: col });
    const iw = { fill: "none", stroke: "#f4fbff", "stroke-width": F.ink, "stroke-linecap": "round", "stroke-linejoin": "round" };
    const lines = [el("path", { ...iw, d: sc("M0.5 0 C0.36 -0.19 -0.08 -0.21 -0.3 -0.04 M0.5 0 C0.36 0.19 -0.08 0.21 -0.3 0.04") }),
      el("path", { ...iw, "stroke-opacity": 0.7, d: sc("M0.28 -0.12 C0.24 -0.04 0.24 0.04 0.28 0.12") }),
      el("path", { ...iw, d: sc("M-0.28 0 L-0.5 -0.17 L-0.44 0 L-0.5 0.17 Z") })];
    const eye = el("circle", { cx: (0.36 * L).toFixed(2), cy: (-0.03 * L).toFixed(2), r: Math.max(0.6, L * 0.035), fill: "#ffffff" });
    return { bodyW, tailW, lines, eye, ph: r(0, 6.28), L };
  };
  // a fish's sprites, painted in from t: the wash, then the ink, then the eye
  const show = (o, t) => {
    o.node = new Paint.Node(); o.tailNode = new Paint.Node(o.node);
    const g = { items: [smallWash(o.tailW, o.tailNode, 3), smallWash(o.bodyW, o.node, 3)], alpha: 0 };
    tl.fromTo(g, { alpha: 0 }, { alpha: F.wash, duration: 1.4, ease: "sine.inOut" }, t);
    const at = (j) => [t + 0.6 + j * 0.1, 0.9];
    const ex = +o.eye.getAttribute("cx"), ey = +o.eye.getAttribute("cy"), er = +o.eye.getAttribute("r");
    const body = bake2D(sprite({ node: o.node }), [o.lines[0], o.lines[1], o.eye], 3, 3);
    reveal(body, [...inkOn(o.lines[0], ...at(0)), ...inkOn(o.lines[1], ...at(1)), fadeDisc(ex, ey, er + 1.5, t + 1.2, 0.4)], 3);
    LY.light.push(g, inkPart([[o.lines[2], ...at(2)]], o.tailNode), body);
  };
  const wig = (o, t, k = 1) => o.tailNode.set(0, 0, F.wiggle * k * Math.sin(t * 9 + o.ph), 1, -0.28 * o.L, 0);
  const yR = yAtTime(F.rWhere), river = [];
  for (let i = 0; i < Math.round(F.rN); i++) {
    const y = yR + (i - (F.rN - 1) / 2) * F.rSize * 2.4 + r(-6, 6), w = widthAt(y);
    const o = fish(F.rSize * r(0.8, 1.15), ["#9fc4d0", "#b7d3db", "#8fb3c4"][i % 3]);
    o.y = y; o.off = r(-0.22, 0.22) * w; show(o, pOfY(y) + F.rAppear + i * 0.3); river.push(o);
  }
  const shoal = [];
  for (let i = 0; i < Math.round(F.sN); i++) {
    const o = fish(F.sSize * r(0.75, 1.15), ["#a9d2e6", "#cfe8f2", "#b9dbe8"][i % 3]);
    o.x0 = F.sX + r(-1, 1) * F.sSize * 3.5; o.y0 = F.sY + r(-1, 1) * F.sSize * 1.6; show(o, F.sAppear + i * 0.25); shoal.push(o);
  }
  const t0 = Math.min(pOfY(yR) + F.rAppear, F.sAppear) - 1, t1 = 96;
  updaters.push((T) => {
    const t = clamp(t0, t1, T);
    river.forEach((o) => {
      const s = F.rDrift * Math.sin((2 * Math.PI * t) / F.rPeriod + o.ph), y = o.y + s;
      const x = riverX(y) + o.off, dx = riverX(y - 4) - riverX(y + 4), ang = (Math.atan2(-8, dx) * 180) / Math.PI;
      o.node.set(x, y, ang); wig(o, t);
    });
    shoal.forEach((o) => {
      const x = o.x0 + F.sDir * F.sSpeed * (t - F.sAppear), y = o.y0 + 4 * Math.sin(t * 1.3 + o.ph);
      o.node.set(x, y, 0, F.sDir < 0 ? -1 : 1, 0, 0, 1); wig(o, t, 0.7);
    });
  });
}

/* ---------- birds (tuned in experiment 14) ---------- */
const BIRD = {
  hWhere: 71.25, hSide: -1, hGap: 22, hSize: 75, hAppear: -9.5, hPeriod: 11.25, hStrike: 70,
  gN: 6, gX: 420, gY: 3540, gSpread: 1, gSize: 20, gSpeed: 8, gDir: -1, gFlap: 3, gAppear: 80,
  wash: 0.75, ink: 1,
};
const GULL_FRAMES = 24;
{
  const B = BIRD, BR = rng(81), r = (a, b) => a + (b - a) * BR(), inkC = "#3a3f46";
  const iw = { fill: "none", stroke: inkC, "stroke-width": B.ink, "stroke-linecap": "round", "stroke-linejoin": "round" };
  // the heron, facing the river; local frame: height 1, feet at 0, beak toward +x
  let y0 = RY0; for (let y = RY0; y <= RY1; y += 2) if (Math.abs(pOfY(y) - B.hWhere) < Math.abs(pOfY(y0) - B.hWhere)) y0 = y;
  const H = B.hSize, dir = -B.hSide;
  const fx = riverX(y0) + B.hSide * (widthAt(y0) / 2 + B.hGap);
  const T = (x, y) => [fx + dir * H * x, y0 + H * y];
  const path = (str) => str.replace(/(-?[\d.]+) (-?[\d.]+)/g, (m, x, y) => T(+x, +y).map((v) => v.toFixed(1)).join(" "));
  const grey = "#8e9aa6", dark = "#5f6b78";
  const bodyW = [el("path", { d: path("M-0.3 -0.5 C-0.2 -0.66 0.1 -0.7 0.2 -0.6 C0.24 -0.54 0.12 -0.46 -0.05 -0.46 C-0.18 -0.46 -0.26 -0.44 -0.3 -0.5 Z"), fill: grey }),
    el("path", { d: path("M-0.28 -0.52 C-0.15 -0.64 0.05 -0.66 0.14 -0.6 C0.02 -0.58 -0.15 -0.54 -0.33 -0.46 Z"), fill: dark, "fill-opacity": 0.7 })];
  const [px, py] = T(0.14, -0.6), neck = new Paint.Node();
  const neckW = [el("path", { d: path("M0.14 -0.6 C0.26 -0.72 0.06 -0.82 0.14 -0.94"), fill: "none", stroke: grey, "stroke-width": H * 0.06, "stroke-linecap": "round" }),
    el("path", { d: path("M0.09 -0.95 C0.11 -1 0.19 -1 0.22 -0.96 C0.2 -0.93 0.13 -0.92 0.09 -0.95 Z"), fill: grey })];
  const lines = [
    el("path", { ...iw, d: path("M-0.3 -0.5 C-0.2 -0.66 0.1 -0.7 0.2 -0.6") }),
    el("path", { ...iw, "stroke-opacity": 0.6, d: path("M-0.25 -0.47 C-0.1 -0.45 0.05 -0.46 0.16 -0.52") }),
    el("path", { ...iw, "stroke-width": B.ink * 0.8, d: path("M0 -0.47 L-0.01 -0.22 L0.02 0 M0.05 -0.47 L0.07 -0.22 L0.06 0") }),
    el("path", { ...iw, "stroke-width": B.ink * 0.8, d: path("M-0.3 -0.5 L-0.4 -0.46") }),
    el("path", { ...iw, d: path("M0.17 -0.6 C0.29 -0.72 0.09 -0.82 0.17 -0.94 M0.22 -0.96 L0.42 -0.93 L0.21 -0.93") }),
    el("path", { ...iw, "stroke-width": B.ink * 0.8, d: path("M0.12 -0.98 L0.02 -1.0") }),
  ];
  const [ex, ey] = T(0.17, -0.965), er = Math.max(0.7, H * 0.014);
  const eye = el("circle", { cx: ex, cy: ey, r: er, fill: inkC });
  const rings = el("path", { ...iw, stroke: "#5a7f8f", "stroke-opacity": 0.7, "stroke-width": B.ink * 0.8,
    d: path("M-0.14 0.01 C-0.1 0.04 0.18 0.04 0.22 0.01 M-0.22 0.04 C-0.16 0.08 0.26 0.08 0.3 0.04") });
  const tH = pOfY(y0) + B.hAppear, at = (j) => [tH + 0.7 + j * 0.12, 1.1];
  const washG = { items: [smallWash(bodyW, null), smallWash(neckW, neck)], alpha: 0 };
  tl.fromTo(washG, { alpha: 0 }, { alpha: B.wash, duration: 1.6, ease: "sine.inOut" }, tH);
  const neckInk = bake2D(sprite({ node: neck }), [lines[4], lines[5], eye], 3, 3);
  reveal(neckInk, [...inkOn(lines[4], ...at(4)), ...inkOn(lines[5], ...at(5)), fadeDisc(ex, ey, er + 1.5, tH + 1.6, 0.4)], 2);
  LY.details.push(washG, neckInk, inkPart([...lines.slice(0, 4).map((l, j) => [l, ...at(j)]), [rings, ...at(6)]], null));
  updaters.push((Tm) => { // still, then a quick strike down and back, once per period
    const t = clamp(tH, tH + 30, Tm);
    const u = (((t - tH) / B.hPeriod) % 1 + 1) % 1, k = u > 0.8 ? Math.sin(((u - 0.8) / 0.2) * Math.PI) : 0;
    neck.set(0, 0, dir * B.hStrike * k, 1, px, py);
  });

  // gulls over the sea: two curved wings that flap slowly while they glide.
  // The wing shape depends only on the flap phase, so each gull's flap is
  // baked into frames and the right frame is picked each frame.
  const gulls = [];
  for (let i = 0; i < Math.round(B.gN); i++) {
    const s = B.gSize * r(0.7, 1.2);
    const o = { s, x0: B.gX + r(-1, 1) * 220 * B.gSpread, y0: B.gY + r(-1, 1) * 70 * B.gSpread, ph: r(0, 6.28), v: r(0.8, 1.2) };
    o.node = new Paint.Node();
    o.frames = [];
    for (let f = 0; f < GULL_FRAMES; f++) {
      const k = -1 + (2 * f) / (GULL_FRAMES - 1), up = s * (0.35 + 0.3 * k), tip = s * (0.05 - 0.25 * k);
      const d = `M${-s} ${tip}Q${-s * 0.45} ${-up} 0 0Q${s * 0.45} ${-up} ${s} ${tip}`;
      const wd = d + `Q${s * 0.45} ${-up * 0.4} 0 ${s * 0.08}Q${-s * 0.45} ${-up * 0.4} ${-s} ${tip}Z`;
      const fs = sprite({ node: o.node });
      const x = -s - 4, y = -s * 0.7 - 4, w = 2 * s + 8, h = s * 1.05 + 8;
      smallCells.push({ s: fs, x, y, w, h, res: 3,
        inner: `<path d="${wd}" fill="#c4ccd4" fill-opacity="${B.wash}" filter="url(#f-small)"/>` +
          `<path d="${d}" fill="none" stroke="${inkC}" stroke-width="${B.ink}" stroke-linecap="round" stroke-linejoin="round"/>` });
      o.frames.push(fs);
    }
    o.sp = sprite({ node: o.node, alpha: 0 });
    tl.fromTo(o.sp, { alpha: 0 }, { alpha: 1, duration: 1.5 }, B.gAppear + i * 0.4);
    LY.details.push(o.sp);
    gulls.push(o);
  }
  updaters.push((T) => {
    const t = clamp(B.gAppear, 99, T) - B.gAppear;
    for (const o of gulls) {
      if (o.sp.alpha <= 0) continue;
      const x = o.x0 + B.gDir * B.gSpeed * o.v * t, y = o.y0 + 6 * Math.sin(t * 0.9 + o.ph);
      const k = Math.sin(t * B.gFlap + o.ph), f = o.frames[Math.round(((k + 1) / 2) * (GULL_FRAMES - 1))];
      Object.assign(o.sp, { tex: f.tex, x: f.x, y: f.y, w: f.w, h: f.h, u0: f.u0, v0: f.v0, u1: f.u1, v1: f.v1 });
      o.node.set(x, y);
    }
  });
}

/* ---------- trees and flowers grow along the stream (tuned in experiment 15) ---------- */
const PLANT = {
  from: 18, to: 30,
  trees: 10, tSize: 55, tNear: 45, tFar: 170,
  flowers: 50, fSize: 20, clump: 5, fNear: 14, fFar: 90,
  appear: -4, grow: 3, sway: 3, wobble: 1.5, wash: 0.8, ink: 0.9,
};
{
  const Pl = PLANT, PR = rng(91), r = (a, b) => a + (b - a) * PR(), pickR = (a) => a[Math.floor(PR() * a.length)];
  const yAt = (T) => { let b = RY0; for (let y = RY0; y <= RY1; y += 2) if (Math.abs(pOfY(y) - T) < Math.abs(pOfY(b) - T)) b = y; return b; };
  const yA = yAt(Pl.from), yB = yAt(Pl.to);
  const items = [], cells = [];
  const iw = (c, w) => ({ fill: "none", stroke: c, "stroke-width": w, "stroke-linecap": "round", "stroke-linejoin": "round" });
  const spot = (near, far) => {
    const y = r(yA, yB), side = PR() < 0.5 ? -1 : 1;
    return { x: riverX(y) + side * (widthAt(y) / 2 + r(near, far)), y };
  };
  const tr = [];
  for (let i = 0; i < Math.round(Pl.trees); i++) tr.push({ ...spot(Pl.tNear, Pl.tFar), s: Pl.tSize * r(0.6, 1.15) });
  const fl = [];
  let c0 = null, col = null;
  for (let i = 0; i < Math.round(Pl.flowers); i++) {
    if (i % Math.max(1, Math.round(Pl.clump)) === 0) { c0 = spot(Pl.fNear, Pl.fFar); col = pickR(["#4a6fb5", "#e2b93b", "#d98aa8", "#a58ac9"]); }
    const c = PR() < 0.8 ? col : pickR(["#4a6fb5", "#e2b93b", "#d98aa8", "#a58ac9"]);
    fl.push({ x: c0.x + r(-1, 1) * Pl.fSize * 0.9, y: c0.y + r(-1, 1) * Pl.fSize * 0.5, s: Pl.fSize * r(0.7, 1.25), c });
  }
  // a part drawn in the plant's unit frame, baked at its full size with a slightly wobbly edge
  const part = (nodes, [x0, y0, x1, y1], s, node) => {
    const sp = sprite({ node });
    // drawn at world scale (so the wobble is in world px), used in the unit frame
    cells.push({ s: sp, x: x0 * s, y: y0 * s, w: (x1 - x0) * s, h: (y1 - y0) * s, res: 2, rect: [x0, y0, x1 - x0, y1 - y0],
      inner: `<g filter="url(#w)"><g transform="scale(${s})">${[].concat(nodes).map(xmlOf).join("")}</g></g>` });
    return sp;
  };
  const stemCells = [];
  [...tr.map((o) => ({ ...o, kind: "tree" })), ...fl.map((o) => ({ ...o, kind: "flower" }))].sort((a, c) => a.y - c.y).forEach((o) => {
    const root = new Paint.Node(), parts = [];
    // ink widths are in world units (non-scaling in the DOM version): divide by the plant's size
    const k = 1 / o.s, list = [];
    if (o.kind === "tree") {
      const body = [el("path", { d: "M0 0 L0 -0.5", fill: "none", stroke: "#7a5634", "stroke-width": 0.06, opacity: Pl.wash }),
        el("path", { d: "M0 0 L0 -0.45", ...iw("#3f2f22", Pl.ink * k) })];
      const bs = sprite({ node: root });
      stemCells.push({ s: bs, nodes: body, pad: 0.05, res: o.s * 2.5 });
      list.push(bs);
      const col = pickR(["#4d6b3a", "#3f5a3c", "#57764a"]);
      [[0.27, -0.25, -0.62], [0.21, -0.5, -0.85], [0.14, -0.74, -1.04]].forEach(([w, yb, ya]) => {
        const d = `M${-w} ${yb} L0 ${ya} L${w} ${yb} Q0 ${yb + 0.05} ${-w} ${yb} Z`;
        const nd = new Paint.Node(root);
        list.push(part([el("path", { d, fill: col, opacity: Pl.wash }),
          el("path", { d: `M${-w} ${yb} L0 ${ya} L${w} ${yb}`, fill: "none", stroke: "#2f3b2a", "stroke-width": Pl.ink * k, "stroke-linecap": "round", "stroke-linejoin": "round" })],
          [-w - 0.06, ya - 0.06, w + 0.06, yb + 0.1], o.s, nd));
        parts.push({ node: nd, y: yb });
      });
    } else {
      const bend = r(-0.15, 0.15);
      const body = [el("path", { d: `M0 0 Q${bend} -0.5 0 -0.85`, ...iw("#4d6b3a", Pl.ink * 0.9 * k) }),
        el("path", { d: `M0 -0.3 Q${bend > 0 ? -0.2 : 0.2} -0.4 ${bend > 0 ? -0.22 : 0.22} -0.32`, ...iw("#4d6b3a", Pl.ink * 0.8 * k) })];
      const bs = sprite({ node: root });
      stemCells.push({ s: bs, nodes: body, pad: 0.05, res: o.s * 2.5 });
      list.push(bs);
      const head = [];
      for (let q = 0; q < 5; q++) { const a = (q / 5) * 6.283 + r(0, 0.5);
        head.push(el("circle", { cx: (Math.cos(a) * 0.13).toFixed(3), cy: (-0.88 + Math.sin(a) * 0.13).toFixed(3), r: 0.1, fill: o.c, opacity: Pl.wash })); }
      head.push(el("circle", { cx: 0, cy: -0.88, r: 0.06, fill: "#f0d36a" }));
      const nd = new Paint.Node(root);
      list.push(part(head, [-0.32, -1.2, 0.32, -0.56], o.s, nd));
      parts.push({ node: nd, y: -0.88, bloom: true });
    }
    o.root = root; o.parts = parts; o.ph = r(0, 6.28);
    o.t0 = pOfY(o.y) + Pl.appear + r(-0.6, 0.6);
    LY.details.push(...list);
    items.push(o);
  });
  // stems and trunks: one 2D atlas, each at its plant's own resolution
  for (const c of stemCells) bake2D(c.s, c.nodes, c.res, c.pad);
  atlasSVG(cells, `<filter id="w" x="-20%" y="-20%" width="140%" height="140%"><feTurbulence type="fractalNoise" baseFrequency="0.09" numOctaves="2" seed="61" result="n"/>` +
    `<feDisplacementMap in="SourceGraphic" in2="n" scale="${Pl.wobble}" xChannelSelector="R" yChannelSelector="G"/></filter>`);
  const ease = (u) => { u = Math.min(1, Math.max(0, u)); return 1 - Math.pow(1 - u, 3); };
  const t0 = Math.min(...items.map((o) => o.t0)) - 0.5;
  updaters.push((T) => {
    const t = clamp(t0, t0 + 60, T);
    for (const o of items) {
      const u = (t - o.t0) / Pl.grow, gg = ease(u);
      o.root.hidden = gg <= 0;
      if (o.root.hidden) continue;
      const sw = Pl.sway * Math.sin(t * 1.1 + o.ph) * gg;
      o.root.set(o.x, o.y, sw, o.s * (0.15 + 0.85 * gg));
      o.parts.forEach((p, k) => { const v = o.kind === "tree" ? ease(u * 1.4 - 0.25 - k * 0.2) : ease(u * 1.6 - 0.6);
        p.node.set(0, 0, 0, Math.max(0.001, v), 0, p.y); });
    }
  });
}

/* ---------- camera ---------- */
tl.fromTo(state, { r: 0 }, { r: 1, duration: RE - RS }, RS);
tl.fromTo(state, { cam: CAM0 }, { cam: 0, duration: RS, ease: "sine.out" }, 0);
tl.fromTo(state, { cam: 0 }, { cam: 130, duration: 10, ease: "sine.inOut", immediateRender: false }, RE - 3);
tl.fromTo(state, { cam: 130 }, { cam: CAM1, duration: 13, ease: "sine.inOut", immediateRender: false }, RE + 8);

/* ---------- the sun and its beams ---------- */
const SUN = {
  sea: { x: 760, y: 3430, r: 46, col: "#f2b84b", a: 0.75, halo: 3, haloA: 0.3, t0: 76, dur: 4,
         rays: 9, aim: 112, spread: 70, len: 720, rayW: 3.5, rayA: 0.55, rayCol: "#fff0c0", rayT: 79, rayDur: 4, soft: 30 },
  ice: { x: 110, y: 290, r: 34, col: "#f4c766", a: 0.5, halo: 3, haloA: 0.25, t0: 3, dur: 4,
         rays: 6, aim: 50, spread: 50, len: 420, rayW: 3, rayA: 0.35, rayCol: "#fff4d6", rayT: 5, rayDur: 4, soft: 24 },
};
el("feGaussianBlur", { stdDeviation: 7 }, el("filter", { id: "f-ray", x: "-10%", y: "-10%", width: "120%", height: "120%" }, $("#defs defs")));
const sunWashes = [];
function makeSun(C, tag) {
  const SR = rng(tag === "sea" ? 41 : 43), r = (a, b) => a + (b - a) * SR();
  // halo and disc: round washes, under the other washes (each disc ends up below its halo, as in the DOM version)
  for (const o of [
    { x: C.x, y: C.y, rx: C.r * C.halo, ry: C.r * C.halo, c: C.col, a: C.haloA, soft: true, jit: 0.12 },
    { x: C.x, y: C.y, rx: C.r, ry: C.r, c: C.col, a: C.a, jit: 0.07, filter: "f-facet" },
  ]) {
    const w = wash(o);
    sunWashes.unshift(w.s);
    washReveal(w, C.t0, C.t0 + C.dur);
  }
  if (C.rays > 0) {
    const L = C.len, b = box(C.x - L, C.y - L, 2 * L, 2 * L);
    const defs = el("defs", {}, b.svg), gid = "gray-" + tag;
    const gr = el("radialGradient", { id: gid, gradientUnits: "userSpaceOnUse", cx: C.x, cy: C.y, r: L }, defs);
    el("stop", { offset: 0.05, "stop-color": C.rayCol, "stop-opacity": 0 }, gr);
    el("stop", { offset: 0.2, "stop-color": C.rayCol, "stop-opacity": C.rayA }, gr);
    el("stop", { offset: 1, "stop-color": C.rayCol, "stop-opacity": 0 }, gr);
    const g = group(b, "f-ray"), strokes = [], deg = Math.PI / 180;
    for (let i = 0; i < C.rays; i++) {
      const a = (C.aim - C.spread / 2 + (C.spread * (i + 0.5)) / C.rays + r(-0.3, 0.3) * (C.spread / C.rays)) * deg;
      const hw = C.rayW * r(0.6, 1.4) * deg / 2, len = L * r(0.75, 1);
      const p = (ang, d) => [C.x + Math.cos(ang) * d, C.y + Math.sin(ang) * d];
      const A = p(a - hw, len), B = p(a + hw, len);
      el("path", { d: `M${C.x} ${C.y}L${A[0].toFixed(1)} ${A[1].toFixed(1)}L${B[0].toFixed(1)} ${B[1].toFixed(1)}Z`, fill: `url(#${gid})` }, g);
      strokes.push({ P: [[C.x, C.y], p(a, len)], w: 2 * Math.tan(hw) * len + 2 * C.soft, ts: C.rayT + r(0, 1.2), dur: C.rayDur * r(0.85, 1.15) });
    }
    const s = bakeBox(sprite({}), b, ["f-ray"], 0.5);
    reveal(s, brushPrims(strokes, C.soft), 0.15);
    LY.light.push(s);
  }
}
makeSun(SUN.sea, "sea");
makeSun(SUN.ice, "ice");
// the washes layer: the sea, the suns (ice disc, ice halo, sea disc, sea halo), the inlets, then the near washes
LY.washes = [seaSprite, ...sunWashes, inletSprite, ...LY.near];

const layerFade = { a: 0 };
tl.fromTo(layerFade, { a: 0 }, { a: 1, duration: 1.5 }, 0.3);
tl.fromTo(layerFade, { a: 1 }, { a: SEAM.fadeMid, duration: SEAM.fadeDur, ease: "sine.inOut", immediateRender: false }, SEAM.fadeT);
tl.fromTo(layerFade, { a: SEAM.fadeMid }, { a: 0, duration: SEAM.fade2Dur, ease: "sine.in", immediateRender: false }, SEAM.fade2T);

// the small wash parts and the gull frames: one SVG rasterisation
atlasSVG(smallCells, defsOf(["f-small"]));

/* ---------- words ---------- */
const shown = { opacity: 1, y: 0, filter: "blur(0px)" };
const TEXT = { fade: 2.2, stagger: 0.35, glow: 0.8 };
function beat(sel, t0, t1) {
  const e = $(sel), glow = e.querySelector(".glow"), parts = [...e.children].filter((c) => c !== glow), T = TEXT;
  tl.fromTo(parts, { opacity: 0, y: 12, filter: "blur(8px)" }, { ...shown, duration: T.fade, stagger: T.stagger, ease: "sine.out" }, t0);
  tl.fromTo(parts, shown, { opacity: 0, y: -10, filter: "blur(8px)", duration: T.fade, stagger: T.stagger * 0.5, ease: "sine.in", immediateRender: false }, t1);
  tl.fromTo(glow, { opacity: 0 }, { opacity: T.glow, duration: T.fade, ease: "sine.out" }, t0);
  tl.fromTo(glow, { opacity: T.glow }, { opacity: 0, duration: T.fade, ease: "sine.in", immediateRender: false }, t1 + T.stagger * 0.5 * (parts.length - 1));
}
beat(".glacier", 5, 17);
beat(".stream", 19.5, 30);
beat(".valley", 33, 55);
beat(".delta", 63, 73.5);
beat(".sea", 78, 83.5);
beat(".sun", 85, 90);
beat(".cloud", 90.5, 94);

/* ---------- words painted with ink (tuned in experiment 16) ---------- */
const inkLines = [...document.querySelectorAll(".beat > :not(.glow)")];
// Painting needs canvas filters (not in Safari) and the font's ascent (not in
// Firefox before 116); without either the plain words stay.
const canInk = "filter" in CanvasRenderingContext2D.prototype && "fontBoundingBoxAscent" in TextMetrics.prototype;
function splitWords() {
  if (canInk) inkLines.forEach((e) => {
    e.replaceChildren(...e.textContent.trim().split(/\s+/).flatMap((w, i) => {
      const sp = document.createElement("span"); sp.className = "w"; sp.textContent = w;
      return i ? [" ", sp] : [sp];
    }));
  });
}
// English or German (../game-lang.js, words.js): a switch puts the new words
// into the lines, then they are split and painted with ink again
if (window.GameLang && window.RIVER_WORDS) GameLang.init(RIVER_WORDS, () => { splitWords(); paintInk(); });
splitWords();
function paintInk() {
  if (!canInk) return;
  const dpr = Math.min(2, devicePixelRatio || 1), pad = 14;
  const spread = document.getElementById("ink-spread"), sd = 1.5;
  spread.setAttribute("stdDeviation", sd * dpr);
  inkLines.forEach((e) => {
    e.querySelector("canvas.ink")?.remove();
    const cs = getComputedStyle(e), bx = e.getBoundingClientRect();
    if (!bx.width) return;
    const W = Math.ceil((bx.width + pad * 2) * dpr), H = Math.ceil((bx.height + pad * 2) * dpr);
    const raw = document.createElement("canvas"); raw.width = W; raw.height = H;
    const x = raw.getContext("2d");
    x.scale(dpr, dpr);
    x.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    if ("letterSpacing" in x) x.letterSpacing = cs.letterSpacing === "normal" ? "0px" : cs.letterSpacing;
    x.fillStyle = cs.color;
    const up = cs.textTransform === "uppercase";
    e.querySelectorAll(".w").forEach((w) => {
      const r = w.getBoundingClientRect(), t = up ? w.textContent.toUpperCase() : w.textContent;
      x.fillText(t, r.left - bx.left + pad, r.top - bx.top + pad + x.measureText(t).fontBoundingBoxAscent);
    });
    const c = document.createElement("canvas"); c.className = "ink"; c.width = W; c.height = H;
    c.style.cssText = `position:absolute;left:${-pad}px;top:${-pad}px;width:${W / dpr}px;height:${H / dpr}px;pointer-events:none`;
    const cx = c.getContext("2d"); cx.filter = "url(#f-ink)"; cx.drawImage(raw, 0, 0);
    e.appendChild(c);
    e.classList.add("inked");
  });
  spread.setAttribute("stdDeviation", sd);
}
document.fonts.ready.then(paintInk);
addEventListener("resize", () => { clearTimeout(paintInk.t); paintInk.t = setTimeout(paintInk, 150); });
tl.to({}, { duration: 0.001 }, 99.999);

/* ---------- paper: one seamless baked tile that slides with the painting ---------- */
const TILE = 768;
const paper = { tex: null, D: 0, loop: 0 };
(function bakePaper() {
  const T = TILE, PAD = 8, dpr = Math.min(2, window.devicePixelRatio || 1);
  const f = document.getElementById("f-paper").cloneNode(true), set = (n, a) => { for (const k in a) n.setAttribute(k, a[k]); };
  set(f, { id: "p", filterUnits: "userSpaceOnUse", x: -PAD, y: -PAD, width: T + 2 * PAD, height: T + 2 * PAD });
  const turb = f.querySelector("feTurbulence");
  set(turb, { stitchTiles: "stitch", x: 0, y: 0, width: T, height: T, result: "n" });
  const tile = document.createElementNS(NS, "feTile");
  set(tile, { in: "n", x: -PAD, y: -PAD, width: T + 2 * PAD, height: T + 2 * PAD, result: "t" });
  turb.after(tile);
  f.querySelector("feDiffuseLighting").setAttribute("in", "t");
  const S = T + 2 * PAD, px = Math.round(T * dpr);
  const xml = `<svg xmlns="${NS}" width="${S * dpr}" height="${S * dpr}" viewBox="${-PAD} ${-PAD} ${S} ${S}"><defs>` +
    xmlOf(f) + `</defs><rect x="${-PAD}" y="${-PAD}" width="${S}" height="${S}" filter="url(#p)"/></svg>`;
  rasterize(xml, S * dpr, S * dpr).then((c) => {
    if (!c) return;
    const t = document.createElement("canvas");
    t.width = t.height = px;
    t.getContext("2d").drawImage(c, PAD * dpr, PAD * dpr, px, px, 0, 0, px, px);
    c.width = c.height = 0;
    paper.tex = Paint.texFrom(t, { repeat: true, mip: false });
    dirty = true;
  });
})();

/* ---------- layout and per-frame drawing ---------- */
const PAPER_RGB = [0xf6 / 255, 0xf0 / 255, 0xe3 / 255];
let vw, vh, sc, camOff, ms, renderMs = 0;
function layout() {
  vw = window.innerWidth; vh = window.innerHeight;
  sc = Math.max(vw / 1400, vh / 1100);
  camOff = 0.08 * (vh / sc);
  ms = (Math.max(vw, vh) / 1000) * 1.08;
  Paint.resize(vw, vh, Math.min(2, window.devicePixelRatio || 1));
  dirty = true;
}
function render() {
  const t0 = performance.now();
  const T = tl.time();
  for (const u of updaters) u(T);
  renderRiver(state.r);
  const pt = pointAt(state.r);
  const cy = pt.y + camOff + state.cam, tx = vw / 2 - 500 * sc;
  const world = { sx: sc, tx, sy: sc, ty: vh / 2 - cy * sc };
  const far = { sx: sc, tx, sy: sc, ty: vh / 2 - cy * sc * FAR };
  const mist = { sx: ms, tx: vw / 2 - 500 * ms, sy: ms, ty: vh / 2 - 500 * ms };
  // continuous camera position: one lap's travel is added per loop, so the
  // paper never jumps where the camera jumps from the sea back to the summit
  const off = -(cy + paper.loop * paper.D) * sc;
  Paint.frame({
    T,
    paper: { col: PAPER_RGB, grain: paper.tex, tile: TILE, off: (((off % TILE) + TILE) % TILE) - TILE },
    layers: [
      { items: LY.far, view: far, mode: "multiply", alpha: layerFade.a },
      { world: true, washes: LY.washes, river: LY.river, riverK: 0.9, details: LY.details, view: world, alpha: layerFade.a },
      { items: LY.light, view: world, mode: "screen", alpha: layerFade.a },
      { items: LY.bridge, view: world, mode: "multiply", alpha: 1 },
      { items: LY.mist, view: mist, mode: "multiply", alpha: 1 },
    ],
  });
  renderMs = performance.now() - t0;
  dirty = false;
}

/* ---------- scroll -> unbounded progress -> timeline ---------- */
const START = 0.006;
// After a reload for a lost WebGL context (see below) the piece opens where
// the reader was. The place is used once; the time stays, to limit reloads.
const RESUME = "river-returns:resume";
let resume = null;
try {
  resume = JSON.parse(sessionStorage.getItem(RESUME));
  if (resume && "pos" in resume) sessionStorage.setItem(RESUME, JSON.stringify({ at: resume.at }));
} catch (e) { /* no storage: start at the beginning */ }
const START0 = resume && Number.isFinite(resume.pos) ? resume.pos : START;
let target = START0, current = START0, drawn = -1, glide = 0, paused = false;
const hint = $(".hint");
const wrap01 = gsap.utils.wrap(0, 1);

function apply() {
  paper.loop = Math.floor(current);
  tl.progress(wrap01(current));
  render();
  drawn = current;
}
tl.progress(1);
paper.D = pointAt(state.r).y + state.cam;
tl.progress(0);
paper.D -= pointAt(state.r).y + state.cam;
layout();
apply();

gsap.ticker.add((time, dtMs) => {
  if (paused) return;
  const dt = Math.min(0.1, dtMs / 1000);
  if (glide) {
    target += glide * dt;
    glide *= Math.exp(-dt * 2.6);
    if (Math.abs(glide) < 1e-4) glide = 0;
  }
  const k = reduced ? 1 : 1 - Math.exp(-dt * 5.5);
  current += (target - current) * k;
  if (Math.abs(target - current) < 1e-6) current = target;
  if (current !== drawn) apply();
  else if (dirty) render(); // a bitmap arrived
  if (Math.abs(target - START) > 0.004) hint.classList.add("gone");
});

if (ScrollTrigger.isTouch === 1) {
  document.documentElement.classList.add("touch");
  const loopPx = () => window.innerHeight * 7;
  ScrollTrigger.observe({
    target: window,
    type: "touch,wheel",
    onPress: () => { glide = 0; },
    onChange: (self) => { target += (self.event.type === "wheel" ? self.deltaY : -self.deltaY) / loopPx(); },
    onDragEnd: (self) => { glide = -self.velocityY / loopPx(); },
  });
} else {
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  let lastY = 0, refreshing = false;
  const max = () => ScrollTrigger.maxScroll(window);
  const place = () => { lastY = 1 + wrap01(target) * (max() - 2); window.scrollTo(0, lastY); lastY = window.scrollY; };
  place();
  ScrollTrigger.create({
    start: 0,
    end: "max",
    onUpdate(self) {
      if (refreshing || ScrollTrigger.isRefreshing) return;
      const y = self.scroll(), m = max();
      target += (y - lastY) / (m - 2);
      if (y >= m - 1) { lastY = 1; self.scroll(1); }
      else if (y <= 0) { lastY = m - 2; self.scroll(m - 2); }
      else lastY = y;
    },
  });
  ScrollTrigger.addEventListener("refreshInit", () => { refreshing = true; });
  ScrollTrigger.addEventListener("refresh", () => { place(); refreshing = false; });
}
window.addEventListener("resize", layout);
// A lost context (phones drop it when the tab is in the background) takes
// every texture with it: reload, and open at the same place. Not twice within
// ten seconds, so a device that keeps losing it does not reload for ever.
Paint.canvas.addEventListener("webglcontextlost", (e) => {
  e.preventDefault();
  try {
    const last = JSON.parse(sessionStorage.getItem(RESUME));
    if (last && Date.now() - last.at < 10000) return;
    sessionStorage.setItem(RESUME, JSON.stringify({ pos: wrap01(target), at: Date.now() }));
  } catch (err) { /* no storage: reload from the beginning */ }
  location.reload();
});

// handle for the console and the HUD: river.seek(0.4)
window.river = {
  tl, resCap: RES_CAP, seek: (p) => { target = current = p; apply(); },
  get pos() { return current; },
  pause(v) { paused = v; },
  stats: () => ({ ...Paint.stats(), renderMs: +renderMs.toFixed(2), pending }),
  setScale(k) { Paint.setScale(k); layout(); render(); },
};
