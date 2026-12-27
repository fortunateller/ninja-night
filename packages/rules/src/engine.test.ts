import { describe, expect, it } from "vitest";
import { CARDS, DEFAULT_SETTINGS, type CardId, type House, type HonorValue } from "@ninja-night/protocol";
import { applyTimeouts, assertMatchInvariants, compareRanks, createMatch, houseDeck, legalPrompt, pendingPlayers, privatePlayerView, publicMatchView, publicPlayerFields, scoreOf, submitPrompt, type MatchState, type RulesContext } from "./index";

function random(seed = 31): () => number {
  return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
}
function context(seed = 31): RulesContext { return { now: 1000, random: random(seed), settings: { ...DEFAULT_SETTINGS } }; }
const seats = (count: number) => Array.from({ length: count }, (_, index) => ({ id: `p${index + 1}`, number: index + 1, name: `玩家${index + 1}` }));
function matchOf(count = 4, ctx = context()): MatchState { return createMatch("test", seats(count), ctx); }
function submit(match: MatchState, ctx: RulesContext, id: string, options: string[] = []): void {
  const prompt = legalPrompt(match, id)!;
  expect(prompt, `missing prompt for ${id}`).toBeTruthy();
  submitPrompt(match, id, { type: prompt.command, promptId: prompt.id, optionIds: options }, ctx);
  assertMatchInvariants(match);
}

function scenario(ctx: RulesContext, stage: number, hands: Record<string, CardId[]>, options: { count?: number; houses?: House[]; discard?: CardId[]; dead?: string[]; honor?: Record<string, HonorValue[]> } = {}): MatchState {
  const match = matchOf(options.count ?? 4, ctx);
  match.round.packets = {};
  match.round.discard = options.discard ?? [];
  match.round.stageIndex = stage;
  for (const [index, id] of match.order.entries()) {
    const player = match.round.players[id];
    player.hand = hands[id] ?? [];
    player.alive = !(options.dead ?? []).includes(id);
    if (options.houses) player.house = player.initialHouse = { ...options.houses[index] };
    match.players[id].honor = (options.honor?.[id] ?? []).map((value, tokenIndex) => ({ id: `${id}:t${tokenIndex}`, value }));
  }
  const used = [...Object.values(hands).flat(), ...match.round.discard];
  match.round.undealt = CARDS.map((card) => card.id).filter((id) => !used.includes(id));
  match.round.window = { id: "fixture", kind: "commit", eligible: match.order.filter((id) => match.round.players[id].alive), commits: {}, deadlineAt: null };
  assertMatchInvariants(match);
  return match;
}

function commit(match: MatchState, ctx: RulesContext, selected: Record<string, CardId[]> = {}): void {
  expect(match.round.window.kind).toBe("commit");
  for (const id of pendingPlayers(match)) submit(match, ctx, id, selected[id] ?? []);
}

function allMastermind(match: MatchState, ctx: RulesContext, holder?: string): void {
  expect(match.round.window.kind).toBe("mastermind");
  for (const id of pendingPlayers(match)) submit(match, ctx, id, id === holder ? ["mastermind"] : []);
}

const fourHouses: House[] = [{ faction: "lotus", rank: 1 }, { faction: "crane", rank: 1 }, { faction: "lotus", rank: 2 }, { faction: "crane", rank: 2 }];

describe("cards, identity and draft", () => {
  it("has exactly 33 distinct cards and the confirmed house decks", () => {
    expect(new Set(CARDS.map((card) => card.id)).size).toBe(33);
    for (let count = 4; count <= 11; count += 1) {
      const deck = houseDeck(count);
      expect(deck).toHaveLength(count);
      expect(deck.filter((house) => house.faction === "lotus")).toHaveLength(Math.floor(count / 2));
      expect(deck.filter((house) => house.faction === "ronin")).toHaveLength(count % 2);
    }
  });
  it("passes the two unselected cards clockwise only after all first picks", () => {
    const ctx = context();
    const match = matchOf(7, ctx);
    const original = structuredClone(match.round.packets);
    submit(match, ctx, "p1", [original.p1[0]]);
    expect(match.round.packets).toEqual(original);
    expect(privatePlayerView(match, "p2").draftSelected).toBeNull();
    for (const id of match.order.slice(1)) submit(match, ctx, id, [original[id][0]]);
    expect(match.round.packets.p2).toEqual(original.p1.slice(1));
    expect(match.round.packets.p1).toEqual(original.p7.slice(1));
    for (const id of match.order) submit(match, ctx, id, [match.round.packets[id][0]]);
    expect(match.round.discard).toHaveLength(7);
    expect(match.round.undealt).toHaveLength(12);
    expect(match.order.every((id) => match.round.players[id].hand.length === 2)).toBe(true);
  });
  it("rejects another player's prompts, duplicate options and old windows", () => {
    const ctx = context(); const match = matchOf(4, ctx);
    const prompt = legalPrompt(match, "p1")!;
    expect(() => submitPrompt(match, "p2", { type: prompt.command, promptId: prompt.id, optionIds: [prompt.options[0].id] }, ctx)).toThrow();
    expect(() => submitPrompt(match, "p1", { type: prompt.command, promptId: prompt.id, optionIds: [prompt.options[0].id, prompt.options[0].id] }, ctx)).toThrow();
    submit(match, ctx, "p1", [prompt.options[0].id]);
    expect(() => submitPrompt(match, "p1", { type: prompt.command, promptId: prompt.id, optionIds: [prompt.options[0].id] }, ctx)).toThrow();
  });
});

describe("night abilities", () => {
  it("reveals simultaneous cards and resolves two cards and other players by rank", () => {
    const ctx = context();
    const match = scenario(ctx, 0, { p1: ["spy-5", "spy-1"], p2: ["spy-2"], p3: ["spy-3"] });
    commit(match, ctx, { p1: ["spy-5", "spy-1"], p2: ["spy-2"] });
    expect(publicMatchView(match).activeCardId).toBe("spy-1");
    expect(match.round.players.p3.skipped).toEqual(["spy-3"]);
    submit(match, ctx, "p1", ["p3"]);
    expect(publicMatchView(match).activeCardId).toBe("spy-2");
    submit(match, ctx, "p2", ["p1"]);
    expect(publicMatchView(match).activeCardId).toBe("spy-5");
    submit(match, ctx, "p1", ["p2"]);
    expect(match.round.stageIndex).toBe(1);
    expect(privatePlayerView(match, "p1").intelligence).toHaveLength(2);
    expect(privatePlayerView(match, "p3").intelligence).toHaveLength(0);
  });
  it("mystic privately sees a random remaining card and works against an empty hand", () => {
    const ctx = context();
    const match = scenario(ctx, 1, { p1: ["mystic-1", "mystic-3"], p2: ["spy-2", "judge"] });
    commit(match, ctx, { p1: ["mystic-1", "mystic-3"] });
    submit(match, ctx, "p1", ["p2"]);
    expect(match.players.p1.intelligence).toHaveLength(2);
    expect(["spy-2", "judge"]).toContain(match.players.p1.intelligence[1].cardId);
    submit(match, ctx, "p1", ["p3"]);
    expect(match.players.p1.intelligence.at(-1)?.text).toContain("没有未公开");
    expect(privatePlayerView(match, "p4").intelligence).toEqual([]);
    expect(JSON.stringify(publicMatchView(match))).not.toContain("秘术师查验 玩家2 的未公开牌");
  });
  it("keeps private evidence and per-player history counters separate", () => {
    const ctx = context();
    const match = scenario(ctx, 4, { p1: ["shinobi-1"], p2: ["shinobi-2"] }, { houses: fourHouses });
    commit(match, ctx, { p1: ["shinobi-1"], p2: ["shinobi-2"] });
    submit(match, ctx, "p1", ["p3"]);
    expect(privatePlayerView(match, "p1").prompt?.evidence?.[0]).toContain("莲族 2 阶");
    expect(privatePlayerView(match, "p2").prompt).toBeNull();
    expect(JSON.stringify(publicMatchView(match))).not.toContain("莲族 2 阶");
    submit(match, ctx, "p1", ["no"]);
    submit(match, ctx, "p2", ["p1"]);
    expect(privatePlayerView(match, "p2").intelligence[0].id).toBe(1);
    expect(privatePlayerView(match, "p2").prompt?.evidence?.[0]).toContain("莲族 1 阶");
  });
  it("shapeshifter locks selected identities and keeps swap choice private", () => {
    const run = (choice: "yes" | "no") => {
      const ctx = context(); const match = scenario(ctx, 2, { p1: ["shapeshifter"] }, { houses: fourHouses });
      commit(match, ctx, { p1: ["shapeshifter"] });
      submit(match, ctx, "p1", ["p1", "p2"]); submit(match, ctx, "p1", [choice]);
      expect(privatePlayerView(match, "p2").visibleHouse).toBeNull();
      expect(privatePlayerView(match, "p2").initialHouse).toEqual(fourHouses[1]);
      expect(publicPlayerFields(match, "p1").publicHouse).toBeNull();
      return match;
    };
    const swapped = run("yes"); const kept = run("no");
    expect(swapped.round.players.p2.house).toEqual(fourHouses[0]);
    expect(kept.round.players.p2.house).toEqual(fourHouses[1]);
    expect(publicMatchView(swapped)).toEqual(publicMatchView(kept));
    expect(privatePlayerView(swapped, "p2")).toEqual(privatePlayerView(kept, "p2"));
  });
  it("gravedigger immediately resolves an earlier-stage card and then resumes the queue", () => {
    const ctx = context();
    const match = scenario(ctx, 2, { p1: ["gravedigger"], p3: ["troublemaker"] }, { discard: ["spy-2", "shinobi-4"] });
    commit(match, ctx, { p1: ["gravedigger"], p3: ["troublemaker"] });
    submit(match, ctx, "p1", ["spy-2"]); submit(match, ctx, "p1", ["now"]);
    expect(publicMatchView(match).activeCardId).toBe("spy-2");
    submit(match, ctx, "p1", ["p2"]);
    expect(publicMatchView(match).activeCardId).toBe("troublemaker");
    expect(match.round.discard).toEqual(["shinobi-4"]);
    submit(match, ctx, "p3", ["p4"]); submit(match, ctx, "p3", ["yes"]);
    expect(publicPlayerFields(match, "p4").publicHouse).not.toBeNull();
  });
  it("gravedigger may retain a later trickster and choose it on its numerical turn", () => {
    const ctx = context(); const match = scenario(ctx, 2, { p1: ["gravedigger"], p2: ["troublemaker"] }, { discard: ["judge", "spy-1"] });
    commit(match, ctx, { p1: ["gravedigger"], p2: ["troublemaker"] });
    submit(match, ctx, "p1", ["judge"]); submit(match, ctx, "p1", ["keep"]);
    submit(match, ctx, "p2", ["p4"]); submit(match, ctx, "p2", ["no"]);
    expect(publicMatchView(match).activeCardId).toBeUndefined();
    expect(legalPrompt(match, "p1")?.cardId).toBe("judge");
    submit(match, ctx, "p1", ["yes"]); submit(match, ctx, "p1", ["p4"]);
    expect(match.round.players.p4.alive).toBe(false);
  });
  it("gravedigger retains special cards and future normal cards until their own trigger", () => {
    for (const acquired of ["mirror-monk", "shinobi-3"]) {
      const ctx = context(); const match = scenario(ctx, 2, { p1: ["gravedigger"] }, { discard: [acquired, "spy-4"] });
      commit(match, ctx, { p1: ["gravedigger"] }); submit(match, ctx, "p1", [acquired]);
      if (acquired === "shinobi-3") submit(match, ctx, "p1", ["keep"]);
      expect(match.round.players.p1.hand).toContain(acquired);
      expect(match.round.players.p1.revealed).not.toContain(acquired);
      commit(match, ctx);
      if (acquired === "shinobi-3") expect(legalPrompt(match, "p1")?.options.map((option) => option.id)).toContain(acquired);
    }
  });
  it("merchant can view one token and exchange a different hidden token", () => {
    const ctx = context(); const match = scenario(ctx, 2, { p1: ["spirit-merchant"] }, { honor: { p1: [2], p2: [3, 4] } });
    commit(match, ctx, { p1: ["spirit-merchant"] });
    submit(match, ctx, "p1", ["p2"]); submit(match, ctx, "p1", ["token"]);
    expect(legalPrompt(match, "p1")?.options.every((option) => option.tokenValue === undefined)).toBe(true);
    submit(match, ctx, "p1", ["p2:t0"]); submit(match, ctx, "p1", ["yes"]);
    submit(match, ctx, "p1", ["p1:t0"]);
    expect(legalPrompt(match, "p1")?.options.find((option) => option.id === "p2:t1")?.tokenValue).toBeUndefined();
    submit(match, ctx, "p1", ["p2:t1"]);
    expect(match.players.p1.honor.map((token) => token.value)).toEqual([4]);
    expect(match.players.p2.honor.map((token) => token.value)).toEqual([3, 2]);
  });
  it("thief compares token counts and does not win until all round awards", () => {
    const ctx = context(); const match = scenario(ctx, 2, { p1: ["thief"] }, { honor: { p1: [4, 4], p2: [2, 2, 2], p3: [4, 4] } });
    commit(match, ctx, { p1: ["thief"] });
    expect(publicPlayerFields(match, "p1").publicHouse).not.toBeNull();
    expect(legalPrompt(match, "p1")?.options.map((option) => option.id)).toEqual(["p2"]);
    submit(match, ctx, "p1", ["p2"]); submit(match, ctx, "p1", ["p2:t0"]);
    expect(scoreOf(match.players.p1)).toBe(10);
    expect(match.finished).toBe(false);
  });
  it("judge kills directly without reaction and low-number attacks suppress dead queued actions", () => {
    const ctx = context(); const judge = scenario(ctx, 2, { p1: ["judge"], p2: ["mirror-monk", "martyr"] });
    commit(judge, ctx, { p1: ["judge"] }); submit(judge, ctx, "p1", ["p2"]);
    expect(judge.round.players.p2.alive).toBe(false); expect(judge.players.p2.honor).toEqual([]);
    expect(judge.round.window.kind).toBe("commit");
    const blind = scenario(ctx, 3, { p1: ["blind-assassin-1"], p2: ["blind-assassin-6"] });
    commit(blind, ctx, { p1: ["blind-assassin-1"], p2: ["blind-assassin-6"] });
    submit(blind, ctx, "p1", ["p2"]); expect(blind.round.window.kind).toBe("reaction");
    submit(blind, ctx, "p2"); expect(blind.round.stageIndex).toBe(4);
    expect(blind.round.players.p2.alive).toBe(false);
  });
  it("shinobi can decline after a private look and both reactions resolve on one attack", () => {
    const ctx = context(); const match = scenario(ctx, 4, { p1: ["shinobi-1", "shinobi-2"], p2: ["mirror-monk", "martyr"] });
    commit(match, ctx, { p1: ["shinobi-1", "shinobi-2"] });
    submit(match, ctx, "p1", ["p3"]); submit(match, ctx, "p1", ["no"]);
    expect(match.round.players.p3.alive).toBe(true);
    submit(match, ctx, "p1", ["p2"]); submit(match, ctx, "p1", ["yes"]);
    submit(match, ctx, "p2", ["mirror-monk", "martyr"]);
    expect(match.players.p2.honor).toHaveLength(1);
    expect(match.round.players.p2.alive).toBe(true);
    expect(match.round.players.p1.alive).toBe(false);
    expect(match.round.window.kind).toBe("mastermind");
  });
  it("martyr alone gains honor and still dies", () => {
    const ctx = context(); const match = scenario(ctx, 3, { p1: ["blind-assassin-1"], p2: ["martyr"] });
    commit(match, ctx, { p1: ["blind-assassin-1"] }); submit(match, ctx, "p1", ["p2"]); submit(match, ctx, "p2", ["martyr"]);
    expect(match.round.players.p2.alive).toBe(false); expect(match.players.p2.honor).toHaveLength(1);
  });
});

describe("settlement, timers and complete matches", () => {
  it("compares all surviving ranks, including a longer tied prefix", () => {
    expect(compareRanks([1], [2, 3, 4])).toBe("lotus");
    expect(compareRanks([2, 4], [2, 3])).toBe("crane");
    expect(compareRanks([2], [2, 4])).toBe("crane");
    expect(compareRanks([2], [2])).toBe("tie");
    expect(compareRanks([], [])).toBe("tie");
  });
  it("awards dead winning members and a separate surviving ronin", () => {
    const ctx = context(); const match = scenario(ctx, 4, {}, { count: 5, houses: [...fourHouses, { faction: "ronin", rank: null }], dead: ["p2", "p3"] });
    commit(match, ctx); allMastermind(match, ctx);
    expect(match.round.summary?.outcome).toBe("lotus");
    expect(match.round.summary?.awards.map((award) => award.playerId)).toEqual(["p1", "p3", "p5"]);
    expect(publicPlayerFields(match, "p3").publicHouse).toBeNull();
  });
  it("handles the ronin mastermind override, tie and reserve replenishment", () => {
    const ctx = context(); const houses: House[] = [...fourHouses, { faction: "ronin", rank: null }];
    const ronin = scenario(ctx, 4, { p5: ["mastermind"] }, { count: 5, houses });
    commit(ronin, ctx); allMastermind(ronin, ctx, "p5");
    expect(ronin.round.summary?.outcome).toBe("ronin"); expect(ronin.round.summary?.awards.map((award) => award.playerId)).toEqual(["p5"]);
    const tied = scenario(ctx, 4, {}, { count: 5, houses }); tied.bag = [4]; tied.reserve = [2];
    commit(tied, ctx); allMastermind(tied, ctx);
    expect(tied.round.summary?.outcome).toBe("tie"); expect(tied.round.summary?.awards).toHaveLength(5);
    assertMatchInvariants(tied);
  });
  it("mastermind can change a house result and highest tied claimants share victory", () => {
    const ctx = context(); const match = scenario(ctx, 4, { p4: ["mastermind"] }, { houses: fourHouses, dead: ["p2"], honor: { p2: [4, 4], p4: [4, 4] } });
    match.bag = [3, 3]; commit(match, ctx); allMastermind(match, ctx, "p4");
    expect(match.round.summary?.outcome).toBe("crane");
    expect(match.round.summary?.claimants).toEqual([{ playerId: "p2", score: 11, values: [4, 4, 3] }, { playerId: "p4", score: 11, values: [4, 4, 3] }]);
    expect(match.round.summary?.winners).toEqual(["p2", "p4"]); expect(match.finished).toBe(true);
  });
  it("uses timeout defaults for a whole draft and independent offline slots", () => {
    const ctx = context(); const match = matchOf(4, ctx);
    ctx.now += 46000;
    expect(applyTimeouts(match, ctx)).toBe(4);
    expect(publicMatchView(match).draftStep).toBe(2);
    expect(applyTimeouts(match, ctx, (id) => id === "p1")).toBe(1);
    expect(pendingPlayers(match)).toEqual(["p2", "p3", "p4"]);
  });
  for (const count of [4, 5, 7, 11]) {
    it(`simulates complete ${count}-player matches with invariant checks`, () => {
      for (let seed = 1; seed <= 6; seed += 1) {
        const ctx = context(seed); const match = matchOf(count, ctx);
        for (let step = 0; step < 5000 && !match.finished; step += 1) {
          const id = pendingPlayers(match)[0]; const prompt = legalPrompt(match, id)!;
          expect(prompt).toBeTruthy();
          let options: string[];
          if (prompt.kind === "commit" || prompt.kind === "reaction") options = prompt.options.map((option) => option.id);
          else if (prompt.kind === "choice") options = [prompt.options.find((option) => option.id === "yes" || option.id === "now" || option.id === "token")?.id ?? prompt.options[0].id];
          else options = prompt.options.slice(0, Math.min(prompt.max, Math.max(prompt.min, 1))).map((option) => option.id);
          submit(match, ctx, id, options);
        }
        expect(match.finished, `seed ${seed}`).toBe(true);
        expect(match.round.summary?.winners.length).toBeGreaterThan(0);
      }
    });
  }
});
