/**
 * @jest-environment node
 */

/* The sketch's call: the photo upright and shrunk, before the ask, under the schema; her answer believed through
   read.ts; a refusal, a cut-off answer or a fault said in words. The client is a stand-in: no model is called. */

jest.mock("server-only", () => ({}));
jest.mock("@/lib/supabase-server", () => ({ supabaseAdmin: {} }));

import sharp from "sharp";
import type Anthropic from "@anthropic-ai/sdk";
import { readSketch, sketchImage, READ_MODEL } from "../read-server";
import { READ_SCHEMA } from "../read";

const photo = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: "#c8a878" } }).jpeg().toBuffer();
const reply = (o: Record<string, unknown>) => ({ content: [{ type: "text", text: JSON.stringify(o) }], stop_reason: "end_turn" });
const fake = (answer: unknown) => {
  const calls: Record<string, unknown>[] = [];
  const client = {
    messages: {
      create: async (p: Record<string, unknown>) => {
        calls.push(p);
        if (answer instanceof Error) throw answer;
        return answer;
      },
    },
  } as unknown as Anthropic;
  return { client, calls };
};
const READ = {
  readable: true,
  why_not: "",
  note: "",
  pieces: [
    {
      written: "1150 x 300 x 300",
      shape: "box",
      other_shape: "",
      name: "Supply plenum",
      qty: 1,
      elbow: { width_mm: 0, length_mm: 0, height_mm: 0, heel_radius_mm: 0, straight_mm: 0 },
      box: { width_mm: 1150, depth_left_mm: 300, depth_right_mm: 300, height_left_mm: 300, height_right_mm: 300 },
      ends: [],
      spigots: [{ face: "left", inches: 10, diameter_mm: 0, length_mm: 0 }],
      insulation: { mm: 0, kind: "unsaid", at: "unsaid" },
      unsure: [],
    },
  ],
};

describe("reading a sketch's photo", () => {
  it("shrinks a phone photo to 1568 on its long side, a JPEG", async () => {
    const out = await sharp(await sketchImage(await photo(4032, 3024))).metadata();
    expect([out.width, out.height, out.format]).toEqual([1568, 1176, "jpeg"]);
  });
  it("sends the photo before the ask, on Opus, under the schema, and believes the answer", async () => {
    const { client, calls } = fake(reply(READ));
    const r = await readSketch(await photo(800, 600), client);
    expect(r).toMatchObject({ ok: true, pieces: [{ name: "Supply plenum", p: { W: 1150 }, spig: [{ face: "left", inch: 10, shape: "round" }] }] });
    const p = calls[0] as { model: string; messages: { content: { type: string }[] }[]; output_config: { format: { schema: unknown } } };
    expect(p.model).toBe(READ_MODEL);
    expect(READ_MODEL).toBe("claude-opus-5-5");
    expect(p.messages[0].content.map((c) => c.type)).toEqual(["image", "text"]);
    expect(p.output_config.format.schema).toBe(READ_SCHEMA);
  });
  it("can be asked of another model, for the side-by-side test", async () => {
    const { client, calls } = fake(reply(READ));
    await readSketch(await photo(80, 60), client, "claude-haiku-5-5");
    expect(calls[0].model).toBe("claude-haiku-5-5");
  });
  it("says why when it can't", async () => {
    const img = await photo(80, 60);
    expect(await readSketch(img, fake({ content: [], stop_reason: "refusal" }).client)).toEqual({ ok: false, why: "Tiff declined to read this photo." });
    expect(await readSketch(img, fake({ content: [], stop_reason: "max_tokens" }).client)).toEqual({ ok: false, why: "There's too much on that sketch to read in one go." });
    expect(await readSketch(img, fake({ content: [{ type: "text", text: "{nope" }], stop_reason: "end_turn" }).client)).toEqual({ ok: false, why: "Tiff couldn't read the sketch. Try again." });
    const quiet = jest.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await readSketch(img, fake(new Error("socket")).client)).toEqual({ ok: false, why: "Tiff couldn't read the sketch. Try again." });
    quiet.mockRestore();
    expect(await readSketch(Buffer.from("not a photo"), fake(reply(READ)).client)).toEqual({ ok: false, why: "That photo couldn't be opened." });
  });
});
