const assert = require('node:assert/strict');
const test = require('node:test');
const {fixture, engine} = require('./fixtures/tournament-all-in.cjs');
const {projectTournamentCall, evaluateTournamentCall} = require('../app/tournament-all-in.ts');
const {outcomesVsShoveRange} = require('../app/tournament-strategy.ts');
const {mttPayoutShares} = require('../app/mtt-field.ts');

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);
const project = ({ game, actor, field }) => projectTournamentCall(game.players, actor, game.currentBet,
  game.bb, game.bigBlindAntePaid, field, game.mttSeatIds);
const probabilities = {win:.25, loss:.46, tie:.29};

test('dead BBA and folded chips belong to both eligible players, with real fold and tie settlement', () => {
  const scene = fixture(3,false);
  const projection = project(scene);
  assert.deepEqual(projection.outcomes,{
    fold:[56,30,94], win:[0,86,94], loss:[86,0,94], tie:[43,43,94]
  });
  assert.equal(projection.contested,86);
  assert.equal(projection.cost,30);
  const actualFold = engine.act(scene.game,scene.actor,'fold');
  assert.deepEqual(actualFold.players.map(p=>p.stack), projection.outcomes.fold);
  assert.equal(actualFold.showdownAwards.find(a=>a.refund).amount,30);

  const card = (rank,suit) => ({rank,suit});
  const deck = [10,11,12,13,14].map(rank=>card(rank,'c'));
  const tie = engine.act({...scene.game, deck, players:scene.game.players.map((p,i)=>({
    ...p,hole:i===0?[card(2,'s'),card(3,'h')]:i===1?[card(4,'s'),card(5,'h')]:p.hole
  }))},scene.actor,'checkcall');
  assert.deepEqual(tie.players.map(p=>p.stack), projection.outcomes.tie);
  assert.equal(tie.tournamentFinishes.length,0);
});

test('unmatched chips are refunded rather than included in the contested call', () => {
  const scene=fixture(3,false);
  scene.game.players[0].totalBet=42;
  scene.game.startingStacks[0]=42;
  const projection=project(scene);
  assert.equal(projection.contested,86);
  assert.deepEqual(projection.outcomes.fold,[58,30,94]);
  assert.deepEqual(projection.outcomes.win,[2,86,94]);
  assert.deepEqual(projection.outcomes.loss,[88,0,94]);
  assert.deepEqual(projection.outcomes.tie,[45,43,94]);
  const tie = engine.act({...scene.game, deck:[10,11,12,13,14].map(rank=>({rank,suit:'c'}))},scene.actor,'checkcall');
  assert.deepEqual(tie.players.map(p=>p.stack),projection.outcomes.tie);
  assert.equal(tie.showdownAwards.find(award=>award.refund).amount,2);
});

test('separate tie branches change a final-table decision; eliminated caller receives last remaining payout', () => {
  const projection = project(fixture(3,false));
  // Independent formula: prize for first plus prize for second, conditioning
  // on each possible first-place winner. Third prize here is zero.
  const expected = (hero, a, b) => 65*hero/180 + 35*(a/180*hero/(180-a) + b/180*hero/(180-b));
  const decision = evaluateTournamentCall(projection,[65,35,0],probabilities,1,40);
  close(decision.fold, expected(30,56,94));
  close(decision.call, .25*(35+30*86/180) + .29*expected(43,43,94));
  assert.equal(decision.action,'checkcall');
  assert.ok((.25+.29/2)*(35+30*86/180) < decision.fold);
  const paid = evaluateTournamentCall(projection,[55,30,15],{win:0,loss:1,tie:0},1,40);
  close(paid.call,15);
  assert.equal(paid.action,'fold');
  const flat = evaluateTournamentCall(projection,[25,25,25],probabilities,1,40);
  close(flat.call,25);
  close(flat.fold,25);
  assert.equal(flat.action,'checkcall');

  const covering = project(fixture(3,true));
  assert.equal(covering.covers,true);
  assert.deepEqual(covering.outcomes.loss,[86,50,94]);
  const everyLoss = evaluateTournamentCall(covering,[55,30,15],{win:0,loss:1,tie:0},1,90);
  const second = 86/230*50/144 + 94/230*50/136;
  close(everyLoss.call, 55*50/230 + 30*second + 15*(1-50/230-second));

  // Verify the actual 200-player payout vector with only its three live
  // seats remaining, independently of the subset ICM implementation.
  const payouts = mttPayoutShares();
  const mtt = project(fixture(3,false,3,true));
  const [first, secondPrize, third] = payouts;
  const manualMtt = (hero, a, b) => {
    const firstProbability = hero / 180;
    const secondProbability = a / 180 * hero / (180 - a) + b / 180 * hero / (180 - b);
    return first * firstProbability + secondPrize * secondProbability + third * (1 - firstProbability - secondProbability);
  };
  const actualMtt = evaluateTournamentCall(mtt,payouts,probabilities,1,40);
  const manualCall = .25 * (first*86/180 + secondPrize*94/180) + .46*third + .29*manualMtt(43,43,94);
  const manualFold = manualMtt(30,56,94);
  close(actualMtt.fold,manualFold);
  close(actualMtt.call,manualCall);
  assert.equal(actualMtt.action,manualCall>=manualFold?'checkcall':'fold');
});

test('31/200 and in-the-money pairs use full field and only the bubble carries a premium', () => {
  const odds = {win:.37, loss:.53, tie:.1};
  for (const remaining of [31,25]) {
    for (const covers of [false,true]) {
      const scene=fixture(remaining,covers);
      const projection=project(scene);
      assert.equal(scene.game.players.length,8);
      assert.equal(projection.remaining,remaining);
      const result=evaluateTournamentCall(projection,mttPayoutShares(),odds,1,covers?90:40);
      assert.equal(result.model,'large-field-bubble-approximation');
      close(result.threshold,30/86 + (remaining===31?(covers?.025:.09):0));
      assert.equal(result.action,remaining===31&&!covers?'fold':'checkcall');
    }
  }
  const nine = project(fixture(9,false));
  assert.equal(nine.remaining,9);
  assert.equal(evaluateTournamentCall(nine,mttPayoutShares(),odds,1,40).model,'small-field-icm');
});

test('ineligible calls defer to ordinary action policy; bounty preserves legacy decisions', () => {
  for (const change of [
    g=>({...g,players:g.players.map((p,i)=>i===2?{...p,folded:false}:p)}),
    g=>({...g,players:g.players.map((p,i)=>i===1?{...p,stack:25}:p)}),
    g=>({...g,players:g.players.map((p,i)=>i===2?{...p,totalBet:60}:p)}),
    g=>({...g,board:[{rank:2,suit:'c'}]}),
  ]) {
    const {game,actor}=fixture(3,false);
    assert.equal(engine.tournamentAllInCall(change(game),actor,null,engine.seededRandom(23)),null);
  }
  const {game,actor,field}=fixture(31,false);
  assert.equal(engine.tournamentAllInCall({...game,mttSeatIds:undefined},actor,field,engine.seededRandom(23)),null);
  const bounty = {...field,bounty:{sessionId:'b14-fixture',cents:200,events:[]}};
  assert.equal(engine.tournamentAllInCall(game,actor,bounty,engine.seededRandom(23)),
    engine.legacyTournamentAllInCall(game,actor,bounty,engine.seededRandom(23)));
  const short=fixture(3,false);
  assert.equal(engine.tournamentAllInCall(short.game,short.actor,null,engine.seededRandom(23),true),
    engine.legacyTournamentAllInCall(short.game,short.actor,null,engine.seededRandom(23)));
});

test('same public information and seed give identical policy despite hidden cards and undealt order', () => {
  const {game,actor,field}=fixture(31,false);
  const hiddenChanged={...game,deck:[...game.deck].reverse(),players:game.players.map((p,i)=>i===actor?p:{
    ...p,hole:[{rank:14,suit:'h'},{rank:13,suit:'s'}]
  })};
  for(const seed of [23,151,2029]) {
    const original=engine.tournamentAllInCall(game,actor,field,engine.seededRandom(seed));
    assert.ok(original==='fold'||original==='checkcall');
    assert.equal(engine.tournamentAllInCall(hiddenChanged,actor,field,engine.seededRandom(seed)),original);
  }
  const board=[10,11,12,13,14].map(rank=>({rank,suit:'c'}));
  assert.deepEqual(outcomesVsShoveRange(game.players[actor].hole, board, 100, engine.seededRandom(23), 20),
    {win:0,loss:0,tie:1});
});
