const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),ts=require('typescript');
require.extensions['.ts']=(mod,f)=>mod._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,f);
const {newCareerWallet,openCash,closeCash,rebuyCash,openTournament,settleTournament,openAof,buyAofLife,closeAof,creditReward,restoreCareerWallet}=require('../app/career-bankroll.ts');
const {tierPresentation,holdings,sessionFinancials,recentCompleted,careerNotices,tournamentPresentation,tournamentRemainingForPresentation,tournamentNotices,consumeNotices}=require('../app/career-presentation.ts');
test('visual tier progress follows exact 3/10/25 thresholds, retains existing stake eligibility',()=>{
 let wallet=newCareerWallet();
 for(let i=0;i<=25;i++){
  const p=tierPresentation(wallet);
  assert.equal(p.tier,i<3?1:i<10?2:i<25?3:4);
  assert.equal(p.next,i<3?3:i<10?10:i<25?25:undefined);
  assert(p.fraction>=0&&p.fraction<=1);
  if(i<25){wallet=openCash(wallet,'cash'+i,1);wallet=closeCash(wallet,'cash'+i,100);}
 }
});
test('achievement notices only on newly appended ledger, repeat rendering and restored histories do not replay',()=>{
 const w=newCareerWallet(),a=openCash(w,'one',1),b=closeCash(a,'one',100);
 assert.equal(careerNotices(w,a).length,1);assert.match(careerNotices(w,a)[0].text,/踏上牌桌/);
 const notices=consumeNotices(new Set(),careerNotices(w,a));
 assert.equal(notices.fresh.length,1);assert.equal(consumeNotices(notices.seen,careerNotices(w,a)).fresh.length,0);
 assert.deepEqual(careerNotices(a,a),[]);assert.deepEqual(careerNotices(b,w),[]);
 assert.deepEqual(careerNotices(a,openCash(w,'different',1)),[]);
 assert.deepEqual(careerNotices(restoreCareerWallet(b),b),[]);
});
test('cash and AOF holdings are separate from available bankroll and only active matching session IDs count',()=>{
 let w=openCash(newCareerWallet(),'c',2);w=openAof(w,'a',1);w=openTournament(w,'t',20,8);
 assert.deepEqual(holdings(w,{id:'c',stack:85},{id:'a',stack:6}),{available:2772,cash:170,aof:6,entry:20});
 assert.deepEqual(holdings(w,{id:'other',stack:85},{id:'other',stack:6}),{available:2772,cash:0,aof:0,entry:20});
});
test('cash summary reconciles buy-in, rebuy, jackpot, cashout, and interleaved transactions',()=>{
 let w=openCash(newCareerWallet(),'c',1);w=rebuyCash(w,'c');w=openTournament(w,'t',20,2);
 w=creditReward(w,'cash','c','bad','bad-beat',100);w=closeCash(w,'c',75);
 const summary=sessionFinancials(w,'cash','c');
 assert.equal(summary.initial,100);assert.equal(summary.supplemental,100);assert.equal(summary.returned,75);assert.equal(summary.jackpot,100);
 assert.equal(summary.net,-25);assert.equal(summary.startBalance,3000);assert.equal(summary.endBalance,w.balance);assert.equal(summary.interleaved,true);
 assert.deepEqual(sessionFinancials(restoreCareerWallet(w),'cash','c'),summary);
 assert.equal(w.transactions.length,5);
});
test('tournament prizes, bounty income, net losses and result readiness read authoritative ledger',()=>{
 let w=openTournament(newCareerWallet(),'t',20,2,true);
 assert.equal(sessionFinancials(w,'tournament','t').closed,false);
 w=creditReward(w,'tournament','t','bounty1','bounty',2);w=settleTournament(w,'t',2);
 let s=sessionFinancials(w,'tournament','t');assert.equal(s.entryBounty,true);assert.equal(s.prize,0);assert.equal(s.bounty,2);assert.equal(s.proceeds,2);assert.equal(s.net,-18);assert.equal(s.closed,true);
 w=openTournament(w,'win',20,2);w=settleTournament(w,'win',1);s=sessionFinancials(w,'tournament','win');assert.equal(s.prize,40);assert.equal(s.net,20);assert.equal(s.entryBounty,false);
 assert.equal(recentCompleted(w).length,2);assert.equal(recentCompleted(w)[0].id,'win');
});
test('AOF life fees and cash out including jackpot reconcile without double-counting holdings',()=>{
 let w=openAof(newCareerWallet(),'a',2);w=buyAofLife(w,'a');w=creditReward(w,'aof','a','hand','bad-beat',200);
 const active=sessionFinancials(w,'aof','a');assert.equal(active.closed,false);
 w=closeAof(w,'a',10);const s=sessionFinancials(w,'aof','a');
 assert.equal(s.initial,16);assert.equal(s.supplemental,16);assert.equal(s.returned,20);assert.equal(s.proceeds,220);assert.equal(s.net,188);
 assert.equal(holdings(w,{id:'none',stack:0},{id:'a',stack:10}).aof,0);
});
test('tournament event identities follow authoritative level, seats, final table and field completion; provisional results do not emit completion',()=>{
 const make=(level,remaining,phase,tableCount,seatIds,place=null,pending=false)=>tournamentPresentation('t',level,remaining,200,phase,tableCount,seatIds,place,pending);
 const first=make(1,200,'playing',25,'0,1');
 const bubble=make(2,31,'bubble',4,'0,2');
 assert.equal(tournamentNotices(null,first)[0].id,'tournament:t:start');
 const events=tournamentNotices(first,bubble);assert(events.some(n=>n.id.endsWith('level:2')));assert(events.some(n=>n.id.endsWith('bubble')));
 const finalTable=make(3,8,'in-the-money',1,'0,3');
 assert(tournamentNotices(bubble,finalTable).some(n=>n.id.endsWith('final-table')));
 const pending=make(3,1,'complete',1,'0',1,true);assert.equal(pending.fieldComplete,false);assert(!tournamentNotices(finalTable,pending).some(n=>n.id.endsWith('complete')));
 const final=make(3,1,'complete',1,'0',1,false);assert.equal(final.fieldComplete,true);
 const finished=tournamentNotices(pending,final);assert(finished.some(n=>n.id.endsWith('complete')));
 assert.equal(consumeNotices(new Set(finished.map(n=>n.id)),finished).fresh.length,0);
});

test("all-in zero stacks are not eliminations until settlement; MTT uses authoritative field count",()=>{assert.equal(tournamentRemainingForPresentation([10,10],[0,0],false),2);assert.equal(tournamentRemainingForPresentation([10,10],[0,20],true),1);assert.equal(tournamentRemainingForPresentation([10,10],[0,0],false,32),32);});
test('notice namespace isolates resets and unrelated saves; legacy initial load is baseline',()=>{
 const {careerNoticeNamespace,isLedgerContinuation}=require('../app/career-presentation.ts');
 const empty=newCareerWallet(),one=openCash(empty,'first',1),two=openCash(empty,'second',1);
 assert.notEqual(careerNoticeNamespace(one),careerNoticeNamespace(two));assert.notEqual(careerNoticeNamespace(empty),careerNoticeNamespace(one));
 assert(isLedgerContinuation(empty,one));assert(!isLedgerContinuation(one,two));assert(!isLedgerContinuation(one,empty));
 assert.equal(careerNoticeNamespace(structuredClone(one)),careerNoticeNamespace(one));
});
test('historical metadata is bounded, retained on reload, validated against closed ledger; bad transaction fields rejected',()=>{
 const {rememberSessionMetadata,restoreSessionMetadata}=require('../app/career-presentation.ts');
 let w=openTournament(newCareerWallet(),'t-meta',20,2);w=settleTournament(w,'t-meta',2);
 const record={id:'t-meta',mode:'tournament',place:2,entrants:2,fieldComplete:true,hands:8};
 const saved=rememberSessionMetadata([],record);
 assert.deepEqual(restoreSessionMetadata(JSON.parse(JSON.stringify(saved)),w),saved);
 assert.equal(rememberSessionMetadata(saved,record),saved);
 assert.deepEqual(restoreSessionMetadata([{...record,id:'missing'}],w),[]);
 assert.equal(restoreSessionMetadata([{...record,place:8}],w)[0].place,undefined);
 assert.throws(()=>restoreCareerWallet({...w,transactions:w.transactions.map((t,i)=>i?{...t,mode:undefined}:t)}),/invalid/);
 assert.throws(()=>restoreCareerWallet({...w,transactions:w.transactions.map((t,i)=>i?{...t,mode:"cash"}:t)}),/invalid/);
 assert.throws(()=>restoreCareerWallet({...w,transactions:[{id:"bad",sessionId:"x",kind:"cash-out",mode:"cash",amount:-20,at:1}],balance:2980}),/invalid/);
 assert.throws(()=>restoreCareerWallet({...w,transactions:[{id:"bad",sessionId:"x",kind:"buy-in",mode:"cash",amount:-4000,at:1},{id:"later",sessionId:"x",kind:"cash-out",mode:"cash",amount:2000,at:2}],balance:1000}),/invalid/);
});
