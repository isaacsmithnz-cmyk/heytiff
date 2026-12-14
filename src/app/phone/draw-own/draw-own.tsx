"use client";

import { useEffect, useRef } from "react";
import { mountDrawOwn, type DrawIn, type DrawOut } from "./ui";

/* DRAW YOUR OWN IN THE APP (ui.ts holds how it works). The page says "ready" through the web view's bridge, the app
   hands it the piece to change (or none for a new one) by calling `window.heytiffDraw`, and when it's saved or put
   away the page hands back `{"draw": …}`: the piece's faces with its picture, or null. In a frame (the app's web
   build) the same go by posted messages, `{ heytiffDraw }` in and `{ heytiffDraw: … }` out. */

declare global {
  interface Window {
    heytiffDraw?: (p: DrawIn) => void;
    ReactNativeWebView?: { postMessage: (m: string) => void };
  }
}

export function DrawOwn() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const tell = (m: "ready" | { draw: DrawOut }) => {
      window.ReactNativeWebView?.postMessage(typeof m === "string" ? m : JSON.stringify(m));
      if (window.parent !== window) window.parent.postMessage({ heytiffDraw: m }, "*");
    };
    const ui = mountDrawOwn(el, (o) => tell({ draw: o }));
    const onMessage = (e: MessageEvent) => {
      const d: unknown = e.data;
      if (d && typeof d === "object" && "heytiffDraw" in d && d.heytiffDraw && typeof d.heytiffDraw === "object") ui.load(d.heytiffDraw as DrawIn);
    };
    window.heytiffDraw = (p) => ui.load(p ?? {});
    window.addEventListener("message", onMessage);
    tell("ready");
    return () => {
      window.removeEventListener("message", onMessage);
      delete window.heytiffDraw;
      ui.destroy();
    };
  }, []);
  return <main className="dro" ref={ref} />;
}
