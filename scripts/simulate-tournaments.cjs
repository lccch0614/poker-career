const fs = require('node:fs');
const ts = require('typescript');
for (const ext of ['.ts', '.tsx']) require.extensions[ext] = (mod, filename) => {
  let source = fs.readFileSync(filename, 'utf8');
  if (filename.endsWith('/app/page.tsx')) source += '\nexport { simulateMttTable, seededRandom, withMttBounties };';
  mod._compile(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText, filename);
};
const { simulateMttTable, seededRandom, withMttBounties } = require('../app/page.tsx');
const { newMttField, completeMttRound, mttRemaining, mttStandings, mttPrize, isMttField, mttLevel } = require('../app/mtt-field.ts');
const count = Number(process.argv[2] || 30), baseSeed=Number(process.argv[3]||1007), start=Date.now(), assert=require('node:assert/strict');
const {TOURNAMENT_ENTRIES, CAREER_STARTING_BANKROLL, newCareerWallet, openTournament, creditReward, settleTournament, restoreCareerWallet} = require('../app/career-bankroll.ts');
const results=[];
let ledgerTransactions = 0, playerBountyCents = 0;
let totalHands = 0, decisions = 0, preflopDecisions = 0, folds = 0, raises = 0, allins = 0, dealt = 0, vpip = 0, pfr = 0, threeBet = 0, threeBetOpportunities = 0;
const bubbleHands = [], finalHands = [], finishHands = [];
for (let n = 0; n < count; n++) {
  let field = newMttField(100, 0);
  const seed=baseSeed+n*7919, speed=['turbo','standard','deep'][n%3], difficulty=['casual','hard','pro'][Math.floor(n/3)%3], rng = seededRandom(seed);
  if(n%2===0)field={...field,bounty:{sessionId:"stress-"+seed,cents:200,events:[]}};
  const ids = Array.from({length: 200}, (_, i) => i);
  for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
  field = { ...field, tables: Array.from({length: 25}, (_, i) => ids.slice(i * 8, i * 8 + 8)) };
  let bubble = null, final = null, round = 0;
  while (mttRemaining(field) > 1 && round < 300) {
    round++;
    field = { ...field, clock: { ...field.clock, elapsedMs: Math.floor((round - 1) / 8) * ({turbo:180000,standard:360000,deep:600000}[speed]), lastTickAt: 0 } };
    const prior=field, games=[];
    try {
    const outcomes = field.tables.map((ids, table) => {
      if (ids.length < 2) return { ids, stacks: ids.map(id => field.stacks[id]) };
      const hand = simulateMttTable(field, table, speed, 0, difficulty);games[table]=hand;assert.equal(hand.bigBlindAnte>0,mttLevel(field,speed,0)>=2);
      totalHands++;
      hand.handTrackers.forEach((tracker, i) => {
        if (hand.startingStacks[i] <= 0) return;
        dealt++; vpip += Number(tracker.vpip); pfr += Number(tracker.pfr);
        threeBet += Number(tracker.threeBet); threeBetOpportunities += Number(tracker.threeBetOpportunity);
      });
      for (const frame of hand.timeline) {
        if (frame.actor === null) continue;
        decisions++;
        if (frame.street !== 'preflop') continue;
        preflopDecisions++;
        if (frame.action.includes('棄牌')) folds++;
        if (/加注|全押至/.test(frame.action)) raises++;
        if (frame.action.includes('全押')) allins++;
      }
      return { ids, stacks: hand.players.map(p => p.stack) };
    });
    field = withMttBounties(completeMttRound(field, outcomes),games,prior.tables);
    assert(isMttField(field),"invalid player/finishing/bounty data");
    assert(field.tables.every(t=>t.length>=1&&t.length<=8));
    if(field.tables.length>1)assert(Math.max(...field.tables.map(t=>t.length))-Math.min(...field.tables.map(t=>t.length))<=1);
    if(mttRemaining(field)<=8)assert.equal(field.tables.length,1);
    if (bubble === null && mttRemaining(field) <= 30) bubble = round;
    if (final === null && mttRemaining(field) <= 8) final = round;
    if (Math.abs(field.stacks.reduce((a,b) => a + b, 0) - 20000) > .01) throw new Error(`chip conservation failed: run ${n+1}`);
    }catch(e){console.error(JSON.stringify({seed,speed,difficulty,round,prior,field}));throw e;}
  }
  if (mttRemaining(field) !== 1) throw new Error(`tournament ${n+1} did not finish`);
  const standings=mttStandings(field);assert.equal(standings.length,200);assert.equal(standings.filter(e=>e.place===1).length,1);assert.equal(new Set(standings.map(e=>e.id)).size,200);
  // Equal starting stacks in the same synchronized round may tie. Competition ranks skip the tied places.
  let position=1;while(position<=200){const group=standings.filter(e=>e.place===position);assert(group.length>0);position+=group.length;}assert.equal(position,201);
  const ranks=standings.map(e=>e.place),prizeTotal=standings.reduce((s,e)=>s+mttPrize(20,e.place,ranks),0);assert(Math.abs(prizeTotal-4000)<=.31);
  const hero=standings.find(e=>e.id===0);assert.equal(hero.place,field.heroPlace??1);
  if(field.bounty){assert.equal(field.bounty.events.length,199);assert.equal(new Set(field.bounty.events.map(e=>e.eliminated)).size,199);}
  const entry = TOURNAMENT_ENTRIES[0];
  let wallet = openTournament(newCareerWallet(), `stress-${seed}`, entry, 200, !!field.bounty);
  assert.ok(wallet);
  let bountyCents = 0;
  for (const event of field.bounty?.events ?? []) {
    const cents = event.recipients.find(recipient => recipient.id === 0)?.cents ?? 0;
    if (!cents) continue;
    const credited = creditReward(wallet, "tournament", `stress-${seed}`, event.id, "bounty", cents / 100);
    assert.ok(credited);
    assert.equal(creditReward(credited, "tournament", `stress-${seed}`, event.id, "bounty", cents / 100), credited);
    wallet = credited;
    bountyCents += cents;
  }
  const settledWallet = settleTournament(wallet, `stress-${seed}`, hero.place, ranks);
  assert.ok(settledWallet);
  assert.equal(settleTournament(settledWallet, `stress-${seed}`, hero.place, ranks), null);
  assert.equal(settledWallet.transactions.filter(tx => tx.kind === "prize").length, 1);
  assert.equal(Math.round(settledWallet.balance * 100), Math.round((CAREER_STARTING_BANKROLL - entry) * 100) + bountyCents + Math.round(mttPrize(entry, hero.place, ranks) * 100));
  assert.deepEqual(restoreCareerWallet(JSON.parse(JSON.stringify(settledWallet))).transactions, settledWallet.transactions);
  ledgerTransactions += settledWallet.transactions.length;
  playerBountyCents += bountyCents;
  results.push({seed,speed,difficulty,rounds:round,heroPlace:hero.place,bounty:!!field.bounty,prizeTotal:+prizeTotal.toFixed(2)});
  bubbleHands.push(bubble); finalHands.push(final); finishHands.push(round);
  process.stderr.write(`completed ${n+1}/${count}\n`);
}
const average = values => +(values.reduce((a,b) => a+b,0) / values.length).toFixed(1);
console.log(JSON.stringify({ tournaments: count, ledgerTransactions, playerBountyCents, baseSeed, seedStep:7919, elapsedMs:Date.now()-start, rounds:finishHands.reduce((a,b)=>a+b,0), results, players: count*200, tableHands: totalHands, playerHands: dealt, vpipPct: +(vpip/dealt*100).toFixed(1), pfrPct: +(pfr/dealt*100).toFixed(1), threeBetOpportunityPct: +(threeBet/threeBetOpportunities*100).toFixed(1), decisions, preflopDecisions, preflopFoldPct: +(folds/preflopDecisions*100).toFixed(1), preflopRaisePct: +(raises/preflopDecisions*100).toFixed(1), preflopAllInPct: +(allins/preflopDecisions*100).toFixed(1), averageRoundsToMoney: average(bubbleHands), averageRoundsToFinal8: average(finalHands), averageRoundsToWinner: average(finishHands), finishRange: [Math.min(...finishHands), Math.max(...finishHands)], note: 'Synchronized simulated rounds; 8 rounds per 3-minute blind level, not observed wall-clock duration.' }, null, 2));
