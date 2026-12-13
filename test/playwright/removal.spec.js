/**
 * A component's removal — in the built SDK (dist/sdk.min.js): disconnectedCallback is not called when its element gives
 * its place to its markup (its first render), is called once when its markup leaves the page, not when it is
 * re-rendered or a kept child is moved, through its class chain; and a removed component lets go of its stores, its
 * registry entry, and renders no more.
 */
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const SDK = readFileSync(join(__dirname, '../../atom-websdk/dist/sdk.min.js'), 'utf8');

const PAGE = `<!doctype html><html><head><meta charset="utf-8">
<script>const MUFFIN_CONFIG = { LOGGING_LEVEL: "IMP", POST_OFFICE_WORKER_URL: "", INTROSPECT: false, DB_NAME: "t", DB_VERSION: "0.1", DEBUG_SCOPE: {} };</script>
<script>${SDK}</script>
<script>
  window.log = [];
  window.store = Muffin.createStore('removal-test', { n: 0 });
  class LeafCmp extends Muffin.DOMComponent {
    static domElName = 'leaf-cmp';
    stores = { s: window.store };
    constructor() { super(); this.uiVars.k = 0; window.leaf = this; }
    static markupFunc(_d, uid, uiVars, _r, _c, stores) { return '<div class="leaf">' + uiVars.k + ':' + stores.s.n + '</div>'; }
    postRender() { log.push('render ' + this.uiVars.k); }
    disconnectedCallback() { log.push('leaf gone'); super.disconnectedCallback(); }
  }
  LeafCmp.compose();
  class BaseCmp extends Muffin.DOMComponent {
    static domElName = 'base-cmp';
    static markupFunc() { return '<div class="base">base</div>'; }
    disconnectedCallback() { log.push('base teardown'); super.disconnectedCallback(); }
  }
  BaseCmp.compose();
  class SubCmp extends BaseCmp {
    static domElName = 'sub-cmp';
    static markupFunc() { return '<div class="sub">sub</div>'; }
    disconnectedCallback() { log.push('sub teardown'); super.disconnectedCallback(); }
  }
  SubCmp.compose();
</script></head><body><div id="host"></div></body></html>`;

const tick = (page) => page.evaluate(() => new Promise((r) => setTimeout(r, 30)));

test.beforeEach(async ({ page }) => { await page.setContent(PAGE); });

test('its first render is not a removal; its removal calls disconnectedCallback once', async ({ page }) => {
    await page.evaluate(() => { document.getElementById('host').innerHTML = '<leaf-cmp></leaf-cmp>'; });
    await tick(page);
    expect(await page.locator('.leaf').count()).toBe(1);
    expect(await page.evaluate(() => log.filter((l) => l === 'leaf gone'))).toEqual([]);
    await page.evaluate(() => document.querySelector('.leaf').remove());
    await tick(page);
    expect(await page.evaluate(() => log.filter((l) => l === 'leaf gone'))).toEqual(['leaf gone']);
    // its own parent removed later: nothing more
    await page.evaluate(() => { document.getElementById('host').remove(); });
    await tick(page);
    expect(await page.evaluate(() => log.filter((l) => l === 'leaf gone').length)).toBe(1);
});

test('re-rendered, or moved within the page, it is not removed', async ({ page }) => {
    await page.evaluate(() => { document.getElementById('host').innerHTML = '<leaf-cmp></leaf-cmp>'; });
    await tick(page);
    await page.evaluate(() => { leaf.uiVars.k = 1; });                                      // a re-render
    await tick(page);
    await page.evaluate(() => { const el = document.querySelector('.leaf'); document.body.append(el); });   // moved
    await tick(page);
    expect(await page.locator('.leaf').innerText()).toBe('1:0');
    expect(await page.evaluate(() => log.includes('leaf gone'))).toBe(false);
});

test('removed, it lets go: no store renders it, no registry finds it, it renders no more', async ({ page }) => {
    await page.evaluate(() => { document.getElementById('host').innerHTML = '<leaf-cmp></leaf-cmp>'; });
    await tick(page);
    const uid = await page.evaluate(() => leaf.uid);
    await page.evaluate(() => document.querySelector('.leaf').remove());
    await tick(page);
    const before = await page.evaluate(() => log.filter((l) => l.startsWith('render')).length);
    await page.evaluate(() => { store.set({ n: 5 }); leaf.uiVars.k = 9; leaf.render(); });
    await tick(page);
    expect(await page.evaluate(() => log.filter((l) => l.startsWith('render')).length)).toBe(before);
    expect(await page.evaluate((u) => !!Muffin.DOMComponentRegistry?.findInstance?.(u), uid)).toBe(false);
});

test('a subclass removed: its teardown and its base class\'s, each once', async ({ page }) => {
    await page.evaluate(() => { document.getElementById('host').innerHTML = '<sub-cmp></sub-cmp>'; });
    await tick(page);
    await page.evaluate(() => document.querySelector('.sub').remove());
    await tick(page);
    expect(await page.evaluate(() => log)).toEqual(['sub teardown', 'base teardown']);
});
