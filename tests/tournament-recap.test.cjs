const assert = require('node:assert/strict');
const test = require('node:test');
require('./fixtures/tournament-all-in.cjs');
const {newTournamentMoments, rememberTournamentMoments, restoreTournamentMoments, tournamentRecap} = require('../app/tournament-recap.ts');
const {newCareerWallet, openTournament, settleTournament} = require('../app/career-bankroll.ts');
const state = (changes={}) => ({id:'recap-test',players:31,paid:30,tables:4,place:null,round:17,...changes});

test('ledger entry and verified thresholds form a chronological recap without manufacturing legacy history', () => {
  const wallet = openTournament(newCareerWallet(),'recap-test',20,200);
  const at = wallet.transactions[0].at;
  assert.deepEqual(tournamentRecap([],wallet,'recap-test').map(item=>item.kind),['entry']);
  assert.deepEqual(newTournamentMoments(null,state({players:8,tables:1}),at),[]);
  const paid = newTournamentMoments(state(),state({players:30,round:18}),at+1,'recap-test-17');
  assert.equal(paid[0].kind,'money');
  assert.equal(paid[0].handId,'recap-test-17');
  const final = newTournamentMoments(state({players:9,tables:2}),state({players:8,tables:1,seats:[0,1]}),at+2);
  const exit = newTournamentMoments(state({players:8,tables:1}),state({players:6,tables:1,place:7}),at+3,'recap-test-31');
  assert.equal(exit[0].place,7);
  let records = rememberTournamentMoments([], [...paid,...final,...exit]);
  assert.deepEqual(tournamentRecap(records,wallet,'recap-test').map(item=>item.kind),['entry','money','final-table','exit']);
  records = restoreTournamentMoments(JSON.parse(JSON.stringify(records)),wallet);
  assert.strictEqual(rememberTournamentMoments(records,final), records);
  assert.deepEqual(newTournamentMoments(state({place:32}),state({players:30,place:32}),at+5),[]);
  const old = settleTournament(wallet,'recap-test',7);
  assert.deepEqual(tournamentRecap([],old,'recap-test',7).map(event=>[event.kind,event.place]),
    [['entry',undefined],['exit',7]]);
  assert.equal(old.transactions.length,2);
});

test('only tracked rebalancing counts, not a bust or reordering, and recap storage is bounded', () => {
  const before=state({tables:2,seats:[0,1,2],moves:[0,0,0,0],stacks:[100,100,100,100]});
  assert.deepEqual(newTournamentMoments(before,state({tables:2,seats:[0,2],moves:[0,0,0,0],stacks:[100,0,100,100]}),1000),[]);
  assert.deepEqual(newTournamentMoments(before,state({tables:2,seats:[2,0,1],moves:[0,0,0,0],stacks:[100,100,100,100]}),1001),[]);
  const move = newTournamentMoments(before,state({tables:2,round:18,seats:[0,3,2],moves:[0,1,0,1],stacks:[100,100,100,100]}),1002);
  assert.deepEqual(move.map(event=>[event.kind,event.arrivals,event.departures]),[['table-move',1,1]]);
  const many=Array.from({length:80},(_,i)=>({...move[0],id:`tournament:recap-test:recap:table-move:${i+1}`,at:1000+i}));
  const stored=rememberTournamentMoments([],many);
  assert.equal(stored.length,27);
  assert.equal(stored.at(-1).at,1079);
});
