// Browser test: two phone-sized players + a bot play through setup and several turns via the UI.
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const PORT = 3140, URL = `http://localhost:${PORT}`;
const OUT = process.env.SHOTS || '.';
const RES = ['cedar', 'clay', 'wool', 'dates', 'salt'];

(async () => {
  const srv = spawn('node', ['server/index.js'], { env: { ...process.env, PORT }, stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 800));
  const browser = await chromium.launch();
  const errors = [];
  const mk = async () => {
    const ctx = await browser.newContext({ ...devices['iPhone 13'] });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    return page;
  };
  const host = await mk(), friend = await mk();
  await host.goto(URL);
  await host.fill('#name', 'Raed');
  await host.click('[data-do=create]');
  await host.waitForSelector('.code');
  const code = (await host.textContent('.code')).trim();
  await friend.goto(`${URL}/r/${code}`);
  await friend.fill('#name', 'Sami');
  await friend.click('[data-do=join]');
  await host.waitForFunction(() => document.querySelectorAll('.seat').length === 2);
  const bots = +(process.env.BOTS || 1);
  for (let i = 0; i < bots; i++) await host.click('[data-do=addBot]');
  await host.waitForFunction(n => document.querySelectorAll('.seat').length === n, 2 + bots);
  await host.selectOption('#s-map', process.env.MAP || 'oasis');
  await host.waitForTimeout(300);
  await host.screenshot({ path: `${OUT}/1-lobby.png` });
  await host.click('[data-do=start]');
  await host.waitForSelector('#board');
  await friend.waitForSelector('#board');
  const pages = [host, friend];

  const step = page => page.evaluate(() => {
    const st = document.querySelector('.status')?.textContent || '';
    const center = el => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
    const pick = sel => { const els = [...document.querySelectorAll(sel)]; return els.length ? els[Math.floor(Math.random() * els.length)] : null; };
    if (document.querySelector('[data-do=discard]')) return { kind: 'discard' };
    if (document.querySelector('[data-do=steal]')) return { kind: 'click', sel: '[data-do=steal]' };
    if (document.querySelector('.winner')) return { kind: 'done' };
    const spot = pick('#board [data-vertex]') || pick('#board [data-edge]') || pick('#board [data-hex]');
    if (spot && /Place|Tap a tile|free/.test(st)) return { kind: 'tap', ...center(spot.querySelector('circle:last-child, line:last-child, polygon') || spot) };
    if (document.querySelector('[data-do=roll]')) return { kind: 'click', sel: '[data-do=roll]' };
    const v = document.querySelector('[data-do=mode][data-m=village]:not([disabled])');
    if (v && !v.classList.contains('on')) return { kind: 'click', sel: '[data-do=mode][data-m=village]' };
    if (v && document.querySelector('#board [data-vertex]')) return { kind: 'tap', ...center(pick('#board [data-vertex]').querySelector('circle:last-child')) };
    const t = document.querySelector('[data-do=mode][data-m=trail]:not([disabled])');
    if (t && !t.classList.contains('on') && Math.random() < 0.5) return { kind: 'click', sel: '[data-do=mode][data-m=trail]' };
    if (t && t.classList.contains('on') && document.querySelector('#board [data-edge]')) return { kind: 'tap', ...center(pick('#board [data-edge]').querySelector('line:last-child')) };
    if (document.querySelector('[data-do=respond][data-a=decline]')) return { kind: 'click', sel: '[data-do=respond][data-a=decline]' };
    if (document.querySelector('[data-do=endTurn]')) return { kind: 'click', sel: '[data-do=endTurn]' };
    if (document.querySelector('[data-do=pass]')) return { kind: 'click', sel: '[data-do=pass]' };
    return { kind: 'wait', st };
  });

  let shot = false, turns = 0, offerDone = false, done = false;
  const t0 = Date.now();
  while (Date.now() - t0 < (+process.env.LIMIT || 120000) && !done && turns < 14) {
    for (const page of pages) {
      const s = await step(page);
      if (process.env.DEBUG) console.log(pages.indexOf(page), JSON.stringify(s));
      if (s.kind === 'done') { done = true; break; }
      if (s.kind === 'click') await page.click(s.sel, { timeout: 2000 }).catch(() => {});
      if (s.kind === 'tap') await page.mouse.click(s.x, s.y);
      if (s.kind === 'discard') {
        for (let i = 0; i < 30; i++) {
          const ok = await page.$('[data-do=discard]:not([disabled])');
          if (ok) { await ok.click(); break; }
          const c = await page.$('.sheet .rc:not(.zero)');
          if (c) await c.click({ position: { x: 10, y: 30 } }).catch(() => {});
        }
      }
      if (s.kind === 'click' && s.sel.includes('endTurn')) turns++;
      if (!offerDone && turns >= 2 && await page.$('[data-do=trade]:not([disabled])')) {
        const res = await page.evaluate(() => [...document.querySelectorAll('.hand .n')].map(n => +n.textContent));
        const gi = res.findIndex(x => x > 0);
        if (gi >= 0) try {
          await page.waitForTimeout(400);
          await page.click('[data-do=trade]', { timeout: 1500 });
          await page.click(`.sheet [data-f=give][data-k=${RES[gi]}]`, { position: { x: 10, y: 30 } });
          await page.click(`.sheet [data-f=want][data-k=${RES[(gi + 1) % 5]}]`, { position: { x: 10, y: 30 } });
          await page.screenshot({ path: `${OUT}/4-trade-sheet.png` });
          await page.click('[data-do=offer]');
          await page.waitForTimeout(1200);
          await page.screenshot({ path: `${OUT}/5-offer-banner.png` });
          await pages.find(p => p !== page).screenshot({ path: `${OUT}/6-offer-incoming.png` });
          await page.click('[data-do=cancelOffer]', { timeout: 1500 }).catch(() => {});
          offerDone = true;
        } catch (e) { await page.keyboard.press('Escape'); }
      }
      await page.waitForTimeout(100);
    }
    if (!shot && await host.evaluate(() => !/Place|placing/.test(document.querySelector('.status').textContent))) {
      await host.screenshot({ path: `${OUT}/2-after-setup.png` }); shot = true;
    }
  }
  await host.screenshot({ path: `${OUT}/3-midgame-host.png` });
  await friend.screenshot({ path: `${OUT}/3-midgame-friend.png` });
  await friend.reload();
  await friend.waitForSelector('#board', { timeout: 5000 });
  const me = await friend.textContent('.pchip:has-text("(you)")');
  console.log('friend after reload:', me.trim().slice(0, 40));
  await host.click('[data-do=log]'); await host.waitForTimeout(300);
  await host.screenshot({ path: `${OUT}/7-log.png` });
  const log = await host.$$eval('.log div', d => d.slice(0, 10).map(x => x.textContent));
  console.log('turns ended by humans:', turns, 'trade tested:', offerDone, '\nrecent log:\n ' + log.join('\n '));
  console.log('page errors:', errors.length ? errors : 'none');
  await browser.close(); srv.kill();
  process.exit(errors.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
