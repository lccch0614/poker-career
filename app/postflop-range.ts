import type { Card } from "./poker-engine";
import { positionOpenPercent, preflopHandScore, type TablePosition } from "./preflop-strategy";

type RangeAction = {
  kind: "check" | "call" | "bet";
  board: Card[];
  size: number;
};

export type RangeOpponent = {
  seat: number;
  position: TablePosition;
  profile: { aggression: number; caution: number };
  actions: RangeAction[];
};

type Combo = { first: Card; second: Card; weight: number; cumulative: number };
type CardPair = [Card, Card];

function boardFeatures(board: Card[]) {
  const ranks = Array<number>(15).fill(0);
  const suits = { s: 0, h: 0, d: 0, c: 0 };
  let mask = 0;
  let top = 0;
  for (const card of board) {
    ranks[card.rank]++;
    suits[card.suit]++;
    mask |= 1 << card.rank;
    top = Math.max(top, card.rank);
  }
  const paired = ranks.some(count => count > 1);
  return { ranks, suits, mask, top, paired, length: board.length };
}

function strength([first, second]: CardPair, board: ReturnType<typeof boardFeatures>) {
  const rankA = board.ranks[first.rank];
  const rankB = board.ranks[second.rank];
  const pair = first.rank === second.rank;
  const suitA = board.suits[first.suit] + 1 + Number(first.suit === second.suit);
  const suitB = board.suits[second.suit] + 1;
  const flush = Math.max(suitA, suitB);
  const holeMask = (1 << first.rank) | (1 << second.rank);
  let mask = board.mask | holeMask;
  if (mask & (1 << 14)) mask |= 2;
  let straight = false;
  let straightDraw = false;
  for (let low = 1; low <= 10; low++) {
    const window = (mask >> low) & 31;
    if (window === 31 && (holeMask & (31 << low))) straight = true;
    if (window !== 31 && [15, 23, 27, 29, 30].includes(window) && (holeMask & (31 << low))) straightDraw = true;
  }
  const draw = flush === 4 || straightDraw;
  const power = flush >= 5 || straight || rankA >= 2 || rankB >= 2 || (rankA > 0 && rankB > 0) ? 1
    : pair && first.rank >= board.top ? .91
    : first.rank === board.top || second.rank === board.top ? .79
    : pair || rankA || rankB ? .47 : .06;
  return { power, draw, flushBlocker: board.suits[first.suit] >= 3 && first.rank >= 12 ||
    board.suits[second.suit] >= 3 && second.rank >= 12 };
}

function rangeModel(opponent: RangeOpponent, tableSize: number, pro: boolean) {
  const open = positionOpenPercent(opponent.position, tableSize) / 100;
  const beforeFlop = opponent.actions.filter(action => action.board.length === 0);
  const preflopAggression = beforeFlop.filter(action => action.kind === "bet").length;
  const entry = beforeFlop.some(action => action.kind !== "check");
  const postflop = opponent.actions.filter(action => action.board.length >= 3).slice(-5);
  const aggressionStreets = new Set(postflop.filter(action => action.kind === "bet").map(action => action.board.length)).size;
  const priorDrawBoard = postflop.findLast(action => action.board.length < 5)?.board;
  const drawFeatures = priorDrawBoard ? boardFeatures(priorDrawBoard) : undefined;
  const features = postflop.map(action => ({ action, board: boardFeatures(action.board) }));
  const aggression = Math.max(.025, .22 + opponent.profile.aggression * 1.3 - opponent.profile.caution);
  const threshold = .62 - open * .36 + opponent.profile.caution * .55 + Math.min(.19, preflopAggression * .085);

  return (hole: CardPair) => {
    const preflop = preflopHandScore(hole);
    let weight = entry ? .075 + .925 / (1 + Math.exp((threshold - preflop) * 11))
      : .5 + .5 / (1 + Math.exp((threshold - preflop) * 6));
    for (const { action, board } of features) {
      const { power, draw, flushBlocker } = strength(hole, board);
      if (action.kind === "check") {
        if (pro && power > .75) weight *= .84;
        continue;
      }
      if (action.kind === "call") {
        const sizePressure = Math.min(1, action.size);
        weight *= .27 + .68 * power + (board.length < 5 && draw ? .32 : 0) - .15 * sizePressure * (1 - power);
        continue;
      }
      const sizePressure = Math.min(1, Math.max(0, (action.size - .28) / .82));
      const madeValue = Math.pow(power, 1.5 + sizePressure * 2);
      const missedDraw = board.length === 5 && drawFeatures && strength(hole, drawFeatures).draw;
      const semiBluff = board.length < 5 && draw;
      let bluff = aggression * (1 - power);
      if (board.length === 5 && aggressionStreets === 1 && missedDraw) {
        // A single late bet after passive streets admits missed draws; a
        // repeated barrel remains more value-weighted at the same price.
        bluff *= 2.3;
      }
      if (pro) {
        if (flushBlocker || missedDraw || semiBluff) bluff *= 1.55;
        if (board.paired && !flushBlocker) bluff *= .82;
        if (aggressionStreets > 1 && board.length === 5) bluff *= .54;
      } else if (semiBluff) {
        bluff *= 1.25;
      }
      weight *= .025 + madeValue * (.8 + sizePressure) + bluff * (1.25 + sizePressure * .5);
    }
    return Number.isFinite(weight) && weight > 0 ? weight : 0;
  };
}

function combos(available: Card[], weight: (hole: CardPair) => number, budget: number, rng: () => number) {
  const pairs: CardPair[] = [];
  for (let a = 0; a < available.length - 1; a++) {
    for (let b = a + 1; b < available.length; b++) pairs.push([available[a], available[b]]);
  }
  const count = Math.min(budget, pairs.length);
  if (!count) return [];
  const step = pairs.length / count;
  const offset = rng() * step;
  const selected = Array.from({ length: count }, (_, i) => pairs[Math.floor(i * step + offset)]);
  const weighted = selected.map(pair => weight(pair));
  const total = weighted.reduce((sum, n) => sum + n, 0);
  let cumulative = 0;
  return selected.map(([first, second], index): Combo => {
    const probability = total > 0 && Number.isFinite(total) ? weighted[index] / total : 1 / count;
    cumulative += probability;
    return { first, second, weight: probability, cumulative };
  });
}

function choose(range: Combo[], used: Set<Card>, available: Card[], rng: () => number): CardPair {
  const usable = (combo: Combo) => combo.weight > 0 && !used.has(combo.first) && !used.has(combo.second);
  for (let attempt = 0; attempt < 6 && range.length; attempt++) {
    const target = rng();
    let start = 0;
    let end = range.length - 1;
    while (start < end) {
      const mid = (start + end) >> 1;
      if (target < range[mid].cumulative) end = mid;
      else start = mid + 1;
    }
    const combo = range[start];
    if (usable(combo)) return [combo.first, combo.second];
  }
  const remaining = range.filter(usable);
  let target = rng() * remaining.reduce((sum, combo) => sum + combo.weight, 0);
  for (const combo of remaining) {
    target -= combo.weight;
    if (target <= 0) return [combo.first, combo.second];
  }
  const free = available.filter(card => !used.has(card));
  const first = free.splice(Math.floor(rng() * free.length), 1)[0];
  return [first, free[Math.floor(rng() * free.length)]];
}

export function weightedOpponentSampler(opponents: RangeOpponent[], available: Card[], tableSize: number, pro: boolean, rng: () => number) {
  const budget = opponents.length === 1 ? (pro ? 240 : 160) : Math.max(52, Math.floor(300 / opponents.length));
  const trials = opponents.length === 1 ? (pro ? 86 : 58) : (pro ? 44 : 30);
  const ranges = opponents.map(opponent => combos(available, rangeModel(opponent, tableSize, pro), budget, rng));
  return {
    trials,
    sample() {
      const used = new Set<Card>();
      const hands = new Map<number, CardPair>();
      const first = Math.floor(rng() * opponents.length);
      for (let n = 0; n < opponents.length; n++) {
        const index = (first + n) % opponents.length;
        const hole = choose(ranges[index], used, available, rng);
        hole.forEach(card => used.add(card));
        hands.set(opponents[index].seat, hole);
      }
      return { hands, used };
    }
  };
}
