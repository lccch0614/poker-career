"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { tableEvents, motionKey, decisionEvents, cinematicLeadIn, motionDuration, SHOWDOWN_TIMING, type MotionBatch, type MotionSnapshot } from "./table-animation";
import { gameAudio, resultCue, type Cue } from "./game-audio";
import { AudioSettings } from "./audio-settings";
import { mountTableMotion } from "./table-motion-dom";
import { PortraitDock, PortraitFelt, type Preset, PortraitHeader, usePortraitTable } from "./portrait-host";
import { createPortal } from "react-dom";
import { drawSqueezeCard, peelEdge, peelRect, type PeelEdge, type PeelRect } from "./river-squeeze";
import { bubbleAdjustment, equityVsShoveRange, outcomesVsShoveRange, shoveRangePercent, tournamentPreflopAction } from "./tournament-strategy";
import { icmCallThreshold } from "./icm";
import { evaluateTournamentCall, projectTournamentCall } from "./tournament-all-in";
import { newTournamentMoments, rememberTournamentMoments, restoreTournamentMoments, tournamentRecap, type RecapState, type TournamentMoment } from "./tournament-recap";
import { weightedOpponentSampler, type RangeOpponent } from "./postflop-range";
import { callSensitivity, resolveReplayPractice, type RaiseContext, type ReplayActionKey, type ReplayChoice, type ReplaySnapshot, type ReplayTopic } from "./replay-practice";
import { callPots, contestedAward, equityShare, wagerDepths, type Contest } from "./decision-pots";
import { bestScore, buildSidePots, compareScore, completeBoard, type Card, type Suit } from "./poker-engine";
import { getPreflopAdvice, getTablePosition, positionOpenPercent, type TablePosition } from "./preflop-strategy";
import { RANGE_POSITIONS, RANGE_RANKS, handsForPosition, positionRangePresets, rangeCell, rangePercent, rangePreset, restoreHandFilter, shouldAutoFold, wasAutoFolded, type HandFilter } from "./hand-filter";
import { emptyHandTracker, emptySessionStats, settlePlayerSession, statPercent, trackPreflopAction, restoreOpponentProfiles, restoreMttNotes, recordOpponentProfile, updateOpponentNote, type OpponentProfile, type PlayerHandTracker, type PlayerSessionStats } from "./session-stats";
import { TOURNAMENT_BLINDS, TOURNAMENT_SPEEDS, handsUntilBlindUp, payoutShares, potsWithBigBlindAnte, prizeForPlace, recordTournamentFinishes, tournamentBigBlindAnte, tournamentBlinds, tournamentCanContinue, tournamentLevel, tournamentPhase, tournamentStandings, type TournamentFinish, type TournamentSpeed } from "./tournament";
import { AOF_BIG_BLINDS, CASH_BIG_BLINDS, TOURNAMENT_ENTRIES, aofContinuationStake, buyAofLife, careerStakeRisk, cashCannotRebuy, closeAof, closeCash, creditReward, newCareerWallet, openAof, openCash, openTournament, rebuyCash, restoreCareerWallet, settleTournament, type CareerWallet, type CareerStakeRisk } from "./career-bankroll";
import { careerProgress } from "./career-progress";
import { holdings, recentCompleted, sessionFinancials, tournamentPresentation, tournamentRemainingForPresentation, type SessionFinancials, type SessionMetadata, restoreSessionMetadata, rememberSessionMetadata } from "./career-presentation";
import { AchievementCollection, CareerDashboard, CareerNotices, RecentLedger, SessionSummary, useCareerNotices } from "./career-ui";
import { badBeatResult, bountyEvents } from "./reward-rules";
import { MTT_BACKGROUND_INTERVAL_MS, MTT_ENTRIES, MTT_LEVEL_MS, MTT_PAID, completeMttBatch, completeMttRound, isMttField, mttAverage, mttClockTick, mttElapsed, mttLevel, mttPayoutShares, mttPrize, mttRemaining, mttStandings, newMttField, rebalanceMttField, restoreMttField, type MttField, type MttHighlight } from "./mtt-field";
import { extendDecisionClock, newDecisionClock, pauseDecisionClock, restoreDecisionClock, tickDecisionClock, type TournamentDecisionClock } from "./tournament-clock";
import { saveKeepalive } from "./save-transport";
import { pokerStateFetch, readSaveBackup, decodeSaveBackup, importSaveState, resetSaveState, storageKey } from "./browser-storage";

type Street = "preflop" | "flop" | "turn" | "river" | "showdown";
type Difficulty = "casual" | "hard" | "pro";
type GameMode = "cash" | "tournament";
type HeroAction = "fold" | "checkcall" | "raise";
type CoachGrade = "最佳" | "合理" | "可疑" | "失誤";
type ScenarioKind = "btn_open" | "blind_defence" | "vs_threebet" | "flop_cbet" | "face_checkraise" | "turn_barrel" | "river_bluffcatch" | "river_overbet" | "multiway_flop";
type ActionEv = { action: HeroAction; label: string; ev: number; loss: number; best: boolean; size: string; confidence: "高" | "中" | "低" };
type PracticePlan = { label: string; reason: string; kinds: ScenarioKind[] };
type Seat = {
  id: number; name: string; stack: number; hole: Card[]; folded: boolean; allIn: boolean;
  streetBet: number; totalBet: number; lastAction: string;
};
type HandFrame = {
  id: number; street: Street; board: Card[]; pot: number; currentBet: number;
  actor: number | null; action: string;
  players: Array<Pick<Seat, "id" | "name" | "stack" | "streetBet" | "totalBet" | "folded" | "allIn" | "lastAction">>;
};
type ShowdownAward = { run: number; layer: number; amount: number; winners: number[]; share: number; refund: boolean };
type Game = {
  handNo: number; button: number; sb: number; bb: number; players: Seat[]; deck: Card[];
  board: Card[]; street: Street; currentBet: number; minRaise: number; pending: boolean[];
  turn: number | null; finished: boolean; message: string; log: string[]; winners: number[];
  potSummary: string[]; actionId: number; preflopRaises: number;
  startingStacks: number[]; handTrackers: PlayerHandTracker[];
  allInBoard: Card[] | null; allInCap: number; settledBets: number[];
  rebuysUsed: number[]; tableId: string; timeline: HandFrame[]; aiDecisions: AiStudyDecision[]; ante?: number;
  smallBlind?: number; bigBlind?: number; bigBlindAnte?: number; bigBlindAntePaid?: number;
  tournamentFinishes?: TournamentFinish[];
  mttSeatIds?: number[];
  allowRunouts?: boolean; runoutPending?: boolean; runoutBoards?: Card[][]; showdownAwards?: ShowdownAward[];
};
type CoachReview = { id: string; grade: CoachGrade; score: number; title: string; detail: string; evLoss: number; street: Street; actionId: number; action?: HeroAction; position?: string; evs?: ActionEv[] };
type AiStudyDecision = { id: string; actor: number; street: Street; actionId: number; action: string; title: string; detail: string; range: string; metrics: string[] };
type GtoHint = { handNo: number; actionId: number; action: string; size: string; title: string; detail: string; metrics: string[]; evs: ActionEv[] };
type ProfitPoint = { hand: number; actual: number; allInEv: number; hadAllIn: boolean };
type SettlementFlight = { seat: number; amount: number; refund: boolean; layer: number; run: number; order: number };
type HandRecord = {
  id: string; handNo: number; completedAt: number; tableSize: number; favourite: boolean;
  heroHole: Card[]; playerHoles: Card[][]; finalFolded: boolean[]; board: Card[];
  winners: number[]; message: string; potSummary: string[]; frames: HandFrame[];
  runoutBoards?: Card[][];
  decisions: CoachReview[]; aiDecisions?: AiStudyDecision[]; actualProfit: number; allInEvProfit: number; unit?: "BB" | "籌碼";
};
type SavedPokerState = {
  aof?: AofState; aofOpen?: boolean;
  version: 1 | 2; savedAt: number; game: Game; started: boolean; hasActiveTable: boolean;
  lobbySize: number; difficulty: Difficulty; sessions: PlayerSessionStats[];
  coachReviews: CoachReview[]; profitHistory: ProfitPoint[]; handHistory: HandRecord[]; studyMode?: boolean;
  handFilter?: HandFilter;
  gameMode?: GameMode; lobbyGameMode?: GameMode; tournamentSpeed?: TournamentSpeed; lobbyTournamentSpeed?: TournamentSpeed;
  career?: CareerWallet; sessionMetadata?: SessionMetadata[]; tournamentMoments?: TournamentMoment[]; lobbyCashBb?: number; lobbyTournamentEntry?: number; lobbyAofBb?: number;
  mtt?: MttField; lobbyMtt?: boolean; lobbyBounty?: boolean;
  mttSessions?: PlayerSessionStats[];
  mttNotes?: Record<string, string>;
  opponentProfiles?: Record<string, OpponentProfile>;
  tournamentClock?: TournamentDecisionClock | null;
};

const PLAYER_NAMES = ["你", "AI 1", "AI 2", "AI 3", "AI 4", "AI 5", "AI 6", "AI 7"];
const REBUY_STACK = 100;
const MAX_REBUYS = 2;
const TABLE_SIZES = [2, 3, 4, 5, 6, 7, 8] as const;
const SEAT_SLOTS: Record<number, number[]> = {
  2: [0, 4],
  3: [0, 3, 5],
  4: [0, 2, 4, 6],
  5: [0, 2, 3, 5, 6],
  6: [0, 1, 3, 4, 5, 7],
  7: [0, 1, 2, 3, 5, 6, 7],
  8: [0, 1, 2, 3, 4, 5, 6, 7],
};
const SUITS: Suit[] = ["s", "h", "d", "c"];
const SUIT_GLYPH: Record<Suit, string> = { s: "♠", h: "♥", d: "♦", c: "♣" };
const RANK_LABEL: Record<number, string> = { 14: "A", 13: "K", 12: "Q", 11: "J", 10: "T" };
const STREET_LABEL: Record<Street, string> = { preflop: "翻牌前", flop: "翻牌", turn: "轉牌", river: "河牌", showdown: "攤牌" };
const HAND_LABEL = ["高牌", "一對", "兩對", "三條", "順子", "同花", "葫蘆", "四條", "同花順"];
const DIFFICULTY_INFO: Record<Difficulty, { label: string; short: string; detail: string }> = {
  casual: { label: "休閒", short: "輕鬆", detail: "較少施壓，會出現判斷失誤" },
  hard: { label: "進階", short: "平衡", detail: "位置感知、合理賠率及主動 3-bet" },
  pro: { label: "專業", short: "GTO+", detail: "Range、SPR、牌面結構及混合策略" },
};
const SCENARIO_INFO: Record<ScenarioKind, { label: string; short: string; prompt: string }> = {
  btn_open: { label: "BTN 開池", short: "Open range", prompt: "未有人入池；根據BTN 100BB range作決定。" },
  blind_defence: { label: "BB 防守", short: "Vs open", prompt: "BTN開至2.5BB；選擇BB嘅主要防守策略。" },
  vs_threebet: { label: "面對 3-bet", short: "3-bet pot", prompt: "你開至2.5BB，BB 3-bet至9BB；決定繼續方式。" },
  flop_cbet: { label: "Flop C-bet", short: "SRP flop", prompt: "你係翻牌前進攻者，對手過牌；決定是否延續下注。" },
  face_checkraise: { label: "面對 Check-raise", short: "Flop pressure", prompt: "你作出c-bet後被check-raise；決定棄牌、跟注或再加注。" },
  turn_barrel: { label: "Turn Barrel", short: "Second barrel", prompt: "翻牌下注獲跟注，轉牌再次過到你；決定是否繼續施壓。" },
  river_bluffcatch: { label: "River Bluff-catch", short: "Postflop", prompt: "河牌面對約三分一底池下注；比較equity、pot odds及blocker。" },
  river_overbet: { label: "River Overbet", short: "Vs 125% pot", prompt: "河牌面對125%底池overbet；判斷value、bluff及blocker比例。" },
  multiway_flop: { label: "多人池 Flop", short: "Multiway", prompt: "三人單加注底池，行動過到你；多人池需要收緊下注range。" },
};

function fmt(value: number) {
  return Number.isInteger(value) ? `${value}` : value.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}
function chip(value: number) { return Math.round(value * 2) / 2; }
// Preserve the exact stack when selecting all-in, including fractional split-pot chips.
function raiseAmount(value: number, minimum: number, maximum: number) {
  return value >= maximum ? maximum : Math.max(minimum, Math.min(chip(value), maximum));
}
function seededRandom(seed: number) {
  let state = seed >>> 0;
  return () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 4294967296; };
}
function shuffle<T>(items: T[], rng: () => number = Math.random) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
function makeDeck(rng: () => number = Math.random) {
  const deck: Card[] = [];
  for (const suit of SUITS) for (let rank = 2; rank <= 14; rank++) deck.push({ rank, suit });
  return shuffle(deck, rng);
}
const PRESET_LABELS:Record<Preset,string>={open2:"2BB",open25:"2.5BB",open3:"3BB",half:"½ 池",pot:"全池",x2:"×2",x3:"×3",allin:"All-in"};
function portraitCard(card: Card) { return `${card.rank === 10 ? "10" : RANK_LABEL[card.rank] ?? card.rank}${SUIT_GLYPH[card.suit]}`; }
function cardKey(card: Card) { return `${card.rank}${card.suit}`; }
function canAct(seat: Pick<Seat, "folded" | "allIn" | "stack">) { return !seat.folded && !seat.allIn && seat.stack > 0; }
function potTotal(game: Game) { return game.players.reduce((sum, player) => sum + player.totalBet, 0); }
// With no opponent able to wager further, run out once the remaining player has matched every live bet.
function forcedRunoutReady(game: Game): boolean {
  if (game.finished || game.runoutPending) return false;
  const live = game.players.filter(player => !player.folded);
  if (live.length < 2) return false;
  const actors = live.filter(canAct);
  if (actors.length === 0) return true;
  if (actors.length !== 1) return false;
  const actor = actors[0];
  return actor.streetBet + 1e-8 >= Math.max(0, ...live.filter(player => player !== actor).map(player => player.streetBet));
}
// A short all-in requires a response but does not by itself reopen raising.
// The existing hand timeline also lets old saves recover the same rights.
function mayRaise(game: RaiseContext, actor: number, allowUncalledAofShove = false): boolean {
  const seat = game.players[actor];
  if (!seat || !canAct(seat) || seat.streetBet + seat.stack <= game.currentBet + 1e-8) return false;
  // A wager cannot be raised when no other live opponent has chips to respond.
  if(!allowUncalledAofShove&&!game.players.some((player,index)=>index!==actor&&canAct(player)))return false;
  const last = [...(game.timeline ?? [])].reverse().find(frame => frame.street === game.street && frame.actor === actor);
  if (!last) return true;
  // A check before any wager does not surrender the right to raise a later bet.
  if (last.currentBet === 0 && last.players[actor]?.lastAction === "過牌") return true;
  return game.currentBet - last.currentBet >= game.minRaise - 1e-8;
}
function captureFrame(game: Game, action: string, actor: number | null): HandFrame {
  return {
    id: game.timeline.length,
    street: game.street,
    board: [...game.board],
    pot: potTotal(game),
    currentBet: game.currentBet,
    actor,
    action,
    players: game.players.map(player => ({
      id: player.id, name: player.name, stack: player.stack, streetBet: player.streetBet,
      totalBet: player.totalBet, folded: player.folded, allIn: player.allIn, lastAction: player.lastAction,
    })),
  };
}
function findNext(players: Seat[], from: number, predicate: (seat: Seat, index: number) => boolean) {
  for (let step = 1; step <= players.length; step++) {
    const index = (from + step) % players.length;
    if (predicate(players[index], index)) return index;
  }
  return null;
}
function addLog(game: Game, line: string, actor: number | null = null): Game {
  const next = { ...game, message: line, log: [line, ...game.log].slice(0, 18), actionId: game.actionId + 1 };
  return { ...next, timeline: [...game.timeline, captureFrame(next, line, actor)] };
}

function newHand(stacks: number[], requestedButton: number, handNo: number, rng: () => number = Math.random, rebuysUsed: number[] = stacks.map(() => 0), tableId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, ante = 0, smallBlind = 0.5, bigBlind = 1, bigBlindAnte = 0, tournamentFinishes?: TournamentFinish[]): Game {
  const deck = makeDeck(rng);
  const players: Seat[] = stacks.map((stack, id) => ({
    id, name: PLAYER_NAMES[id], stack, hole: [], folded: stack <= 0, allIn: false,
    streetBet: 0, totalBet: 0, lastAction: stack <= 0 ? "OUT" : "",
  }));
  const live = players.filter(player => player.stack > 0).length;
  const button = players[requestedButton]?.stack > 0 ? requestedButton : findNext(players, requestedButton, player => player.stack > 0) ?? 0;
  const dealOrder: number[] = [];
  let cursor = button;
  for (let i = 0; i < live; i++) {
    cursor = findNext(players, cursor, player => player.stack > 0)!;
    dealOrder.push(cursor);
  }
  for (let round = 0; round < 2; round++) for (const index of dealOrder) players[index].hole.push(deck.pop()!);

  const sb = live === 2 ? button : findNext(players, button, player => player.stack > 0)!;
  const bb = findNext(players, sb, player => player.stack > 0)!;
  if (ante > 0) players.forEach(player => {
    if (player.stack <= 0) return;
    const paid = Math.min(ante,player.stack);
    player.stack -= paid; player.totalBet += paid; player.allIn = player.stack === 0;
    player.lastAction = `Ante ${fmt(paid)}`;
  });
  const postBlind = (index: number, amount: number, label: string) => {
    const paid = Math.min(amount, players[index].stack);
    if (paid <= 0) return;
    players[index].stack -= paid; players[index].streetBet += paid; players[index].totalBet += paid;
    players[index].allIn = players[index].stack === 0; players[index].lastAction = `${label} ${fmt(paid)}`;
  };
  postBlind(sb, smallBlind, "SB"); postBlind(bb, bigBlind, "BB");
  const bigBlindAntePaid = bigBlindAnte > 0 ? Math.min(bigBlindAnte, players[bb].stack) : 0;
  if (bigBlindAntePaid > 0) {
    players[bb].stack -= bigBlindAntePaid;
    players[bb].totalBet += bigBlindAntePaid; // Dead money: not part of the live amount to call.
    players[bb].allIn = players[bb].stack === 0;
    players[bb].lastAction += ` · BB Ante ${fmt(bigBlindAntePaid)}`;
  }
  const pending = players.map(canAct);
  const turn = findNext(players, bb, (_, index) => pending[index]);
  const initialAllIns = players.filter(player => !player.folded && player.allIn);
  const game: Game = {
    handNo, button, sb, bb, players, deck, board: [], street: "preflop", currentBet: Math.max(bigBlind, players[sb].streetBet, players[bb].streetBet),
    minRaise: bigBlind, pending, turn, finished: false, message: `${players[button].name} 在莊位`,
    log: [`第 ${handNo} 手 · ${players[button].name} 是莊家`], winners: [], potSummary: [], actionId: 0, preflopRaises: 0,
    startingStacks: [...stacks], handTrackers: players.map(() => emptyHandTracker()),
    allInBoard: initialAllIns.length ? [] : null,
    allInCap: initialAllIns.length ? Math.max(...initialAllIns.map(player => player.totalBet)) : 0,
    settledBets: [],
    rebuysUsed: [...rebuysUsed],
    tableId,
    timeline: [],
    aiDecisions: [],
    ante,
    smallBlind,
    bigBlind,
    bigBlindAnte,
    bigBlindAntePaid,
    tournamentFinishes,
  };
  const dealt = { ...game, timeline: [captureFrame(game, bigBlindAnte > 0 ? "派牌、投入盲注及 BB Ante" : ante > 0 ? "派牌、投入 Ante 及盲注" : "派牌及投入盲注", null)] };
  return tournamentFinishes && turn === null && live >= 2 ? showdown(dealt) : dealt;
}

function awardUncontested(game: Game, winner: number) {
  const amount = potTotal(game);
  const settledBets = game.players.map(player => player.totalBet);
  const players = game.players.map(player => ({ ...player, streetBet: 0, totalBet: 0 }));
  // The winner receives both the contested pot and any unmatched wager back.
  // BB ante is dead money and must never be treated as a refundable bet.
  const liveBets = settledBets.map((bet, index) => bet - (index === game.bb ? game.bigBlindAntePaid ?? 0 : 0));
  const matched = Math.max(0, ...liveBets.filter((_, index) => index !== winner));
  const refund = Math.max(0, liveBets[winner] - matched);
  const won = amount - refund;
  const unit = game.tournamentFinishes ? " 籌碼" : "BB";
  players[winner].stack += amount;
  players[winner].lastAction = `贏得 ${fmt(won)}${unit}`;
  const tournamentFinishes = game.tournamentFinishes ? recordTournamentFinishes(game.tournamentFinishes, game.startingStacks, players.map(player => player.stack), game.handNo) : undefined;
  const potSummary = [`底池 ${fmt(won)}${unit}：${players[winner].name}`, ...(refund > 0 ? [`退回未被跟注籌碼 ${fmt(refund)}${unit}：${players[winner].name}`] : [])];
  const showdownAwards: ShowdownAward[] = [
    { run: 0, layer: 0, amount: won, winners: [winner], share: won, refund: false },
    ...(refund > 0 ? [{ run: 0, layer: 1, amount: refund, winners: [winner], share: refund, refund: true }] : []),
  ];
  return addLog({ ...game, players, settledBets, showdownAwards, tournamentFinishes, pending: players.map(() => false), turn: null, finished: true, winners: [winner], potSummary }, `${players[winner].name} 贏得 ${fmt(won)}${unit}`);
}

function showdown(game: Game, runs = 1): Game {
  if (game.finished) return game;
  let remainingDeck = game.deck;
  const boards: Card[][] = [];
  for (let run = 0; run < runs; run++) {
    const completed = completeBoard(remainingDeck, game.board);
    boards.push(completed.board);
    remainingDeck = completed.deck;
  }
  const completed = { board: boards[0], deck: remainingDeck };
  const allScores = boards.map(board => game.players.map(player => player.folded ? null : bestScore([...player.hole, ...board])));
  const scores = allScores[0];
  const layers = potsWithBigBlindAnte(game.players.map(player => player.totalBet), game.players.map(player => player.folded), game.bb, game.bigBlindAntePaid ?? 0);
  const awards = game.players.map(() => 0);
  const contestedAwards = game.players.map(() => 0);
  const settledBets = game.players.map(player => player.totalBet);
  const summaries: string[] = [];
  const showdownAwards: ShowdownAward[] = [];
  layers.forEach((layer, layerIndex) => {
    const eligible = layer.eligible.length ? layer.eligible : layer.contributors;
    allScores.forEach((boardScores, run) => {
      let winners = [eligible[0]];
      for (const index of eligible.slice(1)) {
        const comparison = compareScore(boardScores[index] ?? [-1], boardScores[winners[0]] ?? [-1]);
        if (comparison > 0) winners = [index]; else if (comparison === 0) winners.push(index);
      }
      const refund = layer.contributors.length === 1;
      winners.forEach(index => {
        const share = layer.amount / runs / winners.length;
        awards[index] += share;
        if (!refund) contestedAwards[index] += share;
      });
      showdownAwards.push({ run, layer: layerIndex, amount: layer.amount / runs, winners: [...winners], share: layer.amount / runs / winners.length, refund });
      summaries.push(`${runs > 1 ? `第 ${run + 1} 次 · ` : ""}${refund ? "退回未被跟注籌碼" : layerIndex === 0 ? "主池" : `邊池 ${layerIndex}`} ${fmt(layer.amount / runs)}${game.tournamentFinishes ? " 籌碼" : "BB"}：${winners.map(index => game.players[index].name).join("、")}`);
    });
  });
  const players = game.players.map((player, index) => ({
    ...player, stack: player.stack + awards[index], streetBet: 0, totalBet: 0,
    lastAction: awards[index] > 0 ? `+${fmt(awards[index])}${game.tournamentFinishes ? " 籌碼" : "BB"}` : player.lastAction,
  }));
  const winners = contestedAwards.map((amount, index) => amount > 0 ? index : -1).filter(index => index >= 0);
  const lead = winners.sort((a, b) => contestedAwards[b] - contestedAwards[a])[0];
  const leadHand = lead === undefined || runs > 1 ? "" : `以${HAND_LABEL[(scores[lead] ?? [0])[0]]}`;
  const message = lead === undefined ? "牌局結束" : `${players[lead].name}${leadHand}贏得 ${fmt(contestedAwards[lead])}${game.tournamentFinishes ? " 籌碼" : "BB"}${winners.length > 1 ? "（另有分池）" : ""}`;
  const tournamentFinishes = game.tournamentFinishes ? recordTournamentFinishes(game.tournamentFinishes, game.startingStacks, players.map(player => player.stack), game.handNo) : undefined;
  return addLog({ ...game, ...completed, runoutPending: false, runoutBoards: boards, players, settledBets, tournamentFinishes, street: "showdown", pending: players.map(() => false), turn: null, finished: true, winners, potSummary: summaries, showdownAwards }, message);
}

// Animation is a projection of settled awards and never changes chip balances.
function handResultCue(game:Game):"win"|"loss"|"split"|"complete"|"eliminated" {
  const split=!!game.showdownAwards?.some(award=>!award.refund && award.winners.length>1 && award.winners.includes(0));
  return resultCue(game.players[0].stack-game.startingStacks[0],split,!!game.tournamentFinishes && game.players[0].stack<=0) as "win"|"loss"|"split"|"complete"|"eliminated";
}
function publicMotionSnapshot(game: Game): MotionSnapshot {
  const publicSeat = ({folded,streetBet,totalBet,lastAction}: Pick<Seat,"folded"|"streetBet"|"totalBet"|"lastAction">) => {
    const betKind:import("./table-animation").BetKind=/ALL-IN|全押/.test(lastAction)?"allin":lastAction.startsWith("跟注")?"call":lastAction.startsWith("加注")?"raise":/^(SB|BB)/.test(lastAction)?"blind":"bet";
    return {folded,streetBet,totalBet,betKind};
  };
  return {
    tableId:game.tableId, handNo:game.handNo, actionId:game.actionId, button:game.button,
    street:game.street, boardCount:game.board.length, finished:game.finished,resultCue:game.finished?handResultCue(game):undefined,
    players:game.players.map(player=>({...publicSeat(player),holeCount:player.hole.length})),
    timeline:(game.timeline ?? []).map(frame=>({id:frame.id,actor:frame.actor,street:frame.street,
      boardCount:frame.board.length,players:frame.players.map(publicSeat)})),
    showdownAwards:game.showdownAwards?.map(award=>({...award,highlights:winningPresentation(game,award,game.runoutBoards?.[award.run]??game.board).map(({seat,holeIndices,boardIndices})=>({seat,holeIndices,boardIndices}))})),
  };
}

function settlementFlights(awards: ShowdownAward[] | undefined): SettlementFlight[] {
  return (awards ?? []).flatMap((award, order) => award.winners.map(seat => ({ seat, amount: award.share, refund: award.refund, layer: award.layer, run: award.run, order })));
}

// Presentation is deliberately transient: the game has already settled and remains authoritative.
type StandardCinematic = { game: Game; startBoard: Card[]; full?: boolean; leadIn?:MotionBatch[] };
// The settlement is already complete; this only decides whether to present its runouts.
function shouldSqueezeRunout(before: Game, after: Game) {
  return !before.finished && after.finished && before.tableId === after.tableId && before.handNo === after.handNo
    && !after.players[0].folded && after.street === "showdown" && before.board.length < 5
    && after.board.length === 5 && after.players.filter(p => !p.folded).length >= 2
    && after.players.some(p => !p.folded && p.allIn) && !!after.showdownAwards?.length;
}
function shouldShowHeroAllIn(before: Game, after: Game) {
  return !before.finished && after.finished && before.tableId === after.tableId && before.handNo === after.handNo
    && after.street === "showdown" && !after.players[0].folded && after.players[0].allIn
    && after.players.filter(player => !player.folded).length >= 2 && !!after.showdownAwards?.length;
}

function shouldPlayStandardCinematic(before: Game, after: Game) {
  const contenders = after.players.map((p, i) => !p.folded ? i : -1).filter(i => i >= 0);
  const bb = after.bigBlind ?? 1;
  return shouldSqueezeRunout(before, after)
    && (after.runoutBoards?.length ?? 1) === 1 && contenders.length >= 2
    && after.settledBets.reduce((sum, amount) => sum + amount, 0) >= 40 * bb;
}

// Revealing affects presentation only; the card and settlement are already fixed.
type RevealContext = { board: Card[]; players: { name: string; hole: Card[] }[]; dead?: Card[]; run?: number; runs?: number };
function ShowdownContext({ context }: { context: RevealContext }) {
  const { board, players, dead = [], run = 0, runs = 1 } = context;
  const holes = players.map(player => player.hole);
  const equities = useMemo(() => aofExposedEquity(holes, board, dead), [context]);
  const outs = useMemo(() => aofOuts(holes, board, dead), [context]);
  const scores = holes.map(hole => bestScore([...hole, ...board]));
  const heroComparison = scores.length ? compareScore(scores[0], scores.reduce((best, score) => compareScore(score, best) > 0 ? score : best)) : 0;
  const leaders = scores.filter(score => scores.length && compareScore(score, scores[0]) === 0).length;
  const heroOuts = outs[0];
  const formatCards = (cards: Card[]) => cards.map(card => `${RANK_LABEL[card.rank] ?? card.rank}${SUIT_GLYPH[card.suit]}`).join(" ");
  return <section className="peel-context" aria-label="攤牌資訊">
    <div className="peel-context-board"><b>{runs > 1 ? `第 ${run+1}/${runs} 次 · ` : ""}公共牌</b><span>{board.map((card,i) => <CardView key={i} card={card} mini />)}</span></div>
    <div className="peel-context-players" aria-label="已亮底牌及勝率">{players.map((player,i) => <div className="peel-context-player" key={i}><b>{player.name}</b><span>{player.hole.map((card,j) => <CardView key={j} card={card} mini />)}</span><strong>{(equities[i] * 100).toFixed(1)}%</strong></div>)}</div>
    <div className="peel-context-outs">{heroComparison < 0 && heroOuts ? <><b>你：反超 {heroOuts.win.length} 張 · 追平 {heroOuts.tie.length} 張</b>{(heroOuts.win.length > 0 || heroOuts.tie.length > 0) && <small>{heroOuts.win.length > 0 ? `反超 ${formatCards(heroOuts.win)}` : ""}{heroOuts.tie.length > 0 ? `　追平 ${formatCards(heroOuts.tie)}` : ""}</small>}</> : <b>{leaders > 1 ? "你目前並列領先" : "你目前領先"}</b>}</div>
    <small className="peel-context-note">勝率按已亮底牌及公開牌計算，包含平分；邊池資格不同，實際派彩可能有別。</small>
  </section>;
}
function RiverSqueeze({ card, context, audioKey, onReveal, onSkip }: { card: Card; context: RevealContext; audioKey:string; mini?: boolean; onReveal: () => void; onSkip: () => void }) {
  const [peels,setPeels]=useState<PeelRect[]>([]);
  const [active,setActive]=useState<PeelRect|null>(null);
  const canvas=useRef<HTMLCanvasElement>(null);
  const completed=useRef(false);
  const dragSerial=useRef(0);
  const audioOwner=`squeeze:${audioKey}:${context.run??0}`;
  useEffect(()=>()=>gameAudio.cancel(audioOwner),[audioOwner]);
  const pointer=useRef<{id:number;x:number;y:number;edge:PeelEdge;width:number;height:number}|null>(null);
  const finish=(skip=false)=>{
    if(completed.current)return;
    completed.current=true;
    pointer.current=null;
    if(skip)onSkip();else {
      gameAudio.play(audioKey,`river:${context.run??0}`,"river","normal","cinematic-result");
      gameAudio.haptic(audioKey,`river:${context.run??0}`,16);
      onReveal();
    }
  };
  useLayoutEffect(()=>{
    if(canvas.current)drawSqueezeCard(canvas.current,card.rank,RANK_LABEL[card.rank]??String(card.rank),SUIT_GLYPH[card.suit],card.suit==="h"||card.suit==="d",active?[...peels,active]:peels,active);
  },[card,peels,active]);
  if(typeof document==="undefined")return null;
  return createPortal(<div className="peel-overlay" role="dialog" aria-modal="true" aria-label="River 自由揭牌">
    <section className="peel-dialog">
      <header><span>RIVER SQUEEZE</span><h2>慢慢揭開河牌</h2><p>由牌邊或牌角向內拖動，可分幾次揭開 · 點按即可開牌</p></header>
      <ShowdownContext context={context}/>
      <div className="peel-card" role="button" aria-label="未完全揭開的河牌，點按揭牌" tabIndex={0}
        onKeyDown={event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();finish()}}}
        onPointerDown={event=>{
          if(pointer.current || completed.current)return;
          const bounds=event.currentTarget.getBoundingClientRect();
          dragSerial.current++;
          pointer.current={id:event.pointerId,x:event.clientX,y:event.clientY,edge:peelEdge((event.clientX-bounds.left)/bounds.width,(event.clientY-bounds.top)/bounds.height),width:bounds.width,height:bounds.height};
          event.currentTarget.setPointerCapture(event.pointerId);
        }} onPointerMove={event=>{
          const start=pointer.current;if(!start || start.id!==event.pointerId)return;
          const area=peelRect(start.edge,(event.clientX-start.x)/start.width,(event.clientY-start.y)/start.height);
          if(area)gameAudio.play(audioKey,`squeeze:${context.run??0}:${dragSerial.current}`,"squeeze","normal",audioOwner);
          setActive(area);
        }} onPointerUp={event=>{
          const start=pointer.current;if(!start || start.id!==event.pointerId)return;
          pointer.current=null;setActive(null);
          if(Math.hypot(event.clientX-start.x,event.clientY-start.y)<7){finish();return;}
          const rect=peelRect(start.edge,(event.clientX-start.x)/start.width,(event.clientY-start.y)/start.height);
          if(rect)setPeels(previous=>[...previous,rect]);
        }} onPointerCancel={event=>{if(pointer.current?.id===event.pointerId){pointer.current=null;setActive(null);}}}>
        <canvas ref={canvas} width={480} height={672} aria-hidden="true"/>
      </div>
      <div className="peel-actions"><button type="button" onClick={()=>finish()}>直接開牌</button><button type="button" onClick={()=>finish(true)}>跳過動畫 · 查看結果</button></div>
    </section>
  </div>,document.body);
}

function runoutStages(game: Game, startBoard: Card[]) {
  const boards = game.runoutBoards?.length ? game.runoutBoards : [game.board];
  const lengths = [startBoard.length, 3, 4, 5].filter((n, i, all) => n >= startBoard.length && all.indexOf(n) === i);
  return boards.flatMap((board, run) => lengths.map(count => ({ board, run, count })));
}

function winningPresentation(game:Game, award:ShowdownAward, board:Card[]) {
  if(award.refund || board.length!==5)return [];
  return award.winners.map(seat=>{
    const player=game.players[seat];
    const five=aofBestFive([...board,...player.hole]);
    const keys=new Set(five.map(cardKey));
    return {seat,amount:award.share,category:HAND_LABEL[bestScore(five)[0]],five,
      holeIndices:player.hole.flatMap((card,i)=>keys.has(cardKey(card))?[i]:[]),
      boardIndices:board.flatMap((card,i)=>keys.has(cardKey(card))?[i]:[])};
  });
}

function settledTableEmphasis(game:Game) {
  const awards=game.finished?(game.showdownAwards ?? []):[];
  const winning=awards.filter(award=>!award.refund && award.run===0).flatMap(award=>winningPresentation(game,award,game.board));
  const board=[...new Set(winning.flatMap(win=>win.boardIndices))];
  return {board,seats:game.players.map((_,seat)=>{
    const received=awards.filter(award=>award.winners.includes(seat));
    const won=received.filter(award=>!award.refund);
    const refunded=received.filter(award=>award.refund).reduce((sum,award)=>sum+award.share,0);
    return {winner:won.length>0,winningCards:winning.some(win=>win.seat===seat)?[...new Set(winning.filter(win=>win.seat===seat).flatMap(win=>win.holeIndices))]:undefined,
      award:[won.length?`+${fmt(won.reduce((sum,award)=>sum+award.share,0))}`:"",refunded?`退回 ${fmt(refunded)}`:""].filter(Boolean).join(" · ")};
  })};
}

function CinematicLeadIn({presentation,fast,onDone}:{presentation:StandardCinematic;fast:boolean;onDone:()=>void}) {
  const ref=useRef<HTMLElement>(null);
  const done=useRef(onDone);done.current=onDone;
  const game=presentation.game;
  useLayoutEffect(()=>{
    if(!ref.current)return;
    const controller=mountTableMotion(ref.current);
    const key=motionKey(game);
    const batches=presentation.leadIn ?? [];
    controller.enqueue(key,batches,fast?"fast":"normal");
    let cancelled=false;
    void controller.whenSettled(key,1600).then(()=>{if(!cancelled)done.current()});
    return ()=>{cancelled=true;controller.destroy()};
  },[presentation,fast]);
  return <section ref={ref} className="standard-cinema standard-lead-in" aria-label="全押收池">
    <header><span>ALL-IN</span><strong>全押 · 收集籌碼</strong><small data-motion-pot>底池 {fmt(game.settledBets.reduce((a,b)=>a+b,0))} {game.tournamentFinishes?"籌碼":"BB"}</small></header>
    <div className="standard-cinema-players">{game.players.map((p,i)=>!p.folded?<div className="standard-cinema-player" key={i} data-motion-seat={i}>
      <div><strong>{p.name}</strong><small>{tablePosition(game,i)}</small></div>
      <div className="standard-cinema-holes">{p.hole.map((card,j)=><CardView key={j} card={i===0?card:undefined} hidden={i!==0} mini/>)}</div>
      <span className="seat-bet">已投入 {fmt(game.settledBets[i]??0)}</span>
    </div>:null)}</div>
    <div className="standard-cinema-board">{[0,1,2,3,4].map(i=><CardView key={i} card={presentation.startBoard[i]}/>)}</div>
  </section>;
}

function StandardShowdown({ presentation, fast, instant = false, squeezeEnabled, onClose }: { presentation: StandardCinematic; fast: boolean; instant?: boolean; squeezeEnabled: boolean; onClose: () => void }) {
  const { game, startBoard } = presentation;
  const contenders = game.players.map((p, i) => !p.folded ? i : -1).filter(i => i >= 0);
  const boards = game.runoutBoards?.length ? game.runoutBoards : [game.board];
  const stages = runoutStages(game, startBoard);
  const full = presentation.full !== false;
  const awards = game.showdownAwards ?? [];
  const [reduceMotion,setReduceMotion]=useState(()=>typeof window!=="undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(()=>{
    const media=window.matchMedia("(prefers-reduced-motion: reduce)");
    const update=()=>setReduceMotion(media.matches);
    media.addEventListener("change",update);return ()=>media.removeEventListener("change",update);
  },[]);
  const [backgrounded,setBackgrounded]=useState(()=>typeof document!=="undefined" && document.hidden);
  useEffect(()=>{
    const sync=()=>setBackgrounded(document.hidden);
    document.addEventListener("visibilitychange",sync);return ()=>document.removeEventListener("visibilitychange",sync);
  },[]);
  const immediate=instant || reduceMotion;
  const presentationMode=immediate?"off":fast||!full?"fast":"normal";
  const [preludeDone,setPreludeDone]=useState(!presentation.leadIn?.length);
  const leading=!preludeDone && !immediate;
  useEffect(()=>{if(immediate)setPreludeDone(true)},[immediate]);
  const [step, setStep] = useState(0);
  const [revealed, setRevealed] = useState<number[]>([]);
  const [manualReveal, setManualReveal] = useState(squeezeEnabled);
  const result = step >= stages.length;
  const awardIndex = result ? Math.min(step - stages.length, awards.length - 1) : -1;
  const award = result ? awards[awardIndex] : undefined;
  const stage = result && award ? {board:boards[award.run] ?? game.board,run:award.run,count:5} : stages[Math.min(step, stages.length - 1)];
  const stageCount = result ? 5 : stage.count;
  const covered = manualReveal && !result && startBoard.length < 5 && stageCount === 5 && !revealed.includes(step);
  const count = covered ? stageCount - 1 : stageCount;
  const board = stage.board.slice(0, count);
  const holes = contenders.map(i => game.players[i].hole);
  // Only prior fully revealed boards are public blockers; never inspect future runouts.
  const dead = boards.slice(0, stage.run).flat().filter(card => !board.some(known => cardKey(known) === cardKey(card)));
  const equities = useMemo(() => result||leading?[]:aofExposedEquity(holes, board, dead), [game, stage.run, count, result, leading]);
  const heroOuts=useMemo(()=>!leading && !result && !covered && count===4 ? aofOuts(holes,board,dead)[contenders.indexOf(0)] : undefined,[game,stage.run,count,result,covered,leading]);
  const moment = useMemo(() => !leading && count >= 4 && !result && !covered ? aofMoment(holes, board, contenders.map(i => game.players[i].name)) : null, [game, stage.run, count, result, covered, leading]);
  const winning = award ? winningPresentation(game,award,board) : [];
  const winningBoard = new Set(winning.flatMap(item=>item.boardIndices));
  const remaining=awards.slice(Math.max(0,awardIndex+1)).reduce((sum,item)=>sum+item.amount,0);
  const lastAward = result && awardIndex >= awards.length - 1;
  const audioKey=motionKey(game);
  const cinemaOwner=`cinema:${audioKey}`;
  useEffect(()=>()=>{gameAudio.cancel(cinemaOwner);gameAudio.cancel("cinematic-result")},[cinemaOwner]);
  useEffect(()=>{
    if(leading || backgrounded)return;
    if(result && award){
      gameAudio.play(audioKey,`cinema-award:${awardIndex}`,award.refund?"refund":"award",presentationMode,cinemaOwner);
      if(lastAward)gameAudio.play(audioKey,"hand-result",handResultCue(game),presentationMode,cinemaOwner);
    }else if(!covered){
      const cue:Cue=count===5?"river":step===0?"showdown":"flip";
      const id=count===5?`river:${stage.run}`:`cinema-stage:${step}`;
      gameAudio.play(audioKey,id,cue,presentationMode,cinemaOwner);
    }else if(step===0)gameAudio.play(audioKey,"cinema-stage:0","showdown",presentationMode,cinemaOwner);
  },[audioKey,cinemaOwner,step,covered,leading,result,awardIndex,backgrounded,lastAward,count,stage.run,presentationMode]);

  useEffect(() => {
    if (backgrounded || leading || covered || lastAward) return;
    if (immediate) {
      const nextRiver=manualReveal && startBoard.length<5 ? stages.findIndex((item,i)=>i>step && item.count===5) : -1;
      setStep(nextRiver>=0?nextRiver:stages.length+Math.max(0,awards.length-1));
      return;
    }
    const base=result ? SHOWDOWN_TIMING.winner+SHOWDOWN_TIMING.award : count===0?SHOWDOWN_TIMING.hole:count===3?SHOWDOWN_TIMING.flop:count===4?SHOWDOWN_TIMING.turn:SHOWDOWN_TIMING.river;
    const timer = window.setTimeout(() => setStep(value => value + 1),motionDuration(base,presentationMode));
    return () => window.clearTimeout(timer);
  }, [step, backgrounded, leading, covered, lastAward, result, count, fast, full, immediate, manualReveal, stages.length, awards.length, startBoard.length]);
  const revealCard = () => setRevealed(values => values.includes(step) ? values : [...values, step]);
  if(leading)return <div className="standard-cinema-overlay" role="dialog" aria-modal="true" aria-label="全押攤牌準備">
    <CinematicLeadIn presentation={presentation} fast={fast||!full} onDone={()=>setPreludeDone(true)}/>
    <button className="cinema-lead-skip" onClick={onClose}>跳過動畫 · 查看結果</button>
  </div>;
  const awardName = award ? award.refund ? "退回未被跟注籌碼" : award.layer === 0 ? "主池" : `邊池 ${award.layer}` : "";
  return <div className="standard-cinema-overlay" role="dialog" aria-modal="true" aria-label={full ? "重要底池攤牌" : "All-in River 揭牌"}>
    <section style={{
      "--cinema-time":`${motionDuration(SHOWDOWN_TIMING.equity,presentationMode)}ms`,
      "--cinema-reveal-time":`${motionDuration(count===3?SHOWDOWN_TIMING.flop:count===4?SHOWDOWN_TIMING.turn:SHOWDOWN_TIMING.river,presentationMode)}ms`,
      "--cinema-hole-time":`${motionDuration(SHOWDOWN_TIMING.hole,presentationMode)}ms`,
      "--cinema-winner-time":`${motionDuration(SHOWDOWN_TIMING.winner,presentationMode)}ms`,
      "--cinema-award-time":`${motionDuration(SHOWDOWN_TIMING.award,presentationMode)}ms`,
    } as React.CSSProperties} className={`standard-cinema ${result ? "standard-cinema-result" : ""} ${immediate?"cinema-instant":""}`}>
      <header><span>ALL-IN SHOWDOWN{boards.length > 1 ? ` · 第 ${stage.run + 1} / ${boards.length} 次` : ""}</span><strong>{result ? "逐池結算" : covered ? "揭開 RIVER" : count === 0 ? "全押對決" : count === 3 ? "FLOP · 翻牌" : count === 4 ? "TURN · 轉牌" : "RIVER · 河牌"}</strong><small>{result?"原底池":"底池"} {fmt(game.settledBets.reduce((a,b) => a+b,0))} {game.tournamentFinishes ? "籌碼" : "BB"}</small></header>
      {full && moment && <div className="standard-cinema-moment" key={`${count}-${moment.title}`} role="status"><b>{moment.title}</b><span>{moment.detail}</span></div>}
      <div className="standard-cinema-board">{[0,1,2,3,4].map(i => covered && i === 4 ? <RiverSqueeze key={`river-${stage.run}`} audioKey={motionKey(game)} card={stage.board[4]} context={{board, players: contenders.map(i => ({name:game.players[i].name, hole:game.players[i].hole})), dead, run:stage.run, runs:boards.length}} onReveal={revealCard} onSkip={onClose} /> : <div key={`${i}-${i<count}`} className={i<count && i>=startBoard.length ? "standard-cinema-flip" : ""}><CardView card={board[i]} emphasis={winning.length?winningBoard.has(i)?"winning":"unused":undefined}/></div>)}</div>
      <div className="standard-cinema-players">{contenders.map((index, i) => {
        const win=winning.find(item=>item.seat===index);
        const leader=equities[i]===Math.max(...equities);
        return <div className={`standard-cinema-player ${win?"winner":""} ${!result && leader?"equity-leader":""}`} key={index}>
          <div><strong>{game.players[index].name}</strong><small>{tablePosition(game,index)}</small>{win && <b>{award!.winners.length>1?"平分":"勝出"} ✦</b>}</div>
          <div className={`standard-cinema-holes ${step===0 && !result?"cinema-hole-reveal":""}`}>{game.players[index].hole.map((card,j)=><CardView key={j} card={card} mini emphasis={win?win.holeIndices.includes(j)?"winning":"unused":undefined}/>)}</div>
          {!result && <div className="standard-cinema-equity" aria-label="整體攤牌權益"><i><span style={{width:`${equities[i]*100}%`}}/></i><b>{(equities[i]*100).toFixed(1)}%</b></div>}
          {win && <p className="cinema-winning-category">{win.category}{win.holeIndices.length===0?" · 公共牌":""}</p>}
          {award?.winners.includes(index) && <div className="standard-cinema-award" key={`${awardIndex}-${index}`}><i>●</i><i>●</i><i>●</i><strong>{award.refund?"退回":"收池"} +{fmt(award.share)}</strong></div>}
          {win && <div className="cinema-best-five" aria-label={game.players[index].name+" 最佳五張牌"}>{win.five.map(card=><CardView key={cardKey(card)} card={card} mini emphasis="winning"/>)}</div>}
        </div>;
      })}</div>

      {heroOuts?.behind && <p className="cinema-outs">你 · 反超 {heroOuts.win.length} 張 ／ 追平 {heroOuts.tie.length} 張</p>}
      {covered && <p className="standard-squeeze-hint" role="status">拖動或點按牌背揭開河牌</p>}
      {award && <div className="standard-pot-result" key={`pot-${awardIndex}`} role="status"><b>{boards.length>1?`第 ${award.run+1} 次 · `:""}{awardName} · {fmt(award.amount)}</b><span>派彩後待分配 {fmt(remaining)} · </span><span>{award.winners.map(index => game.players[index].name).join("、")} {award.refund ? "獲退回" : award.winners.length > 1 ? "平分" : "收池"} · 每人 {fmt(award.share)}</span></div>}
      <p>{result ? "依照實際主池、邊池及退回金額逐項顯示。" : "整體攤牌權益按已亮底牌及公開牌計算，包含平分；邊池資格不同，實際派彩可能有別。"}</p>
      <div className="standard-cinema-actions">{!result && <button type="button" className="standard-reveal-mode" onClick={() => setManualReveal(value => !value)}>{manualReveal ? "切換自動揭牌" : "切換觸控揭牌"}</button>}<button type="button" onClick={onClose}>{result ? "查看結果" : "跳過動畫"}</button></div>
    </section>
  </div>;
}

function AllInChoice({ game, onChoose }: { game: Game; onChoose: (runs: number) => void }) {
  const equity = useMemo(() => {
    const contenders = game.players.map((player, index) => !player.folded ? index : -1).filter(index => index >= 0);
    const known = [...game.board, ...contenders.flatMap(index => game.players[index].hole)];
    const deck = makeDeck(() => 0.5).filter(card => !known.some(item => cardKey(item) === cardKey(card)));
    const rng = seededRandom(game.handNo * 7919 + game.actionId * 101);
    const shares = game.players.map(() => 0);
    const trials = 400;
    for (let trial = 0; trial < trials; trial++) {
      const board = [...game.board, ...shuffle(deck, rng).slice(0, 5 - game.board.length)];
      const scores = contenders.map(index => bestScore([...game.players[index].hole, ...board]));
      let best = scores[0];
      for (const score of scores.slice(1)) if (compareScore(score, best) > 0) best = score;
      const winners = contenders.filter((_, index) => compareScore(scores[index], best) === 0);
      winners.forEach(index => { shares[index] += 1 / winners.length; });
    }
    return shares.map(value => value / trials * 100);
  }, [game]);
  const contenders = game.players.map((player, index) => !player.folded ? index : -1).filter(index => index >= 0);
  return <div className="review-overlay" role="dialog" aria-modal="true" aria-label="All-in 派牌選擇"><section className="review-modal runout-modal">
    <header className="review-header"><div><span>ALL-IN SHOWDOWN</span><h2>攤牌 · 揀派幾次</h2></div></header>
    <div className="runout-content"><p>下注已完成，剩餘玩家亮牌。勝率為 400 次隨機模擬嘅平均底池份額；和牌會分攤，實際邊池所得可能不同。</p>
      {contenders.map(index => <div className="runout-player" key={index}><b>{index ? `${game.players[index].name} · ${personality(index).name}` : "你"}</b><span>{game.players[index].hole.map(card => `${RANK_LABEL[card.rank] ?? card.rank}${SUIT_GLYPH[card.suit]}`).join(" ")}</span><strong>約 {equity[index].toFixed(1)}%</strong></div>)}
      <p>你提出次數；每位 AI 選擇最多接受幾次（每手可能不同），實際次數取共同接受的最低值。每次從同一副牌派出不同牌面，各主池及邊池平均分配。</p>
      <div className="runout-actions">{[1,2,3].map(count => <button key={count} onClick={() => onChoose(count)}>提議派 {count} 次</button>)}</div>
    </div></section></div>;
}

function advanceStreet(game: Game): Game {
  const actors = game.players.filter(canAct);
  if (actors.length <= 1) {
    const handTrackers = game.handTrackers.map((tracker, index) => ({ ...tracker, sawFlop: tracker.sawFlop || !game.players[index].folded }));
    if (game.allowRunouts && !game.players[0].folded && game.board.length < 5 && game.players.some(player => !player.folded && player.allIn)) {
      return { ...game, handTrackers, turn: null, runoutPending: true, message: "All-in 攤牌：選擇派牌次數" };
    }
    return showdown({ ...game, handTrackers });
  }
  if (game.street === "river") return showdown(game);
  const draw = game.street === "preflop" ? 3 : 1;
  const nextStreet: Street = game.street === "preflop" ? "flop" : game.street === "flop" ? "turn" : "river";
  const board = [...game.board, ...game.deck.slice(-draw)];
  const deck = game.deck.slice(0, -draw);
  const players = game.players.map(player => ({ ...player, streetBet: 0, lastAction: player.folded ? "棄牌" : player.allIn ? "ALL-IN" : "" }));
  const handTrackers = game.handTrackers.map((tracker, index) => ({ ...tracker, sawFlop: tracker.sawFlop || nextStreet === "flop" && !players[index].folded }));
  const pending = players.map(canAct);
  const turn = findNext(players, game.button, (_, index) => pending[index]);
  if (turn === null) return showdown({ ...game, players, board, deck, street: nextStreet, handTrackers });
  return addLog({ ...game, players, board, deck, street: nextStreet, currentBet: 0, minRaise: game.bigBlind ?? 1, pending, turn, handTrackers }, `${STREET_LABEL[nextStreet]} · ${players[turn].name} 行動`);
}

function finishAction(game: Game, actor: number): Game {
  const alive = game.players.map((player, index) => !player.folded ? index : -1).filter(index => index >= 0);
  if (alive.length === 1) return awardUncontested(game, alive[0]);
  const pending = game.pending.map((needed, index) => needed && canAct(game.players[index]));
  const next = { ...game, pending };
  if (forcedRunoutReady(next) || !pending.some(Boolean)) return advanceStreet(next);
  return { ...next, turn: findNext(game.players, actor, (_, index) => pending[index]) };
}

function act(game: Game, actor: number, action: "fold" | "checkcall" | "raise", raiseTo = 0, autoFold = false, allowUncalledAofShove = false): Game {
  if (game.finished || game.turn !== actor || !canAct(game.players[actor])) return game;
  if (action === "raise" && !mayRaise(game, actor, allowUncalledAofShove)) action = "checkcall";
  const players = game.players.map(player => ({ ...player }));
  const seat = players[actor];
  let pending = [...game.pending];
  let currentBet = game.currentBet;
  let minRaise = game.minRaise;
  let preflopRaises = game.preflopRaises;
  const handTrackers = game.handTrackers.map(tracker => ({ ...tracker }));
  const toCall = Math.max(0, currentBet - seat.streetBet);
  if (game.street === "preflop") handTrackers[actor] = trackPreflopAction(handTrackers[actor], action, toCall, game.preflopRaises);
  let line = "";
  if (action === "fold") {
    seat.folded = true; seat.lastAction = autoFold ? "範圍自動棄牌" : "棄牌"; pending[actor] = false; line = autoFold ? `${seat.name} 按起手牌範圍自動棄牌` : `${seat.name} 棄牌`;
  } else if (action === "checkcall") {
    const paid = Math.min(toCall, seat.stack);
    seat.stack -= paid; seat.streetBet += paid; seat.totalBet += paid; seat.allIn = seat.stack === 0; pending[actor] = false;
    seat.lastAction = paid === 0 ? "過牌" : seat.allIn ? `ALL-IN ${fmt(seat.streetBet)}` : `跟注 ${fmt(paid)}`;
    line = paid === 0 ? `${seat.name} 過牌` : `${seat.name}${seat.allIn ? "全押" : "跟注"} ${fmt(paid)}${game.tournamentFinishes ? " 籌碼" : "BB"}`;
  } else {
    const maxTo = seat.streetBet + seat.stack;
    const minimum = Math.min(maxTo, currentBet + minRaise);
    const target = raiseAmount(raiseTo, minimum, maxTo);
    const paid = target - seat.streetBet;
    const raiseSize = target - currentBet;
    seat.stack -= paid; seat.streetBet = target; seat.totalBet += paid; seat.allIn = seat.stack === 0;
    currentBet = target; if (raiseSize >= minRaise) minRaise = raiseSize;
    if (game.street === "preflop") preflopRaises += 1;
    pending = players.map((player, index) => index !== actor && canAct(player));
    seat.lastAction = `${seat.allIn ? "ALL-IN" : game.currentBet === 0 ? "下注" : "加注"} ${fmt(target)}`;
    line = `${seat.name}${seat.allIn ? "全押至" : game.currentBet === 0 ? "下注" : "加注至"} ${fmt(target)}${game.tournamentFinishes ? " 籌碼" : "BB"}`;
  }
  let allInBoard = game.allInBoard;
  let allInCap = game.allInCap;
  const activeAllIns = players.filter(player => !player.folded && player.allIn);
  if (activeAllIns.length && !players[0].folded) {
    if (allInBoard === null) allInBoard = [...game.board];
    if (allInBoard.length === game.board.length) allInCap = Math.max(allInCap, ...activeAllIns.map(player => player.totalBet));
  }
  return finishAction(addLog({ ...game, players, pending, currentBet, minRaise, preflopRaises, handTrackers, allInBoard, allInCap }, line, actor), actor);
}

function tournamentAllInCall(game: Game, actor: number, field?: MttField | null,
  rng: () => number = Math.random, bounty = false, onModel?: (label: string) => void): HeroAction | null {
  if (!game.tournamentFinishes || game.street !== "preflop" || game.finished || game.turn !== actor || game.board.length) return null;
  if (bounty || field?.bounty) {
    const decision = legacyTournamentAllInCall(game, actor, field, rng);
    if (decision) onModel?.("賞金賽 · 沿用原有全押策略");
    return decision;
  }
  const projection = projectTournamentCall(game.players, actor, game.currentBet, game.bb,
    game.bigBlindAntePaid ?? 0, field, game.mttSeatIds);
  const hole = game.players[actor]?.hole;
  if (!projection || hole?.length !== 2 || !hole.every(card => card && Number.isInteger(card.rank)
    && card.rank >= 2 && card.rank <= 14 && SUITS.includes(card.suit)) || cardKey(hole[0]) === cardKey(hole[1])) return null;
  const opponent = projection.opponent;
  const big = game.bigBlind ?? 1;
  if (!Number.isFinite(big) || big <= 0) return null;
  const range = shoveRangePercent(tablePosition(game, opponent), game.startingStacks[opponent] / big,
    Math.max(0, game.preflopRaises - 1), activeTableSize(game));
  const odds = outcomesVsShoveRange(hole, [], range, rng, field ? 80 : 240);
  const payouts = field ? mttPayoutShares() : payoutShares(game.players.length);
  const decision = evaluateTournamentCall(projection, payouts, odds, big, game.players[actor].stack + game.players[actor].streetBet);
  onModel?.(decision.model === "small-field-icm" ? "全場 9 人或以下 · ICM 獎金權益" : "大賽場錢圈壓力 · 近似估算");
  return decision.action;
}

// Bounty decisions retain the existing policy until bounty EV is modelled.
function legacyTournamentAllInCall(game: Game, actor: number, field?: MttField | null, rng: () => number = Math.random): HeroAction | null {
  if (!game.tournamentFinishes || game.street !== "preflop") return null;
  const alive = game.players.map((p, i) => !p.folded ? i : -1).filter(i => i >= 0);
  if (alive.length !== 2 || !alive.includes(actor)) return null;
  const opponent = alive.find(i => i !== actor)!;
  const player = game.players[actor];
  const call = game.currentBet - player.streetBet;
  if (!game.players[opponent].allIn || call <= 0 || call > player.stack) return null;
  const matched = player.totalBet + call;
  if (game.players.some(p => p.totalBet > matched + 1e-8)) return null;
  const ids = game.mttSeatIds;
  if (field && !ids) return null;
  const original = field ? [...field.stacks] : game.players.map(p => p.stack);
  const actorId = ids ? ids[actor] : actor;
  const opponentId = ids ? ids[opponent] : opponent;
  game.players.forEach((p, i) => { original[ids ? ids[i] : i] = p.stack; });
  const pot = potTotal(game);
  const fold = [...original], win = [...original], lose = [...original];
  fold[opponentId] += pot;
  win[actorId] += pot;
  lose[actorId] -= call;
  lose[opponentId] += pot + call;
  const payouts = field ? mttPayoutShares() : payoutShares(game.players.length);
  const paid = field ? MTT_PAID : payoutShares(game.players.length).length;
  const remaining = field ? mttRemaining(field) : game.players.filter(p => p.stack + p.totalBet > 0).length;
  const depth = (player.stack + player.streetBet) / (game.bigBlind ?? 1);
  const covers = (game.startingStacks[actor] ?? 0) >= (game.startingStacks[opponent] ?? 0);
  const adjustment = bubbleAdjustment(remaining, paid, depth, covers);
  const threshold = field && remaining > 9 ? Math.min(.95, call / (pot + call) + adjustment.riskPremium) : icmCallThreshold(fold, win, lose, payouts, actorId);
  if (threshold === null) return null;
  const opponentPosition = tablePosition(game, opponent);
  const opponentDepth = (game.startingStacks[opponent] ?? (game.players[opponent].totalBet + game.players[opponent].stack)) / (game.bigBlind ?? 1);
  const range = shoveRangePercent(opponentPosition, opponentDepth, Math.max(0, game.preflopRaises - 1), activeTableSize(game));
  const equity = equityVsShoveRange(player.hole, game.board, range, rng, field ? 80 : 240);
  return equity >= threshold ? "checkcall" : "fold";
}

function tournamentPreflopMove(game: Game, actor: number, rng: () => number, aggression: number, field?: MttField | null): Game {
  const seat = game.players[actor];
  const big = game.bigBlind ?? 1;
  const toCall = Math.max(0, game.currentBet - seat.streetBet);
  const depth = (seat.stack + seat.streetBet) / big;
  const limpers = game.players.filter((p, i) => i !== actor && /跟注/.test(p.lastAction)).length;
  const remaining = field ? mttRemaining(field) : game.players.filter(p => p.stack + p.totalBet > 0).length;
  const paid = field ? MTT_PAID : payoutShares(game.players.length).length;
  const opponents = game.players.filter((p, i) => i !== actor && !p.folded);
  const covers = opponents.length > 0 && opponents.every(p => (game.startingStacks[actor] ?? 0) >= (game.startingStacks[p.id] ?? 0));
  const adjustment = bubbleAdjustment(remaining, paid, depth, covers);
  const action = tournamentPreflopAction(seat.hole, tablePosition(game, actor), depth, activeTableSize(game), game.preflopRaises, toCall / big, limpers, aggression + adjustment.aggression, rng);
  if (action === "fold") return act(game, actor, toCall ? "fold" : "checkcall");
  if (action === "checkcall") return act(game, actor, "checkcall");
  const maxTo = seat.stack + seat.streetBet;
  if (maxTo <= game.currentBet) return act(game, actor, "checkcall");
  const target = action === "jam" ? maxTo : game.preflopRaises ? game.currentBet * 3 : (2.2 + limpers) * big;
  return act(game, actor, "raise", Math.min(maxTo, target));
}

function mttAiMove(hand: Game, actor: number, field: MttField, rng: () => number, difficulty: Difficulty): Game {
  const seat = hand.players[actor];
  const toCall = Math.max(0, hand.currentBet - seat.streetBet);
  const big = hand.bigBlind ?? 1;
  const depth = (seat.stack + seat.streetBet) / big;
  const pressure = mttRemaining(field) > MTT_PAID && mttRemaining(field) <= MTT_PAID + 7;
  const maxTo = seat.stack + seat.streetBet;
  const icmAction = tournamentAllInCall(hand, actor, field, rng);
  if (icmAction) return act(hand, actor, icmAction);
  if (hand.street === "preflop") {
    const style = ((Number(seat.name.slice(3)) * 17 || actor * 11) % 7 - 3) * .012;
    return tournamentPreflopMove(hand, actor, rng, style, field);
  }
  const pot = potTotal(hand);
  const call = callPots(hand.players, actor, hand.currentBet, hand.bb, hand.bigBlindAntePaid ?? 0);
  const { equity, callEquity } = estimateDecisionEquity(hand, actor, difficulty === "casual" ? 6 : difficulty === "pro" ? 16 : 10, rng, call.contests);
  const riskPremium = pressure && depth > 10 ? .055 : 0;
  if (call.cost > .5 * big && callEquity + .025 < call.odds + riskPremium) return act(hand, actor, "fold");
  const opponents = hand.players.filter((player, index) => index !== actor && !player.folded).length;
  const value = equity > (opponents > 1 ? .49 : .58) + riskPremium;
  const bluff = !pressure && opponents === 1 && hasNutBlocker(seat, hand.board) && rng() < .09;
  if (maxTo > hand.currentBet && (value && rng() < .62 || bluff)) {
    const size = boardWetness(hand.board) > .55 ? .72 : .42;
    const target = toCall ? hand.currentBet + Math.max(hand.minRaise, pot * size) : seat.streetBet + Math.max(big, pot * size);
    return act(hand, actor, "raise", Math.min(maxTo, target));
  }
  return act(hand, actor, "checkcall");
}

function simulateMttTable(field: MttField, table: number, speed: TournamentSpeed, now = Date.now(), difficulty: Difficulty = "hard"): Game | null {
  const ids = field.tables[table];
  if (ids.length < 2) return null;
  const handNo = (field.tableHands?.[table] ?? 0) + 1;
  const rng = seededRandom((handNo * 2654435761 + ids.reduce((sum, id) => sum * 31 + id, 7)) >>> 0);
  const level = mttLevel(field, speed, now);
  const blinds = TOURNAMENT_BLINDS[level];
  const stacks = ids.map(id => field.stacks[id]);
  const oldDealer = field.buttons?.[table];
  const button = oldDealer === undefined ? handNo % ids.length : Math.max(0, ids.indexOf(oldDealer));
  let hand = newHand(stacks, button, handNo, rng, stacks.map(() => MAX_REBUYS), `mtt-background-${table}`, 0, blinds.small, blinds.big, level >= 2 ? blinds.big : 0, []);
  hand = { ...hand, mttSeatIds: ids, players: hand.players.map((player, seat) => ({ ...player, name: `AI ${ids[seat]}` })) };
  let actions = 0;
  while (!hand.finished && hand.turn !== null && actions++ < 350) {
    hand = mttAiMove(hand, hand.turn, field, rng, difficulty);
  }
  if (!hand.finished) throw new Error("MTT background hand did not finish");
  return hand;
}

function mttHighlight(field: MttField, table: number, hand: Game, now: number): MttHighlight | null {
  const ids = field.tables[table];
  const busts = ids.filter((id, seat) => field.stacks[id] > 0 && hand.players[seat].stack <= 0);
  const pot = hand.settledBets.reduce((sum, value) => sum + value, 0);
  const label = busts.length && mttRemaining(field) <= MTT_PAID + 6 ? "錢圈關鍵淘汰" : busts.length ? "玩家出局" : field.tables.length === 1 ? "決賽桌" : pot >= Math.max(35, (hand.bigBlind ?? 1) * 25) ? "大底池" : "";
  if (!label) return null;
  return { id: `${table}-${hand.handNo}-${now}`, table: table + 1, handNo: hand.handNo, at: now, label,
    ids, starting: hand.startingStacks, ending: hand.players.map(player => player.stack),
    holes: hand.players.map(player => player.hole), board: hand.board,
    actions: hand.timeline.map(frame => `${STREET_LABEL[frame.street]} · ${frame.action}`).slice(-75),
    winners: hand.winners.map(seat => ids[seat]), potSummary: hand.potSummary, busts };
}

function withMttHighlights(field: MttField, highlights: Array<MttHighlight | null>): MttField {
  const added = highlights.filter((record): record is MttHighlight => !!record);
  return added.length ? { ...field, highlights: [...added.reverse(), ...(field.highlights ?? [])].slice(0, 40) } : field;
}

function mttHandForHand(field: MttField) {
  const remaining = mttRemaining(field);
  return remaining > MTT_PAID && remaining <= MTT_PAID + 8 || remaining === 9;
}

function withMttBounties(field: MttField, games: Array<Game | null>, tables: number[][]): MttField {
  if (!field.bounty) return field;
  const known = new Set(field.bounty.events.map(event => event.id));
  const events = games.flatMap((hand, table) => hand ? bountyEvents(hand, field.bounty!.sessionId, `table-${table}-hand-${hand.handNo}`, tables[table], field.bounty!.cents) : [])
    .filter(event => !known.has(event.id) && !!known.add(event.id));
  return events.length ? { ...field, bounty: { ...field.bounty, events: [...field.bounty.events, ...events] } } : field;
}

function advanceMttBackground(field: MttField, speed: TournamentSpeed, now = Date.now(), difficulty: Difficulty = "hard"): MttField {
  const ticked = mttClockTick(field, now, true);
  if (mttHandForHand(ticked)) return ticked;
  const eligible = ticked.tables.map((table, index) => index > 0 && table.length > 1 ? index : -1).filter(index => index > 0);
  const cursor = (ticked.backgroundCursor ?? 0) % Math.max(1, eligible.length);
  const selected = new Set(Array.from({ length: Math.min(4, eligible.length) }, (_, offset) => eligible[(cursor + offset) % eligible.length]));
  const games = ticked.tables.map((_, table) => selected.has(table) ? simulateMttTable(ticked, table, speed, now, difficulty) : null);
  const outcomes = games.flatMap((hand, table) => hand ? [{ table, ids: ticked.tables[table], stacks: hand.players.map(player => player.stack) }] : []);
  const settled = outcomes.length ? completeMttBatch(ticked, outcomes, ticked.handNo) : ticked;
  return withMttBounties(withMttHighlights({ ...settled, backgroundCursor: cursor + selected.size }, games.map((hand, table) => hand && mttHighlight(ticked, table, hand, now))), games, ticked.tables);
}

function advanceMttField(field: MttField, speed: TournamentSpeed, heroHand?: Game, difficulty: Difficulty = "hard"): MttField {
  const now = Date.now();
  const ticked = mttClockTick(field, now, false);
  if (heroHand && !mttHandForHand(field)) {
    const settled = completeMttBatch(ticked, [{ table: 0, ids: ticked.tables[0], stacks: heroHand.players.map(player => player.stack) }]);
    return rebalanceMttField(withMttBounties(settled, [heroHand], ticked.tables));
  }
  const games = ticked.tables.map((_, table) => heroHand && table === 0 ? null : simulateMttTable(ticked, table, speed, now, difficulty));
  const outcomes = ticked.tables.map((ids, table) => ({ ids, stacks: heroHand && table === 0 ? heroHand.players.map(player => player.stack) : games[table]?.players.map(player => player.stack) ?? ids.map(id => ticked.stacks[id]) }));
  const settled = completeMttRound(ticked, outcomes);
  return withMttBounties(withMttHighlights(settled, games.map((hand, table) => hand && mttHighlight(ticked, table, hand, now))), games.map((hand, table) => table === 0 && heroHand ? heroHand : hand), ticked.tables);
}

function allInEvDelta(game: Game) {
  const actualDelta = game.players[0].stack - game.startingStacks[0];
  if (game.allInBoard === null || game.players[0].folded || !game.settledBets.length || game.allInCap <= 0 || game.board.length < 5) {
    return { actualDelta, adjustedDelta: actualDelta, hadAllIn: false };
  }
  const capped = game.settledBets.map((amount, index) => Math.min(amount - (index === game.bb ? game.bigBlindAntePaid ?? 0 : 0), game.allInCap) + (index === game.bb ? game.bigBlindAntePaid ?? 0 : 0));
  const allLayers = potsWithBigBlindAnte(capped, game.players.map(player => player.folded), game.bb, game.bigBlindAntePaid ?? 0);
  const layers = allLayers
    .filter(layer => layer.eligible.includes(0) && layer.eligible.length > 1);
  if (!layers.length) return { actualDelta, adjustedDelta: actualDelta, hadAllIn: false };

  const heroPayout = (board: Card[]) => {
    const scores = game.players.map(player => player.folded ? null : bestScore([...player.hole, ...board]));
    return layers.reduce((total, layer) => {
      let winners = [layer.eligible[0]];
      for (const index of layer.eligible.slice(1)) {
        const comparison = compareScore(scores[index] ?? [-1], scores[winners[0]] ?? [-1]);
        if (comparison > 0) winners = [index]; else if (comparison === 0) winners.push(index);
      }
      return total + (winners.includes(0) ? layer.amount / winners.length : 0);
    }, 0);
  };

  // Each run receives an equal share of each pot; compare the estimate with
  // the actual average across all boards, not just the first run.
  const boards = game.runoutBoards?.length ? game.runoutBoards : [game.board];
  const actualPayout = boards.reduce((sum, board) => sum + heroPayout(board), 0) / boards.length;
  const missing = 5 - game.allInBoard.length;
  let expectedPayout = actualPayout;
  if (missing > 0) {
    const known = [
      ...game.allInBoard,
      ...game.players.filter(player => !player.folded).flatMap(player => player.hole),
    ];
    const rng = seededRandom(game.handNo * 7919 + game.allInCap * 100 + game.players.length * 97);
    const available = makeDeck(rng).filter(card => !known.some(seen => cardKey(seen) === cardKey(card)));
    const trials = 720;
    let payoutTotal = 0;
    for (let trial = 0; trial < trials; trial++) {
      const runout = shuffle(available, rng).slice(0, missing);
      payoutTotal += heroPayout([...game.allInBoard, ...runout]);
    }
    expectedPayout = payoutTotal / trials;
  }
  return { actualDelta, adjustedDelta: actualDelta + expectedPayout - actualPayout, hadAllIn: true };
}

function estimateDecisionEquity(game: Game, actor: number, trials: number, rng: () => number, contests: Contest[] = [], range?: { opponents: RangeOpponent[]; pro: boolean }) {
  const seat = game.players[actor];
  const opponents = game.players.flatMap((player, index) => index !== actor && !player.folded ? [index] : []);
  const known = [...seat.hole, ...game.board];
  const available = makeDeck(rng).filter(card => !known.some(seen => cardKey(seen) === cardKey(card)));
  const weighted = range && weightedOpponentSampler(range.opponents, available, activeTableSize(game), range.pro, rng);
  if (weighted) trials = weighted.trials;
  const amount = contests.reduce((sum, layer) => sum + layer.amount, 0);
  let points = 0;
  let contestedPoints = 0;
  for (let trial = 0; trial < trials; trial++) {
    const draw = weighted?.sample();
    const cursor = draw ? 0 : opponents.length * 2;
    const sample = draw && game.board.length === 5 ? []
      : shuffle(draw ? available.filter(card => !draw.used.has(card)) : available, rng);
    const board = [...game.board, ...sample.slice(cursor, cursor + 5 - game.board.length)];
    const ourScore = bestScore([...seat.hole, ...board]);
    const comparisons = Array<number>(game.players.length).fill(0);
    opponents.forEach((index, offset) => {
      const hole = draw?.hands.get(index) ?? sample.slice(offset * 2, offset * 2 + 2);
      comparisons[index] = compareScore(ourScore, bestScore([...hole, ...board]));
    });
    points += equityShare(comparisons, opponents);
    contestedPoints += contestedAward(comparisons, contests);
  }
  const equity = points / trials;
  return { equity, callEquity: amount ? contestedPoints / (amount * trials) : equity };
}

function estimateEquity(game: Game, actor: number, trials = 42, rng: () => number = Math.random) {
  return estimateDecisionEquity(game, actor, trials, rng).equity;
}

function positionBonus(game: Game, actor: number) {
  if (actor === game.button) return 0.18;
  if (actor === game.sb) return 0.11;
  if (actor === game.bb) return 0.07;
  const live = game.players.filter(player => !player.folded).length;
  let cursor = game.bb;
  for (let step = 1; step <= game.players.length; step++) {
    cursor = (cursor + 1) % game.players.length;
    if (game.players[cursor].folded) continue;
    if (cursor === actor) return 0.03 + (step / Math.max(2, live)) * 0.11;
  }
  return 0.03;
}

function tablePosition(game: Game, actor: number) {
  return getTablePosition(game.players.map(player => player.lastAction !== "OUT"), game.button, actor);
}

function activeTableSize(game: Game) {
  return game.players.filter(player => player.lastAction !== "OUT").length;
}

function displayPosition(game: Game, actor: number) {
  if (activeTableSize(game) === 2 && actor === game.button) return "BTN/SB";
  return tablePosition(game, actor);
}

function coachGrade(score: number): CoachGrade {
  if (score >= 90) return "最佳";
  if (score >= 72) return "合理";
  if (score >= 48) return "可疑";
  return "失誤";
}

function suggestedRaiseTarget(game: Game) {
  const seat = game.players[0];
  const pot = potTotal(game);
  const maxTo = seat.streetBet + seat.stack;
  if (game.street === "preflop") {
    if (game.preflopRaises === 0) return Math.min(maxTo, 2.5);
    if (game.preflopRaises === 1) return Math.min(maxTo, game.currentBet * (tablePosition(game, 0) === "SB" || tablePosition(game, 0) === "BB" ? 3.8 : 3.15));
    return Math.min(maxTo, game.currentBet * 2.35);
  }
  const wetness = boardWetness(game.board);
  const fraction = wetness < .34 ? .33 : wetness > .64 ? .78 : .55;
  return chip(Math.min(maxTo, game.currentBet + Math.max(game.minRaise, pot * fraction)));
}

function preflopActionQuality(game: Game, action: HeroAction) {
  const seat = game.players[0];
  const toCall = Math.max(0, game.currentBet - seat.streetBet);
  const position = tablePosition(game, 0);
  const limpers = game.players.filter((player, index) => index !== 0 && /跟注/.test(player.lastAction)).length;
  const advice = getPreflopAdvice(seat.hole, position, game.preflopRaises, toCall, limpers, activeTableSize(game));
  const recommended: HeroAction = advice.action === "fold" ? "fold" : advice.action === "call" || advice.action === "check" ? "checkcall" : "raise";
  if (action === recommended) return { quality: 100, advice };
  if (recommended === "raise" && action === "checkcall") return { quality: advice.score >= .84 ? 55 : 76, advice };
  if (recommended === "checkcall" && action === "fold") return { quality: 58, advice };
  if (recommended === "fold" && action === "checkcall") return { quality: advice.mixedBluff ? 66 : 30, advice };
  if (recommended === "fold" && action === "raise") return { quality: advice.mixedBluff ? 75 : 24, advice };
  if (recommended === "checkcall" && action === "raise") return { quality: 64, advice };
  return { quality: 42, advice };
}

function estimateActionEvs(game: Game, requestedTarget = 0): ActionEv[] {
  const seat = game.players[0];
  const pot = potTotal(game);
  const toCall = Math.max(0, game.currentBet - seat.streetBet);
  const target = requestedTarget > game.currentBet ? Math.min(seat.streetBet + seat.stack, requestedTarget) : suggestedRaiseTarget(game);
  const labels: Record<HeroAction, string> = { fold: "Fold", checkcall: toCall > 0 ? "Call" : "Check", raise: game.currentBet > 0 ? "Raise" : "Bet" };
  const sizes: Record<HeroAction, string> = { fold: "", checkcall: toCall > 0 ? `${fmt(Math.min(toCall, seat.stack))}BB` : "", raise: `${fmt(target)}BB` };
  let raw: Record<HeroAction, number>;
  let confidence: ActionEv["confidence"] = "高";

  if (game.street === "preflop") {
    const qualities = {
      fold: preflopActionQuality(game, "fold").quality,
      checkcall: preflopActionQuality(game, "checkcall").quality,
      raise: preflopActionQuality(game, "raise").quality,
    };
    const advice = preflopActionQuality(game, "fold").advice;
    const recommended: HeroAction = advice.action === "fold" ? "fold" : advice.action === "call" || advice.action === "check" ? "checkcall" : "raise";
    const weight = Math.max(.5, Math.min(10, toCall + pot * .34));
    const bestBase = recommended === "fold" ? 0 : Math.max(.08, weight * (.24 + Math.max(0, advice.score - .45) * .82));
    raw = {
      fold: 0,
      checkcall: bestBase - (100 - qualities.checkcall) / 100 * weight,
      raise: bestBase - (100 - qualities.raise) / 100 * weight,
    };
    if (recommended === "fold") raw.fold = 0;
    else if (recommended === "checkcall") raw.checkcall = bestBase;
    else raw.raise = bestBase;
  } else {
    const opponents = game.players.filter((player, index) => index !== 0 && !player.folded).length;
    const equity = estimateEquity(game, 0, opponents > 1 ? 120 : 180);
    const blocker = hasNutBlocker(seat, game.board);
    const wetness = boardWetness(game.board);
    const risk = Math.max(toCall, Math.min(seat.stack, Math.max(0, target - seat.streetBet)));
    const extraOpponentCall = Math.max(0, target - game.currentBet);
    const calledPot = pot + risk + extraOpponentCall;
    const continueEv = toCall > 0 ? equity * (pot + toCall) - toCall : equity * pot * (game.street === "river" ? 1 : .82);
    const pressure = Math.min(.7, risk / Math.max(1, pot));
    const foldEquity = Math.max(.05, Math.min(.52, .13 + pressure * .24 + (blocker ? .08 : 0) - wetness * .05 - Math.max(0, opponents - 1) * .055));
    const showdownEv = equity * calledPot - risk;
    const raiseEv = foldEquity * pot + (1 - foldEquity) * showdownEv;
    raw = { fold: 0, checkcall: continueEv, raise: raiseEv };
    confidence = opponents > 1 ? "低" : game.street === "river" ? "中" : "中";
  }

  const bestEv = Math.max(raw.fold, raw.checkcall, raw.raise);
  return (["fold", "checkcall", "raise"] as HeroAction[]).map(action => ({
    action,
    label: labels[action],
    ev: Math.round(raw[action] * 100) / 100,
    loss: Math.round(Math.max(0, bestEv - raw[action]) * 100) / 100,
    best: Math.abs(raw[action] - bestEv) < .005,
    size: sizes[action],
    confidence,
  }));
}

function rateHeroDecision(game: Game, action: HeroAction, _target = 0): CoachReview {
  const toCall = Math.max(0, game.currentBet - game.players[0].streetBet);
  const label = action === "fold" ? "棄牌" : action === "raise" ? "加注" : toCall > 0 ? "跟注" : "過牌";
  return { id: `${game.tableId}-${game.handNo}-${game.actionId}-${action}`, grade: "合理", score: 0, title: `${STREET_LABEL[game.street]} · ${label}`, detail: `你選擇${label}。`, evLoss: 0, street: game.street, actionId: game.actionId, action, position: tablePosition(game, 0) };
}

function boardWetness(board: Card[]) {
  if (board.length < 3) return 0;
  const suitCounts = SUITS.map(suit => board.filter(card => card.suit === suit).length);
  const ranks = [...new Set(board.map(card => card.rank))].sort((a, b) => a - b);
  if (ranks.includes(14)) ranks.unshift(1);
  let connected = 0;
  for (let index = 1; index < ranks.length; index++) if (ranks[index] - ranks[index - 1] <= 2) connected += 1;
  const paired = board.length - new Set(board.map(card => card.rank)).size;
  return Math.max(0, Math.min(1, (Math.max(...suitCounts) - 1) * 0.24 + connected * 0.14 - paired * 0.08));
}

function hasNutBlocker(seat: Seat, board: Card[]) {
  if (!board.length) return false;
  const dominantSuit = [...SUITS].sort((a, b) => board.filter(card => card.suit === b).length - board.filter(card => card.suit === a).length)[0];
  return board.filter(card => card.suit === dominantSuit).length >= 2 && seat.hole.some(card => card.rank === 14 && card.suit === dominantSuit);
}

function buildGtoHint(game: Game): GtoHint {
  const seat = game.players[0];
  const pot = potTotal(game);
  const toCall = Math.max(0, game.currentBet - seat.streetBet);
  const maxTo = seat.streetBet + seat.stack;
  const canRaise = mayRaise(game, 0);

  if (game.street === "preflop") {
    const position = tablePosition(game, 0);
    const limpers = game.players.filter((player, index) => index !== 0 && /跟注/.test(player.lastAction)).length;
    const advice = getPreflopAdvice(seat.hole, position, game.preflopRaises, toCall, limpers, activeTableSize(game));
    if (!canRaise && ["raise", "threeBet", "fourBet", "jam"].includes(advice.action)) return {
      handNo: game.handNo, actionId: game.actionId, action: toCall > 0 ? "跟注或棄牌" : "過牌", size: "",
      title: `${position} · ${advice.hand} · 翻牌前參考`,
      detail: "目前不能加注；請按可用行動、底池賠率及對手範圍自行決定。原本策略建議僅供參考。",
      metrics: [`位置 ${position}`, `起手牌 ${advice.hand}`], evs: [],
    };
    const callers = game.players.filter((player, index) => index !== 0 && !player.folded && player.streetBet === game.currentBet).length;
    let size = "";
    if (advice.action === "raise") size = `建議至 ${fmt(Math.min(maxTo, (2.5 + limpers) * (game.bigBlind ?? 1)))} ${game.tournamentFinishes ? "籌碼" : "BB"}`;
    else if (advice.action === "threeBet") size = `建議至 ${fmt(Math.min(maxTo, game.currentBet * (position === "SB" || position === "BB" ? 3.8 : 3.15) + callers * (game.bigBlind ?? 1)))} ${game.tournamentFinishes ? "籌碼" : "BB"}`;
    else if (advice.action === "fourBet") size = `建議至 ${fmt(Math.min(maxTo, game.currentBet * 2.35))} BB`;
    else if (advice.action === "jam") size = `全押 ${fmt(maxTo)} BB`;
    else if (advice.action === "call") size = `跟注 ${fmt(Math.min(toCall, seat.stack))} BB`;
    return {
      handNo: game.handNo, actionId: game.actionId, action: advice.label, size,
      title: `${position} · ${advice.hand} · 翻牌前主策略`,
      detail: `${advice.reason}。${advice.mixedBluff ? "呢類牌屬混合頻率組合，實戰可以按對手傾向調整。" : "現時建議採用主要頻率行動。"}`,
      metrics: [`位置 ${position}`, `起手牌 ${advice.hand}`, `Open range ${advice.openPercent}%`],
      evs: [],
    };
  }

  const equity = estimateEquity(game, 0, 180);
  const potOdds = toCall / Math.max(0.01, pot + toCall);
  const blocker = hasNutBlocker(seat, game.board);
  const wetness = boardWetness(game.board);
  const opponentStacks = game.players.filter((player, index) => index !== 0 && !player.folded).map(player => player.stack);
  const effectiveStack = Math.min(seat.stack, ...(opponentStacks.length ? opponentStacks : [seat.stack]));
  const spr = effectiveStack / Math.max(1, pot);
  let action = "過牌";
  let size = "";
  let detail = "保留較弱 range，避免過度下注。";

  if (toCall > 0) {
    if (equity + (blocker ? 0.025 : 0) < potOdds - 0.02) {
      action = "棄牌";
      detail = "估算勝率低於所需 pot odds，繼續會令長期 EV 受損。";
    } else if (canRaise && equity > Math.max(0.56, 0.67 - game.players.filter(player => !player.folded).length * 0.025)) {
      const fraction = wetness > 0.6 ? 0.78 : 0.55;
      const target = Math.min(maxTo, game.currentBet + Math.max(game.minRaise, pot * fraction));
      action = "加注";
      size = `建議至 ${fmt(chip(target))} BB`;
      detail = wetness > 0.6 ? "濕潤牌面需要較大尺度收取聽牌價值。" : "牌力及 range 優勢足以作價值加注。";
    } else {
      action = "跟注";
      size = `跟注 ${fmt(Math.min(toCall, seat.stack))} BB`;
      detail = blocker ? "勝率足夠，加上關鍵 blocker，適合保留對手 bluff。" : "估算勝率達到繼續門檻，但未需要擴大底池。";
    }
  } else if (canRaise && equity > 0.54) {
    const fraction = wetness < 0.34 ? 0.33 : wetness > 0.64 ? 0.75 : 0.55;
    action = "下注";
    size = `建議 ${fmt(chip(Math.min(seat.stack, Math.max(1, pot * fraction))))} BB（${Math.round(fraction * 100)}% 池）`;
    detail = wetness < 0.34 ? "乾燥牌面適合細尺度、高頻率下注。" : wetness > 0.64 ? "牌面連接度高，使用較大尺度保護及取值。" : "中等尺度可以兼顧價值與 bluff range。";
  } else if (blocker && equity < 0.34) {
    action = "過牌為主";
    size = "可混合約 25% 頻率、33% 池 bluff";
    detail = "持有關鍵 blocker，可以將少量組合加入 bluff，但主策略仍然係過牌。";
  }

  return {
    handNo: game.handNo, actionId: game.actionId, action, size,
    title: `${STREET_LABEL[game.street]} · GTO 參考線`, detail,
    metrics: [`Equity ${Math.round(equity * 100)}%`, `Pot odds ${Math.round(potOdds * 100)}%`, `SPR ${spr.toFixed(1)}`, `牌面濕度 ${Math.round(wetness * 100)}%${blocker ? " · Blocker" : ""}`],
    evs: [],
  };
}

const AI_PERSONALITIES = [
  { name: "阿火", style: "激進進取", aggression: 0.12, caution: -0.06 },
  { name: "阿石", style: "耐心保守", aggression: -0.08, caution: 0.08 },
  { name: "阿浪", style: "喜歡跟注", aggression: 0.02, caution: -0.1 },
  { name: "阿鋒", style: "伺機施壓", aggression: 0.07, caution: 0.02 },
  { name: "阿明", style: "穩健觀察", aggression: -0.02, caution: 0.03 },
  { name: "阿豹", style: "大膽偷池", aggression: 0.1, caution: -0.02 },
  { name: "阿靜", style: "謹慎防守", aggression: -0.06, caution: 0.06 },
];
function personality(actor: number) { return AI_PERSONALITIES[(actor - 1) % AI_PERSONALITIES.length]; }

function aiMove(game: Game, actor: number, difficulty: Difficulty, field?: MttField | null, decisionRng: () => number = Math.random, equityRng = decisionRng, onPostflop?: (decision: PostflopDecision) => void, bounty = false, onTournamentModel?: (label: string) => void): Game {
  const icmAction = tournamentAllInCall(game, actor, field, equityRng, bounty, onTournamentModel);
  if (icmAction) return act(game, actor, icmAction);
  if (game.tournamentFinishes && game.street === "preflop") return tournamentPreflopMove(game, actor, decisionRng, personality(actor).aggression, field);
  const seat = game.players[actor];
  const pot = potTotal(game);
  const toCall = Math.max(0, game.currentBet - seat.streetBet);
  const maxTo = seat.streetBet + seat.stack;
  const canRaise = mayRaise(game, actor);
  const opponents = game.players.filter((player, index) => index !== actor && !player.folded).length;
  const random = decisionRng();
  const character = personality(actor);

  if (game.street === "preflop") {
    const position = tablePosition(game, actor);
    const limpers = game.players.filter((player, index) => index !== actor && /跟注/.test(player.lastAction)).length;
    const advice = getPreflopAdvice(seat.hole, position, game.preflopRaises, toCall, limpers, activeTableSize(game));

    if (canRaise && advice.action === "fold" && random < Math.max(0, character.aggression) * 0.35 && toCall <= (game.bigBlind ?? 1) * 3) return act(game, actor, "raise", Math.min(maxTo, game.currentBet * 3));
    if (toCall > 0 && advice.action === "fold" && random < Math.max(0, -character.caution) * 0.7) return act(game, actor, "checkcall");
    if (difficulty === "casual") {
      if (toCall > 0.5 && advice.score < 0.43 && random > 0.24) return act(game, actor, "fold");
      if (canRaise && advice.score > 0.78 && random < 0.42) {
        const target = game.preflopRaises ? game.currentBet * 2.5 : 3 * (game.bigBlind ?? 1);
        return act(game, actor, "raise", Math.min(maxTo, target));
      }
      return act(game, actor, "checkcall");
    }

    const mixedFrequencyMiss = advice.mixedBluff && advice.action === "threeBet" && random > (difficulty === "pro" ? 0.46 : 0.3);
    const strategyMistake = difficulty === "hard" && random < 0.075;
    if (advice.action === "fold") return toCall === 0 || strategyMistake ? act(game, actor, "checkcall") : act(game, actor, "fold");
    if (advice.action === "check" || advice.action === "call" || mixedFrequencyMiss) return act(game, actor, "checkcall");
    if (!canRaise) return act(game, actor, "checkcall");
    const callers = game.players.filter((player, index) => index !== actor && !player.folded && player.streetBet === game.currentBet).length;
    const target = advice.action === "jam" ? maxTo
      : advice.action === "fourBet" ? game.currentBet * 2.35
      : advice.action === "threeBet" ? game.currentBet * (position === "SB" || position === "BB" ? 3.8 : 3.15) + callers
      : (2.5 + limpers) * (game.bigBlind ?? 1);
    return act(game, actor, "raise", Math.min(maxTo, target));
  }

  const decision = proposePostflop(game, actor, difficulty, random, equityRng);
  onPostflop?.(decision);
  return act(game, actor, decision.action, decision.target);
}

function publicOpponentRanges(game: Game, actor: number): RangeOpponent[] {
  const actions = game.players.map((): RangeOpponent["actions"] => []);
  let previous: HandFrame | undefined;
  for (const frame of game.timeline ?? []) {
    if (frame.actor !== null) {
      const seat = frame.players[frame.actor];
      const sameStreet = previous?.street === frame.street ? previous : undefined;
      const before = sameStreet?.players[frame.actor]?.streetBet ?? 0;
      const paid = Math.max(0, seat.streetBet - before);
      const oldBet = sameStreet?.currentBet ?? 0;
      if (!seat.folded && (!previous || frame.id > previous.id)) {
        const kind = frame.currentBet > oldBet + 1e-8 && /^(下注|加注|ALL-IN)/.test(seat.lastAction)
          ? "bet" : paid > 0 ? "call" : "check";
        actions[frame.actor].push({ kind, board: frame.board, size: paid / Math.max(game.bigBlind ?? 1, frame.pot - paid) });
      }
    }
    previous = frame;
  }
  return game.players.flatMap((player, index) => index !== actor && !player.folded ? [{
    seat: index,
    position: tablePosition(game, index),
    profile: personality(index) ?? { aggression: 0, caution: 0 },
    actions: actions[index]
  }] : []);
}

type PostflopDecision = {
  action: HeroAction;
  target?: number;
  estimates: { equity: number; callEquity: number };
  call: ReturnType<typeof callPots>;
  spr: number;
  model: "uniform" | "weighted";
};

function proposePostflop(game: Game, actor: number, difficulty: Difficulty, random: number, equityRng: () => number): PostflopDecision {
  const seat = game.players[actor];
  const pot = potTotal(game);
  const toCall = Math.max(0, game.currentBet - seat.streetBet);
  const maxTo = seat.streetBet + seat.stack;
  const canRaise = mayRaise(game, actor);
  const opponents = game.players.filter((player, index) => index !== actor && !player.folded).length;
  const character = personality(actor);
  const trials = difficulty === "casual" ? 18 : difficulty === "hard" ? 64 : 140;
  const call = callPots(game.players, actor, game.currentBet, game.bb, game.bigBlindAntePaid ?? 0);
  const range = difficulty !== "casual" && opponents > 0
    ? { opponents: publicOpponentRanges(game, actor), pro: difficulty === "pro" }
    : undefined;
  const estimates = estimateDecisionEquity(game, actor, trials, equityRng, call.contests, range);
  let equity = estimates.equity;
  const wetness = boardWetness(game.board);
  const blocker = hasNutBlocker(seat, game.board);
  const depths = wagerDepths(game.players, actor, game.currentBet);
  const effectiveStack = Math.max(0, ...depths.map(opponent => opponent.depth));
  const spr = depths.length ? effectiveStack / Math.max(1, pot) : Infinity;
  const diagnostics = { estimates, call, spr, model: range ? "weighted" as const : "uniform" as const };
  const latePosition = positionBonus(game, actor) >= 0.11;
  const pressure = game.players.filter((player, index) => index !== actor && !player.folded && /加注|ALL-IN/.test(player.lastAction)).length;

  equity -= character.caution;
  if (difficulty === "casual") equity = Math.max(0, Math.min(1, equity + (random - 0.5) * 0.22));
  if (difficulty === "hard") equity -= pressure * 0.015;
  if (difficulty === "pro") equity += (latePosition ? 0.018 : 0) - pressure * 0.012;

  if (toCall > 0) {
    const foldMargin = difficulty === "casual" ? 0.72 : difficulty === "hard" ? 0.94 : 1.02;
    const bluffCatch = difficulty === "pro" && blocker ? 0.035 : 0;
    if (estimates.callEquity + (equity - estimates.equity) + bluffCatch < call.odds * foldMargin && random > (difficulty === "casual" ? 0.17 : 0.045) && call.cost > 0.5) return { action: "fold", ...diagnostics };
    const strong = equity > Math.max(difficulty === "pro" ? 0.43 : 0.47, 0.69 - opponents * 0.045);
    const bluffRaise = difficulty === "pro" && blocker && equity < 0.38 && random < 0.105;
    const hardBluff = difficulty === "hard" && random < 0.025;
    if (canRaise && (strong || bluffRaise || hardBluff)) {
      const size = difficulty === "casual" ? 0.42 : difficulty === "hard" ? (wetness > 0.55 ? 0.68 : 0.5) : wetness > 0.62 ? 0.8 : 0.55;
      const jam = strong && spr < 1.15 && equity > 0.58;
      const target = jam ? maxTo : Math.min(maxTo, game.currentBet + Math.max(game.minRaise, pot * size));
      return { action: "raise", target, ...diagnostics };
    }
    return { action: "checkcall", ...diagnostics };
  }

  const valueThreshold = Math.max(difficulty === "pro" ? 0.31 : 0.35, 0.58 - opponents * 0.04);
  const valueBet = equity > valueThreshold;
  const bluffFrequency = Math.max(0.005, (difficulty === "casual" ? 0.018 : difficulty === "hard" ? 0.05 : blocker ? 0.14 : 0.035) + character.aggression);
  if (canRaise && (valueBet || random < bluffFrequency)) {
    let size = difficulty === "casual" ? 0.42 : difficulty === "hard" ? (wetness > 0.55 ? 0.7 : 0.45) : wetness < 0.34 ? 0.33 : wetness > 0.64 ? 0.78 : 0.55;
    if (difficulty === "pro" && game.street === "river" && (equity > 0.72 || blocker && equity < 0.3)) size = 1.08;
    const target = Math.min(maxTo, Math.max(game.currentBet + game.minRaise, seat.streetBet + Math.max(1, pot * size)));
    return { action: "raise", target, ...diagnostics };
  }
  return { action: "checkcall", ...diagnostics };
}

function recordAiStudyDecision(before: Game, after: Game, actor: number, difficulty: Difficulty, decisionContext?: PostflopDecision, tournamentModel?: string): Game {
  if (after === before || after.actionId === before.actionId) return after;
  const frame = after.timeline[before.timeline.length] ?? after.timeline[after.timeline.length - 1];
  const action = frame?.action ?? `${before.players[actor].name} 完成行動`;
  const position = tablePosition(before, actor);
  const seat = before.players[actor];
  let title = `${position} · ${action.replace(`${seat.name}`, "").trim()}`;
  let detail = "AI根據自己range、底池賠率及目前難度嘅混合頻率作出決定。";
  let range = `${position} range`;
  let metrics: string[] = [`難度 ${DIFFICULTY_INFO[difficulty].label}`];

  if (before.street === "preflop" && before.tournamentFinishes) {
    const depth = (seat.stack + seat.streetBet) / (before.bigBlind ?? 1);
    title = `${position} · ${action.replace(`${seat.name}`, "").trim()}`;
    range = tournamentModel ?? "錦標賽啟發式範圍";
    detail = "決策參考位置、籌碼深度及加注情況；部分單挑全押會考慮對手範圍及獎金結構。";
    metrics = [`位置 ${position}`, `籌碼 ${fmt(depth)} BB`, ...metrics];
  } else if (before.street === "preflop") {
    const toCall = Math.max(0, before.currentBet - seat.streetBet);
    const limpers = before.players.filter((player, index) => index !== actor && /跟注/.test(player.lastAction)).length;
    const advice = getPreflopAdvice(seat.hole, position, before.preflopRaises, toCall, limpers, activeTableSize(before));
    title = `${position} · ${advice.hand} · ${action.replace(`${seat.name}`, "").trim()}`;
    range = `${advice.reason}；主策略：${advice.label}`;
    const actualGroup = action.includes("棄牌") ? "fold" : action.includes("跟注") || action.includes("過牌") ? "continue" : "raise";
    const advisedGroup = advice.action === "fold" ? "fold" : advice.action === "call" || advice.action === "check" ? "continue" : "raise";
    detail = actualGroup === advisedGroup
      ? `實際行動符合主要range。${advice.mixedBluff ? "呢個組合亦會按頻率混合其他行動。" : "牌力落在目前位置嘅主要繼續範圍。"}`
      : `實際行動偏離主要策略，屬於${DIFFICULTY_INFO[difficulty].label}模式嘅混合頻率或exploit調整。`;
    metrics = [`手牌 ${advice.hand}`, `Open range ${advice.openPercent}%`, `Range分數 ${Math.round(advice.score * 100)}`, ...metrics];
  } else {
    const context = decisionContext;
    const equity = context?.estimates.equity ?? estimateEquity(before, actor, 48);
    const wetness = boardWetness(before.board);
    const blocker = hasNutBlocker(seat, before.board);
    range = `${STREET_LABEL[before.street]} · ${context?.model === "weighted" ? "按公開牌局加權範圍" : "均勻範圍估算"} · ${HAND_LABEL[bestScore([...seat.hole, ...before.board])[0]]}`;
    detail = "AI 以模擬估算牌力及跟注價值，並按難度、下注尺度與玩家風格選擇行動。";
    metrics = [
      `整體權益約 ${Math.round(equity * 100)}%`,
      ...(context && context.call.cost > 0 ? [
        `跟注權益約 ${Math.round(context.estimates.callEquity * 100)}%`,
        `跟注門檻 ${Math.round(context.call.odds * 100)}%`
      ] : []),
      ...(context && Number.isFinite(context.spr) ? [`SPR ${context.spr.toFixed(1)}`] : []),
      `牌面濕度 ${Math.round(wetness * 100)}%${blocker ? " · Blocker" : ""}`,
      ...metrics
    ];
  }
  const decision: AiStudyDecision = {
    id: `${before.tableId}-${before.handNo}-${before.actionId}-${actor}`,
    actor, street: before.street, actionId: before.actionId, action, title, detail, range, metrics,
  };
  return { ...after, aiDecisions: [...(before.aiDecisions ?? []), decision] };
}

type AofTheme = "emerald" | "neon" | "royal" | "midnight";
type AofHighlight = { id: string; hand: number; title: string; detail: string; tone: "gold" | "red" | "green" };
type AofBoss = { id: string; name: string; title: string; seat: number; style: string; pushDelta: number; callDelta: number };
type AofCollectionEntry = { dealt: number; wins: number; lastHand: number; lastWinHand?: number };
type AofState = {
  variant?: "run" | "standard"; revealStep?: number; game: Game; profits: ProfitPoint[];
  stats: Array<{ hands: number; profit: number; pushes: number; calls: number; pushOpportunities: number; callOpportunities: number }>;
  lives?: number[]; runNo?: number; runHands?: number; runFinished?: boolean; foldReveal?: boolean; cashOutEarly?: boolean;
  xp?: number; streak?: number; bestStreak?: number; theme?: AofTheme; unlockedThemes?: AofTheme[]; highlights?: AofHighlight[];
  bossActive?: boolean; bossStage?: number; bossTrophies?: string[]; bossCycles?: number; bossLastResult?: "win" | "loss" | "complete"; bossLastStage?: number;
  collection?: Record<string,AofCollectionEntry>;
};

const AOF_MAX_LIVES = 3;
const AOF_ANTE = .25;
const AOF_THEMES: Array<{ id: AofTheme; label: string; unlock: number }> = [
  { id: "emerald", label: "翡翠牌桌", unlock: 0 },
  { id: "neon", label: "霓虹牌桌", unlock: 30 },
  { id: "royal", label: "皇家牌桌", unlock: 75 },
  { id: "midnight", label: "午夜牌桌", unlock: 140 },
];
const AOF_RANKS = [14,13,12,11,10,9,8,7,6,5,4,3,2];
const AOF_BOSSES: AofBoss[] = [
  { id: "stone", name: "石牆", title: "守門人", seat: 1, style: "耐心等強牌，面對 All-in 會收緊跟注。", pushDelta: .035, callDelta: .055 },
  { id: "fox", name: "赤狐", title: "追獵者", seat: 2, style: "未有人入池時主動施壓，但多人亂戰會回歸紀律。", pushDelta: -.055, callDelta: .015 },
  { id: "king", name: "夜王", title: "終局者", seat: 3, style: "推牌與跟注接近平衡，弱點最少。", pushDelta: -.012, callDelta: -.012 },
];

function aofHandKey(hole: Card[]) {
  if (hole.length < 2) return "";
  const [high,low] = [...hole].sort((a,b) => b.rank-a.rank);
  const highLabel = RANK_LABEL[high.rank] ?? `${high.rank}`;
  const lowLabel = RANK_LABEL[low.rank] ?? `${low.rank}`;
  return high.rank === low.rank ? `${highLabel}${lowLabel}` : `${highLabel}${lowLabel}${high.suit === low.suit ? "s" : "o"}`;
}

function aofMatrixKey(row: number, column: number) {
  const first = AOF_RANKS[row];
  const second = AOF_RANKS[column];
  if (first === second) return `${RANK_LABEL[first] ?? first}${RANK_LABEL[second] ?? second}`;
  const high = Math.max(first,second);
  const low = Math.min(first,second);
  return `${RANK_LABEL[high] ?? high}${RANK_LABEL[low] ?? low}${row < column ? "s" : "o"}`;
}

function aofCollectDeal(collection: Record<string,AofCollectionEntry> | undefined, hole: Card[], handNo: number) {
  const key = aofHandKey(hole);
  if (!key) return collection ?? {};
  const current = collection?.[key] ?? { dealt: 0, wins: 0, lastHand: -1 };
  if (current.lastHand === handNo) return collection ?? { [key]: current };
  return { ...(collection ?? {}), [key]: { ...current, dealt: current.dealt+1, lastHand: handNo } };
}

function aofCollectResult(collection: Record<string,AofCollectionEntry> | undefined, hole: Card[], handNo: number, won: boolean) {
  const withDeal = aofCollectDeal(collection,hole,handNo);
  const key = aofHandKey(hole);
  if (!won || !key) return withDeal;
  const current = withDeal[key];
  if (current.lastWinHand === handNo) return withDeal;
  return { ...withDeal, [key]: { ...current, wins: current.wins+1, lastWinHand: handNo } };
}

function aofBoss(state: AofState) {
  return state.bossActive ? AOF_BOSSES[Math.max(0,Math.min(AOF_BOSSES.length-1,state.bossStage ?? 0))] : null;
}

function aofLives(state: AofState) {
  return Array.from({ length: 4 }, (_, index) => Math.max(0, Math.min(AOF_MAX_LIVES, state.lives?.[index] ?? AOF_MAX_LIVES)));
}

function aofUnlocked(xp: number) {
  return AOF_THEMES.filter(theme => xp >= theme.unlock).map(theme => theme.id);
}

function newAof(variant: "run" | "standard" = "run", dealRng: () => number = Math.random, tableId?: string): AofState {
  const game = newHand([8,8,8,8], 0, 1, dealRng, [0,0,0,0], tableId, AOF_ANTE);
  return {
    game, variant, profits: [], lives: variant === "standard" ? [1,1,1,1] : [3,3,3,3], runNo: 1, runHands: 0,
    runFinished: false, foldReveal: false, xp: 0, streak: 0, bestStreak: 0, theme: "emerald", unlockedThemes: ["emerald"], highlights: [],
    bossActive: false, bossStage: 0, bossTrophies: [], bossCycles: 0, collection: aofCollectDeal({},game.players[0].hole,game.handNo),
    stats: Array.from({ length: 4 }, () => ({ hands: 0, profit: 0, pushes: 0, calls: 0, pushOpportunities: 0, callOpportunities: 0 })),
  };
}

// AOF uses only own cards, seat and public actions. This is a short-stack heuristic, not a solved equilibrium.
function aofDecision(game: Game, actor: number, boss?: AofBoss | null) {
  const [high, low] = [...game.players[actor].hole].sort((a,b) => b.rank-a.rank);
  const pair = high.rank === low.rank;
  const suited = high.suit === low.suit;
  const strength = pair ? .54 + high.rank / 32 : high.rank / 28 + low.rank / 50 + (suited ? .06 : 0) + (high.rank-low.rank <= 2 ? .025 : 0);
  const shoves = game.players.filter(p => p.allIn && !p.folded).length;
  const position = tablePosition(game, actor);
  const actorStart = game.startingStacks[actor] ?? game.players[actor].stack+game.players[actor].totalBet;
  const opponentStarts = game.startingStacks.filter((stack,index) => index !== actor && stack > 0 && !game.players[index].folded);
  // An all-in can only win chips covered by at least one remaining opponent.
  // Do not include actorStart in the opponent maximum: doing so always made
  // the result equal to the actor's own stack, even against short stacks.
  const effectiveStack = Math.min(actorStart, opponentStarts.length ? Math.max(...opponentStarts) : actorStart);
  const stackAdjustment = effectiveStack <= 3 ? -.12 : effectiveStack <= 5 ? -.075 : effectiveStack >= 16 ? .075 : effectiveStack >= 12 ? .04 : 0;
  const anteAdjustment = (game.ante ?? 0) > 0 ? -.035 : 0;
  const toCall = Math.max(0,game.currentBet-game.players[actor].streetBet);
  const potOdds = toCall > 0 ? toCall/(potTotal(game)+toCall) : 0;
  const priceAdjustment = shoves && potOdds > 0 && potOdds < .3 ? -.035 : 0;
  const bossAdjustment = boss?.seat === actor ? shoves ? boss.callDelta : boss.pushDelta : 0;
  const threshold = (shoves ? .68 + (shoves-1)*.07 : position === "SB" ? .46 : position === "BTN" ? .55 : .62) + bossAdjustment + stackAdjustment + anteAdjustment + priceAdjustment;
  const pressure = effectiveStack <= 3 ? `有效籌碼只剩 ${fmt(effectiveStack)}BB，Ante 壓力令範圍明顯擴闊。` : effectiveStack <= 5 ? `有效籌碼 ${fmt(effectiveStack)}BB，短碼需要較主動爭取底池。` : effectiveStack >= 12 ? `有效籌碼 ${fmt(effectiveStack)}BB，深籌碼全押需要更強範圍。` : `有效籌碼約 ${fmt(effectiveStack)}BB。`;
  return { jam: strength >= threshold, reason: shoves ? `面對 ${shoves} 位全押者並考慮目前 pot odds。${pressure}` : `${position} 未有人全押；0.25BB Ante 增加死錢。${pressure}` };
}

function aofFacingAllIn(game: Game, actor: number) {
  return game.preflopRaises > 0 || game.players.some((player,index) => index !== actor && !player.folded && player.allIn);
}

function aofDuelLabel(holes: Card[][], equities: number[], board: Card[], names: string[] = holes.map((_,index) => PLAYER_NAMES[index])) {
  if (holes.length < 2 || equities.length !== holes.length) return null;
  const leaders = equities.map((value,index) => ({ value,index })).sort((a,b) => b.value-a.value);
  const leadName = names[leaders[0].index] ?? `玩家 ${leaders[0].index+1}`;
  if (holes.length >= 3) return {
    title: `${holes.length} 人亂戰`,
    detail: `${leadName} 暫時領先 · ${(leaders[0].value*100).toFixed(1)}%`, tone: "chaos",
  };
  const pairRank = holes.map(hole => hole[0].rank === hole[1].rank ? hole[0].rank : 0);
  const sharedRank = holes[0].some(a => holes[1].some(b => a.rank === b.rank));
  const gap = leaders[0].value-leaders[1].value;
  if (!board.length && pairRank.filter(Boolean).length === 1) {
    const pairIndex = pairRank[0] ? 0 : 1;
    const overs = holes[1-pairIndex].every(card => card.rank > pairRank[pairIndex]);
    return { title: overs ? "經典硬幣局" : "對子迎戰高牌", detail: `${leadName} 暫時領先 · ${(leaders[0].value*100).toFixed(1)}%`, tone: "coin" };
  }
  if (!board.length && pairRank[0] && pairRank[1]) return { title: "高對壓低對", detail: `${leadName} 佔明顯優勢 · ${(leaders[0].value*100).toFixed(1)}%`, tone: "danger" };
  if (!board.length && sharedRank) return { title: "踢腳支配", detail: `${leadName} 以較強 kicker 領先 · ${(leaders[0].value*100).toFixed(1)}%`, tone: "danger" };
  if (gap <= .08) return { title: "五五波對決", detail: `勝率非常接近 · ${(leaders[0].value*100).toFixed(1)}% 對 ${(leaders[1].value*100).toFixed(1)}%`, tone: "coin" };
  if (leaders[0].value >= .72) return { title: "壓倒性領先", detail: `${leadName} 暫有 ${(leaders[0].value*100).toFixed(1)}%`, tone: "danger" };
  return { title: board.length ? `${STREET_LABEL[board.length === 3 ? "flop" : board.length === 4 ? "turn" : "river"]} 對決` : "正面對決", detail: `${leadName} 暫時領先 · ${(leaders[0].value*100).toFixed(1)}%`, tone: "gold" };
}

function aofMoment(holes: Card[][], board: Card[], names: string[] = holes.map((_,index) => PLAYER_NAMES[index])) {
  if (holes.length < 2 || board.length < 3) return null;
  const previousBoard = board.length === 3 ? [] : board.slice(0,-1);
  const previous = aofExposedEquity(holes, previousBoard);
  const current = aofExposedEquity(holes, board);
  const maxPrevious = Math.max(...previous);
  const maxCurrent = Math.max(...current);
  const previousLeaders = previous.map((value,index) => Math.abs(value-maxPrevious) < .0001 ? index : -1).filter(index => index >= 0);
  const currentLeaders = current.map((value,index) => Math.abs(value-maxCurrent) < .0001 ? index : -1).filter(index => index >= 0);
  if (board.length >= 4) {
    const outs = aofOuts(holes, previousBoard);
    const card = board.at(-1)!;
    const hit = outs.findIndex(out => out.behind && out.win.some(candidate => cardKey(candidate) === cardKey(card)));
    if (hit >= 0 && outs[hit].win.length <= 2) return {
      title: `命中 ${outs[hit].win.length}-OUTER！`, detail: `${names[hit]} 用 ${RANK_LABEL[card.rank] ?? card.rank}${SUIT_GLYPH[card.suit]} 完成反超`, tone: "miracle",
    };
    const tied = outs.findIndex(out => out.behind && out.tie.some(candidate => cardKey(candidate) === cardKey(card)));
    if (tied >= 0) return { title: "絕地追平！", detail: `${names[tied]} 喺${board.length === 4 ? "Turn" : "River"}追成平手`, tone: "split" };
  }
  if (currentLeaders.some(index => !previousLeaders.includes(index))) return {
    title: `${board.length === 3 ? "FLOP" : board.length === 4 ? "TURN" : "RIVER"} 反超！`,
    detail: `${currentLeaders.map(index => names[index]).join("、")} 搶走領先`, tone: "comeback",
  };
  if (board.length === 5 && maxCurrent === 1 && maxPrevious < .93) return { title: "河牌定局", detail: `${names[currentLeaders[0]]} 守住最後一張`, tone: "gold" };
  return null;
}

function aofHandHighlights(game: Game, livesBefore: number[], livesAfter: number[], standard = false) {
  const entries: AofHighlight[] = [];
  const contenders = game.players.map((player,index) => !player.folded ? index : -1).filter(index => index >= 0);
  if (game.board.length === 5 && contenders.length >= 2) {
    const holes = contenders.map(index => game.players[index].hole);
    const pre = aofExposedEquity(holes, []);
    const winners = game.winners.map(index => contenders.indexOf(index)).filter(index => index >= 0);
    const bestBefore = Math.max(...pre);
    const upset = winners.find(index => pre[index] + .15 < bestBefore);
    if (upset !== undefined) entries.push({ id: `${game.handNo}-upset`, hand: game.handNo, title: "Underdog 反勝", detail: `${game.players[contenders[upset]].name} 由 ${(pre[upset]*100).toFixed(1)}% 反勝`, tone: "red" });
    if (contenders.length >= 3) entries.push({ id: `${game.handNo}-multi`, hand: game.handNo, title: `${contenders.length} 人 All-in`, detail: `${fmt(game.settledBets.reduce((sum,value) => sum+value,0))}BB 多人亂戰`, tone: "gold" });
    const rareWinner = game.winners.find(index => bestScore([...game.players[index].hole,...game.board])[0] >= 7);
    if (rareWinner !== undefined) {
      const label = HAND_LABEL[bestScore([...game.players[rareWinner].hole,...game.board])[0]];
      entries.push({ id: `${game.handNo}-rare`, hand: game.handNo, title: `${label}現身`, detail: `${game.players[rareWinner].name} 打出罕見牌型`, tone: "green" });
    }
  }
  livesAfter.forEach((life,index) => {
    if (life === 0 && livesBefore[index] > 0) entries.push({ id: `${game.handNo}-out-${index}`, hand: game.handNo, title: `${PLAYER_NAMES[index]} 出局`, detail: standard ? "籌碼已用盡" : "三條命已全部用盡", tone: "red" });
  });
  if (!entries.length) {
    const winner = game.winners[0];
    entries.push({ id: `${game.handNo}-result`, hand: game.handNo, title: game.board.length === 5 ? "本手焦點" : "不戰而勝", detail: winner === undefined ? game.message : `${PLAYER_NAMES[winner]} 收下底池`, tone: "gold" });
  }
  return entries;
}

function aofAct(state: AofState, actor: number | null, jam: boolean): AofState {
  const before = state.game;
  if (before.finished || (actor === null ? !forcedRunoutReady(before) : before.turn !== actor)) return state;
  const stats = state.stats.map(s => ({ ...s }));
  let game: Game;
  if (actor === null) {
    game = advanceStreet(before);
  } else {
    const facing = aofFacingAllIn(before,actor);
    const s = stats[actor];
    if (facing) { s.callOpportunities++; if (jam) s.calls++; }
    else { s.pushOpportunities++; if (jam) s.pushes++; }
    const shoveTo = before.players[actor].streetBet+before.players[actor].stack;
    // AOF retains its existing full-shove presentation and authoritative uncalled-chip refund.
    game = act(before, actor, jam ? shoveTo > before.currentBet ? "raise" : "checkcall" : "fold", shoveTo+1,false,true);
  }
  if (!game.finished) return { ...state, game, stats, foldReveal: false };
  stats.forEach((item,index) => {
    if (game.startingStacks[index] <= 0) return;
    item.hands++; item.profit += game.players[index].stack - game.startingStacks[index];
  });
  const result = allInEvDelta(game);
  const last = state.profits.at(-1);
  const livesBefore = aofLives(state);
  const standard = state.variant === "standard";
  const lives = standard ? [game.players[0].stack > 0 ? 1 : 0, 1, 1, 1] : livesBefore.map((life,index) => game.startingStacks[index] > 0 && game.players[index].stack <= 0 ? Math.max(0,life-1) : life);
  const runFinished = standard ? game.players[0].stack <= 0 : lives[0] === 0 || lives.filter(life => life > 0).length <= 1;
  const heroWon = game.winners.includes(0);
  const boss = aofBoss(state);
  let bossActive = state.bossActive ?? false;
  let bossStage = state.bossStage ?? 0;
  let bossTrophies = [...(state.bossTrophies ?? [])];
  let bossCycles = state.bossCycles ?? 0;
  let bossLastResult = state.bossLastResult;
  let bossLastStage = state.bossLastStage;
  if (runFinished && boss) {
    bossLastStage = bossStage;
    if (lives[0] > 0) {
      bossTrophies = bossTrophies.includes(boss.id) ? bossTrophies : [...bossTrophies,boss.id];
      if (bossStage === AOF_BOSSES.length-1) { bossLastResult = "complete"; bossCycles++; }
      else { bossLastResult = "win"; bossStage++; }
    } else bossLastResult = "loss";
  }
  const highlights = aofHandHighlights(game,livesBefore,lives,standard);
  const specialPoints = highlights.filter(item => !["本手焦點","不戰而勝"].includes(item.title)).length*4;
  const bossBonus = bossLastResult === "complete" ? 25 : bossLastResult === "win" ? 12 : 0;
  const xp = (state.xp ?? 0) + 2 + (game.players[0].allIn ? 2 : 0) + (heroWon ? 2 : 0) + specialPoints + bossBonus;
  const streak = heroWon ? (state.streak ?? 0)+1 : 0;
  return {
    ...state, game, stats, revealStep: game.board.length === 5 ? 0 : 5, foldReveal: false,
    lives, runNo: state.runNo ?? 1, runHands: (state.runHands ?? 0)+1, runFinished,
    xp, streak, bestStreak: Math.max(state.bestStreak ?? 0,streak), unlockedThemes: aofUnlocked(xp),
    bossActive, bossStage, bossTrophies, bossCycles, bossLastResult, bossLastStage,
    collection: aofCollectResult(state.collection,game.players[0].hole,game.handNo,heroWon),
    highlights: [...highlights,...(state.highlights ?? [])].slice(0,20),
    profits: [...state.profits, { hand: game.handNo, actual: (last?.actual ?? 0)+result.actualDelta, allInEv: (last?.allInEv ?? 0)+result.adjustedDelta, hadAllIn: result.hadAllIn }].slice(-1000),
  };
}

// Settlement happens once in aofAct. Presentation never awards chips or changes results.
function aofPresentation(state: AofState) {
  const game = state.game;
  const step = state.revealStep ?? 5; // Completed hands from older saves stay completed.
  const revealing = game.finished && game.board.length === 5 && step < 5;
  const boardCount = !game.finished ? 0 : !revealing ? game.board.length : step < 2 ? 0 : step === 2 ? 3 : step === 3 ? 4 : 5;
  const players = game.players.map((p,i) => revealing ? {
    ...p, stack: game.startingStacks[i] - game.settledBets[i],
    lastAction: p.folded ? "棄牌" : "ALL-IN",
  } : p);
  const settledLives = aofLives(state);
  const lives = revealing ? settledLives.map((life,index) => game.startingStacks[index] > 0 && game.players[index].stack <= 0 ? Math.min(AOF_MAX_LIVES,life+1) : life) : settledLives;
  return {
    step, revealing, players, board: game.board.slice(0,boardCount),
    lives,
    pot: revealing ? game.settledBets.reduce((sum,n) => sum+n,0) : potTotal(game),
    profits: revealing ? state.profits.slice(0,-1) : state.profits,
    stats: revealing ? state.stats.map((s,i) => game.startingStacks[i] > 0 ? ({ ...s, hands: s.hands-1, profit: s.profit-(game.players[i].stack-game.startingStacks[i]) }) : s) : state.stats,
  };
}

// Evaluate only the exposed holes and board. Unseen future board/deck and folded holes are not inputs.
function aofExposedEquity(holes: Card[][], board: Card[], dead: Card[] = []) {
  if (holes.length < 2) return holes.map(() => 1);
  const known = [...holes.flat(), ...board, ...dead];
  const available = makeDeck(seededRandom(808)).filter(c => !known.some(k => cardKey(c) === cardKey(k)));
  const rng = seededRandom(9107 + known.reduce((sum,c) => sum+c.rank*13+SUITS.indexOf(c.suit),0));
  const missing = 5-board.length;
  const runs = missing === 0 ? [[]] : missing === 1 ? available.map(c => [c]) : Array.from({length:600}, () => shuffle(available,rng).slice(0,missing));
  const points = holes.map(() => 0);
  runs.forEach(run => {
    const scores = holes.map(hole => bestScore([...hole,...board,...run]));
    const best = scores.reduce((a,b) => compareScore(a,b) >= 0 ? a : b);
    const winners = scores.map((s,i) => compareScore(s,best) === 0 ? i : -1).filter(i => i >= 0);
    winners.forEach(i => { points[i] += 1/winners.length; });
  });
  return points.map(p => p/runs.length);
}

function aofOuts(holes: Card[][], board: Card[], dead: Card[] = []) {
  if (holes.length < 2 || (board.length !== 3 && board.length !== 4)) return [];
  const current = holes.map(hole => bestScore([...hole,...board]));
  const lead = current.reduce((a,b) => compareScore(a,b) >= 0 ? a : b);
  const result = current.map(score => ({ behind: compareScore(score,lead) < 0, win: [] as Card[], tie: [] as Card[] }));
  const known = new Set([...holes.flat(),...board,...dead].map(cardKey));
  // Enumerate every publicly unseen card; actual deck and mucked hands are deliberately absent.
  for (const suit of SUITS) for (let rank=14;rank>=2;rank--) {
    const card: Card = {rank,suit};
    if (known.has(cardKey(card))) continue;
    const scores = holes.map(hole => bestScore([...hole,...board,card]));
    const best = scores.reduce((a,b) => compareScore(a,b) >= 0 ? a : b);
    const winners = scores.map((score,i) => compareScore(score,best) === 0 ? i : -1).filter(i => i >= 0);
    winners.forEach(i => { if (result[i].behind) (winners.length === 1 ? result[i].win : result[i].tie).push(card); });
  }
  return result;
}

function aofBestFive(cards: Card[]) {
  const target = bestScore(cards);
  for(let a=0;a<cards.length-4;a++) for(let b=a+1;b<cards.length-3;b++) for(let c=b+1;c<cards.length-2;c++) for(let d=c+1;d<cards.length-1;d++) for(let e=d+1;e<cards.length;e++) {
    const five = [cards[a],cards[b],cards[c],cards[d],cards[e]];
    if(compareScore(bestScore(five),target) === 0) return five;
  }
  return [];
}

function madeHandText(hole:Card[], board:Card[]) {
  if(board.length<3) return "";
  const five=aofBestFive([...board,...hole]);
  const [kind,rank]=bestScore(five);
  if(kind===1) {
    const source=board.filter(c=>c.rank===rank).length===2 ? "公共牌成對" : "底牌參與成對";
    return `一對 ${RANK_LABEL[rank] ?? rank} · ${source}`;
  }
  const onBoard=five.every(c=>board.includes(c));
  if(onBoard) return HAND_LABEL[kind]+" · 公共牌組成";
  return HAND_LABEL[kind]+([4,5,8].includes(kind)?" · 底牌參與":"");
}
function hudRate(part:number,total:number) { return total>0 ? statPercent(part,total)+"%" : "—"; }
function handNet(game:Game,unit:string) {
  const delta=game.players[0].stack-game.startingStacks[0];
  if (Math.abs(delta) < 1e-8) return `本手打和 · 0 ${unit}`;
  return `本手淨${delta>0?"贏":"輸"} ${fmt(Math.abs(delta))} ${unit}`;
}
function portraitResult(game: Game, unit: string) {
  const awards = game.showdownAwards ?? [];
  const heroAwards = awards.filter(award => award.winners.includes(0));
  const won = heroAwards.filter(award => !award.refund);
  const returned = heroAwards.filter(award => award.refund).reduce((sum, award) => sum + award.share, 0);
  const multipleRuns = (game.runoutBoards?.length ?? 1) > 1;
  const multiplePots = awards.some(award => award.layer > 0 && !award.refund);
  const context = [multipleRuns ? `${game.runoutBoards!.length} 次發牌` : "", multiplePots ? "多個底池" : ""].filter(Boolean).join(" · ");
  const payout = won.length ? won.map(award => {
    const pot = award.layer ? `邊池 ${award.layer}` : "主池";
    const opponents = award.winners.length - 1;
    const run = multipleRuns ? `第 ${award.run + 1} 次 · ` : "";
    return `${run}${opponents ? `你同 ${opponents} 位對手平分` : "你贏得"}${pot}，分得 ${fmt(award.share)} ${unit}`;
  }).join("；") : winnerText(game);
  return [payout, returned > 0 ? `未跟注退回 ${fmt(returned)} ${unit}` : "", context].filter(Boolean).join(" · ");
}

function portraitStreetActions(game: Game) {
  if (game.finished) return {};
  const actions = (game.timeline ?? []).filter(frame => frame.street === game.street && frame.actor !== null);
  const latest = actions.at(-1);
  const aggression = [...actions].reverse().find(frame => /^(下注|加注|ALL-IN)/.test(frame.players[frame.actor!].lastAction)
    && frame.currentBet > (game.timeline[frame.id - 1]?.currentBet ?? 0));
  return { latest, aggression };
}

function winnerText(game:Game) {
  if(game.street!=="showdown") return game.message;
  return (game.runoutBoards?.length ? game.runoutBoards : [game.board]).map((board,run)=>{
    const awards=game.showdownAwards?.filter(a=>a.run===run && !a.refund);
    const seats=awards?.length ? [...new Set(awards.flatMap(a=>a.winners))] : game.winners;
    return ((game.runoutBoards?.length??0)>1?`第 ${run+1} 次 · `:"")+seats.map(i=>game.players[i].name+" "+HAND_LABEL[bestScore([...game.players[i].hole,...board])[0]]).join("、");
  }).join(" ／ ");
}

function aofNextHand(state: AofState, dealRng: () => number = Math.random): AofState {
  if (!state.game.finished) return state;
  const restart = state.runFinished ?? false;
  const standard = state.variant === "standard";
  const lives = standard ? [1,1,1,1] : restart ? [3,3,3,3] : aofLives(state);
  const stacks = restart ? lives.map(life => life > 0 ? 8 : 0) : state.game.players.map((player,index) => player.stack > 0 ? player.stack : (standard && index > 0) || lives[index] > 0 ? 8 : 0);
  const completedBoss = restart && state.bossLastResult === "complete";
  const game = newHand(stacks,(state.game.button+1)%4,state.game.handNo+1,dealRng,[0,0,0,0],state.game.tableId,AOF_ANTE);
  return {
    ...state, lives, runNo: restart ? (state.runNo ?? 1)+1 : state.runNo ?? 1,
    runHands: restart ? 0 : state.runHands ?? 0, runFinished: false, cashOutEarly: false, foldReveal: false, revealStep: undefined,
    streak: restart ? 0 : state.streak ?? 0, bestStreak: restart ? 0 : state.bestStreak ?? 0,
    bossActive: completedBoss ? false : state.bossActive ?? false, bossStage: completedBoss ? 0 : state.bossStage ?? 0,
    bossLastResult: undefined, bossLastStage: undefined,
    game, collection: aofCollectDeal(state.collection,game.players[0].hole,game.handNo),
  };
}

function aofStartBossRun(state: AofState): AofState {
  if (!state.game.finished && state.game.actionId > 0) return state;
  const game = newHand([8,8,8,8],0,state.game.handNo+1,Math.random,[0,0,0,0],state.game.tableId,AOF_ANTE);
  return {
    ...state, game, lives: [3,3,3,3], runNo: (state.runNo ?? 1)+1,
    runHands: 0, runFinished: false, cashOutEarly: false, foldReveal: false, revealStep: undefined, streak: 0,
    bossActive: true, bossStage: 0, bossLastResult: undefined, bossLastStage: undefined,
    collection: aofCollectDeal(state.collection,game.players[0].hole,game.handNo),
  };
}

function aofRestartRun(state: AofState): AofState {
  const game = newHand([8,8,8,8],0,state.game.handNo+1,Math.random,[0,0,0,0],state.game.tableId,AOF_ANTE);
  const bossActive = state.bossActive ?? false;
  return {
    ...state, game, lives: state.variant === "standard" ? [1,1,1,1] : [3,3,3,3], runNo: (state.runNo ?? 1)+1, runHands: 0,
    runFinished: false, cashOutEarly: false, foldReveal: false, revealStep: undefined, streak: 0,
    bossActive, bossStage: bossActive ? state.bossStage ?? 0 : 0,
    bossLastResult: undefined, bossLastStage: undefined,
    collection: aofCollectDeal(state.collection,game.players[0].hole,game.handNo),
  };
}

function aofWhatIfBoard(game: Game) {
  return completeBoard(game.deck,game.board).board;
}

function shouldSqueezeAof(game: Game) {
  return game.finished && !game.players[0].folded && game.board.length === 5
    && game.players.filter(p => !p.folded).length >= 2 && game.players.some(p => !p.folded && p.allIn);
}

function shouldPlayAofCinematic(game: Game) {
  return game.finished && !game.players[0].folded && game.board.length === 5 && game.players.filter(p => !p.folded).length >= 2 && game.settledBets.reduce((sum, bet) => sum + bet, 0) >= 12;
}

function AofTable({ state, onChange, onExit, onCashOut, saveStatus, squeezeEnabled, onToggleSqueeze, careerBalance = 0, careerStake = 1, bankrollMessage = "", legacy = false, runInvested = 0, runReturned = 0, walletOpen = false, jackpotAmount = 0, financialSummary, sessionNotice }: { state: AofState; squeezeEnabled: boolean; onToggleSqueeze: () => void; onChange: (state: AofState) => void; onExit: () => void; onCashOut?: () => void; saveStatus: string; careerBalance?: number; careerStake?: number; bankrollMessage?: string; legacy?: boolean; runInvested?: number; runReturned?: number; walletOpen?: boolean; jackpotAmount?: number; financialSummary?: SessionFinancials|null; sessionNotice?: React.ReactNode }) {
  const mobile = usePortraitTable();
  const { game } = state;
  const standard = state.variant === "standard";
  const view = aofPresentation(state);
  const { stats, revealing, step, lives } = view;
  const paid = game.finished && !revealing;
  // A full cinematic is reserved for contested pots of at least 12 BB.
  const cinematic = shouldPlayAofCinematic(game);
  const squeezePending = shouldSqueezeAof(game) && revealing && step === 3 && squeezeEnabled;
  const boss = aofBoss(state);
  const [hint, setHint] = useState(false);
  const [fast, setFast] = useState(false);
  const [reduced, setReduced] = useState(false);
  const [collectionOpen, setCollectionOpen] = useState(false);
  const [selectedHand, setSelectedHand] = useState<string | null>(null);
  useEffect(() => { setSelectedHand(null); }, [game.handNo]);
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(media.matches);
    update(); media.addEventListener("change",update);
    return () => media.removeEventListener("change",update);
  }, []);
  useEffect(() => {
    if (!forcedRunoutReady(game)) return;
    onChange(aofAct(state, null, false));
  }, [state, game, onChange]);
  useEffect(() => {
    if (game.finished || game.turn === null || game.turn === 0) return;
    const actor = game.turn;
    const timer = window.setTimeout(() => onChange(aofAct(state, actor, aofDecision(game, actor,boss).jam)), 650);
    return () => window.clearTimeout(timer);
  }, [state, game, onChange]);
  useEffect(() => {
    if (!revealing || squeezePending) return;
    const duration = reduced ? 60 : cinematic ? (fast ? .42 : 1) * [850,1300,1800,2300,1700][step] : (fast ? 120 : 250);
    const timer = window.setTimeout(() => onChange({ ...state, revealStep: reduced && !(squeezeEnabled && shouldSqueezeAof(game)) ? 5 : step+1 }), duration);
    return () => window.clearTimeout(timer);
  }, [state, revealing, step, fast, reduced, cinematic, squeezePending, onChange]);
  const aofActionRequested=useRef<Game|null>(null);
  const move = (jam: boolean) => {
    if(game.finished || game.turn!==0 || aofActionRequested.current===game)return;
    aofActionRequested.current=game;
    gameAudio.accepted(motionKey(game),`action:${game.actionId}`);
    setHint(false);onChange(aofAct(state,0,jam));
  };
  const next = () => { setHint(false); onChange(aofNextHand(state)); };
  const startBoss = () => { setHint(false); onChange(aofStartBossRun(state)); };
  const restartRun = () => {
    const target = standard ? "目前標準 AOF 牌桌" : boss ? `${boss.name}呢一關` : "目前 AOF Run";
    if (!window.confirm(`重新開始${target}？\n\n${standard ? "目前籌碼會先兌回，再扣除新一次買入。" : "四位玩家會回復三條命並重新發牌；XP、統計、169 收藏、精華及 Boss 獎盃會保留。"}`)) return;
    setHint(false); onChange(aofRestartRun(state));
  };
  const advice = aofDecision(game, 0);
  const facingAllIn = aofFacingAllIn(game,0);
  const canRaiseAllIn = game.players[0].streetBet+game.players[0].stack > game.currentBet;
  const latest = view.profits.at(-1);
  const exposed = game.finished && game.board.length === 5 && (paid || step >= 1);
  const foldReveal = !!state.foldReveal;
  const foldEligible = paid && game.board.length < 5 && game.players[0].folded && game.winners.length === 1;
  const whatIfBoard = foldReveal ? aofWhatIfBoard(game) : [];
  const displayBoard = foldReveal ? whatIfBoard : view.board;
  const contenders = game.players.map((p,i) => !p.folded ? i : -1).filter(i => i >= 0);
  const equities = useMemo(() => exposed && game.board.length === 5
    ? aofExposedEquity(contenders.map(i => game.players[i].hole), view.board) : [],
    [game, exposed, view.board.length]);
  const outs = useMemo(() => exposed ? aofOuts(contenders.map(i => game.players[i].hole),view.board) : [],
    [game, exposed, view.board.length]);
  const winners = paid ? game.winners : [];
  const winningHands = paid && game.board.length === 5 ? winners.map(i => ({
    index: i, cards: aofBestFive([...game.players[i].hole,...game.board]),
    label: HAND_LABEL[bestScore([...game.players[i].hole,...game.board])[0]],
  })) : [];
  const winningKeys = new Set(winningHands.flatMap(h => h.cards.map(cardKey)));
  const duel = useMemo(() => exposed && equities.length > 1 ? aofDuelLabel(contenders.map(i => game.players[i].hole),equities,view.board,contenders.map(i => game.players[i].name)) : null,
    [game.handNo,exposed,equities,view.board.length]);
  const moment = useMemo(() => exposed && view.board.length >= 3 ? aofMoment(contenders.map(i => game.players[i].hole),view.board,contenders.map(i => game.players[i].name)) : null,
    [game.handNo,exposed,view.board.length]);
  const visibleHighlights = (state.highlights ?? []).filter(item => !revealing || item.hand !== game.handNo);
  const xp = state.xp ?? 0;
  const unlocked = state.unlockedThemes ?? aofUnlocked(xp);
  const theme: AofTheme = unlocked.includes(state.theme ?? "emerald") ? state.theme ?? "emerald" : "emerald";
  const nextTheme = AOF_THEMES.find(item => item.unlock > xp);
  const previousUnlock = [...AOF_THEMES].reverse().find(item => item.unlock <= xp)?.unlock ?? 0;
  const rewardProgress = nextTheme ? Math.min(100,((xp-previousUnlock)/(nextTheme.unlock-previousUnlock))*100) : 100;
  const collection = state.collection ?? {};
  const discovered = Object.values(collection).filter(entry => entry.dealt > 0).length;
  const totalDeals = Object.values(collection).reduce((sum,entry) => sum+entry.dealt,0);
  const selectedEntry = selectedHand ? collection[selectedHand] : undefined;
  const bossCanStart = game.finished && !revealing;
  const canCashOut = walletOpen && game.finished && !revealing && !state.runFinished;
  const currentStackValue = Math.round(view.players[0].stack * careerStake * 100) / 100;
  const shownBalance = revealing && !walletOpen ? Math.round((careerBalance - runReturned) * 100) / 100 : careerBalance;
  const runNet = Math.round((runReturned + (walletOpen ? currentStackValue : 0) + (financialSummary?.jackpot??0) - runInvested) * 100) / 100;
  const nextLifeCost = 8 * careerStake;
  const nextLifeNeeded = paid && !state.runFinished && game.players[0].stack <= 0 && lives[0] > 0;
  const stageLabel = ["全押對決","翻開底牌","FLOP · 翻牌","TURN · 轉牌","RIVER · 河牌"][step] ?? "結果";
  const actionButtons = revealing ? <div className="aof-actions">{squeezePending && <button onClick={() => onChange({ ...state, revealStep: 4 })}>自動揭開 River</button>}<button onClick={() => onChange({ ...state, revealStep: 5 })}>跳過動畫 · 顯示結果</button></div>
      : paid && state.runFinished ? <div className="aof-actions"><button className="aof-jam" onClick={next}>{standard ? "重新買入 8BB · 開新局" : state.bossLastResult === "complete" ? "完成 Boss Run · 返回三命 Run" : state.bossActive && state.bossLastResult === "win" ? "下一關 · 回復三條命" : state.bossActive ? "重試本關 · 回復三條命" : `開始第 ${(state.runNo ?? 1)+1} 局 · 回復三條命`}</button></div>
      : paid && foldEligible && !foldReveal ? <div className="aof-actions"><button onClick={() => onChange({ ...state, foldReveal: true })}>✦ 娛樂揭牌</button><button className="aof-jam" onClick={next}>{nextLifeNeeded && !legacy ? careerBalance >= nextLifeCost ? `補命 ${fmt(nextLifeCost)} C · 下一手` : "餘額不足 · 結束 Run" : "下一手 · 籌碼延續"}</button></div>
      : paid ? <div className="aof-actions"><button className="aof-jam" onClick={next}>{nextLifeNeeded && !legacy ? careerBalance >= nextLifeCost ? `補命 ${fmt(nextLifeCost)} C · 下一手` : "餘額不足 · 結束 Run" : "下一手 · 籌碼延續"}</button></div>
      : <div className="aof-actions"><button disabled={game.turn !== 0} onClick={() => move(false)}>Fold 棄牌</button><button className="aof-jam" disabled={game.turn !== 0} onClick={() => move(true)}>{game.turn !== 0 ? "等待其他玩家" : `${facingAllIn && !canRaiseAllIn ? "Call All-in" : "All-in"} · ${fmt(game.players[0].stack)}BB`}</button><button disabled={game.turn !== 0} onClick={() => setHint(!hint)}>AOF 提示</button></div>;
  const aofShell = useRef<HTMLElement>(null);
  const aofController = useRef<ReturnType<typeof mountTableMotion> | null>(null);
  const previousAof = useRef<Game | null>(null);
  const previousAofPresentation=useRef<{key:string;step:number;paid:boolean;revealing:boolean}|null>(null);
  const aofAudioKey=motionKey(game),aofAudioOwner=`aof-cinema:${aofAudioKey}`;
  useEffect(()=>()=>{gameAudio.cancel(aofAudioOwner);gameAudio.cancel("cinematic-result")},[aofAudioOwner]);
  useLayoutEffect(()=>{
    const felt=aofShell.current?.querySelector<HTMLElement>(mobile.portrait?".pt-native":".aof-table");
    if(!felt || mobile.panel)return;
    const controller=mountTableMotion(felt);
    aofController.current=controller;
    return ()=>{controller.destroy();aofController.current=null;};
  },[mobile.portrait,mobile.panel,fast,reduced]);
  useLayoutEffect(()=>{
    const previous=previousAof.current;
    previousAof.current=game;
    const key=motionKey(game),heroTurn=game.turn===0 && !game.finished;
    gameAudio.setScope(key);
    if(!previous || previous===game)return;
    const batches=tableEvents(publicMotionSnapshot(previous),publicMotionSnapshot(game),motionKey(previous)!==key);
    if(revealing || mobile.panel){
      aofController.current?.reconcile(key);
      if(revealing)gameAudio.immediate(key,cinematicLeadIn(batches),fast?"fast":"normal",aofAudioOwner);
    } else {
      if(heroTurn)aofController.current?.reconcile(key);
      if(heroTurn)gameAudio.immediate(key,batches.map(batch=>batch.filter(event=>event.type==="DEAL_CARD"||event.type.startsWith("REVEAL_"))),fast?"fast":"normal",aofAudioOwner);
      aofController.current?.enqueue(key,decisionEvents(batches,heroTurn),reduced?"off":fast?"fast":"normal");
    }
    if(heroTurn && (previous.turn!==0 || motionKey(previous)!==key))gameAudio.turn(key,`turn:${game.actionId}`);

  },[game, revealing, mobile.panel, fast, reduced]);
  useEffect(()=>{
    const prior=previousAofPresentation.current;
    previousAofPresentation.current={key:aofAudioKey,step,paid,revealing};
    if(!prior || prior.key!==aofAudioKey || !game.finished)return;
    const mode=reduced?"off":fast?"fast":"normal";
    if(revealing && (step!==prior.step || !prior.revealing)){
      if(step===4)gameAudio.play(aofAudioKey,"river:0","river",mode,aofAudioOwner);
      else gameAudio.play(aofAudioKey,`aof-stage:${step}`,step===0?"showdown":"flip",mode,aofAudioOwner);
    }else if(paid && !prior.paid && prior.revealing){
      gameAudio.play(aofAudioKey,"aof-award","award",mode,aofAudioOwner);
      gameAudio.play(aofAudioKey,"hand-result",handResultCue(game),mode,aofAudioOwner);
    }
  },[game.finished,aofAudioKey,aofAudioOwner,step,paid,revealing,fast,reduced]);
  const nativeAof = mobile.portrait;
  const aofEmphasis=paid && !foldReveal?settledTableEmphasis(game):null;
  const aofRecent = nativeAof ? portraitStreetActions(game).latest : undefined;
  return <main ref={aofShell} className={`aof-shell aof-theme-${theme} ${reduced ? "aof-reduced" : ""} ${mobile.portrait ? "pt-aof" : ""}`} data-panel={mobile.panel} data-live={nativeAof}>
    {mobile.portrait && <PortraitHeader heroTurn={!game.finished && game.turn===0} ui={mobile} title={standard ? "標準 AOF" : boss ? boss.name : "三命 AOF"} meta={`#${game.handNo} · 0.5 / 1 BB · Ante 0.25`} />}
    <header className="aof-header"><div><span>ALL-IN OR FOLD · {standard ? "標準牌桌" : boss ? "BOSS RUN" : "三命 RUN"}</span><h1>AOF · 4 人 · 8BB BUY-IN</h1></div><button onClick={onExit}>返回標準模式</button></header>
    <p className="aof-rules">{standard ? "0.5 / 1BB＋每人0.25BB Ante · 8BB 買入 · 籌碼跨手延續 · 對手爆倉後補入；你爆倉後可重新買入。" : "0.5 / 1BB＋每人0.25BB Ante · 籌碼跨手延續 · 每條命8BB · 爆倉先扣命，用盡三命先出局。"}{saveStatus}</p>
    <details className="aof-bankroll" aria-label="AOF 資金狀態"><summary className="aof-bankroll-summary"><span>Bankroll <b>{fmt(shownBalance)} C</b></span><span>桌上 <b>{!walletOpen && !revealing && !legacy ? "已兌回" : `${fmt(view.players[0].stack)} BB`}</b></span><span>詳細資料</span></summary><div className="aof-bankroll-title"><div><span>CAREER BANKROLL</span><strong>{legacy ? "舊版練習局" : `盲注 ${fmt(careerStake / 2)} / ${fmt(careerStake)} C`}</strong></div><small>{saveStatus}</small></div><div className="aof-bankroll-grid"><div><span>可用 Bankroll</span><b>{fmt(shownBalance)} C</b></div><div><span>桌上可用籌碼</span><b>{!walletOpen && !revealing && !legacy ? "已兌回" : `${fmt(view.players[0].stack)} BB`}</b><small>{legacy ? "練習籌碼" : !walletOpen && !revealing ? "—" : `約 ${fmt(currentStackValue)} C`}</small></div><div><span>本 Run 已投入</span><b>{legacy ? "—" : `${fmt(runInvested)} C`}</b></div><div><span>{walletOpen ? "完手可兌回" : "已兌回"}</span><b>{legacy ? "—" : revealing ? "結算中" : walletOpen ? paid ? `${fmt(currentStackValue)} C` : "完手後計算" : `${fmt(runReturned)} C`}</b></div></div><div className="aof-bankroll-footer"><span>{legacy ? "舊版練習局不計 Bankroll；開始新 Run 後生效。" : paid ? `${walletOpen?"本 Run 暫計（含桌上籌碼）":"本 Run 盈虧"} ${runNet >= 0 ? "+" : ""}${fmt(runNet)} C` : "牌局進行中 · 籌碼投入底池後，完手先計算盈虧"}</span>{canCashOut && onCashOut && <button type="button" onClick={onCashOut}>結束 Run · 兌回 {fmt(currentStackValue)} C</button>}</div>{nextLifeNeeded && !legacy && <p className="aof-life-notice">下一手補命需 {fmt(nextLifeCost)} C · {careerBalance >= nextLifeCost ? "按下一手時扣款" : "餘額不足，無法補命"}</p>}</details>{bankrollMessage && <p className="bankroll-message" role="alert">{bankrollMessage}</p>}
    {paid && !nativeAof && jackpotAmount > 0 && <p className="bankroll-message" role="status">Bankroll 入帳 · 壞運大獎 +{fmt(jackpotAmount)} C · 牌面 {badBeatResult(game)?.board.map(card => `${RANK_LABEL[card.rank] ?? card.rank}${SUIT_GLYPH[card.suit]}`).join(" ")}</p>}<div className="aof-run-strip"><div><span>RUN</span><b>第 {state.runNo ?? 1} 局</b></div><div><span>本局手數</span><b>{state.runHands ?? 0}</b></div><div><span>連勝</span><b>{state.streak ?? 0}</b></div><div><span>娛樂 XP</span><b>{xp}</b></div></div>
    <details className="aof-settings"><summary>動畫、音效及重新開始</summary><div className="aof-playback" aria-label="AOF動畫設定">
      <button aria-pressed={!fast} onClick={() => setFast(false)}>電影節奏</button><button aria-pressed={fast} onClick={() => setFast(true)}>快速</button>
      <button aria-pressed={reduced} onClick={() => setReduced(!reduced)}>減少動態 {reduced ? "ON" : "OFF"}</button>
      <button type="button" aria-pressed={squeezeEnabled} onClick={onToggleSqueeze}>River 觸控揭牌 {squeezeEnabled ? "ON" : "OFF"}</button>
      <small>你未棄牌並進入 All-in 跑牌時，可揭開 River。</small>

      <button className="aof-restart" onClick={restartRun} disabled={!game.finished || revealing}>重新開始 ↻</button>
    </div></details>
    <AudioSettings/>
    {sessionNotice}{paid&&!revealing&&financialSummary?.closed&&<SessionSummary summary={financialSummary} hands={state.runHands}/>}
    {nativeAof ? <><PortraitFelt onSeat={i=>mobile.setPanel("aof-seat-"+i)} view={{
      hand:game.tableId+"-"+game.handNo,pots:paid?game.potSummary:[],board:displayBoard.map(portraitCard),winningBoard:aofEmphasis?.board,potLabel:paid?"原底池":"底池", pot:`${fmt(paid ? game.settledBets.reduce((a,b)=>a+b,0) : view.pot)} BB`, message:foldReveal?"娛樂揭牌 · 假設牌面":revealing?stageLabel:game.log[0] || game.message,
      hint:revealing ? [moment?.title || duel?.title,outs[contenders.indexOf(0)]?.behind ? `${outs[contenders.indexOf(0)].win.length} 反超 outs` : ""].filter(Boolean).join(" · ") : standard?"":`餘下 ${lives[0]} 條命`, seats:view.players.map((p,i)=>({
        ...aofEmphasis?.seats[i],
        bet:p.streetBet && !game.finished ? fmt(p.streetBet)+" BB" : "",
        recent:aofRecent?.actor===i ? p.lastAction : "",
        allIn:p.allIn&&!paid,out:lives[i]===0,showdown:exposed&&!p.folded,
        slot:SEAT_SLOTS[4][i],name:i===boss?.seat ? boss.name : p.name,
        position:tablePosition(game,i),stack:`${fmt(p.stack)} BB`,action:p.lastAction,
        sample:stats[i].hands,
        metrics:[`推牌率 ${hudRate(stats[i].pushes,stats[i].pushOpportunities)}（${stats[i].pushOpportunities} 次機會）`,`跟全押率 ${hudRate(stats[i].calls,stats[i].callOpportunities)}（${stats[i].callOpportunities} 次機會）`],
        stats:exposed && !p.folded && equities.length ? `${view.board.length<4?"估算":""}權益 ${fmt(equities[contenders.indexOf(i)]*100)}%` : mobile.hud && stats[i].hands>0 ? `推 ${hudRate(stats[i].pushes,stats[i].pushOpportunities)} · 跟 ${hudRate(stats[i].calls,stats[i].callOpportunities)}`:"",
        cards:i===0 || exposed && !p.folded || foldReveal && winners.includes(i)?p.hole.map(portraitCard):!p.folded && !paid?p.hole.map(()=>"🂠"):[],folded:p.folded,acting:game.turn===i
      }))}}/>{squeezePending && <RiverSqueeze audioKey={motionKey(game)} card={game.board[4]} mini context={{board:view.board, players:contenders.map(i => ({name:game.players[i].name, hole:game.players[i].hole}))}} onReveal={() => onChange({ ...state, revealStep: 4 })} onSkip={() => onChange({ ...state, revealStep: 5 })} />}</> : <section className={`aof-table ${revealing ? "aof-showdown" : ""} ${revealing && cinematic ? "aof-cinematic" : ""} ${moment && cinematic && revealing ? "aof-destiny" : ""} ${paid && cinematic ? "aof-cinematic-result" : ""}`} aria-label="AOF牌桌">
      {revealing && cinematic && <div className="aof-stage-banner" key={`${game.handNo}-${step}`}><small>SHOWDOWN 2.0</small><strong>{stageLabel}</strong><i><span style={{ width: `${((step+1)/5)*100}%` }} /></i></div>}
      {duel && cinematic && revealing && <div className={`aof-duel-tag ${duel.tone}`} key={`${game.handNo}-${view.board.length}-${duel.title}`}><b>{duel.title}</b><span>{duel.detail}</span></div>}
      {moment && cinematic && revealing && <div className={`aof-moment ${moment.tone}`} key={`${game.handNo}-${view.board.length}-${moment.title}`}><span>✦ 命運時刻</span><strong>{moment.title}</strong><small>{moment.detail}</small>{[0,1,2,3,4,5].map(i => <i key={i} style={{ "--spark": i } as React.CSSProperties} />)}</div>}
      {paid && cinematic && !reduced && <div className="aof-victory-burst" key={`victory-${game.handNo}`} aria-hidden="true">{Array.from({length: 12}, (_, i) => <i key={i} style={{ "--particle": i } as React.CSSProperties} />)}</div>}
      {view.players.map((p,index) => <div key={index} data-motion-seat={index} className={`aof-seat aof-seat-${index} ${game.turn === index ? "acting" : ""} ${p.folded ? "folded" : ""} ${lives[index] === 0 ? "eliminated" : ""} ${!revealing && p.stack > 0 && p.stack <= 3 && lives[index] > 0 ? "aof-short-stack" : ""} ${winners.includes(index) ? "aof-winner" : ""} ${boss?.seat === index ? "aof-boss-seat" : ""}`}>
        <div><b>{boss?.seat === index ? `${boss.name} · ${boss.title}` : p.name}</b><span>{lives[index] === 0 ? "OUT" : tablePosition(game,index)}</span></div><strong>{fmt(p.stack)} BB</strong>
        {!revealing && p.stack > 0 && p.stack <= 3 && lives[index] > 0 && <span className="aof-danger-badge">⚠ 短碼危險</span>}
        {!standard && <div className="aof-lives" aria-label={`${p.name}剩餘${lives[index]}條命`}>{[0,1,2].map(life => <span key={life} className={life < lives[index] ? "live" : "lost"}>♥</span>)}</div>}
        <div className="aof-cards">{p.hole.map((card,i) => {
          const faceUp = index === 0 || exposed && !p.folded || foldReveal && winners.includes(index);
          return <div key={`${game.handNo}-${i}-${faceUp}-${foldReveal}`} className={`${faceUp && index !== 0 && (exposed || foldReveal) ? "aof-flip" : ""} ${winners.includes(index) && winningKeys.has(cardKey(card)) ? "aof-card-used" : ""}`}><CardView card={card} mini hidden={!faceUp} /></div>;
        })}</div>
        <small>{p.lastAction}</small>
        {cinematic && exposed && !p.folded && equities.length > 0 && <span className="aof-equity">{view.board.length < 4 ? "約 " : ""}{(equities[contenders.indexOf(index)]*100).toFixed(1)}% <small>底池權益</small></span>}
        {cinematic && outs[contenders.indexOf(index)]?.behind && <span className="aof-outs-badge">{outs[contenders.indexOf(index)].win.length} 反超 outs · {outs[contenders.indexOf(index)].tie.length} 追平</span>}
        {revealing && step === 1 && !p.folded && <span className="aof-chip-travel">{fmt(game.settledBets[index] ?? 0)}BB</span>}
        {paid && cinematic && !reduced && winners.includes(index) && <span className="aof-award-flight" key={`award-${game.handNo}-${index}`} aria-hidden="true"><i /><i /><i /></span>}
        {winners.includes(index) && <span className="aof-payout">收池 +{fmt(game.showdownAwards ? game.showdownAwards.filter(award => !award.refund && award.winners.includes(index)).reduce((sum, award) => sum + award.share, 0) : p.stack-(game.startingStacks[index]-game.settledBets[index]))}BB</span>}
      </div>)}
      <div className="aof-centre" data-motion-deck><b>{foldReveal ? "娛樂揭牌" : paid ? "本手結束" : `底池 ${fmt(view.pot)}BB`}</b><div className="aof-board">{[0,1,2,3,4].map(i => <div key={`${game.handNo}-${i}-${!!displayBoard[i]}-${foldReveal}`} className={`${displayBoard[i] ? "aof-flip" : ""} ${paid && !foldReveal && displayBoard[i] && winningKeys.has(cardKey(displayBoard[i])) ? "aof-card-used" : ""}`}>{squeezePending && i === 4 ? <RiverSqueeze audioKey={motionKey(game)} card={game.board[4]} mini context={{board:view.board, players:contenders.map(i => ({name:game.players[i].name, hole:game.players[i].hole}))}} onReveal={() => onChange({ ...state, revealStep: 4 })} onSkip={() => onChange({ ...state, revealStep: 5 })} /> : <CardView card={displayBoard[i]} mini />}</div>)}</div><span>{foldReveal ? "假設牌面 · 不計入結果" : revealing ? stageLabel : `第 ${game.handNo} 手`}</span></div>
    </section>}
    {cinematic && exposed && equities.length > 1 && <section className="aof-equity-bars" aria-label="攤牌即時底池權益"><div><strong>底池權益</strong><small>{view.board.length < 4 ? "模擬估算" : "完整枚舉"} · 平分計入</small></div>{contenders.map((index, i) => <div className="aof-equity-row" key={index}><span>{game.players[index].name}</span><div className="aof-equity-track"><i style={{ width: `${Math.max(0, Math.min(100, equities[i] * 100))}%`, "--equity-color": ["#e7bd6c", "#77d8c2", "#8da9eb", "#df8e94"][i % 4] } as React.CSSProperties} /></div><b>{(equities[i] * 100).toFixed(1)}%</b></div>)}<p>按已亮底牌及目前公用牌計算；邊池實際分配可有不同。</p></section>}
    {outs.some(o => o.behind) && <section className="aof-outs-panel" aria-label="落後玩家的outs"><h2>{view.board.length === 3 ? "等 Turn" : "等 River"} · 落後方 OUTS</h2>{outs.map((o,i) => o.behind ? <div className="aof-outs-row" key={contenders[i]}><strong>{PLAYER_NAMES[contenders[i]]} · 反超 {o.win.length} 張／追平 {o.tie.length} 張</strong>{o.win.length > 0 && <div><b>反超</b>{o.win.map(c => <span className={c.suit === "h" || c.suit === "d" ? "red" : ""} key={cardKey(c)}>{RANK_LABEL[c.rank] ?? c.rank}{SUIT_GLYPH[c.suit]}</span>)}</div>}{o.tie.length > 0 && <div><b>追平</b>{o.tie.map(c => <span className={c.suit === "h" || c.suit === "d" ? "red" : ""} key={cardKey(c)}>{RANK_LABEL[c.rank] ?? c.rank}{SUIT_GLYPH[c.suit]}</span>)}</div>}{o.win.length+o.tie.length === 0 && <p>{view.board.length === 3 ? "下一張未能直接反超或追平；仍可能靠兩張連續好牌逆轉。" : "已無反超或追平嘅 River 牌。"}</p>}</div> : null)}<p>按目前牌型判定落後；列出下一張能超越全部對手或並列第一嘅牌。{view.board.length === 3 ? "Flop outs只代表Turn暫時領先，River仍可能被反超；不包括兩張連續好牌嘅組合。" : "Turn outs代表River最終結果。"}未揭底牌視為未知。</p></section>}
    {foldReveal && <p className="aof-fold-note">娛樂揭牌顯示收池 AI 嘅底牌及同一副牌嘅假設 runout；正式牌局已於你棄牌時完結，牌面不影響盈虧、命數或統計。</p>}
    <p className="aof-message" aria-live="polite">{revealing ? `${stageLabel} · 等待揭牌…` : foldReveal ? `${PLAYER_NAMES[game.winners[0]]} 亮牌 · 睇下如果繼續會發生咩事` : paid ? game.message : game.turn === 0 ? `輪到你 · ${facingAllIn && !canRaiseAllIn ? "跟全押" : "全押"}投入 ${fmt(game.players[0].stack)} BB · 餘下 0 BB` : `${game.players[game.turn ?? 0].name} 正在思考…`}</p>
    {nativeAof && paid && <section className="pt-settlement">
      <strong>{handNet(game,"BB")}</strong>{actionButtons}<p>{portraitResult(game,"BB")}</p>
      {jackpotAmount>0 && <small>Bankroll 入帳 · 壞運大獎 +{fmt(jackpotAmount)} C · {badBeatResult(game)?.board.map(portraitCard).join(" ")}</small>}
      <small>{!standard && `餘下 ${lives[0]} 條命 · `}{legacy?"練習桌":nextLifeNeeded?`補命 ${fmt(nextLifeCost)} C`:walletOpen?`桌上可兌回 ${fmt(currentStackValue)} C`:`已兌回 ${fmt(runReturned)} C`}</small>
      <details key={game.handNo}><summary>派彩明細</summary>{game.potSummary.map((line,i)=><p key={i}>{line}</p>)}</details>
    </section>}
    {!(nativeAof && paid) && actionButtons}
    {!standard && <section className={`aof-boss-panel ${boss ? "active" : ""}`} aria-label="AOF Boss Run">
      <div className="aof-boss-head"><div><span>BOSS RUN</span><h2>{boss ? `第 ${(state.bossStage ?? 0)+1} 關 · ${boss.name}` : "挑戰三位 Boss"}</h2></div><strong>{state.bossCycles ?? 0} 冠</strong></div>
      <div className="aof-boss-map">{AOF_BOSSES.map((item,index) => <div key={item.id} className={`${boss ? index < (state.bossStage ?? 0) ? "cleared" : "" : (state.bossTrophies ?? []).includes(item.id) ? "cleared" : ""} ${boss && index === (state.bossStage ?? 0) ? "current" : ""}`}><i>{index+1}</i><span>{item.name}</span><small>{item.title}</small></div>)}</div>
      {boss ? <div className="aof-boss-card"><div className="aof-boss-avatar">♛</div><div><b>{boss.name} · {boss.title}</b><p>{boss.style} Boss 只改變公開可見嘅策略傾向，牌序與勝率完全不變。</p></div></div>
        : <><p>由石牆、赤狐到夜王，連續完成三個三命 Run 即可奪冠。每關使用真實牌局規則，沒有加權抽牌。</p><button className="aof-boss-start" disabled={!bossCanStart} onClick={startBoss}>{bossCanStart ? "開始 Boss Run" : "本手完結後開始"}</button></>}
      {paid && state.runFinished && state.bossLastResult && <div className={`aof-boss-result ${state.bossLastResult}`}><b>{state.bossLastResult === "complete" ? "三王擊破 · Boss Run 冠軍！" : state.bossLastResult === "win" ? `擊破 ${AOF_BOSSES[state.bossLastStage ?? 0].name}！` : `${AOF_BOSSES[state.bossLastStage ?? 0].name} 守住關卡`}</b><span>{state.bossLastResult === "loss" ? "下一局可原關重試" : state.bossLastResult === "complete" ? "+25 XP · 已記錄冠軍次數" : "+12 XP · 下一關已解鎖"}</span></div>}
      {boss && paid && state.runFinished && <button className="aof-boss-exit" onClick={() => onChange({ ...state, bossActive: false, bossStage: 0, bossLastResult: undefined, bossLastStage: undefined })}>返回一般三命 Run</button>}
    </section>}
    {paid && state.runFinished && <section className="aof-run-result"><span>RUN 完結</span><h2>{state.cashOutEarly ? standard ? "已結束牌桌並兌回籌碼" : "已結束 Run 並兌回籌碼" : standard ? "籌碼用盡，可以重新買入" : lives[0] > 0 ? "你成為最後生還者！" : "你嘅三條命已用盡"}</h2><p>第 {state.runNo ?? 1} 局共完成 {state.runHands ?? 0} 手 · 最高連勝 {state.bestStreak ?? 0} · 累積 {xp} XP</p></section>}
    {winningHands.length > 0 && <section className="aof-winning-hands"><h2>{winners.length > 1 ? "平分底池" : "勝出牌型"}</h2>{winningHands.map(h => <div key={h.index}><strong>{PLAYER_NAMES[h.index]} · {h.label}</strong><div>{h.cards.map(c => <CardView key={cardKey(c)} card={c} mini />)}</div></div>)}</section>}
    {exposed && equities.length > 0 && <p className="aof-equity-note">百分比包含平分底池份額；翻牌前／Flop 為600次模擬，Turn／River 為完整枚舉。只根據已揭底牌及當前公共牌，未揭牌不參與計算。</p>}
    {hint && game.turn === 0 && <p className="aof-advice">估算建議：{advice.jam ? facingAllIn && !canRaiseAllIn ? "跟全押" : "全押" : "棄牌"}。{advice.reason}只使用你嘅底牌及公開行動；並非精確GTO。</p>}
    <section className="aof-panel aof-collection"><div className="aof-collection-head"><div><span>169 STARTING HANDS</span><h2>起手牌收藏冊</h2><p>{discovered} / 169 已發現 · 累積 {totalDeals} 次</p></div><div className="aof-collection-ring" style={{ "--progress": `${discovered/169*360}deg` } as React.CSSProperties}><b>{Math.round(discovered/169*100)}%</b></div></div>
      <button className="aof-collection-toggle" aria-expanded={collectionOpen} onClick={() => setCollectionOpen(!collectionOpen)}>{collectionOpen ? "收起收藏冊" : "打開 13 × 13 收藏冊"}</button>
      {collectionOpen && <><div className="aof-collection-grid" role="grid" aria-label="169款德州撲克起手牌">
        <i className="corner" />{AOF_RANKS.map(rank => <i key={`top-${rank}`}>{RANK_LABEL[rank] ?? rank}</i>)}
        {AOF_RANKS.map((rank,row) => <span className="aof-collection-row" key={`row-${rank}`}><i>{RANK_LABEL[rank] ?? rank}</i>{AOF_RANKS.map((_,column) => { const key = aofMatrixKey(row,column); const entry = collection[key]; return <button type="button" role="gridcell" aria-label={`${key}，${entry ? `獲發${entry.dealt}次，勝出${entry.wins}次` : "未發現"}`} className={`${entry ? "found" : ""} ${entry?.wins ? "won" : ""} ${selectedHand === key ? "selected" : ""}`} onClick={() => setSelectedHand(key)} key={key}><b>{key}</b>{entry && <small>{entry.dealt}</small>}</button>; })}</span>)}
      </div>{selectedHand && <div className="aof-collection-detail"><b>{selectedHand}</b><span>{selectedEntry ? `獲發 ${selectedEntry.dealt} 次 · 勝出 ${selectedEntry.wins} 次 · 勝率 ${Math.round(selectedEntry.wins/selectedEntry.dealt*100)}%` : "尚未獲發呢款起手牌"}</span></div>}<p>對角線係口袋對子；右上為同花，左下為非同花。每次真正獲發即永久收錄，Fold 亦會保留。</p></>}
    </section>
    <section className="aof-panel aof-rewards"><div className="aof-reward-head"><div><span>外觀獎勵</span><h2>娛樂等級 {Math.floor(xp/25)+1}</h2></div><strong>{xp} XP</strong></div><div className="aof-xp-track"><i style={{ width: `${rewardProgress}%` }} /></div><p>{nextTheme ? `再取得 ${nextTheme.unlock-xp} XP 解鎖「${nextTheme.label}」` : "所有牌桌主題已解鎖"}</p><div className="aof-theme-picker">{AOF_THEMES.map(item => { const available = unlocked.includes(item.id); return <button key={item.id} disabled={!available} aria-pressed={theme === item.id} onClick={() => available && onChange({ ...state, theme: item.id })}>{available ? item.label : `${item.unlock} XP`}</button>; })}</div></section>
    <section className="aof-panel aof-highlights"><div className="aof-reward-head"><div><span>SESSION REEL</span><h2>牌局精華</h2></div><strong>{visibleHighlights.length}</strong></div>{visibleHighlights.length ? <div>{visibleHighlights.slice(0,6).map(item => <article className={item.tone} key={item.id}><b>#{item.hand}</b><span><strong>{item.title}</strong><small>{item.detail}</small></span></article>)}</div> : <p>完成牌局後，反勝、多人 All-in、罕見牌型及出局時刻會自動收錄。</p>}</section>
    <section className="aof-panel"><h2>AOF Session</h2><p>實際 {fmt(latest?.actual ?? 0)}BB · All-in EV 估算 {fmt(latest?.allInEv ?? 0)}BB{revealing ? " · 揭牌後更新" : ""}</p><ProfitChart points={view.profits} /><div className="aof-stats"><table><thead><tr><th>玩家</th><th>手數</th><th>盈虧 BB</th><th>推牌率</th><th>跟全押率</th></tr></thead><tbody>{stats.map((s,i) => <tr key={i} data-aof-seat={i}><td>{PLAYER_NAMES[i]}</td><td>{s.hands}</td><td>{fmt(s.profit)}</td><td>{s.pushOpportunities ? `${statPercent(s.pushes,s.pushOpportunities)}%` : "—"}</td><td>{s.callOpportunities ? `${statPercent(s.calls,s.callOpportunities)}%` : "—"}</td></tr>)}</tbody></table></div><p>推牌率只計未有人全押嘅機會；跟全押率只計面對全押嘅機會。{standard ? "對手爆倉後補回 8BB；你爆倉後可再買入。" : "每條命爆倉後補回8BB，補碼本身不計盈虧。"}標準桌統計不受影響。</p></section>
  </main>;
}

function CardView({ card, hidden = false, mini = false, emphasis }: { card?: Card; hidden?: boolean; mini?: boolean; emphasis?:"winning"|"unused" }) {
  if (hidden) return <div className={`card card-back ${mini ? "mini-card" : ""}`} role="img" aria-label="隱藏的牌"><span aria-hidden="true">8</span></div>;
  if (!card) return <div className={`card card-empty ${mini ? "mini-card" : ""}`} aria-hidden="true" />;
  const red = card.suit === "h" || card.suit === "d";
  return <div className={`card ${red ? "red" : "black"} ${mini ? "mini-card" : ""} ${emphasis?`card-${emphasis}`:""}`} aria-label={`${RANK_LABEL[card.rank] ?? card.rank}${SUIT_GLYPH[card.suit]}`}><b>{RANK_LABEL[card.rank] ?? card.rank}</b><span>{SUIT_GLYPH[card.suit]}</span></div>;
}

function EvComparison({ evs, compact = false }: { evs?: ActionEv[]; compact?: boolean }) {
  if (!evs?.length) return null;
  const max = Math.max(...evs.map(item => item.ev));
  const min = Math.min(...evs.map(item => item.ev));
  const spread = Math.max(.25, max - min);
  return <section className={`ev-comparison ${compact ? "compact" : ""}`} aria-label="Fold Call Raise EV比較器">
    <div className="ev-title"><span>FOLD / CALL / RAISE</span><b>估算 EV 比較</b><small>信心度：{evs[0].confidence}</small></div>
    <div className="ev-list">{evs.map(item => <div className={`ev-row ${item.best ? "best" : ""}`} key={item.action}>
      <div><b>{item.label}</b><small>{item.size || "即時決定"}</small></div>
      <span className="ev-bar"><i style={{ width: `${18 + ((item.ev - min) / spread) * 82}%` }} /></span>
      <strong>{item.ev >= 0 ? "+" : ""}{fmt(item.ev)}BB</strong>
      <em>{item.best ? "最佳" : `損失 ${fmt(item.loss)}BB`}</em>
    </div>)}</div>
  </section>;
}

function ProfitChart({ points }: { points: ProfitPoint[] }) {
  const width = 320;
  const height = 158;
  const left = 38;
  const right = 10;
  const top = 12;
  const bottom = 25;
  if (!points.length) return <div className="profit-empty"><span>↗</span><b>完成第一手後顯示</b><small>全押 EV 為模擬估算</small></div>;

  const plotted = [{ hand: 0, actual: 0, allInEv: 0, hadAllIn: false }, ...points];
  const values = plotted.flatMap(point => [point.actual, point.allInEv, 0]);
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const spread = Math.max(4, rawMax - rawMin);
  const minY = rawMin - spread * 0.12;
  const maxY = rawMax + spread * 0.12;
  const maxHand = Math.max(1, plotted[plotted.length - 1].hand);
  const x = (hand: number) => left + (hand / maxHand) * (width - left - right);
  const y = (value: number) => top + ((maxY - value) / (maxY - minY)) * (height - top - bottom);
  const line = (key: "actual" | "allInEv") => plotted.map(point => `${x(point.hand).toFixed(1)},${y(point[key]).toFixed(1)}`).join(" ");
  const ticks = [maxY, (maxY + minY) / 2, minY];

  return <div className="profit-chart-wrap">
    <svg className="profit-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="每手累積實際盈虧及 All-in EV 估算曲線">
      {ticks.map((tick, index) => <g key={index}><line x1={left} x2={width - right} y1={y(tick)} y2={y(tick)} className="chart-grid" /><text x={left - 6} y={y(tick) + 3} textAnchor="end">{tick >= 0 ? "+" : ""}{tick.toFixed(0)}</text></g>)}
      {minY < 0 && maxY > 0 && <line x1={left} x2={width - right} y1={y(0)} y2={y(0)} className="chart-zero" />}
      <polyline points={line("allInEv")} className="curve curve-ev" />
      <polyline points={line("actual")} className="curve curve-actual" />
      <circle cx={x(points[points.length - 1].hand)} cy={y(points[points.length - 1].allInEv)} r="3" className="curve-dot dot-ev" />
      <circle cx={x(points[points.length - 1].hand)} cy={y(points[points.length - 1].actual)} r="3" className="curve-dot dot-actual" />
      <text x={left} y={height - 6} textAnchor="start">0</text><text x={width - right} y={height - 6} textAnchor="end">第 {maxHand} 手</text>
    </svg>
  </div>;
}

function buildHandRecord(game: Game, decisions: CoachReview[], mode: GameMode): HandRecord {
  const result = allInEvDelta(game);
  return {
    id: `${game.tableId}-${game.handNo}`,
    handNo: game.handNo,
    completedAt: Date.now(),
    tableSize: game.players.length,
    favourite: false,
    heroHole: [...game.players[0].hole],
    playerHoles: game.players.map(player => [...player.hole]),
    finalFolded: game.players.map(player => player.folded),
    board: [...game.board],
    winners: [...game.winners],
    message: game.message,
    potSummary: [...game.potSummary],
    runoutBoards: game.runoutBoards?.map(board => board.map(card => ({ ...card }))),
    frames: game.timeline.map(frame => ({ ...frame, board: [...frame.board], players: frame.players.map(player => ({ ...player })) })),
    decisions: [...decisions].sort((a, b) => a.actionId - b.actionId),
    aiDecisions: [...(game.aiDecisions ?? [])],
    actualProfit: result.actualDelta,
    allInEvProfit: result.adjustedDelta,
    unit: mode === "tournament" ? "籌碼" : "BB",
  };
}

// Validate required runtime fields before accepting a backup. Optional fields added by later versions
// (timeline, animation data, runout details and tournament metadata) remain backward-compatible.
function validSavedGame(value:unknown): value is Game {
  if(!value||typeof value!=="object")return false;
  const g=value as Game,n=g.players?.length;
  const card=(c:Card)=>!!c&&Number.isInteger(c.rank)&&c.rank>=2&&c.rank<=14&&["s","h","d","c"].includes(c.suit);
  const amounts=(v:unknown)=>Array.isArray(v)&&v.length===n&&v.every(x=>typeof x==="number"&&Number.isFinite(x)&&x>=0);
  const seat=(v:unknown)=>Number.isInteger(v)&&Number(v)>=0&&Number(v)<n;
  return Array.isArray(g.players)&&n>=2&&n<=8&&typeof g.tableId==="string"&&g.tableId.length>0&&Number.isInteger(g.handNo)&&g.handNo>0&&
    ["preflop","flop","turn","river","showdown"].includes(g.street)&&typeof g.finished==="boolean"&&
    (g.turn===null||seat(g.turn))&&seat(g.button)&&seat(g.sb)&&seat(g.bb)&&
    Array.isArray(g.deck)&&g.deck.every(card)&&Array.isArray(g.board)&&g.board.length<=5&&g.board.every(card)&&
    g.players.every((p,i)=>!!p&&p.id===i&&typeof p.name==="string"&&Array.isArray(p.hole)&&p.hole.length<=2&&p.hole.every(card)&&typeof p.lastAction==="string"&&
      [p.stack,p.streetBet,p.totalBet].every(x=>Number.isFinite(x)&&x>=0)&&typeof p.folded==="boolean"&&typeof p.allIn==="boolean")&&
    amounts(g.startingStacks)&&amounts(g.rebuysUsed)&&Array.isArray(g.pending)&&g.pending.length===n&&g.pending.every(p=>typeof p==="boolean")&&
    Array.isArray(g.handTrackers)&&g.handTrackers.length===n&&g.handTrackers.every(Boolean)&&
    Array.isArray(g.log)&&g.log.every(x=>typeof x==="string")&&Array.isArray(g.winners)&&g.winners.every(seat)&&Array.isArray(g.potSummary)&&g.potSummary.every(x=>typeof x==="string")&&
    Array.isArray(g.settledBets)&&(g.settledBets.length===0||amounts(g.settledBets))&&
    (g.timeline===undefined||Array.isArray(g.timeline)&&g.timeline.every(f=>f&&Array.isArray(f.board)&&f.board.every(card)&&Array.isArray(f.players)&&f.players.length===n&&f.players.every(p=>p&&typeof p.lastAction==="string")&&(f.actor===null||seat(f.actor))))&&
    (g.runoutBoards===undefined||Array.isArray(g.runoutBoards)&&g.runoutBoards.length>=1&&g.runoutBoards.length<=3&&g.runoutBoards.every(b=>Array.isArray(b)&&b.length===5&&b.every(card)))&&
    (g.showdownAwards===undefined||Array.isArray(g.showdownAwards)&&g.showdownAwards.every(a=>a&&Number.isInteger(a.run)&&a.run>=0&&a.run<3&&Number.isInteger(a.layer)&&a.layer>=0&&Number.isFinite(a.amount)&&a.amount>=0&&Number.isFinite(a.share)&&a.share>=0&&Array.isArray(a.winners)&&a.winners.length>0&&a.winners.every(seat)))&&
    typeof g.message==="string"&&Number.isInteger(g.actionId)&&g.actionId>=0&&Number.isFinite(g.currentBet)&&g.currentBet>=0&&Number.isFinite(g.minRaise)&&g.minRaise>0;
}

function isSavedPokerState(value: unknown): value is SavedPokerState {
  if (!value || typeof value !== "object") return false;
  const state = value as Partial<SavedPokerState>;
  if ((state.version !== 1 && state.version !== 2) || !Number.isFinite(state.savedAt) || !state.game || !Array.isArray(state.game.players) || state.game.players.length < 2 || state.game.players.length > 8 || !Array.isArray(state.game.deck) || !Array.isArray(state.game.board) || !Array.isArray(state.sessions) || state.sessions.length < state.game.players.length || !Array.isArray(state.handHistory)) return false;
  if(!validSavedGame(state.game))return false;
  if(state.aof!=null&&(!validSavedGame(state.aof.game)||!Array.isArray(state.aof.profits)||!Array.isArray(state.aof.stats)||state.aof.stats.length!==state.aof.game.players.length||!state.aof.stats.every(stat=>stat&&Number.isFinite(stat.hands))))return false;
  if (!state.game.players.every(player => player && typeof player === "object" && Number.isFinite(player.stack) && player.stack >= 0 && Array.isArray(player.hole))) return false;
  if (!state.sessions.every(stats => stats && typeof stats === "object" && Number.isFinite(stats.hands))) return false;
  if (!state.handHistory.every(hand => hand && typeof hand === "object" && typeof hand.id === "string" && Array.isArray(hand.frames))) return false;
  return true;
}

function isRecoverablePokerState(value: unknown): value is SavedPokerState {
  if (!isSavedPokerState(value)) return false;
  try {
    const wallet = restoreCareerWallet(value.career, value.version === 1);
    if (value.mtt !== undefined && value.mtt !== null && !isMttField(value.mtt)) return false;
    if (wallet.tournament?.bounty && wallet.tournament.tableSize === MTT_ENTRIES && wallet.tournament.id === value.game.tableId && !value.mtt?.bounty) return false;
    if (value.mtt?.bounty) {
      const bounty = value.mtt.bounty;
      const entry = wallet.transactions.find(tx => tx.id === `tournament:${bounty.sessionId}:entry`);
      if (bounty.sessionId !== value.game.tableId || !entry?.bounty || entry.mode !== "tournament" || bounty.cents !== Math.round(-entry.amount * 10)) return false;
    }
    return true;
  } catch { return false; }
}

function HandFilterPanel({ filter, onChange, currentPosition, tableSize = 8 }: { filter: HandFilter; onChange: (next: HandFilter) => void; currentPosition?: TablePosition; tableSize?: number }) {
  const [editingPosition, setEditingPosition] = useState<TablePosition>(currentPosition ?? "BTN");
  const activeHands = filter.scope === "position" ? filter.positionHands[editingPosition] : filter.hands;
  const selected = new Set(activeHands);
  const percent = rangePercent(activeHands);
  const currentHands = handsForPosition(filter, currentPosition);
  const currentPercent = rangePercent(currentHands);
  const canEnable = filter.scope === "global" ? filter.hands.length > 0 : RANGE_POSITIONS.some(position => filter.positionHands[position].length > 0);
  const setActiveHands = (hands: string[]) => {
    const enabled = filter.enabled && (filter.scope === "global" ? hands.length > 0 : true);
    if (filter.scope === "global") onChange({ ...filter, enabled, hands });
    else onChange({ ...filter, enabled, positionHands: { ...filter.positionHands, [editingPosition]: hands } });
  };
  return <details className="hand-filter-panel">
    <summary><span><b>起手牌篩選</b><small>{filter.enabled ? filter.scope === "position" ? `按位置 ON${currentPosition ? ` · 本手 ${currentPosition} 約 ${currentPercent}%` : " · 8 個獨立 range"}` : `全位置 ON · 約 ${percent}% range` : "已關閉 · 由你決定每手牌"}</small></span><span className="hand-filter-open">設定</span></summary>
    <div className="hand-filter-content">{!canEnable && <p>先選擇起手牌範圍</p>}
      <label className="hand-filter-switch"><input type="checkbox" checked={filter.enabled} disabled={!canEnable} onChange={event => onChange({ ...filter, enabled: event.target.checked })} /><span>啟用自動棄牌</span></label>
      <p>適用於 Cash Game 同錦標賽翻牌前、你第一次行動；不在範圍內就自動 Fold，結束後自動開下一手。盲注仍會扣除；符合範圍嘅手牌由你自行操作。AOF 不受影響。</p>
      <div className="hand-filter-scope" role="group" aria-label="選擇起手牌範圍模式">
        <button type="button" className={filter.scope === "global" ? "selected" : ""} aria-pressed={filter.scope === "global"} onClick={() => onChange({ ...filter, scope: "global", enabled: filter.enabled && filter.hands.length > 0 })}>全位置共用</button>
        <button type="button" className={filter.scope === "position" ? "selected" : ""} aria-pressed={filter.scope === "position"} onClick={() => onChange({ ...filter, scope: "position" })}>按位置設定</button>
      </div>
      {filter.scope === "position" && <>
        <div className="hand-filter-position-tabs" role="tablist" aria-label="選擇要編輯嘅位置">
          {RANGE_POSITIONS.map(position => <button type="button" role="tab" key={position} className={`${editingPosition === position ? "selected" : ""} ${currentPosition === position ? "current" : ""}`} aria-selected={editingPosition === position} onClick={() => setEditingPosition(position)}><b>{position}</b><small>{rangePercent(filter.positionHands[position])}%</small></button>)}
        </div>
        <div className="hand-filter-position-note"><span>正在編輯 <b>{editingPosition}</b>{currentPosition === editingPosition ? " · 本手位置" : ""}</span><button type="button" onClick={() => onChange({ ...filter, positionHands: positionRangePresets(tableSize) })}>載入建議位置 ranges</button></div>
      </>}
      <div className="hand-filter-presets" role="group" aria-label="快捷起手牌範圍">
        {[10, 25, 40, 100].map(size => <button type="button" key={size} onClick={() => setActiveHands(rangePreset(size))}>約 {size}%</button>)}
        <button type="button" onClick={() => setActiveHands([])}>清空{filter.scope === "position" ? ` ${editingPosition}` : ""}</button>
      </div>
      <div className="hand-filter-description"><span>{filter.scope === "position" ? `${editingPosition} · ` : ""}已選 {activeHands.length}/169 格 · 約 {percent}% 組合</span><span>點擊牌型自訂 · 同花 s ／非同花 o</span></div>
      <div className="hand-filter-scroll"><div className="hand-filter-matrix" role="group" aria-label="169 種起手牌範圍">
        {RANGE_RANKS.map((_, row) => RANGE_RANKS.map((__, column) => {
          const code = rangeCell(row, column);
          return <button type="button" key={code} className={`${selected.has(code) ? "selected" : ""} ${row === column ? "pair" : row < column ? "suited" : "offsuit"}`} aria-pressed={selected.has(code)} aria-label={`${code} ${selected.has(code) ? "已選" : "未選"}`} onClick={() => {
            const hands = selected.has(code) ? activeHands.filter(hand => hand !== code) : [...activeHands, code];
            setActiveHands(hands);
          }}>{code}</button>;
        }))}
      </div></div>
      <small>快捷範圍按起手牌強度估算，唔係求解器 GTO 表。</small>
    </div>
  </details>;
}

function decisionActionLabel(decision: CoachReview) {
  if (decision.action === "fold") return "棄牌";
  if (decision.action === "raise") return "加注";
  if (decision.action === "checkcall") return /你選擇過牌/.test(decision.detail) ? "過牌" : "跟注";
  return (["棄牌", "過牌", "跟注", "加注"].find(label => decision.detail.includes(`你選擇${label}`)) ?? "其他");
}

function LeakBucketList({ title, items, totalLoss }: { title: string; items: Array<{ label: string; count: number; loss: number }>; totalLoss: number }) {
  return <section className="leak-breakdown"><div className="panel-title"><h3>{title}</h3><span>累積損失</span></div>{items.length ? items.slice(0, 6).map(item => <div className="leak-bar-row" key={item.label}><div><span>{item.label}</span><small>{item.count} 個決定</small></div><div className="leak-bar"><i style={{ width: `${Math.max(5, Math.min(100, totalLoss ? item.loss / totalLoss * 100 : 0))}%` }} /></div><b>−{fmt(item.loss)}BB</b></div>) : <p className="decision-empty">未有足夠資料。</p>}</section>;
}

function buildPracticePlan(history: HandRecord[]): PracticePlan {
  const decisions = history.flatMap(hand => hand.decisions);
  if (!decisions.length) return { label: "基礎決策診斷", reason: "未有足夠牌局資料，先用翻牌前、單挑池及河牌常見局面建立基準。", kinds: ["btn_open", "blind_defence", "flop_cbet", "turn_barrel", "river_bluffcatch"] };
  const totals = new Map<string, { street: Street; action: string; loss: number }>();
  decisions.forEach(decision => {
    const action = decisionActionLabel(decision);
    const key = `${decision.street}-${action}`;
    const item = totals.get(key) ?? { street: decision.street, action, loss: 0 };
    item.loss += decision.evLoss;
    totals.set(key, item);
  });
  const worst = [...totals.values()].sort((a, b) => b.loss - a.loss)[0];
  const kinds: ScenarioKind[] = worst.street === "preflop"
    ? worst.action === "棄牌" ? ["blind_defence", "btn_open", "vs_threebet"] : ["btn_open", "vs_threebet", "blind_defence"]
    : worst.street === "flop" ? worst.action === "加注" ? ["face_checkraise", "multiway_flop", "flop_cbet"] : ["flop_cbet", "face_checkraise", "multiway_flop"]
    : worst.street === "turn" ? ["turn_barrel", "face_checkraise", "flop_cbet"]
    : ["river_bluffcatch", "river_overbet", "turn_barrel"];
  return {
    label: `${STREET_LABEL[worst.street]} · ${worst.action}漏洞`,
    reason: `呢類決定累積估算損失 ${fmt(worst.loss)}BB；系統會按比例混合相關常見局面，生成10題專屬練習。`,
    kinds,
  };
}

function LeakFinderModal({ onClose }: { history: HandRecord[]; onOpenHand: (id: string) => void; onStartPractice: (plan: PracticePlan) => void; onClose: () => void }) {
  return <div className="review-overlay" role="dialog" aria-modal="true" aria-label="打法分析">
    <section className="review-modal leak-modal"><header className="review-header"><div><span>LEAK FINDER</span><h2>打法分析暫停</h2></div><button onClick={onClose} aria-label="關閉">×</button></header><div className="leak-content"><p>舊版漏洞分析依賴未經充分驗證嘅 EV loss，暫時停用。你仍然可以重播牌局及使用情境練習。</p></div></section>
  </div>;
}

function makeScenarioGame(kind: ScenarioKind, sequence: number) {
  const rng = seededRandom(91001 + sequence * 8191 + Object.keys(SCENARIO_INFO).indexOf(kind) * 131);
  const size = kind === "btn_open" ? 6 : kind === "multiway_flop" ? 3 : 2;
  const button = kind === "blind_defence" ? 1 : 0;
  const base = newHand(Array(size).fill(100), button, sequence, rng, Array(size).fill(0), `training-${kind}`);
  const players = base.players.map(player => ({ ...player }));
  let board: Card[] = [];
  let deck = [...base.deck];
  let street: Street = "preflop";
  let currentBet = 1;
  let minRaise = 1;
  let preflopRaises = 0;
  let prompt = SCENARIO_INFO[kind].prompt;

  const dealBoard = (count: number) => { board = deck.slice(-count); deck = deck.slice(0, -count); };

  if (kind === "blind_defence") {
    players[1] = { ...players[1], stack: 97.5, streetBet: 2.5, totalBet: 2.5, lastAction: "加注至 2.5" };
    players[0] = { ...players[0], stack: 99, streetBet: 1, totalBet: 1, lastAction: "BB 1" };
    currentBet = 2.5; minRaise = 1.5; preflopRaises = 1;
  } else if (kind === "vs_threebet") {
    players[0] = { ...players[0], stack: 97.5, streetBet: 2.5, totalBet: 2.5, lastAction: "開池至 2.5" };
    players[1] = { ...players[1], stack: 91, streetBet: 9, totalBet: 9, lastAction: "3-bet至 9" };
    currentBet = 9; minRaise = 6.5; preflopRaises = 2;
  } else if (kind === "flop_cbet") {
    dealBoard(3); street = "flop";
    players[0] = { ...players[0], stack: 97, streetBet: 0, totalBet: 3, lastAction: "翻牌前加注者" };
    players[1] = { ...players[1], stack: 97, streetBet: 0, totalBet: 3, lastAction: "過牌" };
    currentBet = 0; minRaise = 1; preflopRaises = 1;
    prompt = "單加注底池，對手翻牌過牌；比較過牌同不同c-bet策略。";
  } else if (kind === "face_checkraise") {
    dealBoard(3); street = "flop";
    players[0] = { ...players[0], stack: 92, streetBet: 5, totalBet: 8, lastAction: "C-bet 5" };
    players[1] = { ...players[1], stack: 82, streetBet: 15, totalBet: 18, lastAction: "Check-raise至15" };
    currentBet = 15; minRaise = 10; preflopRaises = 1;
    prompt = "你c-bet 5BB後被check-raise至15BB；決定棄牌、跟注或再加注。";
  } else if (kind === "turn_barrel") {
    dealBoard(4); street = "turn";
    players[0] = { ...players[0], stack: 90, streetBet: 0, totalBet: 10, lastAction: "翻牌下注獲跟注" };
    players[1] = { ...players[1], stack: 90, streetBet: 0, totalBet: 10, lastAction: "轉牌過牌" };
    currentBet = 0; minRaise = 1; preflopRaises = 1;
    prompt = "20BB底池，翻牌c-bet獲跟注，轉牌對手再過牌；比較check同second barrel。";
  } else if (kind === "river_bluffcatch") {
    dealBoard(5); street = "river";
    players[0] = { ...players[0], stack: 87, streetBet: 0, totalBet: 13, lastAction: "過牌" };
    players[1] = { ...players[1], stack: 75, streetBet: 12, totalBet: 25, lastAction: "下注 12" };
    currentBet = 12; minRaise = 12; preflopRaises = 1;
    prompt = `河牌面對12BB下注；底池目前${fmt(players[0].totalBet + players[1].totalBet)}BB。`;
  } else if (kind === "river_overbet") {
    dealBoard(5); street = "river";
    players[0] = { ...players[0], stack: 90, streetBet: 0, totalBet: 10, lastAction: "河牌過牌" };
    players[1] = { ...players[1], stack: 65, streetBet: 25, totalBet: 35, lastAction: "Overbet 25" };
    currentBet = 25; minRaise = 25; preflopRaises = 1;
    prompt = "20BB底池面對25BB（125%池）河牌overbet；用blocker同最低防守頻率判斷。";
  } else if (kind === "multiway_flop") {
    dealBoard(3); street = "flop";
    players.forEach((player, index) => { players[index] = { ...player, stack: 97, streetBet: 0, totalBet: 3, lastAction: index === 0 ? "輪到你" : "過牌" }; });
    currentBet = 0; minRaise = 1; preflopRaises = 1;
    prompt = "三人單加注底池，兩位對手過牌；多人池需要更強value同更低bluff頻率。";
  }
  const game: Game = { ...base, players, board, deck, street, currentBet, minRaise, preflopRaises, turn: 0, pending: players.map((_, index) => index === 0), message: prompt, timeline: [], aiDecisions: [] };
  return { ...game, timeline: [captureFrame(game, prompt, null)] };
}

function ScenarioTrainer({ plan, onClose, reviewTopic }: { plan: PracticePlan | null; onClose: () => void; reviewTopic?: { kind: ReplayTopic; fallback: boolean } }) {
  const initialKind = reviewTopic?.kind ?? plan?.kinds[0] ?? "btn_open";
  const [kind, setKind] = useState<ScenarioKind>(initialKind);
  const [sequence, setSequence] = useState(1);
  const [game, setGame] = useState(() => makeScenarioGame(initialKind, 1));
  const [answer, setAnswer] = useState<CoachReview | null>(null);
  const accepted = useRef(false);
  const [summary, setSummary] = useState({ answered: 0, score: 0, loss: 0 });
  const hero = game.players[0];
  const pot = potTotal(game);
  const toCall = Math.max(0, game.currentBet - hero.streetBet);
  const raiseTarget = kind === "btn_open" ? 2.5 : kind === "blind_defence" ? 9.5 : kind === "vs_threebet" ? 21 : kind === "face_checkraise" ? 36 : suggestedRaiseTarget(game);
  const changeKind = (next: ScenarioKind) => { setKind(next); setSequence(value => value + 1); setGame(makeScenarioGame(next, sequence + 1)); setAnswer(null); accepted.current = false; };
  const nextQuestion = () => { const next = sequence + 1; const nextKind = plan ? plan.kinds[summary.answered % plan.kinds.length] : kind; setSequence(next); setKind(nextKind); setGame(makeScenarioGame(nextKind, next)); setAnswer(null); accepted.current = false; };
  const restart = () => { const next = sequence + 1; const nextKind = plan?.kinds[0] ?? kind; setSequence(next); setKind(nextKind); setGame(makeScenarioGame(nextKind, next)); setAnswer(null); accepted.current = false; setSummary({ answered: 0, score: 0, loss: 0 }); };
  const choose = (action: HeroAction) => {
    if (accepted.current) return;
    accepted.current = true;
    const review = rateHeroDecision(game, action, action === "raise" ? raiseTarget : 0);
    setAnswer(review);
    setSummary(previous => ({ answered: previous.answered + 1, score: previous.score + review.score, loss: previous.loss + review.evLoss }));
  };

  const content = <section className="review-modal scenario-modal">
      <header className="review-header"><div><span>SCENARIO LAB</span><h2 tabIndex={-1} data-practice-heading={reviewTopic ? "" : undefined}>{reviewTopic ? "生成主題練習" : "情境訓練模式"}</h2></div>{reviewTopic
        ? <button className="practice-return" onClick={onClose}>返回原重播</button>
        : <button onClick={onClose} aria-label="關閉情境訓練">×</button>}</header>
      <div className="scenario-content">
        {reviewTopic ? <p className="practice-source">{reviewTopic.fallback ? "舊紀錄資料不足，以下係同主題嘅生成題，並非原牌局。" : "延伸練習 · 以下係同主題嘅生成題。"}</p> : plan ? <div className="practice-focus"><div><span>LEAK FINDER PERSONAL DRILL</span><b>{plan.label}</b><p>{plan.reason}</p></div><strong>{Math.min(summary.answered + (answer ? 0 : 1), 10)} / 10</strong></div> : <nav className="scenario-tabs">{(Object.keys(SCENARIO_INFO) as ScenarioKind[]).map(item => <button key={item} className={item === kind ? "active" : ""} onClick={() => changeKind(item)}><b>{SCENARIO_INFO[item].label}</b><small>{SCENARIO_INFO[item].short}</small></button>)}</nav>}
        <div className="scenario-score"><span>{plan ? "個人化訓練" : "本次訓練"}</span><b>{summary.answered}{plan ? "/10" : ""} 題</b></div>
        <section className="scenario-question">
          <div className="scenario-heading"><div><span>{SCENARIO_INFO[kind].short} · 第 {sequence} 題</span><h3>{SCENARIO_INFO[kind].label}</h3><p>{game.message}</p></div><div><span>位置</span><b>{displayPosition(game, 0)}</b></div></div>
          <div className="scenario-table"><div className="scenario-pot">底池 <b>{fmt(pot)}BB</b></div><div className="scenario-board">{[0,1,2,3,4].map(index => <CardView key={index} card={game.board[index]} mini />)}</div><div className="scenario-hole"><span>你嘅底牌</span><div>{hero.hole.map((card, index) => <CardView key={index} card={card} />)}</div></div></div>
          <div className="scenario-context"><span>要跟 {fmt(Math.min(toCall, hero.stack))}BB</span><span>有效籌碼 {fmt(hero.stack + hero.streetBet)}BB</span><span>{game.street === "preflop" ? "100BB位置range" : `牌面濕度 ${Math.round(boardWetness(game.board) * 100)}%`}</span></div>
          <div className="scenario-actions"><button disabled={!!answer} onClick={() => choose("fold")}>棄牌</button><button disabled={!!answer} onClick={() => choose("checkcall")}>{toCall ? `跟注 ${fmt(toCall)}` : "過牌"}</button><button disabled={!!answer} className="primary" onClick={() => choose("raise")}>{game.currentBet > 0 ? "加注至" : "下注"} {fmt(raiseTarget)}BB</button></div>
          {answer && <div className="scenario-answer"><div><span>你嘅選擇</span><strong>{decisionActionLabel(answer)}</strong><p>評分及 EV loss 暫停使用；可以繼續思考其他行動及背後原因。</p></div><button onClick={plan && summary.answered >= 10 ? restart : nextQuestion}>{plan && summary.answered >= 10 ? "再練10題 ↻" : "下一題 →"}</button></div>}
        </section>
        <p className="model-note">訓練結果唔會改動正式牌桌籌碼；自動評分暫停使用。</p>
      </div>
    </section>;
  return reviewTopic ? content : <div className="review-overlay" role="dialog" aria-modal="true" aria-label="情境訓練模式">{content}</div>;
}

function opponentHoleVisible(finished: boolean, street: Street, folded: boolean, studyMode: boolean) {
  return finished && (studyMode || street === "showdown" && !folded);
}

type ReplayPracticeView = { key: ReplayActionKey; topic: ReplayTopic } & (
  { source: "exact"; snapshot: ReplaySnapshot } | { source: "fallback" | "follow-up" }
);

function practiceChoiceLabel(choice: ReplayChoice, cost: number) {
  if (choice.kind === "fold") return "棄牌";
  if (choice.kind === "call") return `跟注 ${fmt(cost)} BB`;
  return `加注至 ${fmt(choice.target)} BB`;
}

function ReplayDecisionPractice({ snapshot, onAnswer, onReturn, onFollowUp }: {
  snapshot: ReplaySnapshot;
  onAnswer: (choice: ReplayChoice) => ReplayChoice | null;
  onReturn: () => void;
  onFollowUp: () => void;
}) {
  const [size, setSize] = useState(String(snapshot.raise?.min ?? ""));
  const [feedback, setFeedback] = useState<{ original: ReplayChoice; choice: ReplayChoice } | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [sensitivity, setSensitivity] = useState<ReturnType<typeof callSensitivity> | null>(null);
  const accepted = useRef(false);
  const feedbackHeading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (feedback) feedbackHeading.current?.focus();
  }, [feedback]);
  const rawTarget = Number(size);
  const legalTarget = snapshot.raise && size.trim() !== "" && Number.isFinite(rawTarget)
    && rawTarget >= snapshot.raise.min && rawTarget <= snapshot.raise.max
    ? raiseAmount(rawTarget, snapshot.raise.min, snapshot.raise.max) : null;
  const submit = (choice: ReplayChoice) => {
    if (accepted.current) return;
    accepted.current = true;
    const original = onAnswer(choice);
    if (original) setFeedback({ original, choice });
    else setUnavailable(true);
  };
  const labels = { fold: "棄牌", check: "過牌", call: "跟注", bet: "下注", raise: "加注至" };
  const sameChoice = feedback && feedback.original.kind === feedback.choice.kind &&
    (feedback.original.kind !== "raise" || feedback.choice.kind === "raise" && feedback.choice.target === feedback.original.target);
  return <section className="review-modal replay-practice-modal">
    <header className="review-header">
      <div><span>RIVER PRACTICE</span><h2 tabIndex={-1} data-practice-heading>重做呢一步</h2></div>
      <button className="practice-return" onClick={onReturn}>返回原重播</button>
    </header>
    <div className="replay-practice-body">
      <p className="practice-source">已完成 Cash Game · 河牌 · 單挑面對下注</p>
      <div className="replay-practice-cards">
        <div><span>當時公共牌</span><div className="scenario-board">{snapshot.board.map((card, index) => <CardView key={index} card={card} mini />)}</div></div>
        <div><span>你嘅底牌</span><div className="scenario-board">{snapshot.hero.map((card, index) => <CardView key={index} card={card} mini />)}</div></div>
      </div>
      <dl className="practice-facts">
        <div><dt>跟注前底池</dt><dd>{fmt(snapshot.pot)} BB</dd></div>
        <div><dt>實際要補</dt><dd>{fmt(snapshot.call)} BB</dd></div>
        <div><dt>跟注後可再爭奪嘅有效籌碼</dt><dd>{fmt(snapshot.effectiveBehind)} BB</dd></div>
        <div><dt>剩餘籌碼 · 你／對手</dt><dd>{fmt(snapshot.heroBehind)}／{fmt(snapshot.opponentBehind)} BB</dd></div>
      </dl>
      <details className="practice-history"><summary>查看當時已發生嘅行動</summary>
        <ol>{snapshot.actions.map((action, index) => <li key={index}>{STREET_LABEL[action.street]} · {action.seat === 0 ? "你" : `對手 ${action.seat}`} {labels[action.kind]}{action.amount > 0 ? ` ${fmt(action.amount)} BB` : ""}</li>)}</ol>
      </details>
      {!feedback && !unavailable && <section className="practice-pick" aria-label="你會點打">
        <h3>你會點打？</h3>
        {snapshot.raise && <div className="practice-size">
          <label>加注至（BB） <input type="number" inputMode="decimal" min={snapshot.raise.min} max={snapshot.raise.max} step="any" value={size} onChange={event => setSize(event.target.value)} /></label>
          <small>{fmt(snapshot.raise.min)}–{fmt(snapshot.raise.max)} BB</small>
        </div>}
        <div className="practice-actions">
          <button type="button" onClick={() => submit({ kind: "fold" })}>棄牌</button>
          <button type="button" onClick={() => submit({ kind: "call" })}>跟注 {fmt(snapshot.call)} BB</button>
          {snapshot.raise && <button type="button" disabled={legalTarget === null} onClick={() => legalTarget !== null && submit({ kind: "raise", target: legalTarget })}>加注{legalTarget === null ? "" : `至 ${fmt(legalTarget)} BB`}</button>}
        </div>
        {!snapshot.raise && <p>按當時籌碼和下注規則，呢一步唔可以加注。</p>}
      </section>}
      {unavailable && <p role="status">原牌局資料已變更，可以返回重播或練習同一主題。</p>}
      {feedback && <section className="practice-feedback" aria-label="決策比較">
        <h3 tabIndex={-1} ref={feedbackHeading}>決策比較</h3>
        <dl><div><dt>原本選擇</dt><dd>{practiceChoiceLabel(feedback.original, snapshot.call)}</dd></div>
          <div><dt>今次選擇</dt><dd>{practiceChoiceLabel(feedback.choice, snapshot.call)}</dd></div></dl>
        <p>{sameChoice ? "兩次選擇相同。" : "兩次選擇不同。"} 棄牌毋須再投入。跟注盈虧平衡需要 <strong>{fmt(snapshot.breakEven * 100)}%</strong> 攤牌權益，平分按分得比例計。</p>
        <p>計法 · {snapshot.guaranteed > 0 ? `（${fmt(snapshot.call)} − ${fmt(snapshot.guaranteed)} 已確定可收回）` : fmt(snapshot.call)} ÷ {fmt(snapshot.contestedAfterCall)} BB 可爭奪底池。{snapshot.contestedAfterCall + snapshot.guaranteed < snapshot.pot + snapshot.call - 1e-8 ? " 已排除你跟注後無資格爭奪嘅部分。" : ""}</p>
        {snapshot.raise && <p>加注另外要估計對手會棄咩牌、用咩牌跟。單憑跟注門檻，無法判斷加注值唔值。</p>}
        <details className="practice-history" onToggle={event => {
          if (event.currentTarget.open && !sensitivity) setSensitivity(callSensitivity(snapshot));
        }}><summary>查看假設範圍例子</summary>
          {sensitivity?.length ? <>
            <p>假設對手下注範圍只由「你會贏」同「你會輸」嘅組合組成，省略平分。以下係假設情境嘅跟注平均淨值。</p>
            <ul>{sensitivity.map(({ share, net }) => <li key={share}>能贏嘅組合佔 {fmt(share * 100)}% · {net > 1e-8 ? "+" : ""}{fmt(net)} BB</li>)}</ul>
          </> : <p>呢個局面無法套用上述假設，仍可用跟注門檻作比較。</p>}
        </details>
        <button type="button" onClick={onFollowUp}>練習相關情境 →</button>
      </section>}
    </div>
  </section>;
}

function ReplayPracticeDialog({ view, onAnswer, onReturn, onFollowUp }: {
  view: ReplayPracticeView;
  onAnswer: (choice: ReplayChoice) => ReplayChoice | null;
  onReturn: () => void;
  onFollowUp: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  useLayoutEffect(() => {
    dialog.current?.querySelector<HTMLElement>("[data-practice-heading]")?.focus();
  }, [view.source]);
  return <dialog className="review-practice-layer" aria-label={view.source === "exact" ? "重做呢一步" : "生成主題練習"} ref={dialog}
    onCancel={event => { event.preventDefault(); onReturn(); }}>
    {view.source === "exact"
      ? <ReplayDecisionPractice snapshot={view.snapshot} onAnswer={onAnswer} onReturn={onReturn} onFollowUp={onFollowUp} />
      : <ScenarioTrainer plan={null} reviewTopic={{ kind: view.topic, fallback: view.source === "fallback" }} onClose={onReturn} />}
  </dialog>;
}

function HandReviewModal({ returnToTurn, unfinishedHandId, history, selectedId, replayIndex, studyMode, onStudyMode, onSelect, onReplay, onToggleFavourite, onClose }: {
  returnToTurn?:()=>void;unfinishedHandId?: string | null;history: HandRecord[]; selectedId: string | null; replayIndex: number;
  studyMode: boolean; onStudyMode: () => void;
  onSelect: (id: string) => void; onReplay: (index: number) => void;
  onToggleFavourite: (id: string) => void; onClose: () => void;
}) {
  const ordered = [...history].sort((a, b) => Number(b.favourite) - Number(a.favourite) || b.completedAt - a.completedAt);
  const selected = history.find(hand => hand.id === selectedId) ?? ordered[0];
  const replayAmount = (amount: number | undefined) => typeof amount === "number" && Number.isFinite(amount) ? fmt(amount) : "—";
  const frame = selected?.frames[Math.min(replayIndex, Math.max(0, selected.frames.length - 1))];
  const lastFrame = !!selected && replayIndex >= selected.frames.length - 1;
  const streetStarts = selected ? (["preflop", "flop", "turn", "river"] as Street[]).map(street => ({ street, index: selected.frames.findIndex(item => item?.street === street) })).filter(item => item.index >= 0) : [];
  const [practice, setPractice] = useState<ReplayPracticeView | null>(null);
  const replayScroller = useRef<HTMLElement>(null);
  const listScroller = useRef<HTMLElement>(null);
  const returnPosition = useRef<{ replayY: number; listX: number; listY: number; focus: string } | null>(null);
  useLayoutEffect(() => {
    if (practice || !returnPosition.current) return;
    const position = returnPosition.current;
    returnPosition.current = null;
    replayScroller.current?.querySelector<HTMLElement>(`[data-replay-practice="${position.focus}"]`)?.focus({ preventScroll: true });
    if (replayScroller.current) replayScroller.current.scrollTop = position.replayY;
    if (listScroller.current) listScroller.current.scrollTo(position.listX, position.listY);
  }, [practice]);
  const riverDrills = practice ? [] : selected?.frames.flatMap((item, index) => {
    if (item?.actor !== 0 || item.street !== "river" || !Number.isInteger(item.id)) return [];
    const key = { handId: selected.id, frameId: item.id };
    const resolution = resolveReplayPractice(selected, key, unfinishedHandId ?? null, mayRaise);
    return resolution ? [{ key, index, drill: resolution.drill }] : [];
  }) ?? [];
  const currentDrill = riverDrills.find(item => item.index === replayIndex);
  const openPractice = (item: typeof riverDrills[number], focus: string) => {
    returnPosition.current = {
      replayY: replayScroller.current?.scrollTop ?? 0,
      listX: listScroller.current?.scrollLeft ?? 0,
      listY: listScroller.current?.scrollTop ?? 0,
      focus,
    };
    setPractice(item.drill.kind === "exact"
      ? { key: item.key, topic: item.drill.topic, source: "exact", snapshot: item.drill.snapshot }
      : { key: item.key, topic: item.drill.topic, source: "fallback" });
  };
  if (practice) return <ReplayPracticeDialog view={practice} onReturn={() => setPractice(null)} onFollowUp={() =>
    setPractice({ key: practice.key, topic: practice.topic, source: "follow-up" })}
    onAnswer={choice => {
      const source = history.find(hand => hand.id === practice.key.handId);
      if (!source) return null;
      const resolution = resolveReplayPractice(source, practice.key, unfinishedHandId ?? null, mayRaise);
      if (!resolution || !("original" in resolution)) return null;
      const raise = resolution.drill.snapshot.raise;
      if (choice.kind === "raise" && (!raise || !Number.isFinite(choice.target) || choice.target < raise.min || choice.target > raise.max)) return null;
      return resolution.original;
    }} />;


  return <div className="review-overlay" role="dialog" aria-modal="true" aria-label="牌局紀錄及重播">
    <section className="review-modal">{returnToTurn && <button className="pt-return-turn" onClick={returnToTurn}>輪到你 · 返回牌桌</button>}
      <header className="review-header"><div><span>HAND REVIEW</span><h2>最近 {history.length} 手牌</h2></div><div className="review-header-actions"><button className={studyMode ? "study-active" : ""} onClick={onStudyMode}>Study {studyMode ? "ON" : "OFF"}</button><button onClick={onClose} aria-label="關閉牌局紀錄">×</button></div></header>
      {!history.length ? <div className="review-empty"><b>未有已完成牌局</b><p>完成第一手後，完整行動同教練分析會自動保存。</p></div> : <div className="review-layout">
        <aside className="review-list" aria-label="最近100手牌" ref={listScroller}>
          {ordered.map(hand => <div key={hand.id} className={`review-list-row ${selected?.id === hand.id ? "selected" : ""}`}>
            <button className="review-select" onClick={() => onSelect(hand.id)}><span className="review-hand-no">#{hand.handNo}</span><span className="review-hole">{(hand.heroHole ?? []).map(card => `${RANK_LABEL[card.rank] ?? card.rank}${SUIT_GLYPH[card.suit]}`).join(" ")}</span><span className={hand.actualProfit >= 0 ? "positive" : "negative"}>{hand.actualProfit >= 0 ? "+" : ""}{replayAmount(hand.actualProfit)} {hand.unit ?? "單位未記錄"}</span><small>{hand.tableSize}-MAX · {new Date(hand.completedAt).toLocaleDateString("zh-HK", { month: "numeric", day: "numeric" })}</small></button>
            <button className={`review-star ${hand.favourite ? "starred" : ""}`} onClick={() => onToggleFavourite(hand.id)} aria-label={hand.favourite ? "取消收藏" : "收藏牌局"}>★</button>
          </div>)}
        </aside>
        {selected && frame && <article className="replayer" ref={replayScroller}>
          <div className="replayer-summary"><div><span>第 {selected.handNo} 手 · {selected.tableSize}-MAX</span><strong>{selected.message}</strong></div><button className={selected.favourite ? "starred" : ""} onClick={() => onToggleFavourite(selected.id)}>★ {selected.favourite ? "已收藏" : "收藏"}</button></div>
          <div className="replay-metrics"><span>實際 <b className={selected.actualProfit >= 0 ? "positive" : "negative"}>{selected.actualProfit >= 0 ? "+" : ""}{replayAmount(selected.actualProfit)} {selected.unit ?? "單位未記錄"}</b></span><span>All-in EV 估算 <b>{selected.allInEvProfit >= 0 ? "+" : ""}{replayAmount(selected.allInEvProfit)} {selected.unit ?? "單位未記錄"}</b></span></div>
          <div className="street-jumps">{streetStarts.map(item => <button key={item.street} className={frame.street === item.street ? "active" : ""} onClick={() => onReplay(item.index)}>{STREET_LABEL[item.street]}</button>)}<button className={lastFrame ? "active" : ""} onClick={() => onReplay(selected.frames.length - 1)}>結果</button></div>
          {riverDrills.length > 0 && <div className="replay-practice-entry">
            {currentDrill && <button type="button" data-replay-practice="current" onClick={() => openPractice(currentDrill, "current")}>
              {currentDrill.drill.kind === "exact" ? "重做呢一步" : "練習呢個主題"}
            </button>}
            {riverDrills.filter(item => item !== currentDrill).map(item => <button type="button" key={item.key.frameId} data-replay-practice={item.key.frameId}
              onClick={() => openPractice(item, String(item.key.frameId))}>
              {item.drill.kind === "exact" ? "重做呢一步" : "生成主題練習"} · 河牌第 {item.index + 1} 步
            </button>)}
          </div>}
          <div className="replay-table">
            <div className="replay-pot">底池 <b>{replayAmount(frame.pot)} {selected.unit ?? "單位未記錄"}</b></div>
            <div className="replay-board">{[0,1,2,3,4].map(index => <CardView key={index} card={frame.board?.[index]} mini />)}</div>
            <div className="replay-hero"><span>你嘅底牌</span><div>{(selected.heroHole ?? []).map((card, index) => <CardView key={index} card={card} mini />)}</div></div>
          </div>
          <div className="replay-action"><span>{STREET_LABEL[frame.street]} · 步驟 {replayIndex + 1}/{selected.frames.length}</span><b>{frame.action}</b></div>
          <div className={`replay-seats seats-${selected.tableSize}`}>{(frame.players ?? []).map((player, index) => <div key={player.id} className={`${player.folded ? "folded" : ""} ${frame.actor === index ? "acting" : ""}`}><span>{player.name}</span><b>{replayAmount(player.stack)} {selected.unit ?? "單位未記錄"}</b><small>{player.lastAction || "—"}</small></div>)}</div>
          {lastFrame && <div className="replay-showdown">{(selected.playerHoles ?? []).map((hole, index) => index > 0 && opponentHoleVisible(true, frame.street, selected.finalFolded?.[index] ?? true, studyMode) ? <div key={index} className={selected.finalFolded?.[index] ? "study-mucked" : ""}><b>{frame.players?.[index]?.name ?? PLAYER_NAMES[index]}{selected.finalFolded?.[index] ? " · 已棄牌" : ""}</b><span>{hole.map(card => `${RANK_LABEL[card.rank] ?? card.rank}${SUIT_GLYPH[card.suit]}`).join(" ")}</span></div> : null)}</div>}
          {lastFrame && <section className="replay-results" aria-label="底池結算詳情"><h3>底池結算</h3>{selected.runoutBoards && selected.runoutBoards.length > 1 && <div className="runout-boards" aria-label="多次發牌結果">{selected.runoutBoards.map((board, index) => <div key={index}><b>第 {index + 1} 次</b><span>{board.map(card => <CardView key={cardKey(card)} card={card} mini />)}</span></div>)}</div>}{selected.potSummary?.length ? selected.potSummary.map((line, index) => <p key={index}>{line}</p>) : <p>此牌局未保存底池明細。</p>}</section>}
          <div className="replay-nav"><button disabled={replayIndex <= 0} onClick={() => onReplay(Math.max(0, replayIndex - 1))}>← 上一步</button><button disabled={replayIndex >= selected.frames.length - 1} onClick={() => onReplay(Math.min(selected.frames.length - 1, replayIndex + 1))}>下一步 →</button></div>
          <section className="decision-review"><div className="panel-title"><h3>你嘅決定</h3><span>行動紀錄</span></div>{selected.decisions?.length ? selected.decisions.map(decision => <div key={decision.id} className="decision-row"><div><span>{STREET_LABEL[decision.street]}</span><b>{decisionActionLabel(decision)}</b></div></div>) : <p className="decision-empty">呢手未有記錄玩家行動。</p>}</section>
          {studyMode && <section className="study-review"><div className="panel-title"><h3>AI決策解釋</h3><span>完手後揭示</span></div>{selected.aiDecisions?.length ? selected.aiDecisions.map(decision => <div className="study-decision" key={decision.id}><div><span>{STREET_LABEL[decision.street]} · {frame.players?.[decision.actor]?.name ?? PLAYER_NAMES[decision.actor]}</span><b>{decision.title}</b><p>{decision.detail}</p><small>{decision.range}</small></div><div>{decision.metrics.map(metric => <i key={metric}>{metric}</i>)}</div></div>) : <p className="decision-empty">舊牌局未有AI決策資料；新完成嘅牌局會自動記錄。</p>}</section>}
        </article>}
      </div>}
    </section>
  </div>;
}

function TournamentRecap({ moments, canReplay, onReplay }: {
  moments: TournamentMoment[]; canReplay: (id: string) => boolean; onReplay: (id: string) => void;
}) {
  const labels: Record<TournamentMoment["kind"], string> = {
    entry: "已報名", "table-move": "牌桌調動", money: "進入獎勵圈", "final-table": "到達決賽桌", exit: "賽事結算",
  };
  return <section className="tournament-recap" aria-label="錦標賽回顧">
    <h3>賽事回顧</h3>
    {moments.length ? <ol>{moments.map(event => <li key={event.id}>
      <div><b>{event.kind === "exit" && event.place ? (event.place === 1 ? "奪冠" : "出局") : labels[event.kind]}</b>
        {event.kind === "exit" && event.place && <span>確定第 {event.place} 名</span>}
        {event.remaining && <span>餘下 {event.remaining} 人</span>}
        {event.kind === "table-move" && <span>{event.heroMoved ? "你已轉桌" : `${event.arrivals ?? 0} 位加入 · ${event.departures ?? 0} 位轉走`}</span>}
      </div>
      {event.handId && canReplay(event.handId) && <button type="button" onClick={() => onReplay(event.handId!)}>重播相關牌局</button>}
    </li>)}</ol> : <p>未有可確認嘅賽事紀錄。</p>}
  </section>;
}

export default function Home() {
  const mobile = usePortraitTable();
  useEffect(()=>gameAudio.attach(),[]);
  const [aof, setAof] = useState<AofState | null>(null);
  const [aofOpen, setAofOpen] = useState(false);
  const [game, setGame] = useState<Game>(() => newHand(Array(8).fill(100), 0, 1, seededRandom(8001)));
  const [started, setStarted] = useState(false);
  const [entryView, setEntryView] = useState<"home" | "setup" | "table">("home");
  const [setupMode, setSetupMode] = useState<"cash" | "tournament" | "aof">("cash");
  const [hasActiveTable, setHasActiveTable] = useState(false);
  const [gameMode, setGameMode] = useState<GameMode>("cash");
  const [lobbyGameMode, setLobbyGameMode] = useState<GameMode>("cash");
  const [tournamentSpeed, setTournamentSpeed] = useState<TournamentSpeed>("turbo");
  const [lobbyTournamentSpeed, setLobbyTournamentSpeed] = useState<TournamentSpeed>("turbo");
  const [career, setCareer] = useState<CareerWallet>(() => newCareerWallet());
  const [sessionMetadata,setSessionMetadata]=useState<SessionMetadata[]>([]);
  const [tournamentMoments, setTournamentMoments] = useState<TournamentMoment[]>([]);
  const previousRecap = useRef<RecapState | null>(null);
  const careerRef = useRef<CareerWallet>(career);
  const aofRef = useRef<AofState | null>(aof);
  const [lobbyCashBb, setLobbyCashBb] = useState(1);
  const [lobbyTournamentEntry, setLobbyTournamentEntry] = useState(20);
  const [lobbyAofBb, setLobbyAofBb] = useState(1);
  const [lobbyAofVariant, setLobbyAofVariant] = useState<"run" | "standard">("run");
  const [bankrollMessage, setBankrollMessage] = useState("");
  const [lobbySize, setLobbySize] = useState(8);
  const [lobbyMtt, setLobbyMtt] = useState(false);
  const [lobbyBounty, setLobbyBounty] = useState(false);
  const [mtt, setMtt] = useState<MttField | null>(null);
  const [clockNow, setClockNow] = useState(() => Date.now());
  const [tournamentClock, setTournamentClock] = useState<TournamentDecisionClock | null>(null);
  const [tournamentInfoOpen, setTournamentInfoOpen] = useState(false);
  const [autoResume, setAutoResume] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [localRecovery, setLocalRecovery] = useState<SavedPokerState | null>(null);
  const [cloudRecovery, setCloudRecovery] = useState<SavedPokerState | null>(null);
  const [mttHighlightsOpen, setMttHighlightsOpen] = useState(false);
  const [selectedMttHighlight, setSelectedMttHighlight] = useState<string | null>(null);
  const mttClockActiveRef = useRef<boolean | null>(null);
  const [mttSessions, setMttSessions] = useState<PlayerSessionStats[] | null>(null);
  const [mttNotes, setMttNotes] = useState<Record<string, string>>({});
  const [raiseTo, setRaiseTo] = useState(2.5);
  const [raiseDraft, setRaiseDraft] = useState<string | null>(null);
  const [difficulty, setDifficulty] = useState<Difficulty>("hard");
  const [sessions, setSessions] = useState<PlayerSessionStats[]>(() => PLAYER_NAMES.map(() => emptySessionStats()));
  const [opponentProfiles, setOpponentProfiles] = useState<Record<string, OpponentProfile>>({});
  const [coachReviews, setCoachReviews] = useState<CoachReview[]>([]);
  const [selectedSeat, setSelectedSeat] = useState(0);
  const [hint, setHint] = useState<GtoHint | null>(null);
  const [profitHistory, setProfitHistory] = useState<ProfitPoint[]>([]);
  const [handHistory, setHandHistory] = useState<HandRecord[]>([]);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [leakFinderOpen, setLeakFinderOpen] = useState(false);
  const [scenarioOpen, setScenarioOpen] = useState(false);
  const [practicePlan, setPracticePlan] = useState<PracticePlan | null>(null);
  const [studyMode, setStudyMode] = useState(false);
  const [handFilter, setHandFilter] = useState<HandFilter>(() => restoreHandFilter(null));
  const [selectedHandId, setSelectedHandId] = useState<string | null>(null);
  const [replayIndex, setReplayIndex] = useState(0);
  const [restoreReady, setRestoreReady] = useState(false);
  // A long lobby can leave the browser scrolled below the table when a timed
  // tournament starts. Position the table as the view enters, before paint.
  useLayoutEffect(() => {
    if (window.matchMedia("(max-width: 700px) and (orientation: portrait)").matches) {
      if (aofOpen) document.querySelector(".aof-shell")?.scrollIntoView({ block: "start", behavior: "instant" });
      else if (started) document.querySelector(".table-wrap .felt")?.scrollIntoView({ block: "start", behavior: "instant" });
    }
  }, [started, aofOpen]);
  const [persistenceReady, setPersistenceReady] = useState(false);
  const [saveStatus, setSaveStatus] = useState<"loading" | "saving" | "saved" | "error">("loading");
  const [saveConflict, setSaveConflict] = useState(false);
  const [saveFailure, setSaveFailure] = useState("");
  const [motionMode, setMotionMode] = useState<"normal" | "fast" | "off">("normal");
  const [riverSqueeze, setRiverSqueeze] = useState(false);
  const [quickFold, setQuickFold] = useState(false);
  const [queuedFoldHand, setQueuedFoldHand] = useState<string | null>(null);
  const queuedFoldKey = `${game.tableId}-${game.handNo}`;
  const queuedFold = queuedFoldHand === queuedFoldKey && !game.finished;
  const previousTable = useRef<Game | null>(null);
  useEffect(()=>{if(entryView!=="table" && !aofOpen)gameAudio.setScope("")},[entryView,aofOpen]);
  const pendingLeadIn = useRef<{key:string;batches:MotionBatch[]}|null>(null);
  const [standardCinematic, setStandardCinematic] = useState<StandardCinematic | null>(null);
  const feltRef = useRef<HTMLDivElement>(null);
  const motionController = useRef<ReturnType<typeof mountTableMotion> | null>(null);
  useEffect(() => {
    try { setRiverSqueeze(window.localStorage.getItem("poker-river-squeeze") === "yes"); } catch { /* Use the default if storage is unavailable. */ }
    const saved = window.localStorage.getItem("poker-standard-motion");
    if (saved === "normal" || saved === "fast" || saved === "off") setMotionMode(saved);
    setAutoResume(window.localStorage.getItem("poker-auto-resume") === "yes");
    setQuickFold(window.localStorage.getItem("poker-quick-fold") === "yes");
  }, []);
  const toggleRiverSqueeze = () => setRiverSqueeze(value => {
    const next = !value;
    try { window.localStorage.setItem("poker-river-squeeze", next ? "yes" : "no"); } catch { /* Keep this preference for the session. */ }
    return next;
  });
  const changeMotionMode = (mode: "normal" | "fast" | "off") => {
    setMotionMode(mode);
    window.localStorage.setItem("poker-standard-motion", mode);
  };
  const saveRevision = useRef(0);
  const cacheOwner = useRef<string | null>(null);
  const saveInFlight = useRef(false);
  const pendingSave = useRef<string | null>(null);
  const lastScheduledCareer = useRef(career);
  const recordedHand = useRef("");
  const timedOutTurn = useRef("");
  const nextHandRequested = useRef("");
  const heroActionRequested=useRef<Game|null>(null);
  const damagedPrimary = useRef(false);
  careerRef.current = career;
  aofRef.current = aof;
  const hero = game.players[0];
  const pot = potTotal(game);
  const toCall = Math.max(0, game.currentBet - hero.streetBet);
  const maxTo = hero.streetBet + hero.stack;
  const minTo = Math.min(maxTo, game.currentBet + game.minRaise);
  const canRaise = mayRaise(game, 0);
  const heroPosition = tablePosition(game, 0);
  const tableSize = game.players.length;
  const thinking = game.turn !== null && game.turn !== 0 && !game.finished ? game.players[game.turn].name : "";
  const effectiveRaiseTo = Math.max(minTo, Math.min(maxTo, raiseTo));
  const selectedRaiseTo = raiseAmount(effectiveRaiseTo, minTo, maxTo);
  const facingRaise = game.street === "preflop" ? game.preflopRaises > 0 : game.currentBet > 0;
  const presetTarget = (kind: Preset) => {
    const bb = game.bigBlind ?? 1;
    const targets = {open2:bb*2,open25:bb*2.5,open3:bb*3,half:game.currentBet+pot*.5,
      pot:game.currentBet+pot,x2:game.currentBet*2,x3:game.currentBet*3,allin:maxTo};
    return kind === "allin" ? maxTo : chip(Math.min(maxTo,Math.max(minTo,targets[kind])));
  };
  const preset = (kind: Preset) => setRaiseTo(presetTarget(kind));

  const hydrateSaved = (saved: SavedPokerState) => {
    setAof(saved.aof ?? null);
    const resume = window.localStorage.getItem("poker-auto-resume") === "yes";
    const restoredWallet=restoreCareerWallet(saved.career, saved.version === 1);
    setCareer(restoredWallet);setSessionMetadata(restoreSessionMetadata(saved.sessionMetadata,restoredWallet));
    previousRecap.current = null;
    setTournamentMoments(restoreTournamentMoments(saved.tournamentMoments, restoredWallet));
    setLobbyCashBb(CASH_BIG_BLINDS.includes(saved.lobbyCashBb as typeof CASH_BIG_BLINDS[number]) ? saved.lobbyCashBb! : 1);
    setLobbyTournamentEntry(TOURNAMENT_ENTRIES.includes(saved.lobbyTournamentEntry as typeof TOURNAMENT_ENTRIES[number]) ? saved.lobbyTournamentEntry! : 50);
    setLobbyAofBb(AOF_BIG_BLINDS.includes(saved.lobbyAofBb as typeof AOF_BIG_BLINDS[number]) ? saved.lobbyAofBb! : 1);
    const legacyFinishes = saved.gameMode === "tournament" && !saved.game.tournamentFinishes
      ? saved.game.players.filter(player => player.stack <= 0).map(player => ({ seat: player.id, place: tournamentCanContinue(saved.game.players.map(seat => seat.stack)) + 1, handNo: saved.game.handNo }))
      : saved.game.tournamentFinishes;
    setGame({ ...saved.game, timeline: saved.game.timeline ?? [], aiDecisions: saved.game.aiDecisions ?? [], smallBlind: saved.game.smallBlind ?? 0.5, bigBlind: saved.game.bigBlind ?? 1, tournamentFinishes: legacyFinishes });
    setStarted(resume && !!saved.started);
    setEntryView(resume && (saved.aofOpen && saved.aof || saved.started) ? "table" : "home");
    setAofOpen(resume && !!saved.aofOpen && !!saved.aof);
    setHasActiveTable(saved.hasActiveTable);
    setGameMode(saved.gameMode === "tournament" ? "tournament" : "cash");
    setLobbyGameMode(saved.lobbyGameMode === "tournament" ? "tournament" : saved.gameMode === "tournament" ? "tournament" : "cash");
    setTournamentSpeed(saved.tournamentSpeed && saved.tournamentSpeed in TOURNAMENT_SPEEDS ? saved.tournamentSpeed : "turbo");
    setLobbyTournamentSpeed(saved.lobbyTournamentSpeed && saved.lobbyTournamentSpeed in TOURNAMENT_SPEEDS ? saved.lobbyTournamentSpeed : saved.tournamentSpeed && saved.tournamentSpeed in TOURNAMENT_SPEEDS ? saved.tournamentSpeed : "turbo");
    setLobbySize(saved.lobbySize);
    setLobbyMtt(saved.lobbyMtt ?? false);
    setLobbyBounty(saved.lobbyBounty === true);
    setMtt(isMttField(saved.mtt) ? restoreMttField(saved.mtt) : null);
    setMttSessions(isMttField(saved.mtt) && Array.isArray(saved.mttSessions) && saved.mttSessions.length === MTT_ENTRIES ? saved.mttSessions : null);
    setMttNotes(isMttField(saved.mtt) ? restoreMttNotes(saved.mttNotes) : {});
    setTournamentClock(restoreDecisionClock(saved.tournamentClock));
    setDifficulty(saved.difficulty);
    setSessions(saved.sessions.map(stats=>({...emptySessionStats(),...stats})));
    setOpponentProfiles(restoreOpponentProfiles(saved.opponentProfiles));
    setCoachReviews(saved.coachReviews ?? []);
    setProfitHistory(saved.profitHistory ?? []);
    setHandHistory(saved.handHistory.slice(0, 100));
    setStudyMode(saved.studyMode ?? false);
    setHandFilter(restoreHandFilter(saved.handFilter));
    const handKey = `${saved.game.tableId}-${saved.game.handNo}`;
    recordedHand.current = saved.game.finished && saved.handHistory.some(hand => hand.id === handKey) ? handKey : "";
    setLastSavedAt(saved.savedAt);
  };

  useEffect(() => {
    let active = true;
    pokerStateFetch("/api/poker-state", { cache: "no-store" })
      .then(async response => {
        if (response.ok) return response.json();
        const details = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(details.error === "Browser save is unavailable or damaged" ? "瀏覽器存檔無法讀取或已損壞。" : details.error || "讀取存檔失敗");
      })
      .then((payload: { state?: unknown; updatedAt?: number | null; cacheOwner?: string; reset?: boolean }) => {
        if (!active) return false;
        saveRevision.current = payload.updatedAt ?? 0;
        cacheOwner.current = typeof payload.cacheOwner === "string" ? payload.cacheOwner : null;
        let localCandidate: SavedPokerState | null = null;
        try {
          const local = cacheOwner.current && window.localStorage.getItem(`poker-local-save:${cacheOwner.current}`);
          if (local && !payload.reset) { const candidate: unknown = JSON.parse(local); if (isRecoverablePokerState(candidate)) localCandidate = candidate; }
        } catch { /* Keep the cloud version when browser storage is unavailable. */ }
        if (isRecoverablePokerState(payload.state)) {
          if (localCandidate && localCandidate.savedAt > payload.state.savedAt + 1000) {
            setLocalRecovery(localCandidate);
            setCloudRecovery(payload.state);
            return false;
          }
          hydrateSaved(payload.state);
          try { if (cacheOwner.current) window.localStorage.setItem(`poker-local-save:${cacheOwner.current}`, JSON.stringify(payload.state)); } catch { /* Local backup may exceed browser quota. */ }
          return true;
        }
        if (localCandidate) { setLocalRecovery(localCandidate); return false; }
        if (payload.state != null) throw new Error("存檔格式無法辨認");
        return true;
      })
      .then(ready => { if (active && ready) { setPersistenceReady(true); setSaveStatus("saved"); } })
      .catch((error: unknown) => { if (active) {
        try {
          const raw = readSaveBackup().backup;
          const candidate: unknown = raw ? JSON.parse(raw) : null;
          if (isRecoverablePokerState(candidate)) {
            damagedPrimary.current = true;
            setLocalRecovery(candidate);
          }
        } catch { /* Leave damaged records untouched for export. */ }
        setSaveFailure(error instanceof Error && error.message.startsWith("Career ") ? "職涯資金記錄未能通過檢查；請先下載備份。" : error instanceof Error ? error.message : "讀取存檔失敗"); setSaveStatus("error");
      } })
      .finally(() => { if (active) setRestoreReady(true); });
    return () => { active = false; };
  }, []);

  const tournamentTurnKey = `${game.tableId}:${game.handNo}:${game.actionId}:${game.street}`;
  const timedTurnActive = restoreReady && started && !aofOpen && gameMode === "tournament" && !game.finished && game.turn === 0;
  useEffect(() => {
    if (!restoreReady) return;
    setTournamentClock(previous => {
      if (!timedTurnActive || document.hidden) return previous?.runningAt !== null && previous ? pauseDecisionClock(previous) : previous;
      if (previous?.turnKey !== tournamentTurnKey) return newDecisionClock(tournamentTurnKey, previous?.bankMs ?? 90_000);
      return previous.runningAt === null ? { ...previous, runningAt: Date.now() } : previous;
    });
  }, [restoreReady, timedTurnActive, tournamentTurnKey]);

  useEffect(() => {
    if (!timedTurnActive || document.hidden) return;
    const timer = window.setInterval(() => setTournamentClock(previous => previous?.turnKey === tournamentTurnKey ? tickDecisionClock(previous) : previous), 1000);
    return () => window.clearInterval(timer);
  }, [timedTurnActive, tournamentTurnKey]);

  useEffect(() => {
    const handleVisibility = () => setTournamentClock(previous => {
      if (!previous || !timedTurnActive) return previous;
      if (document.hidden) return pauseDecisionClock(previous);
      return previous.runningAt === null ? { ...previous, runningAt: Date.now() } : previous;
    });
    const handlePageHide = () => setTournamentClock(previous => previous ? pauseDecisionClock(previous) : previous);
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("pagehide", handlePageHide);
    return () => { document.removeEventListener("visibilitychange", handleVisibility); window.removeEventListener("pagehide", handlePageHide); };
  }, [timedTurnActive]);

  useEffect(() => {
    if (!timedTurnActive || tournamentClock?.turnKey !== tournamentTurnKey || tournamentClock.remainingMs > 0 || timedOutTurn.current === tournamentTurnKey) return;
    timedOutTurn.current = tournamentTurnKey;
    heroAction(game.currentBet > game.players[0].streetBet ? "fold" : "checkcall");
  }, [timedTurnActive, tournamentTurnKey, tournamentClock?.remainingMs]);

  useEffect(() => {
    if (!restoreReady || !started || aofOpen || !forcedRunoutReady(game)) return;
    setGame(previous => forcedRunoutReady(previous) ? advanceStreet(previous) : previous);
  }, [restoreReady, started, aofOpen, game]);

  useEffect(() => {
    if (!restoreReady || !started || aofOpen || game.turn === null || game.turn === 0 || game.finished) return;
    const actor = game.turn;
    const timer = window.setTimeout(() => {
      setGame(previous => {
        if (previous.turn !== actor || previous.finished) return previous;
        let decisionContext: PostflopDecision | undefined;
        let tournamentModel: string | undefined;
        const moved = aiMove(previous, actor, difficulty, mtt, Math.random, Math.random,
          decision => { decisionContext = decision; }, careerRef.current.tournament?.bounty === true,
          label => { tournamentModel = label; });
        return recordAiStudyDecision(previous, moved, actor, difficulty, decisionContext, tournamentModel);
      });
    }, quickFold && gameMode === "cash" && (game.players[0].folded || queuedFold) ? 0 : 360 + Math.random() * 360);
    return () => window.clearTimeout(timer);
  }, [restoreReady, started, aofOpen, game.turn, game.finished, game.handNo, game.actionId, difficulty, mtt, quickFold, gameMode, game.players[0].folded, queuedFold]);

  useEffect(() => {
    if (!restoreReady || !started || aofOpen || !quickFold || gameMode !== "cash" || !queuedFold || game.finished || game.turn !== 0) return;
    setQueuedFoldHand(null);
    setHint(null);
    setGame(previous => previous.tableId === game.tableId && previous.handNo === game.handNo && previous.turn === 0 && !previous.finished ? act(previous, 0, "fold") : previous);
  }, [restoreReady, started, aofOpen, quickFold, gameMode, queuedFold, game.tableId, game.handNo, game.turn, game.finished]);

  useLayoutEffect(() => {
    const felt = feltRef.current;
    if (!felt || !started || aofOpen || mobile.panel || !restoreReady || standardCinematic) return;
    const controller = mountTableMotion(felt);
    motionController.current = controller;
    return () => { controller.destroy(); motionController.current = null; };
  }, [started, aofOpen, mobile.panel, mobile.portrait, restoreReady, motionMode, entryView, standardCinematic]);

  useLayoutEffect(() => {
    if (!restoreReady) return;
    const previous = previousTable.current;
    previousTable.current = game;
    const controller = motionController.current;
    if (!started || aofOpen) { controller?.reset(); setStandardCinematic(null); if(!aofOpen)gameAudio.setScope("");return; }
    gameAudio.setScope(motionKey(game));
    if (!previous || previous === game) return;
    const deal = motionKey(previous) !== motionKey(game);
    if (deal) setStandardCinematic(null);
    const fullCinema = motionMode !== "off" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches && shouldPlayStandardCinematic(previous, game);
    const squeezeRunout = riverSqueeze && shouldSqueezeRunout(previous, game);
    const heroShowdown = shouldShowHeroAllIn(previous, game);
    const key=motionKey(game);
    const batches=tableEvents(publicMotionSnapshot(previous),publicMotionSnapshot(game),deal);
    if(deal)pendingLeadIn.current=null;
    const chosenMultiRun=(!previous.finished && game.finished && !game.players[0].folded && (game.runoutBoards?.length??0)>1 && !deal);
    if (fullCinema || squeezeRunout || heroShowdown || chosenMultiRun) {
      controller?.reconcile(key);
      const carried=pendingLeadIn.current?.key===key?pendingLeadIn.current.batches:[];
      pendingLeadIn.current=null;
      setStandardCinematic({game,startBoard:previous.board,full:fullCinema,leadIn:[...carried,...cinematicLeadIn(batches)]});
    } else if(game.runoutPending){
      pendingLeadIn.current={key,batches:cinematicLeadIn(batches)};
      controller?.reconcile(key);
    } else if(mobile.panel)controller?.reconcile(key);
    else {
      const heroTurn=game.turn===0 && !game.finished;
      if(heroTurn){
        controller?.reconcile(key);
        gameAudio.immediate(key,batches.map(batch=>batch.filter(event=>event.type==="DEAL_CARD"||event.type.startsWith("REVEAL_"))),motionMode);
      }
      controller?.enqueue(key,decisionEvents(batches,heroTurn),motionMode);
    }
    if(game.turn===0 && !game.finished && (previous.turn!==0 || deal))gameAudio.turn(key,`turn:${game.actionId}`);
  }, [restoreReady, started, aofOpen, game, mobile.panel, motionMode, riverSqueeze]);

  useEffect(() => {
    if (!restoreReady || !started || aofOpen || !handFilter.enabled || game.finished || game.street !== "preflop" || game.turn !== 0) return;
    if (game.timeline.some(frame => frame.actor === 0 && frame.street === "preflop")) return;
    if (!shouldAutoFold(game.players[0].hole, handFilter, heroPosition)) return;
    const timer = window.setTimeout(() => {
      setHint(null);
      setGame(previous => {
        if (previous.finished || previous.street !== "preflop" || previous.turn !== 0 || previous.timeline.some(frame => frame.actor === 0 && frame.street === "preflop") || !shouldAutoFold(previous.players[0].hole, handFilter, tablePosition(previous, 0))) return previous;
        return act(previous, 0, "fold", 0, true);
      });
    }, 500);
    return () => window.clearTimeout(timer);
  }, [restoreReady, started, aofOpen, handFilter, game.turn, game.finished, game.street, game.actionId, game.tableId, game.handNo]);

  useEffect(() => {
    const handKey = `${game.tableId}-${game.handNo}`;
    if (!restoreReady || !started || !game.finished || recordedHand.current === handKey) return;
    recordedHand.current = handKey;
    const result = allInEvDelta(game);
    const decisions = coachReviews.filter(review => review.id.startsWith(`${handKey}-`));
    const record = buildHandRecord(game, decisions, gameMode);
    const entry = careerRef.current.transactions.find(tx => tx.id === `tournament:${game.tableId}:entry`);
    if (gameMode === "tournament" && entry?.bounty) {
      const events = bountyEvents(game, game.tableId, `hand-${game.handNo}`, game.mttSeatIds ?? game.players.map((_, seat) => seat), Math.round(-entry.amount * 10));
      record.potSummary.push(...events.map(event => `賞金 · ${event.eliminated === 0 ? "你" : `AI ${event.eliminated}`} 出局 · ${event.recipients.map(recipient => `${recipient.id === 0 ? "你" : `AI ${recipient.id}`} +${fmt(recipient.cents / 100)} C`).join("、")}`));
    }
    setHandHistory(previous => [record, ...previous.filter(hand => hand.id !== record.id)].slice(0, 100));
    setProfitHistory(previous => {
      const last = previous[previous.length - 1];
      return [...previous, {
        hand: (last?.hand ?? 0) + 1,
        actual: (last?.actual ?? 0) + result.actualDelta,
        allInEv: (last?.allInEv ?? 0) + result.adjustedDelta,
        hadAllIn: result.hadAllIn,
      }];
    });
    setSessions(previous => previous.map((stats, index) => {
      const sawShowdown = game.street === "showdown" && !game.players[index].folded;
      return settlePlayerSession(stats, game.handTrackers[index], {
        active: game.startingStacks[index] > 0,
        startStack: game.startingStacks[index],
        endStack: game.players[index].stack,
        sawFlop: game.handTrackers[index].sawFlop,
        sawShowdown,
        wonShowdown: sawShowdown && game.winners.includes(index),
      });
    }));
    // Fixed-name Cash and single-table opponents use separate profiles; MTT seats can change identity.
    if (!game.mttSeatIds) setOpponentProfiles(previous => {
      const next = { ...previous };
      game.players.forEach((player, index) => {
        if (index === 0 || game.startingStacks[index] <= 0) return;
        const key = `${gameMode === "cash" ? "ai" : "sng"}:${index}`;
        const sawShowdown = game.street === "showdown" && !player.folded;
        next[key] = recordOpponentProfile(next[key], handKey, game.handTrackers[index], sawShowdown, game.winners.includes(index));
      });
      return next;
    });
    if (mtt && game.mttSeatIds) setMttSessions(previous => {
      const next = previous?.length === MTT_ENTRIES ? [...previous] : Array.from({ length: MTT_ENTRIES }, () => emptySessionStats());
      game.mttSeatIds!.forEach((id, index) => {
        const sawShowdown = game.street === "showdown" && !game.players[index].folded;
        next[id] = settlePlayerSession(next[id], game.handTrackers[index], {
          active: game.startingStacks[index] > 0, startStack: game.startingStacks[index], endStack: game.players[index].stack,
          sawFlop: game.handTrackers[index].sawFlop, sawShowdown, wonShowdown: sawShowdown && game.winners.includes(index),
        });
      });
      return next;
    });
  }, [restoreReady, started, game, gameMode, coachReviews, mtt]);

  useEffect(() => {
    if (!restoreReady || !persistenceReady) return;
    const payload: SavedPokerState = {
      aof: aof ?? undefined, aofOpen,
      version: 2,
      savedAt: Date.now(),
      game,
      started,
      hasActiveTable,
      gameMode,
      lobbyGameMode,
      tournamentSpeed,
      lobbyTournamentSpeed,
      career, sessionMetadata, tournamentMoments,
      lobbyCashBb,
      lobbyTournamentEntry,
      lobbyAofBb,
      lobbySize,
      lobbyMtt,
      lobbyBounty,
      mtt: mtt ?? undefined,
      mttSessions: mttSessions ?? undefined,
      mttNotes,
      tournamentClock,
      difficulty,
      sessions,
      opponentProfiles,
      coachReviews,
      profitHistory,
      handHistory: handHistory.slice(0, 100),
      studyMode,
      handFilter,
    };
    const flush = async (leavingPage = false) => {
      if (saveInFlight.current || saveConflict) return;
      saveInFlight.current = true;
      let attempted: string | null = null;
      let retrying = false;
      try {
        while (pendingSave.current) {
          const body = pendingSave.current;
          attempted = body;
          pendingSave.current = null;
          setSaveStatus("saving");
          const response = await pokerStateFetch("/api/poker-state", {
            method: "PUT",
            headers: { "content-type": "application/json", "x-save-revision": String(saveRevision.current) },
            body,
            keepalive: saveKeepalive(body, leavingPage),
          });
          if (response.status === 409) {
            setSaveConflict(true); setSaveStatus("error"); setSaveFailure("另一個分頁已更新存檔，請重新載入最新版本。"); pendingSave.current = null;
            return;
          }
          if (response.status >= 400 && response.status < 500) {
            setSaveConflict(true); setSaveStatus("error"); setSaveFailure(response.status === 401 ? "登入驗證已失效，請重新載入並再次進入網站。" : response.status === 413 ? "瀏覽器儲存空間不足或儲存被停用；目前畫面仍保留進度。" : `儲存被伺服器拒絕（${response.status}）。`); pendingSave.current = null;
            return;
          }
          if (!response.ok) throw new Error("save failed");
          const result = await response.json() as { updatedAt: number };
          saveRevision.current = result.updatedAt;
          setLastSavedAt((JSON.parse(body) as SavedPokerState).savedAt);
          try { if (cacheOwner.current) window.localStorage.setItem(`poker-local-save:${cacheOwner.current}`, body); } catch { /* Cloud save remains authoritative. */ }
        }
        setSaveFailure(""); setSaveStatus("saved");
      } catch {
        retrying = true;
        pendingSave.current ??= attempted;
        setSaveFailure("本機儲存暫時失敗，正每三秒重試；請保持頁面開啟。"); setSaveStatus("error");
        window.setTimeout(() => { void flush(); }, 3000);
      } finally {
        saveInFlight.current = false;
        if (!retrying && pendingSave.current && !saveConflict) queueMicrotask(() => { void flush(); });
      }
    };
    const urgent = lastScheduledCareer.current !== career;
    lastScheduledCareer.current = career;
    pendingSave.current = JSON.stringify(payload);
    try { if (cacheOwner.current) window.localStorage.setItem(`poker-local-save:${cacheOwner.current}`, pendingSave.current); } catch { /* Cloud sync still proceeds if local quota is full. */ }
    const timer = window.setTimeout(() => { void flush(); }, urgent ? 0 : 180);
    const onPageHide = () => { window.clearTimeout(timer); void flush(true); };
    window.addEventListener("pagehide", onPageHide);
    return () => { window.clearTimeout(timer); window.removeEventListener("pagehide", onPageHide); };
  }, [restoreReady, persistenceReady, game, started, hasActiveTable, gameMode, lobbyGameMode, tournamentSpeed, lobbyTournamentSpeed, career, sessionMetadata, tournamentMoments, lobbyCashBb, lobbyTournamentEntry, lobbyAofBb, lobbySize, lobbyMtt, lobbyBounty, mtt, mttSessions, mttNotes, tournamentClock, difficulty, sessions, opponentProfiles, coachReviews, profitHistory, handHistory, studyMode, handFilter, aof, aofOpen, saveConflict]);

  const tableEmphasis=useMemo(()=>settledTableEmphasis(game),[game]);
  const portraitStrength=useMemo(()=>mobile.portrait && !hero.folded ? madeHandText(hero.hole,game.board) : "",[mobile.portrait,hero.folded,hero.hole,game.board]);
  const heroHand = useMemo(() => game.board.length >= 3 ? HAND_LABEL[bestScore([...hero.hole, ...game.board])[0]] : "", [hero.hole, game.board]);
  const isTournament = gameMode === "tournament";
  const playersAbleToContinue = mtt && isTournament ? mttRemaining(mtt) : isTournament ? tournamentCanContinue(game.players.map(player => player.stack)) : game.players.filter((player, index) => player.stack > 0 || game.rebuysUsed[index] < MAX_REBUYS).length;
  const heroOut = hero.stack <= 0 && (isTournament || cashCannotRebuy(career, game.tableId, hero.stack, game.rebuysUsed[0]));
  const matchOver = game.finished && (isTournament ? mtt ? mtt.heroPlace !== null || playersAbleToContinue <= 1 : playersAbleToContinue <= 1 : heroOut || playersAbleToContinue <= 1);
  const activeStandardTable = hasActiveTable && !matchOver;
  const autoNextHand = restoreReady && started && !aofOpen && !reviewOpen && !leakFinderOpen && !scenarioOpen && game.finished && !matchOver && !heroOut && ((handFilter.enabled && wasAutoFolded(game.timeline)) || (quickFold && gameMode === "cash" && game.players[0].folded));
  const autoSpectate = restoreReady && started && isTournament && !mtt && heroOut && game.finished && !matchOver && !reviewOpen && !leakFinderOpen && !scenarioOpen;

  useEffect(() => {
    if (!restoreReady || !started || !isTournament || !mtt || !game.finished || mtt.handNo !== game.handNo) return;
    // Every table completes one hand before eliminations and balancing are applied.
    const timer = window.setTimeout(() => setMtt(previous => previous && previous.handNo === game.handNo ? advanceMttField(previous, tournamentSpeed, game, difficulty) : previous), 0);
    return () => window.clearTimeout(timer);
  }, [restoreReady, started, isTournament, mtt, game, tournamentSpeed, difficulty]);

  useEffect(() => {
    if (!restoreReady || !started || aofOpen || !isTournament || !mtt || matchOver || mttRemaining(mtt) <= 1) return;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      const now = Date.now();
      setClockNow(now);
      setMtt(previous => {
        if (!previous || previous.clock && now < previous.clock.nextBackgroundAt || previous.handNo === game.handNo && game.finished) return previous;
        return advanceMttBackground(previous, tournamentSpeed, now, difficulty);
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [restoreReady, started, aofOpen, isTournament, !!mtt, matchOver, game.handNo, game.finished, tournamentSpeed, difficulty]);

  useEffect(() => {
    if (!restoreReady || !mtt) return;
    const visibility = () => {
      const now = Date.now();
      setClockNow(now);
      setMtt(previous => {
        if (!previous?.clock) return previous;
        if (document.hidden) return mttClockTick(previous, now, false);
        return { ...previous, clock: { ...previous.clock, lastTickAt: now, nextBackgroundAt: now + MTT_BACKGROUND_INTERVAL_MS } };
      });
    };
    document.addEventListener("visibilitychange", visibility);
    return () => document.removeEventListener("visibilitychange", visibility);
  }, [restoreReady, !!mtt]);

  useEffect(() => {
    const active = restoreReady && started && !aofOpen && isTournament && !!mtt;
    const previous = mttClockActiveRef.current;
    mttClockActiveRef.current = active;
    if (previous === null || previous === active || !mtt) return;
    const now = Date.now();
    setClockNow(now);
    setMtt(field => {
      if (!field?.clock) return field;
      if (!active) return mttClockTick(field, now, false);
      return { ...field, clock: { ...field.clock, lastTickAt: now, nextBackgroundAt: now + MTT_BACKGROUND_INTERVAL_MS } };
    });
  }, [restoreReady, started, aofOpen, isTournament, !!mtt]);

  useEffect(() => {
    if (!restoreReady || !started || !mtt || mtt.heroPlace === null || mttRemaining(mtt) <= 1) return;
    const timer = window.setTimeout(() => setMtt(previous => previous && previous.handNo === mtt.handNo ? advanceMttField({ ...previous, clock: { ...(previous.clock ?? { elapsedMs: 0, lastTickAt: Date.now(), nextBackgroundAt: Date.now() }), elapsedMs: (previous.clock?.elapsedMs ?? 0) + 45000, lastTickAt: Date.now() } }, tournamentSpeed, undefined, difficulty) : previous), 350);
    return () => window.clearTimeout(timer);
  }, [restoreReady, started, mtt, tournamentSpeed, difficulty]);

  useEffect(() => {
    if (!restoreReady || !persistenceReady || !game.finished) return;
    let wallet = careerRef.current;
    if (gameMode === "cash" && wallet.cash?.id === game.tableId && badBeatResult(game)) {
      const paid = creditReward(wallet, "cash", game.tableId, `hand-${game.handNo}`, "bad-beat", 100 * wallet.cash.bb);
      if (paid && paid !== wallet) { wallet = paid; commitCareer(wallet); }
    }
    if (gameMode === "cash" && matchOver && wallet.cash?.id === game.tableId) {
      const closed = closeCash(wallet, game.tableId, game.players[0].stack);
      if (closed) commitCareer(closed);
    }
    if (gameMode === "tournament" && wallet.tournament?.id === game.tableId && wallet.tournament.bounty) {
      const events = mtt ? mtt.bounty?.events ?? [] : bountyEvents(game, game.tableId, `hand-${game.handNo}`, game.players.map((_, seat) => seat), Math.round(wallet.tournament.entry * 10));
      for (const event of events) {
        const heroShare = event.recipients.find(recipient => recipient.id === 0)?.cents ?? 0;
        if (heroShare > 0) wallet = creditReward(wallet, "tournament", game.tableId, event.id, "bounty", heroShare / 100) ?? wallet;
      }
      if (wallet !== careerRef.current) commitCareer(wallet);
    }
    if (gameMode === "tournament" && wallet.tournament?.id === game.tableId && (mtt ? mtt.heroPlace !== null || mttRemaining(mtt) <= 1 : game.players[0].stack <= 0 || playersAbleToContinue <= 1)) {
      if (mtt && mtt.handNo <= game.handNo) return;
      const standings = tournamentStandings(game.players.map(player => player.stack), game.tournamentFinishes ?? []);
      const place = mtt ? mtt.heroPlace ?? 1 : standings.find(entry => entry.seat === 0)?.place;
      if (place) {
        const paid = settleTournament(wallet, game.tableId, place, mtt ? mttStandings(mtt).map(entry => entry.place) : standings.map(entry => entry.place));
        if (paid) commitCareer(paid);
      }
    }
  }, [restoreReady, persistenceReady, game, gameMode, matchOver, playersAbleToContinue, mtt]);

  useEffect(() => {
    if (restoreReady && persistenceReady && matchOver && hasActiveTable) setHasActiveTable(false);
  }, [restoreReady, persistenceReady, matchOver, hasActiveTable]);

  function commitCareer(next: CareerWallet) {
    // Capture a session that is closed and replaced by another table in the same React update.
    // Only the ledger determines whether a session closed; this metadata never posts transactions.
    const previous=careerRef.current;
    if(previous.cash?.id===game.tableId&&next.cash?.id!==game.tableId&&sessionFinancials(next,"cash",game.tableId)?.closed)
      setSessionMetadata(items=>rememberSessionMetadata(items,{id:game.tableId,mode:"cash",hands:sessions[0]?.hands}));
    const previousAof=aofRef.current;
    const aofId=previousAof?`${previousAof.game.tableId}:${previousAof.runNo??1}`:"";
    if(previousAof&&previous.aof?.id===aofId&&next.aof?.id!==aofId&&sessionFinancials(next,"aof",aofId)?.closed)
      setSessionMetadata(items=>rememberSessionMetadata(items,{id:aofId,mode:"aof",hands:previousAof.runHands}));
    careerRef.current = next;
    setCareer(next);
  }

  function applyAofState(next: AofState, selectedStake?: number) {
    const previous = aofRef.current;
    let wallet = careerRef.current;
    const newRun = !!previous && (next.runNo ?? 1) !== (previous.runNo ?? 1);
    if (newRun) {
      if (!previous!.game.finished || aofPresentation(previous!).revealing) { setBankrollMessage("請先完成本手及揭牌，然後再開始新 Run。"); return; }
      const previousId = `${previous!.game.tableId}:${previous!.runNo ?? 1}`;
      const stake = selectedStake ?? aofContinuationStake(wallet, previousId, lobbyAofBb);
      if (wallet.aof) {
        const closed = closeAof(wallet, previousId, previous!.game.players[0].stack);
        if (!closed) { setBankrollMessage("未能結算目前 AOF 牌桌；請重新載入後再試。"); return; }
        wallet = closed;
      }
      const opened = openAof(wallet, `${next.game.tableId}:${next.runNo ?? 1}`, stake);
      if (!opened) { setBankrollMessage(`新 AOF 牌桌需要 ${8 * stake} C；目前餘額不足。`); return; }
      wallet = opened;
    } else if (previous && wallet.aof && next.game.handNo !== previous.game.handNo && previous.game.players[0].stack <= 0 && next.game.startingStacks[0] > 0) {
      const paid = buyAofLife(wallet, wallet.aof.id);
      if (!paid) {
        const ended = { ...previous, runFinished: true, lives: [0, ...aofLives(previous).slice(1)] };
        wallet = closeAof(wallet, wallet.aof.id, 0) ?? wallet;
        commitCareer(wallet); aofRef.current = ended; setAof(ended);
        setBankrollMessage("Bankroll 不足支付下一條命；本次 Run 已結束。可降低級別再開始。");
        return;
      }
      wallet = paid;
    }
    if (wallet.aof && next.game.finished && badBeatResult(next.game)) {
      wallet = creditReward(wallet, "aof", wallet.aof.id, `hand-${next.game.handNo}`, "bad-beat", 100 * wallet.aof.bb) ?? wallet;
    }
    if (next.runFinished && wallet.aof && !newRun) wallet = closeAof(wallet, wallet.aof.id, next.game.players[0].stack) ?? wallet;
    if (wallet !== careerRef.current) commitCareer(wallet);
    aofRef.current = next;
    setAof(next);
    setBankrollMessage("");
  }

  useEffect(() => {
    if (!autoNextHand || standardCinematic) return;
    let cancelled=false;
    let timer:number|undefined;
    const key=motionKey(game);
    const fastFold=quickFold && gameMode==="cash";
    if(fastFold){
      motionController.current?.reconcile(key);
      timer=window.setTimeout(nextHand,400);
    } else {
      const ready=motionController.current?.whenSettled(key,3200) ?? Promise.resolve();
      void ready.then(()=>{if(!cancelled)timer=window.setTimeout(nextHand,350)});
    }
    return ()=>{cancelled=true;window.clearTimeout(timer);};
  }, [autoNextHand, game.tableId, game.handNo, standardCinematic, quickFold, gameMode]);

  useEffect(() => {
    if (!autoSpectate || standardCinematic) return;
    motionController.current?.reconcile(motionKey(game));
    const timer = window.setTimeout(() => nextHand(), 900);
    return () => window.clearTimeout(timer);
  }, [autoSpectate, game.tableId, game.handNo, standardCinematic]);

  function nextHand() {
    if (mtt && isTournament && mtt.handNo <= game.handNo) return;
    const requestKey = `${game.tableId}:${game.handNo}`;
    if (nextHandRequested.current === requestKey) return;
    nextHandRequested.current = requestKey;
    motionController.current?.reconcile(motionKey(game));
    if (matchOver) {
      openLobby();
    }
    else {
      if (mtt && isTournament) {
        const ids = mtt.tables[0];
        const nextNo = mtt.handNo;
        const level = mttLevel(mtt, tournamentSpeed, Date.now());
        const blinds = TOURNAMENT_BLINDS[level];
        const bbAnte = level >= 2 ? blinds.big : 0;
        const stacks = ids.map(id => mtt.stacks[id]);
        const nextButton = Math.max(0, ids.indexOf(mtt.buttons?.[0] ?? ids[0]));
        let dealt = newHand(stacks, nextButton, nextNo, Math.random, stacks.map(() => MAX_REBUYS), game.tableId, 0, blinds.small, blinds.big, bbAnte, []);
        dealt = { ...dealt, mttSeatIds: ids, players: dealt.players.map((seat, index) => ({ ...seat, name: ids[index] === 0 ? "你" : `AI ${ids[index]}` })) };
        const movedSeats = ids.some(id => !game.mttSeatIds?.includes(id));
        if (movedSeats) dealt = addLog(dealt, `全場破桌／平衡座位 · 你迎戰新對手`);
        if (blinds.big !== game.bigBlind) dealt = addLog(dealt, `全場盲注升至 ${fmt(blinds.small)} / ${fmt(blinds.big)}${bbAnte ? ` · BB Ante ${fmt(bbAnte)}` : ""}`);
        setGame(dealt);
        setSessions(ids.map(id => id === 0 ? sessions[0] : mttSessions?.[id] ?? emptySessionStats()));
        setSelectedSeat(0);
        return;
      }
      const rebuying = isTournament ? [] : game.players.map((player, index) => player.stack <= 0 && game.rebuysUsed[index] < MAX_REBUYS ? index : -1).filter(index => index >= 0);
      if (rebuying.includes(0) && careerRef.current.cash?.id === game.tableId) {
        const paid = rebuyCash(careerRef.current, game.tableId);
        if (!paid) { nextHandRequested.current = ""; setBankrollMessage("餘額不足補回 100BB；請選較低級別開新桌。"); return; }
        commitCareer(paid);
      }
      const nextStacks = game.players.map((player, index) => rebuying.includes(index) ? REBUY_STACK : player.stack);
      const nextRebuys = game.rebuysUsed.map((used, index) => rebuying.includes(index) ? used + 1 : used);
      const nextSeats = game.players.map((player, index) => ({ ...player, stack: nextStacks[index] }));
      const nextButton = findNext(nextSeats, game.button, player => player.stack > 0) ?? 0;
      const nextNo = game.handNo + 1;
      const blinds = isTournament ? tournamentBlinds(nextNo, tournamentSpeed) : { small: 0.5, big: 1 };
      const bbAnte = isTournament ? tournamentBigBlindAnte(nextNo, tournamentSpeed) : 0;
      const dealt = { ...newHand(nextStacks, nextButton, nextNo, Math.random, nextRebuys, game.tableId, 0, blinds.small, blinds.big, bbAnte, isTournament ? game.tournamentFinishes ?? [] : undefined), allowRunouts: !isTournament };
      const blindUp = isTournament && blinds.big !== (game.bigBlind ?? 1);
      setGame(rebuying.length ? addLog(dealt, `${rebuying.map(index => PLAYER_NAMES[index]).join("、")} 自動 Re-buy 100BB`) : blindUp ? addLog(dealt, `盲注升至 ${fmt(blinds.small)} / ${fmt(blinds.big)}${bbAnte ? ` · BB Ante ${fmt(bbAnte)}` : ""}`) : dealt);
    }
  }

  function openLobby() {
    setLobbySize(tableSize);
    setLobbyGameMode(gameMode);
    setLobbyTournamentSpeed(tournamentSpeed);
    setStarted(false);
    setEntryView("home");
    setHint(null);
  }

  function startTable() {
    const tournament = lobbyGameMode === "tournament";
    const progress = careerProgress(careerRef.current);
    if (tournament && (!progress.stakes("tournament", TOURNAMENT_ENTRIES)[TOURNAMENT_ENTRIES.indexOf(lobbyTournamentEntry as typeof TOURNAMENT_ENTRIES[number])] || lobbyBounty && !progress.bounty)) { setBankrollMessage("呢個賽事尚未解鎖，請選擇已開放項目。"); return; }
    if (!tournament && !progress.stakes("cash", CASH_BIG_BLINDS)[CASH_BIG_BLINDS.indexOf(lobbyCashBb as typeof CASH_BIG_BLINDS[number])]) { setBankrollMessage("呢個級別尚未解鎖。"); return; }
    const fieldSize = tournament && lobbyMtt ? MTT_ENTRIES : lobbySize;
    let wallet = careerRef.current;
    if (wallet.cash?.id === game.tableId) {
      if (!game.finished) { setBankrollMessage("請先完成目前一手 Cash Game，再開新牌桌。"); return; }
      wallet = closeCash(wallet, game.tableId, game.players[0].stack) ?? wallet;
    }
    if (wallet.tournament?.id === game.tableId) { setBankrollMessage("目前錦標賽仍未結束；請先完成賽事。"); return; }
    const id = crypto.randomUUID();
    const opened = tournament ? openTournament(wallet, id, lobbyTournamentEntry, fieldSize, lobbyBounty) : openCash(wallet, id, lobbyCashBb);
    if (!opened) { setBankrollMessage(`Bankroll 不足支付 ${tournament ? lobbyTournamentEntry : lobbyCashBb * 100} C 買入；請揀較低級別。`); return; }
    commitCareer(opened);
    setBankrollMessage("");
    const blinds = tournament ? tournamentBlinds(1, lobbyTournamentSpeed) : { small: 0.5, big: 1 };
    const seats = tournament && lobbyMtt ? 8 : lobbySize;
    const stacks = Array(seats).fill(tournament ? TOURNAMENT_SPEEDS[lobbyTournamentSpeed].startingStack : 100);
    const firstHand = { ...newHand(stacks, 0, 1, Math.random, Array(seats).fill(tournament ? MAX_REBUYS : 0), id, 0, blinds.small, blinds.big, 0, tournament ? [] : undefined), allowRunouts: !tournament };
    setGame(tournament && lobbyMtt ? { ...firstHand, mttSeatIds: Array.from({ length: 8 }, (_, index) => index) } : firstHand);
    setMtt(tournament && lobbyMtt ? { ...newMttField(TOURNAMENT_SPEEDS[lobbyTournamentSpeed].startingStack), ...(lobbyBounty ? { bounty: { sessionId: id, cents: Math.round(lobbyTournamentEntry * 10), events: [] } } : {}) } : null);
    setClockNow(Date.now());
    setMttHighlightsOpen(false);
    setMttSessions(tournament && lobbyMtt ? Array.from({ length: MTT_ENTRIES }, () => emptySessionStats()) : null);
    setMttNotes({});
    setTournamentClock(tournament ? newDecisionClock("", 90_000, Date.now()) : null);
    setGameMode(lobbyGameMode);
    setTournamentSpeed(lobbyTournamentSpeed);
    setSessions(PLAYER_NAMES.slice(0, seats).map(() => emptySessionStats()));
    setCoachReviews([]);
    setProfitHistory([]);
    setSelectedSeat(0);
    setHint(null);
    setRaiseTo(blinds.big * 2.5);
    recordedHand.current = "";
    setHasActiveTable(true);
    setStarted(true);
    setEntryView("table");
  }

  function heroAction(action: HeroAction, target = 0) {
    if (game.turn !== 0 || game.finished) return;
    if(heroActionRequested.current===game)return;
    heroActionRequested.current=game;
    motionController.current?.reconcile(motionKey(game));
    gameAudio.accepted(motionKey(game),`action:${game.actionId}`);
    const review = rateHeroDecision(game, action, target);
    setCoachReviews(previous => [review, ...previous].slice(0, 200));
    setHint(null);
    setGame(previous => act(previous, 0, action, target));
  }

  function openHandReview(id?: string) {
    const hand = handHistory.find(item => item.id === id) ?? handHistory[0];
    setSelectedHandId(hand?.id ?? null);
    setReplayIndex(hand ? Math.max(0, hand.frames.length - 1) : 0);
    setReviewOpen(true);
  }

  function selectReviewHand(id: string) {
    const hand = handHistory.find(item => item.id === id);
    setSelectedHandId(id);
    setReplayIndex(hand ? Math.max(0, hand.frames.length - 1) : 0);
  }

  function toggleFavourite(id: string) {
    setHandHistory(previous => previous.map(hand => hand.id === id ? { ...hand, favourite: !hand.favourite } : hand));
  }

  function openLeakHand(id: string) {
    setLeakFinderOpen(false);
    openHandReview(id);
  }

  function openScenarioLab() {
    setPracticePlan(null);
    setScenarioOpen(true);
  }

  function startLeakPractice(plan: PracticePlan) {
    setPracticePlan(plan);
    setLeakFinderOpen(false);
    setScenarioOpen(true);
  }

  const session = sessions[0];
  const selectedStats = sessions[selectedSeat];
  const selectedCareerKey = selectedSeat > 0 && !game.mttSeatIds ? `${isTournament ? "sng" : "ai"}:${selectedSeat}` : null;
  const selectedCareerProfile = selectedCareerKey ? opponentProfiles[selectedCareerKey] : undefined;
  const selectedMttId = selectedSeat > 0 ? game.mttSeatIds?.[selectedSeat] : undefined;
  const selectedMttNoteKey = Number.isInteger(selectedMttId) && selectedMttId! > 0 && selectedMttId! < MTT_ENTRIES ? String(selectedMttId) : null;
  const percent = (part: number, total = selectedStats.hands) => statPercent(part, total);
  const coachScore = session.decisions ? Math.round(session.coachPoints / session.decisions) : 0;
  const coachLetter = coachScore >= 90 ? "A" : coachScore >= 80 ? "B" : coachScore >= 68 ? "C" : coachScore >= 55 ? "D" : session.decisions ? "F" : "—";
  const latestReview = coachReviews[0];
  const visibleHint = hint && hint.handNo === game.handNo && hint.actionId === game.actionId && game.turn === 0 ? hint : null;
  const selectedVpip = statPercent(selectedStats.vpipHands, selectedStats.hands);
  const selectedPfr = statPercent(selectedStats.pfrHands, selectedStats.hands);
  const selectedProfile = selectedStats.hands < 5 ? "樣本累積中" : selectedVpip < 20 ? "緊手型" : selectedVpip > 38 ? "鬆手型" : selectedPfr >= selectedVpip * 0.72 ? "主動進取" : "跟注偏多";
  const revealedAi = game.finished ? game.players.filter((player, index) => index !== 0 && opponentHoleVisible(true, game.street, player.folded, studyMode)) : [];
  const latestProfit = profitHistory[profitHistory.length - 1];
  const pendingRebuys = !isTournament && game.finished ? game.players.map((player, index) => player.stack <= 0 && game.rebuysUsed[index] < MAX_REBUYS ? index : -1).filter(index => index >= 0) : [];
  const selectedRebuys = game.rebuysUsed[selectedSeat];
  const selectedRebuysLeft = MAX_REBUYS - selectedRebuys;
  const blindLevel = mtt ? mttLevel(mtt, tournamentSpeed, clockNow) + 1 : tournamentLevel(game.handNo, tournamentSpeed) + 1;
  const blindCountdown = handsUntilBlindUp(game.handNo, tournamentSpeed);
  const handsPerLevel = TOURNAMENT_SPEEDS[tournamentSpeed].handsPerLevel;
  const mttLevelRemaining = mtt ? Math.max(0, MTT_LEVEL_MS[tournamentSpeed] - mttElapsed(mtt, clockNow) % MTT_LEVEL_MS[tournamentSpeed]) : 0;
  const mttLevelProgress = mtt ? mttElapsed(mtt, clockNow) % MTT_LEVEL_MS[tournamentSpeed] / MTT_LEVEL_MS[tournamentSpeed] : 0;
  const averageStack = mtt ? mttAverage(mtt) : game.players.filter(player => player.stack > 0).reduce((sum, player) => sum + player.stack, 0) / Math.max(1, game.players.filter(player => player.stack > 0).length);
  const paidPlaces = mtt ? mttPayoutShares() : payoutShares(tableSize);
  const displayedRemaining = tournamentRemainingForPresentation(game.startingStacks,game.players.map(p=>p.stack),game.finished,mtt?playersAbleToContinue:undefined);
  const tournamentStatus = tournamentPhase(displayedRemaining, mtt ? MTT_ENTRIES : tableSize);
  const phaseLabel = { complete: "完賽", bubble: "錢圈前夕", "in-the-money": "獎勵圈", early: "賽事進行中" }[tournamentStatus];
  const standings = isTournament ? tournamentStandings(game.finished?game.players.map(player => player.stack):game.startingStacks, game.tournamentFinishes ?? []) : [];
  const heroPlace = mtt ? mtt.heroPlace ?? mttStandings(mtt).find(entry => entry.id === 0)?.place : standings.find(entry => entry.seat === 0)?.place;
  const cashStake = career.cash?.id === game.tableId ? career.cash.bb : -(career.transactions.find(tx => tx.id === `cash:${game.tableId}:buy-in`)?.amount ?? -100) / 100;
  const tournamentEntry = career.tournament?.id === game.tableId ? career.tournament.entry : -(career.transactions.find(tx => tx.id === `tournament:${game.tableId}:entry`)?.amount ?? 0);
  const tournamentPrizePool = tournamentEntry > 0 ? tournamentEntry * (mtt ? MTT_ENTRIES : tableSize) : 0;
  const cashOnTable = career.cash?.id === game.tableId ? Math.round(game.players[0].stack * career.cash.bb * 100) / 100 : 0;
  const aofOnTable = career.aof && aof && career.aof.id === `${aof.game.tableId}:${aof.runNo ?? 1}` ? Math.round(aof.game.players[0].stack * career.aof.bb * 100) / 100 : 0;
  const cashStartingBalance = career.balance + (career.cash?.id === game.tableId && game.finished ? cashOnTable : 0);
  const aofStartingBalance = career.balance + (career.aof && aof ? aofOnTable : 0);
  const standardRisk = careerStakeRisk(lobbyGameMode, cashStartingBalance, lobbyGameMode === "cash" ? lobbyCashBb : lobbyTournamentEntry);
  const aofRisk = careerStakeRisk("aof", aofStartingBalance, lobbyAofBb);
  const riskDescription = (risk: CareerStakeRisk, mode: "cash" | "tournament" | "aof") => {
    if (risk.level === "unaffordable") return "目前餘額不足支付首次買入；請揀較低級別。";
    if (mode === "aof") return risk.level === "caution" ? "可以開始，但目前未夠支付完整三命；爆倉時可能無法補命。" : "額外兩條命只喺爆倉並選擇繼續時先會扣款。";
    return risk.level === "caution" ? `低於建議儲備 ${risk.recommendedEntries} 次買入；仍可自行選擇呢個級別。` : `達到建議儲備 ${risk.recommendedEntries} 次買入。`;
  };
  const syncPending=!!mtt && game.finished && mtt.handNo<=game.handNo;
  const fieldComplete=isTournament && playersAbleToContinue<=1 && !syncPending && (!!mtt||game.finished);
  const finalHeroPlace=isTournament && !syncPending ? mtt ? mtt.heroPlace ?? (fieldComplete ? heroPlace??null:null) : game.tournamentFinishes?.find(entry=>entry.seat===0)?.place ?? (fieldComplete ? heroPlace??null:null) : null;
  const noticeRemaining=displayedRemaining;
  const noticePhase=tournamentPhase(noticeRemaining,mtt?MTT_ENTRIES:tableSize);
  const tournamentSnapshot=useMemo(()=>isTournament ? tournamentPresentation(game.tableId,blindLevel,noticeRemaining,mtt?MTT_ENTRIES:tableSize,noticePhase,mtt?mtt.tables.filter(t=>t.length).length:1,
    (mtt?.tables.find(t=>t.includes(0))??game.mttSeatIds??[]).join(","),finalHeroPlace,syncPending):null,
    [isTournament,game.tableId,blindLevel,noticeRemaining,mtt,tableSize,noticePhase,game.mttSeatIds,finalHeroPlace,syncPending]);
  useEffect(() => {
    if (!restoreReady || !persistenceReady || saveConflict || !tournamentSnapshot) return;
    // Field standings are still provisional while the hero's hand is being settled.
    const recap: RecapState = {
      id: tournamentSnapshot.id, players: tournamentSnapshot.remaining,
      paid: mtt ? MTT_PAID : payoutShares(tableSize).length, tables: tournamentSnapshot.tableCount,
      place: tournamentSnapshot.heroPlace, round: mtt?.handNo ?? game.handNo,
      seats: mtt?.tables.find(table => table.includes(0)), moves: mtt?.moved, stacks: mtt?.stacks,
    };
    const prior = previousRecap.current;
    if (tournamentSnapshot.syncPending) {
      if (!prior || prior.id !== recap.id) previousRecap.current = recap;
      return;
    }
    previousRecap.current = recap;
    if (!career.transactions.some(tx => tx.mode === "tournament" && tx.kind === "entry" && tx.sessionId === recap.id)) return;
    const linkedHand = game.finished && (mtt ? prior?.round === game.handNo && recap.round === game.handNo + 1 : true)
      ? `${game.tableId}-${game.handNo}` : undefined;
    const moments = newTournamentMoments(prior, recap, Date.now(), linkedHand);
    if (moments.length) setTournamentMoments(records => rememberTournamentMoments(records, moments));
  }, [restoreReady, persistenceReady, saveConflict, tournamentSnapshot, mtt, tableSize, game.handNo, game.finished, game.tableId, career.transactions]);
  const notificationScope=aofOpen&&aof?`aof:${aof.game.tableId}:${aof.runNo??1}`:entryView==="table"?game.tableId:entryView;
  const noticeState=useCareerNotices(career,tournamentSnapshot,restoreReady&&persistenceReady&&!saveConflict,notificationScope,entryView==="home"||(!aofOpen&&game.turn!==0&&!standardCinematic&&!game.runoutPending));
  const noticePanel=<CareerNotices {...noticeState} mode={motionMode}/>;
  const currentSession=useMemo(()=>sessionFinancials(career,gameMode,game.tableId),[career,gameMode,game.tableId]);
  useEffect(()=>{
    if(!restoreReady||!persistenceReady)return;
    if(currentSession?.closed)setSessionMetadata(previous=>rememberSessionMetadata(previous,{id:game.tableId,mode:gameMode,
      ...(isTournament&&finalHeroPlace!==null?{place:finalHeroPlace,entrants:mtt?MTT_ENTRIES:tableSize,fieldComplete}:{}),
      hands:(mtt?mttSessions?.[0]:sessions[0])?.hands}));
    if(aof){const id=`${aof.game.tableId}:${aof.runNo??1}`;if(sessionFinancials(career,"aof",id)?.closed)setSessionMetadata(previous=>rememberSessionMetadata(previous,{id,mode:"aof",hands:aof.runHands}));}
  },[restoreReady,persistenceReady,currentSession,game.tableId,gameMode,isTournament,finalHeroPlace,fieldComplete,mtt,tableSize,mttSessions,sessions,aof,career]);
  const careerHoldings=holdings(career,{id:game.tableId,stack:hero.stack},aof?{id:`${aof.game.tableId}:${aof.runNo??1}`,stack:aof.game.players[0].stack}:undefined);
  const recentSessions=useMemo(()=>recentCompleted(career),[career]);
  const recapPanel = (id: string, place?: number | null) => <TournamentRecap
    moments={tournamentRecap(tournamentMoments, career, id, place)}
    canReplay={id => handHistory.some(hand => hand.id === id && hand.frames.length > 0)}
    onReplay={id => { setTournamentInfoOpen(false); openHandReview(id); }} />;
  const recentSummary=(summary:SessionFinancials)=>{
    const current=summary.id===game.tableId&&summary.mode===gameMode;
    const meta=sessionMetadata.find(item=>item.id===summary.id&&item.mode===summary.mode);
    const review=handHistory.find(item=>item.id.startsWith(summary.id+"-")&&/^\d+$/.test(item.id.slice(summary.id.length+1)));
    const place = current ? finalHeroPlace : meta?.place;
    return <><SessionSummary summary={summary} place={place} entrants={current&&isTournament?(mtt?MTT_ENTRIES:tableSize):meta?.entrants}
      fieldComplete={current?fieldComplete:meta?.fieldComplete} hands={current?(mtt?mttSessions?.[0]?.hands:sessions[0]?.hands):meta?.hands}
      stats={current?(mtt?mttSessions?.[0]:sessions[0]):undefined} onReview={review?()=>openHandReview(review.id):undefined}/>
      {summary.mode === "tournament" && recapPanel(summary.id, place)}</>;
  };

  const saveStatusLabel = saveStatus === "loading" ? "恢復中" : saveStatus === "saving" ? "儲存中" : saveStatus === "saved" ? "已儲存" : "同步失敗";
  const toggleAutoResume = () => { const next = !autoResume; setAutoResume(next); window.localStorage.setItem("poker-auto-resume", next ? "yes" : "no"); };
  const reviewModal = reviewOpen ? <HandReviewModal unfinishedHandId={!game.finished ? `${game.tableId}-${game.handNo}` : null} returnToTurn={mobile.portrait && started && !aofOpen && !game.finished && game.turn===0 ? ()=>{setReviewOpen(false);mobile.setPanel("")}:undefined} history={handHistory} selectedId={selectedHandId} replayIndex={replayIndex} studyMode={studyMode} onStudyMode={() => setStudyMode(value => !value)} onSelect={selectReviewHand} onReplay={setReplayIndex} onToggleFavourite={toggleFavourite} onClose={() => setReviewOpen(false)} /> : null;
  const leakModal = leakFinderOpen ? <LeakFinderModal history={handHistory} onOpenHand={openLeakHand} onStartPractice={startLeakPractice} onClose={() => setLeakFinderOpen(false)} /> : null;
  const scenarioModal = scenarioOpen ? <ScenarioTrainer plan={practicePlan} onClose={() => setScenarioOpen(false)} /> : null;
  const highlightedHand = mtt?.highlights?.find(item => item.id === selectedMttHighlight) ?? mtt?.highlights?.[0];
  const mttHighlightsModal = mttHighlightsOpen && mtt ? <div className="review-overlay" role="dialog" aria-modal="true" aria-label="多桌賽精華牌局"><div className="review-modal mtt-review"><div className="review-header"><div><span>200-PLAYER TOURNAMENT</span><h2>全場關鍵牌局 · 最近 {mtt.highlights?.length ?? 0} 手</h2></div><button aria-label="關閉精華" onClick={() => setMttHighlightsOpen(false)}>×</button></div><div className="review-layout"><div className="review-list">{(mtt.highlights ?? []).map(item => <button key={item.id} className={`mtt-highlight-select ${highlightedHand?.id === item.id ? "selected" : ""}`} onClick={() => setSelectedMttHighlight(item.id)}><b>{item.label} · 第 {item.table} 桌</b><small>背景第 {item.handNo} 手 · {new Date(item.at).toLocaleTimeString("zh-HK", { hour: "2-digit", minute: "2-digit" })}</small></button>)}</div><div className="replayer mtt-highlight-detail">{highlightedHand ? <><h3>{highlightedHand.label} · 第 {highlightedHand.table} 桌</h3><p>{highlightedHand.busts.length ? `${highlightedHand.busts.map(id => `AI ${id}`).join("、")} 出局` : "大底池／決賽桌牌局"} · {highlightedHand.winners.map(id => `AI ${id}`).join("、")} 收池</p><div className="mtt-highlight-board">{highlightedHand.board.map((card, index) => <CardView key={index} card={card} mini />)}</div><div className="mtt-highlight-seats">{highlightedHand.ids.map((id, index) => <div key={id}><b>AI {id} · {fmt(highlightedHand.starting[index])} → {fmt(highlightedHand.ending[index])}</b><span>{highlightedHand.holes[index]?.map((card, slot) => <CardView key={slot} card={card} mini />)}</span></div>)}</div><div className="mtt-highlight-actions"><h4>行動紀錄</h4>{highlightedHand.actions.map((line, index) => <p key={index}>{line}</p>)}{highlightedHand.potSummary.map((line, index) => <strong key={index}>{line}</strong>)}</div></> : <p>打出背景桌關鍵牌局後，可以喺度翻查底牌、行動同收池。</p>}</div></div></div></div> : null;
  const fieldStandings = mtt ? mttStandings(mtt) : standings.map(entry => ({ id: entry.seat, place: entry.place, stack: entry.stack }));
  const tournamentInfoModal = tournamentInfoOpen && (gameMode === "tournament" || lobbyGameMode === "tournament") ? <div className="review-overlay" role="dialog" aria-modal="true" aria-label="錦標賽資訊頁"><div className="review-modal tournament-info-modal"><div className="review-header"><div><span>TOURNAMENT LOBBY</span><h2>{mtt ? "200 人多桌賽" : `${tableSize} 人單桌賽`} · 賽事資訊</h2></div><button aria-label="關閉錦標賽資訊" onClick={() => setTournamentInfoOpen(false)}>×</button></div><div className="tournament-info-content">
    <div className="tournament-info-summary"><div><span>全場剩餘</span><strong>{displayedRemaining} 人</strong></div><div><span>{finalHeroPlace!==null?"個人最終名次":"暫列名次"}</span><strong>第 {finalHeroPlace ?? heroPlace ?? "—"} 名</strong></div><div><span>獎勵圈</span><strong>前 {mtt ? MTT_PAID : paidPlaces.length} 名</strong></div><div><span>獎池</span><strong>{fmt(tournamentPrizePool)} C</strong></div></div>
    {recapPanel(game.tableId, finalHeroPlace)}
    <section><h3>盲注結構 · {TOURNAMENT_SPEEDS[tournamentSpeed].label}</h3><p>{mtt ? `每 ${Math.round(MTT_LEVEL_MS[tournamentSpeed] / 60000)} 分鐘升盲；關頁或離開牌桌暫停` : `每 ${TOURNAMENT_SPEEDS[tournamentSpeed].handsPerLevel} 手升盲`} · 第 3 級起 BB Ante</p><div className="tournament-info-list">{TOURNAMENT_BLINDS.slice(Math.max(0, blindLevel - 2), Math.min(TOURNAMENT_BLINDS.length, blindLevel + 6)).map((blind, index) => { const level = Math.max(0, blindLevel - 2) + index + 1; return <div className={level === blindLevel ? "current" : ""} key={level}><span>Level {level}</span><b>{fmt(blind.small)} / {fmt(blind.big)}</b><small>Ante {level >= 3 ? fmt(blind.big) : "—"}</small></div>; })}</div></section>
    <section><h3>{fieldComplete?"最終排名":"暫列及已確定名次"} · 前 12 名</h3><div className="tournament-info-list">{fieldStandings.slice(0, 12).map(entry => <div className={entry.id === 0 ? "current" : ""} key={entry.id}><span>#{entry.place} {entry.id === 0 ? "你" : `AI ${entry.id}`}</span><b>{fmt(entry.stack)} 籌碼</b><small>{entry.stack > 0 ? `${fmt(entry.stack / (game.bigBlind ?? 1))} BB` : "OUT"}</small></div>)}{!fieldStandings.slice(0, 12).some(entry => entry.id === 0) && <div className="current"><span>#{heroPlace ?? "—"} 你</span><b>{fmt(hero.stack)} 籌碼</b></div>}</div></section>
    <section><h3>獎勵結構</h3><div className="tournament-info-list">{paidPlaces.map((share, index) => <div key={index}><span>第 {index + 1} 名</span><b>{fmt(tournamentPrizePool * share / 100)} C</b><small>{fmt(share)}%</small></div>)}</div></section>
    <section><h3>{mtt ? "進行中牌桌" : "目前牌桌"}</h3><div className="tournament-info-tables">{mtt ? mtt.tables.map((table, index) => table.length ? <div key={index}><b>第 {index + 1} 桌 {table.includes(0) ? "· 你所在" : ""}</b><span>{table.length} 人 · 平均 {fmt(table.reduce((total, id) => total + mtt.stacks[id], 0) / table.length)} 籌碼</span></div> : null) : <div><b>本桌</b><span>{game.players.filter(player => player.stack > 0).length} 人 · 平均 {fmt(averageStack)} 籌碼</span></div>}</div></section>
  </div></div></div> : null;

  const downloadRawSave = () => {
    try {
      const backup = readSaveBackup();
      const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), ...backup }, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a"); link.href = url; link.download = `poker-save-backup-${Date.now()}.json`; link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { setSaveFailure("瀏覽器暫時不允許讀取存檔，無法下載備份。請勿清除網站資料。"); }
  };

  const downloadBeforeImport = () => {
    try {
      const raw = window.localStorage.getItem(`poker-before-import:${storageKey()}`);
      if (!raw) { window.alert("呢部裝置暫時冇匯入前存檔。"); return; }
      const url = URL.createObjectURL(new Blob([raw], { type: "application/json" }));
      const link = document.createElement("a"); link.href = url; link.download = `poker-before-import-${Date.now()}.json`; link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { window.alert("未能讀取匯入前存檔。"); }
  };
  const importBackup = async (file: File | undefined) => {
    if (!file) return;
    try {
      if (saveInFlight.current || pendingSave.current) throw new Error("請等目前進度儲存完成後再匯入。");
      const expected = readSaveBackup();
      const candidate = await decodeSaveBackup(await file.text(), value => {
        return isRecoverablePokerState(value);
      });
      if (!isSavedPokerState(candidate)) throw new Error("備份格式不完整。");
      if (!window.confirm(`備份時間：${new Date(candidate.savedAt).toLocaleString("zh-HK")}。還原會取代目前進度，現有存檔會先保留喺本機。請先關閉其他遊戲分頁。確定繼續？`)) return;
      if (saveInFlight.current || pendingSave.current) throw new Error("目前進度仍在儲存，請稍後再試。");
      await importSaveState(candidate, expected);
      window.location.reload();
    } catch (error) {
      window.alert(`未能匯入備份：${error instanceof Error ? error.message : "檔案無效或瀏覽器儲存空間不足"}。原有存檔已保留。`);
    }
  };
  const resetCareer = async () => {
    try {
      if (saveInFlight.current || pendingSave.current) throw new Error("請等目前進度儲存完成後再重設。");
      const expected = readSaveBackup();
      if (!window.confirm("重設會清除目前生涯、資金、進行中牌局、成就及牌局紀錄，並由 3,000 C 重新開始。原存檔會保存在本機，可用「下載匯入前存檔」備份。請先關閉其他遊戲分頁。確定重設？")) return;
      if (saveInFlight.current || pendingSave.current) throw new Error("目前進度仍在儲存，請稍後再試。");
      try {
        await resetSaveState(expected);
      } catch (error) {
        if (!(error instanceof Error) || error.name !== "ResetBackupQuotaExceeded") throw error;
        if (!window.confirm("儲存空間不足，無法保留重設前備份。繼續會取代目前存檔，而且未必可以還原。建議先按取消，再使用「下載存檔備份」。確定要不保留備份而重設？")) return;
        if (saveInFlight.current || pendingSave.current) throw new Error("目前進度仍在儲存，請稍後再試。");
        await resetSaveState(expected, true);
      }
      window.location.reload();
    } catch (error) { window.alert(`未能重設：${error instanceof Error ? error.message : "請檢查瀏覽器儲存空間"}。原有存檔已保留。`); }
  };
  const backupControls = <div className="backup-controls"><button type="button" onClick={downloadRawSave}>下載存檔備份</button><button type="button" onClick={downloadBeforeImport}>下載匯入前存檔</button><label>匯入存檔備份<input type="file" accept="application/json,.json" onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; void importBackup(file); }} /></label></div>;

  if (!restoreReady) return <main className="restore-shell"><div className="restore-card"><span>♠</span><b>正在恢復牌局</b><small>載入籌碼、Session統計及最近手牌…</small></div></main>;
  if (!persistenceReady || saveConflict) return <main className="restore-shell"><div className="restore-card"><span>♠</span><b>{localRecovery ? cloudRecovery ? "本機備份比本機存檔新" : "找到呢部裝置嘅本機備份" : saveConflict ? "存檔無法同步或已由另一分頁更新" : "暫時無法恢復存檔"}</b><small>{localRecovery ? `本機備份：${new Date(localRecovery.savedAt).toLocaleString("zh-HK")}。${cloudRecovery ? "請揀本機進度或較舊嘅本機進度；唔會自動覆蓋。" : "本機暫時冇可讀牌局，請選擇是否恢復。"}` : saveFailure || "為免資金帳本錯亂，請重新載入最新牌局。"}</small>{localRecovery && <><button className="resume-table" onClick={() => { if (damagedPrimary.current) { void importSaveState(localRecovery).then(() => window.location.reload()).catch(() => setSaveFailure("未能恢復；請先下載備份及檢查儲存空間。")); return; } hydrateSaved(localRecovery); setLocalRecovery(null); setCloudRecovery(null); setPersistenceReady(true); setSaveStatus("saving"); }}>恢復較新本機備份</button>{cloudRecovery ? <button className="resume-table" onClick={() => { hydrateSaved(cloudRecovery); setLocalRecovery(null); setCloudRecovery(null); setPersistenceReady(true); setSaveStatus("saving"); }}>使用本機存檔</button> : !damagedPrimary.current && <button className="resume-table" onClick={() => { if (cacheOwner.current) window.localStorage.removeItem(`poker-local-save:${cacheOwner.current}`); setLocalRecovery(null); setPersistenceReady(true); setSaveStatus("saving"); }}>放棄備份，開始新職涯</button>}</>}<p>請勿清除網站資料；可以先下載現有存檔作備份。</p>{backupControls}<button className="resume-table" onClick={() => window.location.reload()}>重新載入</button></div></main>;

  const enterAof = () => {
    if (!aof) {
      const next = newAof(lobbyAofVariant);
      const opened = openAof(careerRef.current, `${next.game.tableId}:1`, lobbyAofBb);
      if (!opened) { setBankrollMessage(`AOF 第一條命需要 ${lobbyAofBb * 8} C；請揀較低級別。`); return; }
      commitCareer(opened); aofRef.current = next; setAof(next);
    }
    setBankrollMessage(""); setEntryView("table"); setAofOpen(true);
  };
  const startNewAof = () => {
    if (!careerProgress(careerRef.current).stakes("aof", AOF_BIG_BLINDS)[AOF_BIG_BLINDS.indexOf(lobbyAofBb as typeof AOF_BIG_BLINDS[number])]) { setBankrollMessage("呢個 AOF 級別尚未解鎖。"); return; }
    if (!aof) { enterAof(); return; }
    const previous = aof;
    if (!previous.game.finished || aofPresentation(previous).revealing) { setBankrollMessage("請先完成目前牌局及揭牌，再開始新 Run。"); return; }
    const next = { ...aofRestartRun(previous), variant: lobbyAofVariant, lives: lobbyAofVariant === "standard" ? [1,1,1,1] : [3,3,3,3], bossActive: false, bossStage: 0 };
    applyAofState(next, lobbyAofBb);
    if (aofRef.current === next) { setEntryView("table"); setAofOpen(true); }
  };
  const chooseMode = (mode: "cash" | "tournament" | "aof") => { setSetupMode(mode); if (mode !== "aof") setLobbyGameMode(mode); setEntryView("setup"); setStarted(false); setHint(null); setBankrollMessage(""); };
  const openModeLobby = (mode: GameMode) => { setLobbyGameMode(mode); setLobbySize(tableSize); setSetupMode(mode); setEntryView("setup"); setStarted(false); setHint(null); };
  if (aofOpen && aof) {
    const runId = `${aof.game.tableId}:${aof.runNo ?? 1}`;
    const firstLife = career.transactions.find(tx => tx.id === `aof:${runId}:life:1`);
    const runTransactions = career.transactions.filter(tx => tx.mode === "aof" && tx.sessionId === runId);
    const runInvested = -runTransactions.filter(tx => tx.kind === "life").reduce((sum, tx) => sum + tx.amount, 0);
    const runReturned = runTransactions.filter(tx => tx.kind === "cash-out").reduce((sum, tx) => sum + tx.amount, 0);
    const walletOpen = career.aof?.id === runId;
    const cashOutAof = () => {
      const current = aofRef.current;
      if (!current || !current.game.finished || aofPresentation(current).revealing || current.runFinished) return;
      const id = `${current.game.tableId}:${current.runNo ?? 1}`;
      const closed = closeAof(careerRef.current, id, current.game.players[0].stack);
      if (!closed) { setBankrollMessage("未能兌回籌碼；請重新載入後再試。"); return; }
      const ended = { ...current, runFinished: true, cashOutEarly: true };
      commitCareer(closed); aofRef.current = ended; setAof(ended);
      setBankrollMessage(`已兌回 ${fmt(current.game.players[0].stack * (career.aof?.bb ?? lobbyAofBb))} C 至 Bankroll。`);
    };
    return <AofTable financialSummary={sessionFinancials(career,"aof",runId)} sessionNotice={noticePanel} jackpotAmount={career.transactions.find(tx => tx.id === `aof:${aof.game.tableId}:${aof.runNo ?? 1}:bad-beat:hand-${aof.game.handNo}`)?.amount ?? 0} squeezeEnabled={riverSqueeze} onToggleSqueeze={toggleRiverSqueeze} state={aof} onChange={applyAofState} onExit={() => { setAofOpen(false); setEntryView("home"); }} onCashOut={cashOutAof} saveStatus={saveStatusLabel} careerBalance={career.balance} careerStake={firstLife ? -firstLife.amount / 8 : lobbyAofBb} bankrollMessage={bankrollMessage} legacy={!firstLife} runInvested={runInvested} runReturned={runReturned} walletOpen={walletOpen} />;
  }

  if (entryView === "home") return <><main className="mode-home-shell"><section className="mode-home" aria-labelledby="mode-home-title">
    <header className="mode-home-head"><span className="mode-home-kicker">POKER CAREER · 100BB</span><h1 id="mode-home-title">職涯大廳</h1><p>查看虛擬資金、牌局及個人進度。所有模式均為單機遊戲。</p></header>
    <CareerDashboard wallet={career} holdings={careerHoldings} saveLabel={saveStatusLabel}/>{noticePanel}
    {saveStatus === "error" && <p className="bankroll-message" role="alert">{saveFailure || "本機同步失敗，請檢查網絡。"}</p>}
    {(activeStandardTable || aof) && <section className="mode-home-continue" aria-label="繼續牌局"><h2>繼續上次牌局</h2><div>{activeStandardTable && <button onClick={() => { setEntryView("table"); setStarted(true); }}><span>{gameMode === "tournament" ? `錦標賽 · ${mtt ? "200 人" : `${tableSize} 人`}` : `Cash Game · ${tableSize} 人`}<small>第 {game.handNo} 手 · {fmt(hero.stack)}{gameMode === "tournament" ? " 籌碼" : " BB"}</small></span><span>繼續 →</span></button>}{aof && <button onClick={enterAof}>AOF · {aof.runFinished ? "查看結果" : "目前 Run"}<span>繼續 →</span></button>}</div></section>}
    <section className="mode-home-choices" aria-label="選擇遊戲模式"><h2>開新場</h2><div className="mode-home-grid">
      <button className="mode-home-choice" onClick={() => chooseMode("cash")}><span className="mode-icon">♠</span><span className="mode-copy"><small>01 · 現金桌</small><strong>Cash Game</strong><em>2–8 人 · 100BB · 最多補碼兩次</em></span><span className="mode-arrow">→</span></button>
      <button className="mode-home-choice" onClick={() => chooseMode("tournament")}><span className="mode-icon">♛</span><span className="mode-copy"><small>02 · 賽事</small><strong>錦標賽</strong><em>單桌或 200 人 · 升盲 · 獎勵圈</em></span><span className="mode-arrow">→</span></button>
      <button className="mode-home-choice" onClick={() => chooseMode("aof")}><span className="mode-icon">♦</span><span className="mode-copy"><small>03 · 快速娛樂</small><strong>AOF Run</strong><em>4 人 · 8BB · 三條命同 Boss Run</em></span><span className="mode-arrow">→</span></button>
    </div></section>
    <AchievementCollection wallet={career}/><RecentLedger wallet={career}/>
    {recentSessions.length>0&&<section className="career-recent-sessions"><h2>最近完成場次</h2>{recentSessions.map(summary=><details className="career-expand" key={summary.mode+summary.id}><summary>{summary.mode==="tournament"?"錦標賽":summary.mode==="aof"?"AOF":"Cash Game"} · {summary.net>0?"+":""}{fmt(summary.net)} C</summary>{recentSummary(summary)}</details>)}</section>}
    <AudioSettings/>
    <div className="mode-home-restore"><span>{lastSavedAt ? `上次本機儲存：${new Date(lastSavedAt).toLocaleString("zh-HK", { dateStyle: "short", timeStyle: "short" })}` : "尚未有已完成嘅牌局存檔"}</span><label><input type="checkbox" checked={autoResume} onChange={toggleAutoResume} /> 下次自動返回牌桌</label></div>
    <details className="career-expand"><summary>存檔及資料管理</summary>{backupControls}<button className="career-reset" type="button" onClick={() => void resetCareer()}>重設所有存檔</button></details>
    <div className="mode-home-footer"><button onClick={() => openHandReview()}>最近牌局 · {handHistory.length}/100</button>{gameMode === "tournament" && (hasActiveTable || mtt) && <button onClick={() => setTournamentInfoOpen(true)}>錦標賽資訊</button>}<button onClick={() => setLeakFinderOpen(true)}>Leak Finder</button><button onClick={openScenarioLab}>情境訓練</button></div>
  </section></main>{reviewModal}{leakModal}{scenarioModal}{mttHighlightsModal}{tournamentInfoModal}</>;

  if (!started) return <><main className="lobby-shell">
    <section className="lobby-card" aria-labelledby="lobby-title">
      <div className="mode-setup-nav"><button onClick={() => setEntryView("home")}>← 返回首頁</button><span>{setupMode === "aof" ? "AOF" : setupMode === "tournament" ? "錦標賽" : "Cash Game"} · 開局設定</span></div>
      <section className="career-home" aria-label="職涯首頁">
        <div className="career-home-head"><span>POKER CAREER</span><h1 id="lobby-title">職涯首頁</h1><p>揀級別之前，先睇清楚可以動用嘅虛擬資金。</p></div>
        <div className="career-home-balance"><span>可用資金</span><strong>{fmt(career.balance)} <small>C</small></strong><em>由 3,000 C 起步 · 買入及獎金逐筆記錄</em></div>
        <div className="career-home-holdings">
          <div><span>Cash 桌上籌碼</span><b>{fmt(cashOnTable)} C</b></div>
          <div><span>AOF 桌上籌碼</span><b>{fmt(aofOnTable)} C</b></div>
          <div><span>錦標賽已付報名費</span><b>{career.tournament ? `${fmt(career.tournament.entry)} C` : "—"}</b></div>
        </div>
        {(activeStandardTable || aof) && <div className="career-home-resume">
          {activeStandardTable && <button onClick={() => setStarted(true)}>{gameMode === "tournament" && hero.stack <= 0 ? "觀看進行中錦標賽" : `返回目前${gameMode === "tournament" ? "錦標賽" : " Cash Game"}`}</button>}
          {aof && <button onClick={enterAof}>{aof.runFinished ? "查看 AOF Run" : "繼續 AOF Run"}</button>}
        </div>}
        {game.finished && matchOver && handHistory.length > 0 && <p className="career-home-finished">上一張{gameMode === "tournament" ? "錦標賽" : " Cash Game"}已結束並結算。<button onClick={() => openHandReview()}>查看最近一手</button></p>}
        <details className="career-home-ledger"><summary>最近資金記錄 <span>{career.transactions.length} 筆</span></summary><div className="career-ledger">{career.transactions.slice(-4).reverse().map(tx => <span key={tx.id}>{tx.mode.toUpperCase()} · {({ "buy-in": "買入", rebuy: "補碼", "cash-out": "兌回", entry: "報名", prize: "獎金", life: "補命", "bad-beat": "壞運大獎", bounty: "人頭賞金" } as Record<typeof tx.kind, string>)[tx.kind]} <strong>{tx.amount >= 0 ? "+" : ""}{fmt(tx.amount)} C</strong></span>)}{career.transactions.length === 0 && <small>尚未有交易；舊版對局不追溯入帳。</small>}</div></details>
      </section>
      {setupMode !== "aof" && <>
      <div className="lobby-brand"><div className="brand-mark">♠</div><div><span>100BB TRAINING TABLE</span><h2>開一張新牌桌</h2><p>揀總玩家人數及 AI 難度，再開始第一手。</p></div></div>
      {lobbyGameMode === "tournament" && <div className="lobby-section mtt-selection"><div className="lobby-label"><span>賞金</span><div><b>賽事類型</b><small>固定賞金由遊戲提供，不額外收費或減少名次獎池</small></div></div><div className="mtt-choice" role="group" aria-label="賽事類型"><button className={!lobbyBounty ? "selected" : ""} aria-pressed={!lobbyBounty} onClick={() => setLobbyBounty(false)}><b>一般賽</b></button><button disabled={!careerProgress(career).bounty} className={lobbyBounty ? "selected" : ""} aria-pressed={lobbyBounty} onClick={() => setLobbyBounty(true)}><b>固定賞金賽</b><small>{careerProgress(career).bounty ? `每人 ${fmt(lobbyTournamentEntry * .1)} C` : "首次錦標賽獲獎解鎖"}</small></button></div></div>}
      {lobbyGameMode === "tournament" && <div className="lobby-section mtt-selection"><div className="lobby-label"><span>賽制</span><div><b>選擇錦標賽規模</b><small>多桌賽每張桌最多八人，破桌只喺兩手之間進行</small></div></div><div className="mtt-choice" role="group" aria-label="錦標賽規模"><button className={!lobbyMtt ? "selected" : ""} aria-pressed={!lobbyMtt} onClick={() => setLobbyMtt(false)}><b>單桌</b><small>2–8 人 · 快速決勝</small></button><button className={lobbyMtt ? "selected" : ""} aria-pressed={lobbyMtt} onClick={() => setLobbyMtt(true)}><b>200 人多桌賽</b><small>25 桌 · 前 30 名有獎</small></button></div></div>}
      <div className="lobby-section">
        <div className="lobby-label"><span>01</span><div><b>{lobbyGameMode === "tournament" && lobbyMtt ? "你的牌桌" : "總玩家人數"}</b><small>{lobbyGameMode === "tournament" && lobbyMtt ? "200 人賽固定八人桌" : "包括你在內"}</small></div><strong>{lobbyGameMode === "tournament" && lobbyMtt ? "8-MAX" : `${lobbySize}-MAX`}</strong></div>
        <div className="lobby-player-grid" role="group" aria-label="選擇總玩家人數">
          {lobbyGameMode === "tournament" && lobbyMtt ? <span className="mtt-fixed-seat">25 張八人桌 · 對手會隨破桌而改變</span> : TABLE_SIZES.map(size => <button key={size} className={lobbySize === size ? "selected" : ""} aria-pressed={lobbySize === size} onClick={() => setLobbySize(size)}><b>{size}</b><span>{size === 2 ? "HU" : `${size} 人`}</span></button>)}
        </div>
      </div>
      <div className="lobby-section">
        <div className="lobby-label"><span>02</span><div><b>AI 難度</b><small>開局後仍可切換</small></div></div>
        <div className="lobby-difficulty-grid" role="group" aria-label="選擇 AI 難度">
          {(Object.keys(DIFFICULTY_INFO) as Difficulty[]).map(mode => <button key={mode} className={difficulty === mode ? "selected" : ""} aria-pressed={difficulty === mode} onClick={() => setDifficulty(mode)}><span>{DIFFICULTY_INFO[mode].short}</span><b>{DIFFICULTY_INFO[mode].label}</b><small>{DIFFICULTY_INFO[mode].detail}</small></button>)}
        </div>
      </div>
      {lobbyGameMode === "tournament" && <div className="lobby-section tournament-speed-section"><div className="lobby-label"><span>03</span><div><b>錦標賽速度</b><small>只有開新賽事先會套用</small></div></div><div className="tournament-speed-grid" role="group" aria-label="錦標賽升盲速度">
        {(Object.keys(TOURNAMENT_SPEEDS) as TournamentSpeed[]).map(speed => <button type="button" key={speed} className={lobbyTournamentSpeed === speed ? "selected" : ""} aria-pressed={lobbyTournamentSpeed === speed} onClick={() => setLobbyTournamentSpeed(speed)}><b>{TOURNAMENT_SPEEDS[speed].label}</b><span>{TOURNAMENT_SPEEDS[speed].startingStack} 籌碼</span><small>{lobbyMtt ? `${Math.round(MTT_LEVEL_MS[speed] / 60000)} 分鐘升盲` : `每 ${TOURNAMENT_SPEEDS[speed].handsPerLevel} 手升盲`}</small></button>)}
      </div></div>}
      {lobbyGameMode === "cash" && <p className="tournament-lobby-note"><b>壞運大獎 · {fmt(lobbyCashBb * 100)} C</b><span>攤牌時你以四條或更強牌輸掉有資格爭奪嘅底池即可獲獎。每手最多一次；遊戲提供，毋須額外費用。</span></p>}
      <div className="lobby-section career-stakes"><div className="lobby-label"><span>{lobbyGameMode === "tournament" ? "04" : "03"}</span><div><b>{lobbyGameMode === "tournament" ? "報名費" : "Cash 盲注級別"}</b><small>{lobbyGameMode === "tournament" ? `入場扣款；獎池由${lobbyMtt ? "全場 200 人" : "全桌"}報名費組成` : "每次買入固定 100BB；補碼另扣款"}</small></div></div><div className="career-stake-grid" role="group" aria-label="選擇級別">{lobbyGameMode === "tournament" ? TOURNAMENT_ENTRIES.map((entry, index) => <button disabled={!careerProgress(career).stakes("tournament", TOURNAMENT_ENTRIES)[index]} title={careerProgress(career).stakes("tournament", TOURNAMENT_ENTRIES)[index] ? "" : `職涯等級 ${index + 1} 解鎖`} key={entry} className={lobbyTournamentEntry === entry ? "selected" : ""} aria-pressed={lobbyTournamentEntry === entry} onClick={() => setLobbyTournamentEntry(entry)}>{entry} C<small>{careerProgress(career).stakes("tournament", TOURNAMENT_ENTRIES)[index] ? `獎池 ${entry * (lobbyMtt ? MTT_ENTRIES : lobbySize)} C` : `等級 ${index + 1} 解鎖`}</small></button>) : CASH_BIG_BLINDS.map((bb, index) => <button disabled={!careerProgress(career).stakes("cash", CASH_BIG_BLINDS)[index]} title={careerProgress(career).stakes("cash", CASH_BIG_BLINDS)[index] ? "" : `職涯等級 ${index + 1} 解鎖`} key={bb} className={lobbyCashBb === bb ? "selected" : ""} aria-pressed={lobbyCashBb === bb} onClick={() => setLobbyCashBb(bb)}>{fmt(bb / 2)} / {bb}<small>{careerProgress(career).stakes("cash", CASH_BIG_BLINDS)[index] ? `買入 ${bb * 100} C` : `等級 ${index + 1} 解鎖`}</small></button>)}</div><div className={`career-risk ${standardRisk.level}`} role="status" aria-live="polite"><div><b>{standardRisk.level === "comfortable" ? "資金充足" : standardRisk.level === "caution" ? "資金風險較高" : "資金不足"}</b><span>目前可支付 {standardRisk.affordableEntries} 次{lobbyGameMode === "cash" ? " 100BB 買入" : "報名"}</span></div><p>今次先扣 <strong>{fmt(standardRisk.initialCost)} C</strong>{lobbyGameMode === "cash" && <> · 連兩次 Re-buy 最多 <strong>{fmt(standardRisk.maximumCost)} C</strong></>}</p><small>{riskDescription(standardRisk, lobbyGameMode)}{cashStartingBalance !== career.balance && " 已計入完手後可兌回嘅 Cash 桌上籌碼。"}</small></div></div>
      </>}
      {setupMode === "aof" && <div className="lobby-brand"><div className="brand-mark">♦</div><div><span>ALL-IN OR FOLD</span><h2>AOF Run 設定</h2><p>揀盲注級別，然後開始新 Run 或繼續目前進度。</p></div></div>}
      {setupMode === "aof" && <>
      <div className="lobby-section"><div className="lobby-label"><span>AOF</span><div><b>選擇玩法</b><small>開始新牌桌時生效；目前進度可繼續</small></div></div><div className="mtt-choice" role="group" aria-label="選擇 AOF 玩法"><button type="button" className={lobbyAofVariant === "run" ? "selected" : ""} aria-pressed={lobbyAofVariant === "run"} onClick={() => setLobbyAofVariant("run")}><b>三命 Run</b><small>保留 Boss 挑戰及三條命</small></button><button type="button" className={lobbyAofVariant === "standard" ? "selected" : ""} aria-pressed={lobbyAofVariant === "standard"} onClick={() => setLobbyAofVariant("standard")}><b>標準 AOF</b><small>8BB 買入 · 爆倉後可再買入</small></button></div></div>
      <p className="tournament-lobby-note"><b>壞運大獎 · {fmt(lobbyAofBb * 100)} C</b><span>攤牌時你以四條或更強牌輸掉有資格爭奪嘅底池即可獲獎。每手最多一次；遊戲提供，毋須額外費用。</span></p>
      <div className="lobby-section career-stakes" id="aof-stakes"><div className="lobby-label"><span>AOF</span><div><b>AOF 盲注級別</b><small>{lobbyAofVariant === "standard" ? "8BB 一次買入；爆倉後可重新買入" : "8BB 一條命；只喺爆倉補命時再扣款"}</small></div></div><div className="career-stake-grid" role="group" aria-label="AOF 級別">{AOF_BIG_BLINDS.map((bb, index) => <button disabled={!careerProgress(career).stakes("aof", AOF_BIG_BLINDS)[index]} title={careerProgress(career).stakes("aof", AOF_BIG_BLINDS)[index] ? "" : `職涯等級 ${index + 1} 解鎖`} key={bb} className={lobbyAofBb === bb ? "selected" : ""} aria-pressed={lobbyAofBb === bb} onClick={() => setLobbyAofBb(bb)}>{fmt(bb / 2)} / {bb}<small>{careerProgress(career).stakes("aof", AOF_BIG_BLINDS)[index] ? `${lobbyAofVariant === "standard" ? "每次買入" : "每條命"} ${bb * 8} C` : `等級 ${index + 1} 解鎖`}</small></button>)}</div><div className={`career-risk ${aofRisk.level}`} role="status" aria-live="polite"><div><b>{aofRisk.level === "comfortable" ? "資金充足" : aofRisk.level === "caution" ? "資金風險較高" : "資金不足"}</b><span>{lobbyAofVariant === "standard" ? `可支付 ${aofRisk.affordableEntries} 次買入` : `可支付 ${aofRisk.affordableEntries} 條命 · 完整三命 ${Math.floor(aofStartingBalance / aofRisk.maximumCost)} 次`}</span></div><p>開局先扣 <strong>{fmt(aofRisk.initialCost)} C</strong>{lobbyAofVariant === "run" && <> · 三命最多 <strong>{fmt(aofRisk.maximumCost)} C</strong></>}</p><small>{lobbyAofVariant === "standard" ? "每次重新買入先扣 8BB；離桌時兌回剩餘籌碼。" : riskDescription(aofRisk, "aof")}{aofStartingBalance !== career.balance && " 開新 Run 時先兌回目前桌上籌碼。"}</small></div><button className="career-aof-launch" disabled={!!aof && (!aof.game.finished || aofPresentation(aof).revealing)} onClick={startNewAof}>{aof ? `以所選級別開始新${lobbyAofVariant === "standard" ? "標準 AOF" : "三命 Run"}` : `開始${lobbyAofVariant === "standard" ? "標準 AOF" : "三命 Run"}`}</button>{aof && <button className="resume-table" onClick={enterAof}>繼續目前 AOF Run{career.aof ? ` · BB ${career.aof.bb} C` : ""}</button>}</div>
      </>}
      {setupMode !== "aof" && <>
    <HandFilterPanel filter={handFilter} onChange={setHandFilter} tableSize={lobbySize} />
      {lobbyGameMode === "tournament" && <div className="tournament-lobby-note"><b>{lobbyMtt ? "200 人多桌賽" : "單桌錦標賽"}</b><span>第 3 級起 BB Ante · 不設 Re-buy · 前 {lobbyMtt ? MTT_PAID : payoutShares(lobbySize).length} 名獲獎勵 · {lobbyMtt ? "背景桌獨立進行，錢圈前逐手同步；網頁關閉或轉到背景時會暫停賽事時鐘" : "每桌一手同步結算"}</span></div>}
      <div className="lobby-summary"><span>{lobbyGameMode === "tournament" && lobbyMtt ? "200 人 · 25 桌" : `${lobbySize} 人桌`}</span><span>{lobbyGameMode === "tournament" ? "0.5 / 1 籌碼起步" : `${fmt(lobbyCashBb / 2)} / ${lobbyCashBb} C`}</span><span>每位 {lobbyGameMode === "tournament" ? TOURNAMENT_SPEEDS[lobbyTournamentSpeed].startingStack : 100}</span><span>{lobbyGameMode === "tournament" ? `報名 ${lobbyTournamentEntry} C` : `買入 ${lobbyCashBb * 100} C · 補碼 ×2`}</span></div>
      <button className="start-table" onClick={startTable}>開始{lobbyGameMode === "tournament" ? "錦標賽" : " Cash Game"} <span>→</span></button>
      </>}
      {bankrollMessage && <p className="bankroll-message" role="alert">{bankrollMessage}</p>}
      {career.cash?.id === game.tableId && game.finished && <button className="resume-table" onClick={() => { const paid = closeCash(careerRef.current, game.tableId, game.players[0].stack); if (paid) { commitCareer(paid); setHasActiveTable(false); setBankrollMessage("已將桌上籌碼兌回 Bankroll。"); } }}>離開 Cash 桌 · 兌回 {fmt(game.players[0].stack * career.cash.bb)} C</button>}
      {setupMode!=="aof"&&currentSession?.closed&&<details className="career-expand"><summary>最近場次結算</summary>{recentSummary(currentSession)}</details>}
      {handHistory.length > 0 && <button className="resume-table history-entry" onClick={() => openHandReview()}>牌局紀錄 · {handHistory.length}/100 手</button>}
      {mtt && (mtt.highlights?.length ?? 0) > 0 && <button className="resume-table history-entry" onClick={() => setMttHighlightsOpen(true)}>多桌賽關鍵牌局 · {mtt.highlights?.length} 手</button>}
      <div className="lobby-training-tools"><button onClick={() => setLeakFinderOpen(true)}>⌁ Leak Finder</button><button onClick={openScenarioLab}>◎ 情境訓練</button><button className={studyMode ? "active" : ""} onClick={() => setStudyMode(value => !value)}>◉ Study {studyMode ? "ON" : "OFF"}</button></div>
      <p className="lobby-note"><span className={`save-indicator ${saveStatus}`}>● {saveStatusLabel}</span> · AI 只會讀取自己底牌及公開資訊</p>
    </section>
  </main>{reviewModal}{leakModal}{scenarioModal}{mttHighlightsModal}{tournamentInfoModal}</>;

  const quickFoldAvailable = quickFold && !isTournament && game.street === "preflop" && game.pending[0] && canAct(hero);
  const foldEnabled = game.turn === 0 || (quickFoldAvailable && !queuedFold);
  const foldLabel = game.turn !== 0 && quickFoldAvailable ? queuedFold ? "已預選棄牌" : "快速棄牌" : "棄牌";
  const callLabel = toCall > 0 ? `跟注 ${fmt(Math.min(toCall, hero.stack))}` : "過牌";
  const raiseLabel = `${game.currentBet === 0 ? "下注" : "加注至"} ${fmt(selectedRaiseTo)}`;
  const presets: Preset[] = facingRaise ? ["x2","x3","allin"] : game.street === "preflop" ? ["open2","open25","open3","allin"] : ["half","pot","allin"];
  const cost = `今次投入 ${fmt(Math.max(0,selectedRaiseTo-hero.streetBet))} ${isTournament?"籌碼":"BB"} · 合法範圍 ${fmt(minTo)}–${fmt(maxTo)}${!canRaise && toCall>0 && maxTo>game.currentBet?" · 短碼全押未重新開放加注":""}`;
  const confirmAllIn = (calling: boolean) => window.confirm(`確認 All-in${calling ? " 跟注" : ""}？今次投入 ${fmt(hero.stack)} ${isTournament ? "籌碼" : "BB"}。`);
  const unit=isTournament?"籌碼":"BB";
  const {latest: recentAction, aggression} = mobile.portrait ? portraitStreetActions(game) : {};
  const aggressiveSeat = aggression?.actor == null ? null : aggression.players[aggression.actor];
  const facing = aggressiveSeat && aggression?.actor !== 0
    ? `面對 ${aggressiveSeat.name} ${aggressiveSeat.lastAction.replace("ALL-IN", "全押")} ${unit}`
    : `需跟注 ${fmt(Math.min(toCall,hero.stack))} ${unit}`;
  const hasFilterRange = handFilter.scope === "global" ? handFilter.hands.length > 0
    : RANGE_POSITIONS.some(position => handFilter.positionHands[position].length > 0);
  const extra=canRaise ? Math.max(0,selectedRaiseTo-hero.streetBet) : Math.min(hero.stack,toCall);
  const ResultBody=mobile.portrait?"details":"div";
  const handRewards=mobile.portrait && game.finished ? career.transactions.filter(tx=>{
    if(tx.sessionId!==game.tableId) return false;
    if(tx.kind==="bad-beat") return tx.id===`cash:${game.tableId}:bad-beat:hand-${game.handNo}`;
    const prefix=`tournament:${game.tableId}:bounty:${game.tableId}:`;
    if(!tx.id.startsWith(prefix)) return false;
    const event=tx.id.slice(prefix.length);
    return tx.kind==="bounty" && new RegExp(`^(table-[0-9]+-)?hand-${game.handNo}:[0-9]+$`).test(event);
  }) : [];
  const raiseFromDock = () => {
    if (selectedRaiseTo >= maxTo && !confirmAllIn(false)) return false;
    heroAction("raise", selectedRaiseTo);
  };
  const callFromDock = () => {
    if (toCall >= hero.stack && toCall > 0 && !confirmAllIn(true)) return false;
    heroAction("checkcall");
  };
  const foldFromDock = () => {
    if (game.turn === 0) heroAction("fold");
    else setQueuedFoldHand(queuedFoldKey);
  };
  return <>{standardCinematic && <StandardShowdown key={`${standardCinematic.game.tableId}-${standardCinematic.game.handNo}`} presentation={standardCinematic} fast={motionMode === "fast"} instant={motionMode==="off"} squeezeEnabled={riverSqueeze} onClose={() => setStandardCinematic(null)} />}{game.runoutPending && <AllInChoice game={game} onChoose={requested => setGame(previous => {
    if (!previous.runoutPending) return previous;
    const choices = previous.players.map((player, index) => index && !player.folded ? { index, count: 1 + ((index + previous.handNo - 1) % 3) } : null).filter((choice): choice is { index: number; count: number } => choice !== null);
    const runs = Math.min(requested, ...choices.map(choice => choice.count));
    const result = showdown(previous, runs);
    const logged = addLog(result, `你提議 ${requested} 次；${choices.map(choice => `${previous.players[choice.index].name} 接受最多 ${choice.count} 次`).join("、")}；最終派 ${runs} 次`);
    return { ...logged, message: result.message };
  })} />}{!standardCinematic && <><main className={`app-shell standard-motion-${motionMode} ${mobile.portrait ? "pt-shell" : ""}`} data-panel={mobile.panel} aria-hidden={!!standardCinematic || !!game.runoutPending} inert={!!standardCinematic || !!game.runoutPending}>
    {mobile.portrait && <PortraitHeader heroTurn={!game.finished && game.turn===0} autoFold={{enabled:handFilter.enabled,configured:hasFilterRange,
      status:!handFilter.enabled ? "關閉" : handFilter.scope==="position" ? "按位置" : `全位置 · 約 ${rangePercent(handFilter.hands)}%`,
      toggle:()=>setHandFilter(filter=>({...filter,enabled:!filter.enabled})),
      presets:[10,25,40,100].map(size=>({size,apply:()=>setHandFilter(filter=>({...filter,scope:"global",enabled:true,hands:rangePreset(size)}))}))}} decision={(toCall>0 ? `跟注 ${fmt(Math.min(toCall,hero.stack))} ${unit}` : "可以過牌")+(timedTurnActive && tournamentClock?.turnKey===tournamentTurnKey ? ` · ${Math.ceil(tournamentClock.remainingMs/1000)} 秒`:"")} ui={mobile} title={isTournament ? (mtt?(mtt.tables.filter(t=>t.length).length===1&&displayedRemaining>1?"錦標賽 · 決賽桌":"多桌錦標賽"):"單桌錦標賽") : `${tableSize} 人現金桌`}
      meta={`${saveStatus==="error"?"儲存失敗 · ":""}#${game.handNo} · ${fmt(game.smallBlind ?? .5)} / ${fmt(game.bigBlind ?? 1)} ${isTournament?"籌碼":"BB"}${game.bigBlindAnte ? " · Ante "+fmt(game.bigBlindAnte):""} · ${STREET_LABEL[game.street]}${isTournament?` · L${blindLevel} · ${displayedRemaining}人／獎${paidPlaces.length} · ${phaseLabel}`:""}`} />}
    <div className="three-mode-picker table-mode-picker" role="group" aria-label="切換遊戲模式">
      <button className={gameMode === "cash" ? "selected" : ""} onClick={() => openModeLobby("cash")}><b>Cash</b><small>100BB</small></button>
      <button className={gameMode === "tournament" ? "selected" : ""} onClick={() => openModeLobby("tournament")}><b>錦標賽</b><small>升盲</small></button>
      <button onClick={() => chooseMode("aof")}><b>AOF</b><small>娛樂模式</small></button>
    </div>
    {isTournament && career.transactions.find(tx => tx.id === `tournament:${game.tableId}:entry`)?.bounty && <div className="career-strip"><b>固定賞金目標</b><span>每位玩家 {fmt(tournamentEntry * .1)} C · 淘汰後分配</span></div>}
    {isTournament && game.finished && !standardCinematic && career.transactions.find(tx => tx.id === `tournament:${game.tableId}:entry`)?.bounty && bountyEvents(game, game.tableId, `hand-${game.handNo}`, game.mttSeatIds ?? game.players.map((_, seat) => seat), Math.round(tournamentEntry * 10)).map(event => <p className="bankroll-message" role="status" key={event.id}>賞金 · {event.eliminated === 0 ? "你" : `AI ${event.eliminated}`} 出局 · {event.recipients.map(recipient => `${recipient.id === 0 ? "你" : `AI ${recipient.id}`} +${fmt(recipient.cents / 100)} C`).join("、")}</p>)}
    <div className="career-strip"><b>Bankroll {fmt(career.balance)} C</b><span>{isTournament ? tournamentEntry ? `${career.tournament?.bounty ? "固定賞金賽 · " : ""}報名 ${tournamentEntry} C · 獎池 ${tournamentPrizePool} C` : "舊版練習賽事" : career.transactions.some(tx => tx.id === `cash:${game.tableId}:buy-in`) ? `Cash BB ${cashStake} C · 100BB 買入 ${cashStake * 100} C` : "舊版練習桌"}</span></div>{game.finished && !standardCinematic && career.transactions.filter(tx => tx.id === `cash:${game.tableId}:bad-beat:hand-${game.handNo}`).map(tx => { const result = badBeatResult(game); return result && <p className="bankroll-message" role="status" key={tx.id}>壞運大獎 +{fmt(tx.amount)} C · 第 {result.run + 1} 次牌面：{result.board.map(card => `${RANK_LABEL[card.rank] ?? card.rank}${SUIT_GLYPH[card.suit]}`).join(" ")}</p>; })}{bankrollMessage && <p className="bankroll-message" role="alert">{bankrollMessage}</p>}{saveStatus === "error" && <p className="bankroll-message" role="alert">{saveFailure || "本機同步失敗，請檢查網絡。"}</p>}
    <header className="topbar">
      <div><div className="brand-mark">{tableSize}</div><div><h1>{tableSize}-MAX</h1><p>{isTournament ? `TOURNAMENT · LEVEL ${blindLevel}` : "CASH GAME · 100BB"}</p></div></div>
      <div className="table-options">
        <div className="difficulty-switch" role="group" aria-label="AI 難度">
          {(Object.keys(DIFFICULTY_INFO) as Difficulty[]).map(mode => <button key={mode} className={difficulty === mode ? "selected" : ""} aria-pressed={difficulty === mode} onClick={() => setDifficulty(mode)}><span>{DIFFICULTY_INFO[mode].label}</span><small>{DIFFICULTY_INFO[mode].short}</small></button>)}
        </div>
        <div className="training-switch">{!isTournament && <button type="button" aria-pressed={quickFold} className={quickFold ? "active" : ""} onClick={() => { const next = !quickFold; setQuickFold(next); if (!next) setQueuedFoldHand(null); try { window.localStorage.setItem("poker-quick-fold", next ? "yes" : "no"); } catch { /* Keep the setting for this session. */ } }}>快速棄牌 {quickFold ? "ON" : "OFF"}</button>}<button onClick={() => setLeakFinderOpen(true)}>Leak Finder</button><button onClick={openScenarioLab}>情境訓練</button><button className={studyMode ? "active" : ""} onClick={() => setStudyMode(value => !value)}>Study {studyMode ? "ON" : "OFF"}</button></div>
      </div>
      <div className="hand-meta"><span>第 {game.handNo} 手</span><span>{STREET_LABEL[game.street]}</span><span className={`save-status ${saveStatus}`}>● {saveStatusLabel}</span><label className="standard-motion-control">動畫 <select aria-label="標準牌桌動畫速度" value={motionMode} onChange={event => changeMotionMode(event.target.value as "normal" | "fast" | "off")}><option value="normal">正常</option><option value="fast">快速</option><option value="off">關閉</option></select></label><button type="button" aria-pressed={riverSqueeze} onClick={toggleRiverSqueeze}>River 觸控揭牌 {riverSqueeze ? "ON" : "OFF"}</button><small>你未棄牌並進入 All-in 跑牌時揭 River</small><button onClick={openLobby}>新牌桌</button></div>
    </header>
    {isTournament && <><section className="tournament-hud" aria-label="錦標賽狀態">
      <div><span>LEVEL · {TOURNAMENT_SPEEDS[tournamentSpeed].label}</span><b>{blindLevel}</b></div><div><span>{mtt ? "此手盲注" : "盲注"}</span><b>{fmt(game.smallBlind ?? 0.5)} / {fmt(game.bigBlind ?? 1)}</b></div><div><span>BB ANTE</span><b>{game.bigBlindAnte ? fmt(game.bigBlindAnte) : "第3級起"}</b></div><div><span>下次升盲</span><b>{mtt ? blindLevel >= TOURNAMENT_BLINDS.length ? "最高級" : `${Math.floor(mttLevelRemaining / 60000)}:${String(Math.floor(mttLevelRemaining / 1000) % 60).padStart(2, "0")}` : `${blindCountdown} 手後`}</b></div><div><span>{phaseLabel} · 前 {paidPlaces.length} 名有獎</span><b>{displayedRemaining} 人</b></div><div><span>你嘅籌碼</span><b>{fmt(hero.stack / (game.bigBlind ?? 1))} BB</b></div>
      <i><span style={{ width: `${(mtt ? mttLevelProgress : (handsPerLevel - blindCountdown + 1) / handsPerLevel) * 100}%` }} /></i>
    </section>{mtt && <section className="mtt-hud" aria-label="多桌賽全場進度"><strong>200 人多桌賽 · {fieldComplete?"全場已完成":`${mtt.tables.filter(table => table.length).length} 桌進行中`}</strong><span>{finalHeroPlace!==null?`你已確定第 ${finalHeroPlace} 名`:`你暫列第 ${heroPlace??"—"} 名`} · 前 {MTT_PAID} 名有獎</span><span className="career-field-status">{mtt.handNo <= game.handNo && game.finished ? "其他桌結算中…" : mtt.tables.filter(table => table.length).length === 1 && displayedRemaining>1 ? "FINAL TABLE · 決賽桌" : fieldComplete ? "全場已結束" : mttHandForHand(mtt) ? "HAND FOR HAND · 錢圈／決賽桌前逐手同步" : "背景桌獨立進行 · 轉桌只喺完手後"}</span><button type="button" onClick={() => setMttHighlightsOpen(true)}>全場精華 · {mtt.highlights?.length ?? 0}</button></section>}<section className={`tournament-prizes phase-${tournamentStatus}`} aria-label="錦標賽獎勵結構"><strong>{tournamentStatus === "complete" ? "錦標賽結束" : tournamentStatus === "bubble" ? "BUBBLE · 再淘汰 1 人入獎勵圈" : tournamentStatus === "in-the-money" ? "全場已進入獎勵圈" : `獎勵圈 · 前 ${paidPlaces.length} 名`}</strong><span className="prize-detail">{(mtt ? paidPlaces.slice(0, 3) : paidPlaces).map((share, index) => `第${index + 1}名 ${tournamentPrizePool ? `${fmt(share * tournamentPrizePool / 100)} C` : `${share}點`}`).join(" · ")}{mtt ? ` · 第4–${MTT_PAID}名亦有獎` : ""}{tournamentPrizePool ? ` · 獎池 ${tournamentPrizePool} C` : " · 舊版虛擬獎勵"}</span><button type="button" onClick={() => setTournamentInfoOpen(true)}>完整賽事資訊 →</button></section></>}
    {noticePanel}
    {currentSession?.closed&&<div className="career-table-summary">{recentSummary(currentSession)}</div>}
    {isTournament && matchOver && <section className="tournament-final" aria-label={fieldComplete?"錦標賽最終排名":"暫列及已確定名次"}><h2>{!fieldComplete ? "暫列及已確定名次 · 全場仍在進行" : "最終排名"}</h2><p>{tournamentPrizePool ? `獎池 ${tournamentPrizePool} C` : "虛擬獎勵總額 100 點"} · {TOURNAMENT_SPEEDS[tournamentSpeed].label}</p><ol>{(mtt ? mttStandings(mtt).map(entry => ({ seat: entry.id, place: entry.place })) : standings).filter(entry => !mtt || entry.place <= 30 || entry.seat === 0).map(entry => <li key={entry.seat} className={entry.seat === 0 ? "hero" : ""}><b>{!fieldComplete&&(mtt?mtt.stacks[entry.seat]>0:game.players[entry.seat]?.stack>0)?"暫列 ":""}第 {entry.place} 名</b><span>{entry.seat === 0 ? "你" : mtt ? `AI ${entry.seat}` : PLAYER_NAMES[entry.seat]}</span><strong>{entry.seat===0&&currentSession?.closed?`${fmt(currentSession.prize)} C`:!fieldComplete?"待全場結束":tournamentPrizePool ? `${fmt(mtt ? mttPrize(tournamentEntry, entry.place, mttStandings(mtt).map(item => item.place)) : prizeForPlace(entry.place, tableSize, standings) * tournamentPrizePool / 100)} C` : `${prizeForPlace(entry.place, tableSize, standings)} 點`}</strong></li>)}</ol></section>}
    <HandFilterPanel filter={handFilter} onChange={setHandFilter} currentPosition={heroPosition} tableSize={tableSize} />
    <AudioSettings/>

    <section className="game-grid">
      <div className="table-wrap">
        <div ref={feltRef} className={`felt table-${tableSize}-max`}>
          {mobile.portrait ? (!standardCinematic && <PortraitFelt onSeat={i=>{setSelectedSeat(i);mobile.setPanel("seat")}} view={{
            hand:game.tableId+"-"+game.handNo,pots:game.finished ? game.potSummary : game.players.some(p=>p.allIn) ? potsWithBigBlindAnte(game.players.map(p=>p.totalBet),game.players.map(p=>p.folded),game.bb,game.bigBlindAntePaid??0).filter(layer=>layer.contributors.length>1).map((layer,i)=>`${i?"邊池 "+i:"主池"} · ${fmt(layer.amount)} ${isTournament?"籌碼":"BB"}`) : [],
            board:game.board.map(portraitCard),winningBoard:tableEmphasis.board,potLabel:game.finished?"原底池":"底池",pot:`${fmt(game.finished ? game.settledBets.reduce((sum,bet)=>sum+bet,0) : pot)} ${isTournament?"籌碼":"BB"}`,
            message:game.finished ? "" : recentAction?.action || game.log[0] || game.message,hint:portraitStrength,
            seats:game.players.map((p,i)=>({
              ...tableEmphasis.seats[i],
              bet:p.streetBet ? fmt(p.streetBet)+" "+unit : "",
              recent:recentAction?.actor===i ? recentAction.players[i].lastAction : "",
              allIn:p.allIn&&!game.finished,showdown:game.street==="showdown"&&!p.folded,out:isTournament && game.tournamentFinishes?.some(finish=>finish.seat===i),
              slot:SEAT_SLOTS[tableSize][i],name:p.name,
              position:displayPosition(game,i),stack:`${fmt(p.stack)} ${unit}`,
              action:p.lastAction,sample:sessions[i].hands,
              metrics:[`VPIP ${hudRate(sessions[i].vpipHands,sessions[i].hands)}`,`PFR ${hudRate(sessions[i].pfrHands,sessions[i].hands)}`,`3-Bet ${hudRate(sessions[i].threeBetHands,sessions[i].threeBetOpportunities)}（${sessions[i].threeBetOpportunities} 次機會）`],
              stats:mobile.hud && sessions[i].hands>0 ? [hudRate(sessions[i].vpipHands,sessions[i].hands),hudRate(sessions[i].pfrHands,sessions[i].hands),hudRate(sessions[i].threeBetHands,sessions[i].threeBetOpportunities)].join("/"):"",
              cards:i===0 || opponentHoleVisible(game.finished,game.street,p.folded,studyMode) ? p.hole.map(portraitCard):!p.folded && !game.finished?p.hole.map(()=>"🂠"):[],
              folded:p.folded,acting:game.turn===i
            }))}}/>) : <>
          <span className="table-motion-deck" data-motion-deck aria-hidden="true"/><div className="rail-label">{isTournament ? `錦標賽 L${blindLevel} · ${fmt(game.smallBlind ?? 0.5)} / ${fmt(game.bigBlind ?? 1)}${game.bigBlindAnte ? ` · BB Ante ${fmt(game.bigBlindAnte)}` : ""} · OUT 即淘汰` : `${tableSize}-MAX · 0.5 / 1 BB · 每位 100BB 起始 · RE-BUY ×2`}</div>
          {game.players.map((player, index) => {
            const slot = SEAT_SLOTS[tableSize][index];
            return <div key={player.id} data-motion-seat={index} className={`table-seat seat-pos-${slot} ${tableEmphasis.seats[index].winner?"winner":""} ${player.folded ? "folded" : ""} ${player.allIn ? "all-in" : ""} ${game.turn === index ? "acting" : ""}`}>
            {index !== 0 && <div className={`mini-hole ${opponentHoleVisible(game.finished, game.street, player.folded, studyMode) ? "revealed" : ""}`}>{player.hole.map((card, cardIndex) => <CardView key={cardIndex} card={card} mini hidden={!opponentHoleVisible(game.finished, game.street, player.folded, studyMode)} emphasis={tableEmphasis.seats[index].winningCards?tableEmphasis.seats[index].winningCards!.includes(cardIndex)?"winning":"unused":undefined}/>)}</div>}
            <div className={`avatar ${index === 0 ? "hero-avatar" : ""}`}>{index === 0 ? "你" : index}</div>
            <div className="seat-copy"><span>{index === 0 || isTournament && mtt ? player.name : <>{player.name} · {personality(index).name}<em className="seat-personality"> · {personality(index).style}</em></>}{(player.stack > 0 || !isTournament && game.rebuysUsed[index] < MAX_REBUYS) && <em className="position-tag">{displayPosition(game, index)}</em>}{!isTournament && <em aria-label={`剩餘 ${MAX_REBUYS - game.rebuysUsed[index]} 次 Re-buy`} className={`rebuy-tag ${game.rebuysUsed[index] >= MAX_REBUYS ? "depleted" : ""}`}>R{MAX_REBUYS - game.rebuysUsed[index]}</em>}</span><b>{player.stack > 0 ? `${fmt(player.stack)}${isTournament ? " 籌碼" : " BB"}` : !game.finished && player.allIn ? "ALL-IN" : !isTournament && game.rebuysUsed[index] < MAX_REBUYS ? "待補 100BB" : "OUT"}</b>{isTournament && player.stack > 0 && <em className={`tournament-depth ${player.stack / (game.bigBlind ?? 1) < 10 ? "short" : ""}`}>{fmt(player.stack / (game.bigBlind ?? 1))} BB</em>}<small>{player.lastAction}</small></div>
            {game.button === index && <span className="dealer">D</span>}
            {player.streetBet > 0 && <span className="seat-bet">{fmt(player.streetBet)}</span>}{tableEmphasis.seats[index].award && <span className="table-seat-award">{tableEmphasis.seats[index].award}</span>}
          </div>})}</>}
          {!mobile.portrait && <div className="pot-chip" title="總底池（包含本輪已下注籌碼）"><span>{game.finished?"原底池":"底池"}</span><b>{fmt(game.finished ? game.settledBets.reduce((sum,bet)=>sum+bet,0) : pot)}{isTournament ? "" : " BB"}</b></div>}
          {!mobile.portrait && <><div className="board">{[0,1,2,3,4].map(index => <div key={index}><CardView card={game.board[index]} emphasis={tableEmphasis.board.length?tableEmphasis.board.includes(index)?"winning":"unused":undefined}/></div>)}</div>
          <div className={`hero-hole ${hero.folded ? "standard-hole-folded" : ""}`}>{hero.hole.map((card, index) => <CardView key={index} card={card} emphasis={tableEmphasis.seats[0].winningCards?tableEmphasis.seats[0].winningCards!.includes(index)?"winning":"unused":undefined}/> )}</div></>}
        </div>

        <div className="status-line"><div><span className={game.turn === 0 ? "turn-dot active" : "turn-dot"} />{thinking ? `${thinking} 正在思考…` : game.message}</div>{heroHand && !game.finished && <span className="hand-strength">目前：{heroHand}</span>}</div>
        {!game.finished ? <><div className={`controls ${isTournament ? "tournament-controls" : "cash-controls"} ${game.turn !== 0 && !(quickFold && !isTournament && game.street === "preflop" && game.pending[0] && canAct(hero) && !queuedFold) ? "disabled" : ""}`}><div className="mobile-hero-summary" aria-label={`你的底牌 ${hero.hole.map(card => `${RANK_LABEL[card.rank] ?? card.rank}${SUIT_GLYPH[card.suit]}`).join("、")}；籌碼 ${fmt(hero.stack)} ${isTournament ? "籌碼" : "BB"}`}><span className="mobile-hero-title">你 · {displayPosition(game, 0)}</span><span className="mobile-hero-cards" aria-hidden="true">{hero.hole.map((card, index) => <CardView key={index} card={card} mini />)}</span><span className="mobile-hero-stack">{hero.folded ? "已棄牌" : `${fmt(hero.stack)} ${isTournament ? "籌碼" : "BB"}`}<small>{heroHand && !hero.folded ? heroHand : game.turn === 0 ? "輪到你" : ""}</small></span></div>{isTournament && <div className={`tournament-decision-clock ${timedTurnActive && tournamentClock?.remainingMs !== undefined && tournamentClock.remainingMs <= 5000 ? "urgent" : ""}`} role="timer" aria-label="行動倒數"><div><b>{timedTurnActive && tournamentClock?.turnKey === tournamentTurnKey ? Math.ceil(tournamentClock.remainingMs / 1000) : "—"} 秒</b><span>Time-bank 餘額 {Math.ceil((tournamentClock?.bankMs ?? 90_000) / 1000)} 秒</span></div><button disabled={!timedTurnActive || tournamentClock?.turnKey !== tournamentTurnKey || !!tournamentClock.extended || !tournamentClock.bankMs || !tournamentClock.remainingMs} onClick={() => setTournamentClock(previous => previous?.turnKey === tournamentTurnKey ? extendDecisionClock(previous) : previous)}>＋ 15 秒 Time-bank</button></div>}
          {mobile.portrait ? <PortraitDock view={{
            decision:tournamentTurnKey,turn:game.turn===0,canFold:foldEnabled,
            canRaise:canRaise && game.turn===0,min:minTo,max:maxTo,value:selectedRaiseTo,
            prompt:game.turn===0 ? `輪到你 · ${toCall>0 ? facing : "可以過牌"}` : `${queuedFold?"已預選棄牌 · ":""}${thinking?"等候 "+thinking:"等待跑牌"}`,
            range:`可加至 ${fmt(minTo)}–${fmt(maxTo)} ${unit}`,
            cost:canRaise ? `${game.currentBet ? "加注" : "下注"}再投入 ${fmt(extra)} ${unit} · 餘下 ${fmt(hero.stack-extra)} ${unit}` : "",
            foldLabel,callLabel:toCall>0?`${callLabel} ${unit}`:callLabel,raiseLabel:`${raiseLabel} ${unit}`,
            presets:presets.map(id=>({id,label:PRESET_LABELS[id],target:raiseAmount(presetTarget(id),minTo,maxTo)})),preset,select:value=>setRaiseTo(raiseAmount(value,minTo,maxTo)),
            fold:foldFromDock,call:callFromDock,raise:raiseFromDock,invalid:()=>gameAudio.feedback("invalid"),hintOpen:!!visibleHint,hint:()=>setHint(visibleHint?null:buildGtoHint(game))
          }}/> : <>
          <button className="action secondary danger" disabled={!foldEnabled} onClick={foldFromDock}>{foldLabel}</button>
          <button className="action secondary call-action" disabled={game.turn !== 0} onClick={callFromDock}>{callLabel}</button>
          <button className={`action hint-action ${visibleHint ? "hint-open" : ""}`} disabled={game.turn !== 0} onClick={() => setHint(visibleHint ? null : buildGtoHint(game))}>✦ AI 提示</button>
          <div className="raise-control"><div className="raise-presets" aria-label="快捷下注尺度">
            {presets.map(id=><button key={id} className={id==="allin"?"preset-allin":undefined} disabled={!canRaise || game.turn!==0} onClick={()=>preset(id)}>{PRESET_LABELS[id]}</button>)}
          </div><div className="raise-input-row"><input aria-label="加注額滑桿" type="range" min={minTo} max={Math.max(minTo, maxTo)} step="0.5" value={effectiveRaiseTo} disabled={!canRaise || game.turn !== 0} onChange={event => setRaiseTo(Number(event.target.value))} /><label>至 <input aria-label="輸入下注總額" type="number" inputMode="decimal" min={minTo} max={maxTo} step="0.5" value={raiseDraft ?? String(selectedRaiseTo)} disabled={!canRaise || game.turn !== 0} onFocus={() => setRaiseDraft(String(selectedRaiseTo))} onChange={event => setRaiseDraft(event.target.value)} onBlur={() => { const value = Number(raiseDraft); if (raiseDraft?.trim() && Number.isFinite(value)) setRaiseTo(raiseAmount(value, minTo, maxTo)); setRaiseDraft(null); }} onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }} /></label></div><small className="raise-cost">{cost}</small></div>
          <button className="action primary" disabled={!canRaise || game.turn !== 0} onClick={raiseFromDock}>{raiseLabel}</button></>}
        </div>{visibleHint && <div className="gto-hint" aria-live="polite"><div className="hint-icon">✦</div><div className="hint-copy"><span>GTO COPILOT · 只用公開資訊</span><h3>{visibleHint.title}</h3><div className="hint-action-line"><strong>{visibleHint.action}</strong>{visibleHint.size && <b>{visibleHint.size}</b>}</div><p>{visibleHint.detail}</p><div className="hint-metrics">{visibleHint.metrics.map(metric => <i key={metric}>{metric}</i>)}</div></div><button className="hint-close" aria-label="關閉提示" onClick={() => setHint(null)}>×</button></div>}</> : <><div className="result-panel">{mobile.portrait && <div className="pt-result-summary"><strong>{handNet(game,unit)}</strong><p>{portraitResult(game,unit)}</p>{currentSession?.closed&&<button className="career-result-link" type="button" onClick={()=>document.querySelector(".career-table-summary")?.scrollIntoView({block:"start",behavior:"instant"})}>完整場次結算 ↓</button>}{handRewards.map(tx=><small key={tx.id}>Bankroll 入帳 · {tx.kind==="bounty"?"賞金":"壞運大獎"} +{fmt(tx.amount)} C</small>)}</div>}<ResultBody key={game.handNo} className="result-copy">{mobile.portrait && <summary>派彩明細</summary>}<span>{matchOver ? isTournament ? mtt && mttRemaining(mtt) > 1 ? "你已出局" : "錦標賽結束" : "牌桌結束" : "本手結束"}</span><strong>{game.message}</strong>{isTournament && career.transactions.find(tx => tx.id === `tournament:${game.tableId}:entry`)?.bounty && bountyEvents(game, game.tableId, `hand-${game.handNo}`, game.mttSeatIds ?? game.players.map((_, seat) => seat), Math.round(tournamentEntry * 10)).map(event => <small className="jackpot-result" key={event.id}>賞金 · {event.eliminated === 0 ? "你" : `AI ${event.eliminated}`} 出局 · {event.recipients.map(recipient => `${recipient.id === 0 ? "你" : `AI ${recipient.id}`} +${fmt(recipient.cents / 100)} C`).join("、")}</small>)}{!isTournament && career.transactions.filter(tx => tx.id === `cash:${game.tableId}:bad-beat:hand-${game.handNo}`).map(tx => { const result = badBeatResult(game); return result && <small className="jackpot-result" key={tx.id}>✦ 壞運大獎 +{fmt(tx.amount)} C · 第 {result.run + 1} 次牌面 {result.board.map(card => `${RANK_LABEL[card.rank] ?? card.rank}${SUIT_GLYPH[card.suit]}`).join(" ")}</small>; })}{game.potSummary.map(line => <small key={line}>{line}</small>)}{autoNextHand && <small className="rebuy-notice">{quickFold && gameMode === "cash" ? "↻ 快速棄牌 · 結算後開下一手" : "↻ 範圍自動棄牌 · 約 2 秒後開下一手"}</small>}{autoSpectate && <small className="rebuy-notice">你已出局 · 正在完成其餘名次</small>}{studyMode && <small className="study-result-note">◉ Study Mode：已揭示包括muck牌在內嘅AI底牌</small>}{pendingRebuys.length > 0 && !matchOver && <small className="rebuy-notice">↻ {pendingRebuys.map(index => PLAYER_NAMES[index]).join("、")} 下一手自動 Re-buy 100BB</small>}{heroOut && <small className="rebuy-notice out-notice">{isTournament ? `你以第 ${heroPlace ?? "—"} 名出局${matchOver ? "" : "；AI將繼續決出冠軍"}` : career.cash?.id === game.tableId && career.balance < 100 * career.cash.bb ? "Bankroll 不足補碼；本桌已結算" : "你已用盡兩次 Re-buy，籌碼清零後正式 OUT"}</small>}{revealedAi.length > 0 && <div className="result-hands" aria-label="AI 翻開的底牌">{revealedAi.map(player => <div className={`result-hand ${player.folded ? "study-mucked" : ""}`} key={player.id}><b>{player.name}{player.folded ? " · Fold" : ""}</b><div>{player.hole.map((card, index) => <CardView key={index} card={card} mini />)}</div></div>)}</div>}{game.runoutBoards && game.runoutBoards.length > 1 && <div className="runout-boards">{game.runoutBoards.map((board, index) => <div key={index}><b>第 {index + 1} 次</b><span>{board.map(card => <CardView key={cardKey(card)} card={card} mini />)}</span></div>)}</div>}{game.street === "showdown" && game.board.length === 5 && (game.runoutBoards?.length ?? 1) === 1 && <div className={`standard-winning-five`} aria-label="勝出玩家最佳五張牌">{game.winners.map(index => <div key={index}><b>{game.players[index].name} · {HAND_LABEL[bestScore([...game.players[index].hole, ...game.board])[0]]}</b><span>{aofBestFive([...game.players[index].hole, ...game.board]).map(card => <CardView key={cardKey(card)} card={card} mini />)}</span></div>)}</div>}</ResultBody><button onClick={nextHand} disabled={!!mtt && mtt.handNo <= game.handNo}>{mtt && mtt.handNo <= game.handNo ? "全場結算中…" : matchOver ? "返回選桌" : pendingRebuys.includes(0) ? "Re-buy 100BB →" : "下一手 →"}</button></div></>}
      </div>

      <aside className="side-panel">
        <section className={`roster roster-${tableSize}`}><div className="panel-title"><h2>全桌數據</h2><span>點選玩家查看</span></div>{game.players.map((player, index) => {
          const stats = sessions[index];
          return <button className={`roster-row ${game.turn === index ? "current" : ""} ${selectedSeat === index ? "selected-stat" : ""}`} key={player.id} onClick={() => setSelectedSeat(index)}><span><i>{index === 0 ? "你" : index}</i>{player.name}</span><span className="row-stats"><small>V {statPercent(stats.vpipHands, stats.hands)}% · P {statPercent(stats.pfrHands, stats.hands)}% · 3B {statPercent(stats.threeBetHands, stats.threeBetOpportunities)}%</small><b>{fmt(isTournament ? player.stack : player.stack + player.streetBet)}{isTournament ? ` 籌碼 · ${fmt(player.stack / (game.bigBlind ?? 1))}BB` : ` BB · R${MAX_REBUYS - game.rebuysUsed[index]}`}</b></span></button>;
        })}</section>
        <section className="session-panel">
          <div className="panel-title"><h2>SESSION · {game.players[selectedSeat]?.name ?? PLAYER_NAMES[selectedSeat]}</h2><button onClick={() => { setSessions(PLAYER_NAMES.slice(0, tableSize).map(() => emptySessionStats())); setCoachReviews([]); setProfitHistory([]); }}>全部重設</button></div>
          {selectedSeat !== 0 && <div className="ai-profile"><div className="ai-profile-mark">{selectedSeat}</div><div><small>對手傾向</small><b>{selectedProfile}</b><span>{selectedStats.hands} 手樣本 · 建議至少 20 手</span></div></div>}
          {selectedCareerKey && <div className="coach-card opponent-card" aria-label="對手長期觀察"><span>長期觀察 · {isTournament ? "跨單桌賽" : "跨 Cash 牌桌"}</span><p>{selectedCareerProfile ? `${selectedCareerProfile.hands} 手 · VPIP ${statPercent(selectedCareerProfile.vpipHands, selectedCareerProfile.hands)}% · PFR ${statPercent(selectedCareerProfile.pfrHands, selectedCareerProfile.hands)}% · 3-bet ${statPercent(selectedCareerProfile.threeBetHands, selectedCareerProfile.threeBetOpportunities)}%` : "由本次更新後開始記錄；樣本愈多，參考價值愈高。"}</p></div>}
          {selectedCareerKey && <label className="opponent-note"><span>個人備註 · {isTournament ? "單桌賽" : "Cash"} · 自動保存</span><textarea aria-label={`${game.players[selectedSeat].name} 個人備註`} maxLength={160} placeholder="例如：翻牌前喜歡加注" value={selectedCareerProfile?.note ?? ""} onChange={event => { const value = event.target.value; const key = selectedCareerKey; setOpponentProfiles(previous => ({ ...previous, [key]: updateOpponentNote(previous[key], value) })); }} /><small>{(selectedCareerProfile?.note ?? "").length} / 160</small></label>}
          {selectedMttNoteKey && <label className="opponent-note"><span>個人備註 · 本場多桌賽 · 轉桌後保留</span><textarea aria-label={`${game.players[selectedSeat].name} 個人備註`} maxLength={160} placeholder="例如：翻牌前喜歡加注" value={mttNotes[selectedMttNoteKey] ?? ""} onChange={event => { const value = event.target.value.slice(0, 160); const key = selectedMttNoteKey; setMttNotes(previous => { const next = { ...previous }; if (value) next[key] = value; else delete next[key]; return next; }); }} /><small>{(mttNotes[selectedMttNoteKey] ?? "").length} / 160 · 自動保存</small></label>}
          <div className="stats-grid">
            <div><span>手數</span><b>{selectedStats.hands}</b></div><div><span>盈虧</span><b className={selectedStats.profit >= 0 ? "positive" : "negative"}>{selectedStats.profit >= 0 ? "+" : ""}{fmt(selectedStats.profit)} {isTournament ? "籌碼" : "BB"}</b></div>
            <div><span>VPIP</span><b>{percent(selectedStats.vpipHands)}%</b></div><div><span>PFR</span><b>{percent(selectedStats.pfrHands)}%</b></div>
            <div><span>3-BET</span><b>{percent(selectedStats.threeBetHands, selectedStats.threeBetOpportunities)}%</b></div><div><span>WTSD</span><b>{percent(selectedStats.showdownHands, selectedStats.sawFlopHands)}%</b></div>
          </div>
          {!isTournament && <div className={`rebuy-status ${selectedRebuysLeft === 0 ? "depleted" : ""}`}><span>RE-BUY</span><b>{selectedRebuys} / {MAX_REBUYS} 已用</b><small>{selectedRebuysLeft > 0 ? `尚餘 ${selectedRebuysLeft} 次 · 每次固定補回 100BB` : game.players[selectedSeat].stack > 0 ? "已用盡；下次籌碼清零即 OUT" : "已用盡並正式 OUT"}</small></div>}
          {selectedSeat === 0 ? <div className="coach-card"><span>行動紀錄</span><p>{latestReview ? `最新行動：${decisionActionLabel(latestReview)}` : "完成行動後會記錄牌局。"} 自動評分及 EV loss 暫停使用。</p></div> : <div className="coach-card opponent-card"><span>統計說明</span><p>VPIP 係自願入池率；PFR 係翻牌前加注率；3-bet 只以實際面對 open 嘅機會作分母；WTSD 以見過 flop 嘅手數計算。</p></div>}
        </section>
        <section className="profit-panel">
          <div className="panel-title"><h2>SESSION CURVE</h2><span>{profitHistory.length} 手</span></div>
          <div className="profit-legend">
            <div><i className="legend-actual" /><span>實際盈虧</span><b className={(latestProfit?.actual ?? 0) >= 0 ? "positive" : "negative"}>{(latestProfit?.actual ?? 0) >= 0 ? "+" : ""}{fmt(latestProfit?.actual ?? 0)} {isTournament ? "籌碼" : "BB"}</b></div>
            <div><i className="legend-ev" /><span>All-in EV 估算</span><b className={(latestProfit?.allInEv ?? 0) >= 0 ? "positive" : "negative"}>{(latestProfit?.allInEv ?? 0) >= 0 ? "+" : ""}{fmt(latestProfit?.allInEv ?? 0)} {isTournament ? "籌碼" : "BB"}</b></div>
          </div>
          <ProfitChart points={profitHistory} />
          <p className="profit-note">All-in EV 係依照全押時仍在牌局中嘅底牌及公共牌，以模擬估算；未計棄牌玩家嘅底牌，結果只供參考。</p>
        </section>
        <section className="hand-library-panel">
          <div className="panel-title"><h2>HAND HISTORY</h2><span>{handHistory.length}/100</span></div>
          {handHistory.length ? <><div className="recent-hands">{handHistory.slice(0, 3).map(hand => <button key={hand.id} onClick={() => openHandReview(hand.id)}><span>#{hand.handNo} · {hand.heroHole.map(card => `${RANK_LABEL[card.rank] ?? card.rank}${SUIT_GLYPH[card.suit]}`).join(" ")}</span><b className={hand.actualProfit >= 0 ? "positive" : "negative"}>{hand.actualProfit >= 0 ? "+" : ""}{fmt(hand.actualProfit)} {hand.unit ?? "單位未記錄"}</b>{hand.favourite && <i>★</i>}</button>)}</div><button className="open-history" onClick={() => openHandReview()}>重播及檢討全部手牌 →</button></> : <p className="history-empty">完成一手後，呢度會保存完整行動。</p>}
        </section>
        {game.finished && studyMode && <section className="study-panel"><div className="panel-title"><h2>STUDY MODE</h2><span>AI決策解釋</span></div>{game.aiDecisions?.length ? game.aiDecisions.slice(-10).reverse().map(decision => <div className="study-mini" key={decision.id}><span>{STREET_LABEL[decision.street]} · {game.players[decision.actor]?.name ?? PLAYER_NAMES[decision.actor]}</span><b>{decision.title}</b><p>{decision.detail}</p><small>{decision.range}</small></div>) : <p className="history-empty">呢手未有AI主動決策。</p>}<button className="open-history" onClick={() => openHandReview(`${game.tableId}-${game.handNo}`)}>完整檢討及全部metrics →</button></section>}
        <section className="history"><div className="panel-title"><h2>行動紀錄</h2><span>最近 18 項</span></div><ol>{game.log.map((line, index) => <li key={`${line}-${index}`}><span>{index === 0 ? "現在" : index}</span><p>{line}</p></li>)}</ol></section>
        <section className="rules-note mode-note"><h3>{tableSize} 人桌 · {isTournament ? `錦標賽 Level ${blindLevel}` : `AI 難度：${DIFFICULTY_INFO[difficulty].label}`}</h3><p>{DIFFICULTY_INFO[difficulty].detail}。{isTournament ? `不設 Re-buy，每 ${handsPerLevel} 手升盲；第 3 級起由大盲支付 BB Ante，籌碼清零即淘汰。` : "每位玩家最多兩次 100BB Re-buy，用盡後再次清零先 OUT。"}{displayPosition(game, 0)} 參考 open range約 {positionOpenPercent(heroPosition, activeTableSize(game))}%。</p></section>
      </aside>
    </section>
  </main>{reviewModal}{leakModal}{scenarioModal}{mttHighlightsModal}{tournamentInfoModal}</>}</>;
}
