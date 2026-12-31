import { callPots, wagerDepths } from "./decision-pots";
import { bestScore, compareScore, type Card, type Suit } from "./poker-engine";

type Street = "preflop" | "flop" | "turn" | "river" | "showdown";
type PublicSeat = {
  id: number;
  stack: number;
  streetBet: number;
  totalBet: number;
  folded: boolean;
  allIn: boolean;
  lastAction: string;
};
type Frame = {
  id: number;
  street: Street;
  actor: number | null;
  board: Card[];
  pot: number;
  currentBet: number;
  players: PublicSeat[];
};
type RecordSource = {
  id: string;
  completedAt: number;
  unit?: "BB" | "籌碼";
  heroHole: Card[];
  frames: Frame[];
};
export type RaiseContext = { players: PublicSeat[]; currentBet: number; minRaise: number; street: Street; timeline: Frame[] };

export type ReplayTopic = "river_bluffcatch" | "river_overbet";
export type ReplayActionKey = { handId: string; frameId: number };
export type ReplayChoice = { kind: "fold" } | { kind: "call" } | { kind: "raise"; target: number };
type PublicAction = { street: Street; seat: number; kind: "fold" | "check" | "call" | "bet" | "raise"; amount: number };
export type ReplaySnapshot = {
  hero: Card[];
  board: Card[];
  actions: PublicAction[];
  pot: number;
  call: number;
  contestedAfterCall: number;
  guaranteed: number;
  breakEven: number;
  heroBehind: number;
  opponentBehind: number;
  effectiveBehind: number;
  raise: { min: number; max: number } | null;
};
type Drill = { kind: "topic"; topic: ReplayTopic }
  | { kind: "exact"; topic: ReplayTopic; snapshot: ReplaySnapshot };
type PreparedReplay = { drill: { kind: "exact"; topic: ReplayTopic; snapshot: ReplaySnapshot }; original: ReplayChoice };
type ReplayResolution = PreparedReplay | { drill: { kind: "topic"; topic: ReplayTopic } };
const epsilon = 1e-8;
const same = (a: number, b: number) => Math.abs(a - b) <= epsilon;

function validSeats(frame: Frame, count: number) {
  return Array.isArray(frame.players) && frame.players.length === count && Number.isFinite(frame.currentBet) && frame.currentBet >= 0
    && frame.players.every((seat, i) => seat?.id === i && typeof seat.folded === "boolean" && typeof seat.allIn === "boolean"
      && typeof seat.lastAction === "string" && [seat.stack, seat.streetBet, seat.totalBet].every(value => Number.isFinite(value) && value >= 0)
      && seat.streetBet <= seat.totalBet + epsilon)
    && same(frame.pot, frame.players.reduce((sum, seat) => sum + seat.totalBet, 0));
}

function validCards(hero: Card[], board: Card[]) {
  if (hero?.length !== 2 || board?.length !== 5) return false;
  const cards = [...hero, ...board];
  return cards.every(card => card && Number.isInteger(card.rank) && card.rank >= 2 && card.rank <= 14 && typeof card.suit === "string" && card.suit.length === 1 && "shdc".includes(card.suit))
    && new Set(cards.map(card => card.rank + card.suit)).size === cards.length;
}

function publicAction(previous: Frame, next: Frame): PublicAction | null {
  if (next.actor === null || previous.street !== next.street) return null;
  const seat = next.players?.[next.actor];
  const prior = previous.players?.[next.actor];
  if (!seat || !prior || prior.folded || prior.allIn) return null;
  const paid = seat.totalBet - prior.totalBet;
  if (seat.folded) return { street: next.street, seat: next.actor, kind: "fold", amount: 0 };
  if (next.currentBet > previous.currentBet + epsilon) {
    return { street: next.street, seat: next.actor, kind: previous.currentBet > epsilon ? "raise" : "bet", amount: next.currentBet };
  }
  return { street: next.street, seat: next.actor, kind: paid > epsilon ? "call" : "check", amount: Math.max(0, paid) };
}

function reconstructRiverRaise(frames: Frame[], riverStart: number, seatCount: number) {
  // Cash records are denominated in BB. The street-opening frame records the
  // reset to zero, and a full increase replaces the minimum raise.
  const opening = frames[riverStart];
  if (!opening || opening.actor !== null || opening.currentBet !== 0 || opening.players?.some(seat => seat?.streetBet !== 0)) return null;
  let minimum = 1;
  for (let i = riverStart; i < frames.length; i++) {
    const frame = frames[i];
    if (frame.id !== i || frame.street !== "river" || !validSeats(frame, seatCount)) return null;
    if (i === riverStart) continue;
    const before = frames[i - 1];
    const action = publicAction(before, frame);
    if (!action || frame.currentBet < before.currentBet - epsilon) return null;
    const increase = frame.currentBet - before.currentBet;
    const actor = frame.players[action.seat];
    const prior = before.players[action.seat];
    const paid = actor.totalBet - prior.totalBet;
    if (!same(paid, prior.stack - actor.stack) || !same(paid, actor.streetBet - prior.streetBet)
      || !frame.players.every((seat, index) => index === action.seat || (
        seat.folded === before.players[index].folded && seat.allIn === before.players[index].allIn
        && same(seat.streetBet, before.players[index].streetBet) && same(seat.totalBet, before.players[index].totalBet)
        && same(seat.stack, before.players[index].stack)))) return null;
    if (increase <= epsilon) continue;
    if (!same(actor.streetBet, frame.currentBet) || increase < minimum && !actor.allIn) return null;
    if (increase >= minimum) minimum = increase;
  }
  return minimum;
}

function originalChoice(before: Frame, after: Frame, cost: number, raise: ReplaySnapshot["raise"]): ReplayChoice | null {
  if (!validSeats(after, before.players.length) || after.board?.length !== before.board.length
    || !before.board.every((card, i) => card.rank === after.board[i]?.rank && card.suit === after.board[i]?.suit)) return null;
  const hero = before.players[0];
  const acted = after.players[0];
  if (!after.players.slice(1).every((seat, index) => {
    const prior = before.players[index + 1];
    return seat.folded === prior.folded && seat.allIn === prior.allIn && same(seat.stack, prior.stack)
      && same(seat.streetBet, prior.streetBet) && same(seat.totalBet, prior.totalBet);
  })) return null;
  const paid = hero.stack - acted.stack;
  if (!same(paid, acted.totalBet - hero.totalBet) || !same(paid, acted.streetBet - hero.streetBet)) return null;
  if (acted.folded) return same(paid, 0) && same(after.currentBet, before.currentBet) ? { kind: "fold" } : null;
  if (same(after.currentBet, before.currentBet)) return same(paid, cost) ? { kind: "call" } : null;
  if (!raise || !same(acted.streetBet, after.currentBet) || acted.streetBet < raise.min - epsilon || acted.streetBet > raise.max + epsilon) return null;
  return { kind: "raise", target: acted.streetBet };
}

export function resolveReplayPractice(record: RecordSource, key: ReplayActionKey, unfinishedHandId: string | null,
  mayRaise: (context: RaiseContext, actor: number) => boolean): ReplayResolution | null {
  if (record.id !== key.handId || unfinishedHandId === key.handId || !Number.isFinite(record.completedAt) || record.unit === "籌碼") return null;
  const index = record.frames.findIndex(frame => frame?.id === key.frameId);
  if (index < 0) return null;
  const selected = record.frames[index];
  if (selected.actor !== 0 || selected.street !== "river") return null;
  const before = record.frames[index - 1];
  const last = record.frames.at(-1);
  const live = Array.isArray(before?.players) ? before.players.filter(seat => seat && !seat.folded) : undefined;
  if (live && (live.length !== 2 || !live.some(seat => seat.id === 0))) return null;
  const hero = before?.players?.[0];
  if (before?.street === "river" && hero && Number.isFinite(hero.streetBet) && before.currentBet <= hero.streetBet + epsilon) return null;
  const prefix = record.frames.slice(0, index);
  const riverStart = prefix.findIndex(frame => frame?.street === "river");
  const latestWager = prefix.findLastIndex((frame, i) => frame?.street === "river" && frame.actor !== null
    && prefix[i - 1]?.street === "river" && frame.currentBet > prefix[i - 1].currentBet + epsilon);
  const beforeWager = prefix[latestWager - 1];
  const wager = prefix[latestWager];
  // Classify an opening overbet by its contemporaneous pot. A raise to a
  // large total can contain an ordinary-sized increment and is not equivalent.
  const topic: ReplayTopic = beforeWager?.currentBet === 0 && beforeWager.pot > epsilon
    && wager.currentBet > beforeWager.pot + epsilon ? "river_overbet" : "river_bluffcatch";
  const fallback: ReplayResolution = { drill: { kind: "topic", topic } };
  if (last?.actor !== null || last.pot !== 0 || record.frames.findLastIndex(frame => frame?.id === key.frameId) !== index
    || record.unit !== "BB" || before?.street !== "river" || riverStart < 0 || selected.id !== index
    || !hero || !live || !validSeats(before, before.players.length) || !validCards(record.heroHole, before.board)
    || hero.folded || hero.allIn || hero.stack <= 0) return fallback;
  const opponent = live.find(seat => seat.id !== 0)!;
  if (!same(opponent.streetBet, before.currentBet) || before.currentBet - hero.streetBet <= epsilon
    || !prefix.slice(riverStart).every(frame => frame.board?.length === 5 && before.board.every((card, i) =>
      card.rank === frame.board[i]?.rank && card.suit === frame.board[i]?.suit))) return fallback;
  const minRaise = reconstructRiverRaise(prefix, riverStart, before.players.length);
  if (minRaise === null) return fallback;
  const call = callPots(before.players, 0, before.currentBet, 0, 0);
  if (!call.amount || call.cost <= epsilon) return fallback;
  const maximum = hero.streetBet + hero.stack;
  const raise = mayRaise({ ...before, minRaise, timeline: prefix.slice(riverStart) }, 0)
    ? { min: Math.min(maximum, before.currentBet + minRaise), max: maximum } : null;
  const original = originalChoice(before, selected, call.cost, raise);
  if (!original) return fallback;
  const snapshot: ReplaySnapshot = {
    hero: record.heroHole.map(({rank, suit}) => ({rank, suit})),
    board: before.board.map(({rank, suit}) => ({rank, suit})),
    actions: prefix.flatMap((frame, i) => {
      const previous = prefix[i - 1];
      const action = previous && frame && publicAction(previous, frame);
      return action && action.street !== "showdown" ? [action] : [];
    }),
    pot: before.pot,
    call: call.cost,
    contestedAfterCall: call.amount,
    guaranteed: call.guaranteed + call.refund,
    breakEven: call.odds,
    heroBehind: hero.stack,
    opponentBehind: opponent.stack,
    effectiveBehind: Math.max(0, ...wagerDepths(before.players, 0, before.currentBet).map(seat => seat.depth - call.cost)),
    raise,
  };
  return { drill: { kind: "exact", topic, snapshot }, original };
}

// Illustrative range mixes only make sense here when the known cards allow
// both winning and losing combos, and a single call buys the whole pot.
export function callSensitivity(snapshot: ReplaySnapshot) {
  if (snapshot.guaranteed > epsilon || !same(snapshot.contestedAfterCall, snapshot.pot + snapshot.call)) return [];
  const known = new Set([...snapshot.hero, ...snapshot.board].map(card => card.rank + card.suit));
  const available: Card[] = [];
  const suits: Suit[] = ["s", "h", "d", "c"];
  for (const suit of suits) for (let rank = 2; rank <= 14; rank++) {
    if (!known.has(rank + suit)) available.push({ rank, suit });
  }
  const score = bestScore([...snapshot.hero, ...snapshot.board]);
  let canWin = false;
  let canLose = false;
  for (let i = 0; i < available.length - 1 && !(canWin && canLose); i++) {
    for (let j = i + 1; j < available.length && !(canWin && canLose); j++) {
      const comparison = compareScore(score, bestScore([...snapshot.board, available[i], available[j]]));
      if (comparison > 0) canWin = true;
      if (comparison < 0) canLose = true;
    }
  }
  if (!canWin || !canLose) return [];
  const at = Math.min(1, snapshot.breakEven);
  return [Math.max(0, at - .10), at, Math.min(1, at + .10)]
    .filter((share, index, shares) => shares.indexOf(share) === index)
    .map(share => ({ share, net: share * snapshot.contestedAfterCall - snapshot.call }));
}
