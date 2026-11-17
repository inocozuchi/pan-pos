// 販売会の予約フォーム（reserve.html）の通しの試験。Firestore・Auth エミュレーターに、本物の firestore.rules を当てて動かす
//
// 実行方法（tests/rules で）:
//   npx firebase emulators:exec --only firestore,auth --project demo-pos --config ../../firebase.json "node reserve.e2e.mjs"
//   SHOT=フォルダ を付けると、画面の写真（明るい・暗い）も保存する
//
// ※ エミュレーターを空にしてから動かすので、ほかの試験（rules・yoyaku・sync）と同時に動かさない
// 確かめること：品を選んで予約できる・番号と数えが進む・残りの数をこえて選べない・1回の上限・
//   次に開いた時に「この端末でのご予約」が出る・受付の前／締め切りの後は予約できない・文字の混入・ページの失敗が出ない
import { createRequire } from 'module';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const SDK = path.join(HERE, 'node_modules', 'firebase') + '/';
const SHOT = process.env.SHOT || '';
const EMU = { host: '127.0.0.1', fs: Number(process.env.FSP || 8085), auth: Number(process.env.AUP || 9099) };
const BASE = `http://${EMU.host}:${EMU.fs}/v1/projects/demo-pos/databases/(default)/documents/`;
const H = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
function val(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(val) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, val(x)])) } };
}
function unval(v) {
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('stringValue' in v) return v.stringValue;
  if ('timestampValue' in v) return Date.parse(v.timestampValue);
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(unval);
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, unval(x)]));
  return v;
}
const docOf = j => j && j.fields ? Object.fromEntries(Object.entries(j.fields).map(([k, x]) => [k, unval(x)])) : null;
async function put(p, obj) {
  const r = await fetch(BASE + p, { method: 'PATCH', headers: H, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(obj).map(([k, x]) => [k, val(x)])) }) });
  if (!r.ok) throw new Error('put ' + p + ' ' + r.status + ' ' + await r.text());
}
async function get(p) { const r = await fetch(BASE + p, { headers: H }); return r.status === 200 ? docOf(await r.json()) : null; }
async function wipe() {
  await fetch(`http://${EMU.host}:${EMU.fs}/emulator/v1/projects/demo-pos/databases/(default)/documents`, { method: 'DELETE' });
  await fetch(`http://${EMU.host}:${EMU.auth}/emulator/v1/projects/demo-pos/accounts`, { method: 'DELETE' });
}
const wait = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (n, c, info) => { console.log(`${c ? 'PASS' : 'FAIL'} ${n}` + (c ? '' : ' ' + JSON.stringify(info))); c ? pass++ : fail++; };

const PID = 'pl' + 'A1b2C3d4E5f6G7h8';
function planObj(over) {
  return Object.assign({
    owners: ['seed-owner'], name: '泰山木の販売会', shop: '泰山木', date: '2026-12-20', start: '12:00', end: '15:00',
    place: '学生会館 1階', org: 'パン研究会', collab: '', comment: '焼きたてをご用意してお待ちしています。',
    on: true, from: Date.now() - 60000, to: Date.now() + 86400000, pickups: ['12:00', '13:00', '14:00'],
    items: [
      { id: 'p1', name: 'あんぱん', price: 180, cap: 3, cat: 'パン' },
      { id: 'p2', name: 'クリームパン', price: 180, cat: 'パン' },
      { id: 'c1', name: '<b>クッキー</b>', price: 250, cat: 'クッキー' }
    ],
    tel: 'opt', memo: true, maxQty: 5, note: 'お支払いは受け取りの時に。', at: Date.now()
  }, over || {});
}

const browser = await chromium.launch(process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME } : {});
async function open(o) {
  o = o || {};
  const ctx = o.ctx || await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SHOT ? 2 : 1, colorScheme: o.dark ? 'dark' : 'light', hasTouch: true, isMobile: true });
  const p = await ctx.newPage();
  p.errs = [];
  p.on('pageerror', e => p.errs.push(e.message));
  p.on('dialog', d => { (p.dialogs = p.dialogs || []).push(d.message()); d.accept().catch(() => {}); });
  await p.route('**/www.gstatic.com/firebasejs/**', r => { const f = r.request().url().split('/').pop(); r.fulfill({ path: SDK + f, contentType: 'application/javascript' }); });
  await p.route('**/data/firebase-config.js', r => r.fulfill({ body: "window.FIREBASE_CONFIG = { apiKey: 'fake-key', authDomain: 'demo-pos.firebaseapp.com', projectId: 'demo-pos', appId: '1:123:web:abc' };", contentType: 'application/javascript' }));
  await p.addInitScript(e => { window.__FB_EMU = e; }, EMU);
  await p.goto('file://' + path.join(ROOT, 'reserve.html') + '?p=' + PID);
  p.ctx = ctx;
  return p;
}
async function shot(p, name) { if (!SHOT) return; fs.mkdirSync(SHOT, { recursive: true }); await wait(300); await p.screenshot({ path: path.join(SHOT, name + '.png'), fullPage: true }); }

for (const dark of [false, true]) {
  const tag = dark ? '暗い' : '明るい';
  await wipe();
  await put('plans/' + PID, planObj());
  const c = await open({ dark });
  await c.waitForSelector('.item', { timeout: 20000 });
  ok(`${tag}：品が出る（3品）`, (await c.$$('.item')).length === 3);
  ok(`${tag}：品の名前の文字が混ざっても、そのまま字で出る`, await c.evaluate(() => !document.querySelector('#main b') && /<b>クッキー<\/b>/.test(document.body.textContent)));
  await shot(c, (dark ? 'd_' : '') + '1items');
  // あんぱん：残り3をこえて選べない
  for (let i = 0; i < 4; i++) await c.click('.item[data-id="p1"] .plus', { force: true }).catch(() => {});
  ok(`${tag}：残りの数をこえて選べない`, await c.textContent('.item[data-id="p1"] .q') === '3' && await c.$eval('.item[data-id="p1"] .plus', b => b.disabled));
  for (let i = 0; i < 4; i++) await c.click('.item[data-id="p2"] .plus', { force: true }).catch(() => {});
  ok(`${tag}：1回の予約の上限（5個）をこえない`, await c.evaluate(() => [...document.querySelectorAll('.item .q')].reduce((a, e) => a + Number(e.textContent), 0)) === 5);
  ok(`${tag}：下の帯に点数と合計が出る`, (await c.textContent('#bar-sum')) === '¥900' && /5点/.test(await c.textContent('#bar-n')));
  await shot(c, (dark ? 'd_' : '') + '2picked');
  // 1つ減らして、4点にする
  await c.click('.item[data-id="p2"] button:not(.plus)');
  await c.click('#bar-go');
  await c.waitForSelector('#f-name');
  await shot(c, (dark ? 'd_' : '') + '3form');
  const fsz = await c.evaluate(() => ['f-name', 'f-tel', 'f-pick', 'f-memo'].map(id => parseFloat(getComputedStyle(document.getElementById(id)).fontSize)));
  ok(`${tag}：入力欄の文字は16px以上（iPhoneで拡大されない）`, fsz.every(x => x >= 16), fsz);
  // 名前なしでは送れない
  await c.click('#f-send'); await wait(300);
  ok(`${tag}：名前が無いと送らない`, (c.dialogs || []).some(m => /お名前/.test(m)));
  await c.fill('#f-name', dark ? '佐藤' : '山田');
  await c.selectOption('#f-pick', '13:00');
  await c.click('#f-send');
  await c.waitForSelector('.card.ok', { timeout: 15000 });
  await shot(c, (dark ? 'd_' : '') + '4done');
  const no = Number((await c.textContent('.card.ok .no')).replace(/\D/g, ''));
  const r = await get(`plans/${PID}/resv/r${no}`);
  ok(`${tag}：予約が置き場に入る（No.${no}）`, r && r.name === (dark ? '佐藤' : '山田') && r.pickup === '13:00' && r.total === 720 && r.st === 'new' && r.items.length === 2, r);
  ok(`${tag}：ページの中の失敗が無い`, !c.errs.length, c.errs);
  if (!dark) {
    // 次に開くと「この端末でのご予約」が出る
    const c2 = await c.ctx.newPage();
    await c2.route('**/www.gstatic.com/firebasejs/**', r2 => { const f = r2.request().url().split('/').pop(); r2.fulfill({ path: SDK + f, contentType: 'application/javascript' }); });
    await c2.route('**/data/firebase-config.js', r2 => r2.fulfill({ body: "window.FIREBASE_CONFIG = { apiKey: 'fake-key', authDomain: 'demo-pos.firebaseapp.com', projectId: 'demo-pos', appId: '1:123:web:abc' };", contentType: 'application/javascript' }));
    await c2.addInitScript(e => { window.__FB_EMU = e; }, EMU);
    await c2.goto('file://' + path.join(ROOT, 'reserve.html') + '?p=' + PID);
    await c2.waitForSelector('#mine .card', { timeout: 15000 }).catch(() => {});
    ok('次に開くと、この端末の予約が出る', /ご予約済み/.test(await c2.textContent('#mine')) && /No\.1/.test(await c2.textContent('#mine')));
    ok('名前を覚えていて、次は入れなくてよい', await c2.evaluate(() => JSON.parse(localStorage.getItem('taizanboku_resv_me') || '{}').name) === '山田');
    const t = await get(`plans/${PID}/tally/c`);
    ok('数えが1件・あんぱん3個', t && t.n === 1 && t.c.p1 === 3, t);
    // 別の人には、あんぱんが「いっぱい」と出る
    const o = await open();
    await o.waitForSelector('.item', { timeout: 20000 });
    ok('別の人には、いっぱいの品は選べない', /いっぱい/.test(await o.textContent('.item[data-id="p1"]')) && await o.$eval('.item[data-id="p1"] .plus', b => b.disabled));
    await o.ctx.close();
  }
  await c.ctx.close();
}

// 2人が同じ時に、残りの少ない品を選んだ：あとから送った人は、数を選び直すよう知らせる（上限をこえない）
await wipe();
await put('plans/' + PID, planObj());
{
  const a = await open(), b = await open();
  for (const p of [a, b]) { await p.waitForSelector('.item', { timeout: 20000 }); for (let i = 0; i < 2; i++) await p.click('.item[data-id="p1"] .plus'); await p.click('#bar-go'); await p.waitForSelector('#f-name'); await p.fill('#f-name', 'X'); await p.selectOption('#f-pick', '12:00'); }
  await a.click('#f-send'); await a.waitForSelector('.card.ok', { timeout: 15000 });
  await b.click('#f-send'); await wait(2500);
  const t = await get(`plans/${PID}/tally/c`);
  ok('同じ時に選んでも、上限（3個）をこえない', t && t.n === 1 && t.c.p1 === 2, t);
  ok('あとの人には「残りが1個」と知らせ、選び直しにもどす', (b.dialogs || []).some(m => /残りが1個/.test(m)) && !!(await b.$('.item')), b.dialogs);
  ok('ページの中の失敗が無い（2人）', !a.errs.length && !b.errs.length, [a.errs, b.errs]);
  await a.ctx.close(); await b.ctx.close();
}

// 受付の前・締め切りの後
await put('plans/' + PID, planObj({ from: Date.now() + 3600000 }));
{ const c = await open(); await c.waitForSelector('.notice.accent', { timeout: 15000 }); ok('受付の前は「◯からです」と出て、予約できない', /からです/.test(await c.textContent('#main')) && !(await c.$('.step'))); await c.ctx.close(); }
await put('plans/' + PID, planObj({ to: Date.now() - 1000 }));
{ const c = await open(); await c.waitForFunction(() => /締め切りました/.test(document.getElementById('main').textContent), null, { timeout: 15000 }).catch(() => {}); ok('締め切りの後は予約できない', /締め切りました/.test(await c.textContent('#main')) && !(await c.$('.step'))); await c.ctx.close(); }
// 見つからない
{ const c = await open(); await c.goto('file://' + path.join(ROOT, 'reserve.html') + '?p=bad'); await wait(500); ok('おかしな印では、案内だけ出す', /見つかりません/.test(await c.textContent('#msg'))); await c.ctx.close(); }

await browser.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
