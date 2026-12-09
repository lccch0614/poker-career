import type { MotionBatch, MotionEvent, MotionMode } from "./table-animation";

export type Cue = "deal" | "flip" | "fold" | "squeeze" | "river" | "blind" | "bet" | "call" | "raise" | "allin" |
  "collect" | "award" | "refund" | "accept" | "turn" | "settings" | "invalid" | "complete" | "win" | "loss" | "split" | "showdown" | "eliminated";
type Category = "cards" | "chips" | "interface" | "result";
export type AudioPreferences = {enabled:boolean;master:number;table:number;cards:number;chips:number;interface:number;result:number;turn:boolean;haptic:boolean};
export const AUDIO_PREF_KEY="poker-game-audio-v1";
export const DEFAULT_AUDIO:AudioPreferences={enabled:false,master:.6,table:.7,cards:1,chips:1,interface:.7,result:.65,turn:true,haptic:false};
const category:Record<Cue,Category>={
  deal:"cards",flip:"cards",fold:"cards",squeeze:"cards",river:"cards",
  blind:"chips",bet:"chips",call:"chips",raise:"chips",allin:"chips",collect:"chips",award:"chips",refund:"chips",
  accept:"interface",turn:"interface",settings:"interface",invalid:"interface",
  complete:"result",win:"result",loss:"result",split:"result",showdown:"result",eliminated:"result"
};
export function restoreAudio(value:unknown):AudioPreferences {
  const data=value && typeof value==="object"?value as Partial<AudioPreferences>:{};
  const next={...DEFAULT_AUDIO};
  for(const key of ["enabled","turn","haptic"] as const)if(typeof data[key]==="boolean")next[key]=data[key]!;
  for(const key of ["master","table","cards","chips","interface","result"] as const)
    if(typeof data[key]==="number" && Number.isFinite(data[key]))next[key]=Math.max(0,Math.min(1,data[key]!));
  return next;
}
export function cueVolume(prefs:AudioPreferences,cue:Cue){
  const group=category[cue];
  return prefs.enabled && !(cue==="turn" && !prefs.turn)?prefs.master*prefs[group]*(group==="cards"||group==="chips"?prefs.table:1):0;
}
export function motionCue(event:MotionEvent):Cue {
  switch(event.type){
    case "DEAL_CARD":return "deal";
    case "FOLD_CARDS":return "fold";
    case "PLAYER_BET":return event.betKind??"bet";
    case "COLLECT_BETS":return "collect";
    case "REVEAL_FLOP":case "REVEAL_TURN":return "flip";
    case "REVEAL_RIVER":return "river";
    case "SHOWDOWN":return "showdown";
    case "POT_AWARD":return "award";
    case "REFUND_CHIPS":return "refund";
    case "HAND_END":return event.resultCue??"complete";
  }
}
export function resultCue(net:number,split:boolean,eliminated:boolean):Cue {
  if(eliminated)return "eliminated";
  if(net < -1e-8)return "loss";
  if(split)return "split";
  return net>1e-8?"win":"complete";
}

const RATE=24000;
// Original short synthesized sounds: filtered paper noise, ceramic-like impacts and restrained tones.
// A private deterministic generator avoids consuming the poker engine's random stream.
export function synthesizeCue(cue:Cue):Float32Array {
  const group=category[cue];
  const lengths:Partial<Record<Cue,number>>={deal:.085,flip:.13,fold:.11,squeeze:.1,river:.22,blind:.11,bet:.13,call:.15,raise:.18,allin:.24,collect:.22,award:.25,refund:.17,accept:.045,turn:.19,settings:.05,invalid:.09,complete:.13,win:.27,loss:.2,split:.22,showdown:.22,eliminated:.26};
  const duration=lengths[cue]!,out=new Float32Array(Math.ceil(RATE*duration));
  let seed=17;for(const char of cue)seed=(seed*33+char.charCodeAt(0))>>>0;
  let low=0;
  const noise=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2147483648-1;};
  const chipCount=cue==="allin"||cue==="collect"||cue==="award"?4:cue==="raise"?3:2;
  const freqs:Partial<Record<Cue,number[]>>={turn:[540,690],settings:[520],invalid:[230],accept:[410],complete:[350],win:[460,620],loss:[330,245],split:[400,400],showdown:[300,440],eliminated:[250,190]};
  for(let i=0;i<out.length;i++){
    const t=i/RATE,n=noise();low+=.18*(n-low);
    let sample=0;
    if(group==="cards"){
      const envelope=Math.sin(Math.PI*Math.min(1,t/duration))*Math.exp(-t*5);
      sample=(low*.55+(n-low)*.19)*envelope;
      if(cue==="flip"||cue==="river")sample+=Math.sin(2*Math.PI*390*t)*Math.exp(-Math.abs(t-.055)*70)*.10;
    }else if(group==="chips"){
      for(let j=0;j<chipCount;j++){
        const dt=t-j*.028;if(dt<0)continue;
        const decay=Math.exp(-dt*92);
        sample+=(Math.sin(2*Math.PI*(1250+j*180)*dt)*.16+Math.sin(2*Math.PI*(2360+j*90)*dt)*.08+n*.10)*decay;
      }
    }else{
      const notes=freqs[cue]??[400];
      for(let j=0;j<notes.length;j++){
        const dt=t-j*duration*.38;if(dt<0)continue;
        const attack=Math.min(1,dt/.012);
        sample+=(Math.sin(2*Math.PI*notes[j]*dt)*.19+Math.sin(2*Math.PI*notes[j]*2*dt)*.035)*attack*Math.exp(-dt*20);
      }
    }
    const tail=Math.min(1,(duration-t)/.012);
    out[i]=Math.max(-.65,Math.min(.65,sample*tail));
  }
  return out;
}

type StorageLike=Pick<Storage,"getItem"|"setItem">;
type AudioEnvironment={createContext:()=>AudioContext|null;storage:()=>StorageLike|null;visible:()=>boolean;now:()=>number;vibrate:(ms:number)=>void};
const browserEnvironment:AudioEnvironment={
  createContext:()=>{
    if(typeof window==="undefined")return null;
    const Constructor=window.AudioContext ?? (window as Window & {webkitAudioContext?:typeof AudioContext}).webkitAudioContext;
    return Constructor?new Constructor():null;
  },
  storage:()=>typeof window==="undefined"?null:window.localStorage,
  visible:()=>typeof document==="undefined"||!document.hidden,
  now:()=>typeof performance==="undefined"?Date.now():performance.now(),
  vibrate:ms=>{if(typeof navigator!=="undefined" && typeof navigator.vibrate==="function")navigator.vibrate(ms);}
};
type Voice={source:AudioBufferSourceNode;gain:GainNode;owner:string;cue:Cue};
export const MAX_AUDIO_VOICES=6;
export class GameAudio {
  private prefs=DEFAULT_AUDIO;
  private hydrated=false;
  private context:AudioContext|null=null;
  private buffers=new Map<Cue,AudioBuffer|null>();
  private voices=new Set<Voice>();
  private scheduled=new Map<string,{timer:ReturnType<typeof setTimeout>;owner:string;key:string}>();
  private seen=new Set<string>();
  private last=new Map<Category,number>();
  private scope="";
  private listeners=new Set<()=>void>();
  private failed=false;
  private feedbackId=0;
  private authorized=false;
  private resumePending:Promise<void>|null=null;
  constructor(private env:AudioEnvironment=browserEnvironment){}
  getPreferences=()=>{
    if(!this.hydrated && typeof window!=="undefined")this.hydrate();
    return this.prefs;
  };
  subscribe=(listener:()=>void)=>{this.listeners.add(listener);return ()=>{this.listeners.delete(listener);};};
  hydrate(){
    if(this.hydrated)return;
    this.hydrated=true;
    try{this.prefs=restoreAudio(JSON.parse(this.env.storage()?.getItem(AUDIO_PREF_KEY)??"null"));}catch{this.prefs={...DEFAULT_AUDIO};}
  }
  update(patch:Partial<AudioPreferences>){
    this.hydrate();
    this.prefs=restoreAudio({...this.prefs,...patch});
    try{this.env.storage()?.setItem(AUDIO_PREF_KEY,JSON.stringify(this.prefs));}catch{}
    if(!this.prefs.enabled)this.cancel();
    else for(const voice of this.voices)try{voice.gain.gain.value=cueVolume(this.prefs,voice.cue);}catch{}
    for(const listener of this.listeners)listener();
  }
  defaults(){this.update(DEFAULT_AUDIO);}
  setScope(key:string){
    if(key===this.scope)return;
    this.cancel();this.scope=key;this.seen.clear();this.last.clear();
  }
  async unlock(){
    this.hydrate();
    if(!this.prefs.enabled||!this.env.visible()||this.failed)return;
    try{
      if(!this.context){
        this.context=this.env.createContext();
        if(!this.context){this.failed=true;return;}
      }
      this.authorized=true;
      if(this.context.state!=="running"){
        if(!this.resumePending){
          const pending=this.context.resume().catch(()=>{}).finally(()=>{if(this.resumePending===pending)this.resumePending=null;});
          this.resumePending=pending;
        }
        await this.resumePending;
      }
    }catch{/* Allow another eligible gesture to retry transient failures. */}
  }
  private buffer(cue:Cue){
    if(this.buffers.has(cue))return this.buffers.get(cue);
    try{
      if(!this.context)return null;
      const samples=synthesizeCue(cue),buffer=this.context.createBuffer(1,samples.length,RATE);
      buffer.getChannelData(0).set(samples);this.buffers.set(cue,buffer);return buffer;
    }catch{this.buffers.set(cue,null);return null;}
  }
  play(key:string,id:string,cue:Cue,mode:MotionMode="normal",owner="game",delayMs=0){
    if(key!==this.scope||this.seen.has(id))return false;
    this.seen.add(id);
    const volume=cueVolume(this.prefs,cue),ctx=this.context;
    if(!volume||!this.env.visible()||!ctx||ctx.state!=="running")return false;
    const now=this.env.now()+delayMs,group=category[cue];
    const gap=mode==="fast"?65:mode==="off"?95:cue==="deal"?27:40;
    if(now-(this.last.get(group)??-Infinity)<gap||this.voices.size>=MAX_AUDIO_VOICES)return false;
    const buffer=this.buffer(cue);if(!buffer)return false;
    try{
      const source=ctx.createBufferSource(),gain=ctx.createGain();
      source.buffer=buffer;gain.gain.value=volume;
      source.connect(gain);gain.connect(ctx.destination);
      const voice={source,gain,owner,cue};
      this.voices.add(voice);this.last.set(group,now);
      source.onended=()=>{this.voices.delete(voice);source.disconnect();gain.disconnect();};
      try{source.start(ctx.currentTime+Math.max(0,delayMs)/1000);}
      catch{this.release(voice);return false;}
      return true;
    }catch{return false;}
  }
  motion(event:MotionEvent,mode:MotionMode,owner:string,delayMs=0){
    const key=JSON.stringify([event.tableId,event.handNo]),id=event.id,cue=motionCue(event);
    if(delayMs<=0)return this.play(key,id,cue,mode,owner);
    if(key!==this.scope||this.seen.has(id)||this.scheduled.has(id)||!cueVolume(this.prefs,cue)||!this.context||this.context.state!=="running"||!this.env.visible()||this.scheduled.size>=32)return false;
    const timer=setTimeout(()=>{this.scheduled.delete(id);this.play(key,id,cue,mode,owner);},delayMs);
    this.scheduled.set(id,{timer,owner,key});return true;
  }
  immediate(key:string,batches:MotionBatch[],mode:MotionMode,owner="game"){
    // Coalesce skipped animations into one current cue per category, except the authoritative result.
    const chosen=new Map<Category,MotionEvent>();
    for(const event of batches.flat()){
      const cue=motionCue(event);
      chosen.set(category[cue],event);
    }
    for(const event of chosen.values())this.motion(event,mode,owner);
  }
  haptic(key:string,id:string,ms=12){
    if(key!==this.scope||!this.prefs.haptic||!this.env.visible()||this.seen.has("haptic:"+id))return;
    this.seen.add("haptic:"+id);try{this.env.vibrate(ms);}catch{}
  }
  turn(key:string,id:string){
    if(!this.prefs.turn)return;
    this.play(key,id,"turn");this.haptic(key,id,10);
  }
  feedback(cue:"settings"|"invalid"){this.play(this.scope,"feedback:"+ ++this.feedbackId,cue);}
  accepted(key:string,id:string){
    this.play(key,id,"accept");this.haptic(key,id,12);
  }
  private release(voice:Voice){
    this.voices.delete(voice);voice.source.onended=null;
    try{voice.source.stop();}catch{}
    try{voice.source.disconnect();voice.gain.disconnect();}catch{}
  }
  cancel(owner?:string){
    for(const [id,job] of this.scheduled)if(!owner||job.owner===owner){
      clearTimeout(job.timer);this.scheduled.delete(id);if(job.key===this.scope)this.seen.add(id);
    }
    for(const voice of [...this.voices])if(!owner||voice.owner===owner)this.release(voice);
    this.last.clear();
  }
  visibility(){
    if(!this.env.visible()){
      this.cancel();try{void this.context?.suspend().catch(()=>{});}catch{}
    }else if(this.authorized && this.prefs.enabled)void this.unlock();
  }
  attach(){
    this.hydrate();
    if(typeof document==="undefined")return ()=>{};
    const gesture=()=>{void this.unlock();};
    const visibility=()=>this.visibility();
    document.addEventListener("pointerdown",gesture,{capture:true,passive:true});
    document.addEventListener("keydown",gesture,true);
    document.addEventListener("visibilitychange",visibility);
    return ()=>{document.removeEventListener("pointerdown",gesture,true);document.removeEventListener("keydown",gesture,true);document.removeEventListener("visibilitychange",visibility);this.dispose();};
  }
  dispose(){
    this.cancel();this.buffers.clear();this.seen.clear();this.scope="";
    const ctx=this.context;this.context=null;this.authorized=false;this.resumePending=null;this.failed=false;
    if(ctx)try{void ctx.close().catch(()=>{});}catch{}
  }
  // Test and local performance diagnostics: no game or private card information.
  diagnostics(){return {voices:this.voices.size,scheduled:this.scheduled.size,buffers:this.buffers.size,context:this.context?.state??"unavailable"};}
}
export const gameAudio=new GameAudio();
