import { CARDS_BY_ID, NIGHT_STAGES, STAGE_NAMES, cardLabel, type CardId, type GamePrompt, type PromptOption } from "@ninja-night/protocol";
import { pendingPlayers, type MatchState, type ActionWindow } from "./model";

export type LegalPrompt = GamePrompt & { timeout: "random" | string[] };

function cardOptions(ids: CardId[]): PromptOption[] {
  return ids.map((id) => ({ id, cardId: id, label: cardLabel(id), detail: CARDS_BY_ID[id].description }));
}

function targetOptions(match: MatchState, ids: string[]): PromptOption[] {
  return ids.map((id) => ({ id, playerId: id, label: match.players[id].name, detail: `${String(match.players[id].number).padStart(2, "0")} 号座${match.round.players[id].alive ? "" : " · 出局"}` }));
}

function tokenOptions(match: MatchState, playerId: string, visible: boolean, knownId?: string): PromptOption[] {
  return match.players[playerId].honor.map((token, index) => ({ id: token.id, label: `荣誉标记 ${index + 1}`, ...(visible || knownId === token.id ? { tokenValue: token.value } : {}) }));
}

const yesNo = [{ id: "yes", label: "是" }, { id: "no", label: "否" }];

function actionPrompt(match: MatchState, window: ActionWindow): LegalPrompt {
  const card = CARDS_BY_ID[window.cardId];
  const actor = window.ownerId;
  const target = window.data.targetId;
  const history = match.players[actor].intelligence;
  const evidenceCount = window.step === "shape-swap" ? 2 :
    ["trouble-reveal", "shinobi-kill", "merchant-swap", "merchant-own-token", "merchant-other-token"].includes(window.step) ? 1 : 0;
  const base = {
    id: window.id, deadlineAt: window.deadlineAt, command: "action.choose" as const, cardId: card.id,
    ...(evidenceCount ? { evidence: history.slice(-evidenceCount).map((record) => record.text) } : {}),
  };
  const choice = (title: string, description: string, options: PromptOption[] = yesNo, defaultId = "no"): LegalPrompt => ({
    ...base, kind: "choice", title, description, options, min: 1, max: 1, submitLabel: "确认", timeout: [defaultId],
  });
  switch (window.step) {
    case "target": {
      let ids = match.order.filter((id) => id !== actor);
      let min = 1;
      let max = 1;
      let description = card.description;
      if (card.role === "shapeshifter") { ids = match.order.slice(); min = max = 2; }
      if (["blind-assassin", "shinobi", "judge"].includes(card.role)) ids = ids.filter((id) => match.round.players[id].alive);
      if (card.role === "thief") {
        ids = ids.filter((id) => match.players[id].honor.length > match.players[actor].honor.length);
        min = 0;
        description = "可选择荣誉标记数量比你多的玩家，也可放弃窃取。";
      }
      return { ...base, kind: "targets", title: card.role === "shapeshifter" ? "选择两名玩家" : "选择一名玩家", description, options: targetOptions(match, ids), min, max, submitLabel: "确认目标", emptyLabel: "放弃", timeout: min ? "random" : [] };
    }
    case "shape-swap": return choice("是否交换两张阵营牌？", "双方已无法自由查阅当前身份。只有你知道是否实际交换。", [{ id: "yes", label: "秘密交换" }, { id: "no", label: "保留原身份" }]);
    case "grave-pick": return { ...base, kind: "cards", title: "选取一张弃牌", description: "两张弃牌仅对你可见，选中的牌将归你所有。", options: cardOptions(window.data.graveCards ?? []), min: 1, max: 1, submitLabel: "取走该牌", timeout: "random" };
    case "grave-use": {
      const acquired = CARDS_BY_ID[window.data.acquired!];
      const passed = acquired.stage === "spy" || acquired.stage === "mystic" ||
        (acquired.stage === "trickster" && acquired.rank! < card.rank!);
      return choice("如何使用取到的牌？", `你获得了 ${cardLabel(acquired.id)}。${acquired.description}`, [
        { id: "now", label: "立刻打出", detail: "当前结算优先执行" },
        { id: "keep", label: "保留", detail: passed ? "时机已过，本轮无法使用" : "等待对应阶段或编号" },
      ], "keep");
    }
    case "grave-later": return choice("使用掘墓人保留的牌？", `${cardLabel(card.id)} 的合法编号已到达，可选择公开并执行。`, [{ id: "yes", label: "亮出并执行" }, { id: "no", label: "放弃" }]);
    case "trouble-reveal": return choice("是否公开查验的身份？", "当前信息只有你能看到，公开后全桌将看到目标阵营牌。", [{ id: "yes", label: "公开身份" }, { id: "no", label: "保密" }]);
    case "merchant-view": {
      const options = [{ id: "house", label: "查看阵营牌" }];
      if (match.players[target!].honor.length) options.push({ id: "token", label: "查看一枚荣誉标记" });
      return { ...base, kind: "choice", title: "选择查验内容", description: `你正在与 ${match.players[target!].name} 交易。`, options, min: 1, max: 1, submitLabel: "确认查验", timeout: "random" };
    }
    case "merchant-peek-token": return { ...base, kind: "tokens", title: "私览一枚荣誉标记", description: "请选择对方的一枚背面标记查看点数。", options: tokenOptions(match, target!, false), min: 1, max: 1, submitLabel: "查看点数", timeout: "random" };
    case "merchant-swap": return choice("是否交换荣誉标记？", "你和对方各拿出一枚标记，允许交换此前未查验的标记。", [{ id: "yes", label: "交换" }, { id: "no", label: "不交换" }]);
    case "merchant-own-token": return { ...base, kind: "tokens", title: "选择你要交出的标记", description: "你可以使用自己任意一枚荣誉标记。", options: tokenOptions(match, actor, true), min: 0, max: 1, submitLabel: "选定标记", emptyLabel: "取消交换", timeout: [] };
    case "merchant-other-token": return { ...base, kind: "tokens", title: "选择你要获得的标记", description: "选中对方一枚标记后完成交换。", options: tokenOptions(match, target!, false, window.data.viewedTokenId), min: 0, max: 1, submitLabel: "确认交换", emptyLabel: "取消交换", timeout: [] };
    case "thief-token": return { ...base, kind: "tokens", title: "取走一枚荣誉标记", description: `从 ${match.players[target!].name} 的背面标记中选择一枚。`, options: tokenOptions(match, target!, false), min: 0, max: 1, submitLabel: "取走标记", emptyLabel: "放弃窃取", timeout: [] };
    case "shinobi-kill": return choice("是否击杀该玩家？", `你已查看 ${match.players[target!].name} 的身份，可以选择尝试击杀或放过对方。`, [{ id: "yes", label: "尝试击杀" }, { id: "no", label: "放过" }]);
  }
}

export function legalPrompt(match: MatchState, playerId: string): LegalPrompt | null {
  if (!pendingPlayers(match).includes(playerId)) return null;
  const window = match.round.window;
  const roundPlayer = match.round.players[playerId];
  const base = { id: window.id, deadlineAt: window.deadlineAt };
  switch (window.kind) {
    case "draft": {
      const second = window.step === 2;
      return { ...base, command: "draft.pick", kind: "draft", title: second ? "再取一张" : "取一张，传两张", description: second ? "保留一张，另一张暗置于公共弃牌堆。" : "保留一张，所有人锁定后将另两张向左传递。", options: cardOptions(match.round.packets[playerId]), min: 1, max: 1, submitLabel: second ? "确认保留并弃牌" : "确认保留并传牌", timeout: "random" };
    }
    case "commit": {
      const stage = NIGHT_STAGES[match.round.stageIndex];
      const options = cardOptions(roundPlayer.hand.filter((id) => CARDS_BY_ID[id].stage === stage && !roundPlayer.skipped.includes(id)));
      return { ...base, command: "night.commit", kind: "commit", title: `${STAGE_NAMES[stage]} · 决定是否亮牌`, description: options.length ? "可选择本阶段的一张或多张牌。所有人提交后同时亮牌，未选中的本阶段牌将跳过。" : "你没有本阶段可打出的牌，确认跳过即可。", options, min: 0, max: options.length, submitLabel: "锁定亮牌", emptyLabel: "跳过本阶段", timeout: [] };
    }
    case "action": return actionPrompt(match, window);
    case "reaction": {
      const options = cardOptions(roundPlayer.hand.filter((id) => id === "mirror-monk" || id === "martyr"));
      return { ...base, command: "reaction.choose", kind: "reaction", title: "你正遭遇攻击", description: `${match.players[window.attackerId].name} 尝试击杀你。${options.length ? "可选择全部适用反应牌，也可放弃。" : "你没有可用反应牌，确认后结算击杀。"}`, cardId: window.cardId, options, min: 0, max: options.length, submitLabel: "使用反应", emptyLabel: options.length ? "放弃反应" : "确认结算", timeout: [] };
    }
    case "mastermind": {
      const options = roundPlayer.hand.includes("mastermind") ? cardOptions(["mastermind"]) : [];
      return { ...base, command: "mastermind.choose", kind: "commit", title: "夜尽 · 策士揭示", description: options.length ? "你仍存活，可亮出策士改变本轮胜负。" : "夜间行动已结束，请确认进入身份揭示。", options, min: 0, max: options.length, submitLabel: "亮出策士", emptyLabel: "进入揭示", timeout: [] };
    }
    case "settlement": return { ...base, command: "round.continue", kind: "continue", title: "准备下一夜", description: "荣誉已发放。所有玩家确认后开始下一轮。", options: [], min: 0, max: 0, submitLabel: "准备下一夜", timeout: [] };
    case "finished": return null;
  }
}
