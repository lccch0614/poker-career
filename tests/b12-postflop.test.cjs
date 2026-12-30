const assert = require('node:assert/strict');
const test = require('node:test');
const { current } = require('./fixtures/postflop-engine.cjs');
const { scene, dealSeed, firstSeed } = require('./fixtures/postflop-scenes.cjs');

function sample(state, difficulty, count = 48) {
  const actions = { fold: 0, checkcall: 0, raise: 0 };
  let equity = 0;
  for (let i = 0; i < count; i++) {
    const roll = current.seededRandom(firstSeed + i * 7919)();
    const decision = current.proposePostflop(state, 1, difficulty, roll, current.seededRandom(firstSeed + i * 7919 + 901));
    actions[decision.action]++;
    equity += decision.estimates.callEquity / count;
  }
  return { actions, equity };
}

for (const difficulty of ['hard', 'pro']) {
  test(`${difficulty} adapts to a credible bluff line vs value-heavy river overbet`, () => {
    const value = scene(current, { price:120 });
    const bluff = scene(current, { price:120, history:'bluff' });
    assert.equal(value.currentBet, bluff.currentBet);
    assert.deepEqual(value.players.map(p => p.totalBet), bluff.players.map(p => p.totalBet));
    const aggressive = sample(value, difficulty);
    const passive = sample(bluff, difficulty);
    assert.ok(aggressive.actions.checkcall < passive.actions.checkcall,
      JSON.stringify({ engine:'B1.2', dealSeed, firstSeed, hand:value.handNo, difficulty, aggressive, passive }));
  });
  test(`${difficulty} responds less often to an overbet at matched history`, () => {
    const small = sample(scene(current, { price:30 }), difficulty);
    const large = sample(scene(current, { price:120 }), difficulty);
    assert.ok(small.actions.fold < large.actions.fold, JSON.stringify({ dealSeed, firstSeed, difficulty, small, large }));
  });
}

for (const [street, multiway, price] of [
  ['flop', false, 8], ['turn', false, 21], ['river', false, 120],
  ['flop', true, 37], ['turn', true, 48], ['river', true, 95]
]) {
  test(`${street} ${multiway ? 'multiway' : 'heads-up'}: hidden cards and future deck cannot affect the policy`, () => {
    const original = scene(current, { street, multiway, price });
    // Swap unknown opponent cards and known-to-the-test future cards. The
    // altered state still has unique cards and the actor's view is identical.
    const changed = {
      ...original,
      players: original.players.map((p,i) => i ? p : { ...p, hole: original.deck.slice(0, 2) }),
      deck: [...original.deck.slice(2), ...original.players[0].hole].reverse()
    };
    for (const difficulty of ['casual', 'hard', 'pro']) {
      for (let i = 0; i < 12; i++) {
        const seed = firstSeed + i * 7919;
        const run = state => {
          let snapshot;
          const result = current.aiMove(state, 1, difficulty, null, current.seededRandom(seed),
            current.seededRandom(seed + 901), decision => { snapshot = decision; });
          const frame = result.timeline[state.timeline.length];
          return { snapshot, action: frame.action, committed: frame.players[1].totalBet - state.players[1].totalBet };
        };
        const outcome = run(original);
        assert.deepEqual(outcome, run(changed), JSON.stringify({
          engine:'B1.2', hand:original.handNo, action:original.actionId + 1, dealSeed, seed, equitySeed:seed+901, difficulty
        }));
        assert.equal(outcome.snapshot.model, difficulty === 'casual' ? 'uniform' : 'weighted');
        assert.ok(outcome.committed >= 0 && outcome.committed <= original.players[1].stack);
        if (multiway) {
          assert.ok(outcome.snapshot.call.contests.some(p => p.opponents.length === 2));
          assert.ok(outcome.snapshot.call.contests.some(p => p.opponents.length === 1));
        }
      }
    }
  });
}

test('weighted sampler assigns disjoint opponent cards across seven seats', () => {
  const { weightedOpponentSampler } = require('../app/postflop-range.ts');
  const state = current.newHand(Array(8).fill(100), 0, 630, current.seededRandom(dealSeed), undefined, 'synthetic-b12');
  const available = [...state.deck, ...state.players.slice(1).flatMap(seat => seat.hole)];
  const opponents = Array.from({length:7}, (_, seat) => ({
    seat, position:'UTG', profile:{ aggression:0, caution:0 }, actions:[]
  }));
  const sampler = weightedOpponentSampler(opponents, available, 8, true, current.seededRandom(firstSeed));
  for (let i = 0; i < 100; i++) {
    const result = sampler.sample();
    assert.equal(result.hands.size, 7);
    assert.equal(result.used.size, 14);
    assert.ok([...result.used].every(card => available.includes(card) && !state.players[0].hole.includes(card)));
  }
});

test('Hard and Pro complete seeded hands legally with one settlement', () => {
  for (const difficulty of ['hard', 'pro']) {
    for (let hand = 1; hand <= 30; hand++) {
      const seed = firstSeed + hand * 7919;
      const stacks = hand % 3 === 0 ? [14, 70, 25, 60, 80, 100, 35, 40] : [40, 30, 18];
      const total = stacks.reduce((a,b) => a + b);
      const ai = current.seededRandom(seed);
      const equity = current.seededRandom(seed + 901);
      let game = current.newHand(stacks, hand % stacks.length, 700 + hand,
        current.seededRandom(dealSeed + hand), undefined, 'synthetic-b12');
      for (let action = 0; action < 300 && !game.finished; action++) {
        const label = `B1.2 ${difficulty}, deal ${dealSeed + hand}, AI ${seed}, equity ${seed+901}, hand ${game.handNo}, action ${action+1}`;
        if (game.turn === null) {
          assert.equal(current.forcedRunoutReady(game), true, label);
          game = current.advanceStreet(game);
          continue;
        }
        const actor = game.turn;
        const next = actor ? current.aiMove(game, actor, difficulty, null, ai, equity) : current.act(game, actor, 'checkcall');
        const frame = next.timeline[game.timeline.length];
        assert.equal(frame?.actor, actor, label);
        if (frame.currentBet > game.currentBet) assert.equal(current.mayRaise(game, actor), true, label);
        const paid = frame.players[actor].totalBet - game.players[actor].totalBet;
        assert.ok(paid >= 0 && paid <= game.players[actor].stack, label);
        game = next;
      }
      assert.equal(game.finished, true, `hand ${700 + hand}, seed ${seed}`);
      assert.ok(Math.abs(game.players.reduce((sum, p) => sum + p.stack, 0) - total) < 1e-8);
      assert.strictEqual(current.showdown(game), game);
    }
  }
});

test('tight entry weighs stronger hands and aggressive overbets retain more bluffs', () => {
  const { weightedOpponentSampler } = require('../app/postflop-range.ts');
  const { preflopHandScore } = require('../app/preflop-strategy.ts');
  const { bestScore } = require('../app/poker-engine.ts');
  const state = scene(current);
  const visible = [...state.board, ...state.players[1].hole];
  const available = [...state.deck, ...state.players[0].hole]
    .filter(card => !visible.some(known => known.rank === card.rank && known.suit === card.suit));
  function sampled(profile, actions) {
    const sampler = weightedOpponentSampler([{ seat:0, position:'UTG', profile, actions }],
      available, 8, true, current.seededRandom(firstSeed));
    let entryStrength = 0;
    let bluffs = 0;
    for (let i = 0; i < 600; i++) {
      const hand = sampler.sample().hands.get(0);
      entryStrength += preflopHandScore(hand);
      if (bestScore([...hand, ...state.board])[0] === 0) bluffs++;
    }
    return { entryStrength, bluffs };
  }
  const opened = [{ kind:'bet', board:[], size:2.5 }];
  const tight = { aggression:-.08, caution:.08 };
  const loose = { aggression:.02, caution:-.10 };
  const aggressive = { aggression:.12, caution:-.06 };
  assert.ok(sampled(tight, opened).entryStrength > sampled(loose, opened).entryStrength);
  const overbet = [...opened, {kind:'bet', board:state.board, size:1.25}];
  assert.ok(sampled(aggressive, overbet).bluffs > sampled(tight, overbet).bluffs);
});
