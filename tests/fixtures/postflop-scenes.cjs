const dealSeed = 52231;
const firstSeed = 53117;
const cards = codes => codes.split(' ').map(code => ({
  rank: '23456789TJQKA'.indexOf(code[0]) + 2, suit: code[1]
}));

function scene(engine, { price = 120, history = 'value', street = 'river', multiway = false, hand = 601 } = {}) {
  const stacks = multiway ? [300, 300, 45] : [300, 300];
  let state = engine.newHand(stacks, 1, hand, engine.seededRandom(dealSeed), undefined, 'synthetic-b12');
  const board = cards('Kh 9s 4h 2c Qd');
  const holes = [cards('Js Tc'), cards('Kd 8c'), cards('Ah Th')];
  const blocked = [...board, ...holes.slice(0, stacks.length).flat()];
  const deck = cards('2s 2h 2d 2c 3s 3h 3d 3c 4s 4h 4d 4c 5s 5h 5d 5c 6s 6h 6d 6c 7s 7h 7d 7c 8s 8h 8d 8c 9s 9h 9d 9c Ts Th Td Tc Js Jh Jd Jc Qs Qh Qd Qc Ks Kh Kd Kc As Ah Ad Ac')
    .filter(card => !blocked.some(known => known.rank === card.rank && known.suit === card.suit));
  state = { ...state, deck: [...deck, ...board.slice().reverse()], players: state.players.map((seat, index) => ({ ...seat, hole: holes[index] })) };
  state = engine.act(state, state.turn, 'raise', 8);
  while (state.street === 'preflop') state = engine.act(state, state.turn, 'checkcall');
  for (const [name, amount] of [['flop', 18], ['turn', 22]]) {
    if (name === street) break;
    if (history !== 'value' && !multiway) state = engine.act(state, state.turn, 'checkcall');
    state = engine.act(state, state.turn, 'raise', amount);
    while (state.street === name) state = engine.act(state, state.turn, 'checkcall');
  }
  // With a third seat, the short stack bets all-in first and the deep seat
  // raises where possible. The actor faces a main pot and a heads-up side pot.
  if (multiway) {
    if (state.turn === 2) state = engine.act(state, 2, 'raise', state.players[2].stack);
    state = engine.act(state, state.turn, 'raise', Math.max(price, state.currentBet + state.minRaise));
  } else {
    state = engine.act(state, state.turn, 'raise', price);
  }
  if (state.turn !== 1 || state.street !== street) throw new Error('Invalid scenario action order');
  return state;
}

module.exports = { dealSeed, firstSeed, scene };
