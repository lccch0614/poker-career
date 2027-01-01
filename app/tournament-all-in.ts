import { icmEquity, type ShowdownOdds } from "./icm";
import { potsWithBigBlindAnte } from "./tournament";

type Seat = { stack: number; streetBet: number; totalBet: number; folded: boolean; allIn: boolean };
type Field = { stacks: number[]; tables: number[][] };
type Outcome = "fold" | "win" | "loss" | "tie";
const epsilon = 1e-8;
const sum = (numbers: number[]) => numbers.reduce((total, value) => total + value, 0);
const validChips = (chips: number) => Number.isFinite(chips) && chips >= 0;
const sameChips = (a: number, b: number) => Math.abs(a - b) <= epsilon * Math.max(1, a, b);

export function projectTournamentCall(seats: Seat[], actor: number, currentBet: number, bb: number,
  paidAnte: number, field?: Field | null, ids?: number[]) {
  const player = seats[actor];
  const alive = seats.flatMap((seat, index) => seat.folded ? [] : [index]);
  const opponent = alive.find(index => index !== actor);
  if (alive.length !== 2 || !alive.includes(actor) || opponent === undefined || !player || player.allIn ||
      !seats[opponent].allIn || seats[opponent].stack !== 0 || !validChips(currentBet) ||
      !sameChips(currentBet, seats[opponent].streetBet) || !validChips(paidAnte) || !seats[bb] ||
      seats[bb].totalBet < paidAnte || seats.some(seat => ![seat.stack, seat.streetBet, seat.totalBet].every(validChips) ||
        seat.streetBet > seat.totalBet || seat.folded && seat.stack === 0 && seat.totalBet > 0)) return null;
  const cost = currentBet - player.streetBet;
  if (cost <= 0 || cost > player.stack) return null;
  const starting = seats.map(seat => seat.stack + seat.totalBet);
  const seatIds = ids ?? seats.map((_, index) => index);
  if (field ? !ids || seatIds.length !== seats.length || new Set(seatIds).size !== seats.length ||
      !field.tables.some(table => table.length === seatIds.length && table.every((id, i) => id === seatIds[i])) ||
      !field.stacks.every(validChips) || seatIds.some((id, i) => !Number.isInteger(id) ||
        !validChips(field.stacks[id]) || !sameChips(field.stacks[id], starting[i]))
    : ids !== undefined) return null;
  if (starting[actor] <= 0 || starting[opponent] <= 0) return null;
  if (field) {
    const registered = field.tables.flat();
    const liveCount = field.stacks.filter(stack => stack > 0).length;
    if (registered.length !== liveCount || new Set(registered).size !== liveCount ||
      registered.some(id => !Number.isInteger(id) || !(field.stacks[id] > 0))) return null;
  }
  const fullStarting = field ? field.stacks : starting;
  // Compact the field while retaining stable identity for the acting player.
  const liveIds = fullStarting.flatMap((stack, index) => stack > 0 ? [index] : []);
  const localIndex = seatIds.map(id => liveIds.indexOf(id));
  const actorIndex = localIndex[actor];
  const opponentIndex = localIndex[opponent];
  if (actorIndex < 0 || opponentIndex < 0) return null;
  const balances = liveIds.map(id => fullStarting[id]);
  seats.forEach((seat, i) => { if (localIndex[i] >= 0) balances[localIndex[i]] = seat.stack; });

  const committed = seats.map((seat, i) => seat.totalBet + (i === actor ? cost : 0));
  const layers = potsWithBigBlindAnte(committed, seats.map(seat => seat.folded), bb, paidAnte);
  let contested = 0;
  const refunds = balances.map(() => 0);
  for (const layer of layers) {
    if (layer.contributors.length === 1 && layer.eligible.length === 1) {
      refunds[localIndex[layer.eligible[0]]] += layer.amount;
    } else if (layer.eligible.length === 2 && layer.eligible.includes(actor) && layer.eligible.includes(opponent)) {
      contested += layer.amount;
    } else return null; // Different eligible winners, so this is a side-pot decision.
  }
  const pot = sum(committed) - cost;
  if (contested <= 0 || !sameChips(contested + sum(refunds), pot + cost)) return null;
  const called = balances.map((amount, index) => amount + refunds[index] - (index === actorIndex ? cost : 0));
  const fold = [...balances];
  // Folding awards the whole pot to the only live seat, including its refund.
  fold[opponentIndex] += pot;
  const win = [...called], loss = [...called], tie = [...called];
  win[actorIndex] += contested;
  loss[opponentIndex] += contested;
  tie[actorIndex] += contested / 2;
  tie[opponentIndex] += contested / 2;
  const outcomes = { fold, win, loss, tie };
  const total = sum(fullStarting);
  if (Object.values(outcomes).some(stacks => !stacks.every(validChips) || !sameChips(sum(stacks), total))) return null;
  return { outcomes, remaining: liveIds.length, actorIndex, opponentIndex, opponent, contested, cost,
    actorRefund: refunds[actorIndex], covers: loss[actorIndex] > epsilon };
}

type CallProjection = NonNullable<ReturnType<typeof projectTournamentCall>>;

export function evaluateTournamentCall(projection: CallProjection, payouts: number[], odds: ShowdownOdds,
  bigBlind: number, depth: number) {
  const { outcomes, remaining, actorIndex, covers, cost, actorRefund, contested } = projection;
  if (remaining <= 9) {
    const prizes = payouts.slice(0, remaining);
    const value = (outcome: Outcome) => {
      const stacks = outcomes[outcome];
      // A losing caller can finish last among the pre-decision survivors.
      const place = stacks.filter(stack => stack > 0).length + 1;
      return stacks[actorIndex] > 0 ? icmEquity(stacks, prizes, actorIndex) : prizes[place - 1] ?? 0;
    };
    const fold = value("fold");
    const call = odds.win * value("win") + odds.loss * value("loss") + odds.tie * value("tie");
    return { model: "small-field-icm" as const, action: call + 1e-9 >= fold ? "checkcall" as const : "fold" as const, fold, call };
  }
  const paid = payouts.length;
  const bubbleWindow = Math.max(2, Math.ceil(paid * .25));
  const distance = remaining - paid;
  const bubble = distance > 0 ? Math.max(0, 1 - (distance - 1) / bubbleWindow) : 0;
  // A deeper stack risks more prize equity. A stack that survives a loss
  // receives a smaller penalty; equal stacks can bust, so are not covered here.
  const leverage = Math.min(1, Math.max(0, (depth / bigBlind - 8) / 16));
  const premium = bubble * (.01 + leverage * (covers ? .015 : .08));
  const threshold = Math.min(1, Math.max(0, (cost - actorRefund) / contested + premium));
  const equity = odds.win + odds.tie / 2;
  return { model: "large-field-bubble-approximation" as const, action: equity >= threshold ? "checkcall" as const : "fold" as const, threshold, equity, premium };
}
