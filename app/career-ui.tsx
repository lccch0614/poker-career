import { useEffect,useRef,useState } from "react";
import { CASH_BIG_BLINDS, AOF_BIG_BLINDS, TOURNAMENT_ENTRIES, type CareerWallet } from "./career-bankroll";
import { careerNoticeNamespace, isLedgerContinuation, TIER_THRESHOLDS, tierPresentation, careerNotices, tournamentNotices, consumeNotices, type CareerNotice, type TournamentPresentation, type SessionFinancials } from "./career-presentation";
import type { PlayerSessionStats } from "./session-stats";
import { gameAudio } from "./game-audio";
const fmt=(v:number)=>v.toLocaleString("en-US",{maximumFractionDigits:2});
const signed=(v:number)=>`${v>0?"+":""}${fmt(v)} C`;
const modes={cash:"Cash Game",tournament:"錦標賽",aof:"AOF"};
const kinds={"buy-in":"買入",rebuy:"補碼","cash-out":"兌回",entry:"報名費",prize:"名次獎金",life:"買入／補命","bad-beat":"壞運大獎",bounty:"人頭賞金"};
export function CareerDashboard({wallet,holdings,saveLabel}:{wallet:CareerWallet;holdings:{cash:number;aof:number;entry:number|null};saveLabel:string}){
 const p=tierPresentation(wallet);
 return <section className="career-dashboard" aria-label="職涯總覽">
  <div className="career-balance-card"><div><span>可用虛擬 Bankroll</span><strong>{fmt(wallet.balance)} <small>C</small></strong><small>不包括桌上籌碼 · 非真實貨幣</small></div><span className="career-save">● {saveLabel}</span></div>
  <div className="career-holdings"><div><span>Cash 桌上</span><b>{fmt(holdings.cash)} C</b></div><div><span>AOF 桌上</span><b>{fmt(holdings.aof)} C</b></div><div><span>進行中賽事報名費</span><b>{holdings.entry===null?"—":fmt(holdings.entry)+" C"}</b></div></div>
  <p className="career-caption">桌上只列尚未兌回嘅剩餘籌碼；報名費已扣除，並非可用資金。</p>
  <div className="career-tier-card"><div className="career-section-heading"><div><span>CAREER PROGRESS</span><h2>職涯等級 {p.tier} / 4</h2></div><strong>{p.total} 場</strong></div>
   <div className="career-tier-steps">{TIER_THRESHOLDS.map((n,i)=><div className={i+1<p.tier?"complete":i+1===p.tier?"current":"locked"} key={n}><b>LV {i+1}</b><small>{i+1<p.tier?"已完成":i+1===p.tier?"目前":"未解鎖"} · {n} 場</small></div>)}</div>
   <progress value={p.fraction} max={1} aria-label="職涯等級進度"/><p>{p.next===undefined?"已達目前最高等級":`下個既有里程碑：累計 ${p.next} 場 · 尚差 ${p.remaining} 場`}</p>
   <div className="career-counts"><div><b>{p.cash}</b><span>Cash 買入</span></div><div><b>{p.tournaments}</b><span>賽事報名</span></div><div><b>{p.aof}</b><span>AOF Run</span></div></div>
   <details className="career-expand"><summary>級別資格與解鎖規則</summary><p>按既有參與場次解鎖；已玩過嘅級別仍保留。資格不等於資金充足。</p>
    {([["cash","Cash BB",CASH_BIG_BLINDS],["tournament","錦標賽報名",TOURNAMENT_ENTRIES],["aof","AOF BB",AOF_BIG_BLINDS]] as const).map(([mode,label,stakes])=><div className="career-stake-line" key={mode}><span>{label}</span>{stakes.map((s,i)=><small key={s} data-unlocked={p.stakes(mode,stakes)[i]}>{s} C · {p.stakes(mode,stakes)[i]?"可選":"LV "+(i+1)}</small>)}</div>)}
    <p>固定賞金賽：{p.bounty?"已解鎖":"首次錦標賽獲獎後解鎖"}</p>
   </details>
  </div>
 </section>;
}
export function AchievementCollection({wallet}:{wallet:CareerWallet}){
 const achievements=tierPresentation(wallet).achievements;
 const count=achievements.filter(a=>a.value>=a.goal).length;
 return <section className="career-achievements" aria-label="成就收藏"><div className="career-section-heading"><div><span>ACHIEVEMENTS</span><h2>成就收藏</h2></div><strong>{count} / {achievements.length}</strong></div>
 <p className="career-caption">按既有交易記錄計算，無額外派彩。</p>
 <div className="career-achievement-grid">{achievements.map(a=><article key={a.title} data-completed={a.value>=a.goal}><span className="career-achievement-icon" aria-hidden="true">{a.value>=a.goal?"✓":"◇"}</span><div><b>{a.title}</b><small>{a.value>=a.goal?"已完成":"未完成"} · {Math.min(a.value,a.goal)} / {a.goal} {a.unit}</small><progress value={Math.min(a.value,a.goal)} max={a.goal} aria-label={a.title+"進度"}/></div></article>)}</div></section>;
}
export function RecentLedger({wallet}:{wallet:CareerWallet}){
 return <details className="career-expand career-recent-ledger"><summary>最近資金流水 · {wallet.transactions.length} 筆</summary>
 {wallet.transactions.length===0?<p>尚無交易；舊版練習牌局不會追溯入帳。</p>:<ol>{wallet.transactions.slice(-8).reverse().map(tx=><li key={tx.id}><span><b>{modes[tx.mode]} · {kinds[tx.kind]}</b><small>{new Date(tx.at).toLocaleString("zh-HK",{dateStyle:"short",timeStyle:"short"})}</small></span><strong data-negative={tx.amount<0}>{signed(tx.amount)}</strong></li>)}</ol>}</details>
}
export function SessionSummary({summary,place,entrants,fieldComplete,hands,stats,onReview,compact=false}:{summary:SessionFinancials;place?:number|null;entrants?:number;fieldComplete?:boolean;hands?:number;stats?:PlayerSessionStats;onReview?:()=>void;compact?:boolean}){
 if(!summary.closed)return null;
 return <section className="career-session-summary" aria-label={modes[summary.mode]+"結算摘要"} data-mode={summary.mode}>
 <div className="career-section-heading"><div><span>{summary.mode==="tournament"?(summary.entryBounty?"固定賞金賽":"TOURNAMENT"):"SESSION SUMMARY"}</span><h2>{summary.mode==="tournament"?"錦標賽個人結算":modes[summary.mode]+" 離桌結算"}</h2></div><span className="career-status-tag">已入帳</span></div>
 {summary.mode==="tournament"&&place==null&&<p className="career-caption">舊場次未保留名次；資金流水仍完整列出。</p>}
 {place!=null&&<p className="career-final-place">第 <b>{place}</b> / {entrants} 名 <small>{fieldComplete?"全場已結束":"個人名次已確定 · 其他名次尚未確定"}</small></p>}
 <div className="career-net" data-negative={summary.net<0}><span>本場虛擬資金淨額</span><strong>{signed(summary.net)}</strong><small>{summary.net<0?"本場淨虧損":summary.net>0?"本場淨收益":"收支相抵"}</small></div>
 <dl className="career-financial-lines"><div><dt>{summary.mode==="tournament"?"報名費":"首次買入"}</dt><dd>{signed(-summary.initial)}</dd></div>
 {summary.mode!=="tournament"&&<><div><dt>補碼／補命</dt><dd>{signed(-summary.supplemental)}</dd></div><div><dt>兌回籌碼</dt><dd>{signed(summary.returned)}</dd></div><div><dt>壞運大獎</dt><dd>{signed(summary.jackpot)}</dd></div></>}
 {summary.mode==="tournament"&&<><div><dt>實收名次獎金</dt><dd>{signed(summary.prize)}</dd></div><div><dt>實收人頭賞金</dt><dd>{signed(summary.bounty)}</dd></div></>}
 <div><dt>本場總入帳</dt><dd>{signed(summary.proceeds)}</dd></div></dl>
 {!compact&&<><div className="career-counts"><div><span>場次開始前 Bankroll</span><b>{fmt(summary.startBalance)} C</b></div><div><span>最後入帳後 Bankroll</span><b>{fmt(summary.endBalance)} C</b></div>{hands!==undefined?<div><span>完成手數</span><b>{hands}</b></div>:<div><span>完成手數</span><b>未記錄</b></div>}</div>{summary.interleaved&&<p className="career-caption">期間另有其他模式交易；本場淨額只計本場流水。</p>}{!stats&&summary.mode!=="aof"&&<p className="career-caption">詳細統計未保留。</p>}{stats&&stats.hands>0&&<p className="career-caption">VPIP {fmt(stats.vpipHands/stats.hands*100)}% · PFR {fmt(stats.pfrHands/stats.hands*100)}% · 3-Bet {stats.threeBetOpportunities?fmt(stats.threeBetHands/stats.threeBetOpportunities*100)+"%":"—"}</p>}</>}
 {onReview&&<button type="button" className="career-review" onClick={onReview}>查看本場手牌紀錄 →</button>}
 </section>;
}
export function useCareerNotices(wallet:CareerWallet,tournament:TournamentPresentation|null,ready:boolean,scope:string,canSound:boolean){
 const prior=useRef<{wallet:CareerWallet;tournament:TournamentPresentation|null;scope:string}|null>(null);
 const seen=useRef<Set<string>|null>(null);
 const namespace=useRef("");
 const [notices,setNotices]=useState<CareerNotice[]>([]);
 useEffect(()=>{
  if(!ready){if(prior.current){prior.current=null;setNotices([]);}return;}
  const key=careerNoticeNamespace(wallet);
  if(seen.current===null||namespace.current!==key){namespace.current=key;try{const raw=JSON.parse(localStorage.getItem(key)||"[]");seen.current=new Set(Array.isArray(raw)?raw.filter((x:unknown)=>typeof x==="string"):[]);}catch{seen.current=new Set();}}
  const previous=prior.current;prior.current={wallet,tournament,scope};
  if(!previous)return;
  if(!isLedgerContinuation(previous.wallet,wallet)){setNotices([]);return;}
  const candidates=[...careerNotices(previous.wallet,wallet),...tournamentNotices(previous.tournament,tournament)];
  const result=consumeNotices(seen.current,candidates);seen.current=result.seen;
  if(result.fresh.length){try{localStorage.setItem(key,JSON.stringify([...seen.current]));}catch{}}
  if(previous.scope!==scope)setNotices(result.fresh.slice(-3));
  else if(result.fresh.length)setNotices(old=>[...old,...result.fresh].slice(-3));
  if(result.fresh.length&&canSound)gameAudio.feedback("settings");
 },[wallet,tournament,ready,scope,canSound]);
 return {notices,dismiss:(id:string)=>setNotices(items=>items.filter(item=>item.id!==id))};
}
export function CareerNotices({notices,dismiss,mode}:{notices:CareerNotice[];dismiss:(id:string)=>void;mode:"normal"|"fast"|"off"}){
 if(!notices.length)return null;
 return <div className="career-notices" data-motion={mode} role="status" aria-live="polite" aria-label="職涯及賽事更新">{notices.map(notice=><div key={notice.id}><span>{notice.text}</span><button type="button" aria-label={"關閉 "+notice.text} onClick={()=>dismiss(notice.id)}>×</button></div>)}</div>;
}
