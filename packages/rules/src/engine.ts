import {
  CARDS, CARDS_BY_ID, FACTION_NAMES, MAX_PLAYERS, MIN_PLAYERS, NIGHT_STAGES, STAGE_NAMES, WIN_SCORE, cardLabel, houseLabel,
  type CardId, type Faction, type HonorToken, type HonorValue, type House, type PrivateIntel, type PromptSubmission, type PublicEvent, type RoundSummary,
} from "@ninja-night/protocol";
import { aliveIds, pendingPlayers, requireRule, scoreOf, shuffled, type ActionData, type ActionStep, type ActionWindow, type MatchSeat, type MatchState, type QueuedAction, type RoundPlayer, type RoundState, type RulesContext } from "./model";
import { legalPrompt } from "./prompts";

const initialHonorValues: HonorValue[] = [...Array<HonorValue>(10).fill(2), ...Array<HonorValue>(15).fill(3), ...Array<HonorValue>(10).fill(4)];
const reserveHonorValues: HonorValue[] = [2, 2, 3, 4, 4];

export function houseDeck(count: number): House[] {
  requireRule(Number.isInteger(count) && count >= MIN_PLAYERS && count <= MAX_PLAYERS, "游戏需要 4–11 人");
  const houses: House[] = [];
  for (const faction of ["lotus", "crane"] as const) {
    for (let rank = 1; rank <= Math.floor(count / 2); rank += 1) houses.push({ faction, rank });
  }
  if (count % 2) houses.push({ faction: "ronin", rank: null });
  return houses;
}

function windowBase(match: Pick<MatchState, "id" | "nextPrompt">, ctx: RulesContext, kind: "normal" | "reaction" | "settlement" = "normal") {
  const duration = kind === "reaction" ? 12 : kind === "settlement" ? 25 : ctx.settings.actionSeconds;
  return { id: `${match.id}:${++match.nextPrompt}`, deadlineAt: ctx.settings.timerEnabled ? ctx.now + duration * 1000 : null };
}

function makeRound(match: Pick<MatchState, "id" | "order" | "nextPrompt">, number: number, ctx: RulesContext): RoundState {
  const houses = shuffled(houseDeck(match.order.length), ctx.random);
  const deck = shuffled(CARDS.map((card) => card.id), ctx.random);
  const players: Record<string, RoundPlayer> = {};
  const packets: Record<string, CardId[]> = {};
  match.order.forEach((id, index) => {
    players[id] = { house: { ...houses[index] }, initialHouse: { ...houses[index] }, identityLocked: false, publicHouse: null, alive: true, hand: [], skipped: [], revealed: [] };
    packets[id] = deck.slice(index * 3, index * 3 + 3);
  });
  return {
    number, stageIndex: -1, players, packets, discard: [], undealt: deck.slice(match.order.length * 3), queue: [],
    window: { ...windowBase(match, ctx), kind: "draft", step: 1, picks: {} }, summary: null, settlementTokenIds: {},
  };
}

export function createMatch(id: string, seats: MatchSeat[], ctx: RulesContext): MatchState {
  houseDeck(seats.length);
  requireRule(new Set(seats.map((seat) => seat.id)).size === seats.length, "座位重复");
  const ordered = seats.slice().sort((a, b) => a.number - b.number);
  const base: Omit<MatchState, "round"> = {
    id, order: ordered.map((seat) => seat.id), players: Object.fromEntries(ordered.map((seat) => [seat.id, { ...seat, honor: [], intelligence: [] }])),
    bag: shuffled(initialHonorValues, ctx.random), reserve: shuffled(reserveHonorValues, ctx.random), nextToken: 0, nextPrompt: 0,
    nextEvent: 0, events: [], finished: false,
  };
  const round = makeRound(base, 1, ctx);
  const match: MatchState = { ...base, round };
  log(match, ctx, "system", "第 1 夜开始，身份和初始忍者牌已秘密发放。");
  return match;
}

function log(match: MatchState, ctx: RulesContext, kind: PublicEvent["kind"], text: string): void {
  match.events.push({ id: ++match.nextEvent, round: match.round.number, at: ctx.now, kind, text });
  if (match.events.length > 240) match.events.splice(0, match.events.length - 240);
}

function intel(match: MatchState, ctx: RulesContext, playerId: string, record: Omit<PrivateIntel, "id" | "round" | "at">): void {
  const history = match.players[playerId].intelligence;
  history.push({ id: (history.at(-1)?.id ?? 0) + 1, round: match.round.number, at: ctx.now, ...record });
  if (history.length > 100) history.splice(0, history.length - 100);
}

function name(match: MatchState, id: string): string { return match.players[id].name; }

function removeCard(cards: CardId[], id: CardId): void {
  const index = cards.indexOf(id);
  requireRule(index >= 0, "牌已不在合法位置");
  cards.splice(index, 1);
}

function revealCard(match: MatchState, ctx: RulesContext, ownerId: string, cardId: CardId): void {
  const player = match.round.players[ownerId];
  removeCard(player.hand, cardId);
  player.skipped = player.skipped.filter((id) => id !== cardId);
  player.revealed.push(cardId);
  log(match, ctx, "play", `${name(match, ownerId)} 亮出 ${cardLabel(cardId)}。`);
}

function revealHouse(match: MatchState, ctx: RulesContext, playerId: string): void {
  const player = match.round.players[playerId];
  player.publicHouse = { ...player.house };
  log(match, ctx, "effect", `${name(match, playerId)} 的当前身份公开为 ${houseLabel(player.house)}。`);
}

function observeHouse(match: MatchState, ctx: RulesContext, observer: string, target: string): void {
  const house = { ...match.round.players[target].house };
  intel(match, ctx, observer, { targetId: target, house, text: `查验 ${name(match, target)}：${houseLabel(house)}。` });
}

function grantHonor(match: MatchState, ctx: RulesContext, id: string, settlement = false): HonorToken {
  if (!match.bag.length && match.reserve.length) {
    match.bag = match.reserve;
    match.reserve = [];
  }
  const value = match.bag.shift() ?? initialHonorValues[Math.floor(ctx.random() * initialHonorValues.length)];
  const token: HonorToken = { id: `${match.id}:h${++match.nextToken}`, value };
  match.players[id].honor.push(token);
  if (settlement) (match.round.settlementTokenIds[id] ??= []).push(token.id);
  log(match, ctx, "reward", `${name(match, id)} 获得 1 枚荣誉标记。`);
  return token;
}

function takeHonor(match: MatchState, ownerId: string, tokenId: string): HonorToken {
  const honor = match.players[ownerId].honor;
  const index = honor.findIndex((token) => token.id === tokenId);
  requireRule(index >= 0, "荣誉标记已不在该玩家处");
  return honor.splice(index, 1)[0];
}

function kill(match: MatchState, ctx: RulesContext, target: string, text: string): void {
  if (!match.round.players[target].alive) return;
  match.round.players[target].alive = false;
  log(match, ctx, "death", `${text} ${name(match, target)} 出局。`);
}

function beginStage(match: MatchState, ctx: RulesContext, index: number): void {
  match.round.stageIndex = index;
  match.round.queue = [];
  if (index >= NIGHT_STAGES.length) {
    const eligible = aliveIds(match);
    match.round.window = { ...windowBase(match, ctx), kind: "mastermind", eligible, commits: {} };
    log(match, ctx, "phase", "夜间行动结束，进入策士揭示与阵营结算。");
    if (!eligible.length) settleRound(match, ctx);
    return;
  }
  const eligible = aliveIds(match);
  match.round.window = { ...windowBase(match, ctx), kind: "commit", eligible, commits: {} };
  log(match, ctx, "phase", `${STAGE_NAMES[NIGHT_STAGES[index]]}阶段开始。`);
  if (!eligible.length) beginStage(match, ctx, index + 1);
}

function actionStep(match: MatchState, ctx: RulesContext, ownerId: string, cardId: CardId, step: ActionStep, data: ActionData = {}): void {
  match.round.window = { ...windowBase(match, ctx), kind: "action", ownerId, cardId, step, data };
}

function startAction(match: MatchState, ctx: RulesContext, task: QueuedAction): void {
  const { ownerId, cardId } = task;
  const card = CARDS_BY_ID[cardId];
  if (task.offer) {
    if (match.round.players[ownerId].hand.includes(cardId)) actionStep(match, ctx, ownerId, cardId, "grave-later");
    else advanceQueue(match, ctx);
    return;
  }
  if (card.role === "thief" || card.role === "judge") revealHouse(match, ctx, ownerId);
  if (card.role === "gravedigger") {
    const cards = shuffled(match.round.discard, ctx.random).slice(0, 2);
    if (!cards.length) { log(match, ctx, "effect", "掘墓人没有可选弃牌。"); advanceQueue(match, ctx); return; }
    actionStep(match, ctx, ownerId, cardId, "grave-pick", { graveCards: cards });
    return;
  }
  actionStep(match, ctx, ownerId, cardId, "target");
  const prompt = legalPrompt(match, ownerId)!;
  if (prompt.options.length < prompt.min || !prompt.options.length) {
    log(match, ctx, "effect", `${card.name} 没有合法目标，行动结束。`);
    advanceQueue(match, ctx);
  }
}

function advanceQueue(match: MatchState, ctx: RulesContext): void {
  while (match.round.queue.length) {
    const task = match.round.queue.shift()!;
    if (!match.round.players[task.ownerId].alive) {
      if (!task.offer) log(match, ctx, "effect", `${name(match, task.ownerId)} 已出局，${cardLabel(task.cardId)} 不再执行。`);
      continue;
    }
    startAction(match, ctx, task);
    return;
  }
  beginStage(match, ctx, match.round.stageIndex + 1);
}

function completeDraft(match: MatchState, ctx: RulesContext): void {
  const window = match.round.window;
  requireRule(window.kind === "draft", "当前没有轮选");
  const nextPackets: Record<string, CardId[]> = {};
  match.order.forEach((id, index) => {
    const picked = window.picks[id];
    const packet = match.round.packets[id].slice();
    removeCard(packet, picked);
    match.round.players[id].hand.push(picked);
    if (window.step === 1) nextPackets[match.order[(index + 1) % match.order.length]] = packet;
    else match.round.discard.push(...packet);
  });
  match.round.packets = nextPackets;
  if (window.step === 1) {
    match.round.window = { ...windowBase(match, ctx), kind: "draft", step: 2, picks: {} };
    log(match, ctx, "system", "第一次轮选完成，剩余两张牌已同时向左传递。");
  } else {
    log(match, ctx, "system", "第二次轮选完成，所有玩家获得两张忍者牌。");
    beginStage(match, ctx, 0);
  }
}

function completeCommit(match: MatchState, ctx: RulesContext): void {
  const window = match.round.window;
  requireRule(window.kind === "commit", "当前没有亮牌阶段");
  const stage = NIGHT_STAGES[match.round.stageIndex];
  const tasks: QueuedAction[] = [];
  for (const id of window.eligible) {
    const player = match.round.players[id];
    const selected = window.commits[id];
    for (const cardId of player.hand) {
      if (CARDS_BY_ID[cardId].stage === stage && !selected.includes(cardId) && !player.skipped.includes(cardId)) player.skipped.push(cardId);
    }
    for (const cardId of selected) tasks.push({ ownerId: id, cardId });
  }
  tasks.sort((a, b) => CARDS_BY_ID[a.cardId].rank! - CARDS_BY_ID[b.cardId].rank!);
  // The whole batch is made public before any action can change the board.
  for (const task of tasks) revealCard(match, ctx, task.ownerId, task.cardId);
  match.round.queue = tasks;
  if (!tasks.length) log(match, ctx, "phase", `${STAGE_NAMES[stage]}阶段无人亮牌。`);
  advanceQueue(match, ctx);
}

function startReaction(match: MatchState, ctx: RulesContext, attackerId: string, targetId: string, cardId: CardId): void {
  log(match, ctx, "effect", `${name(match, attackerId)} 尝试击杀 ${name(match, targetId)}。`);
  match.round.window = { ...windowBase(match, ctx, "reaction"), kind: "reaction", attackerId, targetId, cardId };
}

function finishMerchantPeek(match: MatchState, ctx: RulesContext, action: ActionWindow): void {
  if (match.players[action.ownerId].honor.length && match.players[action.data.targetId!].honor.length) {
    actionStep(match, ctx, action.ownerId, action.cardId, "merchant-swap", action.data);
  } else {
    log(match, ctx, "effect", "灵商完成查验，双方标记数量暂不满足交换条件。");
    advanceQueue(match, ctx);
  }
}

function targetAction(match: MatchState, ctx: RulesContext, action: ActionWindow, ids: string[]): void {
  const { ownerId, cardId } = action;
  const role = CARDS_BY_ID[cardId].role;
  const target = ids[0];
  switch (role) {
    case "spy":
      observeHouse(match, ctx, ownerId, target);
      log(match, ctx, "effect", `${name(match, ownerId)} 完成一次身份查验。`);
      advanceQueue(match, ctx);
      break;
    case "mystic": {
      observeHouse(match, ctx, ownerId, target);
      const hand = match.round.players[target].hand;
      if (hand.length) {
        const seen = hand[Math.floor(ctx.random() * hand.length)];
        intel(match, ctx, ownerId, { targetId: target, cardId: seen, text: `秘术师查验 ${name(match, target)} 的未公开牌：${cardLabel(seen)}。` });
      } else intel(match, ctx, ownerId, { targetId: target, text: `${name(match, target)} 没有未公开的忍者牌。` });
      log(match, ctx, "effect", `${name(match, ownerId)} 完成一次秘术查验。`);
      advanceQueue(match, ctx);
      break;
    }
    case "shapeshifter":
      for (const id of ids) {
        observeHouse(match, ctx, ownerId, id);
        const player = match.round.players[id];
        player.identityLocked = true;
        player.publicHouse = null;
      }
      log(match, ctx, "effect", `易形者选择了 ${name(match, ids[0])} 和 ${name(match, ids[1])}，两人的身份可能变化。`);
      actionStep(match, ctx, ownerId, cardId, "shape-swap", { targets: ids });
      break;
    case "troublemaker":
      observeHouse(match, ctx, ownerId, target);
      actionStep(match, ctx, ownerId, cardId, "trouble-reveal", { targetId: target });
      break;
    case "spirit-merchant": actionStep(match, ctx, ownerId, cardId, "merchant-view", { targetId: target }); break;
    case "thief":
      if (target) actionStep(match, ctx, ownerId, cardId, "thief-token", { targetId: target });
      else { log(match, ctx, "effect", `${name(match, ownerId)} 放弃窃取荣誉。`); advanceQueue(match, ctx); }
      break;
    case "judge":
      kill(match, ctx, target, `${name(match, ownerId)} 执行裁决。`);
      advanceQueue(match, ctx);
      break;
    case "blind-assassin": startReaction(match, ctx, ownerId, target, cardId); break;
    case "shinobi":
      observeHouse(match, ctx, ownerId, target);
      actionStep(match, ctx, ownerId, cardId, "shinobi-kill", { targetId: target });
      break;
    default: throw new Error(`未定义目标能力：${role}`);
  }
}

function doAction(match: MatchState, ctx: RulesContext, action: ActionWindow, ids: string[]): void {
  const selected = ids[0];
  const { ownerId, cardId, data } = action;
  const target = data.targetId!;
  switch (action.step) {
    case "target": targetAction(match, ctx, action, ids); break;
    case "shape-swap": {
      const [a, b] = data.targets!;
      const left = match.round.players[a];
      const right = match.round.players[b];
      if (selected === "yes") {
        [left.house, right.house] = [right.house, left.house];
        intel(match, ctx, ownerId, { targetId: a, house: { ...left.house }, text: `交换后 ${name(match, a)} 为 ${houseLabel(left.house)}。` });
        intel(match, ctx, ownerId, { targetId: b, house: { ...right.house }, text: `交换后 ${name(match, b)} 为 ${houseLabel(right.house)}。` });
      } else intel(match, ctx, ownerId, { text: "你保留了两人的原有阵营牌。" });
      log(match, ctx, "effect", "易形者完成秘密行动。");
      advanceQueue(match, ctx);
      break;
    }
    case "grave-pick": {
      removeCard(match.round.discard, selected);
      match.round.players[ownerId].hand.push(selected);
      intel(match, ctx, ownerId, { cardId: selected, text: `掘墓人获得 ${cardLabel(selected)}。` });
      log(match, ctx, "effect", `${name(match, ownerId)} 从弃牌堆取走一张牌。`);
      const acquired = CARDS_BY_ID[selected];
      if (acquired.rank === null) advanceQueue(match, ctx);
      else actionStep(match, ctx, ownerId, cardId, "grave-use", { acquired: selected });
      break;
    }
    case "grave-use": {
      const acquired = data.acquired!;
      if (selected === "now") {
        revealCard(match, ctx, ownerId, acquired);
        startAction(match, ctx, { ownerId, cardId: acquired });
        break;
      }
      const card = CARDS_BY_ID[acquired];
      const stageIndex = NIGHT_STAGES.indexOf(card.stage as (typeof NIGHT_STAGES)[number]);
      if (stageIndex === match.round.stageIndex && card.rank! > CARDS_BY_ID[cardId].rank!) {
        match.round.queue.push({ ownerId, cardId: acquired, offer: true });
        match.round.queue.sort((a, b) => CARDS_BY_ID[a.cardId].rank! - CARDS_BY_ID[b.cardId].rank!);
      } else if (stageIndex <= match.round.stageIndex) match.round.players[ownerId].skipped.push(acquired);
      advanceQueue(match, ctx);
      break;
    }
    case "grave-later":
      if (selected === "yes") { revealCard(match, ctx, ownerId, cardId); startAction(match, ctx, { ownerId, cardId }); }
      else { match.round.players[ownerId].skipped.push(cardId); advanceQueue(match, ctx); }
      break;
    case "trouble-reveal":
      if (selected === "yes") revealHouse(match, ctx, target);
      else log(match, ctx, "effect", "挑拨者选择保留查验结果。");
      advanceQueue(match, ctx);
      break;
    case "merchant-view":
      if (selected === "house") { observeHouse(match, ctx, ownerId, target); finishMerchantPeek(match, ctx, action); }
      else actionStep(match, ctx, ownerId, cardId, "merchant-peek-token", data);
      break;
    case "merchant-peek-token": {
      const token = match.players[target].honor.find((item) => item.id === selected)!;
      const index = match.players[target].honor.indexOf(token) + 1;
      intel(match, ctx, ownerId, { targetId: target, tokenValue: token.value, text: `灵商查验 ${name(match, target)} 的第 ${index} 枚标记：${token.value} 点。` });
      finishMerchantPeek(match, ctx, { ...action, data: { ...data, viewedTokenId: selected } });
      break;
    }
    case "merchant-swap":
      if (selected === "yes") actionStep(match, ctx, ownerId, cardId, "merchant-own-token", data);
      else { log(match, ctx, "effect", "灵商完成查验，没有交换荣誉标记。"); advanceQueue(match, ctx); }
      break;
    case "merchant-own-token":
      if (selected) actionStep(match, ctx, ownerId, cardId, "merchant-other-token", { ...data, ownTokenId: selected });
      else { log(match, ctx, "effect", "灵商放弃交换荣誉标记。"); advanceQueue(match, ctx); }
      break;
    case "merchant-other-token":
      if (selected) {
        const own = takeHonor(match, ownerId, data.ownTokenId!);
        const incoming = takeHonor(match, target, selected);
        match.players[ownerId].honor.push(incoming);
        match.players[target].honor.push(own);
        intel(match, ctx, ownerId, { targetId: target, tokenValue: incoming.value, text: `交换荣誉：交出 ${own.value} 点，获得 ${incoming.value} 点。` });
        log(match, ctx, "effect", `${name(match, ownerId)} 与 ${name(match, target)} 各交换一枚荣誉标记。`);
      } else log(match, ctx, "effect", "灵商放弃交换荣誉标记。");
      advanceQueue(match, ctx);
      break;
    case "thief-token":
      if (selected) {
        const token = takeHonor(match, target, selected);
        match.players[ownerId].honor.push(token);
        intel(match, ctx, ownerId, { targetId: target, tokenValue: token.value, text: `窃取得到 ${token.value} 点荣誉。` });
        log(match, ctx, "effect", `${name(match, ownerId)} 从 ${name(match, target)} 处取走一枚荣誉标记。`);
      } else log(match, ctx, "effect", "窃贼放弃窃取荣誉标记。");
      advanceQueue(match, ctx);
      break;
    case "shinobi-kill":
      if (selected === "yes") startReaction(match, ctx, ownerId, target, cardId);
      else { log(match, ctx, "effect", `${name(match, ownerId)} 完成查验并放过目标。`); advanceQueue(match, ctx); }
      break;
  }
}

function resolveReaction(match: MatchState, ctx: RulesContext, ids: string[]): void {
  const window = match.round.window;
  requireRule(window.kind === "reaction", "当前没有反应窗口");
  const { attackerId, targetId } = window;
  if (ids.includes("martyr")) {
    revealCard(match, ctx, targetId, "martyr");
    grantHonor(match, ctx, targetId);
  }
  if (ids.includes("mirror-monk")) {
    revealCard(match, ctx, targetId, "mirror-monk");
    kill(match, ctx, attackerId, `${name(match, targetId)} 使用镜僧反杀。`);
  } else kill(match, ctx, targetId, "攻击结算。");
  advanceQueue(match, ctx);
}

export function compareRanks(lotus: number[], crane: number[]): "lotus" | "crane" | "tie" {
  const left = lotus.slice().sort((a, b) => a - b);
  const right = crane.slice().sort((a, b) => a - b);
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const a = left[index] ?? Infinity;
    const b = right[index] ?? Infinity;
    if (a !== b) return a < b ? "lotus" : "crane";
  }
  return "tie";
}

function settleRound(match: MatchState, ctx: RulesContext, mastermindPlayerId?: string): void {
  const survivors = aliveIds(match).map((playerId) => ({ playerId, house: { ...match.round.players[playerId].house } }));
  for (const { playerId, house } of survivors) match.round.players[playerId].publicHouse = { ...house };
  const ranks = (faction: Faction) => survivors.filter((player) => player.house.faction === faction).map((player) => player.house.rank!);
  const lotus = ranks("lotus");
  const crane = ranks("crane");
  const outcome = mastermindPlayerId ? match.round.players[mastermindPlayerId].house.faction : compareRanks(lotus, crane);
  const list = (values: number[]) => values.length ? values.slice().sort((a, b) => a - b).join("、") : "无";
  const reason = outcome === "tie"
    ? `莲族与鹤族存活阶位完全相同（莲族 ${list(lotus)}，鹤族 ${list(crane)}），存活者分别获奖。`
    : mastermindPlayerId
      ? `${name(match, mastermindPlayerId)} 亮出策士，${outcome === "ronin" ? "两族均不得分，浪人独立获得奖励" : `${FACTION_NAMES[outcome]} 直接获胜`}。`
      : `${FACTION_NAMES[outcome]} 的存活阶位优先（莲族 ${list(lotus)}，鹤族 ${list(crane)}）。`;
  log(match, ctx, "phase", `第 ${match.round.number} 夜结算：${reason}`);
  const recipients = new Set<string>();
  if (outcome === "tie") survivors.forEach((player) => recipients.add(player.playerId));
  else if (outcome !== "ronin") match.order.filter((id) => match.round.players[id].house.faction === outcome).forEach((id) => recipients.add(id));
  survivors.filter((player) => player.house.faction === "ronin").forEach((player) => recipients.add(player.playerId));
  const awards: RoundSummary["awards"] = [];
  for (const id of match.order) {
    if (recipients.has(id)) { grantHonor(match, ctx, id, true); awards.push({ playerId: id, count: 1 }); }
  }
  const claimants = match.order
    .map((playerId) => ({ playerId, score: scoreOf(match.players[playerId]) }))
    .filter((item) => item.score >= WIN_SCORE)
    .map((item) => ({ ...item, values: match.players[item.playerId].honor.map((token) => token.value) }))
    .sort((a, b) => b.score - a.score);
  const winners = claimants.length ? claimants.filter((item) => item.score === claimants[0].score).map((item) => item.playerId) : [];
  match.round.summary = { round: match.round.number, outcome, reason, ...(mastermindPlayerId ? { mastermindPlayerId } : {}), survivors, awards, claimants, winners };
  match.finished = winners.length > 0;
  if (match.finished) {
    match.round.window = { ...windowBase(match, ctx), kind: "finished", deadlineAt: null };
    log(match, ctx, "reward", `${winners.map((id) => name(match, id)).join("、")} 赢得了这场忍者之夜！`);
  } else match.round.window = { ...windowBase(match, ctx, "settlement"), kind: "settlement", ready: [] };
}

function completeMastermind(match: MatchState, ctx: RulesContext): void {
  const window = match.round.window;
  requireRule(window.kind === "mastermind", "当前没有策士阶段");
  const holder = window.eligible.find((id) => window.commits[id]?.includes("mastermind"));
  if (holder) revealCard(match, ctx, holder, "mastermind");
  settleRound(match, ctx, holder);
}

function nextRound(match: MatchState, ctx: RulesContext): void {
  match.round = makeRound(match, match.round.number + 1, ctx);
  log(match, ctx, "system", `第 ${match.round.number} 夜开始，身份和初始忍者牌已重新秘密发放。`);
}

export function submitPrompt(match: MatchState, playerId: string, submission: Pick<PromptSubmission, "type" | "promptId" | "optionIds">, ctx: RulesContext): void {
  const prompt = legalPrompt(match, playerId);
  requireRule(prompt && prompt.id === submission.promptId && prompt.command === submission.type, "当前操作已结束或不属于你，请刷新对局状态");
  const ids = submission.optionIds;
  requireRule(new Set(ids).size === ids.length && ids.length >= prompt.min && ids.length <= prompt.max && ids.every((id) => prompt.options.some((option) => option.id === id)), "选择不符合当前能力的合法范围");
  const window = match.round.window;
  switch (window.kind) {
    case "draft":
      window.picks[playerId] = ids[0];
      if (!pendingPlayers(match).length) completeDraft(match, ctx);
      break;
    case "commit":
      window.commits[playerId] = ids.slice();
      if (!pendingPlayers(match).length) completeCommit(match, ctx);
      break;
    case "action": doAction(match, ctx, window, ids); break;
    case "reaction": resolveReaction(match, ctx, ids); break;
    case "mastermind":
      window.commits[playerId] = ids.slice();
      if (!pendingPlayers(match).length) completeMastermind(match, ctx);
      break;
    case "settlement":
      window.ready.push(playerId);
      if (!pendingPlayers(match).length) nextRound(match, ctx);
      break;
    case "finished": throw new Error("已结束的窗口不能提交");
  }
}

export function applyTimeouts(match: MatchState, ctx: RulesContext, offlineExpired: (playerId: string) => boolean = () => false): number {
  let count = 0;
  // A single tick may advance a series of offline players, but never run unbounded.
  while (count < 200 && !match.finished) {
    const deadline = match.round.window.deadlineAt;
    const expired = deadline !== null && deadline <= ctx.now;
    const playerId = pendingPlayers(match).find((id) => expired || offlineExpired(id));
    if (!playerId) break;
    const prompt = legalPrompt(match, playerId)!;
    const optionIds = prompt.timeout === "random" ? shuffled(prompt.options.map((option) => option.id), ctx.random).slice(0, prompt.min) : prompt.timeout;
    submitPrompt(match, playerId, { type: prompt.command, promptId: prompt.id, optionIds }, ctx);
    count += 1;
  }
  return count;
}

export function assertMatchInvariants(match: MatchState): void {
  const round = match.round;
  const cards = [...round.discard, ...round.undealt, ...Object.values(round.packets).flat(), ...match.order.flatMap((id) => [...round.players[id].hand, ...round.players[id].revealed])];
  requireRule(cards.length === CARDS.length && new Set(cards).size === CARDS.length && cards.every((id) => CARDS_BY_ID[id]), "忍者牌不守恒");
  const houses = match.order.map((id) => houseLabel(round.players[id].house));
  requireRule(new Set(houses).size === match.order.length && houses.length === houseDeck(match.order.length).length, "阵营牌不守恒");
  const tokens = match.order.flatMap((id) => match.players[id].honor);
  requireRule(new Set(tokens.map((token) => token.id)).size === tokens.length && tokens.every((token) => [2, 3, 4].includes(token.value)), "荣誉标记状态错误");
  for (const id of match.order) requireRule(round.players[id].skipped.every((cardId) => round.players[id].hand.includes(cardId)), "跳过的牌必须留在手中");
}
