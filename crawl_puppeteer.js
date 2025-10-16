// crawl_puppeteer_manual_then_headless.js
// Flow:
// - Nếu chưa có session.json: mở HEADFUL → bạn login Google SSO → lưu ALL cookies (CDP) → tự relaunch HEADLESS.
// - Nếu đã có session.json: HEADLESS nạp cookies → vào Discover → (Row mode) đọc trực tiếp từ .h-table-company
//   các trường Name, Domain, EmailCount, Industry, Location, Size → xuất output.xlsx

import 'dotenv/config';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import puppeteer from 'puppeteer-extra';
import StealthPlugin from 'puppeteer-extra-plugin-stealth';
import * as XLSX from 'xlsx';

puppeteer.use(StealthPlugin());

// ---------- paths / env ----------
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const EMAIL = process.env.HUNTER_EMAIL || '';
const PASSWORD = process.env.HUNTER_PASSWORD || '';
const PROXY_URL = process.env.PROXY_URL || '';

const SESSION_PATH = path.join(__dirname, 'session.json');
const PROFILE_DIR = path.join(__dirname, 'profile');
const INPUT_PATH = path.join(__dirname, 'input.txt');
const OUTPUT_XLSX = path.join(__dirname, 'output.xlsx');

// ---------- config ----------
const USE_PROFILE = true;                         // dùng profile cố định để tăng pass SSO
const RELAUNCH_HEADLESS_AFTER_LOGIN = true;      // sau headful login tự scrape headless
const MANUAL_LOGIN_TIMEOUT_MS = 10 * 60 * 1000;  // 10 phút
const NAV_TIMEOUT_MS = 120000;                   // timeout điều hướng
const DEFAULT_TIMEOUT_MS = 90000;                // timeout selector
const KEYSTROKE_DELAY_MS = 120;
const DELAY_BETWEEN_DOMAINS_MS = 60000;          // 60s giữa domain
const EXTRA_PAUSE_AFTER_NAV_MS = 1200;

// 🔶 Row Mode: lấy trực tiếp từ hàng (không mở panel)
const ROW_SUMMARY_MODE = true;

// ---------- utils ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sanitize = (s) => (s ?? '').toString().replace(/\s+/g, ' ').trim();

async function readLines(filePath) {
  const raw = await fs.readFile(filePath, 'utf-8');
  return raw.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
}

async function dumpPage(page, prefix='debug') {
  try {
    const ts = new Date().toISOString().replace(/[:.]/g,'-');
    await page.screenshot({ path: `${prefix}_${ts}.png`, fullPage: true });
    const html = await page.content();
    await fs.writeFile(`${prefix}_${ts}.html`, html, 'utf-8');
    console.log('🖼  Saved dump:', `${prefix}_${ts}.png`, `${prefix}_${ts}.html`);
  } catch(e){ console.warn('dumpPage failed:', e.message); }
}

// ---------- robust goto ----------
async function gotoWithRetry(page, url, { waitUntil='domcontentloaded', timeout=NAV_TIMEOUT_MS } = {}, retries=3) {
  let err;
  for (let i=0;i<retries;i++){
    try {
      await page.goto(url, { waitUntil, timeout });
      await page.waitForSelector('body', { timeout: Math.min(15000, timeout) });
      return;
    } catch(e){
      err = e; console.log(`goto retry ${i+1}/${retries} for ${url}:`, e.message);
      await sleep(1500*(i+1));
    }
  }
  throw err;
}

// ---------- ALL cookies via CDP ----------
async function getAllCookies(page){
  const client = await page.target().createCDPSession();
  const { cookies } = await client.send('Network.getAllCookies');
  return cookies || [];
}
async function setAllCookies(page, cookies=[]){
  if(!cookies.length) return;
  const client = await page.target().createCDPSession();
  const chunk = 150;
  for (let i=0;i<cookies.length;i+=chunk){
    await client.send('Network.setCookies', { cookies: cookies.slice(i, i+chunk) });
  }
}
async function saveSessionAll(page){
  const cookies = await getAllCookies(page);
  await fs.writeFile(SESSION_PATH, JSON.stringify({ cookies }, null, 2), 'utf-8');
  console.log('✅ Saved ALL cookies:', cookies.length, '->', SESSION_PATH);
}
async function loadSessionAll(page){
  try{
    const buf = await fs.readFile(SESSION_PATH,'utf-8');
    const { cookies } = JSON.parse(buf);
    if (Array.isArray(cookies) && cookies.length){
      await setAllCookies(page, cookies);
      console.log('✅ Loaded ALL cookies:', cookies.length, 'from', SESSION_PATH);
      return true;
    }
  }catch{}
  return false;
}

// ---------- helpers ----------
async function tryAcceptCookies(page){
  const sels = [
    'button[aria-label*="Accept"]','button[aria-label*="Agree"]',
    '[data-testid="consent-accept"]','#onetrust-accept-btn-handler'
  ];
  for (const sel of sels){
    try { const el = await page.$(sel); if (el){ await el.click().catch(()=>{}); await sleep(300);} } catch {}
  }
}
async function clickByText(page, tag, text){
  const wanted = text.toLowerCase();
  const nodes = await page.$$(tag);
  for (const el of nodes){
    const inner = (await page.evaluate(n => n.textContent || '', el)).trim().toLowerCase();
    if (inner && inner.includes(wanted)){ await el.evaluate(n=>n.scrollIntoView({block:'center'})); await el.click().catch(()=>{}); return true; }
  }
  return false;
}

// ---------- manual headful login ----------
async function runManualLoginAndSaveSession(){
  const args = ['--no-sandbox','--disable-setuid-sandbox','--lang=en-US,en;q=0.9'];
  if (PROXY_URL) args.push(`--proxy-server=${PROXY_URL}`);
  const launchOpts = { headless:false, args, defaultViewport:{ width:1400, height:900 } };
  if (USE_PROFILE) launchOpts.userDataDir = PROFILE_DIR;

  const browser = await puppeteer.launch(launchOpts);
  const page = await browser.newPage();
  page.setDefaultNavigationTimeout(NAV_TIMEOUT_MS);
  page.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
  await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36');

  try{
    await gotoWithRetry(page, 'https://hunter.io/users/sign_in');
    await tryAcceptCookies(page);
    await sleep(800);

    const clickedGoogle =
      await clickByText(page,'a','google') ||
      await clickByText(page,'button','google') ||
      await page.$eval('a[href*="google"],button[class*="google"]', el => (el.click(), true)).catch(()=>false);

    if (!clickedGoogle && EMAIL && PASSWORD){
      const emailSel='input[type="email"],#user_email,input[name="user[email]"]';
      const passSel='input[type="password"],#user_password,input[name="user[password]"]';
      const submitSel='button[type="submit"],button[name="commit"],button[data-testid="login-submit"]';
      const e = await page.$(emailSel), p = await page.$(passSel), s = await page.$(submitSel);
      if (e && p && s){
        await e.click({clickCount:3}).catch(()=>{});
        await page.type(emailSel, EMAIL, { delay: KEYSTROKE_DELAY_MS }).catch(()=>{});
        await page.type(passSel, PASSWORD, { delay: KEYSTROKE_DELAY_MS }).catch(()=>{});
        await Promise.allSettled([ s.click().catch(()=>{}), page.waitForNavigation({ waitUntil:'domcontentloaded', timeout: NAV_TIMEOUT_MS }).catch(()=>{}) ]);
      }
    }

    console.log(`⏳ Waiting up to ${Math.round(MANUAL_LOGIN_TIMEOUT_MS/1000)}s for login...`);
    const ok = await page.waitForFunction(() => {
      return !!(document.querySelector('a[href="/users/sign_out"], a[href*="logout"], [data-testid="user-menu"]'));
    }, { timeout: MANUAL_LOGIN_TIMEOUT_MS }).catch(()=>null);

    if (!ok){ await dumpPage(page,'login_timeout'); throw new Error('Manual login timed out.'); }

    await gotoWithRetry(page, 'https://hunter.io/');
    await gotoWithRetry(page, 'https://hunter.io/discover');

    await saveSessionAll(page);
    console.log('✅ Manual login done. Cookies saved.');
  } finally {
    await browser.close();
  }
}

// ---------- Discover selectors ----------
const SEL_DISCOVER = {
  // list container / row (cũ để fallback)
  listContainer: [
    '[data-testid="companies-list"]',
    '.companies-list',
    '[role="table"]'
  ].join(', '),
  companyRow: [
    '[data-testid="company-row"]',
    '.companies-list [role="row"]',
    '.companies-list .row',
    '.results .result'
  ].join(', '),

  // panel (fallback khi cần)
  panel: [
    '[data-testid="company-sidebar"]',
    'aside[aria-label*="Company"]',
    'aside.sidebar',
    'aside'
  ].join(', '),

  // UI mới: block hiển thị một công ty trong hàng
  tableCompany: '.h-table-company',
  rowName:    '.h-table-company__name',
  rowDomain:  '.h-table-company__domain',
  rowMetas:   '.h-table-company__metas',   // ul (size, industry, location)

  // nút/label chứa "N email addresses" thường nằm ngoài block
  rowEmailBtn: 'a,button,span'
};

// ---------- list/panel helpers ----------
async function autoScroll(page){
  await page.evaluate(async ()=>{
    await new Promise(resolve=>{
      let total = 0; const distance = 600;
      const timer = setInterval(()=>{
        const doc = document.scrollingElement || document.documentElement;
        const max = doc.scrollHeight - window.innerHeight - 50;
        window.scrollBy(0,distance); total+=distance;
        if (total >= max){ clearInterval(timer); resolve(); }
      },150);
    });
  });
}
async function scrollCompanyList(page){
  await page.evaluate((sel)=>{
    const root = document.querySelector(sel) || document.scrollingElement || document.documentElement;
    if (!root) return;
    root.scrollBy({ top: 600, behavior: 'smooth' });
  }, SEL_DISCOVER.listContainer);
  await sleep(400);
}
async function waitForCompanyPanelLoaded(page){
  await page.waitForSelector(SEL_DISCOVER.panel, { visible:true, timeout: DEFAULT_TIMEOUT_MS });
  await page.waitForFunction((sel)=>{
    const root = document.querySelector(sel);
    if (!root) return false;
    const hasName = !!(root.querySelector('[data-testid="company-name"], h2, h3'));
    const hasWebsite = !!root.querySelector('a[href^="http"]');
    const hasDescHdr = Array.from(root.querySelectorAll('h4,h5,strong,b')).some(h=>
      (h.textContent||'').toLowerCase().includes('description'));
    return hasName && (hasWebsite || hasDescHdr);
  }, { timeout: DEFAULT_TIMEOUT_MS }, SEL_DISCOVER.panel);
}
async function openCompanyPanelByDomain(page, domain){
  const target = domain.toLowerCase();
  await page.waitForSelector(SEL_DISCOVER.companyRow, { timeout: DEFAULT_TIMEOUT_MS });
  for (let attempt=0; attempt<3; attempt++){
    const rows = await page.$$(SEL_DISCOVER.companyRow);
    let clicked = false;
    for (const row of rows){
      const text = (await row.evaluate(n => (n.innerText||'').toLowerCase())).replace(/\s+/g,' ');
      if (text.includes(target)){
        await row.evaluate(n => n.scrollIntoView({block:'center'}));
        await row.click().catch(()=>{});
        clicked = true; break;
      }
    }
    if (clicked){ await waitForCompanyPanelLoaded(page); return true; }
    await scrollCompanyList(page);
  }
  const first = await page.$(SEL_DISCOVER.companyRow);
  if (first){ await first.evaluate(n=>n.scrollIntoView({block:'center'})); await first.click().catch(()=>{}); await waitForCompanyPanelLoaded(page); return true; }
  throw new Error('Không tìm thấy hàng công ty để mở panel.');
}

// ---------- extractors ----------
async function extractCompanyInfoFromPanel(page){
  return await page.evaluate((panelSel)=>{
    const root = document.querySelector(panelSel) || document.querySelector('aside') || document.body;
    const getText = el => (el ? (el.textContent||'').trim() : '');
    const name = getText(root.querySelector('[data-testid="company-name"]')) ||
                 getText(root.querySelector('h2')) ||
                 getText(root.querySelector('h3')) || '';
    let website = '';
    const link = root.querySelector('a[href^="http"]');
    if (link) website = link.href || link.textContent || '';
    if (!website){
      const nodes = Array.from(root.querySelectorAll('*'));
      for (const n of nodes){
        const t = (n.textContent||'').toLowerCase();
        if (t.startsWith('website')){
          const a = n.querySelector('a[href^="http"]'); if (a){ website = a.href; break; }
          const parts = (n.textContent||'').split(':'); if (parts[1]){ website = parts[1].trim(); break; }
        }
      }
    }
    let description = '';
    const headers = root.querySelectorAll('h4,h5,strong,b');
    for (const h of headers){
      const t = (h.textContent||'').toLowerCase().trim();
      if (t.includes('description')){
        const nxt = h.parentElement?.nextElementSibling || h.nextElementSibling;
        if (nxt){ description = (nxt.textContent||'').trim(); break; }
      }
    }
    if (!description){
      const ps = Array.from(root.querySelectorAll('p'));
      if (ps.length) description = ps.map(p=>p.textContent||'').join(' ').trim().slice(0,1000);
    }
    let location = '';
    const all = Array.from(root.querySelectorAll('*'));
    for (const node of all){
      const t = (node.textContent||'').toLowerCase();
      if (t.startsWith('country') || t.startsWith('location') || t.includes('headquarters')){
        const parts = (node.textContent||'').split(':');
        if (parts[1]){ location = parts[1].trim(); break; }
      }
    }
    return { name, website, description, location };
  }, SEL_DISCOVER.panel);
}

// 🔶 Row summary extractor with .h-table-company
async function extractRowSummaryByDomain(page, domain) {
  const target = (domain || '').toLowerCase();

  // chờ block .h-table-company
  await page.waitForSelector(SEL_DISCOVER.tableCompany, { timeout: 25000 });

  const data = await page.$$eval(
    SEL_DISCOVER.tableCompany,
    (cards, sels, targetDomain) => {
      const norm = s => (s || '').replace(/\s+/g, ' ').trim();

      const pickByCard = (card) => {
        const nameEl   = card.querySelector(sels.rowName);
        const domainEl = card.querySelector(sels.rowDomain);
        const metasUl  = card.querySelector(sels.rowMetas);

        const name   = norm(nameEl?.textContent || '');
        const domain = norm(domainEl?.textContent || '').replace(/^www\./i, '');

        // metas: [size, industry, location]
        let size = '', industry = '', location = '';
        if (metasUl) {
          const items = Array.from(metasUl.querySelectorAll('li'));
          size      = norm(items[0]?.textContent || '');
          industry  = norm(items[1]?.textContent || '');
          const locNode = items[2]?.querySelector('span[data-controller="tooltip"]') || items[2];
          location = norm(locNode?.textContent || '');
        }

        // tìm "N email addresses" ở parent row
        let emailCount = '';
        const rowRoot = card.closest('[role="row"]') || card.parentElement || card;
        const candidates = Array.from(rowRoot.querySelectorAll(sels.rowEmailBtn));
        for (const el of candidates) {
          const t = norm(el.textContent).toLowerCase();
          const m = t.match(/(\d[\d,.\s]*)\s+email addresses/);
          if (m) { emailCount = m[1].replace(/[,\s]/g, ''); break; }
        }

        return { name, domain, size, industry, location, emailCount };
      };

      // ưu tiên card khớp domain
      let chosen = null;
      for (const c of cards) {
        const d = norm(c.querySelector(sels.rowDomain)?.textContent || '').toLowerCase();
        if (d.includes(targetDomain)) { chosen = c; break; }
      }
      if (!chosen && cards.length) chosen = cards[0];
      if (!chosen) return null;

      return pickByCard(chosen);
    },
    SEL_DISCOVER,
    target
  );

  if (!data) throw new Error('Không đọc được block .h-table-company');
  return {
    name: data.name,
    domain: data.domain || domain,
    emailCount: data.emailCount || '',
    size: data.size || '',
    industry: data.industry || '',
    location: data.location || ''
  };
}

// ---------- headless scrape ----------
async function runHeadlessScrape(){
  const domains = await readLines(INPUT_PATH);
  if (!domains.length){ console.error('input.txt is empty'); process.exit(1); }

  const args = ['--no-sandbox','--disable-setuid-sandbox','--lang=en-US,en;q=0.9'];
  if (PROXY_URL) args.push(`--proxy-server=${PROXY_URL}`);
  const launchOpts = { headless:true, args, defaultViewport:{ width:1400, height:900 } };
  if (USE_PROFILE) launchOpts.userDataDir = PROFILE_DIR;

  const browser = await puppeteer.launch(launchOpts);
  const page = await browser.newPage();
  page.setDefaultNavigationTimeout(NAV_TIMEOUT_MS);
  page.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
  await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36');

  const loaded = await loadSessionAll(page);
  if (!loaded){ console.error('No saved session found. Run headful login once.'); await browser.close(); process.exit(1); }

  await gotoWithRetry(page, 'https://hunter.io/');
  await sleep(1000);
  const logged = await page.$('a[href="/users/sign_out"], a[href*="logout"], [data-testid="user-menu"]');
  if (!logged){ console.error('Session cookies not valid. Re-run manual login.'); await dumpPage(page,'headless_not_logged'); await browser.close(); process.exit(1); }

  const results = [];
  for (const domain of domains){
    try{
      const url = `https://hunter.io/discover?domains=${encodeURIComponent(domain)}&filters_changed=1`;
      await gotoWithRetry(page, url);
      await tryAcceptCookies(page);
      await sleep(EXTRA_PAUSE_AFTER_NAV_MS);

      if (ROW_SUMMARY_MODE){
        const info = await extractRowSummaryByDomain(page, domain);
        const row = {
          Name: sanitize(info.name),
          Domain: info.domain || domain,
          EmailCount: info.emailCount || '',
          Industry: sanitize(info.industry),
          Location: sanitize(info.location),
          Size: sanitize(info.size)
        };
        console.log('✔ (row)', domain, '=>', row.Name, '|', row.Domain, '|', row.EmailCount);
        results.push(row);
      } else {
        await openCompanyPanelByDomain(page, domain);
        await sleep(500);
        await autoScroll(page);

        let detail = await extractCompanyInfoFromPanel(page);
        if (!(detail.name || detail.website || detail.description)){
          await openCompanyPanelByDomain(page, domain);
          await sleep(500);
          detail = await extractCompanyInfoFromPanel(page);
        }
        const row = {
          Domain: domain,
          Name: sanitize(detail.name),
          Website: sanitize(detail.website),
          Description: sanitize(detail.description),
          Location: sanitize(detail.location)
        };
        console.log('✔ (panel)', domain, '=>', row.Name, '|', row.Website);
        results.push(row);
      }
    } catch(e){
      console.error('✖', domain, e.message);
      await dumpPage(page, `discover_error_${domain.replace(/[^a-z0-9.-]/gi,'_')}`);
      results.push(
        ROW_SUMMARY_MODE
          ? { Name: '', Domain: domain, EmailCount: '', Industry: '', Location: '', Size: '' }
          : { Domain: domain, Name: '', Website: '', Description: '', Location: '' }
      );
    }
    await sleep(DELAY_BETWEEN_DOMAINS_MS);
  }

  // write Excel
  const ws = XLSX.utils.json_to_sheet(results);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Companies');
  XLSX.writeFile(wb, OUTPUT_XLSX);
  console.log(`\nSaved ${OUTPUT_XLSX} (${results.length} rows).`);

  await browser.close();
}

// ---------- driver ----------
async function main(){
  let sessionExists = false; try { await fs.access(SESSION_PATH); sessionExists = true; } catch { sessionExists = false; }

  if (!sessionExists){
    console.log('Không có session.json. Mở HEADFUL cho bạn login Google SSO.');
    await runManualLoginAndSaveSession();
    if (RELAUNCH_HEADLESS_AFTER_LOGIN){
      console.log('Re-launch HEADLESS với cookie đã lưu...');
      await runHeadlessScrape();
    } else {
      console.log('Đã lưu cookie. Thoát (RELAUNCH_HEADLESS_AFTER_LOGIN=false).');
    }
  } else {
    console.log('Tìm thấy session.json. Chạy HEADLESS scrape luôn...');
    await runHeadlessScrape();
  }
}

main().catch(e => { console.error('Fatal error:', e); process.exit(1); });
