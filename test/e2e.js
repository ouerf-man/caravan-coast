// Browser test: a desktop host and a phone friend (plus bots) play through setup and several turns via the UI.
// Env: BASE=http://host:port to test a running server (e.g. wrangler dev), MAP, BOTS, LIMIT (ms), SHOTS (dir), DEBUG.
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const PORT = 3140;
const URL = process.env.BASE || `http://localhost:${PORT}`;
const OUT = process.env.SHOTS || '.';
const RES = ['cedar', 'clay', 'wool', 'dates', 'salt'];

(async () => {
  const srv = process.env.BASE ? null : spawn('node', ['server/index.js'], { env: { ...process.env, PORT }, stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 900));
  const browser = await chromium.launch();
  const errors = [];
  const mk = async opts => {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error' && !/fonts\.g/.test(m.text())) errors.push(m.text()); });
    return page;
  };
  const host = await mk({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const friend = await mk({ ...devices['iPhone 13'] });
  await host.goto(URL);
  await host.screenshot({ path: `${OUT}/0-home.png` });
  await host.fill('#name', 'Raed');
  await host.click('[data-do=create]');
  await host.waitForSelector('.code');
  const code = (await host.textContent('.code')).trim();
  await friend.goto(`${URL}/r/${code}`);
  await friend.fill('#name', 'Sami');
  await friend.click('[data-do=join]');
  const seats = () => host.evaluate(() => document.querySelectorAll('.seat:not(.empty)').length);
  await host.waitForFunction(() => document.querySelectorAll('.seat:not(.empty)').length === 2);
  const bots = +(process.env.BOTS || 1);
  for (let i = 0; i < bots; i++) { await host.click('[data-do=addBot]'); await host.waitForFunction(n => document.querySelectorAll('.seat:not(.empty)').length === n, 3 + i); }
  await host.click(`[data-do=set][data-k=mapId][data-v=${process.env.MAP || 'oasis'}]`);
  await host.waitForTimeout(400);
  await host.screenshot({ path: `${OUT}/1-lobby.png`, fullPage: true });
  await friend.screenshot({ path: `${OUT}/1-lobby-phone.png` });
  await host.click('[data-do=start]');
  await host.waitForSelector('#svg .tile');
  await friend.waitForSelector('#svg .tile');
  const pages = [host, friend];

  const step = page => page.evaluate(() => {
    const st = document.querySelector('.status')?.textContent || '';
    const center = el => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
    const pick = sel => { const els = [...document.querySelectorAll(sel)]; return els.length ? els[Math.floor(Math.random() * els.length)] : null; };
    const target = g => g.querySelector('.dash, .hl, circle:last-child') || g;
    if (document.querySelector('[data-do=discard]')) return { kind: 'discard' };
    if (document.querySelector('[data-do=steal]')) return { kind: 'click', sel: '[data-do=steal]' };
    if (document.querySelector('.winner')) return { kind: 'done' };
    const spot = pick('#svg [data-vertex]') || pick('#svg [data-edge]') || pick('#svg [data-hex]');
    if (spot && /Place|Tap a tile|free/.test(st)) return { kind: 'tap', ...center(target(spot)) };
    if (document.querySelector('[data-do=roll]')) return { kind: 'click', sel: '[data-do=roll]' };
    const v = document.querySelector('[data-do=mode][data-m=village]:not([disabled])');
    if (v && !v.classList.contains('on')) return { kind: 'click', sel: '[data-do=mode][data-m=village]' };
    if (v && document.querySelector('#svg [data-vertex]')) return { kind: 'tap', ...center(target(pick('#svg [data-vertex]'))) };
    const t = document.querySelector('[data-do=mode][data-m=trail]:not([disabled])');
    if (t && !t.classList.contains('on') && Math.random() < 0.5) return { kind: 'click', sel: '[data-do=mode][data-m=trail]' };
    if (t && t.classList.contains('on') && document.querySelector('#svg [data-edge]')) return { kind: 'tap', ...center(target(pick('#svg [data-edge]'))) };
    if (document.querySelector('[data-do=respond][data-a=decline]')) return { kind: 'click', sel: '[data-do=respond][data-a=decline]' };
    if (document.querySelector('[data-do=endTurn]')) return { kind: 'click', sel: '[data-do=endTurn]' };
    if (document.querySelector('[data-do=pass]')) return { kind: 'click', sel: '[data-do=pass]' };
    return { kind: 'wait', st };
  });

  const confirmChecked = new Set(); const confirmProblems = [];
  let shot = false, turns = 0, offerDone = false, done = false, rolled = false;
  const t0 = Date.now();
  while (Date.now() - t0 < (+process.env.LIMIT || 120000) && !done && turns < 14) {
    for (const page of pages) {
      const s = await step(page);
      if (process.env.DEBUG) console.log(pages.indexOf(page), JSON.stringify(s));
      if (s.kind === 'done') { done = true; break; }
      if (s.kind === 'click') await page.click(s.sel, { timeout: 2000 }).catch(() => {});
      if (s.kind === 'tap') {
        await page.mouse.click(s.x, s.y);
        // placements need a confirm: the first tap only previews the piece
        const bar = await page.waitForSelector('[data-do=confirmPick]', { timeout: 1500 }).catch(() => null);
        if (!bar) { confirmProblems.push('no confirm bar after tapping a spot'); }
        else {
          if (!confirmChecked.has(page)) {
            confirmChecked.add(page);
            const before = await page.evaluate(() => document.querySelectorAll('#L-dyn > g:not(.ghost) [filter] path').length);
            await page.waitForTimeout(600);
            await page.screenshot({ path: `${OUT}/9-confirm-${pages.indexOf(page)}.png` });
            if (await page.evaluate(() => !document.querySelector('#svg .ghost'))) confirmProblems.push('no preview piece on the board');
            await page.click('[data-do=cancelPick]');
            if (await page.$('[data-do=confirmPick]')) confirmProblems.push('cancel did not close the confirm bar');
            if (await page.$('#svg .ghost')) confirmProblems.push('cancel left the preview piece');
            const after = await page.evaluate(() => document.querySelectorAll('#L-dyn > g:not(.ghost) [filter] path').length);
            if (after !== before) confirmProblems.push('cancel changed the board');
            // tapping the same spot twice also places it
            await page.mouse.click(s.x, s.y); await page.waitForTimeout(150); await page.mouse.click(s.x, s.y);
            await page.waitForTimeout(600);
            if (await page.$('[data-do=confirmPick]')) confirmProblems.push('second tap on the same spot did not place');
            console.log('confirm step: preview, cancel and double-tap checked');
          } else await bar.click().catch(() => {});
        }
      }
      if (s.kind === 'click' && s.sel.includes('roll') && !rolled) {
        rolled = true; await page.waitForTimeout(500);
        await page.screenshot({ path: `${OUT}/2b-roll-anim-${pages.indexOf(page)}.png` });
      }
      if (s.kind === 'discard') {
        for (let i = 0; i < 30; i++) {
          const ok = await page.$('[data-do=discard]:not([disabled])');
          if (ok) { await page.screenshot({ path: `${OUT}/8-discard.png` }); await ok.click(); break; }
          const c = await page.$('.sheet .card:not(.zero)');
          if (c) await c.click({ position: { x: 12, y: 40 } }).catch(() => {});
        }
      }
      if (s.kind === 'click' && s.sel.includes('endTurn')) turns++;
      if (!offerDone && turns >= 2 && await page.$('[data-do=trade]:not([disabled])')) {
        const res = await page.evaluate(() => [...document.querySelectorAll('.dock .card .n')].map(n => +n.textContent));
        const gi = res.findIndex(x => x > 0);
        if (gi >= 0) try {
          await page.waitForTimeout(400);
          await page.click('[data-do=trade]', { timeout: 1500 });
          await page.click(`.sheet [data-f=give][data-k=${RES[gi]}]`, { position: { x: 12, y: 40 } });
          await page.click(`.sheet [data-f=want][data-k=${RES[(gi + 1) % 5]}]`, { position: { x: 12, y: 40 } });
          await page.screenshot({ path: `${OUT}/4-trade-sheet-${pages.indexOf(page)}.png` });
          await page.click('[data-do=offer]');
          await page.waitForTimeout(1200);
          await page.screenshot({ path: `${OUT}/5-offer-sent-${pages.indexOf(page)}.png` });
          await pages.find(p => p !== page).screenshot({ path: `${OUT}/6-offer-incoming.png` });
          await page.click('[data-do=cancelOffer]', { timeout: 1500 }).catch(() => {});
          offerDone = true;
        } catch (e) { await page.keyboard.press('Escape'); }
      }
      await page.waitForTimeout(100);
    }
    if (!shot && await host.evaluate(() => !/Place|placing/.test(document.querySelector('.status').textContent))) {
      await host.screenshot({ path: `${OUT}/2-after-setup.png` }); await friend.screenshot({ path: `${OUT}/2-after-setup-phone.png` }); shot = true;
    }
  }
  await host.screenshot({ path: `${OUT}/3-midgame-desktop.png` });
  await friend.screenshot({ path: `${OUT}/3-midgame-phone.png` });
  await friend.reload();
  await friend.waitForSelector('#svg .tile', { timeout: 8000 });
  await friend.waitForSelector('.dock .card', { timeout: 8000 });
  console.log('friend back in game after reload: yes');
  if (!(await friend.$('.sheet'))) { await friend.click('[data-do=feed]'); await friend.waitForTimeout(300); await friend.screenshot({ path: `${OUT}/7-log-phone.png` }); }
  const log = await host.$$eval('.side .feed .li', d => d.slice(0, 8).map(x => x.textContent));
  console.log('turns ended by humans:', turns, 'trade tested:', offerDone, '\nrecent log:\n ' + log.join('\n '));
  console.log('page errors:', errors.length ? errors : 'none');
  console.log('confirm problems:', confirmProblems.length ? [...new Set(confirmProblems)] : 'none');
  await browser.close(); srv?.kill();
  process.exit(errors.length || confirmProblems.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
