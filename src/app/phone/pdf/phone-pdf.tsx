"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from "pdfjs-dist";
import { openSigned } from "./load-pdf";

/* THE PHONE'S MANUAL (Isaac, 30 October 2026, the manual screen's three
   ways, "B is good"): the manual itself under its search, its pages
   scrolling as in a PDF reader, two fingers to zoom. A search result moves
   it to its page with the words outlined.

   The page reads nothing, no session and no workspace. The app fetches the
   manual's short-lived link with its own token (api/mobile/library/[id]/file)
   and hands it in, with the page to show and the words to outline:
   - in the app, by calling `window.heytiffPdf` once the page says ready
     through the web view's bridge;
   - in a frame (the app's web build), by posting `{ heytiffPdf }`.
   It says back which page is on screen and how many there are. Only a link
   into HeyTiff's own storage is read, so a stranger handing it anything
   else is shown nothing. */

/** `bare`: the app's full screen, the pages to the screen's edges. */
export type PdfPosted = { url?: string; page?: number; marks?: string[]; bare?: boolean };
export type PdfSaid = { pdf: "ready" } | { pdf: "at"; page: number; pages: number } | { pdf: "failed" };

declare global {
  interface Window {
    heytiffPdf?: (p: PdfPosted) => void;
    ReactNativeWebView?: { postMessage: (m: string) => void };
  }
}

/** A signed link into HeyTiff's own storage, and nothing else. Pure but for the env. */
export function isOurs(url: string): boolean {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  return !!base && url.startsWith(`${base}/storage/v1/object/sign/`);
}

/** Where a word sits on its page, as fractions of the page. */
export type Box = { left: number; top: number; width: number; height: number };
type TextBit = { str?: string; transform?: number[]; width?: number };

/** pdf.js's Util.transform: one matrix after another. Pure. */
const times = (m: number[], t: number[]) => [
  m[0]! * t[0]! + m[2]! * t[1]!,
  m[1]! * t[0]! + m[3]! * t[1]!,
  m[0]! * t[2]! + m[2]! * t[3]!,
  m[1]! * t[2]! + m[3]! * t[3]!,
  m[0]! * t[4]! + m[2]! * t[5]! + m[4]!,
  m[1]! * t[4]! + m[3]! * t[5]! + m[5]!,
];

/** Where a searched word may sit: at the start of a word, so "duct" is in
    "ducted" but never "Product", and a number whole, so "42" isn't in "4220".
    A mark of several words allows any space between them. */
const whereSaid = (mark: string) => {
  const parts = mark.split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`(?<![\\p{L}\\p{N}])${parts.join("\\s+")}${/\d$/.test(mark) ? "(?!\\d)" : ""}`, "gu");
};

/** The outlines for the words searched, on a page's own text (Isaac, 1 November
    2026: "The search isn't perfect", every "air" and the "duct" of "Product"
    outlined for "Supply air duct"). What was searched, said together, is all
    that's outlined where the page says it; only where it doesn't are its words
    outlined one by one. Each outline is the run's share of its width where the
    words fall, across runs where they cross. Text a drawing was read into has
    no run on the page, so it has no outline. In reading order. Pure. */
export function boxesOf(items: readonly unknown[], marks: readonly string[], page: { transform: number[]; width: number; height: number }): Box[] {
  const said = [...new Set(marks.map((m) => m.trim().toLowerCase().replace(/\s+/g, " ")).filter((m) => m.length >= 2))];
  /* the page's runs as one string, a space between them */
  const runs: { from: number; to: number; t: number[]; w: number; h: number }[] = [];
  let text = "";
  for (const it of items as TextBit[]) {
    if (!it.str?.trim() || !it.transform) continue;
    const t = times(page.transform, it.transform);
    /* runs set across the page; a run turned on its side isn't outlined */
    if (Math.abs(t[1]!) > Math.abs(t[0]!)) continue;
    runs.push({ from: text.length, to: text.length + it.str.length, t, w: it.width ?? 0, h: Math.hypot(t[2]!, t[3]!) });
    text += `${it.str.toLowerCase()} `;
  }
  const boxesFor = (found: readonly string[]) => {
    const out: Box[] = [];
    for (const mark of found) {
      for (const m of text.matchAll(whereSaid(mark))) {
        const end = m.index + m[0].length;
        for (const r of runs) {
          const a = Math.max(m.index, r.from);
          const b = Math.min(end, r.to);
          if (b <= a || out.length >= 60) continue;
          const each = r.w / (r.to - r.from);
          out.push({ left: (r.t[4]! + each * (a - r.from)) / page.width, top: (r.t[5]! - r.h) / page.height, width: (each * (b - a)) / page.width, height: r.h / page.height });
        }
      }
    }
    return out.sort((x, y) => x.top - y.top || x.left - y.left);
  };
  const together = boxesFor(said.filter((m) => m.includes(" ")));
  return together.length > 0 ? together : boxesFor(said.filter((m) => !m.includes(" ")));
}

/** The part of a page the zoomed screen shows, as fractions of the page;
    null when the page is off it. Rects in the layout's own pixels. Pure. */
export function seenOf(page: { left: number; top: number; width: number; height: number }, screen: { left: number; top: number; width: number; height: number }): Box | null {
  const left = Math.max(page.left, screen.left);
  const top = Math.max(page.top, screen.top);
  const right = Math.min(page.left + page.width, screen.left + screen.width);
  const bottom = Math.min(page.top + page.height, screen.top + screen.height);
  if (right <= left || bottom <= top || !page.width || !page.height) return null;
  return { left: (left - page.left) / page.width, top: (top - page.top) / page.height, width: (right - left) / page.width, height: (bottom - top) / page.height };
}

const say = (m: PdfSaid) => {
  window.ReactNativeWebView?.postMessage(JSON.stringify(m));
  if (window.parent !== window) window.parent.postMessage({ heytiffPdf: m }, "*");
};

/** The most pixels a whole page is drawn with: about 24 MB of picture. */
const MOST_PIXELS = 6_000_000;

/** Pages waiting to be drawn, taking turns, the one nearest the page in view first. */
export type Turns = { seen: (n: number) => void; wait: (n: number, go: () => void) => () => void };

/** Turns at drawing pages, `most` at a time (bug 86, Isaac, 24 November 2026:
    "Pdf is glitching", a 298-page service manual blank at page 229). Every
    page near the screen used to start at once, so the page in view waited on
    the seven around it, and a fling through fifty pages started fifty. Now a
    page waits for a turn, the nearest to the page in view goes first, and a
    page scrolled past before its turn leaves without fetching or drawing
    anything. `wait` gives back the call that ends the turn, or leaves the
    queue: once is enough, twice does nothing. */
export function turnsOf(most: number): Turns {
  let busy = 0;
  let soon = false;
  /* the page in view */
  let at = 1;
  const waiting = new Set<{ n: number; go: () => void }>();
  const next = () => {
    soon = false;
    while (busy < most && waiting.size > 0) {
      let best: { n: number; go: () => void } | null = null;
      for (const w of waiting) if (!best || Math.abs(w.n - at) < Math.abs(best.n - at)) best = w;
      waiting.delete(best!);
      busy++;
      best!.go();
    }
  };
  return {
    seen(n) {
      at = n;
    },
    wait(n, go) {
      let state: "waiting" | "going" | "done" = "waiting";
      const w = {
        n,
        go: () => {
          state = "going";
          go();
        },
      };
      waiting.add(w);
      /* the pages mounted together all queue before any goes, so the nearest goes first */
      if (!soon) {
        soon = true;
        queueMicrotask(next);
      }
      return () => {
        if (state === "waiting") waiting.delete(w);
        else if (state === "going") {
          busy--;
          next();
        }
        state = "done";
      };
    },
  };
}

export function PhonePdf() {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [failed, setFailed] = useState(false);
  /* each page's height over its width: the first page's until it's read */
  const [ratios, setRatios] = useState<Record<number, number>>({});
  const [first, setFirst] = useState(1.414);
  const [near, setNear] = useState<Set<number>>(new Set());
  /* zoomed in: how far, and the part of each page on screen, drawn again at that sharpness once the fingers stop */
  const [zoom, setZoom] = useState<{ scale: number; seen: Record<number, Box> } | null>(null);
  /* where the app asked to go: a new `n` goes there again */
  const [want, setWant] = useState<{ page: number; marks: string[]; n: number } | null>(null);
  const [bare, setBare] = useState(false);
  /* the last of those whose words were brought into view, so a page drawn again doesn't pull you back */
  const [shown, setShown] = useState(0);
  const url = useRef<string | null>(null);
  const asked = useRef(0);
  const sheets = useRef(new Map<number, HTMLDivElement>());
  const [turns] = useState(() => turnsOf(2));

  /* the ground under the pages to the window's edges: a part the phone hasn't painted yet mid-fling is grey, not a white void */
  useEffect(() => {
    document.documentElement.style.background = "#dcdce1";
    document.body.style.background = "#dcdce1";
  }, []);

  const lost = useCallback(() => {
    setFailed(true);
    say({ pdf: "failed" });
  }, []);

  /* the handshake: ready, then whatever the app hands in */
  useEffect(() => {
    const take = (p: PdfPosted) => {
      if (typeof p.url === "string" && p.url !== url.current) {
        url.current = p.url;
        setDoc(null);
        setFailed(false);
        if (!isOurs(p.url)) return lost();
        void openSigned(p.url, lost).then(async (d) => {
          if (url.current !== p.url) return;
          const one = (await d.getPage(1)).getViewport({ scale: 1 });
          setFirst(one.height / one.width);
          setDoc(d);
        }, lost);
      }
      if (typeof p.bare === "boolean") {
        /* the same place on the same page once the edges have gone */
        const top = [...sheets.current.values()].find((el) => el.getBoundingClientRect().bottom > 0);
        const box = top?.getBoundingClientRect();
        const along = box ? -box.top / box.height : 0;
        setBare(p.bare);
        requestAnimationFrame(() => {
          const now = top?.getBoundingClientRect();
          if (now) window.scrollBy(0, now.top + along * now.height);
        });
      }
      if (typeof p.page === "number" || Array.isArray(p.marks)) {
        setWant({ page: Math.max(1, Math.floor(p.page ?? 1)), marks: (p.marks ?? []).filter((m) => typeof m === "string").slice(0, 12), n: ++asked.current });
      }
    };
    const onMessage = (e: MessageEvent) => {
      const d: unknown = e.data;
      if (d && typeof d === "object" && "heytiffPdf" in d && typeof d.heytiffPdf === "object" && d.heytiffPdf) take(d.heytiffPdf as PdfPosted);
    };
    window.heytiffPdf = take;
    window.addEventListener("message", onMessage);
    say({ pdf: "ready" });
    return () => {
      window.removeEventListener("message", onMessage);
      if (window.heytiffPdf === take) delete window.heytiffPdf;
    };
  }, [lost]);

  const pages = doc?.numPages ?? 0;

  /* zoomed in for the small print: once the fingers stop, the part of the
     page on screen is drawn again as sharp as the zoom, over the page. A
     whole page that sharp would be hundreds of megabytes; the part on screen
     is the screen's own pixels. */
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv || !pages) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const settle = () => {
      if (vv.scale < 1.2) return setZoom(null);
      /* the page's place is in the layout's pixels; the zoomed screen is a window onto them */
      const screen = { left: vv.offsetLeft, top: vv.offsetTop, width: vv.width, height: vv.height };
      const seen: Record<number, Box> = {};
      for (const [n, el] of sheets.current) {
        const r = el.getBoundingClientRect();
        const b = seenOf({ left: r.left, top: r.top, width: r.width, height: r.height }, screen);
        if (b) seen[n] = b;
      }
      setZoom({ scale: vv.scale, seen });
    };
    const on = () => {
      clearTimeout(t);
      t = setTimeout(settle, 200);
    };
    vv.addEventListener("resize", on);
    vv.addEventListener("scroll", on);
    window.addEventListener("scroll", on, { passive: true });
    return () => {
      clearTimeout(t);
      vv.removeEventListener("resize", on);
      vv.removeEventListener("scroll", on);
      window.removeEventListener("scroll", on);
    };
  }, [pages]);

  /* as it scrolls: the page in view, said to the app as it changes, and the
     pages within a screen and a half of it drawn, the rest left blank paper.
     ZOOMED IN TOO (bug 191, Isaac, 16 December 2026, in a manual: "Keeps
     glitching"): a zoomed page moves under the fingers without the window
     scrolling, so the page in view and the pages drawn stayed where the zoom
     began, and pages panned onto were blank paper. The part on screen is the
     zoomed window onto the layout, and a move of it is looked at too */
  useEffect(() => {
    if (!pages) return;
    let shown = 0;
    let drawn = "";
    const vv = window.visualViewport;
    const look = () => {
      const top = vv?.offsetTop ?? 0;
      const tall = vv?.height ?? window.innerHeight;
      const span = document.documentElement.clientHeight || window.innerHeight;
      let at = 1;
      const close: number[] = [];
      for (const [n, el] of sheets.current) {
        const r = el.getBoundingClientRect();
        if (r.top <= top + tall * 0.4 && n > at) at = n;
        if (r.bottom > top - 1.5 * span && r.top < top + tall + 1.5 * span) close.push(n);
      }
      turns.seen(at);
      if (at !== shown) say({ pdf: "at", page: (shown = at), pages });
      const key = close.sort((a, b) => a - b).join(",");
      if (key === drawn) return;
      drawn = key;
      setNear(new Set(close));
    };
    look();
    window.addEventListener("scroll", look, { passive: true });
    window.addEventListener("resize", look);
    vv?.addEventListener("scroll", look);
    vv?.addEventListener("resize", look);
    return () => {
      window.removeEventListener("scroll", look);
      window.removeEventListener("resize", look);
      vv?.removeEventListener("scroll", look);
      vv?.removeEventListener("resize", look);
    };
  }, [pages, turns]);

  /* asked for a page: there */
  useEffect(() => {
    if (!want || !pages) return;
    sheets.current.get(Math.min(want.page, pages))?.scrollIntoView({ block: "start" });
    /* drawn there now, not when the browser next gets round to saying it scrolled */
    window.dispatchEvent(new Event("scroll"));
  }, [want, pages]);

  const ratioOf = useCallback((n: number, r: number) => setRatios((was) => (was[n] === r ? was : { ...was, [n]: r })), []);

  if (failed) return <p style={{ margin: 24, font: "15px/22px system-ui, sans-serif", color: "#5f6a79" }}>This manual couldn&apos;t be opened here.</p>;
  return (
    <div style={{ minHeight: "100vh", background: "#dcdce1", padding: bare ? "0 0 24px" : "10px 12px 24px", display: "grid", gap: bare ? 6 : 10, alignContent: "start", overflowAnchor: "auto" }}>
      {Array.from({ length: pages }, (_, i) => i + 1).map((n) => (
        <div
          key={n}
          data-n={n}
          ref={(el) => {
            if (el) sheets.current.set(n, el);
            else sheets.current.delete(n);
          }}
          style={{ position: "relative", aspectRatio: `1 / ${ratios[n] ?? first}`, background: "#fff", boxShadow: "0 1px 6px rgba(5,5,5,.14)", overflow: "hidden" }}
        >
          {doc && near.has(n) ? (
            <Sheet
              doc={doc}
              n={n}
              turns={turns}
              zoom={zoom?.seen[n] ? { scale: zoom.scale, seen: zoom.seen[n]! } : null}
              marks={want && want.page === n ? want.marks : null}
              focus={want && want.page === n && want.n > shown ? want.n : 0}
              onFocused={setShown}
              onRatio={ratioOf}
            />
          ) : null}
        </div>
      ))}
    </div>
  );
}

/** One page drawn, with the words searched outlined on it. */
function Sheet({
  doc,
  n,
  turns,
  zoom,
  marks,
  focus,
  onFocused,
  onRatio,
}: {
  doc: PDFDocumentProxy;
  n: number;
  turns: Turns;
  zoom: { scale: number; seen: Box } | null;
  marks: string[] | null;
  focus: number;
  onFocused: (n: number) => void;
  onRatio: (n: number, r: number) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const close = useRef<HTMLCanvasElement>(null);
  const [read, setRead] = useState<{ said: string; boxes: Box[] }>({ said: "", boxes: [] });
  /* a page whose picture the phone took back to save memory is drawn again */
  const [again, setAgain] = useState(0);
  /* the part on screen zoomed, where it was last drawn sharp */
  const [sharp, setSharp] = useState<Box | null>(null);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const back = () => setAgain((a) => a + 1);
    el.addEventListener("contextrestored", back);
    return () => el.removeEventListener("contextrestored", back);
  }, []);

  /* the page drawn in its turn. Once drawn, pdf.js lets go of what it read
     to draw it, the page's pictures decoded; and a page scrolled away gives
     back its canvas there and then. Kept, every page passed held both, and
     a long manual ran the web view out of memory, its pages left blank. */
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let live = true;
    let task: RenderTask | null = null;
    let page: PDFPageProxy | null = null;
    const done = turns.wait(n, () => {
      void doc
        .getPage(n)
        .then((p) => {
          page = p;
          if (!live) return;
          const base = p.getViewport({ scale: 1 });
          onRatio(n, base.height / base.width);
          const across = (el.parentElement?.clientWidth ?? window.innerWidth) * (window.devicePixelRatio || 1);
          const scale = Math.min(across / base.width, Math.sqrt(MOST_PIXELS / (base.width * base.height)));
          const viewport = p.getViewport({ scale });
          el.width = Math.round(viewport.width);
          el.height = Math.round(viewport.height);
          task = p.render({ canvas: el, canvasContext: el.getContext("2d")!, viewport });
          return task.promise;
        })
        .catch(() => undefined)
        .finally(() => {
          done();
          page?.cleanup();
        });
    });
    return () => {
      live = false;
      task?.cancel();
      done();
      page?.cleanup();
      el.width = 0;
      el.height = 0;
    };
  }, [doc, n, onRatio, turns, again]);

  /* the part on screen, zoomed: drawn at the zoom's sharpness off the page,
     then laid exactly over it, so the last sharp part stays until the next
     is ready rather than going blank while it draws */
  const z = zoom ? `${zoom.scale}|${zoom.seen.left}|${zoom.seen.top}|${zoom.seen.width}|${zoom.seen.height}` : "";
  useEffect(() => {
    const el = close.current;
    if (!el) return;
    if (!z) {
      el.width = 0;
      el.height = 0;
      return;
    }
    const [scale, left, top, width, height] = z.split("|").map(Number) as [number, number, number, number, number];
    let live = true;
    let task: RenderTask | null = null;
    let page: PDFPageProxy | null = null;
    const off = document.createElement("canvas");
    void doc
      .getPage(n)
      .then((p) => {
        page = p;
        if (!live) return;
        const base = p.getViewport({ scale: 1 });
        /* the page as wide as it shows, in the phone's pixels at this zoom */
        const across = (el.parentElement?.clientWidth ?? window.innerWidth) * (window.devicePixelRatio || 1) * scale;
        const viewport = p.getViewport({ scale: across / base.width });
        off.width = Math.max(1, Math.round(viewport.width * width));
        off.height = Math.max(1, Math.round(viewport.height * height));
        task = p.render({
          canvas: off,
          canvasContext: off.getContext("2d")!,
          viewport,
          transform: [1, 0, 0, 1, -viewport.width * left, -viewport.height * top],
        });
        return task.promise.then(() => {
          if (!live) return;
          el.width = off.width;
          el.height = off.height;
          el.getContext("2d")?.drawImage(off, 0, 0);
          setSharp({ left, top, width, height });
        });
      })
      .catch(() => undefined)
      .finally(() => {
        off.width = 0;
        off.height = 0;
        page?.cleanup();
      });
    return () => {
      live = false;
      task?.cancel();
    };
  }, [doc, n, z]);

  const said = marks?.join("\u0000") ?? "";
  const boxes = said && read.said === said ? read.boxes : [];
  useEffect(() => {
    if (!said) return;
    let live = true;
    void doc
      .getPage(n)
      .then(async (p) => {
        const viewport = p.getViewport({ scale: 1 });
        const { items } = await p.getTextContent();
        if (live) setRead({ said, boxes: boxesOf(items, said.split("\u0000"), viewport) });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [doc, n, said]);

  /* asked for this page with words on it: the first of them brought into view */
  useEffect(() => {
    const el = canvas.current?.parentElement;
    const b = said && read.said === said ? read.boxes[0] : undefined;
    if (!focus || !el || !b) return;
    window.scrollTo({ top: window.scrollY + el.getBoundingClientRect().top + b.top * el.clientHeight - window.innerHeight * 0.3 });
    onFocused(focus);
  }, [focus, read, said, onFocused]);

  return (
    <>
      <canvas ref={canvas} style={{ display: "block", width: "100%", height: "100%" }} />
      <canvas
        ref={close}
        style={
          zoom && sharp
            ? { position: "absolute", left: `${sharp.left * 100}%`, top: `${sharp.top * 100}%`, width: `${sharp.width * 100}%`, height: `${sharp.height * 100}%` }
            : { display: "none" }
        }
      />
      {boxes.map((b, i) => (
        <span
          key={i}
          style={{
            position: "absolute",
            left: `calc(${b.left * 100}% - 3px)`,
            top: `calc(${b.top * 100}% - 2px)`,
            width: `calc(${b.width * 100}% + 6px)`,
            height: `calc(${b.height * 100}% + 4px)`,
            border: "2px solid #f97316",
            borderRadius: 3,
          }}
        />
      ))}
    </>
  );
}
