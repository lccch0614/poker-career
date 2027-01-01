import { gameAudio } from "./game-audio";
import { MotionQueue, motionDuration, type MotionAnchor, type MotionBatch, type MotionEvent, type MotionMode } from "./table-animation";

let motionOwnerSerial=0;
export function mountTableMotion(felt: HTMLElement) {
  const audioOwner=`table-motion:${++motionOwnerSerial}`;
  const layer=document.createElement("div");
  layer.className="table-motion-layer";
  layer.setAttribute("aria-hidden","true");
  felt.append(layer);
  const active=new Set<Animation>();
  const masked=new Map<HTMLElement,{value:string;owner:string}>();
  type Point={x:number;y:number};
  let previousPoints=new Map<MotionAnchor,Point>();
  const starts=new Map<string,Point>();
  let mode:MotionMode="normal";
  let disposed=false;
  let visualGeneration=0;
  const reduced=window.matchMedia("(prefers-reduced-motion: reduce)");

  function anchor(key: MotionAnchor): HTMLElement | null {
    if(key==="deck")return felt.querySelector("[data-motion-deck]") ?? felt.querySelector(".rail-label,.pt-centre");
    if(key==="pot")return felt.querySelector("[data-motion-pot],.pt-pot,.pot-chip,.aof-centre > b");
    const [kind,seat,card]=key.split(":");
    if(kind==="board")return felt.querySelectorAll<HTMLElement>(".pt-board .pt-card,.board .card,.aof-board .card")[Number(seat)] ?? null;
    const node=felt.querySelector<HTMLElement>(`[data-motion-seat="${seat}"]`);
    if(!node)return null;
    if(kind==="wager")return node.querySelector(".pt-wager-chip,.seat-bet") ?? node;
    if(kind==="hole")return (seat==="0"?felt.querySelectorAll<HTMLElement>(".pt-seat[data-motion-seat='0'] .pt-pocket .pt-card,.hero-hole .card,.aof-seat-0 .aof-cards .card"):node.querySelectorAll<HTMLElement>(".pt-pocket .pt-card,.mini-hole .card,.aof-cards .card"))[Number(card)] ?? node;
    return node;
  }
  function point(node:HTMLElement) {
    const a=node.getBoundingClientRect(), b=layer.getBoundingClientRect();
    const scaleX=b.width/layer.offsetWidth || 1, scaleY=b.height/layer.offsetHeight || 1;
    return {x:(a.left+a.width/2-b.left)/scaleX,y:(a.top+a.height/2-b.top)/scaleY};
  }
  function readPoint(key:MotionAnchor):Point|undefined {
    const node=anchor(key);
    if(!node || node.getBoundingClientRect().width<=0)return undefined;
    const position=point(node);
    // A street may have settled before its wager DOM can be painted. Use the
    // visible seat-to-pot direction for that temporary presentation target.
    if(key.startsWith("wager:") && node.hasAttribute("data-motion-seat")){
      const pot=anchor("pot");
      if(pot){
        const centre=point(pot), dx=centre.x-position.x, dy=centre.y-position.y;
        const distance=Math.hypot(dx,dy);
        const offset=Math.min(30,distance/2);
        if(distance>0)return {x:position.x+dx/distance*offset,y:position.y+dy/distance*offset};
      }
    }
    return position;
  }
  function protectPortraitAmounts() {
    const surface=felt.querySelector(".pt-surface");
    const frame=layer.getBoundingClientRect();
    const width=layer.offsetWidth,height=layer.offsetHeight;
    if(!surface || !frame.width || !frame.height || !width || !height){
      layer.style.removeProperty("clip-path");
      return;
    }
    // Punch out the text lanes from the transient layer. Tokens keep their
    // original timing and destination, including when a chip lands by a wager.
    const rectangle=(left:number,top:number,right:number,bottom:number)=>
      `M ${left} ${top} H ${right} V ${bottom} H ${left} Z`;
    const x=width/frame.width,y=height/frame.height;
    const lanes=[...surface.querySelectorAll(".pt-stack,.pt-wager:not(:empty),.pt-seat-award:not(:empty),.pt-pot strong")];
    const holes=lanes.map(node=>{
      const lane=node.getBoundingClientRect();
      const range=document.createRange();
      range.selectNodeContents(node);
      const text=range.getBoundingClientRect();
      return rectangle(
        (Math.max(text.left-1,lane.left)-frame.left)*x,
        (Math.max(text.top,lane.top)-frame.top)*y,
        (Math.min(text.right+1,lane.right)-frame.left)*x,
        (Math.min(text.bottom,lane.bottom)-frame.top)*y,
      );
    });
    layer.style.clipPath=`path(evenodd, "${rectangle(0,0,width,height)} ${holes.join(" ")}")`;
  }
  function snapshot() {
    protectPortraitAmounts();
    const keys:MotionAnchor[]=["deck","pot"];
    for(const seat of felt.querySelectorAll<HTMLElement>("[data-motion-seat]")){
      const index=Number(seat.dataset.motionSeat);
      keys.push(`seat:${index}`,`wager:${index}`,`hole:${index}:0`,`hole:${index}:1`);
    }
    previousPoints=new Map(keys.flatMap(key=>{
      const value=readPoint(key);
      return value?[[key,value] as const]:[];
    }));
  }
  function clearAward(owner?:string) {
    if(owner && felt.dataset.motionAwardOwner!==owner)return;
    delete felt.dataset.motionAwardOwner;
    for(const node of felt.querySelectorAll(".motion-winner,.motion-card-winning,.motion-card-unused"))
      node.classList.remove("motion-winner","motion-card-winning","motion-card-unused");
  }
  function emphasizeAward(batch:MotionBatch,owner:string){
    clearAward();
    felt.dataset.motionAwardOwner=owner;
    const contested=batch.filter(event=>event.type==="POT_AWARD");
    const boardIndices=new Set(contested.flatMap(event=>event.winningBoard??[]));
    const apply=(node:HTMLElement|null,used:boolean)=>node?.classList.add(used?"motion-card-winning":"motion-card-unused");
    if(boardIndices.size)for(let i=0;i<5;i++)apply(anchor(`board:${i}`),boardIndices.has(i));
    for(const event of contested){
      if(event.seat===undefined)continue;
      anchor(`seat:${event.seat}`)?.classList.add("motion-winner");
      if(event.winningHole)for(let i=0;i<2;i++)apply(anchor(`hole:${event.seat}:${i}`),event.winningHole.includes(i));
    }
  }
  function cancel() {
    visualGeneration++;
    gameAudio.cancel(audioOwner);
    clearAward();
    for(const animation of active)animation.cancel();
    active.clear();
    for(const [node,{value}] of masked)node.style.visibility=value;
    masked.clear();
    starts.clear();
    layer.replaceChildren();
  }
  function mask(node:HTMLElement,event:MotionEvent){
    if(!masked.has(node)){
      masked.set(node,{value:node.style.visibility,owner:event.id});
      node.style.visibility="hidden";
    }
  }
  function unmask(node:HTMLElement,event:MotionEvent){
    const saved=masked.get(node);
    if(saved?.owner===event.id){node.style.visibility=saved.value;masked.delete(node);}
  }
  async function animate(event:MotionEvent) {
    const generation=visualGeneration;
    const duration=motionDuration(event.duration,mode,reduced.matches);
    if(disposed || !felt.isConnected || !layer.offsetWidth)return;
    if(event.type==="HAND_END"){gameAudio.motion(event,mode,audioOwner);return;}
    if(!duration)return;
    const source=anchor(event.from), target=anchor(event.to);
    if(!source || !target)return;
    if(event.type==="DEAL_CARD" && !target.matches(".pt-card,.card"))return;
    const card=event.type==="DEAL_CARD" || event.type==="FOLD_CARDS";
    const reveal=event.type.startsWith("REVEAL_");
    if(event.type==="SHOWDOWN") {
      gameAudio.motion(event,mode,audioOwner);
      const cards=[...felt.querySelectorAll<HTMLElement>(".pt-seat:not(.folded) .pt-pocket .pt-card:not([data-card='🂠']),.table-seat:not(.folded) .mini-hole.revealed .card")];
      await Promise.all(cards.map(node=>flip(node,duration)));
      return;
    }
    if(reveal) {gameAudio.motion(event,mode,audioOwner,motionDuration(event.delay,mode,reduced.matches));unmask(target,event);await flip(target,duration,event);return;}
    const from=starts.get(event.id) ?? readPoint(event.from), to=readPoint(event.to);
    starts.delete(event.id);
    if(!from || !to){unmask(target,event);return;}
    gameAudio.motion(event,mode,audioOwner,motionDuration(event.delay,mode,reduced.matches));
    const token=document.createElement("span");
    token.className=card?"table-motion-card":"table-motion-chip";
    token.dataset.eventType=event.type;
    token.dataset.eventId=event.id;
    token.dataset.to=event.to;
    if(event.type==="POT_AWARD" || event.type==="REFUND_CHIPS") {
      const label=document.createElement("b");
      label.textContent=(event.type==="REFUND_CHIPS"?"退回 ":"+")+Number(event.amount?.toFixed(2));
      token.append(label);
    }
    // The actual destination face is never copied to a flying card.
    layer.append(token);
    const maskedCard=event.type==="DEAL_CARD" ? target : event.type==="FOLD_CARDS" ? source : null;
    const hide=maskedCard?.matches(".pt-card,.card") ?? false;
    if(hide && maskedCard)mask(maskedCard,event);
    const animation=token.animate([
      {transform:`translate(${from.x}px,${from.y}px) translate(-50%,-50%) scale(.78)`,opacity:.9},
      {transform:`translate(${to.x}px,${to.y}px) translate(-50%,-50%) scale(1)`,opacity:1},
    ],{duration,delay:motionDuration(event.delay,mode,reduced.matches),easing:"cubic-bezier(.22,.7,.25,1)",fill:"both"});
    active.add(animation);
    let arrived=false;
    try {await animation.finished;arrived=true;} catch { /* cancelled on layout or hand change */ }
    finally {active.delete(animation);token.remove();if(hide && maskedCard)unmask(maskedCard,event);}
    if(arrived && generation===visualGeneration && event.type==="DEAL_CARD" && event.seat===0 && target.isConnected)
      await flip(target,motionDuration(120,mode,reduced.matches));
  }
  async function flip(node:HTMLElement,duration:number,event?:MotionEvent) {
    if(!duration)return;
    if(event){node.dataset.motionReveal=event.type;node.dataset.motionRevealId=event.id;}
    const animation=node.animate([{transform:"rotateY(90deg)",opacity:.25},{transform:"rotateY(0deg)",opacity:1}],{duration,delay:event?motionDuration(event.delay,mode,reduced.matches):0,easing:"ease-out",fill:"backwards",composite:"add"});
    active.add(animation);
    try{await animation.finished;}catch{}finally{active.delete(animation);if(event && node.dataset.motionRevealId===event.id){delete node.dataset.motionReveal;delete node.dataset.motionRevealId;}}
  }
  const queue=new MotionQueue(async batch=>{
    protectPortraitAmounts();
    const award=batch[0];
    let status:HTMLElement|undefined;
    if(award?.type==="POT_AWARD" || award?.type==="REFUND_CHIPS"){
      status=document.createElement("div");
      status.className="table-motion-settlement";
      const name=award.type==="REFUND_CHIPS"?"退回":award.layer? `邊池 ${award.layer}`:"主池";
      const amount=batch.reduce((sum,item)=>sum+(item.amount??0),0);
      status.textContent=`第 ${(award.run??0)+1} 次 · ${name} ${Number(amount.toFixed(2))}${batch.length>1?` · ${batch.length} 人平分`:""}`;
      const lane=felt.querySelector<HTMLElement>("[data-motion-status]");
      const pot=readPoint("pot");
      if(lane){
        const position=point(lane);
        status.classList.add("table-motion-settlement-portrait");
        status.style.left=position.x+"px";status.style.top=position.y+"px";
      }else if(pot){status.style.left=pot.x+"px";status.style.top=Math.max(18,pot.y-32)+"px";}
      emphasizeAward(batch,award.id);
      layer.append(status);
    }
    try {await Promise.all(batch.map(animate));} finally {status?.remove();if(status)clearAward(award.id);}
  },cancel);
  const reset=()=>{queue.reset();snapshot();};
  snapshot();
  let width=felt.offsetWidth,height=felt.offsetHeight;
  const resize=new ResizeObserver(()=>{
    if(width===felt.offsetWidth && height===felt.offsetHeight)return;
    width=felt.offsetWidth;height=felt.offsetHeight;
    queue.reset(undefined,"reconciled");
    snapshot();
  });
  resize.observe(felt);
  window.addEventListener("resize",reset);
  window.addEventListener("orientationchange",reset);
  window.visualViewport?.addEventListener("resize",reset);
  document.addEventListener("visibilitychange",reset);
  reduced.addEventListener("change",reset);
  return {
    enqueue(key:string,batches:MotionBatch[],next:MotionMode){
      if(next!==mode){reset();mode=next;}
      if(width!==felt.offsetWidth || height!==felt.offsetHeight){
        width=felt.offsetWidth;height=felt.offsetHeight;queue.reset(undefined,"reconciled");snapshot();
      }
      if(motionDuration(1,mode,reduced.matches)>0) {
        // Save geometry for a wager or pocket that disappears on the next street.
        const cached=batches.flat().flatMap(event=>{
          const from=event.type==="FOLD_CARDS" || event.type==="COLLECT_BETS" ? previousPoints.get(event.from) : undefined;
          return from?[[event.id,from] as const]:[];
        });
        const accepted=queue.enqueue(key,batches).flat();
        for(const [id,from] of cached)if(accepted.some(event=>event.id===id))starts.set(id,from);
        for(const event of accepted){
          if(event.type!=="DEAL_CARD" && !event.type.startsWith("REVEAL_"))continue;
          const node=anchor(event.to);
          if(node?.matches(".pt-card,.card"))mask(node,event);
        }
      } else {queue.reset(key);gameAudio.immediate(key,batches,"off",audioOwner);}
      snapshot();
    },
    reconcile(key:string){queue.reset(key,"reconciled");snapshot();},
    whenSettled:(key:string,maxMs?:number)=>queue.whenSettled(key,maxMs),
    state:()=>queue.state,
    reset,
    destroy(){disposed=true;reset();resize.disconnect();window.removeEventListener("resize",reset);window.removeEventListener("orientationchange",reset);window.visualViewport?.removeEventListener("resize",reset);document.removeEventListener("visibilitychange",reset);reduced.removeEventListener("change",reset);layer.remove();}
  };
}
