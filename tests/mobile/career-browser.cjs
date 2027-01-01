const {spawn}=require('node:child_process'),fs=require('node:fs'),assert=require('node:assert/strict');
// From the repo root after npm run build: node tests/mobile/scroll-browser.cjs
const fixture=require('node:child_process').fork(require.resolve('./scroll-fixture.cjs'));
const port=new Promise(resolve=>fixture.once('message',resolve));
const proc=spawn(process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless','--no-first-run','--no-default-browser-check','--remote-debugging-pipe','--disable-gpu','--user-data-dir='+fs.mkdtempSync('/private/tmp/decision-chrome-')],{stdio:['ignore','ignore','ignore','pipe','pipe']});
const requests=new Map();let buffer='',id=0,sessionId;
proc.stdio[4].on('data',data=>{buffer+=data;let pos;while((pos=buffer.indexOf('\0'))>=0){let obj=JSON.parse(buffer.slice(0,pos));buffer=buffer.slice(pos+1);requests.get(obj.id)?.(obj);requests.delete(obj.id)}});
function call(method,params={},session=sessionId){return new Promise((ok,no)=>{const n=++id;requests.set(n,r=>r.error?no(Error(JSON.stringify(r.error))):ok(r.result));proc.stdio[3].write(JSON.stringify({method,params,id:n,sessionId:session})+'\0')})}
async function js(expression){const r=await call('Runtime.evaluate',{expression,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||'JS');return r.result.value}
const pause=t=>new Promise(r=>setTimeout(r,t));
async function wait(exp){for(let i=0;i<100;i++){if(await js(exp))return;await pause(70)}throw Error(exp+' '+await js('document.body.innerText.slice(0,800)'))}
async function go(mode,selector){await call('Page.navigate',{url:'http://127.0.0.1:'+await port+'/'+(mode?'?mode='+mode:'')});await wait('document.querySelector('+JSON.stringify(selector)+')!==null')}
const timer=setTimeout(()=>{fixture.kill();proc.kill();process.exit(2)},150000);
(async()=>{const t=await call('Target.createTarget',{url:'about:blank'});sessionId=(await call('Target.attachToTarget',{targetId:t.targetId,flatten:true})).sessionId;

const evidenceDir=process.env.POKER_CAREER_EVIDENCE;
async function evidence(name,selector){
 if(!evidenceDir)return;
 if(selector){await js(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'start',behavior:'instant'})`);await pause(200);}
 const {data}=await call('Page.captureScreenshot');fs.writeFileSync(evidenceDir+'/'+name+'.png',Buffer.from(data,'base64'));
}
async function viewport(width,height){await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<700});}
async function checkFit(){assert(await js('document.documentElement.scrollWidth<=innerWidth+1 && [...document.querySelectorAll(".career-dashboard,.career-achievements,.career-session-summary")].every(e=>e.scrollWidth<=e.clientWidth+1)'))}
await call('Page.enable');
await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
await viewport(430,932);
await go('cash','.pt-choices');await js("localStorage.setItem('poker-auto-resume','no')");await go('','.career-dashboard');await evidence('after-home');
for(const [width,height] of [[430,932],[390,844],[360,780],[1440,900]]){
 await viewport(width,height);await go('career-dashboard','.career-dashboard');await checkFit();
 assert(await js("document.querySelector('.career-tier-card').innerText.includes('職涯等級 2 / 4')"));
 assert.equal(await js("document.querySelectorAll('.career-achievement-grid article').length"),9);
 assert(await js("document.querySelectorAll('.career-achievement-grid [data-completed=true]').length>0"));
 assert(await js("!document.querySelector('.career-notices')"));
 await js("document.querySelector('.career-tier-card details').open=true");
 if(width===430){await evidence('career-dashboard','.career-dashboard');await evidence('tier-eligibility','.career-tier-card');await evidence('achievements','.career-achievements');await js("document.querySelector('.audio-settings').open=true");await evidence('audio-settings','.audio-settings');}
 console.log('Career dashboard',width,height,'PASS');
}
await viewport(430,932);
await go('cash','.pt-choices');await js("localStorage.setItem('poker-auto-resume','no')");await go('','.mode-home');
await js("document.querySelector('.mode-home-choice').click()");await wait("!!document.querySelector('.start-table')");
await js("document.querySelector('.start-table').click()");
await wait("document.querySelector('.career-notices')?.innerText.includes('踏上牌桌')");
await js("(()=>{const s=document.querySelector('.standard-motion-control select');s.value='off';s.dispatchEvent(new Event('change',{bubbles:true}))})()");
await wait("document.querySelector('.career-notices')?.dataset.motion==='off'");
assert.equal(await js("getComputedStyle(document.querySelector('.career-notices>div')).animationName"),'none');
await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
await js("(()=>{const s=document.querySelector('.standard-motion-control select');s.value='normal';s.dispatchEvent(new Event('change',{bubbles:true}))})()");
await wait("document.querySelector('.career-notices')?.dataset.motion==='normal'");
assert.equal(await js("getComputedStyle(document.querySelector('.career-notices>div')).animationName"),'none');
await evidence('new-achievement','.career-notices');
await js("[...document.querySelectorAll('.hand-meta button')].find(b=>b.innerText==='新牌桌').click()");
await wait("!!document.querySelector('.career-dashboard')");
assert(!await js("!!document.querySelector('.career-notices')"));
await js("localStorage.setItem('poker-auto-resume','no')");await go('','.career-dashboard');
assert(!await js("!!document.querySelector('.career-notices')"));
assert(await js("document.querySelectorAll('.career-achievement-grid [data-completed=true]').length===1"));
await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
console.log('New achievement, animation Off/reduced motion and reload no replay PASS');
for(const [mode,expected,name] of [['career-cash-result','-','cash-result'],['career-tournament-result','+20 C','tournament-result'],['career-bounty-result','-18 C','bounty-result'],['career-aof-result','-','aof-result']]){
 await go(mode,'.career-session-summary');await checkFit();
 if(mode!=='career-aof-result'){assert(await js("!!document.querySelector('.career-result-link')"));await js("document.querySelector('.career-result-link').click()");await wait("document.querySelector('.career-session-summary').getBoundingClientRect().top<innerHeight");}
 assert(await js(`document.querySelector('.career-net strong').textContent.includes(${JSON.stringify(expected)})`));
 if(mode==='career-bounty-result')assert(await js("document.querySelector('.career-financial-lines').innerText.includes('實收人頭賞金') && document.querySelector('.career-net').dataset.negative==='true'"));
 const ledger=await js("JSON.parse(localStorage.getItem('poker-career-save:/')).state.career.transactions.length");
 await evidence(name,'.career-session-summary');
 await go('','.career-session-summary');await pause(200);
 assert.equal(await js("JSON.parse(localStorage.getItem('poker-career-save:/')).state.career.transactions.length"),ledger);
 console.log(mode,'settlement and reload PASS');
}
await go('career-blind','.result-panel');await js("document.querySelector('.result-panel>button').click()");
await wait("document.querySelector('.career-notices')?.innerText.includes('升盲 · Level 2')");
await evidence('blind-level','.career-notices');
await wait("document.querySelector('.tournament-decision-clock b') && /^\\d+ 秒$/.test(document.querySelector('.tournament-decision-clock b').textContent)");
const clock=await js("Number.parseInt(document.querySelector('.tournament-decision-clock b').textContent)");
await pause(1200);
assert(await js("Number.parseInt(document.querySelector('.tournament-decision-clock b').textContent)")<clock);
assert(await js("!!document.querySelector('.career-notices') && !!document.querySelector('.pt-choices .call-action:not([disabled])')"));
await js("document.querySelector('.career-notices button').click()");
assert(!await js("document.querySelector('.career-notices')?.innerText.includes('升盲 · Level 2')"));
await go('','.pt-choices');assert(!await js("!!document.querySelector('.career-notices')"));
console.log('Blind change notification, dismissal and reload PASS');
await go('career-final-table','.mtt-hud');
await wait("document.querySelector('.mtt-hud')?.textContent.includes('FINAL TABLE') && document.querySelector('.mtt-hud')?.textContent.includes('暫列')");
assert(!await js("!!document.querySelector('.career-session-summary')"));
assert(await js("getComputedStyle(document.querySelector('.career-field-status')).display!=='none' && document.querySelector('.career-field-status').getBoundingClientRect().height>0"));
await evidence('final-table','.mtt-hud');console.log('MTT final table provisional placement PASS');
await go('career-mtt-eliminated','.career-session-summary');
assert(await js("document.querySelector('.career-final-place').innerText.includes('其他名次尚未確定') && document.querySelector('.career-net strong').innerText==='-20 C'"));
await evidence('mtt-eliminated','.career-session-summary');console.log('MTT elimination confirmed place, unfinished field PASS');
await go('b14-recap','.pt-result-summary');
const b14Save = "JSON.parse(localStorage.getItem('poker-career-save:/')).state";
await wait(b14Save + ".tournamentMoments?.some(event=>event.kind==='final-table')");
const recapBeforeReload = await js(b14Save + ".tournamentMoments");
assert.deepEqual(recapBeforeReload.map(event=>event.kind), ['money','table-move','final-table']);
await wait("document.querySelector('.pt-meta')?.innerText.includes('獎30') && document.querySelector('.pt-meta')?.innerText.includes('8人')");
assert(await js("innerWidth===430 && innerHeight===932 && document.documentElement.scrollWidth<=431"));
await js("[...document.querySelectorAll('button')].find(b=>b.textContent.includes('完整賽事資訊')).click()");
await wait("!!document.querySelector('.tournament-info-modal .tournament-recap')");
assert.match(await js("document.querySelector('.tournament-info-modal .tournament-recap').innerText"), /已報名.*進入獎勵圈.*牌桌調動.*到達決賽桌/s);
assert.match(await js("document.querySelector('.tournament-info-summary').innerText"), /暫列名次/);
assert.equal(await js("document.querySelectorAll('.tournament-info-modal .tournament-recap button').length"),2);
await js("document.querySelector('.tournament-info-modal .tournament-recap button').click()");
await wait("document.querySelector('.replayer-summary')?.innerText.includes('第 1 手')");
await go('','.pt-result-summary');
await wait(b14Save + ".tournamentMoments?.length===3");
assert.deepEqual(await js(b14Save + ".tournamentMoments"),recapBeforeReload);
assert.equal(await js(b14Save + ".career.transactions.filter(tx=>tx.mode==='tournament').length"),1);
console.log('B1.4 430×932 recap: actual rebalance and final-table milestones, provisional rank, available replay only, reload exact and ledger untouched PASS');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{fixture.kill();proc.kill();clearTimeout(timer)});
