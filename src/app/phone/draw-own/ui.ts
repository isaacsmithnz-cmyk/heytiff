/* THE DRAWING PAGE'S WORKINGS (Isaac, 10 December 2026: "Yes, build it" to the Draw your own mock v17,
   https://claude.ai/artifact/WTi8TVDUj2CPaEsrEUs9an). Made for a finger, not a stylus: big squares to tap corners
   on, the drawing filling the screen, every size a measurement you tap.

   - The 3D first. One finger turns it, two fingers pan and pinch to zoom. Tap a face and it turns square on and
     locks into 2D to draw. Done turns it back to the shaded 3D where you were; as one face comes round, its name
     shows on a button, and a tap on it locks into that face.
   - On a face: tap its corners (no numbers yet), tap the first again to close it. Every size it still needs shows
     as an orange ? with its arrows; tap one, type it on the keys under the drawing, and it turns black. A size
     worked out from the ones set shows in black too; a straight repeat of one set doesn't. A slope is given by its
     drop or rise and its across, never its slanted length.
   - Tap a corner to round it (its radius inside the arc), a side for how that end joins, inside the face for how
     that part joins; Joins says it for the whole face. A face after the first comes drawn from the others, with
     their corners and lines carried across.
   - Under the 3D: how many, the insulation, a note.

   It's plain DOM, not React: the drawing is redrawn whole on each change, as the mock was, and the 3D is a picture
   worked out a point at a time (drawn.ts) into a canvas. */

import { BLUE, INK, ORANGE_WORD as ORW } from "@/lib/shop-drawing/draw";
import {
  area, axSet, bb, carry, closedNow, crosses, dseg, DIM, ext, FACE, facing, faceJoin, faceJoins, firstFace, fitAll, flood, freshModel, fromSizes, geoOf,
  GH, guides, GW, HOME_CAM, INS_LIST, JOINS, K6, knownLeg, KV, legMm, lenMm, masksOf, ON, outline, partAt, pip, placeOf, render, setDim,
  setFaceJoin, setLeg, setLen, SHUT, shownLegs, sideAx, SIZED, STEP, toSizes, TURN_MM, upWord, VAX, wallsFor, nf, nk, asksOf, regions,
  type Ax, type Cam3, type DJoin, type DrawnSizes, type FK, type Masks, type Model, type Shot, type V2, type View,
} from "@/lib/shop-drawing/drawn";

/** The 3D's size on the page, in points. */
const CW = 343, CH = 380;

/** What the app hands in: the piece to change, or none for a new one. */
export type DrawIn = { p?: DrawnSizes | null; qty?: number; note?: string };
/** What goes back: the piece as drawn with its picture, or null when it's put away unkept. */
export type DrawOut = { p: DrawnSizes; pic: string | null; qty: number; note: string } | null;

type Sel =
  | { kind: "corner" | "rad" | "esz" | "side" | "part" | "line" | "spig"; i: number }
  | { kind: "dim"; i: number; ax: number }
  | { kind: "axis"; a: Ax };
type Hit = { m: V2; a: V2; b: V2; kind?: "axis" | "rad" | "esz"; i?: number; ax?: number; a2?: Ax };
type UI = {
  pick: FK | null; qty: number; ins: string; note: string; view: "solid" | "grid"; key: FK; tool: "line" | null; tmp: V2 | null; bad: string;
  sel: Sel | null; ask: Ax | "ins" | "note" | null; entry: string; fresh: boolean; cam: Cam3; hist: string[];
};

const X_IC = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const IC: Record<string, string> = {
  fj: '<rect x="4.5" y="4.5" width="15" height="15" rx="1.5"/><path d="M4.5 9.5h15" stroke-dasharray="2.5 2"/>',
  line: '<path d="M6 18L18 6"/><circle cx="6" cy="18" r="1.6" fill="currentColor"/><circle cx="18" cy="6" r="1.6" fill="currentColor"/>',
  spig: '<circle cx="12" cy="12" r="7.5"/>',
  undo: '<path d="M8.5 6.5L4.5 10.5l4 4"/><path d="M4.5 10.5H14a5 5 0 010 10h-3.5"/>',
  clear: '<path d="M5 7h14M10 7V4.5h4V7M7 7l1 12.5h8L17 7"/>',
};
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
/** A measurement: a line with an arrow at each end. */
const arrow = (x: number, y: number, ux: number, uy: number, c: string) =>
  `<path d="M${x} ${y}L${x - ux * 8 - uy * 3.2} ${y - uy * 8 + ux * 3.2}L${x - ux * 8 + uy * 3.2} ${y - uy * 8 - ux * 3.2}Z" fill="${c}"/>`;
const tw = (t: string | number) => String(t).length * 7.6 + 10;

export function mountDrawOwn(pg: HTMLElement, send: (o: DrawOut) => void) {
  let m: Model = freshModel();
  let masks: Masks = {};
  let scene: Shot | null = null;
  let busy = false;
  let dimsHit: Hit[] = [];
  let boxes: [number, number, number][] = [];
  let had = false;
  const st: UI = {
    pick: null, qty: 1, ins: "Nude", note: "", view: "solid", key: "pz", tool: null, tmp: null, bad: "", sel: null, ask: null, entry: "", fresh: true,
    cam: { ...HOME_CAM, pan: [0, 0] }, hist: [],
  };
  const vOf = (key: FK): View => FACE[key].v;
  const remask = () => { masks = masksOf(m); };
  const snapShot = () => JSON.stringify(m);
  const push = () => { st.hist.push(snapShot()); };
  const undo = () => { const s = st.hist.pop(); if (!s) return; m = JSON.parse(s); st.tmp = null; st.sel = null; st.tool = null; st.bad = ""; remask(); };
  const anyDrawn = () => (Object.keys(m.f) as View[]).some((v) => m.f[v].closed);

  /* ---------- the 3D ---------- */
  function paint() {
    const cv = pg.querySelector<HTMLCanvasElement>("#dro-cv");
    if (!cv || !scene) return;
    cv.width = scene.cw;
    cv.height = scene.ch;
    cv.getContext("2d")!.putImageData(new ImageData(scene.base as Uint8ClampedArray<ArrayBuffer>, scene.cw, scene.ch), 0, 0);
    const stg = cv.parentNode as HTMLElement;
    stg.querySelectorAll(".dro-lb,.dro-d3").forEach((x) => x.remove());
    if (anyDrawn()) {
      const E = scene.E, D: Record<Ax, number> = { x: E.X, y: E.Y, z: E.Z };
      let sv = `<svg class="dro-d3" viewBox="0 0 ${CW} ${CH}" aria-hidden="true">`, bt = "";
      /* each size's number clear of the others' numbers and lines: on a long thin piece the 250 sat on the 1160's arrow
         (16 December 2026); a crowded one moves further out, line and all */
      const nums: V2[] = [], lines: [V2, V2][] = [];
      for (const q of scene.dims) {
        const c = st.ask === q.a ? BLUE : axSet(m, q.a) ? INK : ORW, lab = axSet(m, q.a) ? String(Math.round(D[q.a] * 2)) : "?", hw = tw(lab) / 2 + 2;
        const put = (o: number) => {
          const a: V2 = [q.pa[0] + q.n[0] * o, q.pa[1] + q.n[1] * o], b: V2 = [q.pb[0] + q.n[0] * o, q.pb[1] + q.n[1] * o];
          return { a, b, t: [(a[0] + b[0]) / 2 + q.n[0] * 14, (a[1] + b[1]) / 2 + q.n[1] * 14] as V2 };
        };
        const free = (g: { a: V2; b: V2; t: V2 }) =>
          nums.every((x) => Math.abs(x[0] - g.t[0]) > hw + 22 || Math.abs(x[1] - g.t[1]) > 20) && lines.every(([p1, p2]) => dseg(g.t, p1, p2).d > 14);
        let o = 16, g = put(o);
        while (!free(g) && o < 76) g = put((o += 15));
        const { a, b, t } = g;
        nums.push(t);
        lines.push([a, b]);
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
        sv += `<path d="M${q.pa[0] + q.n[0] * 4} ${q.pa[1] + q.n[1] * 4}L${a[0] + q.n[0] * 4} ${a[1] + q.n[1] * 4}M${q.pb[0] + q.n[0] * 4} ${q.pb[1] + q.n[1] * 4}L${b[0] + q.n[0] * 4} ${b[1] + q.n[1] * 4}" stroke="${c}" stroke-width="1" stroke-dasharray="3 3"/><path d="M${a[0]} ${a[1]}L${b[0]} ${b[1]}" stroke="${c}" stroke-width="1.4"/>${arrow(a[0], a[1], -ux, -uy, c) + arrow(b[0], b[1], ux, uy, c)}`;
        bt += `<button class="dro-dl dro-d3" data-dim="${q.a}" style="left:${(t[0] / CW) * 100}%;top:${(t[1] / CH) * 100}%;color:${c}" aria-label="${DIM[q.a]}">${lab}</button>`;
      }
      stg.insertAdjacentHTML("beforeend", sv + "</svg>" + bt);
    }
    const vb = pg.querySelector<HTMLButtonElement>("#dro-vbtn");
    if (vb) {
      const k = busy ? null : facing(st.cam);
      vb.hidden = !k || !!st.ask;
      if (k) { vb.dataset.face = k; vb.textContent = FACE[k].n + " view"; }
    }
    for (const l of scene.lb) {
      const e = document.createElement("span");
      e.className = "dro-lb" + (st.pick === l.k ? " on" : "");
      e.style.left = l.at[0] + "%";
      e.style.top = l.at[1] + "%";
      e.textContent = FACE[l.k].n;
      const jn = faceJoins(m, l.k);
      if (jn) { const w = document.createElement("b"); w.textContent = jn; e.appendChild(w); }
      stg.appendChild(e);
    }
  }
  const shoot = (K: number) => { scene = render(m, st.cam, masks, K, CW, CH); };

  /* ---------- a face on its grid ---------- */
  const clash = (p: V2, w: number) => boxes.some((q) => Math.abs(q[0] - p[0]) < (q[2] + w) / 2 + 3 && Math.abs(q[1] - p[1]) < 17);
  /** mk(d) gives the measurement's two ends d out from the corners; the first d whose number is clear wins. */
  function dim(A: V2, B: V2, mk: (d: number) => [V2, V2], t: string, c: string, on: boolean, hit: Omit<Hit, "m" | "a" | "b">) {
    let best: { a: V2; b: V2; m: V2 } | null = null, fall: { a: V2; b: V2; m: V2 } | null = null;
    const w = tw(t);
    for (const d of [26, 50, 74]) {
      const [a, b] = mk(d), L = Math.hypot(b[0] - a[0], b[1] - a[1]), on_: V2 = [a[0] - A[0], a[1] - A[1]], ol = Math.hypot(...on_) || 1;
      const vert = Math.abs(b[1] - a[1]) > Math.abs(b[0] - a[0]), short = vert ? L < 24 : L < w + 18, mid: V2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const mm: V2 = short ? [mid[0] + (on_[0] / ol) * (vert ? w / 2 + 4 : 0), mid[1] + (on_[1] / ol) * (vert ? 0 : 14)] : mid;
      const o = { a, b, m: mm }, inb = mm[0] > w / 2 && mm[0] < GW - w / 2 && mm[1] > 10 && mm[1] < GH - 10;
      if (!fall) fall = o;
      if (inb && !clash(mm, w)) { best = o; break; }
    }
    if (!best) for (const d of [26, 50, 74]) { const [a, b] = mk(d), mm: V2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; if (mm[0] > w / 2 && mm[0] < GW - w / 2) { best = { a, b, m: mm }; break; } }
    const pick = best ?? fall!;
    boxes.push([pick.m[0], pick.m[1], w]);
    return dimLine(A, B, pick.a, pick.b, t, c, on, hit, pick.m);
  }
  function dimLine(A: V2, B: V2, a: V2, b: V2, t: string, c: string, on: boolean, hit: Omit<Hit, "m" | "a" | "b">, mm: V2) {
    const ex = (P: V2, q: V2) => { const L = Math.hypot(q[0] - P[0], q[1] - P[1]); if (L < 1) return ""; const ux = (q[0] - P[0]) / L, uy = (q[1] - P[1]) / L; return `M${P[0] + ux * 4} ${P[1] + uy * 4}L${q[0] + ux * 5} ${q[1] + uy * 5}`; };
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
    let o = `<path d="${ex(A, a)}${ex(B, b)}" stroke="${c}" stroke-width="1" stroke-dasharray="3 3"/><path d="M${a[0]} ${a[1]}L${b[0]} ${b[1]}" stroke="${c}" stroke-width="${on ? 2.2 : 1.2}"/>` + arrow(b[0], b[1], ux, uy, c) + arrow(a[0], a[1], -ux, -uy, c);
    o += `<text x="${mm[0]}" y="${mm[1] + 5}" text-anchor="middle" font-size="14" font-weight="700" fill="${c}" stroke="#fff" stroke-width="6" paint-order="stroke">${esc(t)}</text>`;
    dimsHit.push({ m: mm, a, b, ...hit });
    return o;
  }
  function gridSvg(key: FK): string {
    const v = vOf(key), f = m.f[v], K = m.fk[key], flip = !!FACE[key].flip, sel = st.sel;
    const X = (p: V2): V2 => (flip ? [GW - p[0], p[1]] : p);
    dimsHit = [];
    boxes = [];
    let s = `<svg class="dro-grid" id="dro-grid" width="${GW}" height="${GH}" viewBox="0 0 ${GW} ${GH}" role="img" aria-label="The ${FACE[key].n.toLowerCase()} to draw on">`;
    for (let x = 0; x <= GW; x += STEP) s += `<line x1="${x}" y1="0" x2="${x}" y2="${GH}" stroke="rgba(5,5,5,${(x / STEP) % 2 ? 0.05 : 0.13})"/>`;
    for (let y = 0; y <= GH; y += STEP) s += `<line x1="0" y1="${y}" x2="${GW}" y2="${y}" stroke="rgba(5,5,5,${(y / STEP) % 2 ? 0.05 : 0.13})"/>`;
    const p = f.pts.map(X);
    const tx = (x: number, y: number, t: string, c = INK) => `<text x="${x}" y="${y}" text-anchor="middle" font-size="13" font-weight="700" fill="${c}" stroke="#fff" stroke-width="3.5" paint-order="stroke">${esc(t)}</text>`;
    if (f.closed) {
      /* its parts: shaded where open, and the one picked */
      const w = wallsFor(m, key), c = document.createElement("canvas");
      c.width = GW;
      c.height = GH;
      const x = c.getContext("2d")!, im = x.createImageData(GW, GH);
      K.parts.forEach((pt, i) => {
        const on = sel?.kind === "part" && sel.i === i;
        if (SHUT(pt.join) && !on) return;
        const mk = flood(w, pt.p, new Uint8Array(GW * GH));
        for (let q = 0; q < GW * GH; q++) if (mk[q]) { im.data[q * 4] = im.data[q * 4 + 1] = im.data[q * 4 + 2] = 5; im.data[q * 4 + 3] = SHUT(pt.join) ? 24 : on ? 104 : 80; }
      });
      x.putImageData(im, 0, 0);
      s += `<image href="${c.toDataURL()}" x="0" y="0" width="${GW}" height="${GH}" ${flip ? `transform="translate(${GW},0) scale(-1,1)"` : ""}/>`;
      const G = guides(m, key), id = "dro-cl" + key;
      s += `<clipPath id="${id}"><path d="M${outline(f).map(X).map((q) => q[0] + " " + q[1]).join("L")}Z"/></clipPath><g clip-path="url(#${id})">`;
      G[0].forEach((c0) => { const gx = flip ? GW - c0 : c0; s += `<line x1="${gx}" y1="0" x2="${gx}" y2="${GH}" stroke="${INK}" stroke-width="1.3"/>`; });
      G[1].forEach((c0) => { s += `<line x1="0" y1="${c0}" x2="${GW}" y2="${c0}" stroke="${INK}" stroke-width="1.3"/>`; });
      s += "</g>";
      K.parts.forEach((pt) => { if (!SHUT(pt.join)) { const q = X(pt.p); s += tx(q[0], q[1] + 5, pt.join); } });
      const sg = area(p) > 0 ? 1 : -1;
      const GE = geoOf(f).map((g) => g && (flip ? { p1: X(g.p1), p2: X(g.p2), arc: g.arc.map(X), mid: X(g.mid), c: X(g.c), r: g.r } : g));
      let ms = "", lab = "";
      /* a face after the first says each whole size once, below and left (the axis measurement further down), so a
         side as long as the whole isn't measured again (16 December 2026: a top drawn from the others showed 220 three
         times) */
      const B0 = bb(f.pts), whole = (i: number) => !firstFace(m, v) && axSet(m, VAX[v][i]) && !Object.keys(f.typed).some((t) => t.endsWith("_" + i));
      const shown = shownLegs(m, v, (i, ax) => sel?.kind === "dim" && sel.i === i && sel.ax === ax).filter(
        (d) => !(whole(d.ax) && d.known && !f.typed["s" + d.i + "_" + d.ax] && Math.abs(Math.abs(f.pts[(d.i + 1) % f.pts.length][d.ax] - f.pts[d.i][d.ax]) - (d.ax ? B0.y1 - B0.y0 : B0.x1 - B0.x0)) < 0.5),
      );
      p.forEach((a, i) => {
        const b = p[(i + 1) % p.length], end = f.ends[i], j = SHUT(end) ? null : end, cap = end === "End cap", on = sel?.kind === "side" && sel.i === i;
        const g0 = GE[i], g1 = GE[(i + 1) % p.length], s0 = g0 ? g0.p2 : a, s1 = g1 ? g1.p1 : b;
        s += `<path d="M${s0[0]} ${s0[1]}L${s1[0]} ${s1[1]}" stroke="${on ? BLUE : INK}" stroke-width="${on ? 4 : j ? 3 : cap ? 4 : 2}" ${j ? 'stroke-dasharray="7 5"' : ""} stroke-linecap="round"/>`;
        if (g0) s += `<path d="M${g0.arc.map((q) => q[0] + " " + q[1]).join("L")}" stroke="${sel?.kind === "corner" && sel.i === i ? BLUE : INK}" stroke-width="2" fill="none"/>`;
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (sg * (b[1] - a[1])) / l, ny = (-sg * (b[0] - a[0])) / l;
        if (j || cap) {
          const wd = j ?? "End cap", side = Math.abs(nx) > 0.5, an = side ? (nx > 0 ? "end" : "start") : "middle";
          const q: V2 = [(a[0] + b[0]) / 2 - nx * (side ? 8 : 16), (a[1] + b[1]) / 2 - ny * 16], cw = tw(wd + (SIZED(j ?? "") ? " " + (f.esz[i] ?? TURN_MM) : ""));
          boxes.push([side ? q[0] - (nx * cw) / 2 : q[0], q[1], cw]);
          lab += `<text x="${q[0]}" y="${q[1] + 5}" text-anchor="${an}" font-size="13" font-weight="700" fill="${INK}" stroke="#fff" stroke-width="4" paint-order="stroke">${wd}${SIZED(j ?? "") ? ` <tspan fill="${sel?.kind === "esz" && sel.i === i ? BLUE : f.etyped[i] ? INK : ORW}">${f.esz[i] ?? TURN_MM}</tspan>` : ""}</text>`;
          if (SIZED(j ?? "")) { const e: V2 = [side ? q[0] - nx * (cw - 12) : q[0] + cw / 2 - 12, q[1]]; dimsHit.push({ kind: "esz", i, m: e, a: e, b: e }); }
        }
        const ax = sideAx(f.pts, i);
        const col = (x2: number) => (sel?.kind === "dim" && sel.i === i && sel.ax === x2 ? BLUE : knownLeg(m, v, i, x2) ? INK : ORW);
        const isOn = (x2: number) => sel?.kind === "dim" && sel.i === i && sel.ax === x2;
        const lbl = (x2: number) => (knownLeg(m, v, i, x2) ? String(legMm(f, i, x2)) : "?");
        const shw = (x2: number) => shown.some((d) => d.i === i && d.ax === x2);
        if (ax >= 0) { if (shw(ax)) ms += dim(a, b, (d) => [[a[0] + nx * d, a[1] + ny * d], [b[0] + nx * d, b[1] + ny * d]], lbl(ax), col(ax), isOn(ax), { i, ax }); }
        else {
          if (shw(1)) ms += dim(a, b, (d) => { const sx = nx > 0 ? Math.max(a[0], b[0]) + d : Math.min(a[0], b[0]) - d; return [[sx, a[1]], [sx, b[1]]]; }, upWord(m, key, i) + " " + lbl(1), col(1), isOn(1), { i, ax: 1 });
          if (shw(0)) ms += dim(a, b, (d) => { const sy = ny > 0 ? Math.max(a[1], b[1]) + d : Math.min(a[1], b[1]) - d; return [[a[0], sy], [b[0], sy]]; }, "Across " + lbl(0), col(0), isOn(0), { i, ax: 0 });
        }
      });
      /* a rounded corner's radius sits inside its arc: orange till set */
      GE.forEach((g, i) => {
        if (!g) return;
        const c = sel?.kind === "rad" && sel.i === i ? BLUE : f.rtyped[i] ? INK : ORW, q: V2 = [g.c[0] + (g.mid[0] - g.c[0]) * 0.45, g.c[1] + (g.mid[1] - g.c[1]) * 0.45];
        lab += `<text x="${q[0]}" y="${q[1] + 5}" text-anchor="middle" font-size="14" font-weight="700" fill="${c}" stroke="#fff" stroke-width="5" paint-order="stroke">R${f.round[i]}</text>`;
        dimsHit.push({ kind: "rad", i, m: q, a: q, b: q });
      });
      /* a face after the first shows the sizes it has from the others, once, black, to change the whole */
      if (!firstFace(m, v)) {
        const B = bb(p);
        [0, 1].forEach((i) => {
          const a = VAX[v][i];
          if (!axSet(m, a) || Object.keys(f.typed).some((t) => t.endsWith("_" + i))) return;
          const mm = Math.round((i ? B.y1 - B.y0 : B.x1 - B.x0) * f.k), on = sel?.kind === "axis" && sel.a === a;
          const A: V2 = i ? [B.x0, B.y0] : [B.x0, B.y1], Bq: V2 = i ? [B.x0, B.y1] : [B.x1, B.y1];
          ms += dim(A, Bq, (d) => (i ? [[B.x0 - d, B.y0], [B.x0 - d, B.y1]] : [[B.x0, B.y1 + d], [B.x1, B.y1 + d]]), String(mm), on ? BLUE : INK, on, { kind: "axis", a2: a });
        });
      }
      s += ms + lab;
      f.lines.forEach(([a0, b0], i) => {
        const a = X(a0), b = X(b0), on = sel?.kind === "line" && sel.i === i;
        s += `<path d="M${a[0]} ${a[1]}L${b[0]} ${b[1]}" stroke="${on ? BLUE : INK}" stroke-width="${on ? 3.2 : 1.6}" stroke-linecap="round"/>`;
        s += tx((a[0] + b[0]) / 2 + (Math.abs(b[0] - a[0]) < Math.abs(b[1] - a[1]) ? 20 : 0), (a[1] + b[1]) / 2 - 7, String(lenMm(f, a0, b0)), on ? BLUE : f.typed["l" + i] ? INK : ORW);
      });
      K.spig.forEach((q0, i) => {
        const q = X(q0.p), on = sel?.kind === "spig" && sel.i === i;
        s += `<circle cx="${q[0]}" cy="${q[1]}" r="${q0.d / 2 / f.k}" fill="#fff" stroke="${on ? BLUE : INK}" stroke-width="${on ? 3.2 : 2}"/>` + tx(q[0], q[1] + 5, String(q0.d), on ? BLUE : INK);
      });
      if (st.tmp) { const q = X(st.tmp); s += `<circle cx="${q[0]}" cy="${q[1]}" r="6" fill="#fff" stroke="${BLUE}" stroke-width="2.5"/>`; }
    } else {
      const G = guides(m, key);
      G[0].forEach((c) => { const gx = flip ? GW - c : c; s += `<line x1="${gx}" y1="0" x2="${gx}" y2="${GH}" stroke="${INK}" stroke-opacity=".35" stroke-dasharray="5 4"/>`; });
      G[1].forEach((c) => { s += `<line x1="0" y1="${c}" x2="${GW}" y2="${c}" stroke="${INK}" stroke-opacity=".35" stroke-dasharray="5 4"/>`; });
      const b = placeOf(m, v);
      if (b) s += `<rect x="${flip ? GW - b.x1 : b.x0}" y="${b.y0}" width="${b.x1 - b.x0}" height="${b.y1 - b.y0}" fill="none" stroke="${INK}" stroke-opacity=".35" stroke-dasharray="5 4"/>`;
      if (p.length > 1) s += `<path d="M${p.map((q) => q[0] + " " + q[1]).join("L")}" stroke="${INK}" stroke-width="2" fill="none" stroke-linejoin="round"/>`;
      p.forEach((q, i) => { s += i === 0 && p.length >= 3 ? `<circle cx="${q[0]}" cy="${q[1]}" r="9" fill="#fff" stroke="${BLUE}" stroke-width="2.5"/>` : `<circle cx="${q[0]}" cy="${q[1]}" r="4.5" fill="${INK}"/>`; });
    }
    return s + "</svg>";
  }
  function snap(f: Model["f"][View], x: number, y: number): V2 | null {
    const P = f.pts;
    for (const v of P.concat(f.lines.flat())) if (Math.hypot(x - v[0], y - v[1]) < 13) return [v[0], v[1]];
    const g: V2 = [Math.round(x / STEP) * STEP, Math.round(y / STEP) * STEP];
    let best: { d: number; q: V2 } | null = null;
    const segs: [V2, V2][] = P.map((a, i) => [a, P[(i + 1) % P.length]] as [V2, V2]).concat(f.lines);
    for (const [a, b] of segs) { const d = dseg([x, y], a, b); if (d.d < 15 && (!best || d.d < best.d)) best = { d: d.d, q: dseg(g, a, b).q }; }
    return best ? best.q : pip(g[0], g[1], P) ? g : null;
  }

  /* ---------- the panels under the drawing ---------- */
  const valHtml = () => `<span class="d${st.fresh && st.entry ? " sel" : ""}">${esc(st.entry)}</span>${st.fresh && st.entry ? "" : '<span class="car"></span>'}<span class="mm">mm</span>`;
  const numPanel = (lab: string, more?: string) =>
    `<div class="dro-panel"><div class="ph"><span class="pl">${esc(lab)}</span><button class="dro-x" id="dro-close" aria-label="Close">${X_IC}</button></div><div class="ask"><div class="val" id="dro-num">${valHtml()}</div><button class="dro-main" id="dro-setnum">Set</button></div>${more ? `<div class="dro-words">${more}</div>` : ""}</div>` +
    `<div class="dro-kb">${["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((k) => `<button data-k="${k}">${k}</button>`).join("")}<span></span><button data-k="0">0</button><button class="fn" data-k="del" aria-label="Delete"><svg viewBox="0 0 26 26" aria-hidden="true"><path d="M9 6h13v14H9l-6-7z"/><path d="M12.5 10l6 6M18.5 10l-6 6"/></svg></button></div>`;
  const wordPanel = (lab: string, words: string) => `<div class="dro-panel"><div class="ph"><span class="pl">${esc(lab)}</span><button class="dro-x" id="dro-close" aria-label="Close">${X_IC}</button></div><div class="dro-words">${words}</div></div>`;
  const jw = (cur: string) => JOINS.map((w) => `<button class="dro-w${w === cur ? " cur" : ""}" data-j="${w}">${w}</button>`).join("");
  function panel(key: FK): string {
    const f = m.f[vOf(key)], s = st.sel, K = m.fk[key];
    if (st.pick && f.closed) return wordPanel(`How the ${FACE[key].n.toLowerCase()} joins`, jw(faceJoin(m, key)));
    if (!s || !f.closed) return "";
    if (s.kind === "corner") return wordPanel("This corner", `<button class="dro-w${f.round[s.i] ? "" : " cur"}" data-corner="sq">Square</button><button class="dro-w${f.round[s.i] ? " cur" : ""}" data-corner="rd">Round</button>`);
    if (s.kind === "rad") return numPanel("Radius", `<button class="dro-w" data-corner="sq">Make it square</button>`);
    if (s.kind === "esz") return numPanel(f.ends[s.i] ?? "Turnout");
    if (s.kind === "axis") return numPanel(DIM[s.a]);
    if (s.kind === "dim") return numPanel(sideAx(f.pts, s.i) >= 0 ? "Length" : s.ax ? upWord(m, key, s.i) : "Across");
    if (s.kind === "line") return numPanel("Length", `<button class="dro-w" id="dro-rm">Take the line out</button>`);
    if (s.kind === "spig") return numPanel("Across", `<button class="dro-w" id="dro-rm">Take the spigot off</button>`);
    if (s.kind === "side") return wordPanel("How this end joins", jw(f.ends[s.i] ?? "Closed"));
    if (s.kind === "part") return wordPanel(f.lines.length || regions(m, key).length > 1 ? "This part" : "The whole face", jw(K.parts[s.i].join));
    return "";
  }
  const openNum = (o: Sel, val: string | number) => { st.sel = o; st.entry = String(val); st.fresh = true; };
  const chev = (c: string, d: string, lab: string) => `<button class="dro-chev ${c}" data-turn="${c}" aria-label="${lab}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg></button>`;
  const tool = (id: string, word: string, ic: string, dis: boolean, cur: boolean) => `<button id="${id}" ${dis ? "disabled" : ""} class="${cur ? "cur" : ""}"><svg viewBox="0 0 24 24" aria-hidden="true">${IC[ic]}</svg>${esc(word)}</button>`;

  /* ---------- the page ---------- */
  function draw(dirty = false) {
    if (st.view === "solid") {
      /* the note is written at the top, the 3D put away, so the phone's keyboard comes up under it, not over it (16
         December 2026: the keyboard covered the note box) */
      if (st.ask === "note") {
        pg.innerHTML =
          `<div class="dro-top"><span></span><p class="dro-ttl">Note</p><button class="dro-w dn" id="dro-notedone">Done</button></div>` +
          `<textarea class="dro-note" id="dro-notein" rows="5" aria-label="Note">${esc(st.note)}</textarea>`;
        const ta = pg.querySelector<HTMLTextAreaElement>("#dro-notein");
        if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
        return;
      }
      const any = (Object.keys(m.f) as View[]).some((v) => m.f[v].pts.length) || Object.values(m.dim).some(Boolean);
      const foot = st.pick
        ? wordPanel(FACE[st.pick].n, jw(faceJoin(m, st.pick)) + `<button class="dro-main wide" id="dro-drawface">Draw this face</button>`)
        : st.ask === "ins"
          ? wordPanel("Insulation", INS_LIST.map((w) => `<button class="dro-w${w === st.ins ? " cur" : ""}" data-ins="${w}">${w}</button>`).join(""))
          : st.ask
              ? numPanel(DIM[st.ask as Ax])
              : `<div class="dro-words foot"><button class="dro-w" id="dro-reset" ${any ? "" : "disabled"}>Start again</button></div>`;
      pg.innerHTML =
        `<div class="dro-top"><button class="dro-w" id="dro-cancel">Cancel</button><p class="dro-ttl">Draw your own</p><button class="dro-w dn" id="dro-save" ${anyDrawn() ? "" : "disabled"}>Save</button></div>` +
        `<div class="dro-stage${st.ask || st.pick ? " small" : ""}"><canvas id="dro-cv" role="img" aria-label="The piece in 3D: tap a face to draw it"></canvas>${chev("l", "M15 5l-7 7 7 7", "Turn it left") + chev("r", "M9 5l7 7-7 7", "Turn it right")}</div>` +
        `<button class="dro-main wide dro-vb" id="dro-vbtn" hidden></button><div class="dro-rows" id="dro-rows"></div>${foot}`;
      if (dirty || !scene || scene.K < 2) shoot(2);
      paint();
      document.getElementById("dro-rows")!.innerHTML =
        st.ask || st.pick
          ? ""
          : `<div class="row"><span>How many</span><span class="step"><button data-qty="-1" aria-label="One less" ${st.qty > 1 ? "" : "disabled"}>−</button><b>${st.qty}</b><button data-qty="1" aria-label="One more">+</button></span></div>` +
            `<div class="row"><span>Insulation</span><button class="v" id="dro-ins">${esc(st.ins)}</button></div>` +
            `<div class="row"><span>Note</span><button class="v${st.note ? " nt" : " add"}" id="dro-note">${st.note ? esc(st.note) : "Add"}</button></div>`;
      return;
    }
    const key = st.key, v = vOf(key), f = m.f[v], p = f.pts;
    const sub = !f.closed ? (p.length >= 3 ? "Tap the first corner to close it" : p.length ? "Tap the next corner" : "Tap each corner") : st.tool === "line" ? (st.tmp ? "Tap where the line ends" : "Tap where the line starts") : "";
    /* the first face holds Done till its sizes are in, so the next opens drawn from it */
    const hold = f.closed && firstFace(m, v) && asksOf(m, v).length > 0, pn = panel(key);
    const fj = faceJoin(m, key);
    pg.innerHTML =
      `<div class="dro-top"><span></span><p class="dro-ttl">${FACE[key].n}</p><button class="dro-w dn" id="dro-done" ${hold ? "disabled" : ""}>Done</button></div><p class="dro-sub">${sub}</p>` +
      `<div class="dro-gw" id="dro-gw">${gridSvg(key)}</div><div class="dro-err" role="status">${esc(st.bad)}</div>` +
      (pn ||
        `<div class="dro-tools">${tool("dro-fj", fj === "Closed" ? "Joins" : fj, "fj", !f.closed, !!st.pick) + tool("dro-line", "Line", "line", !f.closed, st.tool === "line") + tool("dro-spig", "Spigot", "spig", !f.closed, false) + tool("dro-undo", "Undo", "undo", !st.hist.length, false) + tool("dro-again", "Clear", "clear", !p.length, false)}</div>`);
    const gw = document.getElementById("dro-gw"), g = document.getElementById("dro-grid");
    if (gw && g) {
      const h = gw.clientHeight, w = gw.clientWidth;
      let sc = Math.min(w / GW, h / GH), top = 0;
      /* with a panel up, the drawing is cropped to the piece so it stays big */
      if (pn && f.closed) { const B = bb(f.pts), sh = B.y1 - B.y0 + 140; sc = Math.min(w / GW, h / sh); top = h / 2 - ((B.y0 + B.y1) / 2) * sc; gw.classList.add("crop"); }
      g.style.width = GW * sc + "px";
      g.style.height = GH * sc + "px";
      g.style.marginTop = top + "px";
    }
  }
  function gridTap(dx: number, dy: number) {
    const key = st.key, v = vOf(key), f = m.f[v], K = m.fk[key], x = FACE[key].flip ? GW - dx : dx, y = dy, p = f.pts;
    st.bad = "";
    had = !!st.sel;
    st.sel = null;
    if (!f.closed) {
      if (p.length >= 3 && Math.hypot(x - p[0][0], y - p[0][1]) < 22) {
        if (crosses(p) || Math.abs(area(p)) < 1) { st.bad = "Its sides cross. Undo a corner and go round the outside."; return draw(); }
        push();
        f.closed = true;
        closedNow(m, v);
        remask();
        return draw();
      }
      const q: V2 = [Math.round(x / STEP) * STEP, Math.round(y / STEP) * STEP], l = p[p.length - 1], G = guides(m, key), b = placeOf(m, v);
      if (b) { G[0].push(b.x0, b.x1); G[1].push(b.y0, b.y1); }
      [0, 1].forEach((i) => { const c = [x, y][i]; let best: number | null = null; for (const u of G[i]) if (Math.abs(u - c) < 12 && (best === null || Math.abs(u - c) < Math.abs(best - c))) best = u; if (best !== null) q[i] = best; });
      if (l && Math.hypot(q[0] - l[0], q[1] - l[1]) < STEP) return;
      push();
      f.pts = [...p, q];
      return draw();
    }
    if (st.tool === "line") {
      const q = snap(f, x, y);
      if (!q) return;
      if (!st.tmp) { st.tmp = q; return draw(); }
      if (Math.abs(q[0] - st.tmp[0]) < 8) q[0] = st.tmp[0];
      if (Math.abs(q[1] - st.tmp[1]) < 8) q[1] = st.tmp[1];
      if (Math.hypot(q[0] - st.tmp[0], q[1] - st.tmp[1]) < 4) return;
      push();
      f.lines.push([st.tmp, q]);
      st.tmp = null;
      st.tool = null;
      for (const k2 of KV[v]) m.fk[k2].parts = [];
      remask();
      return draw();
    }
    /* a corner first; then a measurement, its number or anywhere on its line; a spigot; a line; a side; inside */
    let bc = -1, bcd = 1e9;
    p.forEach((q, i) => {
      const n = p.length, a = p[(i + n - 1) % n], b = p[(i + 1) % n], lim = Math.min(20, Math.hypot(q[0] - a[0], q[1] - a[1]) / 3, Math.hypot(q[0] - b[0], q[1] - b[1]) / 3), d = Math.hypot(x - q[0], y - q[1]);
      if (d < lim && d < bcd) { bcd = d; bc = i; }
    });
    if (bc >= 0) { st.sel = { kind: "corner", i: bc }; return draw(); }
    let bm: Hit | null = null, bmd = 1e9;
    for (const h of dimsHit) { const d = Math.min(Math.hypot(dx - h.m[0], dy - h.m[1]) * 0.6, dseg([dx, dy], h.a, h.b).d); if (d < bmd) { bmd = d; bm = h; } }
    let be = -1, bd = 15;
    p.forEach((a, i) => { const d = dseg([x, y], a, p[(i + 1) % p.length]).d; if (d < bd) { bd = d; be = i; } });
    if (bm && bmd < 18 && (bm.kind || bmd < bd)) {
      if (bm.kind === "axis" && bm.a2) { const E = scene?.E ?? ext(m); openNum({ kind: "axis", a: bm.a2 }, Math.round(({ x: E.X, y: E.Y, z: E.Z } as Record<Ax, number>)[bm.a2] * 2) || ""); }
      else if (bm.kind === "rad") openNum({ kind: "rad", i: bm.i! }, f.round[bm.i!]);
      else if (bm.kind === "esz") openNum({ kind: "esz", i: bm.i! }, f.esz[bm.i!] ?? TURN_MM);
      else openNum({ kind: "dim", i: bm.i!, ax: bm.ax! }, f.typed["s" + bm.i + "_" + bm.ax] ? legMm(f, bm.i!, bm.ax!) : "");
      return draw();
    }
    const si = K.spig.findIndex((s) => Math.hypot(x - s.p[0], y - s.p[1]) <= Math.max(16, s.d / 2 / f.k));
    if (si >= 0) { openNum({ kind: "spig", i: si }, K.spig[si].d); return draw(); }
    let bl = -1, bld = 13;
    f.lines.forEach(([a, b2], i) => { const d = dseg([x, y], a, b2).d; if (d < bld) { bld = d; bl = i; } });
    if (bl >= 0) { openNum({ kind: "line", i: bl }, lenMm(f, ...f.lines[bl])); return draw(); }
    if (be >= 0) { st.sel = { kind: "side", i: be }; return draw(); }
    if (had || !pip(x, y, p)) return draw();
    let pi = partAt(m, key, x, y);
    if (pi < 0) { K.parts.push({ p: [x, y], join: "Closed" }); pi = K.parts.length - 1; }
    st.sel = { kind: "part", i: pi };
    draw();
  }
  function setNum() {
    const val = +st.entry;
    if (!val) return;
    if (st.view === "solid") {
      if (st.ask === "x" || st.ask === "y" || st.ask === "z") { setDim(m, st.ask, Math.max(20, val)); remask(); }
      st.ask = null;
      return draw(true);
    }
    const key = st.key, vw = vOf(key), sel = st.sel, before = snapShot();
    if (!sel) return;
    if (sel.kind === "spig") { push(); m.fk[key].spig[sel.i].d = Math.max(50, val); }
    else if (sel.kind === "rad") { push(); m.f[vw].round[sel.i] = val; m.f[vw].rtyped[sel.i] = true; }
    else if (sel.kind === "esz") { push(); m.f[vw].esz[sel.i] = val; m.f[vw].etyped[sel.i] = true; }
    else if (sel.kind === "axis") { push(); setDim(m, sel.a, Math.max(20, val)); }
    else if (sel.kind === "dim" || sel.kind === "line") {
      const err = sel.kind === "dim" ? setLeg(m, vw, sel.i, sel.ax, val) : setLen(m, vw, sel.i, val);
      if (err) { m = JSON.parse(before); remask(); st.bad = err; st.sel = null; return draw(); }
      st.hist.push(before);
    }
    remask();
    st.sel = null;
    draw();
  }
  function keyIn(k: string) {
    if (k === "del") st.entry = st.fresh ? "" : st.entry.slice(0, -1);
    else if (st.fresh) st.entry = k === "0" ? "" : k;
    else if (st.entry.length < 5 && !(k === "0" && !st.entry)) st.entry += k;
    st.fresh = false;
    const n = document.getElementById("dro-num");
    if (n) n.innerHTML = valHtml();
  }
  const numOpen = () => !!document.getElementById("dro-num");
  function lockTo(key: FK) {
    if (busy) return;
    busy = true;
    const c = st.cam, y0 = c.yaw, p0 = c.pitch, pn0 = [...c.pan], z0 = c.zoom;
    const p1 = ON[key][1];
    let y1 = ON[key][0];
    if (y1 === null) y1 = y0;
    y1 = y0 + ((y1 - y0 + 540) % 360) - 180;
    let i = 0;
    const N = 12;
    const tick = () => {
      i++;
      const t = i / N, e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      c.yaw = y0 + (y1! - y0) * e;
      c.pitch = p0 + (p1 - p0) * e;
      c.pan = [pn0[0] * (1 - e), pn0[1] * (1 - e)];
      c.zoom = z0 + (1 - z0) * e;
      shoot(1);
      paint();
      if (i < N) requestAnimationFrame(tick);
      else { busy = false; setTimeout(() => enter(key), 120); }
    };
    tick();
  }
  /** A quarter turn round, from the nearest corner on. */
  function turn(dy: number) {
    if (busy) return;
    busy = true;
    const c = st.cam, y0 = c.yaw, y1 = Math.round((y0 - 45) / 90) * 90 + 45 + dy;
    let i = 0;
    const N = 6;
    const tick = () => {
      i++;
      c.yaw = y0 + ((y1 - y0) * i) / N;
      if (i < N) { shoot(1); paint(); requestAnimationFrame(tick); }
      else { busy = false; draw(true); }
    };
    tick();
  }
  function enter(key: FK) {
    st.pick = null; st.view = "grid"; st.key = key; st.sel = null; st.tool = null; st.tmp = null; st.bad = ""; st.ask = null; st.hist = [];
    if (carry(m, key)) remask();
    draw();
  }
  /** The piece as it's kept, with its picture from where the 3D first sits. */
  function kept(): DrawOut {
    const p = toSizes(m, st.ins);
    let pic: string | null = null;
    try {
      const sh = render(m, { ...HOME_CAM, pan: [0, 0] }, masks, 2, CW, CH);
      /* its edges a point wider, so they still read where the sheet shows the picture small: a thumbnail of an offset
         or a transition came out a plain grey box (16 December 2026) */
      const B = sh.base, W = sh.cw, ed = new Uint8Array(W * sh.ch);
      for (let q = 0; q < W * sh.ch; q++) if (B[q * 4 + 3] && B[q * 4] === 5) ed[q] = 1;
      for (let q = 0; q < W * sh.ch; q++) if (ed[q]) for (const o of [1, W, W + 1]) if (q + o < W * sh.ch && B[(q + o) * 4 + 3]) B[(q + o) * 4] = B[(q + o) * 4 + 1] = B[(q + o) * 4 + 2] = 5;
      let x0 = sh.cw, y0 = sh.ch, x1 = -1, y1 = -1;
      for (let j = 0; j < sh.ch; j++) for (let i = 0; i < sh.cw; i++) if (sh.base[(j * sh.cw + i) * 4 + 3]) { x0 = Math.min(x0, i); y0 = Math.min(y0, j); x1 = Math.max(x1, i); y1 = Math.max(y1, j); }
      if (x1 >= 0) {
        const c = document.createElement("canvas"), pad = 4;
        c.width = x1 - x0 + 1 + pad * 2;
        c.height = y1 - y0 + 1 + pad * 2;
        const full = document.createElement("canvas");
        full.width = sh.cw;
        full.height = sh.ch;
        full.getContext("2d")!.putImageData(new ImageData(sh.base as Uint8ClampedArray<ArrayBuffer>, sh.cw, sh.ch), 0, 0);
        c.getContext("2d")!.drawImage(full, x0, y0, x1 - x0 + 1, y1 - y0 + 1, pad, pad, x1 - x0 + 1, y1 - y0 + 1);
        pic = c.toDataURL("image/png");
      }
    } catch {
      pic = null;
    }
    return { p, pic, qty: st.qty, note: st.note };
  }

  /* ---------- taps ---------- */
  /* A button works off the finger going down and up, as the grid does, not off the click iOS sends after: the first
     tap back on the 3D after a face was taken as a tap that only lands the page, and dropped (16 December 2026). A
     click is only taken from a keyboard (detail 0). The keys take the finger going down, so quick taps all land. */
  const onClick = (e: MouseEvent) => {
    if (e.detail) return;
    act((e.target as HTMLElement).closest("button"));
  };
  const act = (b: HTMLButtonElement | null) => {
    if (b?.disabled) return;
    const id = b?.id, sel = st.sel;
    if (b?.dataset.k) return keyIn(b.dataset.k);
    if (b?.dataset.turn) return turn(b.dataset.turn === "l" ? -90 : 90);
    if (b?.dataset.dim) {
      const a = b.dataset.dim as Ax;
      if (st.ask === a) { st.ask = null; return draw(); }
      const E = scene?.E ?? ext(m), D: Record<Ax, number> = { x: E.X, y: E.Y, z: E.Z };
      st.ask = a;
      st.entry = axSet(m, a) ? String(Math.round(D[a] * 2)) : "";
      st.fresh = true;
      return draw();
    }
    if (b?.dataset.corner && sel && sel.kind !== "dim" && sel.kind !== "axis") {
      push();
      const f = m.f[vOf(st.key)];
      if (b.dataset.corner === "sq") { delete f.round[sel.i]; delete f.rtyped[sel.i]; }
      else if (!f.round[sel.i]) {
        const n = f.pts.length, P = f.pts, i = sel.i;
        const l = Math.min(Math.hypot(P[i][0] - P[(i + n - 1) % n][0], P[i][1] - P[(i + n - 1) % n][1]), Math.hypot(P[i][0] - P[(i + 1) % n][0], P[i][1] - P[(i + 1) % n][1])) * f.k;
        f.round[i] = Math.max(25, Math.min(150, Math.floor((l * 0.9) / 25) * 25));
      }
      st.sel = null;
      remask();
      return draw();
    }
    if (b?.dataset.qty) { st.qty = Math.max(1, Math.min(999, st.qty + +b.dataset.qty)); return draw(); }
    if (id === "dro-ins") { st.ask = "ins"; return draw(); }
    if (b?.dataset.ins) { st.ins = b.dataset.ins; st.ask = null; return draw(); }
    if (id === "dro-note") { st.ask = "note"; return draw(); }
    if (id === "dro-notedone") { st.note = (document.getElementById("dro-notein") as HTMLTextAreaElement).value.trim().slice(0, 1000); st.ask = null; return draw(); }
    if (b?.dataset.j && st.pick) { push(); setFaceJoin(m, st.pick, b.dataset.j as DJoin); st.pick = null; remask(); return draw(true); }
    if (id === "dro-fj") { st.sel = null; st.pick = st.pick ? null : st.key; return draw(); }
    if (b?.dataset.j && sel) {
      push();
      const f = m.f[vOf(st.key)], j = b.dataset.j as DJoin;
      if (sel.kind === "side") { f.ends[sel.i] = j; if (SIZED(j) && !f.esz[sel.i]) f.esz[sel.i] = TURN_MM; }
      else if (sel.kind === "part") m.fk[st.key].parts[sel.i].join = j;
      remask();
      st.sel = null;
      return draw();
    }
    if (id === "dro-setnum") return setNum();
    if (id === "dro-close") { st.sel = null; st.ask = null; st.pick = null; return draw(); }
    if (id === "dro-drawface" && st.pick) return enter(st.pick);
    if (id === "dro-reset") { m = freshModel(); st.ask = null; st.qty = 1; st.ins = "Nude"; st.note = ""; remask(); return draw(true); }
    if (id === "dro-vbtn" && b?.dataset.face) return lockTo(b.dataset.face as FK);
    if (id === "dro-done") { st.view = "solid"; st.tool = null; st.tmp = null; st.bad = ""; st.sel = null; st.ask = null; return draw(true); }
    if (id === "dro-cancel") return send(null);
    if (id === "dro-save") return send(kept());
    if (id === "dro-undo") { undo(); return draw(); }
    if (id === "dro-again") {
      push();
      const v = vOf(st.key), gb = placeOf(m, v), k0 = m.f[v].k;
      m.f[v] = nf();
      if (gb && (Object.keys(m.f) as View[]).some((o) => o !== v && m.f[o].closed)) { m.f[v].ghost = gb; m.f[v].k = k0; }
      for (const k of KV[v]) m.fk[k] = nk();
      st.tool = null; st.tmp = null; st.bad = ""; st.sel = null;
      remask();
      return draw();
    }
    if (id === "dro-line") { st.tool = st.tool === "line" ? null : "line"; st.tmp = null; st.sel = null; return draw(); }
    if (id === "dro-spig") {
      push();
      const v = vOf(st.key), f = m.f[v], bx = bb(f.pts);
      let c: V2 = [(bx.x0 + bx.x1) / 2, (bx.y0 + bx.y1) / 2];
      if (!pip(c[0], c[1], f.pts)) { const a = f.pts[0], b2 = f.pts[1], d = f.pts[2]; c = [(a[0] + b2[0] + d[0]) / 3, (a[1] + b2[1] + d[1]) / 3]; }
      const K = m.fk[st.key];
      K.spig.push({ p: c, d: Math.max(50, Math.min(150, Math.floor((Math.min(bx.x1 - bx.x0, bx.y1 - bx.y0) * f.k - 50) / 50) * 50)) });
      st.tool = null;
      openNum({ kind: "spig", i: K.spig.length - 1 }, K.spig[K.spig.length - 1].d);
      return draw();
    }
    if (id === "dro-rm" && sel && (sel.kind === "spig" || sel.kind === "line")) {
      push();
      const v = vOf(st.key), f = m.f[v];
      if (sel.kind === "spig") m.fk[st.key].spig.splice(sel.i, 1);
      else {
        f.lines.splice(sel.i, 1);
        f.typed = Object.fromEntries(Object.entries(f.typed).filter(([k]) => k[0] === "s"));
        for (const k of KV[v]) m.fk[k].parts = [];
      }
      st.sel = null;
      remask();
      return draw();
    }
  };
  const onKey = (e: KeyboardEvent) => {
    if (!numOpen() || (e.target as HTMLElement).id === "dro-notein") return;
    if (/^[0-9]$/.test(e.key)) { e.preventDefault(); keyIn(e.key); }
    else if (e.key === "Backspace") { e.preventDefault(); keyIn("del"); }
    else if (e.key === "Enter") { e.preventDefault(); setNum(); }
    else if (e.key === "Escape") { st.sel = null; st.ask = null; draw(); }
  };

  /* ---------- fingers: one turns the 3D, two pan and pinch; on a face, a spigot drags to where it goes ---------- */
  let dn: { x: number; y: number; yaw: number; pitch: number; moved: boolean } | null = null;
  let raf = 0, wt = 0;
  let gd: { i: number; x0: number; y0: number; r: DOMRect; snap: string; moved: boolean } | null = null;
  let gt: { id: number; x: number; y: number } | null = null;
  let two: { c: V2; d: number; pan: V2; zoom: number } | null = null;
  const bdn = new Map<number, { b: HTMLButtonElement; x: number; y: number }>();
  const ptrs = new Map<number, V2>();
  const frame = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; shoot(1); paint(); }); };
  const onDown = (e: PointerEvent) => {
    const bt = (e.target as Element).closest<HTMLButtonElement>("button");
    if (bt && pg.contains(bt)) {
      if (bt.dataset.k) { if (!bt.disabled) keyIn(bt.dataset.k); return; }
      bdn.set(e.pointerId, { b: bt, x: e.clientX, y: e.clientY });
      return;
    }
    const cv = (e.target as Element).closest("#dro-cv");
    if (cv && !busy) {
      ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      (cv as HTMLElement).setPointerCapture(e.pointerId);
      if (ptrs.size === 1) dn = { x: e.clientX, y: e.clientY, yaw: st.cam.yaw, pitch: st.cam.pitch, moved: false };
      else if (ptrs.size === 2) {
        const P = [...ptrs.values()];
        dn = null;
        two = { c: [(P[0][0] + P[1][0]) / 2, (P[0][1] + P[1][1]) / 2], d: Math.hypot(P[0][0] - P[1][0], P[0][1] - P[1][1]) || 1, pan: [...st.cam.pan], zoom: st.cam.zoom };
      }
      return;
    }
    // A tap on the grid is read off the finger going down and up, not off a click: iOS sends no click for a plain drawing like the grid.
    const g = (e.target as Element).closest("#dro-grid");
    if (!g || st.view !== "grid") return;
    gt = { id: e.pointerId, x: e.clientX, y: e.clientY };
    if (st.tool) return;
    const key = st.key, f = m.f[vOf(key)];
    if (!f.closed) return;
    const r = g.getBoundingClientRect(), dx = ((e.clientX - r.left) * GW) / r.width, y = ((e.clientY - r.top) * GH) / r.height, x = FACE[key].flip ? GW - dx : dx;
    const i = m.fk[key].spig.findIndex((s) => Math.hypot(x - s.p[0], y - s.p[1]) <= Math.max(16, s.d / 2 / f.k));
    if (i < 0) return;
    gd = { i, x0: e.clientX, y0: e.clientY, r, snap: snapShot(), moved: false };
    (g as Element & { setPointerCapture(id: number): void }).setPointerCapture(e.pointerId);
  };
  const onMove = (e: PointerEvent) => {
    if (ptrs.has(e.pointerId)) {
      ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      if (two && ptrs.size >= 2) {
        const P = [...ptrs.values()], c: V2 = [(P[0][0] + P[1][0]) / 2, (P[0][1] + P[1][1]) / 2], d = Math.hypot(P[0][0] - P[1][0], P[0][1] - P[1][1]);
        st.cam.pan = [two.pan[0] + c[0] - two.c[0], two.pan[1] + c[1] - two.c[1]];
        st.cam.zoom = Math.max(0.5, Math.min(4, (two.zoom * d) / two.d));
        frame();
        return;
      }
    }
    if (gd) {
      if (!gd.moved && Math.hypot(e.clientX - gd.x0, e.clientY - gd.y0) < 6) return;
      gd.moved = true;
      const key = st.key, f = m.f[vOf(key)], dx = ((e.clientX - gd.r.left) * GW) / gd.r.width, y = ((e.clientY - gd.r.top) * GH) / gd.r.height, x = FACE[key].flip ? GW - dx : dx;
      if (pip(x, y, f.pts)) {
        m.fk[key].spig[gd.i].p = [x, y];
        const gw = document.getElementById("dro-gw")!, old = gw.firstElementChild as HTMLElement, ow = old.style.width, oh = old.style.height, om = old.style.marginTop;
        gw.innerHTML = gridSvg(key);
        const nw = gw.firstElementChild as HTMLElement;
        nw.style.width = ow;
        nw.style.height = oh;
        nw.style.marginTop = om;
        gd.r = nw.getBoundingClientRect();
      }
      return;
    }
    if (!dn) return;
    const dx = e.clientX - dn.x, dy = e.clientY - dn.y;
    if (!dn.moved && Math.hypot(dx, dy) < 7) return;
    dn.moved = true;
    st.cam.yaw = dn.yaw - dx * 0.6;
    st.cam.pitch = Math.max(-80, Math.min(80, dn.pitch + dy * 0.6));
    frame();
  };
  const endPtr = (e: PointerEvent) => {
    if (!ptrs.has(e.pointerId)) return false;
    ptrs.delete(e.pointerId);
    if (two) { if (!ptrs.size) { two = null; dn = null; draw(true); } return true; }
    return false;
  };
  const onUp = (e: PointerEvent) => {
    const bd = bdn.get(e.pointerId);
    if (bd) {
      bdn.delete(e.pointerId);
      /* the page may have been drawn again under the finger: the button is found again where the finger came up */
      const at = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLButtonElement>("button");
      if (Math.hypot(e.clientX - bd.x, e.clientY - bd.y) < 10 && at && (at === bd.b || (at.id && at.id === bd.b.id))) act(at);
      return;
    }
    if (endPtr(e)) return;
    const t = gt;
    gt = null;
    if (gd) { const d = gd; gd = null; if (d.moved) { st.hist.push(d.snap); draw(); return; } }
    if (t) {
      const g = document.getElementById("dro-grid");
      if (!g || t.id !== e.pointerId || Math.hypot(e.clientX - t.x, e.clientY - t.y) >= 10) return;
      const r = g.getBoundingClientRect();
      gridTap(((e.clientX - r.left) * GW) / r.width, ((e.clientY - r.top) * GH) / r.height);
      return;
    }
    if (!dn) return;
    const d = dn;
    dn = null;
    const cv = document.getElementById("dro-cv");
    if (!cv || !scene) return;
    if (d.moved) return draw(true);
    const r = cv.getBoundingClientRect(), i = Math.floor(((e.clientX - r.left) * scene.cw) / r.width), j = Math.floor(((e.clientY - r.top) * scene.ch) / r.height);
    const f = scene.fid[j * scene.cw + i];
    if (f) { st.ask = null; lockTo(K6[f]!); }
  };
  const onWheel = (e: WheelEvent) => {
    if (!(e.target as Element).closest("#dro-cv")) return;
    e.preventDefault();
    if (e.ctrlKey) st.cam.zoom = Math.max(0.5, Math.min(4, st.cam.zoom * Math.exp(-e.deltaY * 0.01)));
    else st.cam.pan = [st.cam.pan[0] - e.deltaX, st.cam.pan[1] - e.deltaY];
    frame();
    clearTimeout(wt);
    wt = window.setTimeout(() => draw(true), 200);
  };
  pg.addEventListener("click", onClick);
  pg.addEventListener("pointerdown", onDown);
  pg.addEventListener("pointermove", onMove);
  pg.addEventListener("pointerup", onUp);
  pg.addEventListener("pointercancel", (e) => { gt = null; bdn.delete(e.pointerId); endPtr(e); });
  pg.addEventListener("wheel", onWheel, { passive: false });
  document.addEventListener("keydown", onKey);
  draw(true);

  return {
    /** Opens a piece to change, or starts a new one. */
    load(i: DrawIn) {
      m = i.p ? fromSizes(i.p) : freshModel();
      fitAll(m);
      st.ins = i.p?.ins ?? "Nude";
      st.qty = Math.max(1, Math.min(999, i.qty ?? 1));
      st.note = i.note ?? "";
      st.view = "solid"; st.pick = null; st.sel = null; st.ask = null; st.hist = []; st.cam = { ...HOME_CAM, pan: [0, 0] };
      remask();
      draw(true);
    },
    destroy() {
      pg.removeEventListener("click", onClick);
      pg.removeEventListener("pointerdown", onDown);
      pg.removeEventListener("pointermove", onMove);
      pg.removeEventListener("pointerup", onUp);
      pg.removeEventListener("pointercancel", endPtr);
      pg.removeEventListener("wheel", onWheel);
      document.removeEventListener("keydown", onKey);
      cancelAnimationFrame(raf);
      clearTimeout(wt);
      pg.innerHTML = "";
    },
  };
}
