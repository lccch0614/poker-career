// Presentation only. This module accepts public counts and settled amounts, never card identities.
export type MotionMode = "normal" | "fast" | "off";
export type MotionType = "DEAL_CARD" | "FOLD_CARDS" | "PLAYER_BET" | "COLLECT_BETS" |
  "REVEAL_FLOP" | "REVEAL_TURN" | "REVEAL_RIVER" | "SHOWDOWN" | "POT_AWARD" | "REFUND_CHIPS" | "HAND_END";
export type MotionAnchor = "deck" | "pot" | `seat:${number}` | `wager:${number}` |
  `hole:${number}:${number}` | `board:${number}`;
export type BetKind = "blind"|"bet"|"call"|"raise"|"allin";
export type ResultCue = "win"|"loss"|"split"|"complete"|"eliminated";
export type MotionEvent = {
  id: string; tableId: string; handNo: number; actionId: number; type: MotionType;
  seat?: number; from: MotionAnchor; to: MotionAnchor; duration: number; delay: number;
  amount?: number; run?: number; layer?: number; winningHole?:number[]; winningBoard?:number[]; betKind?:BetKind; resultCue?:ResultCue;
};
export type MotionBatch = MotionEvent[];
export const SHOWDOWN_TIMING = {collection:320,hole:300,equity:250,flop:620,turn:500,river:620,winner:500,award:450};
export type MotionStatus = "idle" | "playing" | "completed" | "cancelled" | "reconciled";
export type MotionCompletion = {key:string;status:MotionStatus};
export function decisionEvents(batches: MotionBatch[], heroTurn: boolean) {
  // A decision takes priority over older card masks. Current chip movement may
  // still play because wager labels and stacks are already authoritative.
  return heroTurn ? batches.map(batch=>batch.filter(event=>event.type==="PLAYER_BET")).filter(batch=>batch.length) : batches;
}
export function cinematicLeadIn(batches: MotionBatch[]) {
  return batches.map(batch=>batch.filter(event=>event.type==="PLAYER_BET" || event.type==="COLLECT_BETS")).filter(batch=>batch.length);
}
type PublicSeat = { folded: boolean; streetBet: number; totalBet: number; betKind?:BetKind };
type PublicFrame = { id: number; street: string; boardCount: number; players: readonly PublicSeat[]; actor: number | null };
export type MotionSnapshot = {
  tableId: string; handNo: number; actionId: number; button: number; street: string;
  boardCount: number; players: readonly (PublicSeat & { holeCount: number })[];
  finished: boolean; timeline: readonly PublicFrame[]; resultCue?:ResultCue;
  showdownAwards?: readonly { run: number; layer: number; amount: number; winners: readonly number[]; share: number; refund: boolean; highlights?:readonly {seat:number;holeIndices:number[];boardIndices:number[]}[] }[];
};
export function motionKey(game: Pick<MotionSnapshot,"tableId"|"handNo">) {
  return JSON.stringify([game.tableId, game.handNo]);
}
export function motionDuration(ms: number, mode: MotionMode, reduced = false) {
  return reduced || mode === "off" ? 0 : mode === "fast" ? ms / 2 : ms;
}
export function tableEvents(before: MotionSnapshot | null, after: MotionSnapshot, deal: boolean): MotionBatch[] {
  const batches: MotionBatch[] = [];
  let seq = 0;
  const event = (type: MotionType, from: MotionAnchor, to: MotionAnchor, duration: number,
    data: Partial<Pick<MotionEvent,"seat"|"amount"|"run"|"layer"|"delay"|"winningHole"|"winningBoard"|"betKind"|"resultCue">> = {}): MotionEvent => ({
      id: `${motionKey(after)}:${after.actionId}:${seq++}`, tableId: after.tableId,
      handNo: after.handNo, actionId: after.actionId, type, from, to, duration, delay: 0, ...data,
    });
  if (deal) {
    const seats = Array.from({length: after.players.length}, (_, i) => (after.button + 1 + i) % after.players.length)
      .filter(i => after.players[i].holeCount && !after.players[i].folded);
    const cards: MotionBatch = [];
    for (let card=0;card<2;card++) for (const seat of seats) {
      if (after.players[seat].holeCount>card) cards.push(event("DEAL_CARD","deck",`hole:${seat}:${card}`,220,{seat,delay:cards.length*45}));
    }
    if(cards.length) batches.push(cards);
    const dealtPlayers=after.finished ? after.timeline[0]?.players ?? after.players : after.players;
    const blinds = dealtPlayers.flatMap((p,seat) => p.streetBet>0 ? [event("PLAYER_BET",`seat:${seat}`,`wager:${seat}`,300,{seat,amount:p.streetBet,betKind:"blind"})] : []);
    if(blinds.length) batches.push(blinds);
    if(after.finished && after.timeline[0]){
      const initial=after.timeline[0];
      const dealt:MotionSnapshot={...after,finished:false,street:initial.street,boardCount:initial.boardCount,
        players:initial.players.map((p,i)=>({...p,holeCount:after.players[i].holeCount})),timeline:[initial]};
      for(const batch of tableEvents(dealt,after,false))
        batches.push(batch.map(item=>({...item,id:`${motionKey(after)}:${after.actionId}:${seq++}`})));
    }
    return batches;
  }
  if (!before || motionKey(before)!==motionKey(after) || before===after || before.finished) return batches;
  let previous: Pick<PublicFrame,"players"|"street"|"boardCount"> = before;
  const frames = after.timeline.slice(before.timeline.length);
  // An action and its resulting street/settlement may arrive in the same React update.
  for (const frame of frames) {
    if (frame.actor !== null) {
      const seat = frame.actor, last = previous.players[seat], next = frame.players[seat];
      if (last && next) {
        const amount = next.totalBet-last.totalBet;
        if (amount>0) batches.push([event("PLAYER_BET",`seat:${seat}`,`wager:${seat}`,300,{seat,amount,betKind:next.betKind??"bet"})]);
        if (!last.folded && next.folded) batches.push([0,1].map(card=>event("FOLD_CARDS",`hole:${seat}:${card}`,"deck",180,{seat})));
      }
    }
    if (frame.street!==previous.street || (frame===frames.at(-1) && after.finished)) {
      const collect = previous.players.flatMap((p,seat)=>p.streetBet>0 ? [event("COLLECT_BETS",`wager:${seat}`,"pot",320,{seat,amount:p.streetBet})] : []);
      if(collect.length) batches.push(collect);
    }
    if (frame.boardCount>previous.boardCount) {
      const reveals: MotionBatch = [];
      for(let card=previous.boardCount;card<frame.boardCount;card++) {
        reveals.push(event(card<3?"REVEAL_FLOP":card===3?"REVEAL_TURN":"REVEAL_RIVER","deck",`board:${card}`,240,{delay:reveals.length*45}));
      }
      batches.push(reveals);
    }
    previous = frame;
  }
  if(after.finished) {
    if(after.street==="showdown") batches.push([event("SHOWDOWN","pot","pot",240)]);
    for (const award of after.showdownAwards ?? []) {
      batches.push(award.winners.map(seat=>{
        const highlight=award.highlights?.find(win=>win.seat===seat);
        return event(award.refund?"REFUND_CHIPS":"POT_AWARD","pot",`seat:${seat}`,450,{seat,amount:award.share,run:award.run,layer:award.layer,
          winningHole:highlight?.holeIndices,winningBoard:highlight?.boardIndices});
      }));
    }
    batches.push([event("HAND_END","pot","pot",0,{resultCue:after.resultCue??"complete"})]);
  }
  return batches;
}

// Batches play concurrently within a step and sequentially across steps.
export class MotionQueue {
  private seen = new Set<string>();
  private pending: MotionBatch[] = [];
  private generation = 0;
  private running = false;
  private key = "";
  private status: MotionStatus = "idle";
  private waiters = new Set<(event:MotionCompletion)=>void>();
  private notify(status:MotionStatus) {
    this.status=status;
    const completion={key:this.key,status};
    for(const waiter of this.waiters)waiter(completion);
    this.waiters.clear();
  }
  get state(): MotionCompletion {return {key:this.key,status:this.status};}
  whenSettled(key:string, maxMs=3500):Promise<MotionCompletion> {
    if(key!==this.key)return Promise.resolve({key,status:"reconciled"});
    if(!this.running)return Promise.resolve(this.state);
    return new Promise(resolve=>{
      const finish=(result:MotionCompletion)=>{clearTimeout(timer);this.waiters.delete(finish);resolve(result);};
      const timer=setTimeout(()=>{
        if(key===this.key && this.running)this.reset(key,"reconciled");
        else finish({key,status:"reconciled"});
      },maxMs);
      this.waiters.add(finish);
    });
  }
  constructor(private play: (batch: MotionBatch) => Promise<void>, private stop: () => void) {}
  reset(key = this.key, status:MotionStatus="cancelled") {
    this.generation++;
    this.pending = [];
    if(key!==this.key)this.seen.clear();
    this.running = false;
    this.stop();
    this.notify(status);
    this.key = key;
  }
  enqueue(key: string, batches: MotionBatch[]) {
    if(key!==this.key) this.reset(key);
    const fresh = batches.map(batch=>batch.filter(event=>{
      if(this.seen.has(event.id))return false;
      this.seen.add(event.id);
      return true;
    })).filter(batch=>batch.length);
    // If the visual queue falls far behind, reconcile instantly and resume on the next action.
    if(this.pending.length+fresh.length>36) {
      this.generation++;
      this.pending=[];
      this.running=false;
      this.stop();
      this.notify("reconciled");
      return [];
    }
    this.pending.push(...fresh);
    if(!this.running && this.pending.length) {
      this.running=true;
      this.status="playing";
      const generation=this.generation;
      queueMicrotask(()=>{if(generation===this.generation)void this.drain();});
    }
    return fresh;
  }
  private async drain() {
    const generation=this.generation;
    this.running=true;
    try {
      while(this.pending.length && generation===this.generation) {
        await this.play(this.pending.shift()!);
      }
    } catch {
      if(generation===this.generation)this.reset(this.key);
    } finally {
      if(generation===this.generation){this.running=false;this.notify("completed");}
    }
  }
}
