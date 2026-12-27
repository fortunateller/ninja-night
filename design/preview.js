"use strict";

// Offline interface demonstration. Names, cards and outcomes are example data.
const pages = Array.from(document.querySelectorAll("main > .page"));
const navigation = document.querySelector(".main-nav");

function showPage(name) {
  if (!pages.some((page) => page.id === name)) return;
  for (const page of pages) page.hidden = page.id !== name;
  navigation.querySelectorAll("[data-page]").forEach((button) => {
    if (button.dataset.page === name) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  window.scrollTo(0, 0);
}

document.querySelectorAll("[data-page]").forEach((button) => {
  button.addEventListener("click", () => showPage(button.dataset.page));
});

const requestedPage = window.location.hash.slice(1);
if (requestedPage) showPage(requestedPage);

const lobbyCode = document.getElementById("lobby-code");
document.getElementById("join-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const input = document.getElementById("join-code");
  const feedback = document.getElementById("join-feedback");
  const code = input.value.trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(code)) {
    feedback.textContent = "请输入 6 位字母或数字组成的房间码。";
    input.focus();
    return;
  }
  feedback.textContent = "";
  lobbyCode.textContent = code;
  document.querySelector(".match-room b").textContent = code;
  showPage("lobby");
});

document.getElementById("copy-code").addEventListener("click", async () => {
  const feedback = document.getElementById("copy-feedback");
  try {
    await navigator.clipboard.writeText(lobbyCode.textContent);
    feedback.textContent = "已复制房间码";
  } catch {
    const range = document.createRange();
    range.selectNodeContents(lobbyCode);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
    feedback.textContent = "已选中房间码，可按 Ctrl+C 复制";
  }
});

const readyButton = document.getElementById("ready-button");
readyButton.addEventListener("click", () => {
  const ready = readyButton.getAttribute("aria-pressed") !== "true";
  readyButton.setAttribute("aria-pressed", String(ready));
  readyButton.textContent = ready ? "取消准备" : "准备";
  document.getElementById("ready-count").textContent = ready ? "7 / 7" : "6 / 7";
  const label = document.getElementById("my-ready-status");
  label.className = ready ? "ready" : "not-ready";
  label.textContent = ready ? "已准备" : "未准备";
});

const draftDeals = [
  [
    { name: "密探", rank: 4, art: "spy", note: "查看他人阵营牌。" },
    { name: "秘术师", rank: 3, art: "mystic", note: "查验阵营与一张忍者牌。" },
    { name: "窃贼", rank: 5, art: "trickster", note: "公开身份，可夺取荣誉。" },
  ],
  [
    { name: "影忍", rank: 5, art: "shinobi", note: "查验身份后决定是否击杀。" },
    { name: "盲刺客", rank: 2, art: "assassin", note: "直接尝试击杀其他玩家。" },
  ],
];
const draftOptions = document.getElementById("draft-options");
const commitDraft = document.getElementById("commit-draft");
let draftStep = 0;
let draftSelected = 1;
let keptCards = [];

function draftName(card) {
  return card.name + " " + String(card.rank).padStart(2, "0");
}

function selectDraft(index) {
  if (draftStep >= draftDeals.length) return;
  draftSelected = index;
  draftOptions.querySelectorAll(".draft-option").forEach((option, position) => {
    option.setAttribute("aria-pressed", String(position === index));
  });
  document.getElementById("draft-selection").textContent = "已选择 " + draftName(draftDeals[draftStep][index]);
}

function renderDraft() {
  const complete = draftStep >= draftDeals.length;
  const second = draftStep === 1;
  document.getElementById("draft-title").textContent = complete ? "手牌选定" : second ? "再取一张" : "取一张，传两张";
  document.getElementById("draft-instruction").textContent = complete ? "两张忍者牌已经保留。" : second ? "从收到的两张牌中保留一张，另一张弃入公共弃牌堆。" : "选取一张忍者牌保留，剩余两张交给左边的玩家。";
  document.getElementById("draft-round").textContent = complete ? "轮选结束" : second ? "第二次轮选 / 2" : "第一次轮选 / 2";
  const status = document.querySelector(".draft-status strong");
  status.firstChild.textContent = complete ? "7 / 7 " : second ? "4 / 7 " : "5 / 7 ";
  document.getElementById("draft-deal").hidden = complete;
  document.getElementById("draft-deal-label").textContent = second ? "从上一座收到的 2 张牌" : "你收到的 3 张牌";
  document.getElementById("draft-action").hidden = complete;
  document.getElementById("draft-finished").hidden = !complete;
  document.getElementById("draft-pass-flow").hidden = second || complete;
  document.getElementById("draft-pass-note").textContent = complete ? "2 张忍者牌准备就绪。" : second ? "第二次选择后，将最后一张暗置于弃牌堆。" : "向下一座（01 桥影）传递未保留的牌。";
  draftOptions.hidden = complete;
  draftOptions.replaceChildren();
  if (!complete) {
    draftOptions.classList.toggle("two", second);
    draftDeals[draftStep].forEach((card, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "ninja-card draft-option";
      const picture = document.createElement("div");
      picture.className = "card-picture";
      const image = document.createElement("img");
      image.src = "art/" + card.art + ".webp";
      image.alt = card.name + "剪纸插画";
      const rank = document.createElement("span");
      rank.className = "card-rank";
      rank.textContent = card.rank;
      picture.append(image, rank);
      const text = document.createElement("div");
      text.className = "card-text";
      const title = document.createElement("strong");
      title.textContent = card.name;
      const note = document.createElement("p");
      note.textContent = card.note;
      text.append(title, note);
      button.append(picture, text);
      button.addEventListener("click", () => selectDraft(index));
      draftOptions.append(button);
    });
    const arrow = document.createElement("span");
    arrow.className = "arrow";
    arrow.setAttribute("aria-hidden", "true");
    commitDraft.replaceChildren(second ? "确认保留并弃牌 " : "确认保留并传牌 ", arrow);
    selectDraft(draftSelected);
  }
  const slots = document.querySelectorAll("#kept-slots > div");
  slots.forEach((slot, index) => {
    const card = keptCards[index];
    slot.classList.toggle("filled", Boolean(card));
    if (card) {
      const image = document.createElement("img");
      image.src = "art/" + card.art + ".webp";
      image.alt = "";
      slot.replaceChildren(image, draftName(card));
    } else {
      slot.textContent = index === 0 ? "第一张" : "第二张";
    }
  });
}

commitDraft.addEventListener("click", () => {
  if (draftStep >= draftDeals.length) return;
  keptCards.push(draftDeals[draftStep][draftSelected]);
  draftStep += 1;
  draftSelected = 0;
  renderDraft();
});
document.getElementById("restart-draft").addEventListener("click", () => {
  draftStep = 0;
  draftSelected = 1;
  keptCards = [];
  renderDraft();
});
renderDraft();

const seatDemo = {
  1: { name: "桥影", house: "鹤族 1 阶", factionClass: "crane", card: "裁决者 06" },
  2: { name: "雨笠", house: "鹤族 2 阶", factionClass: "crane", card: "盲刺客 04" },
  3: { name: "井月", house: "莲族 1 阶", factionClass: "lotus", card: "影忍 02" },
  4: { name: "枫匠", house: "鹤族 3 阶", factionClass: "crane", card: "镜僧" },
  5: { name: "鹤鸣", house: "莲族 3 阶", factionClass: "lotus", card: "挑拨者 03" },
  6: { name: "烟岚", house: "浪人", factionClass: "ronin", card: "殉道者" },
};

const seatButtons = Array.from(document.querySelectorAll("button[data-seat]"));
let selectedSeat = 2;
let revealed = false;

function selectSeat(number) {
  if (revealed || !seatDemo[number]) return;
  selectedSeat = number;
  const demo = seatDemo[number];
  const label = String(number).padStart(2, "0") + " 号座";
  seatButtons.forEach((button) => {
    const selected = Number(button.dataset.seat) === selectedSeat;
    button.classList.toggle("selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  document.getElementById("center-target").textContent = `已选择 ${label} · ${demo.name}`;
  const target = document.getElementById("action-target");
  const small = document.createElement("small");
  small.textContent = label;
  target.replaceChildren(demo.name + " ", small);
}

seatButtons.forEach((button) => {
  button.addEventListener("click", () => selectSeat(Number(button.dataset.seat)));
});

const confirmTarget = document.getElementById("confirm-target");
const privateResult = document.getElementById("private-result");
const actionChoice = document.getElementById("action-choice");

confirmTarget.addEventListener("click", () => {
  if (revealed) return;
  revealed = true;
  seatButtons.forEach((button) => { button.disabled = true; });
  const demo = seatDemo[selectedSeat];
  document.getElementById("center-title").textContent = "查验完成";
  document.getElementById("center-copy").textContent = "私密情报已写入你的技能面板";
  document.getElementById("center-target").textContent = "只有你能看到结果";
  document.getElementById("private-target").textContent = demo.name;
  const houseBadge = document.createElement("span");
  houseBadge.className = "intel-badge " + demo.factionClass;
  houseBadge.textContent = demo.house;
  const cardBadge = document.createElement("span");
  cardBadge.className = "intel-badge role";
  cardBadge.textContent = demo.card;
  document.getElementById("intel-result").replaceChildren(houseBadge, cardBadge);
  actionChoice.hidden = true;
  privateResult.hidden = false;
  const event = document.createElement("li");
  event.id = "demo-completed";
  const time = document.createElement("span");
  time.className = "event-time";
  time.textContent = "02:01";
  const content = document.createElement("div");
  const title = document.createElement("strong");
  title.textContent = "07 号座完成探查";
  const summary = document.createElement("p");
  summary.textContent = "探查结果仅对技能使用者可见。";
  content.append(title, summary);
  event.append(time, content);
  document.getElementById("event-list").append(event);
});

document.getElementById("reset-target").addEventListener("click", () => {
  revealed = false;
  document.getElementById("center-title").textContent = "选择一名玩家";
  document.getElementById("center-copy").textContent = "查看其身份和一张忍者牌";
  seatButtons.forEach((button) => { button.disabled = false; });
  privateResult.hidden = true;
  actionChoice.hidden = false;
  document.getElementById("demo-completed")?.remove();
  selectSeat(2);
  confirmTarget.focus();
});

const recordTabs = Array.from(document.querySelectorAll("[data-record]"));
recordTabs.forEach((button) => {
  button.addEventListener("click", () => {
    recordTabs.forEach((tab) => tab.setAttribute("aria-pressed", String(tab === button)));
    document.getElementById("events-pane").hidden = button.dataset.record !== "events";
    document.getElementById("chat-pane").hidden = button.dataset.record !== "chat";
  });
});

document.getElementById("chat-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const input = document.getElementById("chat-input");
  const value = input.value.trim();
  if (!value) return;
  const message = document.createElement("div");
  const author = document.createElement("strong");
  author.textContent = "你";
  const body = document.createElement("p");
  body.textContent = value;
  message.append(author, body);
  const chatList = document.getElementById("chat-list");
  chatList.append(message);
  document.querySelector(".chat-count").textContent = chatList.children.length;
  chatList.scrollTop = chatList.scrollHeight;
  input.value = "";
});
