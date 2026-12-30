const {spawn}=require('node:child_process'),fs=require('node:fs'),assert=require('node:assert/strict');
// From the repo root after npm run build: node tests/mobile/scroll-browser.cjs
const fixture=require('node:child_process').fork(require.resolve('./scroll-fixture.cjs'));
const port=new Promise(resolve=>fixture.once('message',resolve));
const proc=spawn(process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless','--no-first-run','--no-default-browser-check','--remote-debugging-pipe','--disable-gpu','--user-data-dir='+fs.mkdtempSync('/private/tmp/decision-chrome-')],{stdio:['ignore','ignore','ignore','pipe','pipe']});
const requests=new Map();let buffer='',id=0,sessionId,dialog;
proc.stdio[4].on('data',data=>{buffer+=data;let pos;while((pos=buffer.indexOf('\0'))>=0){let obj=JSON.parse(buffer.slice(0,pos));buffer=buffer.slice(pos+1);if(obj.method==="Page.javascriptDialogOpening")dialog=obj.params;requests.get(obj.id)?.(obj);requests.delete(obj.id)}});
function call(method,params={},session=sessionId){return new Promise((ok,no)=>{const n=++id;requests.set(n,r=>r.error?no(Error(JSON.stringify(r.error))):ok(r.result));proc.stdio[3].write(JSON.stringify({method,params,id:n,sessionId:session})+'\0')})}
async function js(expression){const r=await call('Runtime.evaluate',{expression,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||'JS');return r.result.value}
const pause=t=>new Promise(r=>setTimeout(r,t));
async function wait(exp){for(let i=0;i<100;i++){if(await js(exp))return;await pause(70)}throw Error(exp+' '+await js('document.body.innerText.slice(0,800)'))}
async function go(mode,selector){await call('Page.navigate',{url:'http://127.0.0.1:'+await port+'/'+(mode?'?mode='+mode:'')});await wait('document.querySelector('+JSON.stringify(selector)+')!==null')}
const timer=setTimeout(()=>{fixture.kill();proc.kill();process.exit(2)},150000);
(async()=>{const t=await call('Target.createTarget',{url:'about:blank'});sessionId=(await call('Target.attachToTarget',{targetId:t.targetId,flatten:true})).sessionId;

await call('Page.enable');await call('Emulation.setTouchEmulationEnabled',{enabled:true});
await call('Emulation.setDeviceMetricsOverride',{width:430,height:932,deviceScaleFactor:1,mobile:true});
const saved="JSON.parse(localStorage.getItem('poker-career-save:/')).state";
for(const street of ['preflop','flop','turn','river']){
 await go('qa-street-'+street,'.pt-choices');
 const before=await js(saved);
 assert.equal(before.game.street,street);await go('','.pt-choices');
 const after=await js(saved);
 assert.equal(after.game.tableId,before.game.tableId);assert.equal(after.game.street,street);
 assert.deepEqual(after.game.players.map(p=>p.hole),before.game.players.map(p=>p.hole));
 assert.equal(after.career.balance,before.career.balance);
 console.log('Reload on',street,'PASS');
}
await go('qa-ai','.pt-choices');await go('','.pt-choices');assert.equal(await js(saved+'.game.tableId'),'qa-ai');console.log('Reload during AI flow PASS');


await go('qa-legacy','.pt-choices');await wait(saved+'.version===2');assert.equal(await js(saved+'.career.balance'),3000);console.log('Version 1 save migrated PASS');
await go('motion-squeeze','.runout-actions');await js("document.querySelectorAll('.runout-actions button')[1].click()");
await wait("!!document.querySelector('.peel-actions button')");
await wait(saved+'.game.finished===true');
const settled=await js(saved+'.game.players.map(p=>p.stack)');
await go('','.pt-result-summary');
assert.deepEqual(await js(saved+'.game.players.map(p=>p.stack)'),settled);console.log('Reload during River Squeeze keeps settled balances PASS');
for(const [w,h] of [[932,430],[430,932],[390,844],[360,780],[1440,900]]){
 await call('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:w!==1440});
 await go('qa-street-flop','.controls .call-action,.pt-choices .call-action');
 assert(await js("document.documentElement.scrollWidth<=innerWidth+1"));
 const visible=await js("[...document.querySelectorAll('.call-action')].some(b=>b.getBoundingClientRect().width>0 && b.getBoundingClientRect().height>0)");
 assert(visible);console.log('Orientation / viewport',w,h,'PASS');
}
await call('Emulation.setDeviceMetricsOverride',{width:430,height:932,deviceScaleFactor:1,mobile:true});
await go('career-tournament-result','.career-session-summary');
await wait(saved+'.sessionMetadata?.some(x=>x.mode==="tournament"&&x.place===1)');
const meta=await js(saved+'.sessionMetadata');
await js("localStorage.setItem('poker-auto-resume','no')");await go('','.career-dashboard');
assert.deepEqual(await js(saved+'.sessionMetadata'),meta);
console.log('Historical metadata persists on reload PASS');
await js("document.querySelector('.mode-home-choice').click()");await wait("!!document.querySelector('.start-table')");await js("document.querySelector('.start-table').click()");await wait("!!document.querySelector('.pt-choices')");
await js("[...document.querySelectorAll('.hand-meta button')].find(b=>b.innerText==='新牌桌').click()");await wait("!!document.querySelector('.career-recent-sessions')");
await js("document.querySelector('.career-recent-sessions details').open=true");
assert(await js("document.querySelector('.career-recent-sessions .career-final-place')?.innerText.includes('1 / 2')"));console.log('Historical placement retained after starting new Cash table PASS');
let confirmed=false;
for(let attempt=0;attempt<4&&!confirmed;attempt++){
 await pause(350);await wait("document.querySelector('.career-save')?.innerText.includes('已儲存')");dialog=null;
 const reset=js("document.querySelector('.career-reset').click()");for(let j=0;j<30&&!dialog;j++)await pause(50);
 assert(dialog,"Reset dialog missing");
 confirmed=dialog.type==='confirm'&&dialog.message.includes('重設會清除');
 await call('Page.handleJavaScriptDialog',{accept:confirmed||dialog.type==='alert'});await reset.catch(()=>{});
}
assert(confirmed,'Could not satisfy reset save-idle precondition');
await wait("document.querySelector('.career-balance-card strong')?.innerText.includes('3,000')");
await js("document.querySelector('.mode-home-choice').click()");await wait("!!document.querySelector('.start-table')");await js("document.querySelector('.start-table').click()");
await wait("document.querySelector('.career-notices')?.innerText.includes('踏上牌桌')");
console.log('New career reset produces legitimate new achievement PASS');


for (const difficulty of ['hard', 'pro']) {
 await go('qa-'+difficulty+'-live','.pt-native');
 await wait(saved+'.game.aiDecisions.some(d=>d.range.includes("按公開牌局加權範圍"))');
 await wait("!!document.querySelector('.pt-choices .call-action:not([disabled])')");
 await js("document.querySelector('.pt-choices .call-action:not([disabled])').click()");
 await wait("!!document.querySelector('.pt-result-summary')");
 await wait(saved+'.game.finished===true');
 const result = await js(saved+'.game');
 assert.equal(result.finished,true);
 assert.ok(Math.abs(result.players.reduce((sum,p)=>sum+p.stack,0)-200)<1e-8);
 console.log('Live weighted '+difficulty+' AI and ordinary settlement PASS');
}
await go('motion-squeeze','.runout-actions');
await call('Page.setWebLifecycleState',{state:'frozen'});
await pause(250);
await call('Page.setWebLifecycleState',{state:'active'});
await call('Page.bringToFront');
// Headless CDP resumes tasks but can leave the tab logically hidden.
const forcedVisible = await js(`(() => {
 if (!document.hidden) return false;
 Object.defineProperty(document, 'hidden', { configurable:true, get:() => false });
 document.dispatchEvent(new Event('visibilitychange'));
 return true;
})()`);
await js("document.querySelectorAll('.runout-actions button')[1].click()");
await wait("!!document.querySelector('.peel-actions button')");
await js("document.querySelector('.peel-actions button').click()");
await wait("document.querySelector('.standard-cinema header')?.textContent.includes('第 2 / 2 次') && !!document.querySelector('.peel-actions button')");
await js("document.querySelector('.peel-actions button').click()");
await wait("document.querySelector('.standard-cinema-actions button:last-child')?.innerText.includes('查看結果')");
await js("document.querySelector('.standard-cinema-actions button:last-child').click()");
await wait("!!document.querySelector('.pt-result-summary')");
await wait(saved+'.game.finished===true');
const resumed = await js(saved);
await go('','.pt-result-summary');
const reloaded = await js(saved);
assert.deepEqual(reloaded.game.players.map(p=>p.stack),resumed.game.players.map(p=>p.stack));
assert.deepEqual(reloaded.game.showdownAwards,resumed.game.showdownAwards);
assert.deepEqual(reloaded.career.transactions,resumed.career.transactions);
console.log('Chromium emulation: freeze/resume through two runouts and exact settlement replay PASS', {forcedVisible});

// Long-session sample in one isolated page. This is an observation, not a leak-freedom claim.
await go('motion-quick-fold','.pt-choices');await call('HeapProfiler.collectGarbage');
const heapStart=await call('Runtime.getHeapUsage'),first=await js(saved+'.game.handNo');
let maxNodes=0;const durationStart=Date.now();
for(let i=0;i<20;i++){
 const hand=await js(saved+'.game.handNo');
 await wait("!!document.querySelector('.pt-choices .danger:not([disabled])') || !!document.querySelector('.result-panel>button:not([disabled])')");
 await js("(()=>{const b=document.querySelector('.pt-choices .danger:not([disabled])')||document.querySelector('.result-panel>button:not([disabled])');b.click()})()");
 for(let j=0;j<45;j++){maxNodes=Math.max(maxNodes,await js("document.querySelectorAll('.table-motion-layer [data-event-id]').length"));if(await js(saved+'.game.handNo>'+hand))break;const result=await js("!!document.querySelector('.result-panel>button:not([disabled])')");if(result&&j>15)await js("document.querySelector('.result-panel>button:not([disabled])').click()");await pause(80);}
 await wait(saved+'.game.handNo>'+hand);
}
await pause(500);await call('HeapProfiler.collectGarbage');const heapEnd=await call('Runtime.getHeapUsage');
const nav=await js("(()=>{const n=performance.getEntriesByType('navigation')[0];return {domContentLoaded:n.domContentLoadedEventEnd,load:n.loadEventEnd}})()");
const saveMetrics=await js("(()=>{const raw=localStorage.getItem('poker-career-save:/'),state=JSON.parse(raw);let t=performance.now();for(let i=0;i<50;i++)JSON.stringify(state);return {bytes:new TextEncoder().encode(raw).length,meanSerializeMs:(performance.now()-t)/50}})()");
console.log('Long session sample',JSON.stringify({hands:await js(saved+'.game.handNo')-first,elapsedMs:Date.now()-durationStart,heapStart:heapStart.usedSize,heapEnd:heapEnd.usedSize,maxAnimationNodes:maxNodes,nav,saveMetrics}));
// Corrupt the isolated fixture after disabling reload; verify no replacement of the invalid primary.
await go('qa-street-flop','.pt-choices');
await js("(()=>{let x=JSON.parse(localStorage.getItem('poker-career-save:/'));delete x.state.game.startingStacks;localStorage.setItem('poker-career-save:/',JSON.stringify(x));return true})()");
await go('','.restore-card');assert(await js("document.querySelector('.restore-card').textContent.includes('存檔')"));console.log('Corrupt runtime fields rejected with recovery UI PASS');
await go('qa-ai','.pt-choices');
await call('Page.setWebLifecycleState',{state:'frozen'});await pause(200);await call('Page.setWebLifecycleState',{state:'active'});
await wait("!!document.querySelector('.pt-choices') || !!document.querySelector('.result-panel')");
assert.equal(await js(saved+'.game.tableId'),'qa-ai');console.log('Chromium freeze/resume retains active table PASS');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{fixture.kill();proc.kill();clearTimeout(timer)});
