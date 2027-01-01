const {spawn}=require('node:child_process'),fs=require('node:fs'),assert=require('node:assert/strict');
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

await call('Page.enable');
await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
await call('Browser.getVersion').then(info => console.log(info.product, info.userAgent));

const baseline=process.argv.includes('--baseline');
const evidence=process.env.POKER_READABILITY_EVIDENCE;
async function size(width,height,mobile=true) {
  await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});
  await call('Emulation.setTouchEmulationEnabled',{enabled:mobile});
}
async function capture(name) {
  if (!evidence) return;
  const {data}=await call('Page.captureScreenshot',{format:'png'});
  fs.writeFileSync(require('node:path').join(evidence,(baseline?'before-':'after-')+name+'.png'),Buffer.from(data,'base64'));
}
const geometry=String.raw`(() => {
  const rect=el=>{const {left,top,right,bottom}=el.getBoundingClientRect();return {left,top,right,bottom}};
  const overlap=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1 &&
    Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1;
  const cards=[...document.querySelectorAll('.pt-seat .pt-card[data-card]:not([data-card=""]),.pt-board .pt-card')]
    .filter(card=>getComputedStyle(card).visibility==='visible').map(rect);
  const felt=document.querySelector('.pt-native').getBoundingClientRect();
  return [...document.querySelectorAll('.pt-seat')].map(seat=>{
    const amounts=[...seat.querySelectorAll('.pt-stack,.pt-wager:not(:empty),.pt-seat-award:not(:empty)')].map(el=>{
      const range=document.createRange();range.selectNodeContents(el);
      const lines=[...range.getClientRects()].map(({left,top,right,bottom})=>({left,top,right,bottom}));
      return {
        text:el.textContent,
        clipped:el.scrollWidth>el.clientWidth+1||lines.some(r=>r.left<Math.max(0,felt.left)-1||
          r.right>Math.min(innerWidth,felt.right)+1||r.top<felt.top-1||r.bottom>felt.bottom+1),
        inViewport:lines.every(r=>r.top>=-1&&r.bottom<=innerHeight+1),
        collision:lines.some(r=>cards.some(card=>overlap(r,card))),
      };
    });
    return { slot:seat.dataset.slot, amounts };
  });
})()`;
async function checkAmounts(mode,width,height) {
  const metrics=await js(geometry);
  const issues=metrics.flatMap(seat=>seat.amounts.filter(amount=>amount.clipped||amount.collision)
    .map(amount=>({slot:seat.slot,...amount})));
  console.log(JSON.stringify({mode,width,height,seats:metrics.length,issues}));
  if (!baseline) assert.deepEqual(issues,[]);
  return metrics;
}
const tapPoint = selector => js(`(() => {
  const button=document.querySelector(${JSON.stringify(selector)});
  const r=button.getBoundingClientRect();
  const point={x:r.left+r.width/2,y:r.top+r.height/2};
  return { ...point,height:r.height,accessible:r.top>=-1&&r.bottom<=innerHeight+1&&!button.disabled&&
    button.contains(document.elementFromPoint(point.x,point.y)) };
})()`);
async function checkTouchTarget(selector,scroll=false) {
  if(scroll) await js(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:"end"})`);
  const point=await tapPoint(selector);
  assert(point.accessible && point.height>=44,JSON.stringify({selector,...point}));
  return {x:point.x,y:point.y};
}
async function tap(point) {
  await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
  await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
}
for (const [mode,width,height,name] of [
  ['b15-tournament-8',360,740,'360-overlap'],
  ['b15-showdown',430,932,'430-showdown'],
  ['split',430,932,'430-split']
]) {
  await size(width,height);
  await go(mode,'.pt-seat');
  await pause(130);
  if(mode==='split') await js("document.querySelector('.pt-pots').open=true");
  await checkAmounts(mode,width,height);
  await capture(name);
}
if (baseline) return;

const slots=[[0,4],[0,3,5],[0,2,4,6],[0,2,3,5,6],[0,1,3,4,5,7],[0,1,2,3,5,6,7],[0,1,2,3,4,5,6,7]];
for (const sizeOfTable of [2,3,4,5,6,7,8]) {
  for (const mode of ['cash','tournament']) {
    const fixtureMode=`b15-${mode}-${sizeOfTable}`;
    await size(360,680);
    await go(fixtureMode,'.pt-seat.acting');
    const metrics=await checkAmounts(fixtureMode,360,680);
    assert.deepEqual(metrics.map(seat=>Number(seat.slot)),slots[sizeOfTable-2]);
    assert(metrics.every(seat=>seat.amounts.every(amount=>amount.inViewport)));
    assert.equal(await js("document.querySelectorAll('.pt-card-back').length"),(sizeOfTable-1)*2);
    assert.deepEqual(metrics.map(seat=>seat.amounts.slice(0,2).map(amount=>amount.text)), metrics.map((seat,index)=>{
      const unit=mode==='cash'?' BB':' 籌碼';
      return index ? ['1111111'+unit,'123456.75'+unit] : ['1234566.75'+unit,'1'+unit];
    }));
    assert(await js("document.querySelector('main').scrollWidth<=innerWidth"));
    await checkTouchTarget('.pt-choices .call-action',true);
  }
}
for (const [width,height] of [[390,844],[430,932]]) {
  await size(width,height);
  await go('b15-cash-8','.pt-seat.acting');
  await checkAmounts('b15-cash-8',width,height);
  await checkTouchTarget('.pt-choices .call-action',width!==430);
}
assert.match(await js('document.title'),/Beta 1\.5/);
assert.equal(await js("document.querySelector('meta[name=poker-career-version]').content"),'40.0.0-beta.1.5');
await size(430,932);
await go('tournament-resize','.pt-result-summary');
await wait("!document.querySelector('.result-panel>button').disabled");
await js("document.querySelector('.result-panel>button').click()");
await wait("document.querySelectorAll('.pt-seat').length===7");
const resized=await checkAmounts('tournament-resize',430,932);
assert.deepEqual(resized.map(seat=>Number(seat.slot)),slots[5]);

await size(390,844);
await go('aof','.pt-aof .pt-seat.acting');
await checkAmounts('aof',390,844);
await tap(await checkTouchTarget('.aof-actions .aof-jam',true));
await wait("!document.querySelector('.pt-aof .pt-seat[data-slot=\"0\"].acting') || !!document.querySelector('.peel-card')");
await size(430,932);
await go('motion-river','.pt-choices');
await js(`(() => {
  const animate=Element.prototype.animate;
  Element.prototype.animate=function(...args){
    const animation=animate.apply(this,args);
    if(this.dataset.eventType==='POT_AWARD'){
      animation.pause();
      animation.currentTime=animation.effect.getTiming().duration*0.60;
    }
    return animation;
  };
})()`);
await checkTouchTarget('.pt-choices .call-action',true);
await js("document.querySelector('.pt-choices .call-action').click()");
await wait("document.querySelectorAll('.table-motion-chip[data-event-type=POT_AWARD]').length===3");
await checkAmounts('split-mid-payout',430,932);
assert(await js(String.raw`(() => {
  const layer=document.querySelector('.table-motion-layer');
  const clip=getComputedStyle(layer).clipPath;
  const frame=layer.getBoundingClientRect();
  const holes=[...clip.matchAll(/M ([\d.-]+) ([\d.-]+) H ([\d.-]+) V ([\d.-]+) H [\d.-]+ Z/g)]
    .slice(1).map(match=>match.slice(1).map(Number));
  const covered=[...document.querySelectorAll('.pt-stack,.pt-seat-award:not(:empty),.pt-pot strong')].every(el=>{
    const range=document.createRange();range.selectNodeContents(el);
    const text=range.getBoundingClientRect(),lane=el.getBoundingClientRect();
    const centre=[(text.left+text.right)/2-frame.left,(lane.top+lane.bottom)/2-frame.top];
    return holes.some(([l,t,r,b])=>centre[0]>=l&&centre[0]<=r&&centre[1]>=t&&centre[1]<=b);
  });
  return clip.startsWith('path(evenodd,') && holes.length>=5 && covered &&
    layer.getAnimations({subtree:true}).filter(a=>a.playState==='paused').length===3;
})()`));
await capture('430-mid-payout');
await js("document.querySelector('.table-motion-layer').getAnimations({subtree:true}).forEach(animation=>animation.play())");
await wait("!document.querySelector('.table-motion-layer span,.table-motion-settlement')");
await checkAmounts('split-payout-finished',430,932);
await checkTouchTarget('.result-panel>button',true);
await capture('430-payout-finished');

await size(740,360,true);
await go('b15-cash-8','.table-seat');
await checkTouchTarget('.controls>.call-action',true);
assert.equal(await js("document.querySelectorAll('.table-seat').length"),8);
await size(1440,900,false);
await go('b15-cash-8','.table-seat');
await checkTouchTarget('.controls>.call-action',true);
assert.equal(await js("document.querySelectorAll('.table-seat').length"),8);
console.log('Narrow/tall 2–8 seat matrix, MTT resize, AOF touch, paused payout, landscape and desktop PASS');
})().catch(error=>{ console.error(error);process.exitCode=1; }).finally(()=>{
  clearTimeout(timer);fixture.kill();proc.kill();
});
