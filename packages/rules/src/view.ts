import { NIGHT_STAGES, type MatchPublicView, type MyView, type PublicSeat } from "@ninja-night/protocol";
import { pendingPlayers, scoreOf, type MatchState } from "./model";
import { legalPrompt } from "./prompts";

export function publicMatchView(match: MatchState): MatchPublicView {
  const window = match.round.window;
  const stage = NIGHT_STAGES[match.round.stageIndex];
  let required = 1;
  if (window.kind === "draft" || window.kind === "settlement") required = match.order.length;
  else if (window.kind === "commit" || window.kind === "mastermind") required = window.eligible.length;
  else if (window.kind === "finished") required = 0;
  return {
    id: match.id, round: match.round.number,
    phase: window.kind === "draft" ? "draft" : window.kind === "mastermind" ? "reveal" : window.kind === "settlement" ? "settlement" : window.kind === "finished" ? "finished" : "night",
    ...(window.kind === "draft" ? { draftStep: window.step } : {}),
    ...(stage ? { nightStage: stage } : {}),
    window: window.kind,
    ...(window.kind === "action" ? { activePlayerId: window.ownerId, ...(window.step !== "grave-later" ? { activeCardId: window.cardId } : {}) } : {}),
    ...(window.kind === "reaction" ? { activePlayerId: window.targetId, activeCardId: window.cardId } : {}),
    submitted: required - pendingPlayers(match).length, required, deadlineAt: window.deadlineAt,
    events: match.events, summary: match.round.summary,
  };
}

export function publicPlayerFields(match: MatchState, id: string): Pick<PublicSeat, "alive" | "honorCount" | "publicHouse" | "revealedCards" | "submitted"> {
  const player = match.round.players[id];
  const window = match.round.window;
  const submitted = window.kind === "draft" ? Object.hasOwn(window.picks, id)
    : window.kind === "commit" || window.kind === "mastermind" ? Object.hasOwn(window.commits, id)
      : window.kind === "settlement" ? window.ready.includes(id) : false;
  return { alive: player.alive, honorCount: match.players[id].honor.length, publicHouse: player.publicHouse, revealedCards: player.revealed, submitted };
}

export function privatePlayerView(match: MatchState, id: string): MyView {
  const round = match.round.players[id];
  const player = match.players[id];
  const window = match.round.window;
  const legal = legalPrompt(match, id);
  const prompt = legal ? (({ timeout: _timeout, ...publicPrompt }) => publicPrompt)(legal) : null;
  return {
    id, initialHouse: round.initialHouse, visibleHouse: round.identityLocked ? round.publicHouse : round.house, identityLocked: round.identityLocked,
    honor: player.honor, score: scoreOf(player), newHonor: player.honor.filter((token) => match.round.settlementTokenIds[id]?.includes(token.id)),
    hand: round.hand.map((cardId) => ({ id: cardId, skipped: round.skipped.includes(cardId) })), revealedCards: round.revealed,
    draftPacket: window.kind === "draft" ? match.round.packets[id] ?? [] : [], draftSelected: window.kind === "draft" ? window.picks[id] ?? null : null,
    intelligence: player.intelligence, prompt,
  };
}
