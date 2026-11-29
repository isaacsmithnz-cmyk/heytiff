/* A PERSON'S STOP IN THE THREAD (bug 139, Isaac, 27 November 2026: "no way
   to stop tiff mid task"). The Stop is kept the moment it's pressed, on the
   turn it stops (store-server askStop), and the step she was at is kept
   after it, once it's done: so the thread shows it after the last of her
   work on that turn, where she stopped. Pure. */

type StopEvent = { id: number; turnId: string | null; kind: string; body: Record<string, unknown> };

/** Whether an event is a person's Stop. */
export const isStop = (e: StopEvent) => e.kind === "milestone" && e.body.stop === true;

/** The thread with each Stop after the last event of the turn it stopped. */
export function stopsAfterTurn<E extends StopEvent>(events: readonly E[]): E[] {
  const stops = events.filter((e) => isStop(e) && e.turnId);
  if (stops.length === 0) return [...events];
  const out = events.filter((e) => !stops.includes(e));
  for (const s of stops) {
    let at = out.findLastIndex((e) => e.turnId === s.turnId);
    if (at < 0) at = out.findLastIndex((e) => e.id < s.id);
    out.splice(at + 1, 0, s);
  }
  return out;
}
