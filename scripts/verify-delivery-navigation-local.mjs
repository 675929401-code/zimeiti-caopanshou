import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { chromium } from 'playwright';

export async function main() {
  const origin = process.env.LOCAL_NAV_ORIGIN;
  assert.equal(origin, 'http://127.0.0.1:5000');
  const token = process.env.LOCAL_NAV_ADMIN_TOKEN;
  const user = JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY || '{}').user;
  assert.ok(token && user?.role === 'admin');
  const body = await fs.readFile('src/app/admin/page.tsx', 'utf8');
  const nav = body.slice(body.indexOf('const ADMIN_PRIMARY_NAVIGATION:'), body.indexOf('const ADMIN_TABS_BY_KEY'));
  const modules = Array.from(nav.matchAll(/root: "([^"]+)", title: "([^"]+)", tabs: (\[[^\]]+\])/gu),
    ([, root, title, tabs]) => ({ root, title, tabs: JSON.parse(tabs) }));
  assert.equal(modules.length, 14);
  assert.equal(new Set(modules.flatMap(m => m.tabs)).size, 26);
  const version = await (await fetch(origin + '/api/version')).json();
  assert.equal(version.buildId, (await fs.readFile('.next/BUILD_ID', 'utf8')).trim());
  const browser = await chromium.launch({ channel:'chrome', headless:true });
  const outcomes = [], errors = [], denied = new Set(), stopped = new Set();
  try {
    const context = await browser.newContext({ viewport:{width:1440,height:900}, locale:'zh-CN', serviceWorkers:'block' });
    await context.route('**/*', route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== origin || /\/(?:manju|youcai|cloud-computer|deploy)(?:[/-]|$)/u.test(url.pathname)) return route.abort();
      if (!['GET','HEAD'].includes(req.method())) {
        stopped.add(req.method() + ' ' + url.pathname);
        return route.abort();
      }
      // The page guard runs before browser storage can be read.
      if (url.pathname === '/admin') return route.continue({headers:{...req.headers(),authorization:'Bearer '+token}});
      return route.continue();
    });
    await context.addInitScript(({token,user}) => {
      localStorage.setItem('auth_token', token);
      localStorage.setItem('auth_user', JSON.stringify(user));
      sessionStorage.setItem('entered_app','1');
    }, {token,user});
    const page = await context.newPage();
    page.setDefaultTimeout(6500);
    page.on('pageerror', e => errors.push(e.name));
    page.on('response', r => {if (r.status() >= 400) denied.add(new URL(r.url()).pathname + ' ' + r.status())});
    for (const mod of modules) {
      for (const tab of mod.tabs) {
        const row = { root:mod.root, title:mod.title, tab, loaded:false };
        const url = origin + '/admin?tab=' + tab + (tab === 'workspace-models' ? '&project=commerce' : '');
        try {
          const res = await page.goto(url,{waitUntil:'domcontentloaded',timeout:30000});
          const root = page.getByTestId('admin-primary-nav-' + mod.root);
          await root.waitFor();
          await page.locator('[data-testid="admin-primary-nav-' + mod.root + '"][aria-current="page"]').waitFor();
          if (mod.tabs.length>1) await page.locator('[data-testid="admin-subnav-' + tab + '"][aria-current="page"]').waitFor();
          await page.waitForTimeout(620);
          row.status = res.status();
          row.pathMatched = new URL(page.url()).searchParams.get('tab') === tab;
          row.gated = await page.getByTestId('admin-billing-password-gate').isVisible();
          row.overflow = await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
          row.loaded = row.pathMatched && row.status === 200 && !await page.getByTestId('admin-access-empty').isVisible();
          if (mod.tabs.length>1) {
            const next = mod.tabs[(mod.tabs.indexOf(tab)+1)%mod.tabs.length];
            await page.getByTestId('admin-subnav-' + next).click();
            await page.waitForURL(u=>u.searchParams.get('tab')===next);
            await page.locator('[data-testid="admin-subnav-' + next + '"][aria-current="page"]').waitFor();
            await page.locator('[data-testid="admin-page-content"][data-admin-page="' + next + '"]').waitFor();
            row.switchMatched = await page.getByTestId('admin-subnav-' + next).getAttribute('aria-current') === 'page';
          }
        } catch(e) {
          row.error = e.name;
          row.path = new URL(page.url()).pathname;
          row.active = await page.getByTestId('admin-page-content').getAttribute('data-admin-page',{timeout:800}).catch(()=>null);
        }
        outcomes.push(row);
        console.log(JSON.stringify(row));
        if (row.error && row.path !== '/admin') throw Error('ADMIN_SESSION_NOT_ACCEPTED');
      }
    }
    console.log(JSON.stringify({ build:version.buildId, checked:outcomes.length, loaded:outcomes.filter(x=>x.loaded).length,
      errors, denied:[...denied], stopped:[...stopped], gates:outcomes.filter(x=>x.gated).map(x=>x.tab) }));
    assert.ok(!errors.length && outcomes.every(x=>x.loaded && !x.error && x.switchMatched!==false), 'ADMIN_NAVIGATION_REVIEW_REQUIRED');
  } finally { await browser.close(); }
}
