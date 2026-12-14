/* WHO AN APPROVAL IS FROM, as Home's Approvals names them: by first name,
   the way the team talks, and by the whole name where two people share a
   first name, so two of them never read as one. A pure plan:
   lib/dashboard/home-approvals reads. */

const first = (name: string | null | undefined) => (name ?? "Someone").trim().split(/\s+/)[0] || "Someone";

/** Each person by first name, and by their whole name where two people
    share a first name (two Alexes on 11 December 2026 read as one). */
export function namesFor(people: readonly { staffId: string; name: string | null | undefined }[]): Map<string, string> {
  const ids = new Map<string, Set<string>>();
  const whole = new Map<string, string>();
  for (const p of people) {
    const f = first(p.name).toLowerCase();
    ids.set(f, (ids.get(f) ?? new Set()).add(p.staffId));
    if (p.name?.trim()) whole.set(p.staffId, p.name.trim());
  }
  const out = new Map<string, string>();
  for (const p of people) out.set(p.staffId, (ids.get(first(p.name).toLowerCase())?.size ?? 0) > 1 ? (whole.get(p.staffId) ?? first(p.name)) : first(p.name));
  return out;
}
