import type * as THREE_NS from "three";
import { CHEVRON_STROKES } from "@/components/logo";
import { FLIGHT, stretchedLapAt } from "@/lib/brand/tiff-flight-path";

/* THE FRONT PAGE'S STAGE: Tiff's mark in 3D, a pearl chevron and a metal
   boomerang, behind every word on the page. The mock is
   https://claude.ai/artifact/3EULxmUxfohgv68CXZE8fj (29 November 2026).

   THE PAGE IS ONE LAP OF HER FLIGHT (Isaac, 29 November 2026: "boomerang
   throws only when you start to scroll, chevron stays, camera locks on
   boomerang as it flies through the features. comes back to chevron at the
   bottom of the page"). The chevron stands on the first screen's horizon and
   never moves; it goes up with that screen as it scrolls away. The boomerang
   waits in her hand until you scroll, is thrown as you start, and the scroll
   picks where on the app's lap (lib/brand/tiff-flight-path) it is: close to
   her first, then wide. The camera goes with it through the parts, holding
   it on the side the words leave open, lit by that part's hour, and comes
   back to her for the last screen, where it lands home. It spins with the
   scroll, and a twentieth of a turn a second on its own while the page is
   still ("she should spin very slowly if page is not scrolling").

   The chevron is the logo's own outline (CHEVRON_STROKES), extruded and
   bevelled. The boomerang is its stroke's outline pressed into a flat blade,
   round at the tips and the outside of the elbow ("The app animation looks
   more like a boomerang"), not the tube it was.

   three.js is the one the Studio's 3D already uses, loaded only here. */

type THREE = typeof THREE_NS;

export type StageInput = {
  /** which scene is on screen, and how far into the next one: 1.5 is halfway from the second to the third */
  scene: () => number;
  /** for each scene, the side the words leave open for the boomerang: 1 on the right, -1 on the left, 0 for the first and last screens */
  sides: readonly number[];
  /** for each scene, the colour of its hour, lighting the chrome; null for none */
  lights: readonly (string | null)[];
  /** where the first screen's horizon crests, as a share of the screen's height down, wide and narrow */
  crest: { wide: number; narrow: number };
  /** how many screens tall the first scene is */
  firstHeight: number;
  /** the phone's layout runs at this width and under */
  narrowAt: number;
  reduced: boolean;
};

/* logo units (the 100 box) to the stage's */
const K = 0.028;
/* the throw goes out close to her, then wide once it is on the loop */
const NEAR_REACH = 1.3, FAR_REACH = 9;
/* turns over the whole page, with the scroll; and on its own, turns a second */
const TURNS = 16, IDLE_TURNS = 0.05;

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const smooth = (x: number) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** Starts the stage; resolves to its stop, or null where WebGL can't run (the page then shows the flat mark). */
export async function startStage(canvas: HTMLCanvasElement, input: StageInput): Promise<(() => void) | null> {
  const THREE: THREE = await import("three");
  let renderer: THREE_NS.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  } catch {
    return null;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 400);
  const D8 = 8;
  camera.position.set(0, 0, D8);

  /* THE ROOM THE CHROME REFLECTS: dark, with softboxes, so the mark is mostly
     shadow and its edges catch long white lines of light */
  const room = new THREE.Scene();
  room.add(new THREE.Mesh(new THREE.BoxGeometry(30, 30, 30), new THREE.MeshBasicMaterial({ color: 0x020202, side: THREE.BackSide })));
  const box = (w: number, h: number, x: number, y: number, z: number, v: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(v, v, v), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    room.add(m);
  };
  box(14, 1.6, 0, 9, 5, 6);
  box(1.4, 12, -10, 0, 3, 4);
  box(8, 0.8, 6, -5, 8, 3);
  box(2, 2, 8, 4, -6, 2);
  box(16, 5, -2, 5, 14, 1.4);
  box(3, 9, 9, 0, 12, 2.2);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(room, 0.02).texture;
  pmrem.dispose();
  scene.environment = env;
  /* a soft fill and a key from the top left, so the pearl reads white and not grey; the softboxes still draw its edges */
  scene.add(new THREE.HemisphereLight(0xffffff, 0x1c1c22, 0.7));
  const key = new THREE.DirectionalLight(0xfff8f2, 1.4);
  key.position.set(-4, 5, 6);
  scene.add(key);
  /* EACH PART'S HOUR on the chrome: a key from the front and a rim from behind, in its colour */
  const hourKey = new THREE.DirectionalLight(0xffffff, 0);
  hourKey.position.set(4, 5, 6);
  const hourRim = new THREE.DirectionalLight(0xffffff, 0);
  hourRim.position.set(-5, 3, -4);
  scene.add(hourKey, hourRim);
  const hours = input.lights.map((c) => new THREE.Color(c ?? "#ffffff"));
  const hourOn = input.lights.map((c) => (c ? 1 : 0));

  /* THE MARK, from the logo's own numbers, centred on the chevron's middle */
  const CX = 56, CY = 50;
  const at = (x: number, y: number) => new THREE.Vector2((x - CX) * K, -(y - CY) * K);
  const outline = CHEVRON_STROKES[0].d.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
  const corners: THREE_NS.Vector2[] = [];
  for (let i = 0; i + 1 < outline.length; i += 2) corners.push(at(outline[i], outline[i + 1]));
  const chevGeo = new THREE.ExtrudeGeometry(new THREE.Shape(corners), {
    depth: 0.32, bevelEnabled: true, bevelThickness: 0.09, bevelSize: 0.085, bevelSegments: 8, curveSegments: 4,
  });
  chevGeo.translate(0, 0, -0.16);
  /* THE LOGO'S COLOURS on the ink: the chevron a pearl white and the
     boomerang a metal grey (Isaac, 27 November 2026), lit by the same room */
  const chrome = new THREE.MeshPhysicalMaterial({
    color: 0xf6f4f0, metalness: 0.45, roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.8,
    sheen: 0.6, sheenColor: new THREE.Color(0xeee6f4), sheenRoughness: 0.4, iridescence: 0.35, iridescenceIOR: 1.3,
  });
  const grey = new THREE.MeshPhysicalMaterial({ color: 0x9ea3ab, metalness: 1, roughness: 0.2, clearcoat: 0.8, clearcoatRoughness: 0.06, envMapIntensity: 1.6 });

  const mark = new THREE.Group();
  scene.add(mark);
  const chev = new THREE.Mesh(chevGeo, chrome);
  mark.add(chev);

  /* THE BOOMERANG, a flat blade: the stroke's own outline, round at the tips
     and the outside of the elbow, pressed thin and bevelled. It turns about
     its own middle, the app's HOME. */
  const home = at(FLIGHT.HOME[0], FLIGHT.HOME[1]);
  const pivot = new THREE.Group();
  pivot.position.set(home.x, home.y, 0);
  mark.add(pivot);
  const boom = new THREE.Group();
  pivot.add(boom);
  const stroke = CHEVRON_STROKES[1].d.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
  const [a, b, c] = [0, 2, 4].map((i) => at(stroke[i], stroke[i + 1]).sub(home));
  const BEV = 0.03, HW = (CHEVRON_STROKES[1].width / 2) * K + 0.007 - BEV;
  const d1 = b.clone().sub(a).normalize(), d2 = c.clone().sub(b).normalize();
  const n1 = new THREE.Vector2(-d1.y, d1.x), n2 = new THREE.Vector2(-d2.y, d2.x);
  const ang = (v: THREE_NS.Vector2) => Math.atan2(v.y, v.x);
  const inner = b.clone().sub(n1.clone().add(n2).multiplyScalar(HW / (1 + n1.dot(n2))));
  const blade = new THREE.Shape();
  blade.moveTo(a.x + n1.x * HW, a.y + n1.y * HW);
  blade.lineTo(b.x + n1.x * HW, b.y + n1.y * HW);
  blade.absarc(b.x, b.y, HW, ang(n1), ang(n2), true);
  blade.lineTo(c.x + n2.x * HW, c.y + n2.y * HW);
  blade.absarc(c.x, c.y, HW, ang(n2), ang(n2) - Math.PI, true);
  blade.lineTo(inner.x, inner.y);
  blade.lineTo(a.x - n1.x * HW, a.y - n1.y * HW);
  blade.absarc(a.x, a.y, HW, ang(n1) - Math.PI, ang(n1) - 2 * Math.PI, true);
  const bladeGeo = new THREE.ExtrudeGeometry(blade, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.03, bevelSize: BEV, bevelSegments: 6, curveSegments: 24 });
  bladeGeo.translate(0, 0, -0.025);
  boom.add(new THREE.Mesh(bladeGeo, grey));

  /* dust in the light, spread wide, so there is something to pass as the camera follows the boomerang out */
  const N = 2200, dustAt = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    dustAt[i * 3] = (Math.random() - 0.5) * 64 - 6;
    dustAt[i * 3 + 1] = (Math.random() - 0.5) * 40 + 2;
    dustAt[i * 3 + 2] = (Math.random() - 0.5) * 34 - 4;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute("position", new THREE.BufferAttribute(dustAt, 3));
  const dustMat = new THREE.PointsMaterial({ color: 0xffffff, size: 0.018, transparent: true, opacity: 0.4, depthWrite: false });
  const dust = new THREE.Points(dustGeo, dustMat);
  scene.add(dust);

  /* the visible height and width at the mark's distance */
  let W = 1, H = 1;
  const size = () => {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    H = 2 * D8 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    W = H * camera.aspect;
  };
  size();
  window.addEventListener("resize", size);

  /* a mouse leans the camera; a finger scrolling the page never does */
  let mx = 0, my = 0, tx = 0, ty = 0;
  const point = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    tx = e.clientX / window.innerWidth - 0.5;
    ty = e.clientY / window.innerHeight - 0.5;
  };
  window.addEventListener("pointermove", point, { passive: true });

  const last = input.sides.length - 1;
  /* where the lap is for the scroll: the throw out onto the loop as the first screen goes, then the rest of the lap over the parts, home on the last */
  const lapFor = (s: number) => (s < 0.6 ? (s > 0.015 ? 0.12 * smooth(s / 0.6) : 0) : 0.12 + 0.88 * clamp((s - 0.6) / (last - 0.45), 0, 1));
  /* the first screen lets go of the screen once its extra height has scrolled */
  const letGo = (input.firstHeight - 1) / input.firstHeight;

  const heroCam = new THREE.Vector3(), endCam = new THREE.Vector3(), follow = new THREE.Vector3(), boomAt = new THREE.Vector3(), cam = new THREE.Vector3();
  const tint = new THREE.Color();
  let spinR = 0, sD = input.scene(), prevNow = performance.now(), raf = 0;

  const frame = (now: number) => {
    const narrow = window.innerWidth <= input.narrowAt;
    const dt = Math.min(100, Math.max(0, now - prevNow));
    prevNow = now;
    /* the scroll, eased: a phone sends it in jumps while it coasts, so the stage follows it smoothly rather than stepping */
    const sF = clamp(input.scene(), 0, last);
    sD = input.reduced ? sF : sD + (sF - sD) * Math.min(1, dt / 110);
    mx += (tx - mx) * 0.06;
    my += (ty - my) * 0.06;

    /* THE CHEVRON, standing on the first screen's crest, always */
    const cf = narrow ? input.crest.narrow : input.crest.wide;
    const S = narrow ? Math.min(W / 4.2, 0.8) : Math.min(0.82, H * 0.16);
    mark.position.set(0, 0, 0);
    mark.scale.setScalar(S);
    mark.rotation.set(0.04, -0.22, 0);

    /* THE BOOMERANG: one lap of her flight, by the scroll */
    const f = input.reduced ? 0 : lapFor(sD);
    const pt = stretchedLapAt(f, (p) => NEAR_REACH + (FAR_REACH - NEAR_REACH) * smooth((p - 0.05) / 0.12));
    const p = f; /* the lap's share, for the spin's settling at either end */
    if (p > 0.1 && p < 0.82) spinR = Math.atan2(Math.sin(spinR + dt * 2 * Math.PI * IDLE_TURNS / 1000), Math.cos(spinR + dt * 2 * Math.PI * IDLE_TURNS / 1000));
    const settle = smooth((p - 0.82) / 0.18) + (1 - smooth(p / 0.1));
    const spin = 2 * Math.PI * TURNS * f + spinR * clamp(1 - settle, 0, 1);
    boom.position.set(pt.x * K, -pt.y * K, pt.z * K);
    boom.rotation.set(pt.rx, pt.ry, -spin);

    /* THE CAMERA: on her on the first screen, going up with it as it leaves;
       locked on the boomerang through the parts, holding it on the side the
       words leave open; back on her, small and high, for the last */
    const heroY = (0.5 - cf) * H + 0.82 * S;
    heroCam.set(0, -heroY - Math.max(0, sD - letGo) * input.firstHeight * H, D8);
    const sEnd = narrow ? Math.min(W / 3.4, 1.05) * 0.5 : Math.min(0.5, W * 0.07);
    const De = (D8 * S) / sEnd;
    endCam.set(0, -(H * 0.35 * De) / D8, De);
    mark.updateMatrixWorld(true);
    boom.getWorldPosition(boomAt);
    const fx = narrow ? 0 : W * 0.22, fy = narrow ? H * 0.24 : 0;
    const slot = (k: number) => input.sides[clamp(k, 1, last - 1)] * fx;
    const k0 = Math.floor(sD), fr = ease(clamp(sD - k0, 0, 1));
    const sx = sD < 1 ? slot(1) : slot(k0) + (slot(k0 + 1) - slot(k0)) * fr;
    const Df = (D8 * S) / (narrow ? 0.95 : 1.6);
    follow.set(boomAt.x - (sx * Df) / D8, boomAt.y - (fy * Df) / D8, boomAt.z + Df);
    const lock = input.reduced ? 0 : smooth((sD - 0.68) / 0.45) * (1 - smooth((sD - (last - 0.5)) / 0.6));
    cam.copy(heroCam).lerp(endCam, smooth((sD - 1.5) / (last - 2))).lerp(follow, lock);
    camera.position.set(cam.x + mx * 0.3, cam.y - my * 0.2, cam.z);
    camera.rotation.set(0, 0, 0);

    /* THE HOUR'S LIGHT, changing as the next part arrives */
    const i = Math.min(Math.floor(sD), last - 1), g = smooth((sD - i - 0.62) / 0.38);
    tint.copy(hours[i]).lerp(hours[i + 1], g);
    const on = hourOn[i] + (hourOn[i + 1] - hourOn[i]) * g;
    hourKey.color.copy(tint);
    hourRim.color.copy(tint);
    hourKey.intensity = 1.6 * on;
    hourRim.intensity = 3.2 * on;

    dust.rotation.y = input.reduced ? 0 : now / 90000;
    renderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  return () => {
    cancelAnimationFrame(raf);
    window.removeEventListener("resize", size);
    window.removeEventListener("pointermove", point);
    chevGeo.dispose();
    bladeGeo.dispose();
    dustGeo.dispose();
    dustMat.dispose();
    chrome.dispose();
    grey.dispose();
    env.dispose();
    renderer.dispose();
  };
}
