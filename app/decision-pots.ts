import { potsWithBigBlindAnte } from "./tournament";

type BettingSeat = {
  stack: number;
  streetBet: number;
  totalBet: number;
  folded: boolean;
  allIn: boolean;
};

export function wagerDepths(players: BettingSeat[], actor: number, currentBet: number) {
  const seat = players[actor];
  return players.flatMap((opponent, index) => {
    if (index === actor || opponent.folded || opponent.allIn || opponent.stack <= 0) return [];
    const maximum = opponent.streetBet + opponent.stack;
    if (maximum <= currentBet + 1e-8) return [];
    return [{ index, depth: Math.min(seat.stack, maximum - seat.streetBet) }];
  });
}

export type Contest = { amount: number; opponents: number[] };

export function callPots(players: BettingSeat[], actor: number, currentBet: number, bb: number, ante: number) {
  const seat = players[actor];
  const cost = Math.max(0, Math.min(seat.stack, currentBet - seat.streetBet));
  const contributions = players.map((player, index) => player.totalBet + (index === actor ? cost : 0));
  const layers = potsWithBigBlindAnte(contributions, players.map(player => player.folded), bb, ante);
  const contests: Contest[] = [];
  let guaranteed = 0;
  let refund = 0;
  for (const layer of layers) {
    if (!layer.eligible.includes(actor)) continue;
    if (layer.contributors.length === 1) {
      refund += layer.amount;
    } else if (layer.eligible.length === 1) {
      guaranteed += layer.amount;
    } else {
      contests.push({ amount: layer.amount, opponents: layer.eligible.filter(index => index !== actor) });
    }
  }
  const amount = contests.reduce((sum, layer) => sum + layer.amount, 0);
  const odds = Math.max(0, cost - guaranteed - refund) / Math.max(0.01, amount);
  return { cost, contests, amount, odds, guaranteed, refund };
}

export function equityShare(comparisons: number[], eligible: number[]) {
  let ties = 1;
  for (const index of eligible) {
    if (comparisons[index] < 0) return 0;
    if (comparisons[index] === 0) ties++;
  }
  return 1 / ties;
}

export function contestedAward(comparisons: number[], contests: Contest[]) {
  return contests.reduce((sum, layer) => sum + layer.amount * equityShare(comparisons, layer.opponents), 0);
}
