export type Faction = "lotus" | "crane" | "ronin";
export type House = { faction: Faction; rank: number | null };
export const FACTION_NAMES: Record<Faction, string> = { lotus: "莲族", crane: "鹤族", ronin: "浪人" };

export function houseLabel(house: House): string {
  return house.rank === null ? FACTION_NAMES[house.faction] : `${FACTION_NAMES[house.faction]} ${house.rank} 阶`;
}

export const NIGHT_STAGES = ["spy", "mystic", "trickster", "blind-assassin", "shinobi"] as const;
export type NightStage = (typeof NIGHT_STAGES)[number];
export const STAGE_NAMES: Record<NightStage, string> = {
  spy: "密探", mystic: "秘术师", trickster: "诡术师", "blind-assassin": "盲刺客", shinobi: "影忍",
};

export type CardRole = "spy" | "mystic" | "shapeshifter" | "gravedigger" | "troublemaker" | "spirit-merchant" | "thief" | "judge" | "blind-assassin" | "shinobi" | "mirror-monk" | "martyr" | "mastermind";
export type CardId = string;
export interface CardDefinition {
  id: CardId;
  role: CardRole;
  stage: NightStage | "reaction" | "reveal";
  rank: number | null;
  name: string;
  english: string;
  description: string;
  art: string;
}

const numberedRoles: Omit<CardDefinition, "id" | "rank">[] = [
  { role: "spy", stage: "spy", name: "密探", english: "Spy", description: "私下查看另一名玩家的当前阵营牌。", art: "spy.webp" },
  { role: "mystic", stage: "mystic", name: "秘术师", english: "Mystic", description: "查看另一名玩家的当前阵营牌及随机一张未公开忍者牌。没有手牌时仅查看身份。", art: "mystic.webp" },
  { role: "blind-assassin", stage: "blind-assassin", name: "盲刺客", english: "Blind Assassin", description: "指定另一名存活玩家并尝试击杀，可触发其反应牌。", art: "assassin.webp" },
  { role: "shinobi", stage: "shinobi", name: "影忍", english: "Shinobi", description: "查看另一名存活玩家的当前阵营牌，再决定是否尝试击杀。", art: "shinobi.webp" },
];

const tricksters: Omit<CardDefinition, "id" | "rank" | "stage">[] = [
  { role: "shapeshifter", name: "易形者", english: "Shapeshifter", description: "私下查看两名不同玩家的阵营牌，可秘密交换。被选中的玩家不能再自由查看当前身份。", art: "shapeshifter.webp" },
  { role: "gravedigger", name: "掘墓人", english: "Gravedigger", description: "随机私览两张轮选弃牌并取一张。可立刻打出普通牌，或留待对应的合法行动时机。", art: "gravedigger.webp" },
  { role: "troublemaker", name: "挑拨者", english: "Troublemaker", description: "查看另一人的当前阵营牌，可选择向全桌公开。", art: "troublemaker.webp" },
  { role: "spirit-merchant", name: "灵商", english: "Spirit Merchant", description: "查看另一人的阵营牌或一枚荣誉标记点数。可与对方交换各自任意一枚荣誉标记。", art: "spirit-merchant.webp" },
  { role: "thief", name: "窃贼", english: "Thief", description: "公开自己的当前阵营牌，可从拥有比自己更多荣誉标记的玩家处取走一枚标记。", art: "thief.webp" },
  { role: "judge", name: "裁决者", english: "Judge", description: "公开自己的当前阵营牌并击杀另一名存活玩家。该击杀无法以镜僧或殉道者反应。", art: "judge.webp" },
];

const specials: CardDefinition[] = [
  { id: "mirror-monk", role: "mirror-monk", stage: "reaction", rank: null, name: "镜僧", english: "Mirror Monk", description: "被盲刺客或影忍选择击杀时，可反杀攻击者，自己存活。", art: "mirror-monk.webp" },
  { id: "martyr", role: "martyr", stage: "reaction", rank: null, name: "殉道者", english: "Martyr", description: "被盲刺客或影忍选择击杀时，可获得一枚随机荣誉标记。该次击杀仍然生效。", art: "martyr.webp" },
  { id: "mastermind", role: "mastermind", stage: "reveal", rank: null, name: "策士", english: "Mastermind", description: "夜间结束仍存活时，可亮出并令当前所属阵营胜出。浪人策士使两族均不得分。", art: "mastermind.webp" },
];

export const CARDS: CardDefinition[] = [
  ...numberedRoles.flatMap((role) => Array.from({ length: 6 }, (_, index) => ({ ...role, id: `${role.role}-${index + 1}`, rank: index + 1 }))),
  ...tricksters.map((role, index): CardDefinition => ({ ...role, id: role.role, stage: "trickster", rank: index + 1 })),
  ...specials,
];

export const CARDS_BY_ID: Record<CardId, CardDefinition> = Object.fromEntries(CARDS.map((card) => [card.id, card]));
export const UNIQUE_ROLES = CARDS.filter((card) => card.stage === "trickster" || card.rank === null || card.rank === 1);

export function cardLabel(id: CardId): string {
  const card = CARDS_BY_ID[id];
  if (!card) return "未知忍者牌";
  return card.rank === null ? card.name : `${card.name} ${String(card.rank).padStart(2, "0")}`;
}
