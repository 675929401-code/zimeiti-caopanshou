import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { chromium } from "playwright";

function luminance(rgb) {
  const channels = rgb.slice(0, 3).map(value => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

export async function main() {
  const origin="http://127.0.0.1:5000", token=process.env.LOCAL_NAV_ADMIN_TOKEN;
  assert.ok(token);
  const id=(await (await fetch(origin+"/api/version")).json()).sourceVersion;
  const dest=path.join(process.env.CATALOG_STYLE_EVIDENCE || ".codex-evidence/catalog-style",id);
  await mkdir(dest,{recursive:true});
  const browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
  try {
    const context=await browser.newContext({serviceWorkers:"block",viewport:{width:1440,height:900}});
    await context.addCookies([{name:"auth_token",value:token,url:origin,httpOnly:true}]);
    await context.addInitScript(value=>{
      localStorage.setItem("auth_token",value);
      localStorage.setItem("active_view","marketplace");
      sessionStorage.setItem("entered_app","1");
    },token);
    await context.route("**/*",route=>{
      const request=route.request(),url=new URL(request.url());
      if(/^https?:$/.test(url.protocol) && url.origin!==origin) return route.abort();
      return ["GET","OPTIONS","HEAD"].includes(request.method())?route.continue():route.fulfill({status:200,json:{success:true}});
    });
    const page=await context.newPage(),rows=[],errors=[];
    page.on("pageerror",err=>errors.push(err.message));
    await page.goto(origin);
    const first=page.locator("[data-agent-card-id] .agent-card-hover").first();
    await first.waitFor();
    const close=page.getByRole("button",{name:"关闭系统公告",exact:true}).last();
    if(await close.isVisible()) await close.click();
    await page.evaluate(()=>document.fonts.ready);
    for(const width of [1440,1920,2560]){
      await page.setViewportSize({width,height:900});
      for(const theme of ["soft-white","lattice","crystal-aurora"]){
        await page.evaluate(theme=>{
          document.documentElement.dataset.theme=theme;
          document.documentElement.dataset.mode=theme==="soft-white"?"light":"dark";
        },theme);
        await page.mouse.move(0,0);
        await page.waitForTimeout(450);
        const state=await first.evaluate(card=>{
          const shell=card.closest(".marketplace-shell"), grid=card.closest(".marketplace-agent-grid");
          const nav=shell.querySelector('.nav-pill[data-nav-key="marketplace"]');
          const get=(el)=>getComputedStyle(el);
          const measure=el=>{const r=el.getBoundingClientRect();return [r.width,r.height].map(Math.round)};
          const title=card.querySelector("h3"),desc=card.querySelector(".marketplace-agent-description");
          const settings=Object.fromEntries(["--layout-card-height","--layout-grid-template","--layout-card-bg","--layout-description-color","--card","--muted-foreground"].map(key=>[key,get(grid).getPropertyValue(key).trim()]));
          const canvas = document.createElement("canvas");
          canvas.width = canvas.height = 1;
          const ctx = canvas.getContext("2d");
          ctx.fillStyle = get(desc).color;
          ctx.fillRect(0, 0, 1, 1);
          const textRgb = Array.from(ctx.getImageData(0, 0, 1, 1).data);
          return {textRgb,size:measure(card),grid:measure(grid)[0],zoom:get(grid).zoom,tracks:get(grid).gridTemplateColumns,background:get(card).background,opacity:get(card).opacity,title:[get(title).fontFamily,get(title).fontSize,get(title).fontWeight,get(title).lineHeight],desc:[get(desc).fontFamily,get(desc).fontSize,get(desc).fontWeight,get(desc).lineHeight,get(desc).color,get(desc).webkitLineClamp],avatar:measure(card.querySelector(".marketplace-agent-avatar")),nav:{bg:get(nav).backgroundColor,shadow:get(nav).boxShadow,border:get(nav).borderTopWidth},settings,overflow:document.documentElement.scrollWidth>innerWidth};
        });
        const bounds = await first.boundingBox();
        const sample = await page.screenshot({clip: {x: Math.floor(bounds.x + bounds.width - 9), y: Math.floor(bounds.y + bounds.height / 2), width: 1, height: 1}});
        const backgroundRgb = Array.from(await sharp(sample).removeAlpha().raw().toBuffer());
        const lightness = [luminance(backgroundRgb), luminance(state.textRgb)].sort((a,b) => a-b);
        const contrast = (lightness[1] + 0.05) / (lightness[0] + 0.05);
        rows.push({width,theme,...state,contrast});
        if(width===1920) {
          const b=await first.boundingBox();
          await page.screenshot({path:path.join(dest,theme+".png"),clip:{x:Math.max(0,b.x-4),y:Math.max(0,b.y-4),width:Math.ceil(b.width*2+22),height:Math.ceil(b.height*2+25)}});
          if(theme==="soft-white") await page.locator(".primary-nav-rail").first().screenshot({path:path.join(dest,"navigation.png")});
        }
      }
    }
    await writeFile(path.join(dest,"metrics.json"),JSON.stringify({id,rows,errors},null,2));
    assert.deepEqual(errors,[]);
    for (const row of rows) {
      const light = rows.find(item => item.width === row.width && item.theme === "soft-white");
      assert.deepEqual(row.size, light.size, "Card proportions should match across themes");
      assert.deepEqual(row.title, light.title, "Title typography should match across themes");
      assert.deepEqual(row.desc.slice(0,4), light.desc.slice(0,4), "Description typography should match across themes");
      assert.deepEqual(row.nav, {bg:"rgba(0, 0, 0, 0)", shadow:"none", border:"0px"});
      assert.equal(row.overflow, false);
      if (row.theme !== "soft-white") assert.ok(row.contrast >= 4.5, "Dark card descriptions need readable contrast");
    }
    const categories = page.locator(".marketplace-category-bar button[data-agent-category]");
    await categories.nth(2).click();
    assert.equal(await categories.nth(2).getAttribute("aria-pressed"), "true");
    await categories.first().click();
    await first.waitFor();
    const nav = page.locator('.nav-pill[data-nav-key="marketplace"]');
    await page.keyboard.press("Tab");
    await nav.focus();
    assert.ok(await nav.evaluate(el => el.matches(":focus-visible") && getComputedStyle(el).outlineStyle !== "none"));
    console.log(JSON.stringify(rows.map(({width,theme,size,desc,nav})=>[width,theme,size,desc.slice(1),nav.shadow])));
  } finally {await browser.close();}
}
