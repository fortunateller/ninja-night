import assert from "node:assert/strict";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { createGameServer } from "../apps/server/src/server.ts";

const chrome = process.env.NINJA_CHROME || [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
].find(existsSync);
const players = process.argv.slice(2).map(Number);
const sizes = players.length ? players : [4, 5, 7, 11];
const output = "test-results";
mkdirSync(output, { recursive: true });
const errors = [];
const seen = new Set();
const button = (page, name) => page.getByRole("button", { name, exact: true });
const text = (page, selector) => page.locator(selector).innerText();

async function screenshot(page, name) {
  await page.screenshot({ path: join(output, name + ".png"), fullPage: true, animations: "disabled" });
}
async function assertLayout(page, label) {
  const info = await page.evaluate(() => ({
    width: innerWidth, content: document.documentElement.scrollWidth,
    missing: [...document.images].filter(img => img.complete && !img.naturalWidth).map(img => img.src),
  }));
  assert.equal(info.content, info.width, label + " width");
  assert.deepEqual(info.missing, [], label + " artwork");
}

async function participant(browser, url, index, code) {
  const context = await browser.newContext({
    viewport: index === 1 ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    isMobile: index === 1, hasTouch: index === 1,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  page.on("pageerror", error => errors.push(error.message));
  page.on("response", response => {
    if (response.status() >= 400) errors.push(response.status() + " " + response.url());
  });
  await page.goto(url + (code ? "/room/" + code : "/"));
  await page.locator("#name").fill("玩家" + (index + 1));
  if (!code) {
    await screenshot(page, "home");
    await button(page, "规则与图鉴").click();
    await page.locator(".guide .catalog-card").last().waitFor();
    assert.equal(await page.locator(".catalog-card").count(), 13);
    await page.evaluate(() => Promise.all([...document.images].map(image => image.decode())));
    await screenshot(page, "guide");
    await button(page, "返回").click();
  }
  if (index === 2) {
    await page.goto(url);
    await page.locator("#name").fill("玩家" + (index + 1));
    await page.locator("#room-code").fill(code);
  }
  await button(page, code ? "加入" : "创建房间").click();
  await page.locator(".lobby-list .self-row").waitFor();
  return page;
}

async function act(page, state) {
  const options = page.locator(".draft-option, .small-card[aria-pressed], .choices button, button.seat");
  const count = await options.count();
  const title = await text(page, "h1");
  const choice = page.locator(".prompt-buttons .primary");
  if (count) {
    let chosen = 0;
    if (state.window === "draft") {
      const cards = await options.allTextContents();
      const index = cards.findIndex(card => /易形者|掘墓人|秘术师|盲刺客|影忍|密探/.test(card));
      if (index >= 0) chosen = index;
    }
    await options.nth(chosen).click();
    if (state.window === "action" && (await text(page, ".action-center h2")).includes("两名玩家")) {
      await options.nth(1).click();
    }
    if (state.window === "commit" || state.window === "reaction") {
      for (let i = 1; i < count; i++) await options.nth(i).click();
    }
  }
  const label = await choice.innerText();
  seen.add(label);
  await choice.click();
  await page.waitForFunction(prompt => document.querySelector("main")?.dataset.prompt !== prompt, state.prompt);
  assert.equal(await page.locator(".error-banner").count(), 0, title + " " + label);
}

async function play(browser, url, size) {
  const host = await participant(browser, url, 0);
  const code = await text(host, ".room-code");
  const pages = [host];
  try {
    for (let i = 1; i < size; i++) pages.push(await participant(browser, url, i, code));
    const mobile = pages[1];
    await host.waitForFunction(n => document.querySelectorAll(".lobby-list li").length === n, size);
    await button(host, "复制邀请链接").click();
    await host.locator(".room-invite small").filter({ hasText: /已复制|http/ }).waitFor();
    await host.locator("select").selectOption("0");
    await mobile.waitForFunction(() => document.querySelector(".room-setting")?.innerText.includes("不限时"));
    await assertLayout(mobile, "lobby");
    await Promise.all(pages.map(page => button(page, "准备").click()));
    await button(host, "开始游戏").click();
    await Promise.all(pages.map(page => page.locator(".draft-option").first().waitFor()));
    const firstHands = await Promise.all(pages.map(page => page.locator(".draft-option").allTextContents()));
    assert.equal(new Set(firstHands.flat()).size, size * 3);
    const identities = await Promise.all(pages.map(page => text(page, ".mini-house")));
    assert.equal(new Set(identities).size, size);
    await assertLayout(mobile, "draft");
    if (size === 4) {
      await screenshot(mobile, "draft-mobile");
      await screenshot(host, "draft");
    }
    await mobile.reload();
    await mobile.locator(".draft-option").first().waitFor();
    assert.deepEqual(await mobile.locator(".draft-option").allTextContents(), firstHands[1]);
    assert.equal(await text(mobile, ".mini-house"), identities[1]);
    if (size === 4) {
      await mobile.locator(".chat-form input").fill("月下见面");
      await button(mobile, "发送").click();
      await host.locator(".chat-list").getByText("月下见面").waitFor();
    }
    let steps = 0;
    let round = 1;
    const captures = new Set();
    while (++steps < 280) {
      const states = await Promise.all(pages.map(page => page.locator("main").evaluate(el => ({ ...el.dataset }))));
      const newest = Math.max(...states.map(s => Number(s.version)));
      await Promise.all(pages.map(page => page.waitForFunction(v => Number(document.querySelector("main")?.dataset.version) >= v, newest)));
      const state = states.find(s => Number(s.version) === newest);
      if (state.window === "finished") break;
      const pending = await Promise.all(pages.map(page => page.locator("main").evaluate(el => ({ ...el.dataset }))));
      const active = pending.filter(s => s.prompt);
      assert.ok(active.length, "No active prompts at " + state.window);
      if (!captures.has(state.window)) {
        captures.add(state.window);
        await assertLayout(host, state.window);
        await assertLayout(mobile, state.window);
        if (state.window === "commit") {
          await screenshot(host, "table-" + size);
          await screenshot(mobile, "table-mobile-" + size);
          for (const width of [1440, 1024, 768, 1440]) {
            await host.setViewportSize({ width, height: 900 });
            await assertLayout(host, "table " + width);
            const overlap = await host.locator(".seat").evaluateAll(elements => {
              const bounds = elements.map(el => el.getBoundingClientRect());
              return bounds.some((a, i) => bounds.slice(i+1).some(b => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top));
            });
            assert.equal(overlap, false, "overlapping seats at " + width);
          }
        }
        if (state.window === "settlement") await screenshot(host, "settlement-" + size);
        if (state.window === "action" || state.window === "reaction") {
          const actor = pages[pending.findIndex(s => s.prompt)];
          await screenshot(actor, state.window + "-" + size);
        }
      }
      if (state.window === "settlement") round++;
      await Promise.all(pages.map((page, index) => pending[index].prompt ? act(page, pending[index]) : null));
    }
    assert.ok(steps < 280, "game did not finish");
    await Promise.all(pages.map(page => page.locator(".claim").first().waitFor()));
    const winner = await text(host, ".result-banner h1");
    assert.match(winner, /获胜/);
    for (const page of pages) assert.equal(await text(page, ".result-banner h1"), winner);
    await screenshot(host, "finished-" + size);
    await button(host, "返回房间再来一局").click();
    await Promise.all(pages.map(page => page.locator(".lobby-list .self-row").waitFor()));
    console.log(`${size} 人 · ${round} 夜 · ${steps - 1} 个操作窗口 · ${winner} · 刷新及再开局通过`);
  } catch (error) {
    await Promise.all(pages.map((page, i) => screenshot(page, "failed-" + size + "-" + i)));
    throw error;
  } finally {
    await Promise.all(pages.map(page => page.context().close()));
  }
}

let seed = 193;
const random = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};
const server = process.env.NINJA_E2E_URL ? null : await createGameServer({ database: ":memory:", rooms: { random } });
let browser;
try {
  const url = process.env.NINJA_E2E_URL ?? await server.app.listen({ host: "127.0.0.1", port: 0 });
  browser = await chromium.launch({ executablePath: chrome, headless: true, chromiumSandbox: true });
  for (const size of sizes) await play(browser, url, size);
  assert.deepEqual(errors, []);
  console.log("已验证操作 " + [...seen].join("、"));
} finally {
  await browser?.close();
  await server?.close();
}
