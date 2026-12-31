function riverRecord({newHand, act, buildHandRecord, seededRandom}, options = {}) {
  const stacks = [options.heroStack ?? 100, options.opponentStack ?? 100];
  const tableId = options.tableId ?? 'b13-reference';
  const bet = options.bet ?? 10;
  let game = newHand(stacks, 0, 37, seededRandom(64131), undefined, tableId);
  game = act(game, 0, 'raise', 10);
  game = act(game, game.turn, 'checkcall');
  while (game.street !== 'river') game = act(game, game.turn, 'checkcall');
  game = act(game, 1, 'raise', bet);
  const before = game;
  const actionIndex = game.timeline.length;
  const action = options.action ?? 'checkcall';
  game = act(game, 0, action, options.target ?? Math.max(2 * bet, 24));
  while (!game.finished) game = act(game, game.turn, 'checkcall');
  const record = buildHandRecord(game, [], 'cash');
  return { before, game, record, actionIndex };
}
module.exports = { riverRecord };
