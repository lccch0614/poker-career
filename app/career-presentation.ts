// Read-only projections of the existing ledger and tournament state.
import { CAREER_STARTING_BANKROLL, type CareerMode, type CareerWallet, type CareerTransaction } from "./career-bankroll";
import { careerProgress } from "./career-progress";
export const CAREER_NOTICE_KEY="poker-career-presentation-notices-v1";
export const TIER_THRESHOLDS=[0,3,10,25] as const;
const money=(n:number)=>Math.round(n*100)/100;
export function tierPresentation(wallet:CareerWallet){
  const progress=careerProgress(wallet);
  const next=TIER_THRESHOLDS[progress.tier];
  const base=TIER_THRESHOLDS[progress.tier-1];
  return {...progress,next,remaining:next===undefined?0:Math.max(0,next-progress.total),fraction:next===undefined?1:Math.max(0,Math.min(1,(progress.total-base)/(next-base)))};
}
export function sessionFinancials(wallet:CareerWallet,mode:CareerMode,id:string){
  const entries=wallet.transactions.filter(tx=>tx.mode===mode&&tx.sessionId===id);
  if(!entries.length)return null;
  const sum=(kind:CareerTransaction["kind"])=>money(entries.filter(tx=>tx.kind===kind).reduce((s,tx)=>s+tx.amount,0));
  const startIndex=wallet.transactions.indexOf(entries[0]),endIndex=wallet.transactions.indexOf(entries.at(-1)!);
  const balanceAt=(index:number)=>wallet.transactions.slice(0,index).reduce((s,tx)=>money(s+tx.amount),CAREER_STARTING_BANKROLL);
  const initial=-(mode==="cash"?sum("buy-in"):mode==="tournament"?sum("entry"):entries.find(tx=>tx.kind==="life")?.amount??0);
  const supplemental=mode==="cash"?-sum("rebuy"):mode==="aof"?money(-sum("life")-initial):0;
  const returned=sum("cash-out"),prize=sum("prize"),bounty=sum("bounty"),jackpot=sum("bad-beat");
  const proceeds=money(returned+prize+bounty+jackpot);
  const closed=entries.some(tx=>tx.kind===(mode==="tournament"?"prize":"cash-out"));
  return {id,mode,initial,supplemental,returned,prize,bounty,jackpot,proceeds,net:money(proceeds-initial-supplemental),closed,
    startBalance:balanceAt(startIndex),endBalance:balanceAt(endIndex+1),entryBounty:entries.some(tx=>tx.kind==="entry"&&tx.bounty===true),
    interleaved:wallet.transactions.slice(startIndex,endIndex+1).some(tx=>tx.sessionId!==id||tx.mode!==mode),entryCount:entries.length};
}
export type SessionFinancials=NonNullable<ReturnType<typeof sessionFinancials>>;
export function recentCompleted(wallet:CareerWallet,count=3){
  const seen=new Set<string>(),result:SessionFinancials[]=[];
  for(const tx of [...wallet.transactions].reverse()){
    if(tx.kind!=="prize"&&tx.kind!=="cash-out")continue;
    const key=JSON.stringify([tx.mode,tx.sessionId]);if(seen.has(key))continue;seen.add(key);
    const summary=sessionFinancials(wallet,tx.mode,tx.sessionId);if(summary?.closed)result.push(summary);
    if(result.length>=count)break;
  }
  return result;
}
export function holdings(wallet:CareerWallet,cash:{id:string;stack:number},aof?:{id:string;stack:number}){
  return {available:wallet.balance,cash:wallet.cash?.id===cash.id?money(cash.stack*wallet.cash.bb):0,
    aof:aof&&wallet.aof?.id===aof.id?money(aof.stack*wallet.aof.bb):0,entry:wallet.tournament?.entry??null};
}
// An all-in player's stack can be temporarily zero before authoritative settlement.
export function tournamentRemainingForPresentation(starting:readonly number[],ending:readonly number[],finished:boolean,fieldRemaining?:number){
  return fieldRemaining??(finished?ending:starting).filter(stack=>stack>0).length;
}
export type TournamentPresentation={id:string;level:number;remaining:number;entrants:number;phase:string;tableCount:number;seatIds:string;heroPlace:number|null;fieldComplete:boolean;syncPending:boolean};
export type CareerNotice={id:string;text:string;kind:"career"|"tournament"};
export function tournamentPresentation(id:string,level:number,remaining:number,entrants:number,phase:string,tableCount:number,seatIds:string,heroPlace:number|null,syncPending:boolean):TournamentPresentation{
  return {id,level,remaining,entrants,phase,tableCount,seatIds,heroPlace,fieldComplete:remaining<=1&&!syncPending,syncPending};
}
export function careerNotices(before:CareerWallet,after:CareerWallet):CareerNotice[]{
  // Historical migration/restores or a different ledger are a baseline, not an achievement.
  if(after.transactions.length<=before.transactions.length || before.transactions.some((tx,i)=>after.transactions[i]?.id!==tx.id))return [];
  const old=careerProgress(before),next=careerProgress(after),notices:CareerNotice[]=[];
  if(next.tier>old.tier)notices.push({id:"career:tier:"+next.tier,text:`職涯等級更新 · Level ${next.tier}`,kind:"career"});
  for(const item of next.achievements){
    const prior=old.achievements.find(a=>a.title===item.title);
    if(item.value>=item.goal && prior && prior.value<prior.goal)notices.push({id:"career:achievement:"+item.title,text:"成就已記錄 · "+item.title,kind:"career"});
  }
  return notices;
}
export function tournamentNotices(before:TournamentPresentation|null,next:TournamentPresentation|null):CareerNotice[]{
  if(!next)return [];
  const result:CareerNotice[]=[];
  const add=(key:string,text:string)=>result.push({id:`tournament:${next.id}:${key}`,text,kind:"tournament"});
  if(!before||before.id!==next.id){add("start",`賽事開始 · ${next.entrants} 人`);return result;}
  if(next.level>before.level)add("level:"+next.level,`升盲 · Level ${next.level}`);
  if(next.syncPending)return result;
  if(next.remaining<before.remaining)add("remaining:"+next.remaining,`淘汰更新 · 餘下 ${next.remaining} 人`);
  if(next.tableCount===1&&before.tableCount>1)add("final-table", "決賽桌 · 全場餘下一桌");
  if(next.seatIds!==before.seatIds&&next.remaining>1&&next.heroPlace===null)add("seats:"+next.seatIds,"牌桌調整 · 座位名單已更新");
  if(next.phase!==before.phase&&next.phase==="bubble")add("bubble","獎勵圈前夕 · 尚差一個名次");
  if(next.phase!==before.phase&&next.phase==="in-the-money"&&next.heroPlace===null)add("paid","已進入獎勵圈");
  if(next.heroPlace!==null&&before.heroPlace===null)add("place:"+next.heroPlace,`你嘅名次已確定 · 第 ${next.heroPlace} 名`);
  if(next.fieldComplete&&!before.fieldComplete)add("complete","全場賽事已結束");
  return result;
}
export function consumeNotices(seen:ReadonlySet<string>,candidates:CareerNotice[]){
  const next=new Set(seen),fresh:CareerNotice[]=[];
  for(const notice of candidates)if(!next.has(notice.id)){next.add(notice.id);fresh.push(notice);}
  return {seen:next,fresh};
}

// Stable across reload/export/import; a fresh career's first paid session has a new ID.
// The previous unscoped v1 list is intentionally not imported: initial hydration is a baseline.
export function careerNoticeNamespace(wallet:CareerWallet){
  return wallet.transactions[0]?.id ? CAREER_NOTICE_KEY+":"+encodeURIComponent(wallet.transactions[0].id) : CAREER_NOTICE_KEY+":empty";
}
export function isLedgerContinuation(before:CareerWallet,after:CareerWallet){
  return before.transactions.length<=after.transactions.length&&before.transactions.every((tx,i)=>tx.id===after.transactions[i]?.id);
}
export type SessionMetadata={id:string;mode:CareerMode;place?:number;entrants?:number;fieldComplete?:boolean;hands?:number};
export function restoreSessionMetadata(value:unknown,wallet:CareerWallet):SessionMetadata[]{
  if(!Array.isArray(value))return [];
  const result:SessionMetadata[]=[];
  for(const item of value.slice(-100)){
    if(!item||typeof item.id!=="string"||!["cash","tournament","aof"].includes(item.mode)||!sessionFinancials(wallet,item.mode,item.id)?.closed)continue;
    const validCount=(v:unknown)=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0;
    const place=item.mode==="tournament"&&validCount(item.place)&&validCount(item.entrants)&&item.place>=1&&item.place<=item.entrants?{place:item.place,entrants:item.entrants,fieldComplete:item.fieldComplete===true}:{};
    result.push({id:item.id,mode:item.mode,...place,...(validCount(item.hands)?{hands:item.hands}:{})});
  }
  return result;
}
export function rememberSessionMetadata(records:SessionMetadata[],entry:SessionMetadata):SessionMetadata[]{
  const prior=records.find(r=>r.id===entry.id&&r.mode===entry.mode);
  const merged={...prior,...Object.fromEntries(Object.entries(entry).filter(([,v])=>v!==undefined))} as SessionMetadata;
  if(prior&&JSON.stringify(prior)===JSON.stringify(merged))return records;
  return [...records.filter(r=>r.id!==entry.id||r.mode!==entry.mode),merged].slice(-100);
}
