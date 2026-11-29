import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

export async function main(args) {
  const origin = process.env.LOCAL_NAV_ORIGIN;
  const baseline = args.includes("--baseline");
  const token = process.env.LOCAL_NAV_ADMIN_TOKEN;
  const identity = JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY);
  const dir = path.join(process.env.TOOLS_LAYOUT_EVIDENCE || ".codex-evidence/tools-layout", baseline ? "before" : "after");
  await mkdir(dir, { recursive: true });
  const browser = await chromium.launch({ headless: true, channel: process.platform === "win32" ? "msedge" : undefined });
  const sample = [
    "清晨六点半，面馆门口的木板刚刚放下。老板先在每张桌子上放一只空碗，然后回到灶台，把第一锅水烧开。",
    "拍摄这条街时，我先把相机架在门外，没有急着推近。画面左边是屋檐滴下的水，右边是从街口走过来的第一个客人。等他掀开帘子，镜头自然就有了下一步。",
    "第二个镜头留给声音。锅里的水开始翻滚，碗底碰到案板，卷帘门从隔壁慢慢升起来。剪辑时让这三种声音先后出现，观众闭上眼睛也能听懂时间的变化。",
    "有人问，这样一间普通的小店有什么好拍？我最想留下的是老板递碗前的那一秒。他会看一眼客人坐在哪里，再把勺柄轻轻转向对方。",
    "太阳越过招牌的时候，第一桌客人已经离开。桌上还留着一圈水印。把结尾停在这里，观众会记得这顿早餐是怎样开始的。",
  ].join("\n\n");
  const transcript = Array.from({length: 12}, () => sample).join("\n\n");
  const measurements = [];
  const errors = [];
  try {
    for (const theme of (baseline ? ["lattice"] : ["lattice", "soft-white", "crystal-aurora"])) {
      const context = await browser.newContext({ viewport: {width: 1440, height: 900}, serviceWorkers: "block" });
      const user = {...identity.user, themePreference: theme, theme_preference: theme};
      await context.addCookies([{name: "auth_token", value: token, url: origin, httpOnly: true}]);
      await context.addInitScript(({token, theme, user}) => {
        localStorage.setItem("auth_token", token);
        localStorage.setItem("auth_user", JSON.stringify(user));
        localStorage.setItem("user_theme_preference", theme);
      }, {token, theme, user});
      await context.route("**/*", route => {
        const req = route.request(), url = new URL(req.url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname === "/api/auth/me") return route.fulfill({json: {...identity, user}});
        if (req.method() === "POST" && url.pathname === "/api/extract") {
          return route.fulfill({json:{success:true,videos:[],texts:[{row:1,col:1,platform:"抖音",success:true,content:transcript}]}});
        }
        if (req.method() === "POST" && url.pathname === "/api/formatter/history") {
          const data = req.postDataJSON();
          return route.fulfill({json:{operation_id:data.operation_id,state:"saved",record:{
            id:data.operation_id,title:"排版样稿",char_count:data.result_text.length,line_count:1,created_at:new Date().toISOString()
          }}});
        }
        if (!["GET", "OPTIONS", "HEAD"].includes(req.method())) return route.fulfill({json: {success:true}});
        return route.continue();
      });
      const page = await context.newPage();
      page.on("pageerror", err => errors.push(err.message));
      await page.goto(origin + "/tools?tab=text");
      await page.getByRole("textbox", {name:"文案分享文本或链接"}).waitFor();
      await page.evaluate(() => document.fonts.ready);
      for (const width of (baseline ? [1440,1920] : [1440,1688,1920,1024,390])) {
        await page.setViewportSize({width, height: width === 1920 ? 1080 : width === 1688 ? 1260 : 900});
        for (const tab of (baseline ? ["text"] : ["text","video","format","segment"])) {
          const field = page.locator('[role="tabpanel"]:visible textarea:visible').first();
          await page.locator("#tool-tab-"+tab).click();
          await field.waitFor();
          await page.evaluate(theme => {
            document.documentElement.dataset.theme = theme;
            document.documentElement.dataset.mode = theme === "soft-white" ? "light" : "dark";
          },theme);
          await page.waitForFunction(([theme,tab]) => document.documentElement.dataset.theme === theme && document.querySelector("#tool-tab-"+tab)?.getAttribute("aria-selected")==="true", [theme,tab]);
          await page.mouse.move(0,0);
          const state = await field.evaluate(input => {
            const box = el => { const {x,y,width,height} = el.getBoundingClientRect(); return {x,y,w:width,h:height}; };
            const layout = input.closest(".toolbox-two-column");
            const frame = input.closest('section[aria-label="短视频效率工具工作区"]');
            const title = [...frame.querySelectorAll(".toolbox-embedded-toolbar:has(> .min-w-0), h2")].find(el=>el.getBoundingClientRect().height>5);
            const heading = title?.tagName === "H2" ? title.parentElement : title;
            return { frame:box(frame), nav:box(frame.querySelector('[role="tablist"]')), heading:box(heading),
              input:box(input), primary:box(layout.querySelector(".toolbox-primary-pane")), result:box(layout.querySelector(".toolbox-result-pane")),
              overflow: document.documentElement.scrollWidth > innerWidth || layout.scrollWidth > layout.clientWidth + 1 };
          });
          measurements.push({theme,width,tab,...state});
          if (width===1440 || (width===390 && theme==="soft-white" && tab==="text")) {
            await page.screenshot({path:path.join(dir,theme+"-"+width+"-"+tab+".png")});
          }
          if (!baseline && width === 1440 && tab === "text") {
            await page.getByRole("region",{name:"短视频效率工具工作区"}).screenshot({path:path.join(dir,theme+"-workbench.png")});
          }
          if (!baseline) {
            assert.equal(state.overflow,false,JSON.stringify({theme,width,tab,...state}));
            assert.ok(state.nav.h < 60 && state.nav.w > state.nav.h * 4);
            if(width >= 1000) {
              assert.ok(Math.abs(state.primary.y - state.result.y) <= 2 && state.result.x >= state.primary.x + state.primary.w - 1, JSON.stringify(state));
              assert.ok(state.heading.h <= 72 && state.frame.w >= width * .94 && state.frame.h >= 900 * .78 && state.input.h >= 340 && state.result.h >= state.frame.h * .6 && state.result.w > state.primary.w, JSON.stringify(state));
            } else {
              assert.ok(state.result.y >= state.primary.y + state.primary.h - 1, JSON.stringify(state));
            }
          }
        }
      }
      if (!baseline) {
        await page.setViewportSize({width:1440,height:900});
        await page.locator("#tool-tab-text").click();
        const field = page.getByRole("textbox",{name:"文案分享文本或链接"});
        const longText = "测试长文本换行和独立滚动。\n".repeat(500);
        const before = await field.boundingBox();
        await field.fill(longText);
        assert.ok(await field.evaluate(el=>el.scrollHeight > el.clientHeight));
        const expanded = await field.boundingBox();
        assert.ok(Math.abs(expanded.height - before.height) <= 1 && expanded.height >= 340, "long input must scroll within a full-height editor");
        await page.locator("#tool-tab-text").press("ArrowRight");
        await page.getByRole("textbox",{name:"视频分享文本或链接"}).waitFor();
        await page.locator("#tool-tab-text").click();
        assert.equal(await field.inputValue(),longText);
        await field.fill("");
        await field.fill("街角观察｜清晨，一家面馆开门前后的声音。 https://example.invalid/morning");
        await page.getByRole("button",{name:"提取文案",exact:true}).click();
        const copy = page.locator(".toolbox-text-result-pane .whitespace-pre-wrap:visible").last();
        await copy.waitFor();
        assert.equal(await copy.innerText(), transcript);
        const reader = page.locator(".toolbox-text-result-pane > .toolbox-results-block:visible");
        const body = await reader.evaluate(el => ({
          visible:el.clientHeight, total:el.scrollHeight,
          lineHeight:parseFloat(getComputedStyle(el.querySelector(".whitespace-pre-wrap")).lineHeight)
        }));
        assert.ok(body.visible >= 450 && body.total > body.visible, JSON.stringify(body));
        measurements.push({theme,tab:"text-result",width:1440,reader:body});
        await page.screenshot({path:path.join(dir,theme+"-reading.png"),animations:"disabled"});
        await reader.evaluate(el=>{el.scrollTop=el.scrollHeight;});
        assert.ok(await reader.evaluate(el=>el.scrollTop+el.clientHeight>=el.scrollHeight-1));
        await page.getByRole("button",{name:"批量与搜索",exact:true}).click();
        await page.getByRole("button",{name:"返回单条",exact:true}).click();
        await page.getByRole("button",{name:"历史记录",exact:true}).click();
        await page.getByRole("button",{name:"返回提取",exact:true}).click();
        await field.waitFor();
        await page.locator("#tool-tab-format").click();
        await page.getByRole("textbox",{name:"原始文案"}).fill(transcript);
        await page.getByRole("button",{name:"开始排版",exact:true}).click();
        const result = page.getByRole("textbox",{name:"排版结果"});
        await result.waitFor();
        assert.ok((await result.inputValue()).length>1000);
        assert.ok((await result.boundingBox()).height >= 340, "long output must have a readable desktop column");
        await page.screenshot({path:path.join(dir,theme+"-populated.png"),animations:"disabled"});
        await page.locator("#tool-tab-segment").click();
        await page.getByRole("textbox",{name:"需要分段的文案"}).fill("清晨我们出发拍摄，沿途记录街景与人群。".repeat(18));
        await page.getByRole("button",{name:"开始分段",exact:true}).click();
        await page.locator('[data-segmenter-result="true"]').waitFor();
      }
      await context.close();
    }
    assert.deepEqual(errors,[]);
  } finally {
    await writeFile(path.join(dir,"geometry.json"), JSON.stringify({measurements,errors},null,2));
    await browser.close();
  }
  console.log("Measured "+measurements.length+" views.");
}
