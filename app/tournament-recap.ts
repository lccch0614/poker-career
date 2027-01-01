import type { CareerWallet } from "./career-bankroll";

type MomentKind = "entry" | "table-move" | "money" | "final-table" | "exit";
export type TournamentMoment = {
  id: string;
  sessionId: string;
  kind: MomentKind;
  at: number;
  handId?: string;
  place?: number;
  remaining?: number;
  arrivals?: number;
  departures?: number;
  heroMoved?: boolean;
};
export type RecapState = {
  id: string;
  players: number;
  paid: number;
  tables: number;
  place: number | null;
  round: number;
  seats?: readonly number[];
  moves?: readonly number[];
  stacks?: readonly number[];
};
const storedKinds = ["table-move", "money", "final-table", "exit"];
const int = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

export function newTournamentMoments(before: RecapState | null, after: RecapState,
  at: number, handId?: string): TournamentMoment[] {
  if (!before || before.id !== after.id || before.place !== null) return [];
  const events: TournamentMoment[] = [];
  const add = (kind: MomentKind, details: Partial<TournamentMoment> = {}) => {
    const key = kind === "table-move" ? `table-move:${after.round}` : kind;
    events.push({ id: `tournament:${after.id}:recap:${key}`, sessionId: after.id, kind, at,
      ...(handId ? { handId } : {}), ...details });
  };
  if (before.seats && after.seats && before.moves && after.moves && after.stacks && after.place === null) {
    const moved = (id: number) => after.moves![id] > before.moves![id];
    const arrivals = after.seats.filter(id => !before.seats!.includes(id) && moved(id)).length;
    const departures = before.seats.filter(id => !after.seats!.includes(id) && after.stacks![id] > 0 && moved(id)).length;
    const heroMoved = moved(0);
    if (arrivals || departures || heroMoved) add("table-move", { arrivals, departures, ...(heroMoved ? { heroMoved } : {}) });
  }
  if (before.players > after.paid && after.players <= after.paid && (after.place === null || after.place <= after.paid)) {
    add("money", { remaining: after.players });
  }
  if (before.tables > 1 && after.tables === 1 && after.seats?.includes(0) && after.place === null) {
    add("final-table", { remaining: after.players });
  }
  if (after.place !== null) add("exit", { place: after.place });
  return events;
}

export function rememberTournamentMoments(records: TournamentMoment[], additions: TournamentMoment[]) {
  const ids = new Set(records.map(event => event.id));
  const added = additions.filter(event => !ids.has(event.id) && !!ids.add(event.id));
  if (!added.length) return records;
  const all = [...records, ...added];
  const sessions = [...new Set([...all].reverse().map(event => event.sessionId))].slice(0, 50);
  const moveCounts = new Map<string, number>();
  return all.reverse().filter(event => {
    if (!sessions.includes(event.sessionId)) return false;
    if (event.kind !== "table-move") return true;
    const count = (moveCounts.get(event.sessionId) ?? 0) + 1;
    moveCounts.set(event.sessionId, count);
    return count <= 27;
  }).reverse();
}

export function restoreTournamentMoments(value: unknown, wallet: CareerWallet) {
  if (!Array.isArray(value)) return [];
  const entries = new Set(wallet.transactions.filter(tx => tx.mode === "tournament" && tx.kind === "entry").map(tx => tx.sessionId));
  const entriesWithRecap = value.slice(-1500).flatMap((event): TournamentMoment[] => {
    if (!event || typeof event.sessionId !== "string" || !entries.has(event.sessionId) ||
      !storedKinds.includes(event.kind) || typeof event.id !== "string" ||
      !event.id.startsWith(`tournament:${event.sessionId}:recap:${event.kind}`) || !int(event.at)) return [];
    if (event.kind === "exit" && (!int(event.place) || event.place < 1 || event.place > 200)) return [];
    return [{ id: event.id, sessionId: event.sessionId, kind: event.kind, at: event.at,
      ...(typeof event.handId === "string" && event.handId.startsWith(event.sessionId + "-") ? { handId: event.handId } : {}),
      ...(int(event.place) ? { place: event.place } : {}),
      ...(int(event.remaining) ? { remaining: event.remaining } : {}),
      ...(int(event.arrivals) ? { arrivals: event.arrivals } : {}),
      ...(int(event.departures) ? { departures: event.departures } : {}),
      ...(event.heroMoved === true ? { heroMoved: true } : {}) }];
  });
  return rememberTournamentMoments([], entriesWithRecap);
}

export function tournamentRecap(records: TournamentMoment[], wallet: CareerWallet, sessionId: string, place?: number | null) {
  const ledger = wallet.transactions.filter(tx => tx.mode === "tournament" && tx.sessionId === sessionId);
  const entry = ledger.find(tx => tx.kind === "entry");
  const prize = ledger.find(tx => tx.kind === "prize");
  const moments = records.filter(event => event.sessionId === sessionId);
  if (entry) moments.unshift({ id: entry.id, sessionId, kind: "entry", at: entry.at });
  if (prize && !moments.some(event => event.kind === "exit")) {
    moments.push({ id: prize.id, sessionId, kind: "exit", at: prize.at, ...(place ? { place } : {}) });
  }
  return moments.sort((a, b) => a.at - b.at);
}
