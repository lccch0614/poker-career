const fs=require('fs'),path=require('path'),root=process.cwd(),ts=require(root+'/node_modules/typescript');
for(const ext of ['.ts','.tsx'])require.extensions[ext]=(m,f)=>{
 let src=fs.readFileSync(f,'utf8');if(f.endsWith('/app/page.tsx'))src+='\nexport {newHand,newAof,showdown,act,madeHandText,handNet,hudRate,buildHandRecord,seededRandom};';
 m._compile(ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText,f)
};
const {newHand,newAof,showdown,act,madeHandText,handNet,hudRate,buildHandRecord,seededRandom}=require(root+'/app/page.tsx'),{newCareerWallet,openCash,closeCash,rebuyCash,openTournament,settleTournament,openAof,buyAofLife,closeAof,creditReward}=require(root+'/app/career-bankroll.ts'),{emptySessionStats}=require(root+'/app/session-stats.ts'),assert=require('node:assert/strict');
const c=(rank,suit)=>({rank,suit});
const holes=[c(13,'h'),c(10,'h')],board=[c(14,'d'),c(11,'d'),c(6,'d'),c(11,'h')];
assert.equal(madeHandText(holes,board),'一對 J · 公共牌成對');assert.equal(madeHandText([c(11,'s'),c(2,'s')],board.slice(0,3)),'一對 J · 底牌參與成對');
assert.equal(hudRate(0,0),'—');assert.equal(hudRate(0,10),'0%');
function fixture(mode){
 if (mode.startsWith('b13-')) {
   const { riverRecord } = require('../fixtures/replay-practice.cjs');
   const live = mode === 'b13-active';
   const legacy = mode === 'b13-legacy';
   const overbet = legacy || mode === 'b13-overbet';
   const sample = riverRecord({newHand,act,buildHandRecord,seededRandom}, {
     bet:overbet?25:10, opponentStack:mode==='b13-no-raise'?20:100, action:mode==='b13-review'?'raise':'checkcall', target:24,
   });
   if (legacy) delete sample.record.unit;
   const game = live ? sample.before : sample.game;
   const career = openCash(newCareerWallet(), game.tableId, 1);
   return { version:2, savedAt:Date.now(), game, career, started:live, hasActiveTable:live, gameMode:'cash',
     studyMode:true, lobbySize:2, difficulty:'hard', sessions:game.players.map(()=>emptySessionStats()),
     handHistory:[sample.record], coachReviews:[], profitHistory:[] };
 }

 let game=newHand(Array(8).fill(100),5,2,()=>.32,undefined,'decision-test');
 game.turn=2;game.street='turn';game.board=board;game.players[0].hole=holes;
 game.players[0].stack=71;game.players[0].totalBet=0;
 game.players.forEach(player=>{player.streetBet=0});
 game.currentBet=0;game.minRaise=1;game.pending=game.players.map(()=>true);
 game=act(game,2,'raise',29.5);game.turn=0;
 if(mode.startsWith('qa-street-')){
   const street=mode.slice(10);game=newHand([100,100],0,1,()=>.42,undefined,'qa-'+street);
   while(game.street!==street&&!game.finished)game=act(game,game.turn,'checkcall');
   if(game.turn!==0&&!game.finished)game=act(game,game.turn,'checkcall');
 }
 if(mode==='qa-ai'){game=newHand([100,100],1,1,()=>.42,undefined,'qa-ai');}
 if(mode==='qa-hard-live'||mode==='qa-pro-live'){
   game=newHand([100,100],0,601,()=>.42,undefined,mode);
   while(game.street!=='river')game=act(game,game.turn,'checkcall');
 }

 if(mode==='check'){game.currentBet=0;game.timeline=[];}
 if(mode==='blind'){game.players[0].streetBet=1;game.players[0].stack=70;}
 if(mode==='short'){game.players[0].stack=7;game.players[0].totalBet=93;}
 if(mode==='watch'){game.turn=7;game.players.forEach((p,i)=>p.folded=i!==0&&i!==7);game.currentBet=0;}
 if(mode==='motion-refund'){
   game=newHand([100,100],0,2,()=>.42,undefined,'animation-refund');
   game.turn=1;game=act(game,1,'raise',10);game.turn=0;
 }
 if(['motion-auto-fold','motion-quick-fold'].includes(mode)){
   game=newHand([100,100],0,2,()=>.42,undefined,'animation-auto-fold');
   game.players[0].hole=[c(7,'c'),c(2,'d')];game.turn=0;
 }
 if(['motion-allin','motion-allin-fast','motion-sidepot','motion-skip'].includes(mode)){
   const side=mode==='motion-sidepot';
   game=newHand(side?[10,20,30]:[20,20],side?0:1,2,()=>.41,undefined,'animation-cinematic');
   game.allowRunouts=false;
   game.turn=1;game=act(game,1,'raise',20);
   if(side){game=act(game,2,'raise',30);}
 }
 if(['motion-squeeze','motion-two-run'].includes(mode)){
   game=newHand([20,20],0,1,()=>.41,undefined,'animation-squeeze');
   game.allowRunouts=true;game=act(game,game.turn,'raise',20);game=act(game,game.turn,'checkcall');
 }
 if(mode==='deal8'){
   game=newHand(Array(8).fill(100),5,2,()=>.42,undefined,'animation-deal8');
   while(!game.finished)game=act(game,game.turn,'fold');
 }
 if(['motion-river','motion-turn','motion-tournament','motion-ready','motion-ready-tournament'].includes(mode)){
   game=newHand([100,100,100],1,2,()=>.42,undefined,'animation-test');
   game.street=['motion-turn','motion-ready','motion-ready-tournament'].includes(mode)?'turn':'river';
   game.board=[10,11,12,13,14].slice(0,game.street==='turn'?4:5).map(rank=>c(rank,'h'));
   game.players.forEach((p,i)=>{p.hole=[c(i+2,'c'),c(i+6,'s')];p.stack=i?90:92;p.totalBet=i?10:8;p.streetBet=i?2:0;});
   game.turn=0;game.pending=[true,false,false];game.currentBet=2;game.minRaise=2;
   game.timeline=[];
   if(mode.startsWith('motion-ready'))game.button=2;
 }
 if(mode==='split'){
   game=newHand([10,20,30,30],1,2,()=>.42);
   game.board=[10,11,12,13,14].map(rank=>c(rank,'h'));
   game.players.forEach((p,i)=>{p.hole=[c(i+2,'c'),c(i+6,'s')];p.stack=0;p.allIn=i!==3;p.folded=i===3;p.totalBet=game.startingStacks[i]});
   game=showdown(game);
 }
 if (mode.startsWith('b15-')) {
   const size=Number(mode.split('-').at(-1)) || 8;
   game=newHand(Array(size).fill(1234567.75),0,2,seededRandom(15),undefined,mode);
   game.board=board.slice(0,3);
   game.street='flop';
   game.turn=0;
   game.players.forEach((player,index)=>{
     const wager=index ? 123456.75 : 1;
     player.streetBet=player.totalBet=wager;
     player.stack=game.startingStacks[index]-wager;
     if(index) player.name='對手 '+index+' · 長名稱';
   });
   game.currentBet=123456.75;
   game.minRaise=123456;
   game.timeline=[];
   if(mode==='b15-showdown') {
     game.board=[10,11,12,13,14].map(rank=>c(rank,'h'));
     game.players.forEach((player,index)=>{
       player.hole=[c(index+2,'c'),c(index+2,'s')];
       player.stack=0;
       player.streetBet=0;
       player.totalBet=game.startingStacks[index];
       player.allIn=true;
     });
     game=showdown(game);
   }
 }
 let aof,career=newCareerWallet(),mtt,tournamentMoments;let careerMode=null;
 if(mode==='aof'){aof=newAof();aof.game.turn=0;}
 if(mode==='aof-squeeze'){
   aof=newAof();aof.game=newHand([8,8,8,8],1,2,()=>.35,undefined,'aof-squeeze',.25);
   aof.game.players.forEach(p=>{p.stack=0;p.allIn=true;p.totalBet=8});
   aof.game=showdown(aof.game);aof.revealStep=3;
 }
 if(mode==='career-dashboard'){
   career=openCash(career,'past-cash',1);career=closeCash(career,'past-cash',120);
   career=openTournament(career,'past-tourney',20,2);career=settleTournament(career,'past-tourney',1);
   career=openAof(career,'past-aof',1);career=closeAof(career,'past-aof',3);
   career=openCash(career,game.tableId,1);
 }
 if(mode==='career-cash-result'){
   game=newHand([100,100],0,4,()=>.42,undefined,'career-cash-result');
   while(!game.finished)game=act(game,game.turn,'fold');
   career=openCash(career,game.tableId,1);career=rebuyCash(career,game.tableId);
   career=closeCash(career,game.tableId,game.players[0].stack);
 }
 if(['career-tournament-result','career-bounty-result','career-mtt-eliminated'].includes(mode)){
   careerMode='tournament';
   game=mode==='career-bounty-result'?newHand([100,200,0],0,8,()=>.42,[2,2,2],mode,0,.5,1,0,[{seat:2,place:3,handNo:7}]):newHand([100,100],0,8,()=>.42,[2,2],mode,0,.5,1,0,[]);
   game.board=[c(2,'h'),c(5,'c'),c(9,'s'),c(11,'d'),c(13,'h')];
   game.players[0].hole=mode==='career-tournament-result'?[c(14,'s'),c(14,'d')]:[c(3,'s'),c(4,'d')];
   game.players[1].hole=[c(12,'s'),c(12,'d')];
   game.players.forEach((p,i)=>{p.stack=i===1&&mode==='career-bounty-result'?100:0;p.totalBet=i<2?100:0;p.streetBet=0;p.allIn=i<2;p.folded=i>=2});
   game=showdown(game);
   const bounty=mode==='career-bounty-result';
   career=openTournament(career,game.tableId,20,mode==='career-mtt-eliminated'?200:bounty?3:2,bounty);
   if(bounty)career=creditReward(career,'tournament',game.tableId,'prior-opponent','bounty',2);
   if(mode==='career-mtt-eliminated'){
     const {newMttField}=require(root+'/app/mtt-field.ts');mtt=newMttField(100);
     const alive=Array.from({length:31},(_,i)=>i+1);
     mtt.stacks=mtt.stacks.map((v,i)=>alive.includes(i)?i===1?17000:100:0);
     mtt.tables=[alive.slice(0,8),alive.slice(8,16),alive.slice(16,24),alive.slice(24)];
     mtt.finishes=[{id:0,place:32,handNo:8},...Array.from({length:168},(_,i)=>({id:i+32,place:i+33,handNo:7}))];
     mtt.heroPlace=32;mtt.handNo=9;mtt.buttons=mtt.tables.map(t=>t[0]);mtt.tableHands=mtt.tables.map(()=>0);game.mttSeatIds=[0,1];
     career=settleTournament(career,game.tableId,32);
   }else career=settleTournament(career,game.tableId,game.players[0].stack>0?1:2);
 }
 if(mode==='career-blind'){
   careerMode='tournament';game=newHand([100,100],1,8,()=>.42,[2,2],mode,0,.5,1,0,[]);
   while(!game.finished)game=act(game,game.turn,'fold');
   career=openTournament(career,game.tableId,20,2);
 }
 if(mode==='b14-recap'||mode==='tournament-resize'){
   const {newMttField}=require(root+'/app/mtt-field.ts');
   const resize=mode==='tournament-resize';
   const stacks=[2500,2500,2500,2500,2500,2500,2500,resize?2500:1200];
   careerMode='tournament';
   game=newHand(stacks,0,1,()=>.42,Array(8).fill(2),mode,0,.5,1,0,[]);
   game.mttSeatIds=[0,1,2,3,4,5,6,7];
   game.board=[c(2,'h'),c(5,'c'),c(9,'s'),c(11,'d'),c(13,'h')];
   game.players[0].hole=[c(14,'s'),c(14,'d')];
   game.players[7].hole=[c(12,'s'),c(12,'d')];
   game.players.forEach((p,i)=>{
     p.totalBet=i===0||i===7?stacks[7]:0;p.stack=stacks[i]-p.totalBet;p.streetBet=0;
     p.allIn=i===7;p.folded=i!==0&&i!==7;
   });
   game=showdown(game);
   mtt=newMttField(100);
   const alive=resize?8:9;
   mtt.stacks=[...stacks,...(resize?[]:[1300]),...Array(200-alive).fill(0)];
   mtt.tables=resize?[[0,1,2,3,4,5,6,7]]:[[0,1,2,3,4,5,6,7],[8]];
   mtt.buttons=mtt.tables.map(table=>table[0]);
   mtt.tableHands=mtt.tables.map(()=>0);
   mtt.finishes=Array.from({length:200-alive},(_,i)=>({id:i+alive,place:i+alive+1,handNo:1}));
   career=openTournament(career,game.tableId,20,200);
   tournamentMoments=[{id:`tournament:${mode}:recap:money`,sessionId:mode,kind:'money',remaining:30,
     at:career.transactions[0].at,handId:`${mode}-999`}];
 }
 if(mode==='career-final-table'){
   careerMode='tournament';game=newHand(Array(8).fill(2500),0,1,()=>.42,Array(8).fill(2),mode,0,.5,1,0,[]);
   game.mttSeatIds=[0,1,2,3,4,5,6,7];
   const {newMttField}=require(root+'/app/mtt-field.ts');mtt=newMttField(100);
   mtt.stacks=mtt.stacks.map((_,i)=>i<8?2500:0);mtt.tables=[[0,1,2,3,4,5,6,7]];
   mtt.finishes=Array.from({length:192},(_,i)=>({id:i+8,place:i+9,handNo:1}));mtt.buttons=[0];mtt.tableHands=[0];career=openTournament(career,game.tableId,20,200);
 }
 if(mode==='career-aof-result'){
   aof=newAof();aof.game=newHand([8,8,8,8],0,3,()=>.42,undefined,'career-aof-result',.25);
   while(!aof.game.finished)aof.game=act(aof.game,aof.game.turn,'fold');
   aof.runFinished=true;aof.cashOutEarly=true;aof.revealStep=5;aof.runHands=3;
   const id=aof.game.tableId+':1';career=openAof(career,id,1);career=buyAofLife(career,id);career=closeAof(career,id,aof.game.players[0].stack);
 }
 return {version:mode==="qa-legacy"?1:2,career:mode==="qa-legacy"?undefined:career,mtt,tournamentMoments,savedAt:Date.now(),started:true,hasActiveTable:true,handFilter:{enabled:mode==='motion-auto-fold',scope:'global',hands:mode==='motion-auto-fold'?['AA']:[],positionHands:{}},game,gameMode:careerMode??((['watch','tournament','motion-tournament','motion-ready-tournament'].includes(mode)||mode.startsWith('b15-tournament'))?'tournament':'cash'),lobbySize:game.players.length,difficulty:mode==='qa-hard-live'?'hard':mode==='qa-pro-live'?'pro':'casual',sessions:game.players.map(()=>emptySessionStats()),handHistory:[],coachReviews:[],profitHistory:[],aof,aofOpen:!!aof};
}
const server=require('http').createServer((req,res)=>{
 const u=new URL(req.url,'http://localhost');let f=path.join(root,'dist',u.pathname==='/'?'index.html':u.pathname);
 if(!f.startsWith(path.join(root,'dist')+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()) {res.writeHead(404);return res.end()}
 let data=fs.readFileSync(f);if(u.pathname==='/'&&u.searchParams.has('mode')){let save=fixture(u.searchParams.get('mode'));data=data.toString().replace('<head>','<head><script>localStorage.clear();localStorage.setItem("poker-auto-resume",location.search.includes("career-dashboard")?"no":"yes");localStorage.setItem("poker-river-squeeze","yes");if(location.search.includes("motion-squeeze")||location.search.includes("b15-"))localStorage.setItem("poker-standard-motion","off");if(location.search.includes("motion-allin-fast"))localStorage.setItem("poker-standard-motion","fast");if(location.search.includes("motion-skip"))localStorage.setItem("poker-river-squeeze","no");if(location.search.includes("motion-quick-fold"))localStorage.setItem("poker-quick-fold","yes");localStorage.setItem("poker-career-save:/",'+JSON.stringify(JSON.stringify({updatedAt:Date.now(),state:save}))+')</script>')}
 res.setHeader('Content-Type',f.endsWith('js')?'text/javascript':f.endsWith('css')?'text/css':'text/html');res.end(data);
});
server.listen(0,'127.0.0.1',()=>process.send(server.address().port));
