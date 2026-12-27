import { z } from "zod";
import type { CardId, Faction, House, NightStage } from "./cards";
export * from "./cards";

export const RULES_VERSION = "1.0";
export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 11;
export const WIN_SCORE = 10;
export const DEFAULT_SETTINGS: RoomSettings = { timerEnabled: true, actionSeconds: 45 };
export type RoomStatus = "lobby" | "playing" | "finished";
export type RoomSettings = { timerEnabled: boolean; actionSeconds: number };
export type HonorValue = 2 | 3 | 4;
export interface HonorToken { id: string; value: HonorValue }
export interface PublicEvent { id: number; round: number; at: number; text: string; kind: "system" | "phase" | "play" | "effect" | "death" | "reward" }
export interface ChatMessage { id: string; playerId: string; name: string; text: string; at: number }
export interface PrivateIntel { id: number; round: number; at: number; text: string; targetId?: string; house?: House; cardId?: CardId; tokenValue?: HonorValue }

export interface PublicSeat {
  id: string;
  number: number;
  name: string;
  connected: boolean;
  ready: boolean;
  alive: boolean;
  honorCount: number;
  publicHouse: House | null;
  revealedCards: CardId[];
  submitted: boolean;
}

export type PromptCommand = "draft.pick" | "night.commit" | "action.choose" | "reaction.choose" | "mastermind.choose" | "round.continue";
export type PromptKind = "draft" | "commit" | "targets" | "choice" | "cards" | "tokens" | "reaction" | "continue";
export interface PromptOption {
  id: string;
  label: string;
  detail?: string;
  playerId?: string;
  cardId?: CardId;
  tokenValue?: HonorValue;
}
export interface GamePrompt {
  id: string;
  command: PromptCommand;
  kind: PromptKind;
  title: string;
  description: string;
  cardId?: CardId;
  options: PromptOption[];
  min: number;
  max: number;
  submitLabel: string;
  emptyLabel?: string;
  evidence?: string[];
  deadlineAt: number | null;
}

export interface RoundSummary {
  round: number;
  outcome: Faction | "tie";
  reason: string;
  mastermindPlayerId?: string;
  survivors: { playerId: string; house: House }[];
  awards: { playerId: string; count: number }[];
  claimants: { playerId: string; score: number; values?: HonorValue[] }[];
  winners: string[];
}
export interface MatchPublicView {
  id: string;
  round: number;
  phase: "draft" | "night" | "reveal" | "settlement" | "finished";
  draftStep?: 1 | 2;
  nightStage?: NightStage;
  window: "draft" | "commit" | "action" | "reaction" | "mastermind" | "settlement" | "finished";
  activePlayerId?: string;
  activeCardId?: CardId;
  submitted: number;
  required: number;
  deadlineAt: number | null;
  events: PublicEvent[];
  summary: RoundSummary | null;
}
export interface MyView {
  id: string;
  initialHouse: House | null;
  visibleHouse: House | null;
  identityLocked: boolean;
  honor: HonorToken[];
  score: number;
  newHonor: HonorToken[];
  hand: { id: CardId; skipped: boolean }[];
  revealedCards: CardId[];
  draftPacket: CardId[];
  draftSelected: CardId | null;
  intelligence: PrivateIntel[];
  prompt: GamePrompt | null;
}
export interface GameView {
  room: { code: string; hostId: string; status: RoomStatus; settings: RoomSettings; version: number; serverTime: number; paused: boolean; seats: PublicSeat[] };
  match: MatchPublicView | null;
  me: MyView;
  chat: ChatMessage[];
}

const nameSchema = z.string().trim().min(1, "请输入昵称").max(16, "昵称最多 16 字").regex(/^[^\u0000-\u001f\u007f]+$/, "昵称含有非法字符");
export const roomSettingsSchema = z.object({ timerEnabled: z.boolean(), actionSeconds: z.number().int().min(15).max(120) });
export const createRoomSchema = z.object({ name: nameSchema, settings: roomSettingsSchema.optional() });
export const joinRoomSchema = z.object({ name: nameSchema });
export const roomCodeSchema = z.string().trim().toUpperCase().regex(/^[A-Z0-9]{6}$/);

const envelope = { commandId: z.string().min(1).max(100), expectedVersion: z.number().int().nonnegative() };
export const commandSchema = z.union([
  z.object({ ...envelope, type: z.literal("room.ready"), ready: z.boolean() }),
  z.object({ ...envelope, type: z.literal("room.configure"), settings: roomSettingsSchema }),
  z.object({ ...envelope, type: z.literal("room.leave") }),
  z.object({ ...envelope, type: z.literal("game.start") }),
  z.object({ ...envelope, type: z.literal("game.rematch") }),
  z.object({ ...envelope, type: z.literal("session.resume") }),
  z.object({ ...envelope, type: z.literal("chat.send"), text: z.string().trim().min(1).max(240).regex(/^[^\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+$/) }),
  z.object({ ...envelope, type: z.enum(["draft.pick", "night.commit", "action.choose", "reaction.choose", "mastermind.choose", "round.continue"]), promptId: z.string().min(1).max(120), optionIds: z.array(z.string().min(1).max(100)).max(12) }),
]);
export type ClientCommand = z.infer<typeof commandSchema>;
export type PromptSubmission = Extract<ClientCommand, { promptId: string }>;
export interface CommandResult { ok: boolean; version: number; error?: string; left?: boolean }
export interface CreateRoomResponse { code: string }

export interface ClientToServerEvents { command: (command: ClientCommand, acknowledge: (result: CommandResult) => void) => void }
export interface GamePatch {
  baseVersion: number;
  room: GameView["room"];
  match?: GameView["match"];
  me?: MyView;
  chat?: ChatMessage[];
}
export interface ServerToClientEvents {
  "game.snapshot": (view: GameView) => void;
  "game.patch": (patch: GamePatch) => void;
}
