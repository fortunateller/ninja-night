import type { CardId, HonorToken, HonorValue, House, PrivateIntel, PublicEvent, RoomSettings, RoundSummary } from "@ninja-night/protocol";

export interface RulesContext { now: number; random: () => number; settings: RoomSettings }
export interface MatchSeat { id: string; number: number; name: string }
export interface MatchPlayer extends MatchSeat { honor: HonorToken[]; intelligence: PrivateIntel[] }
export interface RoundPlayer {
  house: House;
  initialHouse: House;
  identityLocked: boolean;
  publicHouse: House | null;
  alive: boolean;
  hand: CardId[];
  skipped: CardId[];
  revealed: CardId[];
}

interface WindowBase { id: string; deadlineAt: number | null }
export interface DraftWindow extends WindowBase { kind: "draft"; step: 1 | 2; picks: Record<string, CardId> }
export interface CommitWindow extends WindowBase { kind: "commit"; eligible: string[]; commits: Record<string, CardId[]> }
export type ActionStep = "target" | "shape-swap" | "grave-pick" | "grave-use" | "grave-later" | "trouble-reveal" | "merchant-view" | "merchant-peek-token" | "merchant-swap" | "merchant-own-token" | "merchant-other-token" | "thief-token" | "shinobi-kill";
export interface ActionData { targetId?: string; targets?: string[]; graveCards?: CardId[]; acquired?: CardId; viewedTokenId?: string; ownTokenId?: string }
export interface ActionWindow extends WindowBase { kind: "action"; ownerId: string; cardId: CardId; step: ActionStep; data: ActionData }
export interface ReactionWindow extends WindowBase { kind: "reaction"; attackerId: string; targetId: string; cardId: CardId }
export interface MastermindWindow extends WindowBase { kind: "mastermind"; eligible: string[]; commits: Record<string, CardId[]> }
export interface SettlementWindow extends WindowBase { kind: "settlement"; ready: string[] }
export interface FinishedWindow extends WindowBase { kind: "finished" }
export type GameWindow = DraftWindow | CommitWindow | ActionWindow | ReactionWindow | MastermindWindow | SettlementWindow | FinishedWindow;
export interface QueuedAction { ownerId: string; cardId: CardId; offer?: boolean }
export interface RoundState {
  number: number;
  stageIndex: number;
  players: Record<string, RoundPlayer>;
  packets: Record<string, CardId[]>;
  discard: CardId[];
  undealt: CardId[];
  queue: QueuedAction[];
  window: GameWindow;
  summary: RoundSummary | null;
  settlementTokenIds: Record<string, string[]>;
}
export interface MatchState {
  id: string;
  order: string[];
  players: Record<string, MatchPlayer>;
  round: RoundState;
  bag: HonorValue[];
  reserve: HonorValue[];
  nextToken: number;
  nextPrompt: number;
  nextEvent: number;
  events: PublicEvent[];
  finished: boolean;
}

export class RuleError extends Error {
  constructor(message: string) { super(message); this.name = "RuleError"; }
}

export function requireRule(condition: unknown, message: string): asserts condition {
  if (!condition) throw new RuleError(message);
}

export function scoreOf(player: MatchPlayer): number {
  return player.honor.reduce((sum, token) => sum + token.value, 0);
}

export function aliveIds(match: MatchState): string[] {
  return match.order.filter((id) => match.round.players[id].alive);
}

export function shuffled<T>(items: T[], random: () => number): T[] {
  const copy = items.slice();
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [copy[index], copy[other]] = [copy[other], copy[index]];
  }
  return copy;
}

export function pendingPlayers(match: MatchState): string[] {
  const window = match.round.window;
  switch (window.kind) {
    case "draft": return match.order.filter((id) => !Object.hasOwn(window.picks, id));
    case "commit":
    case "mastermind": return window.eligible.filter((id) => !Object.hasOwn(window.commits, id));
    case "action": return [window.ownerId];
    case "reaction": return [window.targetId];
    case "settlement": return match.order.filter((id) => !window.ready.includes(id));
    case "finished": return [];
  }
}
