import { readMoney } from "@/lib/dashboard/money-server";
import { HomeMoneyCard } from "./home-money";

/* The money card's read, streamed: Home draws without it and the card
   arrives when Xero has answered (or what Xero remembered, lib/dashboard/
   money-server). Its place is held, empty, at the card's own height. */
export async function HomeMoney({ orgId, today, target }: { orgId: string; today: string; target: number }) {
  const r = await readMoney(orgId, today);
  return <HomeMoneyCard facts={r.ok ? r.facts : null} error={r.ok ? null : r.error} target={target} />;
}

export function HomeMoneyHold() {
  return <section className="hb-card hb-money hb-money--hold" aria-label="Income and profit" aria-busy="true" />;
}
