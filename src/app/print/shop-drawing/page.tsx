import { notFound } from "next/navigation";
import { withoutCountry } from "@/lib/au-address";
import { orgBrand } from "@/lib/org/query";
import { BrandLogo } from "@/components/org/letterhead";
import { readShopDrawingTicket } from "@/lib/shop-drawing/pdf-ticket";
import { readDrawing } from "@/lib/shop-drawing/store";
import { rows, summary } from "@/lib/shop-drawing/rules";
import { flat, iso, svgString, viewOpts, views } from "@/lib/shop-drawing/draw";
import { readMirrorJobDetail } from "@/lib/workboard/all-jobs-query";
import { todayInZone } from "@/lib/workboard/dates";
import { getSm8Timezone } from "@/lib/workboard/query";
import { PrintReady } from "@/app/print/certificate/print-ready";
import "./shop-drawing-print.css";

/* WHAT THE HEADLESS BROWSER PRINTS — /print/shop-drawing?t=<ticket>, the quote's
   arrangement. One A4 landscape page a piece: the 3D view and its two flat views
   with every size, the make-up strip beneath, anything still to check in orange
   as "to check". Plain white with the business's logo, no colour frame (Isaac, 29
   November 2026: "Can we remove the business colour thing"). The ticket is the
   only authority: it names the workspace, the job and the drawing. */

export const dynamic = "force-dynamic";

export default async function PrintShopDrawingPage({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  const { t } = await searchParams;
  const ticket = readShopDrawingTicket(t);
  if (!ticket) notFound();
  const { orgId, jobUuid, drawingId } = ticket;
  const timezone = await getSm8Timezone(orgId);
  const [drawing, detail, brand] = await Promise.all([
    readDrawing(orgId, jobUuid, drawingId),
    readMirrorJobDetail(orgId, jobUuid, todayInZone(timezone), { includeMoney: false, timezone }),
    orgBrand(orgId, { seconds: 600 }),
  ]);
  if (!drawing || drawing.pieces.length === 0) notFound();
  const day = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "long", year: "numeric", timeZone: timezone || "Australia/Sydney" }).format(new Date());
  const job = [detail?.jobNumber ? `Job ${detail.jobNumber}` : null, detail?.clientName ?? null, withoutCountry(detail?.address ?? "") || null]
    .filter(Boolean)
    .join(", ");
  const n = drawing.pieces.length;
  return (
    <main className="sdp-doc">
      {drawing.pieces.map((pc, i) => {
        const o = viewOpts(pc, { fs: 13, dd: 20, margin: [38, 44, 38, 44] });
        /* a piece drawn by hand has a row for every face: on paper, only those open */
        const strip = rows(pc)
          .filter((r) => !r.add && r.k !== "name" && r.k !== "note" && !(pc.kind === "own" && r.k.startsWith("end:") && r.s.startsWith("Closed")))
          .slice(0, 7);
        const insOn = pc.ins.at !== "none" && pc.ins.mm > 0;
        return (
          <section className="sdp-page" key={i}>
            <header className="sdp-head">
              <div>
                <div className="sdp-title">Shop drawing</div>
                <div className="sdp-meta">
                  {job ? <div>{job}</div> : null}
                  <div>{day}</div>
                  {drawing.note ? <div>{drawing.note}</div> : null}
                </div>
              </div>
              <div className="sdp-logo">
                <BrandLogo brand={brand} className="sdp-logoimg" />
                {!brand.logoUrl && brand.name ? <span className="sdp-name">{brand.name}</span> : null}
              </div>
            </header>
            <div className="sdp-piece">
              <span className="sdp-n">{pc.n}</span>
              <div>
                <div className="sdp-pname">
                  {pc.name}
                  {pc.qty > 1 ? `, make ${pc.qty}` : ""}
                </div>
                <div className="sdp-psub">
                  {summary(pc)}
                  {pc.note ? `. ${pc.note}` : ""}
                </div>
              </div>
            </div>
            <div className="sdp-views">
              <figure>
                <figcaption>3D</figcaption>
                <div dangerouslySetInnerHTML={{ __html: svgString(iso(pc, 340, 330, o)) }} />
              </figure>
              {views(pc).map((v) => (
                <figure key={v.name}>
                  <figcaption>{v.name}</figcaption>
                  <div dangerouslySetInnerHTML={{ __html: svgString(flat(v, 300, 330, o)) }} />
                </figure>
              ))}
            </div>
            <dl className="sdp-strip" style={{ gridTemplateColumns: `repeat(${strip.length}, 1fr)` }}>
              {strip.map((r) => (
                <div key={r.k}>
                  <dt>{r.t}</dt>
                  <dd className={r.w ? "sdp-or" : undefined}>
                    {r.s}
                    {r.w ? ", to check" : ""}
                  </dd>
                </div>
              ))}
            </dl>
            <footer className="sdp-foot">
              <span>
                Sizes are outside the metal, in mm.{insOn ? " Grey dashes are the insulation face." : ""}
                {pc.unset.length ? " An orange line has no size yet." : ""}
              </span>
              <span>
                Page {i + 1} of {n}
              </span>
            </footer>
          </section>
        );
      })}
      <PrintReady />
    </main>
  );
}
