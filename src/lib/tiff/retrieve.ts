/* Finding the pages that answer the question.

   TWO LEGS, RUN TOGETHER, FUSED IN TYPESCRIPT. The keyword leg matches what a
   tech types — a code, a model number, a part name — and the vector leg
   matches what they meant. Neither is enough on its own: "P8" is invisible to
   an embedding, and "it keeps icing up in defrost" is invisible to a keyword
   index. `lib/tiff/rank.ts` merges them without either leg's scores having to
   mean anything to the other.

   THE VECTOR LEG IS OPTIONAL, ALWAYS. Without VOYAGE_API_KEY there are no
   query vectors and no stored ones either, so that leg is skipped and the
   keyword leg carries search alone. Everything downstream is written as though
   a leg returning nothing is ordinary, because on day one it is.

   THE ORG IS ON EVERY QUERY. The RPCs take it, the chunk read takes it, the
   document read takes it. Three chances to be right about whose library this
   is, which is the number the rest of the app uses. */

import { supabaseAdmin } from "@/lib/supabase-server";
import type { AskSourceItem } from "./ask-client";
import { embedTexts, isSemanticConfigured, type EmbedResult } from "./embeddings";
import { asKbCategory, type KbCategory } from "./files";
import { modelAhead, modelCodes, titleNamesModel, topDocs } from "./model-first";
import { brandAsked, brandVocab, faultCodes, faultQuery, sameBrand } from "./fault-codes";
import { historyLines, prepareQuery } from "./query-prep";
import { addKbUsage } from "./quota";
import {
  buildTrace,
  capByBudget,
  rrfMerge,
  type KbTrace,
  type LegRow,
  type MergedChunk,
  type TraceDoc,
} from "./rank";

/** Candidates per leg. Wide enough that fusion has something to fuse, small
    enough that the two hydrating reads stay one round trip each. */
export const LEG_LIMIT = 30;

/** Characters of a chunk kept for the peek panel. About a screen of text. */
export const EXCERPT_CHARS = 1_200;

export type RetrievedChunk = {
  id: string;
  documentId: string;
  content: string;
  pageFrom: number;
  pageTo: number;
  heading: string | null;
  /** The document's title and shelf, carried so the answer call can label it. */
  title: string;
  category: KbCategory;
  /** The document's maker (its source, or its brand tag), so a Fujitsu manual
      is never quoted as Mitsubishi's. Null when the library doesn't say. */
  brand?: string | null;
  /** The document's file page less its printed page (./printed-pages), or
      null where the book doesn't number its pages differently or isn't known. */
  printedOffset: number | null;
};

export type Retrieval = {
  /** What the answer is allowed to read, best first. */
  chunks: RetrievedChunk[];
  trace: KbTrace & { terms: string[] };
  /** One per chunk, numbered in retrieval order — renumbered once cited. */
  sources: AskSourceItem[];
};

const EMPTY_TRACE = (terms: string[]): Retrieval["trace"] => ({
  categories: {
    install: { hits: 0, topDoc: null },
    faults: { hits: 0, topDoc: null },
    specs: { hits: 0, topDoc: null },
    sops: { hits: 0, topDoc: null },
    field: { hits: 0, topDoc: null },
  },
  winners: [],
  terms,
});

const legRowsOf = (data: unknown): LegRow[] =>
  ((data ?? []) as Record<string, unknown>[])
    .map((r) => ({ id: String(r?.id ?? ""), documentId: String(r?.document_id ?? "") }))
    .filter((r) => r.id && r.documentId);

const num = (value: unknown, fallback: number): number =>
  Number.isFinite(Number(value)) ? Number(value) : fallback;

/** Search the org's library for the question. Never throws: a leg that errors
    is a leg that found nothing, and zero hits is a real answer the caller
    renders honestly rather than an exception. */
export async function retrieveForQuestion(
  orgId: string,
  question: string,
  /* The turns before this one. Only the CONDENSER reads them — a follow-up
     that says "can you give me step by step?" has to be turned back into the
     question it means before either leg goes looking, or the library is asked
     for pages about stepping. */
  history: readonly { role: string; text: string }[] = [],
  /* THE DOCUMENT THE ASKER NAMED, when they named one. Both legs take it as
     `p_doc` and search that document alone — which is what the library row's
     "Ask Tiff about this document" has always promised and never did: the
     opener typed `In “City Multi fault codes”, ` into the composer and the
     search then read the whole library, so the answer could be quoted out of
     a different manual than the one the reader picked. Words in a box are
     not a filter. */
  documentId: string | null = null
): Promise<Retrieval> {
  const embedFor = (text: string): Promise<EmbedResult> =>
    isSemanticConfigured()
      ? embedTexts([text], "query")
      : Promise.resolve<EmbedResult>({ ok: true, vectors: null });

  /* The expansion call and the query embedding are independent and both cost
     a network round trip on the critical path — the user is watching a typing
     indicator for the sum of everything here.

     WITH HISTORY THEY STOP BEING INDEPENDENT. The vector leg has to embed the
     REWRITTEN question — embedding "can you give me step by step?" searches
     semantic space for the shape of a request rather than for the vacuum
     procedure it is about — and the rewrite is what the expansion call
     returns. So a follow-up pays one embedding round trip in sequence
     (~0.3s against an expansion that already costs seconds) and the first
     question of a conversation, which has nothing to fold in, keeps the
     parallel path exactly as it was. */
  const cold = historyLines(history).length === 0;
  const [plan, preEmbedded] = await Promise.all([
    prepareQuery(question, history),
    cold ? embedFor(question) : Promise.resolve<EmbedResult | null>(null),
  ]);

  const embedded = preEmbedded ?? (await embedFor(plan.standalone));
  const qvec = embedded.ok ? (embedded.vectors?.[0] ?? null) : null;

  const [fts, vec] = await Promise.all([
    supabaseAdmin.rpc("kb_fts", {
      p_org: orgId,
      p_query: plan.ftsQuery,
      // no category filter: the whole point of the trace is to show WHICH
      // shelf answered, which means every shelf has to have been asked
      p_cats: null,
      p_k: LEG_LIMIT,
      p_doc: documentId,
    }),
    qvec
      ? supabaseAdmin.rpc("kb_vec", {
          p_org: orgId,
          // pgvector parses its own text form; the same shape ingestion stores
          p_qvec: JSON.stringify(qvec),
          p_cats: null,
          p_k: LEG_LIMIT,
          p_doc: documentId,
        })
      : Promise.resolve({ data: null }),
  ]);

  /* A model named, and no document picked: that model's own documents are
     searched on their own too, and go first (./model-first, bug 75). */
  const codes = documentId ? [] : modelCodes(`${question} ${plan.standalone}`);
  /* A fault code asked about: its error tables, in the brand asked of, lead
     (./fault-codes) */
  const faults = documentId ? [] : faultCodes(question);
  const [modelRows, faultRows] = await Promise.all([
    codes.length ? modelLegs(orgId, codes, plan.ftsQuery, qvec) : Promise.resolve([] as MergedChunk[]),
    faults.length ? faultLeg(orgId, faults, `${question} ${plan.standalone}`) : Promise.resolve([] as MergedChunk[]),
  ]);
  const ahead = [...faultRows, ...modelRows];

  const merged = modelAhead(ahead, rrfMerge(legRowsOf(fts?.data), legRowsOf(vec?.data)));
  if (merged.length === 0) return { chunks: [], trace: EMPTY_TRACE(plan.terms), sources: [] };

  /* Both legs already told us which document each chunk belongs to, so the
     two hydrating reads don't depend on each other. */
  const chunkIds = merged.map((m) => m.id);
  const docIds = [...new Set(merged.map((m) => m.documentId))];

  const [chunkRes, docRes] = await Promise.all([
    supabaseAdmin
      .from("kb_chunks")
      .select("id, document_id, content, page_from, page_to, heading")
      .eq("org_id", orgId)
      .in("id", chunkIds),
    documentsOf(orgId, docIds),
  ]);

  const docsById: Record<string, TraceDoc> = {};
  const offsetOf = new Map<string, number | null>();
  const sourceOf = new Map<string, string>();

  for (const row of (docRes?.data ?? []) as unknown as Record<string, unknown>[]) {
    const category = asKbCategory(row.category);
    if (!category) continue;
    docsById[String(row.id)] = { title: String(row.title ?? "Untitled"), category };
    const source = typeof row.source === "string" ? row.source.trim() : "";
    if (source) sourceOf.set(String(row.id), source);
    const off = row.page_offset;
    offsetOf.set(String(row.id), typeof off === "number" && Number.isInteger(off) ? off : null);
  }

  /* a document with no source names its maker by its brand tag */
  const brands = new Map([...(await tagBrandsOf(orgId, docIds.filter((d) => !sourceOf.has(d)))), ...sourceOf]);

  const rowsById = new Map<string, Record<string, unknown>>();
  for (const row of (chunkRes?.data ?? []) as unknown as Record<string, unknown>[]) {
    rowsById.set(String(row.id), row);
  }

  /* Back into ranking order. A chunk whose row or document has gone missing
     between the search and the read is dropped rather than rendered as a
     citation to nothing. */
  const ordered: RetrievedChunk[] = [];
  for (const m of merged) {
    const row = rowsById.get(m.id);
    const doc = docsById[m.documentId];
    if (!row || !doc) continue;
    const pageFrom = num(row.page_from, 1);
    ordered.push({
      id: m.id,
      documentId: m.documentId,
      content: String(row.content ?? ""),
      pageFrom,
      pageTo: num(row.page_to, pageFrom),
      heading: (row.heading as string) ?? null,
      title: doc.title,
      category: doc.category,
      brand: brands.get(m.documentId) ?? null,
      printedOffset: offsetOf.get(m.documentId) ?? null,
    });
  }

  const chunks = capByBudget(ordered);
  const trace = buildTrace(ordered, docsById, chunks);

  return {
    chunks,
    trace: { ...trace, terms: plan.terms },
    sources: chunks.map((c, i) => ({
      n: i + 1,
      chunkId: c.id,
      docId: c.documentId,
      title: c.title,
      category: c.category,
      pageFrom: c.pageFrom,
      pageTo: c.pageTo,
      excerpt: c.content.slice(0, EXCERPT_CHARS),
    })),
  };
}

/* The documents behind the chunks, with the difference between their file
   and printed pages (bug 85). A Library whose kb_documents has no page_offset
   yet (docs/migrations/kb_page_offset.sql not run) reads as before, without
   it, rather than finding nothing. */
async function documentsOf(orgId: string, ids: readonly string[]): Promise<{ data: unknown }> {
  const withOffset = await supabaseAdmin
    .from("kb_documents")
    .select("id, title, category, page_offset, source")
    .eq("org_id", orgId)
    .in("id", ids as string[]);
  if (!withOffset?.error) return withOffset ?? { data: null };
  return supabaseAdmin
    .from("kb_documents")
    .select("id, title, category, source")
    .eq("org_id", orgId)
    .in("id", ids as string[]);
}

/* The pages of the documents about the models asked of, best first: the
   documents whose pages print a code or whose title starts one, then each
   searched alone, both legs, for what was asked. Never throws: a model leg
   that fails is a model leg that found nothing. */
async function modelLegs(
  orgId: string,
  codes: readonly string[],
  ftsQuery: string,
  qvec: number[] | null
): Promise<MergedChunk[]> {
  try {
    const [byCode, titles] = await Promise.all([
      supabaseAdmin.rpc("kb_fts", { p_org: orgId, p_query: codes.join(" OR "), p_cats: null, p_k: LEG_LIMIT, p_doc: null }),
      supabaseAdmin.from("kb_documents").select("id, title").eq("org_id", orgId).eq("status", "ready"),
    ]);
    const named = ((titles?.data ?? []) as { id: string; title: string | null }[])
      .filter((d) => titleNamesModel(d.title ?? "", codes))
      .map((d) => String(d.id));
    const docs = [...new Set([...topDocs(legRowsOf(byCode?.data)), ...named])].slice(0, 3);
    if (docs.length === 0) return [];

    const perDoc = await Promise.all(
      docs.map(async (doc) => {
        const [f, v] = await Promise.all([
          supabaseAdmin.rpc("kb_fts", { p_org: orgId, p_query: ftsQuery, p_cats: null, p_k: 8, p_doc: doc }),
          qvec
            ? supabaseAdmin.rpc("kb_vec", { p_org: orgId, p_qvec: JSON.stringify(qvec), p_cats: null, p_k: 8, p_doc: doc })
            : Promise.resolve({ data: null }),
        ]);
        return rrfMerge(legRowsOf(f?.data), legRowsOf(v?.data));
      })
    );
    /* taken in turn, a page from each, so two manuals share the top */
    const out: MergedChunk[] = [];
    for (let i = 0; perDoc.some((rows) => i < rows.length); i++) {
      for (const rows of perDoc) if (rows[i]) out.push(rows[i]);
    }
    return out;
  } catch {
    return [];
  }
}

/* The error tables for the fault codes asked about: the code beside the
   words such a table prints (./fault-codes), and, when the question names a
   brand, that brand's documents only. Never throws. */
async function faultLeg(orgId: string, faults: readonly string[], asked: string): Promise<MergedChunk[]> {
  try {
    const [r, titles] = await Promise.all([
      supabaseAdmin.rpc("kb_fts", { p_org: orgId, p_query: faultQuery(faults), p_cats: null, p_k: LEG_LIMIT, p_doc: null }),
      supabaseAdmin.from("kb_documents").select("id, title").eq("org_id", orgId).eq("status", "ready").limit(2000),
    ]);
    const rows = rrfMerge(legRowsOf(r?.data), []);
    /* the makers this company's own library holds, and their words */
    const docs = (titles?.data ?? []) as { id: string; title: string | null }[];
    const of = await brandsOf(orgId, docs.map((d) => String(d.id)));
    const brand = brandAsked(asked, brandVocab(docs.map((d) => ({ title: d.title ?? "", brand: of.get(String(d.id)) ?? null }))));
    if (!brand) return rows.slice(0, 8);
    return rows.filter((x) => sameBrand(of.get(x.documentId), brand)).slice(0, 8);
  } catch {
    return [];
  }
}

/* Each document's maker: its source, else its brand tag. A read that fails
   leaves the brand unknown, never the search empty. */
async function brandsOf(orgId: string, ids: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!ids.length) return out;
  try {
    const { data: docs } = await supabaseAdmin.from("kb_documents").select("id, source").eq("org_id", orgId).in("id", ids as string[]);
    for (const d of (docs ?? []) as { id: string; source: string | null }[]) if (d.source?.trim()) out.set(String(d.id), d.source.trim());
    for (const [id, b] of await tagBrandsOf(orgId, ids.filter((i) => !out.has(i)))) out.set(id, b);
  } catch {
    /* the brand unknown */
  }
  return out;
}

/* The brand tags of the documents, for those with no source. */
async function tagBrandsOf(orgId: string, ids: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!ids.length) return out;
  try {
    const tagged = await supabaseAdmin.from("kb_document_tags").select("document_id, tag_id").in("document_id", ids as string[]);
    const links = (tagged?.data ?? []) as { document_id: string; tag_id: string }[];
    const tagIds = [...new Set(links.map((l) => l.tag_id))];
    if (tagIds.length) {
      const { data: tags } = await supabaseAdmin.from("kb_tags").select("id, kind, label").eq("org_id", orgId).eq("kind", "brand").in("id", tagIds);
      const label = new Map(((tags ?? []) as { id: string; label: string | null }[]).map((t) => [String(t.id), t.label ?? ""]));
      for (const l of links) {
        const b = label.get(String(l.tag_id));
        if (b && !out.has(String(l.document_id))) out.set(String(l.document_id), b);
      }
    }
  } catch {
    /* the brand unknown */
  }
  return out;
}

/* One more question this month.

   COUNTED, NOT CAPPED — the counter exists from day one so a ceiling later is
   a constant and a check rather than a migration. Research questions only: a
   general-knowledge answer never touches the library.

   Fire-and-forget by design, and it swallows its own failure: a counter that
   didn't increment is a reporting inaccuracy, and making the person wait for
   it (or fail because of it) would be a worse trade than the number. */
export async function recordQuestion(orgId: string): Promise<void> {
  try {
    await addKbUsage(orgId, { questions: 1 });
  } catch {
    /* the answer is the product; the count is bookkeeping */
  }
}
