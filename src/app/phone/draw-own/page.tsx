import type { Metadata, Viewport } from "next";
import "./draw-own.css";
import { DrawOwn } from "./draw-own";

/* Draw your own, for the HeyTiff app to show in a web view over its shop drawing (draw-own.tsx). Public like the
   phone's 3D: it reads nothing, and what it draws is only what the app hands it and what's tapped on it. */

export const metadata: Metadata = { title: "Draw your own", robots: { index: false, follow: false } };

/* fingers turn the 3D and tap corners, never zoom the page */
export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 1, userScalable: false, viewportFit: "cover" };

export default function Page() {
  return <DrawOwn />;
}
