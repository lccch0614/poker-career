const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const ts = require('typescript');

for (const ext of ['.ts', '.tsx']) require.extensions[ext] = (mod, filename) => {
  let source = fs.readFileSync(filename, 'utf8');
  if (filename.endsWith('/app/page.tsx')) {
    source += '\nexport { newHand, seededRandom, aiMove, mayRaise, act, forcedRunoutReady, advanceStreet, showdown, isRecoverablePokerState };';
  }
  mod._compile(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 }
  }).outputText, filename);
};
const { newHand, seededRandom, aiMove, mayRaise, act, forcedRunoutReady, advanceStreet, showdown, isRecoverablePokerState } = require('../app/page.tsx');
const cards = codes => codes.split(' ').map(code => ({
  rank: '23456789TJQKA'.indexOf(code[0]) + 2, suit: code[1]
}));
const dealSeed = 51031;
const aiSeed = 51419;

function shortAllIn() {
  const base = newHand([12, 90, 90], 0, 481, seededRandom(dealSeed), undefined, 'synthetic-b11');
  return {
    ...base, street: 'river', board: cards('As Ks Qs Js 2d'), turn: 1, pending: [false, true, true],
    currentBet: 2, minRaise: 2, timeline: [],
    players: base.players.map((player, index) => ({
      ...player, hole: [cards('3c 4c'), cards('Ts 5c'), cards('9c 8c')][index], stack: index === 0 ? 0 : 80,
      totalBet: index === 0 ? 12 : 10, streetBet: index === 0 ? 2 : 0, allIn: index === 0
    }))
  };
}

test('B1.1 hand 481: a zero-stack player must not force a deep-stack shove', () => {
  const game = shortAllIn();
  assert.equal(mayRaise(game, 1), true);
  const moved = aiMove(game, 1, 'pro', null, seededRandom(aiSeed));
  const target = moved.timeline[0].players[1].streetBet;
  assert.ok(target > 2 && target < 80, `deal seed ${dealSeed}, AI seed ${aiSeed}, hand 481, action 1: expected a non-all-in raise, got ${target}`);
});

const { callPots, wagerDepths } = require('../app/decision-pots.ts');

test('depth ignores locked seats and keeps the maximum cover per actionable seat', () => {
  const game = shortAllIn();
  assert.deepEqual(wagerDepths(game.players, 1, 2), [{ index: 2, depth: 80 }]);
  const alone = { ...game, players: game.players.map((p, i) => i === 2 ? { ...p, folded: true } : p) };
  assert.deepEqual(wagerDepths(alone.players, 1, 2), []);
  assert.equal(mayRaise(alone, 1), false);
  assert.equal(forcedRunoutReady(alone), false);
  const called = act(alone, 1, 'raise', 80);
  assert.equal(called.timeline[0].players[1].stack, 78);
  assert.equal(called.timeline[0].currentBet, 2);
});

test('short call only buys eligible layers; folded chips are dead money', () => {
  const players = [
    { stack: 7, streetBet: 0, totalBet: 5, folded: false, allIn: false },
    { stack: 0, streetBet: 3, totalBet: 8, folded: false, allIn: true },
    { stack: 62, streetBet: 14, totalBet: 19, folded: false, allIn: false },
    { stack: 95, streetBet: 0, totalBet: 5, folded: true, allIn: false }
  ];
  const call = callPots(players, 0, 14, 2, 0);
  assert.deepEqual(call, {
    cost: 7, contests: [{ amount: 20, opponents: [1, 2] }, { amount: 9, opponents: [1, 2] }, { amount: 8, opponents: [2] }],
    amount: 37, odds: 7 / 37, guaranteed: 0, refund: 0
  });
  const ante = callPots(players, 0, 14, 2, 2);
  assert.equal(ante.contests[0].amount, 22);
  assert.equal(ante.amount, 39);
});

for (const [increase, reopens] of [[9.5, false], [10, true]]) {
  test(`cumulative short raises by ${increase} facing a 10-BB reopening threshold`, () => {
    let game = newHand([100, 100, 14, 10 + increase], 0, 482, seededRandom(dealSeed), undefined, 'synthetic-b11');
    game = { ...game, street: 'turn', board: cards('2c 5s 8d Jh'), turn: 0, currentBet: 0, minRaise: 1,
      timeline: [], pending: [true, true, true, true], players: game.players.map((p, i) => ({
        ...p, stack: [100, 100, 14, 10 + increase][i], streetBet: 0, totalBet: 0
      })) };
    game = act(game, 0, 'raise', 10);
    game = act(game, 1, 'checkcall');
    game = act(game, 2, 'raise', 14);
    game = act(game, 3, 'raise', 10 + increase);
    assert.equal(game.turn, 0);
    assert.equal(game.minRaise, 10);
    assert.equal(mayRaise(game, 0), reopens);
  });
}

test('manual two-run awards: main, side, tie and unmatched refund', () => {
  const amounts = [10, 20, 30, 5];
  const base = newHand(amounts, 0, 483, seededRandom(dealSeed), undefined, 'synthetic-b11');
  const game = {
    ...base, street: 'turn', board: cards('2h 3h 4h 5h'), deck: cards('6h 9c'), runoutPending: true,
    players: base.players.map((p, i) => ({ ...p, stack: 0, totalBet: amounts[i], folded: i === 3, allIn: i !== 3,
      hole: [cards('Ah Tc'), cards('6c 7c'), cards('Ks Qs'), cards('Kd Qd')][i] }))
  };
  const settled = showdown(game, 2);
  // First board: wheel straight flush wins main; 7-high straight wins side.
  // Second board: board straight flush plays for every eligible seat.
  assert.deepEqual(settled.showdownAwards.map(({run, amount, winners, refund}) => [run, amount, winners, refund]), [
    [0, 10, [0], false], [1, 10, [0,1,2], false],
    [0, 7.5, [0], false], [1, 7.5, [0,1,2], false],
    [0, 10, [1], false], [1, 10, [1,2], false],
    [0, 5, [2], true], [1, 5, [2], true]
  ]);
  assert.ok(Math.abs(settled.players.reduce((sum, p) => sum + p.stack, 0) - 65) < 1e-8);
  assert.strictEqual(showdown(settled, 2), settled);
});

for (const [version, stacks] of [[1, [20,20]], [2, [10,30,30]], [3, [70,40,8,100]]]) {
  test(`repeatable synthetic B1.1 hand ${500 + version}`, () => {
    function play() {
      const ai = seededRandom(aiSeed + version);
      const equity = seededRandom(aiSeed + version + 900);
      let game = newHand(stacks, 0, 500 + version, seededRandom(dealSeed + version), undefined, 'synthetic-b11');
      const actions = [];
      let steps = 0;
      while (!game.finished && steps++ < 160) {
        if (game.runoutPending) {
          game = showdown(game, 2);
          continue;
        }
        if (game.turn === null) {
          assert.equal(forcedRunoutReady(game), true);
          game = advanceStreet(game);
          continue;
        }
        const actor = game.turn;
        const next = actor === 0 ? act(game, actor, 'checkcall') : aiMove(game, actor, 'hard', null, ai, equity);
        const action = next.timeline[game.timeline.length];
        assert.ok(action && action.actor === actor);
        if (action.currentBet > game.currentBet) assert.equal(mayRaise(game, actor), true);
        const committed = action.players[actor].totalBet - game.players[actor].totalBet;
        assert.ok(committed >= 0 && committed <= game.players[actor].stack);
        actions.push(action.action);
        game = next;
      }
      assert.equal(game.finished, true);
      assert.ok(Math.abs(game.players.reduce((sum, p) => sum + p.stack, 0) - stacks.reduce((a,b) => a+b)) < 1e-8);
      return { actions, board: game.board, stacks: game.players.map(player => player.stack), awards: game.showdownAwards };
    }
    const first = play();
    const second = play();
    const firstDivergent = first.actions.findIndex((action, index) => action !== second.actions[index]);
    assert.deepEqual(second, first, `B1.1: deal ${dealSeed + version}, AI ${aiSeed + version}, equity ${aiSeed + version + 900}, hand ${500 + version}, first divergent action ${firstDivergent + 1 || 'none'}`);
  });
}

test('four Beta 1.0 saves restore the exact ledger and pending runout', () => {
  const { newCareerWallet, restoreCareerWallet, creditReward } = require('../app/career-bankroll.ts');
  const fixture = require('./fixtures/beta-1.0-saves.json');
  const { preflop, flop, pending, settled } = fixture.snapshots;
  assert.equal(preflop.game.street, 'preflop');
  assert.equal(flop.game.street, 'flop');
  assert.equal(pending.game.runoutPending, true);
  assert.equal(settled.game.finished, true);
  for (const snapshot of Object.values(fixture.snapshots)) {
    assert.equal(isRecoverablePokerState(snapshot), true);
    const ledger = restoreCareerWallet(snapshot.career);
    assert.deepEqual(ledger.transactions, preflop.career.transactions);
    assert.equal(ledger.balance, newCareerWallet().balance);
    const replay = creditReward(ledger, 'cash', snapshot.game.tableId, 'earlier-synthetic-event', 'bad-beat', 100);
    assert.strictEqual(replay, ledger);
  }
  assert.equal(JSON.stringify(showdown(pending.game, 2)), JSON.stringify(settled.game));
  assert.strictEqual(showdown(settled.game, 2), settled.game);
});

test('main-pool loss does not erase a side-pool win or split', () => {
  const { contestedAward } = require('../app/decision-pots.ts');
  const contests = [{ amount: 45, opponents: [1, 2] }, { amount: 60, opponents: [2] }];
  assert.equal(contestedAward([0, -1, 1], contests), 60);
  assert.equal(contestedAward([0, -1, 0], contests), 30);
  assert.equal(contestedAward([0, 0, 0], contests), 45);
});
