import type { UnitCard } from "@/lib/quotes/unit-card";

/* A UNIT LINE'S SPECS (bug 103, Isaac, 8 December 2026: "Just have the specs
   for now"): under the unit's line on the Breakdown, what its maker's book
   says of it, label and value. A group under a hairline, not a card (rule
   35): nothing in it is pressed. */

export function UnitSpecs({ card }: { card: UnitCard | null }) {
  if (!card)
    return (
      <div className="ql-spec">
        <p className="ql-spec-none">This unit isn&rsquo;t in a data pack.</p>
      </div>
    );
  return (
    <div className="ql-spec">
      <h3>{`${card.model}, ${card.kind.charAt(0).toLowerCase()}${card.kind.slice(1)}`}</h3>
      <dl>
        {card.rows.map((r) => (
          <div key={r.label}>
            <dt>{r.label}</dt>
            <dd>{r.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
