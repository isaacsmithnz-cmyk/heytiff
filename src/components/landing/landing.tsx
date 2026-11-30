"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { Chevron, Wordmark } from "@/components/logo";
import { startStage } from "./stage";

/* THE FRONT PAGE, for anyone signed out. The mock is
   https://claude.ai/artifact/3EULxmUxfohgv68CXZE8fj (Isaac, 29 November
   2026), the loud page of 26 November laid out again:

   - THE FIRST SCREEN IS ONE OBJECT ON ONE WORD. On plain black, the mark
     stands on the crest of a lit horizon, HeyTiff runs across the bottom,
     whole, and the few words sit at the top ("Just layout don't copy while
     thing. Use horizon too", "just plain background for now"). One Sign in,
     at the top right, on every screen ("just one sign In button needed",
     "sign in top right").
   - SEVEN PARTS THROUGH A WORKING DAY, each a time, a giant word, and one of
     the app's screens with made-up work: the real screens where there are
     ones to show, and Plans in, Checked and Wrap up drawn in the app's style
     ("add some more features to the page", "make the features bigger").
     Checked is Tiff's check on the quote's paperwork, never a photo check.
   - THE FLIGHT is the stage's (./stage): the boomerang waits in her hand
     until you scroll, then flies one lap of her flight through the parts
     with the camera on it, and lands home on the last screen.

   NO CREATE ACCOUNT. New businesses join by invitation for now ("lock
   create account for now"). Sign-up itself stays open at Auth0: an
   invitation's link opens its sign-up tab (invite/accept), and the phone
   sets up a business from its own screens (#1728).

   This page sits outside the app's frame and is named as such in
   docs/design.md, under Named exemptions: its type is display type, its
   ground is the ink, its horizon is lit, and its mark moves. Every name and
   figure on it is made up.

   THE MARK IS AT THE BACK. Every word is in front of it ("Any text, it
   should always be behind it" meant the mark stands behind nothing; it
   stands in front of the giant words and behind the words you read). Each
   scene pins its screen while its stretch of the page scrolls past, and
   sets --p: -1 coming in, 0 in the middle, 1 leaving. */

/* the phone's layout runs at this width and under */
const NARROW = 760;
/* the first screen's horizon crests this far down, wide and narrow */
const CREST = { wide: 0.6, narrow: 0.7 };
const FIRST_HEIGHT = 1.7;
/* each scene's open side for the boomerang (the words on the other), and its hour on the chrome, as palette tokens */
const SIDES = [0, 1, -1, 1, -1, 1, -1, 1, 0] as const;
const HOURS = [null, "--yellow", "--blue", "--pink-card", "--orange", "--green", "--orange-card", "--purple-w", null] as const;

const GUTTER: CSSProperties = {
  paddingLeft: "max(24px, env(safe-area-inset-left, 0px))",
  paddingRight: "max(24px, env(safe-area-inset-right, 0px))",
};
const DISPLAY: CSSProperties = { letterSpacing: "-0.055em", lineHeight: 0.85 };
/* words read over the stage carry a dark shadow, so they hold over the lit chrome */
const OVER_LIGHT: CSSProperties = { textShadow: "0 1px 2px rgba(0,0,0,.6), 0 2px 16px rgba(0,0,0,.7)" };

/** `open`: where a signed-in visitor goes from here (the front page at
    /about, reached from the app's mark): it stands where Sign in would, as
    Open HeyTiff, and the invitation notes go, as they are already in
    (Isaac, 30 November 2026: "clicking the tiff symbol in top left should
    bring you to tiff landing"). */
export function Landing({ open }: { open?: string } = {}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const at = useRef(0);
  const [flat, setFlat] = useState(false);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
    const list = Array.from(root.current?.querySelectorAll<HTMLElement>("[data-scene]") ?? []);
    if (list.length === 0) return;
    const onScroll = () => {
      const vh = window.innerHeight, y = window.scrollY;
      for (const el of list) {
        const r = el.getBoundingClientRect(), c = r.top + r.height / 2;
        const p = clamp((vh / 2 - c) / (r.height / 2 + vh / 2), -1, 1);
        el.style.setProperty("--p", reduced ? "0" : p.toFixed(4));
        /* the last screen's design rises from behind the horizon as it arrives */
        if (el === list[list.length - 1]) {
          const t = clamp((p + 0.8) / 0.6, 0, 1);
          el.style.setProperty("--t", reduced ? "1" : (1 - Math.pow(1 - t, 3)).toFixed(4));
        }
      }
      let i = 0;
      while (i < list.length - 1 && y >= list[i + 1].offsetTop) i++;
      const span = (list[i + 1]?.offsetTop ?? list[i].offsetTop + list[i].offsetHeight) - list[i].offsetTop;
      at.current = i + clamp((y - list[i].offsetTop) / span, 0, 1);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);

    let stop: (() => void) | null = null, gone = false;
    if (canvas.current && typeof WebGLRenderingContext !== "undefined") {
      const css = getComputedStyle(document.documentElement);
      startStage(canvas.current, {
        scene: () => at.current,
        sides: SIDES,
        lights: HOURS.map((t) => (t ? css.getPropertyValue(t).trim() || null : null)),
        crest: CREST,
        firstHeight: FIRST_HEIGHT,
        narrowAt: NARROW,
        reduced,
      })
        .then((s) => {
          if (gone) s?.();
          else if (s) stop = s;
          else setFlat(true);
        })
        .catch(() => setFlat(true));
    } else setFlat(true);
    return () => {
      gone = true;
      stop?.();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  return (
    <div ref={root} className="relative bg-[var(--ink)] text-[var(--white)] antialiased [overflow-x:clip]">
      <canvas ref={canvas} aria-hidden="true" className="pointer-events-none fixed inset-0 z-[1] block h-full w-full" />

      <header className="fixed inset-x-0 top-0 z-[6] flex items-center justify-between py-4" style={{ ...GUTTER, top: "env(safe-area-inset-top, 0px)" }}>
        <Link href={open ? "/about" : "/"} className="inline-flex items-center gap-2 text-xl font-bold" aria-label="HeyTiff">
          <Chevron size={26} decorative />
          <Wordmark inkColor="var(--white)" />
        </Link>
        <SignIn open={open} />
      </header>

      <main>
        {/* THE FIRST SCREEN: the mark on the horizon's crest, HeyTiff across the bottom */}
        <section data-scene={0} className="relative" style={{ height: `${FIRST_HEIGHT * 100}vh` }}>
          <div className="sticky top-0 z-0 h-screen overflow-hidden [height:100svh] [--crest:60vh] max-[760px]:[--crest:70vh]">
            <Horizon top="var(--crest)" />
            <p
              aria-hidden="true"
              className="absolute inset-x-0 m-0 whitespace-nowrap text-center font-bold"
              style={{ bottom: "max(12px, 1.5vh)", letterSpacing: "-0.06em", lineHeight: 1.24, fontSize: "min(calc((100vw - 48px) / 3.16 * .8), 30vh)" }}
            >
              HeyTiff
            </p>
            {flat ? (
              <span className="absolute left-1/2 w-[min(36vw,220px)] -translate-x-1/2 -translate-y-full text-[var(--white)]" style={{ top: "var(--crest)" }}>
                <Chevron size={220} className="h-auto w-full" decorative />
              </span>
            ) : null}
          </div>
          <div className="sticky top-0 z-[2] -mt-[100vh] h-screen overflow-hidden [height:100svh] [margin-top:-100svh]" style={GUTTER}>
            <div className="absolute left-1/2 top-[calc(64px+4vh)] flex w-[min(520px,calc(100%-32px))] -translate-x-1/2 flex-col items-center gap-4 text-center max-[760px]:top-[calc(64px+2vh)]" style={{ opacity: "calc(1 - max(var(--p, 0), 0) * 2.5)" }}>
              <h1 className="m-0 text-balance text-xl font-semibold max-[760px]:text-base">The office for a trade business, with Tiff to run it.</h1>
              {open ? null : (
                <span className="hidden max-[760px]:block">
                  <Invitation />
                </span>
              )}
            </div>
            {open ? null : (
              <p className="absolute m-0 text-[13px] font-semibold leading-[18px] text-white/60 max-[760px]:hidden" style={{ top: "calc(64px + 4vh)", left: "max(24px, env(safe-area-inset-left, 0px))", opacity: "calc(1 - max(var(--p, 0), 0) * 2.5)" }}>
                <b className="block font-semibold text-[var(--white)]">Invitation only</b>
                New businesses join
                <br />
                by invitation for now.
              </p>
            )}
          </div>
        </section>

        <Part i={1} word="Clock on." when="9:00 am" lede={<>Time lands on the job. <span className="text-white/60">Booked against actual, as your team arrives and leaves.</span></>}>
          <Handset>
            <Image loading="eager" src="/landing/today.jpg" width={600} height={763} alt="Today on the HeyTiff phone app: the clock, and the day's jobs booked against what actually happened" className="block h-auto w-full rounded-t-[32px]" />
          </Handset>
        </Part>
        <Part i={2} right wide word="Book it." when="11:30 am" lede={<>Every job in one place. <span className="text-white/60">Its site, stage, visits and everything said about it.</span></>}>
          <Screen wide={{ src: "/landing/job.jpg", w: 1600, h: 840 }} narrow={{ src: "/landing/job-n.jpg", w: 900, h: 745 }} alt="A job in HeyTiff: its stage, the next visit and the activity feed" />
        </Part>
        <Part i={3} word="Plans in." when="1:15 pm" lede={<>Send her the plans. <span className="text-white/60">She reads the rooms and their sizes off the drawings.</span></>}>
          <Plan />
        </Part>
        <Part i={4} right wide word="Quote it." when="2:30 pm" lede={<>Tell Tiff the job. <span className="text-white/60">She prices it from your own book and writes the proposal.</span></>}>
          <Screen wide={{ src: "/landing/quote.jpg", w: 1600, h: 840 }} narrow={{ src: "/landing/quote-n.jpg", w: 900, h: 635 }} alt="A quote in HeyTiff: Tiff's working beside the total, $34,030 ex GST, with units, materials, labour and profit" />
        </Part>
        <Part i={5} word="Checked." when="3:10 pm" lede={<>Tiff checks the quote before it goes. <span className="text-white/60">What’s promised on the paper is priced, and every figure matches.</span></>}>
          <Checked />
        </Part>
        <Part i={6} right word="Wrap up." when="5:30 pm" lede={<>Wrap up the day. <span className="text-white/60">Hours, materials and notes in one go, and the team’s time to approve.</span></>}>
          <WrapUp />
        </Part>
        <Part i={7} wide word="Covered." when="7:40 pm" lede={<>Your team and your vans, covered. <span className="text-white/60">Everyone’s details and hours, and every van’s kilometres to its next service.</span></>}>
          <div className="relative">
            <Win>
              <Image loading="eager" src="/landing/staff.jpg" width={1332} height={698} alt="A team member's page in HeyTiff: contact, emergency contact and employment beside the week's hours and activity" className="block h-auto w-full" />
            </Win>
            <div className="relative ml-auto mt-[-30%] w-[72%]">
              <Win>
                <Image loading="eager" src="/landing/vehicle.jpg" width={1332} height={698} alt="A van's Service tab in HeyTiff: the next service at 215,044 km and the odometer over the last 12 months" className="block h-auto w-full" />
              </Win>
            </div>
          </div>
        </Part>

        {/* THE LAST SCREEN: the boomerang lands home, and a design rises from behind the horizon */}
        <section data-scene={8} className="relative" style={{ height: "130vh" }}>
          <div className="sticky top-0 z-0 h-screen overflow-hidden [height:100svh]" />
          <div
            className="sticky top-0 z-[2] -mt-[100vh] flex h-screen flex-col items-center gap-3.5 overflow-hidden pt-[27vh] text-center [--rw:min(640px,88vw,70vh)] [height:100svh] [margin-top:-100svh] max-[760px]:pt-[29vh] max-[760px]:[--rw:94vw] [--rise:48vh] max-[760px]:[--rise:56vh]"
            style={GUTTER}
          >
            <div className="relative z-[3] flex flex-col items-center gap-3.5">
              <h2 className="m-0 font-bold" style={{ fontSize: "clamp(36px, 6vw, 72px)", lineHeight: 1, letterSpacing: "-0.045em" }}>
                Tiff’s on.
              </h2>
              <SignIn big open={open} />
              {open ? null : <Invitation />}
            </div>
            <div className="absolute left-1/2 z-[1] w-[var(--rw)] -translate-x-1/2 [perspective:1600px]" style={{ top: "var(--rise)" }}>
              <div
                className="origin-bottom overflow-hidden rounded-xl bg-[var(--white)] shadow-[0_0_0_1px_rgba(255,255,255,.18),0_-10px_60px_rgba(220,224,232,.18)]"
                style={{ transform: "rotateX(calc(30deg - 22deg * var(--t, 1))) translateY(calc((1 - var(--t, 1)) * 70%))" }}
              >
                <Image loading="eager" src="/landing/design.jpg" width={1100} height={680} alt="A house designed in 3D in HeyTiff's Studio, with its units labelled" className="block h-auto w-full" />
              </div>
            </div>
            <Horizon top="calc(var(--rise) + var(--rw) * .53)" z="z-[2]" />
          </div>
        </section>
      </main>

      <footer className="relative z-[3] flex flex-wrap items-center justify-between gap-4 border-t border-white/10 bg-[var(--ink)] py-6 text-[13px] leading-[18px] text-white/60" style={GUTTER}>
        <span>HeyTiff is run from New South Wales, Australia. Works with ServiceM8 and Xero.</span>
        <nav className="flex flex-wrap gap-1" aria-label="About HeyTiff">
          <FootLink href="/privacy">Privacy</FootLink>
          <FootLink href="/terms">Terms</FootLink>
          <FootLink href="/support">Support</FootLink>
          {/* the quiet staff door: HQ 404s for anyone not on the allowlist, and returnTo lands staff in /hq */}
          <FootLink href="/auth/login?returnTo=/hq">Staff HQ</FootLink>
        </nav>
      </footer>
    </div>
  );
}

/* ---- the layers ---- */

/* THE HORIZON: a dark world whose edge is lit, the one light on the page (law 22 keeps the frame's own light gone, not this) */
function Horizon({ top, z = "" }: { top: string; z?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`absolute left-1/2 size-[max(240vw,2600px)] -translate-x-1/2 rounded-full bg-[var(--ink)] shadow-[0_-1px_0_1px_rgba(255,255,255,.95),0_-6px_18px_rgba(255,255,255,.55),0_-40px_120px_rgba(214,218,228,.35),0_-120px_240px_rgba(160,168,184,.18)] ${z}`}
      style={{ top }}
    >
      <div className="absolute inset-0 rounded-full bg-[radial-gradient(60%_6%_at_50%_0%,rgba(255,255,255,.22),transparent_70%)]" />
    </div>
  );
}

function Part({ i, word, when, lede, right = false, wide = false, children }: { i: number; word: string; when: string; lede: ReactNode; right?: boolean; wide?: boolean; children: ReactNode }) {
  return (
    <section data-scene={i} className="relative" style={{ height: "200vh" }}>
      <div className="sticky top-0 z-0 h-screen overflow-hidden [height:100svh]">
        <p
          aria-hidden="true"
          className={`absolute m-0 whitespace-nowrap font-bold max-[760px]:!bottom-auto max-[760px]:!left-0 max-[760px]:!right-auto max-[760px]:top-[16vh] ${right ? "right-0" : "left-0"}`}
          style={{ ...DISPLAY, ...GUTTER, bottom: "3vh", fontSize: "clamp(80px, 19vw, 340px)", transform: right ? "translateX(calc(var(--p, 0) * 28vw - 6vw))" : "translateX(calc(var(--p, 0) * -28vw + 6vw))" }}
        >
          {word}
        </p>
      </div>
      <div
        className={`sticky top-0 z-[2] -mt-[100vh] flex h-screen items-start overflow-hidden pt-[calc(64px+5vh)] [height:100svh] [margin-top:-100svh] max-[760px]:items-end max-[760px]:justify-center max-[760px]:pb-[max(6vh,24px)] max-[760px]:pt-0 ${right ? "justify-end" : ""}`}
        style={GUTTER}
      >
        <div className={`flex flex-col gap-4 ${wide ? "w-[min(900px,60vw)] max-[760px]:w-full" : "w-[min(560px,100%)]"}`} style={{ transform: "translateY(calc(var(--p, 0) * -10vh))" }}>
          <p className="m-0 -mb-2 text-base font-semibold tabular-nums text-white/60" style={{ textShadow: "0 1px 8px rgba(0,0,0,.8)" }}>
            {when}
          </p>
          <h2 className="m-0 text-balance text-[28px] font-semibold leading-9 max-[760px]:text-xl" style={OVER_LIGHT}>
            {lede}
          </h2>
          {children}
        </div>
      </div>
    </section>
  );
}

function SignIn({ big = false, open }: { big?: boolean; open?: string }) {
  return (
    <a href={open ?? "/auth/login"} className={`flex items-center rounded-[10px] bg-[var(--blue)] text-sm font-semibold text-[var(--white)] ${big ? "h-11 px-6" : "h-9 px-4"}`}>
      {open ? "Open HeyTiff" : "Sign in"}
    </a>
  );
}

function Invitation() {
  return <p className="m-0 text-[13px] leading-[18px] text-white/60">New businesses join by invitation for now.</p>;
}

function FootLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="rounded-[10px] px-2 py-1.5 font-semibold text-[var(--white)] transition-[background-color] duration-[120ms] hover:bg-white/10">
      {children}
    </Link>
  );
}

/* ---- the app's own screens, with made-up work ---- */

const CARD = "rounded-2xl bg-[var(--white)] text-base text-[var(--ink)] shadow-[0_12px_32px_rgba(5,5,5,.16)] max-[760px]:text-[15px]";

function Win({ children }: { children: ReactNode }) {
  return <figure className="m-0 overflow-hidden rounded-xl bg-[var(--white)] shadow-[0_0_0_1px_rgba(255,255,255,.16),0_24px_64px_rgba(0,0,0,.55)]">{children}</figure>;
}

function Screen({ wide, narrow, alt }: { wide: { src: string; w: number; h: number }; narrow: { src: string; w: number; h: number }; alt: string }) {
  return (
    <Win>
      <Image loading="eager" src={wide.src} width={wide.w} height={wide.h} alt={alt} className="block h-auto w-full max-[760px]:hidden" />
      <Image loading="eager" src={narrow.src} width={narrow.w} height={narrow.h} alt="" aria-hidden="true" className="hidden h-auto w-full max-[760px]:block" />
    </Win>
  );
}

/* the phone in its frame, faded at the foot, as the Today screen is cropped */
function Handset({ children, whole = false }: { children: ReactNode; whole?: boolean }) {
  return (
    <figure
      className={`m-0 w-[min(340px,100%)] rounded-[40px] bg-[#141518] px-2 pt-2 shadow-[0_0_0_1px_rgba(255,255,255,.14),0_24px_64px_rgba(0,0,0,.55)] max-[760px]:w-[min(250px,64vw)] ${whole ? "pb-2" : "[mask-image:linear-gradient(#000_78%,transparent)]"}`}
    >
      {children}
    </figure>
  );
}

/* PLANS IN: the ground floor as the Studio draws it, ink on paper, each room read with its size */
function Plan() {
  const rooms: Array<[string, string, number, number]> = [
    ["Living", "6.2 × 4.8 m", 140, 92],
    ["Kitchen", "4.1 × 3.2 m", 340, 92],
    ["Bath", "2.4 × 2.1", 460, 66],
    ["Bed 1", "3.9 × 3.6 m", 110, 222],
    ["Bed 2", "3.4 × 3.1 m", 280, 222],
    ["Laundry", "2.6 × 2.0", 430, 212],
  ];
  return (
    <figure className={`${CARD} m-0 px-4 pb-3 pt-4`}>
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <b className="font-semibold">Ground floor</b>
        <span className="text-sm font-medium text-[var(--q)]">Read from A-101, Ashgrove, Lot 12</span>
      </div>
      <svg viewBox="0 0 520 300" role="img" aria-label="A ground floor plan with six rooms and their sizes" className="block h-auto w-full overflow-visible">
        <g stroke="var(--q)" strokeWidth="1">
          <line x1="20" y1="8" x2="500" y2="8" />
          <line x1="20" y1="3" x2="20" y2="13" />
          <line x1="500" y1="3" x2="500" y2="13" />
        </g>
        <text x="260" y="0" textAnchor="middle" fontSize="12" fill="var(--q)">11.8 m</text>
        <rect x="20" y="20" width="480" height="260" fill="none" stroke="var(--ink)" strokeWidth="6" />
        <path d="M260 20V90M260 118V170M20 170H90M118 170H260H330M358 170H500M200 170V280M360 170V280M420 20V64M420 92V120H500M360 120H420" fill="none" stroke="var(--ink)" strokeWidth="3" />
        <path d="M260 90a28 28 0 0 1 0 28M90 170a28 28 0 0 0 28 0M330 170a28 28 0 0 0 28 0M420 64a28 28 0 0 1 0 28" fill="none" stroke="var(--q)" strokeWidth="1.5" />
        {rooms.map(([name, sz, x, y]) => (
          <g key={name}>
            <text x={x} y={y} textAnchor="middle" fontSize="15" fontWeight="600" fill="var(--ink)">{name}</text>
            <text x={x} y={y + 18} textAnchor="middle" fontSize="12" fontWeight="500" fill="var(--blue)">{sz}</text>
          </g>
        ))}
      </svg>
    </figure>
  );
}

/* CHECKED: the proposal with Tiff's two marks on it, and what she says */
function Checked() {
  /* the last two lines stay off a phone, so the paper fits under its words */
  const lines: Array<[string, string, boolean, boolean]> = [
    ["Living, ducted unit, 7.1 kW", "8.0 kW priced", true, false],
    ["Bed 1, ceiling cassette", "$2,940.00", false, false],
    ["Bed 2, ceiling cassette", "Not priced", true, false],
    ["Studio, wall split", "$1,860.00", false, true],
    ["Exhaust fans, 3", "$870.00", false, true],
  ];
  return (
    <div className={`${CARD} overflow-hidden`}>
      <div className="px-4 pt-4">
        <div className="mb-2 flex items-baseline justify-between gap-3">
          <b className="font-semibold">Proposal</b>
          <span className="text-sm font-medium text-[var(--q)]">Ashgrove, Lot 12</span>
        </div>
        {lines.map(([what, figure, flag, wideOnly]) => (
          <div key={what} className={`flex justify-between gap-3 border-t border-[var(--line)] py-2.5 ${flag ? "pl-3 shadow-[inset_3px_0_0_var(--orange)]" : ""} ${wideOnly ? "max-[760px]:hidden" : ""}`}>
            <span>{what}</span>
            <span className={`tabular-nums ${flag ? "font-semibold text-[var(--orange-w)]" : ""}`}>{figure}</span>
          </div>
        ))}
      </div>
      <div className="mt-1 flex items-start gap-3 bg-[#141518] px-4 py-3.5">
        <Chevron size={24} className="mt-0.5 shrink-0 text-[var(--white)]" decorative />
        <p className="m-0 text-[15px] leading-[22px] text-white/60">
          <b className="font-semibold text-[var(--white)]">Two to fix before it goes.</b> Bed 2’s cassette is on the paper but not priced, and the living unit says 7.1 kW where 8.0 kW is priced. The other 24 lines match.
        </p>
      </div>
    </div>
  );
}

/* WRAP UP: the phone's end of the day, each person's hours as a bar */
function WrapUp() {
  const team: Array<[string, string, number]> = [
    ["Sam Reid", "8h 12m", 82],
    ["Jo Mills", "7h 58m", 80],
  ];
  return (
    <Handset whole>
      <div className="flex flex-col gap-2.5 rounded-[32px] bg-[var(--white)] px-4 pb-4 pt-5 text-[var(--ink)] max-[760px]:gap-2 max-[760px]:px-3.5 max-[760px]:pt-4">
        <div className="flex flex-col">
          <span className="text-sm font-medium text-[var(--q)]">Friday</span>
          <b className="text-[22px] leading-7">Wrap up</b>
        </div>
        <div className="flex items-baseline justify-between gap-2">
          <span className="whitespace-nowrap text-[32px] font-bold leading-10 tabular-nums max-[760px]:text-[26px] max-[760px]:leading-8">16h 10m</span>
          <span className="text-sm font-medium text-[var(--q)]">2 on, Ashgrove</span>
        </div>
        {team.map(([who, hours, share]) => (
          <div key={who}>
            <span className="flex justify-between text-sm">
              <b className="font-semibold">{who}</b>
              <span className="tabular-nums">{hours}</span>
            </span>
            <i className="mt-1 block h-2 rounded bg-[var(--green-w)]" style={{ width: `${share}%` }} />
          </div>
        ))}
        <span className="mt-1 text-xs font-semibold text-[var(--q)] max-[760px]:hidden">Materials</span>
        <div className="flex flex-wrap gap-1.5 max-[760px]:hidden">
          {["20 m pair coil", "Isolator", "3 m duct"].map((m) => (
            <span key={m} className="rounded-full bg-[var(--bubble-them)] px-2.5 py-1 text-[13px] leading-[18px]">{m}</span>
          ))}
        </div>
        <span className="mt-1 flex h-11 items-center justify-center rounded-[10px] bg-[var(--blue)] font-semibold text-[var(--white)]">Approve hours</span>
      </div>
    </Handset>
  );
}
