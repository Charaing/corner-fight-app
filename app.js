/* 코너 — 격투기 일정·결과 앱
   실시간 데이터: ESPN 공개 스코어보드 피드 (UFC · PFL · Bellator · RIZIN)
   블랙컴뱃: Sherdog 기록을 GitHub Actions가 6시간마다 data/blackcombat.json으로 저장
   큐레이션 데이터: data.js (레전드 매치, 유명 선수 특징, 복싱 기록) */
(() => {
'use strict';

const API = 'https://site.api.espn.com/apis/site/v2/sports/';
const LEAGUES = {
  ufc:      { label:'UFC',      path:'mma/ufc',      from:2011 },
  pfl:      { label:'PFL',      path:'mma/pfl',      from:2018 },
  bellator: { label:'Bellator', path:'mma/bellator', from:2011, to:2025 },
  rizin:    { label:'RIZIN',    path:'mma/rizin',    from:2015 },
  bc:       { label:'블랙컴뱃',  local:'data/blackcombat.json', from:2021 }
};
const LIVE_LEAGUES = ['ufc','pfl','rizin'];
const SCHED_ORGS = [...LIVE_LEAGUES, 'bc'];
const NOW_Y = new Date().getFullYear();
const FIRST_Y = NOW_Y - 15;
const POLL_LIVE = 30e3, POLL_IDLE = 180e3;

const WC = { 'Super welterweight':'슈퍼웰터급','Super lightweight':'슈퍼라이트급','W Strawweight':'여성 스트로급','W Flyweight':'여성 플라이급','W Bantamweight':'여성 밴텀급','W Featherweight':'여성 페더급','Bridgerweight':'브리저급','Cruiserweight':'크루저급','Super middleweight':'슈퍼미들급','Light middleweight':'라이트미들급','Light welterweight':'라이트웰터급','Super featherweight':'슈퍼페더급','Super bantamweight':'슈퍼밴텀급','Super flyweight':'슈퍼플라이급','Light flyweight':'라이트플라이급','Minimumweight':'미니멈급','Light heavyweight':'라이트헤비급', 'Heavyweight':'헤비급','Light Heavyweight':'라이트헤비급','Middleweight':'미들급','Welterweight':'웰터급','Lightweight':'라이트급','Featherweight':'페더급','Bantamweight':'밴텀급','Flyweight':'플라이급','Strawweight':'스트로급',"Women's Strawweight":'여성 스트로급',"Women's Flyweight":'여성 플라이급',"Women's Bantamweight":'여성 밴텀급',"Women's Featherweight":'여성 페더급','Catchweight':'계약 체중','Super Heavyweight':'슈퍼헤비급','Open Weight':'무차별급','Atomweight':'아톰급',"Women's Atomweight":'여성 아톰급','Pound for Pound':'무차별급' };
const METHOD = { Kotko:'KO/TKO', Ko:'KO/TKO', Tko:'KO/TKO', Submission:'서브미션', Decision:'판정', Dq:'실격', Disqualification:'실격', Draw:'무승부' };

/* ───────── 유틸 */
const $ = (s, r=document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const keyOf = n => String(n||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9 ]/g,' ').split(/\s+/).filter(Boolean).sort().join(' ');
const kst = (d, o) => new Intl.DateTimeFormat('ko-KR', { timeZone:'Asia/Seoul', ...o }).format(new Date(d));
const dayISO = s => s.length === 10 ? s + 'T12:00:00+09:00' : s;
const ymd = d => d.toISOString().slice(0,10).replace(/-/g,'');
const store = {
  get(k){ try { return JSON.parse(localStorage.getItem('corner:'+k)); } catch { return null; } },
  set(k,v){ try { localStorage.setItem('corner:'+k, JSON.stringify(v)); } catch { try { Object.keys(localStorage).filter(x=>x.startsWith('corner:y:')).forEach(x=>localStorage.removeItem(x)); localStorage.setItem('corner:'+k, JSON.stringify(v)); } catch {} } }
};
async function getJSON(url, ms=12000){
  const ctl = new AbortController(); const t = setTimeout(()=>ctl.abort(), ms);
  try { const r = await fetch(url, { signal: ctl.signal }); if (!r.ok) throw new Error('HTTP '+r.status); return await r.json(); }
  finally { clearTimeout(t); }
}

/* ───────── 큐레이션 인덱스 */
const FMAP = new Map();
FIGHTERS.forEach(f => { FMAP.set(keyOf(f.name), f); (f.alias||[]).forEach(a => FMAP.set(keyOf(a), f)); });
const famous = n => FMAP.get(keyOf(n));
const IDS = new Map(Object.entries(window.ESPN_IDS||{}).map(([n,id]) => [keyOf(n), id]));
FIGHTERS.forEach(f => { f.id = IDS.get(keyOf(f.name)); });

/* ───────── 위키백과: 체급별 챔피언 · 타이틀전 기록 · 사진 */
const WIKI_OK = new Set([...FIGHTERS.map(f=>f.name), ...LEGENDS.flatMap(l=>[l.a,l.b]), ...BOXING_RESULTS.flatMap(b=>[b.a,b.b])].map(keyOf));
const WIKI_TITLE = {};
const WIKI = (() => { const w = store.get('wiki') || {}; Object.keys(w).forEach(k => { if (w[k] == null) delete w[k]; }); return w; })();
let wq = new Set(), wqT = 0;
function wikiImg(n){ const v = WIKI[n]; if (v === undefined) queueWiki(n); return v || ''; }
function queueWiki(n){ wq.add(n); clearTimeout(wqT); wqT = setTimeout(flushWiki, 250); }
async function flushWiki(){
  const names = [...wq].filter(n => WIKI[n] === undefined); wq.clear();
  for (let i = 0; i < names.length; i += 40) {
    const chunk = names.slice(i, i+40), titles = chunk.map(n => WIKI_TITLE[n] || n);
    try {
      const j = await getJSON('https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&origin=*&redirects=1&prop=pageimages&piprop=thumbnail&pithumbsize=360&titles=' + encodeURIComponent(titles.join('|')));
      const q = j.query || {};
      const follow = t => { (q.normalized||[]).forEach(x => { if (x.from===t) t = x.to; }); (q.redirects||[]).forEach(x => { if (x.from===t) t = x.to; }); return t; };
      const pages = new Map((q.pages||[]).map(p => [p.title, p]));
      chunk.forEach((n,k) => { WIKI[n] = pages.get(follow(titles[k]))?.thumbnail?.source || ''; });
    } catch {}
  }
  store.set('wiki', WIKI); applyWiki();
}
function applyWiki(){
  document.querySelectorAll('img[data-pname]:not([src])').forEach(img => { const u = WIKI[img.dataset.pname]; if (u) { img.className = 'wk'; img.dataset.wk = 1; img.src = u; } });
}
window.__imgFail = img => {
  const n = img.dataset.pname, u2 = (UFC.photos||{})[n];
  if (u2 && !img.dataset.uf) { img.dataset.uf = 1; img.className = 'uf'; img.src = u2; return; }
  if (img.dataset.wk || !WIKI_OK.has(keyOf(n))) return img.remove();
  img.dataset.wk = 1; img.removeAttribute('src');
  const u = WIKI[n]; if (u) { img.className = 'wk'; img.src = u; } else if (u === undefined) queueWiki(n); else img.remove();
};

const CH = { ufc:null, boxing:null, titles:[], at:0 };
const CHAMP = new Map(), TITLE_IDX = new Map();
const MON = { Jan:1,Feb:2,Mar:3,Apr:4,May:5,Jun:6,Jul:7,Aug:8,Sep:9,Oct:10,Nov:11,Dec:12 };
const pDate = s => { const m = /([A-Z][a-z]+)\.? (\d{1,2}), (\d{4})/.exec(s||''); const mo = m && MON[m[1].slice(0,3)]; return mo ? `${m[3]}-${String(mo).padStart(2,'0')}-${m[2].padStart(2,'0')}` : null; };
const clean = s => (s||'').replace(/\[[^\]]*\]/g,'').replace(/\s+/g,' ').trim();
const WP = p => `https://en.wikipedia.org/w/api.php?action=parse&page=${p}&prop=text&format=json&formatversion=2&origin=*`;
const wikiHref = a => { const h = a?.getAttribute('href')||''; return h.includes('/wiki/') ? decodeURIComponent(h.split('/wiki/')[1]).replace(/_/g,' ') : ''; };
const firstName = cell => [...cell.querySelectorAll('a')].find(a => clean(a.textContent) && !/champion|vacant/i.test(a.textContent) && !a.closest('sup'));
function tablesWithHeads(html){
  const doc = new DOMParser().parseFromString(html, 'text/html'); const out = []; let h = '';
  const w = doc.createTreeWalker(doc.body, 1); let n;
  while ((n = w.nextNode())) { if (/^H[2-4]$/.test(n.tagName)) h = clean(n.textContent); else if (n.tagName==='TABLE' && n.classList.contains('wikitable')) out.push({ h, t:n }); }
  return out;
}
function parseUFC(html){
  const tabs = tablesWithHeads(html);
  const cur = (x, women) => !x ? [] : [...x.t.rows].slice(1).map(r => { const c = [...r.cells]; if (c.length < 3) return null; const a = firstName(c[1]);
    return { div:(women?"Women's ":'') + clean(c[0].textContent), name:clean(a?.textContent || c[1].textContent), wiki:wikiHref(a), since:pDate(c[2].textContent), def:clean(c[3]?.textContent) }; }).filter(Boolean);
  const titles = [];
  tabs.filter(x => /Championship$|BMF Title/.test(x.h) && /No\./.test(x.t.rows[0]?.textContent||'')).forEach(({ h, t }) => {
    const bmf = /BMF/.test(h), div = h.replace(/ Championship$/, '');
    [...t.rows].slice(1).forEach(r => {
      const c = [...r.cells]; if (c.length < 5) return;
      const a = firstName(c[1]); const champ = clean(a?.textContent); if (!champ) return;
      const txt = clean(c[1].textContent), interim = /interim/i.test(txt);
      const dcell = c.find(x => /^[A-Z][a-z]+\.? \d{1,2}, \d{4}$/.test(clean(x.textContent)));
      const m = /def\.\s*(.+?)(?:\s+for\b|\s*$)/.exec(txt);
      if (m && dcell) titles.push({ d:pDate(dcell.textContent), a:champ, b:clean(m[1].replace(/\(\d+\)/g,'')), i:interim?1:0, x:bmf?1:0, v:div });
      for (const d of clean(c[c.length-1].textContent).matchAll(/def\.\s*(.+?)\s+at\s+(.+?)\s+on\s+([A-Z][a-z]+\.? \d{1,2}, \d{4})/g))
        titles.push({ d:pDate(d[3]), a:champ, b:clean(d[1].replace(/\(\d+\)/g,'')), i:interim?1:0, x:bmf?1:0, v:div });
    });
  });
  return { ufc:{ men:cur(tabs.find(x=>x.h==='Men' && /Division/.test(x.t.rows[0]?.textContent)), false), women:cur(tabs.find(x=>x.h==='Women' && /Division/.test(x.t.rows[0]?.textContent)), true) }, titles };
}
function parseBoxing(html){
  return tablesWithHeads(html).filter(x => /WBA/.test(x.t.rows[0]?.textContent||'') && x.t.rows[1]).map(({ h, t }) => {
    const hdr = [...t.rows[0].cells].map(c => clean(c.textContent)), belts = {};
    [...t.rows[1].cells].forEach((c, i) => { const txt = clean(c.textContent), a = firstName(c);
      belts[hdr[i]] = (!a || /^vacant/i.test(txt)) ? null : { name:clean(a.textContent), wiki:wikiHref(a), rec:(/(\d+–\d+(?:–\d+)?(?: \(\d+\))? \(\d+ KO\))/.exec(txt)||[])[1]||'', since:pDate(txt) }; });
    return { div:clean(h.replace(/\(.*$/,'')), lbs:(/\(([^)]*)\)/.exec(h)||[])[1]||'', belts };
  });
}
const boxDiv = s => { const m = /^(.*?)\s*([+\d].*)?$/.exec(String(s||'')); return { name:(m[1]||s).split('/')[0].trim(), lbs:(m[2]||'').split(/ or |\//)[0].trim() }; };
function indexChamps(){
  CHAMP.clear(); TITLE_IDX.clear();
  const add = (n, info, wiki) => { const k = keyOf(n); (CHAMP.get(k) || CHAMP.set(k, []).get(k)).push(info); WIKI_OK.add(k); if (wiki) WIKI_TITLE[n] = wiki; };
  if (CH.ufc) [...CH.ufc.men, ...CH.ufc.women].forEach(c => add(c.name, { org:'UFC', div:c.div }, c.wiki));
  (CH.boxing||[]).forEach(d => Object.entries(d.belts).forEach(([b, c]) => c && add(c.name, { org:b, div:boxDiv(d.div).name }, c.wiki)));
  if (BC.evs.length) bcChamps().forEach(c => c.name && add(c.name, { org:'블랙컴뱃', div:c.div }));
  (CH.titles||[]).forEach(t => { if (t.d) (TITLE_IDX.get(t.d) || TITLE_IDX.set(t.d, []).get(t.d)).push(t); });
}
async function loadChampions(force){
  const c = store.get('champs');
  if (c && !CH.at) { Object.assign(CH, c); indexChamps(); }
  if (c && !force && Date.now() - c.at < 6*36e5) return false;
  const [u, b] = await Promise.allSettled([ getJSON(WP('List_of_UFC_champions'), 30000), getJSON(WP('List_of_current_world_boxing_champions'), 30000) ]);
  let ok = false;
  if (u.status==='fulfilled' && u.value.parse) { const r = parseUFC(u.value.parse.text); if (r.ufc.men.length) { CH.ufc = r.ufc; CH.titles = r.titles; ok = true; } }
  if (b.status==='fulfilled' && b.value.parse) { const r = parseBoxing(b.value.parse.text); if (r.length) { CH.boxing = r; ok = true; } }
  if (ok) { CH.at = Date.now(); store.set('champs', { ufc:CH.ufc, boxing:CH.boxing, titles:CH.titles, at:CH.at }); indexChamps(); }
  return ok;
}
const toks = n => String(n||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9 ]/g,' ').split(/\s+/).filter(Boolean);
function same(x, y){ if (keyOf(x) === keyOf(y)) return true; const a = toks(x), b = toks(y); if (a[a.length-1] === b[b.length-1]) return true; return a.some(t => t.length > 3 && b.includes(t)); }
const normDiv = s => String(s||'').toLowerCase().replace(/^w(omen'?s)?\s+/, 'w').replace(/\s+/g,'');
function titleOf(f, e){
  if (e.lg === 'bc') return f.ttl ? { k:'타이틀전' } : null;
  if (f._tv === CH.at && f._t !== undefined) return f._t;
  let r = null; const d = new Date(f.date || e.date);
  for (const off of [0,-1,1]) {
    const k = new Date(d.getTime() + off*864e5).toISOString().slice(0,10);
    const hit = (TITLE_IDX.get(k)||[]).find(t => (same(t.a,f.a.name) && same(t.b,f.b.name)) || (same(t.a,f.b.name) && same(t.b,f.a.name)));
    if (hit) { r = { k: hit.x ? 'BMF 타이틀전' : hit.i ? '잠정 타이틀전' : '타이틀전' }; break; }
  }
  if (!r && e.lg==='ufc' && !f.done && f.rounds===5) {
    const ch = [f.a,f.b].map(s => (CHAMP.get(keyOf(s.name))||[]).find(c => c.org==='UFC')).find(Boolean);
    if (ch && normDiv(ch.div) === normDiv(f.wc)) r = { k:'타이틀전' };
  }
  f._t = r; f._tv = CH.at; return r;
}
const titleBadge = t => t ? `<span class="mthd title">${esc(t.k)}</span>` : '';
const isChamp = n => CHAMP.has(keyOf(n));
function popScore(f, e){
  let s = (famous(f.a.name)?2:0) + (famous(f.b.name)?2:0);
  if (titleOf(f, e)) s += 3; if (isChamp(f.a.name) || isChamp(f.b.name)) s += 1; if (f === mainOf(e)) s += 1;
  return s;
}
const LEGEND_BY_DAY = new Map();
LEGENDS.forEach((l,i) => { l.i = i; const k = l.date; (LEGEND_BY_DAY.get(k) || LEGEND_BY_DAY.set(k,[]).get(k)).push(l); });
function legendFor(dateISO, a, b){
  const d = new Date(dateISO);
  for (const off of [0,-1,1]) {
    const k = new Date(d.getTime() + off*864e5).toISOString().slice(0,10);
    const hit = (LEGEND_BY_DAY.get(k)||[]).find(l => { const s = new Set([keyOf(l.a), keyOf(l.b)]); return s.has(keyOf(a)) && s.has(keyOf(b)); });
    if (hit) return hit;
  }
  return null;
}

/* 선수 인덱스: 피드에서 본 모든 선수 (사진 id, 국기, 최신 전적) */
const PEOPLE = new Map();
function indexPerson(s, date){
  const k = keyOf(s.name); const p = PEOPLE.get(k);
  if (!p) PEOPLE.set(k, { name:s.name, id:s.id, flag:s.flag, country:s.country, rec:s.rec, at:date });
  else if (date >= p.at) Object.assign(p, { id:s.id||p.id, flag:s.flag||p.flag, country:s.country||p.country, rec:s.rec||p.rec, at:date });
}

/* ───────── 정규화 */
function parseMethod(c){
  for (const d of (c.details||[])) {
    const m = /Unofficial Winner (\w+)/i.exec(d.type?.text||'');
    if (m) return METHOD[m[1]] || m[1];
  }
  return '';
}
function norm(ev, lg){
  const fights = (ev.competitions||[]).map(c => {
    const st = c.status?.type || {};
    const sides = (c.competitors||[]).slice().sort((x,y)=>(x.order||0)-(y.order||0)).map(x => ({
      id: x.athlete ? x.id : null, name: x.athlete?.displayName || x.athlete?.fullName || '미정',
      flag: x.athlete?.flag?.href || '', country: x.athlete?.flag?.alt || '',
      rec: (x.records||[]).find(r=>r.type==='total')?.summary || '', w: !!x.winner,
      belt: (x.athlete?.accolades||[]).some(a=>a.type==='Belt')
    }));
    while (sides.length < 2) sides.push({ name:'미정', rec:'', w:false });
    return { id:c.id, date:c.date, wc:c.type?.abbreviation||'', rounds:c.format?.regulation?.periods||3,
      state: st.state||'pre', done: !!st.completed, rd: c.status?.period||0, clk: c.status?.displayClock||'',
      method: st.completed ? parseMethod(c) : '', a:sides[0], b:sides[1] };
  });
  const st = fights.some(f=>f.state==='in') ? 'in' : (fights.length && fights.every(f=>f.state==='post')) ? 'post' : (ev.status?.type?.state||'pre');
  const v = ev.competitions?.[0]?.venue;
  const e = { id:ev.id, lg, name:ev.name||'', date:ev.date, state:st,
    tv: [...new Set((ev.competitions||[]).flatMap(c => (c.broadcasts||[]).flatMap(b => b.names||[])))].slice(0, 3),
    venue: v?.fullName||'', city:[v?.address?.city, v?.address?.country].filter(Boolean).join(', '), fights };
  fights.forEach(f => { [f.a,f.b].forEach(s => s.id && indexPerson(s, f.date||e.date)); f.legend = f.done ? legendFor(e.date, f.a.name, f.b.name) : null; });
  return e;
}
const EVENTS = new Map();
const put = e => (EVENTS.set(e.lg+':'+e.id, e), e);
const mainOf = e => e.fights[e.fights.length-1];

/* ───────── 블랙컴뱃 */
const BC = { evs:[], fighters:{}, byName:new Map(), img:new Map(), at:0, updated:'' };
const RES_DONE = new Set(['win','loss','draw','nc','no_contest']);
function bcMethod(m){
  const s = String(m||''), base = s.split('(')[0].trim().toLowerCase(), det = (/\(([^)]+)\)/.exec(s)||[])[1] || '';
  const k = /^t?ko/.test(base) ? 'KO/TKO' : /^sub/.test(base) ? '서브미션' : /^dec/.test(base) ? '판정' : /^draw/.test(base) ? '무승부' : /no contest|^nc/.test(base) ? 'NC' : /^dq|disq/.test(base) ? '실격' : s;
  return { k, det };
}
const bcImg = n => BC.img.get(keyOf(n)) || '';
function bcSide(s){
  const p = BC.fighters[s.fid];
  return { id:null, fid:s.fid, name:s.name || '미정', flag:'', country:p?.nat || '', rec: s.rec || (p ? `${p.w}-${p.l}-${p.d}` : ''), w: s.res === 'win', belt:false };
}
function normBC(ev){
  const date = ev.date + 'T09:00:00Z';
  const fights = (ev.fights||[]).slice().sort((x,y) => (x.main - y.main) || (x.no - y.no)).map((f,i) => {
    const done = RES_DONE.has(f.a.res) || RES_DONE.has(f.b.res), m = bcMethod(f.method);
    return { id:`bc:${ev.id}:${f.no||i}`, date, wc:f.wc, rounds: f.title ? 5 : 3, state: done ? 'post' : 'pre', done,
      rd: done ? (+f.rd || 0) : 0, clk: done ? (f.time||'') : '', method: done ? m.k : '', det: done ? m.det : '', ttl: !!f.title, a: bcSide(f.a), b: bcSide(f.b), legend:null };
  });
  const st = fights.length && fights.every(f => f.done) ? 'post' : 'pre';
  return { id:ev.id, lg:'bc', name:ev.name, date, state:st, venue:ev.venue||'', city:'', fights };
}
async function loadBC(force){
  if (!force && BC.at && Date.now() - BC.at < 10*60e3) return BC.evs;
  if (BC.p) return BC.p;
  BC.p = (async () => {
    const j = await getJSON(`${LEAGUES.bc.local}?v=${Math.floor(Date.now()/6e5)}`, 15000);
    BC.fighters = j.fighters || {}; BC.updated = j.updated || '';
    Object.entries(BC.fighters).forEach(([fid, p]) => { if (p.name) { BC.byName.set(keyOf(p.name), fid); if (p.img) BC.img.set(keyOf(p.name), p.img); } });
    (j.events||[]).forEach(e => (e.fights||[]).forEach(f => [f.a, f.b].forEach(x => {
      const k = keyOf(x.name); if (!x.fid) return;
      if (!BC.byName.has(k)) BC.byName.set(k, x.fid);
      if (x.img && !BC.img.has(k)) BC.img.set(k, x.img);
    })));
    BC.evs = (j.events||[]).map(normBC).filter(e => e.fights.length).map(put);
    BC.evs.forEach(e => e.fights.forEach(f => [f.a, f.b].forEach(x => x.name !== '미정' && indexPerson(x, e.date))));
    BC.at = Date.now(); KO_CACHE.clear(); indexChamps(); indexBCPeople(); return BC.evs;
  })();
  try { return await BC.p; } finally { BC.p = null; }
}

/* 블랙컴뱃 안에서의 성적 · 유명 선수 판단 · 주 체급 */
const BCI = new Map();
const bcInfo = n => BCI.get(keyOf(n));
function indexBCPeople(){
  BCI.clear();
  const champs = new Set(bcChamps().map(c => keyOf(c.name)));
  const evs = BC.evs.slice().sort((a,b) => b.date.localeCompare(a.date));
  evs.forEach(e => e.fights.forEach(f => [f.a, f.b].forEach(x => {
    if (!x.name || x.name === '미정') return;
    const k = keyOf(x.name), op = x === f.a ? f.b : f.a;
    const i = BCI.get(k) || BCI.set(k, { name:x.name, fid:x.fid, w:0, l:0, d:0, tw:0, tf:0, last:e.date, wc:'', wcs:[] }).get(k);
    if (f.done) { if (x.w) i.w++; else if (op.w) i.l++; else if (f.method !== 'NC') i.d++; }
    if (f.ttl) { i.tf++; if (x.w) i.tw++; }
    if (BC_ORDER.includes(f.wc)) i.wcs.push(f.wc);
  })));
  BCI.forEach((i, k) => {
    const p = BC.fighters[i.fid] || {};
    i.nick = p.nick || ''; i.p = p;
    i.wc = i.wcs[0] || (BC_ORDER.includes(p.cls) ? p.cls : '') || p.cls || '기타';
    i.champ = champs.has(k);
    i.tag = i.champ ? '챔피언' : i.tw ? '전 챔피언' : i.tf ? '타이틀 도전' : i.w >= 4 ? `블랙컴뱃 ${i.w}승` : '';
    i.famous = !!i.tag;
    i.score = (i.champ ? 1000 : 0) + i.tw * 60 + i.tf * 25 + i.w * 6 - i.l * 2;
    i.rec = p.w != null ? `${p.w}-${p.l}-${p.d}` : '';
  });
}

/* ───────── 전적이 비어 있는 선수: ESPN 기록 API로 채우기 */
const RECS = store.get('recs') || {};
let rq = new Set(), rqT = 0;
const idOf = (n, id) => id || famous(n)?.id || PEOPLE.get(keyOf(n))?.id || null;
function recOf(n, rec, id){
  if (rec) return esc(rec);
  id = idOf(n, id); if (!id) return '';
  const c = RECS[id];
  if (c && Date.now() - c[1] < 864e5) return esc(c[0]);
  rq.add(id); clearTimeout(rqT); rqT = setTimeout(flushRecs, 150);
  return `<span data-rec-id="${esc(id)}">${c ? esc(c[0]) : '…'}</span>`;
}
function fillRec(id, sum){
  document.querySelectorAll(`[data-rec-id="${CSS.escape(String(id))}"]`).forEach(el => { el.textContent = sum || '—'; });
  if (sum) PEOPLE.forEach(p => { if (p.id === id && !p.rec) p.rec = sum; });
  const top = sheetStack[sheetStack.length-1]; if (top && $('#sheet').classList.contains('on')) top.html = $('#sheetBody').innerHTML;
}
async function flushRecs(){
  const ids = [...rq]; rq.clear();
  const one = async id => {
    try {
      const j = await getJSON(`https://sports.core.api.espn.com/v2/sports/mma/athletes/${id}/records`, 10000);
      const sum = (j.items||[]).find(x => x.type === 'total')?.summary || j.items?.[0]?.summary || '';
      RECS[id] = [sum, Date.now()]; fillRec(id, sum);
    } catch { fillRec(id, RECS[id]?.[0] || ''); }
  };
  for (let i = 0; i < ids.length; i += 6) await Promise.all(ids.slice(i, i+6).map(one));
  const ks = Object.keys(RECS); if (ks.length > 1500) ks.sort((a,b) => RECS[a][1] - RECS[b][1]).slice(0, ks.length-1500).forEach(k => delete RECS[k]);
  store.set('recs', RECS); refreshAllWP();
}

/* ───────── 선수 상세 기록: ESPN → Sherdog(블랙컴뱃) → 위키백과 */
const STANCE = { Orthodox:'오소독스', Southpaw:'사우스포', Switch:'스위치', 'Open Stance':'오픈 스탠스' };
const DETAIL = new Map();
function cacheDetail(key, d){
  DETAIL.set(key, d); store.set('det:'+key, d);
  const idx = (store.get('detIdx') || []).filter(k => k !== key); idx.push(key);
  while (idx.length > 40) { try { localStorage.removeItem('corner:det:'+idx.shift()); } catch {} }
  store.set('detIdx', idx); return d;
}
function cachedDetail(key, ttl){
  let d = DETAIL.get(key); if (!d) { d = store.get('det:'+key); if (d) DETAIL.set(key, d); }
  return d && Date.now() - d.at < ttl ? d : null;
}
async function espnDetail(id){
  const key = 'e'+id, hit = cachedDetail(key, 12*36e5); if (hit) return hit;
  const base = 'https://site.web.api.espn.com/apis/common/v3/sports/mma/athletes/'+id;
  const [a, s, r] = await Promise.allSettled([getJSON(base, 15000), getJSON(base+'/stats', 15000), getJSON(`https://sports.core.api.espn.com/v2/sports/mma/athletes/${id}/records`, 10000)]);
  if (a.status !== 'fulfilled') throw new Error('athlete');
  const A = a.value.athlete || {}, map = a.value.eventsMap || {};
  const rs = Object.fromEntries(((r.value?.items||[]).find(x=>x.type==='total') || r.value?.items?.[0] || {}).stats?.map(x => [x.name, x.value]) || []);
  const sumTxt = (A.statsSummary?.statistics||[]).find(x => x.name==='wins-losses-draws')?.displayValue || '';
  const [sw, sl, sd] = sumTxt.split('-').map(Number);
  const w = rs.wins ?? sw ?? 0, l = rs.losses ?? sl ?? 0;
  const rec = { w, l, d: rs.draws ?? sd ?? 0, nc: rs.noContests || 0, ko: rs.tkos || 0, sub: rs.submissions || 0, lko: rs.tkoLosses || 0, lsub: rs.submissionLosses || 0, tw: rs.titleWins || 0, tl: rs.titleLosses || 0 };
  rec.dec = Math.max(0, w - rec.ko - rec.sub); rec.ldec = Math.max(0, l - rec.lko - rec.lsub);
  const hist = (a.value.events||[]).map(u => map[u]).filter(x => x && x.gameResult).map(x => ({
    res: x.gameResult, opp: x.opponent?.displayName || '', oppId: x.opponent?.id || '', date: x.gameDate, ev: x.name || '',
    method: espnMethod(x.status?.result), rd: x.status?.period || '', time: x.status?.displayClock || '', title: !!x.titleFight }));
  const st = { n:0, ssl:0, ssa:0, kd:0, tdl:0, tda:0, sm:0 };
  (s.value?.categories||[]).forEach(c => {
    const ix = Object.fromEntries((c.labels||[]).map((l,i) => [l.trim(), i]));
    (c.statistics||[]).forEach((row, i) => {
      const v = k => ix[k] == null ? 0 : (parseFloat(row.stats[ix[k]]) || 0);
      if ('SSL' in ix) { st.n++; st.ssl += v('SSL'); st.ssa += v('SSA'); st.kd += v('KD'); }
      if ('TDL' in ix) { st.tdl += v('TDL'); st.tda += v('TDA'); }
      if ('SM' in ix) st.sm += v('SM');
    });
  });
  const dob = A.displayDOB ? `${A.age ? A.age+'세 · ' : ''}${A.displayDOB}` : A.age ? A.age+'세' : '';
  const bio = [['키', A.displayHeight], ['체중', A.displayWeight], ['리치', A.displayReach], ['나이', dob], ['스탠스', STANCE[A.stance?.text] || A.stance?.text],
    ['체급', wc(A.weightClass?.text)], ['소속팀', A.association?.name], ['스타일', A.displayFightingStyle], ['국적', A.citizenship || A.flag?.alt]];
  return cacheDetail(key, { at:Date.now(), src:'ESPN', sum: rec.w||rec.l ? `${rec.w}-${rec.l}-${rec.d}` : sumTxt, rec, hist, st, bio, nick:A.nickname || '' });
}
const DEC = { unanimous:'만장일치', split:'스플릿', majority:'다수' };
function espnMethod(r){
  const n = String(r?.name||'').toLowerCase(), d = String(r?.displayName||'');
  if (/^kotko|^ko|^tko/.test(n)) return 'KO/TKO';
  if (/^sub/.test(n)) return '서브미션';
  if (/^dec/.test(n) || /^decision/i.test(d)) { const k = Object.keys(DEC).find(k => d.toLowerCase().includes(k)); return '판정' + (k ? ` (${DEC[k]})` : ''); }
  if (/draw/.test(n)) return '무승부';
  if (/^dq|disq/.test(n)) return '실격';
  if (/contest/.test(n)) return 'NC';
  return d;
}
const shDate = s => { const m = /([A-Za-z]{3}) \/ (\d{1,2}) \/ (\d{4})/.exec(s||''); const mo = m && MON[m[1]]; return mo ? `${m[3]}-${String(mo).padStart(2,'0')}-${m[2].padStart(2,'0')}` : ''; };
function sherdogDetail(fid){
  const p = BC.fighters[fid]; if (!p) return null;
  const rec = { w:p.w, l:p.l, d:p.d, nc:p.nc, ko:p.ko, sub:p.sub, dec:p.dec, lko:p.lko, lsub:p.lsub, ldec:p.ldec };
  const hist = (p.hist||[]).map(h => { const m = bcMethod(h.method); return { res: {win:'W',loss:'L',draw:'D',nc:'NC',no_contest:'NC'}[h.res] || '', opp:h.opp, oppId:'', date: shDate(h.date), ev:h.ev, method: m.k + (m.det ? ` (${m.det})` : ''), rd:h.rd, time:h.time, title:false }; }).filter(h => h.res);
  const bio = [['키', p.height ? `${p.height}${p.heightCm ? ` (${p.heightCm}cm)` : ''}` : ''], ['체중', p.weight], ['나이', p.age && p.age!=='N/A' ? `${p.age}세${p.born ? ' · '+p.born : ''}` : p.born], ['체급', wc(p.cls)], ['소속팀', p.team], ['국적', p.nat]];
  return { at:Date.now(), src:'Sherdog', sum:`${p.w}-${p.l}-${p.d}`, rec, hist, st:null, bio, nick:p.nick || '' };
}
async function wikiDetail(n, boxing){
  const key = 'w'+keyOf(n), hit = cachedDetail(key, 7*864e5); if (hit) return hit;
  const tries = [...new Set([WIKI_TITLE[n] || n, boxing ? n+' (boxer)' : n+' (fighter)'])];
  for (const t of tries) {
    let j; try { j = await getJSON(`https://en.wikipedia.org/w/api.php?action=parse&page=${encodeURIComponent(t)}&redirects=1&prop=text&section=0&format=json&formatversion=2&origin=*`); } catch { continue; }
    const box = new DOMParser().parseFromString(j.parse?.text || '', 'text/html').querySelector('.infobox'); if (!box) continue;
    box.querySelectorAll('style,sup,.noprint').forEach(x => x.remove());
    const R = {}, B = {}; let sec = '', grp = '';
    box.querySelectorAll('tr').forEach(tr => {
      const th = tr.querySelector('th'), td = tr.querySelector('td'); if (!th) return;
      const lab = clean(th.textContent).toLowerCase();
      if (!td) { sec = lab; grp = ''; return; }
      const val = clean(td.textContent);
      if (/record/.test(sec)) { if (/^(wins|losses)$/.test(lab)) grp = lab; R[(/^by /.test(lab) ? grp+' ' : '') + lab] = parseInt(val, 10) || 0; }
      else B[lab] = val;
    });
    if (!('wins' in R)) continue;
    const g = (...ks) => ks.map(k => R[k]).find(v => v != null) || 0;
    const rec = { w:g('wins'), l:g('losses'), d:g('draws'), nc:g('no contests'),
      ko: g('wins by knockout', 'wins by ko', 'win by ko', 'wins by ko/tko'), sub:g('wins by submission'), dec:g('wins by decision'),
      lko:g('losses by knockout', 'losses by ko', 'loss by ko'), lsub:g('losses by submission'), ldec:g('losses by decision') };
    const bio = [['키', B.height], ['리치', B.reach], ['나이', (b => { const d = /(\d{4})-(\d\d)-(\d\d)/.exec(b), a = d && [0, Math.floor((Date.now() - Date.UTC(+d[1], d[2]-1, +d[3])) / (365.2425*864e5))]; return d ? `${a ? a[1]+'세 · ' : ''}${d[1]}.${d[2]}.${d[3]}` : b.slice(0, 40); })(B.born||'')], ['스탠스', STANCE[B.stance] || B.stance], ['국적', B.nationality], ['체급', B.division ? wc(B.division.split(/[\s,(]{2,}/)[0]) : '']];
    return cacheDetail(key, { at:Date.now(), src:'위키백과', sum:`${rec.w}-${rec.l}-${rec.d}`, rec, hist:[], st:null, bio, boxing:/boxing/.test(Object.keys(R).join(' ')) || !!boxing });
  }
  return cacheDetail(key, { at:Date.now(), src:'', none:true });
}
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
function detailHTML(D, me){
  if (!D || D.none) return '';
  const r = D.rec || {}, bio = (D.bio||[]).filter(x => x[1]);
  const seg = (x, n, c) => x ? `<i class="${c}" style="width:${(x/n*100).toFixed(1)}%"></i>` : '';
  const bar = (lab, n, ko, sub, dec, cls) => n ? `<div class="brk ${cls}"><div class="bh"><b>${n}</b><span>${lab}</span></div>
      <div class="bar" role="img" aria-label="${lab} ${n}: KO/TKO ${ko}, 서브미션 ${sub}, 판정 ${dec}">${seg(ko,n,'ko')}${seg(sub,n,'sub')}${seg(dec,n,'dec')}</div>
      <div class="bl"><span><i class="ko"></i>${D.boxing?'KO':'KO/TKO'} ${ko}</span>${D.boxing?'':`<span><i class="sub"></i>서브미션 ${sub}</span>`}<span><i class="dec"></i>판정 ${dec}</span></div></div>` : '';
  const other = [r.d ? `무승부 ${r.d}` : '', r.nc ? `무효 ${r.nc}` : '', (r.tw || r.tl) ? `타이틀전 ${r.tw}승 ${r.tl}패` : ''].filter(Boolean).join(' · ');
  const decW = D.boxing ? Math.max(0, r.w - r.ko) : r.dec, decL = D.boxing ? Math.max(0, r.l - r.lko) : r.ldec;
  const st = D.st && D.st.n ? D.st : null;
  const res = x => x.res === 'W' ? '<b class="win">승</b>' : x.res === 'L' ? '<b style="color:var(--red)">패</b>' : x.res === 'D' ? '<b style="color:var(--muted)">무</b>' : '<b style="color:var(--muted)">NC</b>';
  const when = d => /^\d{4}-\d\d-\d\d/.test(d||'') ? `${d.slice(0,4)}.${d.slice(5,7)}.${d.slice(8,10)}` : esc(d||'');
  const hrow = x => `<button class="row hrow" data-f="${esc(x.opp)}"><span class="datebox" style="width:30px">${res(x)}</span><span class="main"><span class="t">vs ${nameHTML(x.opp)}</span>
      <span class="s">${x.title?'<span class="tt">타이틀전</span> · ':''}${x.method?esc(x.method)+' · ':''}${x.rd?`R${esc(x.rd)}${x.time?' '+esc(x.time):''} · `:''}${when(x.date)}${x.ev?' · '+esc(x.ev):''}</span></span>${chev}</button>`;
  const streak = (() => { const h = D.hist||[]; if (!h.length) return ''; const f = h[0].res; let n = 0; for (const x of h) { if (x.res === f) n++; else break; } return n >= 2 && (f==='W'||f==='L') ? `${n}연${f==='W'?'승':'패'}` : ''; })();
  return `${bio.length ? `<div class="card-sec">프로필</div><div class="bio">${bio.map(([k,v]) => `<div><small>${k}</small><b>${esc(v)}</b></div>`).join('')}</div>` : ''}
    ${(tg => tg.length ? `<div class="card-sec">기록으로 본 스타일</div><div class="pills pad">${tg.map(x => `<span class="pill ghost">${esc(x)}</span>`).join('')}</div>` : '')(styleTags(D))}
    ${(fm => fm.length ? `<div class="card-sec">최근 ${fm.length}경기</div><div class="formrow">${formHTML(fm)}<span>${(s => s && s.n >= 2 ? `${s.n}연${s.w?'승':'패'} 중` : '')(streakOf(D))}</span></div>` : '')(formOf(D))}
    ${(r.w || r.l) ? `<div class="card-sec">승패 내역${winRate(r) != null ? ` · 승률 ${winRate(r)}%` : ''}</div><div class="brkwrap">${bar('승', r.w, r.ko, r.sub||0, decW, 'w')}${bar('패', r.l, r.lko, r.lsub||0, decL, 'l')}${other||streak?`<p class="brk-o">${[streak, other].filter(Boolean).join(' · ')}</p>`:''}</div>` : ''}
    ${st ? `<div class="card-sec">경기 기록 · ESPN 집계 ${st.n}경기</div><div class="stats st4">
      <div class="stat"><b>${pct(st.ssl, st.ssa)}%</b><small>유효타 적중률</small></div>
      <div class="stat"><b>${(st.ssl/st.n).toFixed(1)}</b><small>경기당 유효타</small></div>
      <div class="stat"><b>${st.kd}</b><small>넉다운</small></div>
      <div class="stat"><b>${st.tdl}<span class="of">/${st.tda}</span></b><small>테이크다운</small></div>
      <div class="stat"><b>${st.tda ? pct(st.tdl, st.tda)+'%' : '—'}</b><small>테이크다운 성공률</small></div>
      <div class="stat"><b>${st.sm}</b><small>서브미션 시도</small></div></div>` : ''}
    ${(D.hist||[]).length ? `<div class="card-sec">전체 경기 기록 · ${D.hist.length}경기</div><div class="group">${D.hist.map(hrow).join('')}</div>` : ''}
    <p class="foot">상세 기록 출처: ${esc(D.src)}${D.src==='ESPN'?' (ESPN이 중계한 경기 기준)':''}.</p>`;
}

/* ───────── 데이터 로딩 */
const state = { upcoming:[], recent:[], live:[], lastSync:0, err:false, tab:'schedule',
  schedOrg:'all', year:NOW_Y, resOrg:'all', legendK:'all', fK:'all', q:'',
  chK:'ufc', favs: new Set(store.get('favs')||[]), seen: store.get('seen')||{} };

async function loadUpcoming(){
  const from = ymd(new Date(Date.now()-10*864e5)), to = ymd(new Date(Date.now()+200*864e5));
  const res = await Promise.allSettled(LIVE_LEAGUES.map(lg =>
    getJSON(`${API}${LEAGUES[lg].path}/scoreboard?dates=${from}-${to}&limit=200`).then(j => (j.events||[]).map(ev => put(norm(ev, lg))))
  ));
  const lo = Date.now() - 45*864e5, hi = Date.now() + 200*864e5;
  res.push(...await Promise.allSettled([loadBC().then(evs => evs.filter(e => { const t = new Date(e.date).getTime(); return t > lo && t < hi; }))]));
  const ok = res.filter(r=>r.status==='fulfilled').flatMap(r=>r.value);
  if (!ok.length && res.every(r=>r.status==='rejected')) throw new Error('feed');
  ok.sort((a,b)=>new Date(a.date)-new Date(b.date));
  const now = Date.now();
  state.live = ok.filter(e=>e.state==='in');
  state.upcoming = ok.filter(e=>e.state==='pre' && new Date(e.date).getTime() > now - 12*36e5);
  state.recent = ok.filter(e=>e.state==='post').reverse();
  store.set('upcoming', { at:now, events: ok });
  detectNewResults(ok);
}
function restoreUpcoming(){
  const c = store.get('upcoming'); if (!c) return false;
  const evs = c.events.map(put); const now = Date.now();
  evs.forEach(e => e.fights.forEach(f => [f.a,f.b].forEach(s => s.id && indexPerson(s, f.date||e.date))));
  state.live = evs.filter(e=>e.state==='in');
  state.upcoming = evs.filter(e=>e.state==='pre' && new Date(e.date).getTime() > now - 12*36e5);
  state.recent = evs.filter(e=>e.state==='post').reverse();
  state.lastSync = c.at; return true;
}
const yearMem = new Map();
async function loadYear(lg, y, force){
  const k = `y:${lg}:${y}`;
  if (!force && yearMem.has(k)) return yearMem.get(k);
  const cached = LEAGUES[lg].local ? null : store.get(k);
  const fresh = cached && (y < NOW_Y - 0 ? true : Date.now() - cached.at < 10*60e3);
  if (LEAGUES[lg].local) { const evs = (await loadBC(force)).filter(e => e.date.startsWith(String(y))); yearMem.set(k, evs); return evs; }
  if (cached && fresh && !force) { const evs = cached.events.map(put); yearMem.set(k, evs); return evs; }
  try {
    const j = await getJSON(`${API}${LEAGUES[lg].path}/scoreboard?dates=${y}&limit=300`, 20000);
    const evs = (j.events||[]).map(ev => put(norm(ev, lg)));
    yearMem.set(k, evs); store.set(k, { at:Date.now(), events:evs }); return evs;
  } catch (e) { if (cached) { const evs = cached.events.map(put); yearMem.set(k, evs); return evs; } throw e; }
}

/* 새로 끝난 경기 알림 */
function detectNewResults(evs){
  const first = !Object.keys(state.seen).length; const fresh = [];
  evs.forEach(e => e.fights.forEach(f => { if (f.done && !state.seen[f.id]) { state.seen[f.id] = 1; fresh.push(f); } }));
  const keys = Object.keys(state.seen); if (keys.length > 3000) keys.slice(0, keys.length-3000).forEach(k=>delete state.seen[k]);
  store.set('seen', state.seen);
  if (!first && fresh.length) {
    const f = fresh[fresh.length-1]; const w = f.a.w ? f.a : f.b.w ? f.b : null;
    toast(w ? `결과 업데이트 · ${disp(w.name)} 승${f.method?' ('+f.method+')':''}` : `결과 업데이트 · ${fresh.length}경기`);
  }
}

/* ───────── 표시 헬퍼 */
const KO_SUR = { Kim:'김',Lee:'이',Yi:'이',Rhee:'이',Park:'박',Pak:'박',Choi:'최',Choe:'최',Jung:'정',Jeong:'정',Chung:'정',Kang:'강',Cho:'조',Jo:'조',Yoon:'윤',Yun:'윤',Jang:'장',Chang:'장',Lim:'임',Im:'임',Han:'한',Oh:'오',Seo:'서',Suh:'서',Shin:'신',Sin:'신',Kwon:'권',Gwon:'권',Hwang:'황',Ahn:'안',An:'안',Song:'송',Yoo:'유',Yu:'유',Ryu:'류',Hong:'홍',Jeon:'전',Jun:'전',Ko:'고',Go:'고',Moon:'문',Mun:'문',Yang:'양',Son:'손',Bae:'배',Baek:'백',Paik:'백',Heo:'허',Huh:'허',Nam:'남',Noh:'노',Roh:'노',Ha:'하',Kwak:'곽',Seong:'성',Sung:'성',Cha:'차',Joo:'주',Ju:'주',Woo:'우',Ku:'구',Koo:'구',Gu:'구',Min:'민',Na:'나',Ra:'라',Jin:'진',Ji:'지',Eom:'엄',Um:'엄',Chae:'채',Won:'원',Cheon:'천',Bang:'방',Gong:'공',Hyun:'현',Ham:'함',Byun:'변',Yeom:'염',Yeo:'여',Chu:'추',Do:'도',So:'소',Seok:'석',Sun:'선',Seol:'설',Ma:'마',Gil:'길',Wi:'위',Pyo:'표',Myung:'명',Ki:'기',Ban:'반',Wang:'왕',Ok:'옥',In:'인',Maeng:'맹',Je:'제',Mo:'모',Tak:'탁',Yong:'용',Ye:'예',Kook:'국',Kuk:'국',Gwak:'곽',Shim:'심',Sim:'심',Seon:'선',You:'유',Yeon:'연',Hyeon:'현' };
const KO_SYL = { A:'아',Ah:'아',Ae:'애',Bi:'비',Bin:'빈',Bit:'빛',Bo:'보',Bok:'복',Bong:'봉',Bum:'범',Beom:'범',Byeol:'별',Byeong:'병',Byung:'병',Cha:'차',Chae:'채',Chan:'찬',Chang:'창',Cheol:'철',Chul:'철',Cheon:'천',Chi:'치',Chun:'춘',Choong:'충',Chung:'충',Da:'다',Dae:'대',Dam:'담',Deok:'덕',Duk:'덕',Do:'도',Dong:'동',Doo:'두',Du:'두',Eo:'어',Eui:'의',Ui:'의',Eun:'은',Ga:'가',Gang:'강',Geon:'건',Gun:'건',Geun:'근',Keun:'근',Gi:'기',Ki:'기',Gil:'길',Goo:'구',Gu:'구',Guk:'국',Kook:'국',Gook:'국',Kuk:'국',Gwang:'광',Kwang:'광',Gyeom:'겸',Gyeong:'경',Kyeong:'경',Kyung:'경',Gyo:'교',Kyo:'교',Gyu:'규',Kyu:'규',Gyun:'균',Kyun:'균',Ha:'하',Hae:'해',Haeng:'행',Hak:'학',Han:'한',Hee:'희',Hui:'희',Heon:'헌',Heum:'흠',Ho:'호',Hong:'홍',Hoon:'훈',Hun:'훈',Hwa:'화',Hwan:'환',Hwi:'휘',Hyang:'향',Hye:'혜',Hyeok:'혁',Hyuk:'혁',Hyeon:'현',Hyun:'현',Hyeong:'형',Hyung:'형',Hyo:'효',Il:'일',In:'인',Jae:'재',Je:'제',Ji:'지',Jin:'진',Jo:'조',Jong:'종',Joo:'주',Ju:'주',Jun:'준',Joon:'준',Jung:'정',Jeong:'정',Kang:'강',Kwon:'권',Mi:'미',Min:'민',Mo:'모',Moon:'문',Mun:'문',Myung:'명',Myeong:'명',Na:'나',Nam:'남',Ok:'옥',Pil:'필',Ra:'라',Rae:'래',Ran:'란',Ri:'리',Rim:'림',Rin:'린',Ryeong:'령',Ryong:'룡',San:'산',Sang:'상',Se:'세',Seo:'서',Seok:'석',Suk:'석',Seol:'설',Seon:'선',Sun:'선',Seong:'성',Sung:'성',Seop:'섭',Sub:'섭',Seung:'승',Shin:'신',Si:'시',Sik:'식',Sol:'솔',Song:'송',Soo:'수',Su:'수',Soon:'순',Tae:'태',Taek:'택',Tak:'탁',Wan:'완',Wi:'위',Won:'원',Woo:'우',Wook:'욱',Uk:'욱',Woon:'운',Woong:'웅',Ung:'웅',Ye:'예',Yeo:'여',Yeol:'열',Yeon:'연',Yeop:'엽',Yup:'엽',Yerin:'예린',Yong:'용',Yoo:'유',Yu:'유',Yoon:'윤',Yun:'윤',Young:'영',Yeong:'영',Yul:'율',Ku:'구',Yui:'의',Un:'운',Kyoel:'결',Gyeol:'결',Joong:'중',Ug:'욱',Gwan:'관',Kwan:'관',Gon:'곤',Kon:'곤',Ik:'익',Pyo:'표',Nak:'낙',Mok:'목',Myeung:'명',Pyoung:'평',Pyeong:'평' };
const KO_CACHE = new Map();
function korName(n){
  if (!n) return '';
  if (KO_CACHE.has(n)) return KO_CACHE.get(n);
  let r = (window.BC_KO||{})[n] || '';
  if (!r) {
    const t = n.replace(/-/g, ' ').split(/\s+/).map(x => x.charAt(0).toUpperCase() + x.slice(1).toLowerCase());
    const nat = BC.fighters[BC.byName.get(keyOf(n))]?.nat;
    const sur = KO_SUR[t[t.length-1]], given = t.slice(0, -1).map(x => KO_SYL[x]);
    if (t.length >= 2 && t.length <= 4 && sur && given.every(Boolean) && (!nat || nat === 'South Korea')) r = sur + given.join('');
  }
  KO_CACHE.set(n, r); return r;
}
const KO_MAP = new Map(Object.entries(window.KO_NAMES||{}).map(([k,v]) => [keyOf(k), v]));
const disp = n => famous(n)?.ko || KO_MAP.get(keyOf(n)) || korName(n) || n;
function nameHTML(n, { tag=false, en=false } = {}){
  const f = famous(n);
  const belt = isChamp(n) ? '<span class="belt" title="현 챔피언" aria-label="현 챔피언">C</span>' : '';
  if (!f) { const ko = KO_MAP.get(keyOf(n)) || korName(n), b = bcInfo(n);
    return `<span class="fname">${esc(ko || n)}</span>${b?.famous ? '<span class="mark" aria-hidden="true"></span>' : ''}${belt}${tag && b?.tag ? `<span class="tag">${esc(b.tag)}</span>` : ''}${en && ko ? `<span class="s" style="display:block">${esc(n)}${b?.nick ? ` "${esc(b.nick)}"` : ''}</span>` : ''}`; }
  return `<span class="fname">${esc(f.ko)}</span><span class="mark" title="${esc(f.tag)}" aria-hidden="true"></span>${belt}${tag?`<span class="tag">${esc(f.tag)}</span>`:''}${en?`<span class="s" style="display:block">${esc(n)}${f.nick?` "${esc(f.nick)}"`:''}</span>`:''}`;
}
const shot = id => id ? `https://a.espncdn.com/i/headshots/mma/players/full/${id}.png` : '';
function avatar(n, id){
  const f = famous(n), p = PEOPLE.get(keyOf(n)); id = id || f?.id || p?.id || PROS.get(keyOf(n))?.id || KORS.get(keyOf(n))?.id;
  const uf = !id && (UFC.photos||{})[n];
  const ini = esc((disp(n)||'?').replace(/[^\p{L}]/gu,'').slice(0,1));
  const bi = !id && bcImg(n);
  const src = id ? shot(id) : uf || bi || (WIKI_OK.has(keyOf(n)) ? wikiImg(n) : '');
  return `<span class="avatar">${ini}<img ${src?`src="${esc(src)}"`:''} class="${uf?'uf':id||bi?'':'wk'}${bi?' sd':''}" ${id||uf?'':'data-wk="1"'} data-pname="${esc(n)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="__imgFail(this)"></span>`;
}
const orgBadge = lg => `<span class="org ${lg}">${esc(LEAGUES[lg]?.label || (lg==='boxing'?'복싱':lg))}</span>`;
const mClass = m => /KO|TKO/.test(m) ? 'mthd ko' : /서브미션/.test(m) ? 'mthd sub' : 'mthd';
const WCL = Object.fromEntries(Object.entries(WC).map(([k,v]) => [k.toLowerCase(), v]));
const wc = s => { const c = /^(\d+)\s*lb\s*catchweight$/i.exec(String(s||'')); return c ? `계약 체중 ${c[1]}lb` : WC[s] || WCL[String(s||'').toLowerCase()] || s; };
function resultLine(f){
  if (f.state==='in') return `<span class="live">LIVE</span> <span>${f.rd?f.rd+'라운드':'진행 중'}</span>`;
  if (!f.done) return '';
  const w = f.a.w ? f.a : f.b.w ? f.b : null;
  const m = f.method || (w ? '' : '무승부/NC');
  return `${w?`<span class="win">${esc(disp(w.name))} 승</span>`:''}${m?`<span class="${mClass(m)}">${esc(m)}</span>`:''}${f.det?`<span>${esc(f.det)}</span>`:''}${f.rd?`<span>R${f.rd} ${esc(f.clk)}</span>`:''}`;
}
const chev = '<svg class="chev" viewBox="0 0 8 13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m1.5 1.5 5 5-5 5"/></svg>';
const star = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="m12 3 2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.8z"/></svg>';
const starO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="m12 3 2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.8z"/></svg>';

function eventRow(e, { results=false } = {}){
  const m = mainOf(e); const d = new Date(e.date);
  const leg = e.fights.some(f=>f.legend);
  const tb = m ? titleOf(m, e) : null;
  let sub;
  if (e.state==='in') sub = `<span class="live">LIVE</span> ${esc(e.city||e.venue)}`;
  else if (results || e.state==='post') { const w = m && (m.a.w?m.a:m.b.w?m.b:null); sub = m ? (w ? `${esc(disp(w.name))} 승${m.method?' · '+esc(m.method):''}` : (m.done ? '무승부/NC' : esc(e.venue))) : esc(e.venue); }
  else { const dd = Math.ceil((new Date(kst(d,{year:'numeric',month:'2-digit',day:'2-digit'}).replace(/\. ?/g,'-').replace(/-$/,'')+'T00:00:00+09:00') - new Date(kst(Date.now(),{year:'numeric',month:'2-digit',day:'2-digit'}).replace(/\. ?/g,'-').replace(/-$/,'')+'T00:00:00+09:00')) / 864e5);
    sub = `<span class="dday${dd<=7?' soon':''}">${dd<=0?'오늘':'D-'+dd}</span>${kst(d,{hour:'numeric',minute:'2-digit'})} KST${m && m.a.name!=='미정' ? ` · ${esc(disp(m.a.name))} vs ${esc(disp(m.b.name))}` : ''} · ${esc(placeKo(e.city)||e.venue||'장소 미정')}`; }
  return `<button class="row" data-ev="${e.lg}:${e.id}">
    <span class="datebox"><b>${kst(d,{day:'numeric'}).replace('일','')}</b><small>${kst(d,{weekday:'short'})}</small></span>
    <span class="main"><span class="t">${orgBadge(e.lg)} ${esc(evName(e))}</span><span class="s">${tb?`<span class="tt">${esc(tb.k)}</span> · `:''}${leg?'<span class="lgd">레전드 매치</span> · ':''}${sub}</span></span>${chev}</button>`;
}
/* 인기 매치 카드 */
const dayKey = d => kst(d, { year:'numeric', month:'2-digit', day:'2-digit' });
function dayLabel(d){ const k = dayKey(d), now = Date.now(); return k === dayKey(now) ? '오늘' : k === dayKey(now - 864e5) ? '어제' : k === dayKey(now + 864e5) ? '내일' : ''; }
function popCard(e, f){
  const t = titleOf(f, e), w = f.done ? (f.a.w ? f.a : f.b.w ? f.b : null) : null;
  const side = s => `<div class="${w && w!==s ? 'lost' : ''}">${avatar(s.name, s.id)}<div class="n">${nameHTML(s.name)}</div><div class="r">${rankBadge(s.name)}${recOf(s.name, s.rec, s.id)}</div></div>`;
  const dl = dayLabel(f.date || e.date), hot = f.state === 'in' || dl === '오늘', nw = state.favNew?.[muKey(e, f)] && !f.done;
  return `<button class="pc${hot ? ' hot' : ''}${f.state === 'in' ? ' on-air' : ''}" data-mu="${muKey(e, f)}">
    <div class="pm">${orgBadge(e.lg)}${nw ? '<span class="new-tag">NEW</span>' : ''}${f.state==='in' ? '<span class="live">LIVE</span>' : dl ? `<span class="when-tag${hot ? ' on' : ''}">${dl}</span>` : ''}<span>${kst(f.date||e.date,{month:'numeric',day:'numeric',weekday:'short'})}</span><span>· ${esc(wc(f.wc))}</span></div>
    <div class="duo">${side(f.a)}<span class="vs">VS</span>${side(f.b)}</div>
    ${storyOf(f) ? `<div class="sl">${esc(storyOf(f).h)}</div>` : ''}${wpMini(e, f, 'pc-wp')}<div class="foot2">${pickBadge(e, f)}${titleBadge(t)}${f===mainOf(e)&&!t?'<span class="mthd">메인 이벤트</span>':''}${f.done?resultLine(f):''}</div></button>`;
}
function popularOf(evs, { done, top = 0 } = {}){
  const out = [];
  evs.forEach(e => e.fights.forEach((f, i) => { if ((done === undefined || f.done === done) && f.a.name!=='미정') { const s = popScore(f, e); if (s >= 2 || i >= e.fights.length - top) out.push({ e, f, s }); } }));
  return out;
}
/* 인기 매치: 진행 중 · 오늘(방금 끝난 경기 포함) 먼저, 그다음 다가오는 경기. 피드가 갱신될 때마다 자동으로 다시 계산 */
function popularNow(live, recent, up, skip){
  const fresh = recent.filter(e => Date.now() - new Date(e.date).getTime() < 40*36e5 || dayLabel(e.date) === '오늘');
  const order = x => x.e.fights.length - x.e.fights.indexOf(x.f);
  const now = popularOf([...live, ...fresh], { top:3 }).filter(x => x.f !== skip)
    .sort((a,b) => (b.f.state==='in') - (a.f.state==='in') || new Date(b.e.date) - new Date(a.e.date) || order(a) - order(b));
  const next = popularOf(up.slice(0, 12), { done:false }).filter(x => x.f !== skip)
    .sort((a,b) => new Date(a.f.date||a.e.date) - new Date(b.f.date||b.e.date) || b.s - a.s);
  const soon = next.filter(x => dayLabel(x.f.date||x.e.date) === '오늘');
  return { list: [...now, ...soon, ...next.filter(x => !soon.includes(x))].slice(0, 20), today: now.length + soon.length };
}
function popStrip(list){
  if (!list.length) return '';
  const arrow = (dir, label, d) => `<button class="nav ${dir}" data-scroll="${d}" aria-label="${label}" ${d<0?'hidden':''}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="${d<0?'m14.5 6-6 6 6 6':'m9.5 6 6 6-6 6'}"/></svg></button>`;
  return `<div class="strip">${arrow('prev','이전 경기',-1)}<div class="pop">${list.map(x=>popCard(x.e, x.f)).join('')}</div>${arrow('next','다음 경기',1)}</div>`;
}
/* 마우스로도 가로 목록을 넘길 수 있게: 화살표 · 휠 · 드래그 */
function syncArrows(sc){
  const st = sc.closest('.strip'); if (!st) return;
  const max = sc.scrollWidth - sc.clientWidth - 2;
  st.querySelector('.nav.prev').hidden = sc.scrollLeft <= 2;
  st.querySelector('.nav.next').hidden = sc.scrollLeft >= max;
}
const HSCROLL = '.pop, .chips';
document.addEventListener('scroll', e => { if (e.target.matches?.('.pop')) syncArrows(e.target); }, true);
document.addEventListener('wheel', e => {
  const sc = e.target.closest?.(HSCROLL); if (!sc || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
  const max = sc.scrollWidth - sc.clientWidth; if (max <= 0) return;
  const next = Math.max(0, Math.min(max, sc.scrollLeft + e.deltaY));
  if (next === sc.scrollLeft) return;
  e.preventDefault(); sc.scrollLeft = next;
}, { passive:false });
(() => { let sc = null, x0 = 0, l0 = 0, moved = false;
  document.addEventListener('pointerdown', e => { moved = false; if (e.pointerType !== 'mouse' || e.button !== 0 || e.target.closest('[data-scroll]')) return; sc = e.target.closest(HSCROLL); if (!sc) return; x0 = e.clientX; l0 = sc.scrollLeft; });
  document.addEventListener('pointermove', e => { if (!sc) return; const dx = e.clientX - x0; if (!moved && Math.abs(dx) > 6) { moved = true; sc.classList.add('dragging'); } if (moved) sc.scrollLeft = l0 - dx; });
  document.addEventListener('pointerup', () => { if (sc) sc.classList.remove('dragging'); sc = null; });
  document.addEventListener('click', e => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
})();
function initStrips(){ document.querySelectorAll('.strip .pop').forEach(syncArrows); }
function groupByMonth(list, rowFn){
  let out = '', cur = '';
  list.forEach(x => { const m = kst(x.date, { year:'numeric', month:'long' }); if (m !== cur) { if (cur) out += '</div>'; cur = m; out += `<div class="month">${m}</div><div class="group">`; } out += rowFn(x); });
  return out + (cur ? '</div>' : '');
}

/* ───────── 일정 탭 */
function renderSchedule(){
  const orgs = ['all', ...SCHED_ORGS];
  const cnt = lg => state.upcoming.filter(e => lg==='all' || e.lg===lg).length;
  $('#schedOrgs').innerHTML = orgs.map(o => `<button class="chip" aria-pressed="${state.schedOrg===o}" data-sorg="${o}">${o==='all'?'전체':LEAGUES[o].label}<span class="n">${cnt(o)}</span></button>`).join('');
  const f = e => state.schedOrg==='all' || e.lg===state.schedOrg;
  const live = state.live.filter(f), up = state.upcoming.filter(f), recent = state.recent.filter(f);
  let heroEv = live[0], heroF = null;
  if (!heroEv) for (const [x, y] of (window.FEATURED||[])) {
    for (const e of up) { const f = e.fights.find(f => (keyOf(f.a.name)===keyOf(x) && keyOf(f.b.name)===keyOf(y)) || (keyOf(f.a.name)===keyOf(y) && keyOf(f.b.name)===keyOf(x))); if (f) { heroEv = e; heroF = f; break; } }
    if (heroEv) break;
  }
  if (!heroEv) { let best = null;
    up.filter(e => new Date(e.date) - Date.now() < 45*864e5).forEach(e => e.fights.forEach(f => { if (f.a.name === '미정') return; const sc = popScore(f, e) + (storyOf(f) ? 2 : 0); if (!best || sc > best.sc) best = { e, f, sc }; }));
    if (best && best.sc >= 4) { heroEv = best.e; heroF = best.f; } }
  heroEv = heroEv || up.find(e => mainOf(e));
  const heroFight = heroEv ? (heroF || mainOf(heroEv)) : null;
  const { list: pop, today: popToday } = popularNow(live, recent, up, heroFight);
  const mine = favFights().filter(x => state.schedOrg === 'all' || x.e.lg === state.schedOrg);
  $('#heroWrap').innerHTML = (heroEv ? poster(heroEv, heroFight) : '') +
    (mine.length ? `<div class="section-h"><h2>내 선수 경기</h2><button class="s" data-goto="fighters" data-fk2="fav">즐겨찾기 ${state.favs.size}명</button></div>${popStrip(mine)}` : !state.favs.size ? `<button class="hint" data-goto="fighters"><span class="hint-i">${star}</span><span><b>좋아하는 선수를 즐겨찾기해 보세요</b><small>경기가 잡히는 대로 여기에 먼저 띄워 드려요</small></span>${chev}</button>` : '') +
    (pop.length ? `<div class="section-h"><h2>인기 매치</h2><span>${popToday ? `오늘·최근 결과 ${popToday} · ` : ''}총 ${pop.length}경기</span></div>${popStrip(pop)}` : '');
  $('#liveWrap').innerHTML = live.length > 1 ? `<div class="section-h"><h2>지금 진행 중</h2></div><div class="group">${live.map(e=>eventRow(e)).join('')}</div>` : '';
  const rest = up.filter(e => e !== heroEv);
  $('#upcomingWrap').innerHTML = `<div class="section-h"><h2>다가오는 대회</h2><span>${up.length}개 · 한국 시간</span></div>` +
    (rest.length ? groupByMonth(rest, e => eventRow(e)) : `<div class="empty"><b>${heroEv?'이후 일정은 곧 발표돼요':'예정된 대회가 없어요'}</b>다른 단체를 골라 보거나 잠시 뒤 새로고침해 주세요.</div>`);
  const boxing = [...LEGENDS.filter(l=>l.sport==='boxing'), ...BOXING_RESULTS].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,3);
  $('#recentWrap').innerHTML =
    (recent.length ? `<div class="section-h"><h2>최근 결과</h2><button class="s" data-goto="results" style="color:var(--blue);font-size:14px">모두 보기</button></div><div class="group">${recent.slice(0,4).map(e=>eventRow(e,{results:true})).join('')}</div>` : '') +
    (state.schedOrg==='all' ? `<div class="section-h"><h2>복싱</h2><span>주요 경기 기록</span></div><div class="group">${boxing.map(boxRow).join('')}</div>
    <p class="foot">UFC·PFL·RIZIN 일정과 결과는 ESPN 공개 피드에서 자동으로 받아와요. 경기 중에는 30초, 평소에는 3분마다 새로 고칩니다. 블랙컴뱃은 Sherdog 기록을 6시간마다 받아와요${BC.updated?` (마지막 ${ago(new Date(BC.updated).getTime())})`:''}. 복싱은 실시간 피드가 없어 주요 경기만 직접 기록해요.</p>` : '');
  tickCountdown(); initStrips();
}
function poster(e, m = mainOf(e)){
  const live = e.state==='in', idx = e.fights.indexOf(m), n = e.fights.length;
  const slot = idx === n-1 ? '메인 이벤트' : idx === n-2 ? '코메인 이벤트' : '주목할 경기';
  const t = titleOf(m, e), when = m.date || e.date;
  const surOf = n => { const parts = n.split(' '); return parts.length>1 ? parts.slice(1).join(' ') : n; };
  const longest = Math.max(surOf(m.a.name).length, surOf(m.b.name).length);
  const fs = `style="font-size:min(${Math.min(44, Math.floor(300/Math.max(longest,6)))}px, ${Math.min(9.5, +(70/Math.max(longest,6)).toFixed(2))}vw)"`;
  const sur = n => `<span class="sur" ${fs}>${esc(surOf(n))}</span>`;
  const face = (s, cls) => { const id = s.id || PEOPLE.get(keyOf(s.name))?.id, src = id ? shot(id) : bcImg(s.name);
    return `<div class="face ${cls}">${src?`<img src="${esc(src)}" referrerpolicy="no-referrer" class="${id?'':'sd'}" alt="" onerror="this.insertAdjacentHTML('afterend','<span class=ph aria-hidden=true>${esc((s.name||'?')[0])}</span>');this.remove()">`:`<span class="ph" aria-hidden="true">${esc((s.name||'?')[0])}</span>`}</div>`; };
  const sm = s => { const f = famous(s.name), r = recOf(s.name, s.rec, s.id), rk = rankOf(s.name); return `<small>${esc(disp(s.name))}${f?`<br>${esc(f.tag)}`:s.country?`<br>${esc(s.country)}`:''}${r||rk?`<br><b style="font-family:var(--f-display);font-size:15px">${rk?(rk.r?'#'+rk.r+' · ':'C · '):''}${r||''}</b>`:''}</small>`; };
  const enter = !poster.shown; poster.shown = true;
  const sl = storyOf(m);
  return `<button class="poster ${enter?'enter':''} ${live?'is-live':''}" data-mu="${muKey(e, m)}" aria-label="${esc(disp(m.a.name))} 대 ${esc(disp(m.b.name))} 매치업 보기">
    <div class="halves"></div><div class="grain"></div>
    <div class="top">${live?'<span class="live">LIVE</span>':orgBadge(e.lg)}<span class="slot">${slot}</span>${t?`<span class="slot gold">${esc(t.k)}</span>`:''}<span class="when">${live?'지금 진행 중':kst(when,{month:'numeric',day:'numeric',weekday:'short'})}</span></div>
    <div class="faces">${face(m.a,'a')}${face(m.b,'b')}</div>
    <div class="vs" aria-hidden="true">VS</div>
    <div class="names"><div class="nm a">${sur(m.a.name)}${sm(m.a)}</div><div class="nm b">${sur(m.b.name)}${sm(m.b)}</div></div>
    ${wpMini(e, m, 'on-dark')}
    ${sl ? `<div class="sline"><b>${esc(sl.h)}</b><span>관전 포인트 보기</span></div>` : `<div class="sline"><span>관전 포인트 · 테일 오브 더 테이프 보기</span></div>`}
    <div class="bottom"><div class="ev"><b>${esc(evName(e))}</b>${esc(wc(m.wc))} ${m.rounds}라운드 · ${kst(when,{hour:'numeric',minute:'2-digit'})} KST</div>
    <div class="count" data-to="${when}" aria-label="남은 시간"><div><b data-u="d">0</b><small>일</small></div><div><b data-u="h">00</b><small>시간</small></div><div><b data-u="m">00</b><small>분</small></div><div><b data-u="s">00</b><small>초</small></div></div></div>
  </button>`;
}
function tickCountdown(){
  document.querySelectorAll('.count[data-to]').forEach(el => {
    let s = Math.max(0, (new Date(el.dataset.to) - Date.now())/1000);
    s = Math.floor(s); const d = Math.floor(s/86400); s -= d*86400; const h = Math.floor(s/3600); s -= h*3600; const m = Math.floor(s/60); s -= m*60;
    const set = (u, v) => { const b = el.querySelector(`[data-u=${u}]`); if (b && b.textContent !== v) b.textContent = v; };
    set('d', String(d)); set('h', String(h).padStart(2,'0')); set('m', String(m).padStart(2,'0')); set('s', String(s).padStart(2,'0'));
  });
}
function boxRow(b){
  const i = LEGENDS.includes(b) ? b.i : null;
  return `<button class="row" ${i!=null?`data-legend="${i}"`:`data-box="${BOXING_RESULTS.indexOf(b)}"`}>
    <span class="datebox"><b>${kst(dayISO(b.date),{day:'numeric'}).replace('일','')}</b><small>${b.date.slice(2,4)}.${b.date.slice(5,7)}</small></span>
    <span class="main"><span class="t">${orgBadge('boxing')} ${nameHTML(b.a)} <span style="color:var(--muted);font-weight:400">vs</span> ${nameHTML(b.b)}</span>
    <span class="s">${b.draw?'무승부':esc(disp(b.a))+' 승'} · ${esc(b.method)} ${b.round}R · ${esc(b.title)}${i!=null?' · <span class="lgd">레전드</span>':''}</span></span>${chev}</button>`;
}

/* ───────── 결과 탭 */
let resToken = 0;
function renderResultsChrome(){
  const ys = []; for (let y = NOW_Y; y >= FIRST_Y; y--) ys.push(y);
  $('#years').innerHTML = ys.map(y => `<button class="chip" aria-pressed="${state.year===y}" data-year="${y}">${y}</button>`).join('');
  const orgs = ['all','ufc','pfl','bellator','rizin','bc','boxing'].filter(o => o==='all'||o==='boxing'|| (LEAGUES[o].from<=state.year && (!LEAGUES[o].to||LEAGUES[o].to>=state.year)));
  if (!orgs.includes(state.resOrg)) state.resOrg = 'all';
  $('#resOrgs').innerHTML = orgs.map(o => `<button class="chip" aria-pressed="${state.resOrg===o}" data-rorg="${o}">${o==='all'?'전체':o==='boxing'?'복싱':LEAGUES[o].label}</button>`).join('');
}
async function renderResults(force){
  renderResultsChrome();
  const tok = ++resToken, y = state.year, o = state.resOrg, wrap = $('#resultsWrap');
  const lgs = (o==='all' ? Object.keys(LEAGUES) : o==='boxing' ? [] : [o]).filter(lg => LEAGUES[lg].from<=y && (!LEAGUES[lg].to||LEAGUES[lg].to>=y));
  if (lgs.some(lg => !yearMem.has(`y:${lg}:${y}`))) wrap.innerHTML = '<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>';
  const res = await Promise.allSettled(lgs.map(lg => loadYear(lg, y, force)));
  if (tok !== resToken) return;
  const evs = res.filter(r=>r.status==='fulfilled').flatMap(r=>r.value).filter(e => e.state!=='pre' && e.fights.length);
  const box = (o==='all'||o==='boxing') ? [...LEGENDS.filter(l=>l.sport==='boxing'), ...BOXING_RESULTS].filter(b => +b.date.slice(0,4)===y) : [];
  const items = [...evs.map(e=>({date:e.date, html:()=>eventRow(e,{results:true})})), ...box.map(b=>({date:dayISO(b.date), html:()=>boxRow(b)}))]
    .sort((a,b)=>new Date(b.date)-new Date(a.date));
  const failed = res.some(r=>r.status==='rejected');
  const legendCount = evs.reduce((n,e)=>n+e.fights.filter(f=>f.legend).length,0) + box.filter(b=>LEGENDS.includes(b)).length;
  const pops = popularOf(evs, { done:true }).filter(x => x.s >= 4).sort((a,b) => b.s - a.s || new Date(b.e.date) - new Date(a.e.date)).slice(0, 15);
  const titleCount = evs.reduce((n,e) => n + e.fights.filter(f => titleOf(f, e)).length, 0);
  try { settlePicks(); } catch {}
  const season = seasonHTML(evs, y);
  wrap.innerHTML = items.length
    ? (pops.length ? `<div class="section-h" style="margin-top:6px"><h2>${y}년 인기 매치</h2><span>${pops.length}경기</span></div>${popStrip(pops)}` : '') + season + `<div class="section-h" style="margin-top:${pops.length||season?22:6}px"><h2>${y}년</h2><span>${items.length}개 대회${titleCount?` · 타이틀전 ${titleCount}`:''}${legendCount?` · 레전드 ${legendCount}`:''}</span></div>` + groupByMonth(items, x => x.html()) + (failed?'<p class="foot">일부 단체의 기록을 불러오지 못했어요. 새로고침하면 다시 시도해요.</p>':'')
    : failed ? `<div class="empty"><b>기록을 불러오지 못했어요</b>인터넷 연결을 확인한 뒤 다시 시도해 주세요.<br><button data-retry="results">다시 시도</button></div>`
    : `<div class="empty"><b>${y}년 기록이 없어요</b>다른 연도나 단체를 골라 보세요.</div>`;
  initStrips();
}

/* ───────── UFC 한국어 사이트: 뉴스 · 랭킹 (GitHub Actions가 6시간마다 data/ufc.json으로 저장) */
const UFC = store.get('ufc') || { news:[], rankings:[], updated:'' };
let ufcAt = 0, ufcP = null;
async function loadUFC(force){
  if (!force && ufcAt && Date.now() - ufcAt < 10*60e3) return UFC;
  if (ufcP) return ufcP;
  ufcP = getJSON(`data/ufc.json?v=${Math.floor(Date.now()/6e5)}`, 12000).then(j => {
    Object.assign(UFC, { news:j.news||[], rankings:j.rankings||[], photos:j.photos||{}, updated:j.updated||'' });
    ufcAt = Date.now(); store.set('ufc', UFC); return UFC;
  }).finally(() => { ufcP = null; });
  return ufcP;
}
const rel = iso => { if (!iso) return ''; const d = (Date.now() - new Date(iso)) / 864e5; return d < 1 ? '오늘' : d < 2 ? '어제' : d < 7 ? `${Math.floor(d)}일 전` : kst(iso, { month:'long', day:'numeric' }); };
function renderNews(){
  const wrap = $('#newsWrap'), list = UFC.news || [];
  if (!list.length) { wrap.innerHTML = ufcP || !ufcAt ? '<div class="skeleton" style="height:220px"></div><div class="skeleton"></div><div class="skeleton"></div>' : `<div class="empty"><b>뉴스를 불러오지 못했어요</b>잠시 뒤 다시 시도해 주세요.<br><button data-retry="news">다시 시도</button></div>`; return; }
  const meta = n => `<span class="nk">${n.cat?`<span>${esc(n.cat)}</span>`:''}${n.date?`<time>${esc(rel(n.date))}</time>`:''}</span>`;
  const img = (n, eager) => n.img ? `<img src="${esc(n.img)}" alt="" ${eager?'':'loading="lazy"'} referrerpolicy="no-referrer" onerror="this.remove()">` : '';
  const card = (n, eager) => `<a class="news-lead" href="${esc(n.url)}" target="_blank" rel="noopener"><div class="im">${img(n, eager)}</div><div class="tx">${meta(n)}<h3>${esc(n.title)}</h3></div></a>`;
  const [lead, ...rest] = list, side = rest.slice(0, 6), more = rest.slice(6);
  wrap.innerHTML = `<div class="news-top">${card(lead, true)}<div class="news-list">${side.map((n,i) => `<a class="nrow" href="${esc(n.url)}" target="_blank" rel="noopener"><span class="nn">${i+2}</span><div>${meta(n)}<h4>${esc(n.title)}</h4></div><div class="im">${img(n)}</div></a>`).join('')}</div></div>
    ${more.length ? `<div class="news-grid">${more.map(n => card(n)).join('')}</div>` : ''}
    <p class="foot">출처: UFC 한국어 공식 사이트(kr.ufc.com). 제목과 사진만 모아 보여 주고, 기사는 UFC 사이트에서 열려요. 6시간마다 새 기사를 확인해요${UFC.updated?` · 마지막 확인 ${ago(new Date(UFC.updated).getTime())}`:''}.</p>`;
}

/* 블랙컴뱃 챔피언: 체급별 가장 최근 타이틀전 승자 */
const BC_ORDER = ['Flyweight','Bantamweight','Featherweight','Lightweight','Welterweight','Middleweight','Light Heavyweight','Heavyweight','Atomweight','Strawweight'];
function bcChamps(){
  const by = new Map();
  BC.evs.forEach(e => e.fights.forEach(f => { if (f.ttl && f.done && BC_ORDER.includes(f.wc)) (by.get(f.wc) || by.set(f.wc, []).get(f.wc)).push({ e, f }); }));
  return BC_ORDER.filter(w => by.has(w)).map(w => {
    const list = by.get(w).sort((a,b) => b.e.date.localeCompare(a.e.date));
    const top = list[0], win = top.f.a.w ? top.f.a : top.f.b.w ? top.f.b : null;
    let since = top.e.date, def = 0;
    if (win) for (const x of list.slice(1)) { const wn = x.f.a.w ? x.f.a : x.f.b.w ? x.f.b : null; if (wn && keyOf(wn.name) === keyOf(win.name)) { since = x.e.date; def++; } else break; }
    return { div:w, name: win?.name || '', since, def, hist: list.slice(0, 4), women: w === 'Atomweight' || w === 'Strawweight' };
  });
}

/* ───────── 챔피언 탭 */
const fmtSince = d => d ? `${d.slice(0,4)}.${d.slice(5,7)}.${d.slice(8,10)}` : '';
const DIVK = { "Men's Pound-for-Pound":'파운드 포 파운드', "Women's Pound-for-Pound":'여성 파운드 포 파운드' };
function champHead({ div, name, img, sub, meta, vacant }){
  const f = name && famous(name);
  const pic = img ? `<img src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">`
    : (() => { const a = avatar(name || '?'); const src = /src="([^"]+)"/.exec(a)?.[1]; return src ? `<img class="round" src="${src}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : `<span class="ini">${esc((disp(name)||'?')[0])}</span>`; })();
  return `<${vacant?'div':'button'} class="chead ${vacant?'vacant':''}" ${vacant?'':`data-f="${esc(name)}"`}>
    <div><div class="cdiv">${esc(div)}</div><div class="cn">${esc(vacant ? '공석' : name)}</div>${f?`<div class="ck">${esc(f.ko)}</div>`:''}<div class="cmeta">${esc(meta || 'Champion')}</div>${sub?`<div class="ck" style="color:var(--muted);font-weight:500;margin:-8px 0 14px">${sub}</div>`:''}</div>
    <div class="cimg">${vacant ? '' : pic}</div></${vacant?'div':'button'}>`;
}
const rkRow = r => `<li><button data-f="${esc(r.name)}"><span class="no">${r.rank}</span><span class="nm">${esc(disp(r.name))}${isChamp(r.name)?'<span class="belt">C</span>':''}</span>${r.chg?`<span class="ch ${r.chg>0?'up':'dn'}">${Math.abs(r.chg)}</span>`:r.new?'<span class="ch" style="color:var(--red)">NEW</span>':'<span></span>'}</button></li>`;
function renderChamps(){
  const k = state.chK, wrap = $('#champWrap');
  document.querySelectorAll('#chSeg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.k === k));
  if (k === 'ufc' && (UFC.rankings||[]).length) {
    const wk = n => CH.ufc && [...CH.ufc.men, ...CH.ufc.women].find(c => same(c.name, n));
    const col = g => {
      const p4p = g.p4p, c = g.champ, w = c && wk(c.name);
      const sub = !p4p && w ? `${fmtSince(w.since)}부터${w.def && w.def!=='0' ? ` · ${esc(w.def)}차 방어` : ''}` : '';
      const list = p4p ? g.list.slice(1, 11) : g.list.slice(0, 10);
      return `<div class="ccol">${champHead({ div: DIVK[g.div] || g.div, name: c?.name || '', img: c?.img, meta: p4p ? 'No. 1 Pound-for-Pound' : 'Champion', sub, vacant: !c })}
        <ol class="rk">${list.map(rkRow).join('')}</ol></div>`;
    };
    const men = UFC.rankings.filter(g => !/^Women|^여성/.test(g.div)), women = UFC.rankings.filter(g => /^Women|^여성/.test(g.div));
    wrap.innerHTML = `<div class="cgroup">남자<small>${men.filter(g=>!g.p4p).length}체급</small></div><div class="cgrid">${men.map(col).join('')}</div>
      <div class="cgroup">여자<small>${women.filter(g=>!g.p4p).length}체급</small></div><div class="cgrid">${women.map(col).join('')}</div>
      <p class="foot">UFC 공식 랭킹(kr.ufc.com)을 6시간마다 받아와요${UFC.updated?` · 마지막 확인 ${ago(new Date(UFC.updated).getTime())}`:''}. 화살표는 지난 발표 대비 순위 변화예요. 이름 옆 C 표시는 앱 어디서든 현 챔피언을 뜻해요.</p>`;
    return;
  }
  if (k === 'bc') {
    if (!BC.at) { wrap.innerHTML = '<div class="skeleton" style="height:160px"></div><div class="skeleton"></div>'; loadBC().then(() => state.chK==='bc' && state.tab==='champs' && renderChamps()).catch(() => { wrap.innerHTML = `<div class="empty"><b>블랙컴뱃 기록을 불러오지 못했어요</b><button data-retry="champs">다시 시도</button></div>`; }); return; }
    const list = bcChamps();
    const col = c => `<div class="ccol">${champHead({ div: wc(c.div), name: c.name, img: bcImg(c.name), meta:'Champion', sub: `${fmtSince(c.since)}부터${c.def ? ` · ${c.def}차 방어` : ''}` })}
      <ol class="rk">${c.hist.map(x => { const w = x.f.a.w ? x.f.a : x.f.b, l = w === x.f.a ? x.f.b : x.f.a;
        return `<li><button data-ev="bc:${esc(x.e.id)}"><span class="no" style="font-size:12px;color:var(--muted);white-space:nowrap">${x.e.date.slice(2,4)}.${x.e.date.slice(5,7)}</span><span class="nm">${esc(w.name)} <span style="color:var(--muted)">def.</span> ${esc(l.name)}</span><span class="ch" style="color:var(--muted)">${esc(x.f.method)}</span></button></li>`; }).join('')}</ol></div>`;
    const men = list.filter(c => !c.women), women = list.filter(c => c.women);
    wrap.innerHTML = `<div class="cgroup">남자<small>${men.length}체급</small></div><div class="cgrid">${men.map(col).join('')}</div>
      ${women.length ? `<div class="cgroup">여자<small>${women.length}체급</small></div><div class="cgrid">${women.map(col).join('')}</div>` : ''}
      <p class="foot">블랙컴뱃 타이틀전 기록(Sherdog)에서 체급별 가장 최근 승자를 챔피언으로 보여 줘요. 아래 목록은 그 체급의 최근 타이틀전이에요. 반납·박탈된 벨트는 바로 반영되지 않을 수 있어요.</p>`;
    applyWiki(); return;
  }
  if (k === 'ufc') {
    if (!CH.ufc) { wrap.innerHTML = CH.loading ? '<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>' : `<div class="empty"><b>챔피언 정보를 불러오지 못했어요</b>인터넷 연결을 확인한 뒤 다시 시도해 주세요.<br><button data-retry="champs">다시 시도</button></div>`; return; }
    const col = c => `<div class="ccol">${champHead({ div: wc(c.div), name: c.name, meta:'Champion', sub: `${fmtSince(c.since)}부터${c.def && c.def!=='0' ? ` · ${esc(c.def)}차 방어` : ''}` })}</div>`;
    wrap.innerHTML = `<div class="cgroup">남자<small>${CH.ufc.men.length}체급</small></div><div class="cgrid">${CH.ufc.men.map(col).join('')}</div>
      <div class="cgroup">여자<small>${CH.ufc.women.length}체급</small></div><div class="cgrid">${CH.ufc.women.map(col).join('')}</div>
      <p class="foot">위키백과 UFC 챔피언 목록 기준이에요. 공식 랭킹을 받아오면 체급별 순위도 함께 보여 줘요.</p>`;
    loadUFC().then(() => state.chK==='ufc' && state.tab==='champs' && UFC.rankings.length && renderChamps()).catch(() => {});
  } else {
    if (!CH.boxing) { wrap.innerHTML = CH.loading ? '<div class="skeleton"></div><div class="skeleton"></div>' : `<div class="empty"><b>챔피언 정보를 불러오지 못했어요</b><button data-retry="champs">다시 시도</button></div>`; return; }
    const ORG = ['WBA','WBC','IBF','WBO','The Ring'];
    wrap.innerHTML = CH.boxing.map(d => {
      const four = ['WBA','WBC','IBF','WBO'].map(b => d.belts[b] && keyOf(d.belts[b].name));
      const undisputed = four.every(x => x && x === four[0]);
      const rows = ORG.filter(b => b in d.belts).map(b => { const c = d.belts[b];
        return c ? `<li><button data-f="${esc(c.name)}" style="grid-template-columns:54px 1fr auto"><span class="bo ${b==='The Ring'?'ring':''}">${b==='The Ring'?'RING':b}</span><span class="nm">${esc(disp(c.name))}</span><span class="ch" style="color:var(--muted)">${esc(c.rec||'')}</span></button></li>`
                 : `<li><button disabled style="grid-template-columns:54px 1fr auto;cursor:default"><span class="bo">${b==='The Ring'?'RING':b}</span><span class="nm" style="color:var(--muted)">공석</span><span></span></button></li>`; }).join('');
      const bd = boxDiv(d.div);
      const lead = undisputed ? d.belts.WBA : (d.belts['The Ring'] || ['WBC','WBA','IBF','WBO'].map(b => d.belts[b]).find(Boolean));
      return `<div class="ccol">${lead ? champHead({ div:`${wc(bd.name)} · ${String(d.lbs || bd.lbs).split(' or ')[0]}`, name: lead.name, meta: undisputed ? 'Undisputed Champion' : d.belts['The Ring'] === lead ? 'The Ring Champion' : 'Champion' }) : champHead({ div: wc(bd.name), vacant:true })}<ol class="rk">${rows}</ol></div>`;
    }).join('');
    wrap.innerHTML = `<div class="cgroup">체급별 세계 챔피언<small>${CH.boxing.length}체급</small></div><div class="cgrid">${wrap.innerHTML}</div><p class="foot">위키백과 현역 복싱 세계 챔피언 목록을 6시간마다 받아와요. 4대 기구(WBA·WBC·IBF·WBO)를 한 명이 모두 가지면 언디스퓨티드예요.</p>`;
  }
  applyWiki();
}

/* ───────── 레전드 탭 */
function renderLegends(){
  const k = state.legendK;
  const list = LEGENDS.filter(l => k==='all' || l.sport===k).slice().sort((a,b)=>b.date.localeCompare(a.date));
  $('#legendSub').textContent = `${FIRST_Y}–${NOW_Y}, 다시 봐도 소름 돋는 ${LEGENDS.length}경기`;
  let html = '<div class="tl">', y = '';
  list.forEach(l => {
    const ly = l.date.slice(0,4); if (ly !== y) { y = ly; html += `<div class="tl-year">${ly}</div>`; }
    html += `<button class="lg" data-legend="${l.i}">
      <div class="lm">${orgBadge(l.sport==='boxing'?'boxing':'ufc').replace('>UFC<','>MMA<')}<span>${esc(l.org)}</span><span>· ${kst(dayISO(l.date),{month:'long',day:'numeric'})}</span></div>
      <div class="hook">${esc(l.hook)}</div>
      <div class="bout">${nameHTML(l.a)}<span class="def">${l.draw?'vs':'def.'}</span>${nameHTML(l.b)}</div>
      <div class="story">${esc(l.story)}</div>
      <div class="ft"><span class="${mClass(l.method)}">${esc(l.method)}</span><span class="mthd">${l.round}라운드${l.time?' '+esc(l.time):''}</span><span class="mthd">${esc(l.title)}</span></div>
    </button>`;
  });
  $('#legendWrap').innerHTML = html + '</div>';
}

/* ───────── 선수 탭 */
function upcomingPeople(){
  const m = new Map();
  state.upcoming.concat(state.live).forEach(e => e.fights.forEach(f => [f.a,f.b].forEach(s => { if (s.name!=='미정' && !m.has(keyOf(s.name))) m.set(keyOf(s.name), { ...s, ev:e, f }); })));
  return [...m.values()];
}
function fighterRow(n, extra){
  const f = famous(n), p = PEOPLE.get(keyOf(n)), fav = state.favs.has(keyOf(n));
  const sub = extra || (f ? `${f.nick?`"${esc(f.nick)}" · `:''}${esc(f.org)} ${esc(f.div)}` : esc(p?.country||''));
  return `<div class="row" style="padding-right:6px"><button class="row" data-f="${esc(n)}" style="padding:0;flex:1;min-width:0">${avatar(n)}<span class="main"><span class="t">${nameHTML(n,{tag:!!f})}${rankBadge(n)}</span><span class="s">${sub}${(r => r ? ` · ${r}` : '')(recOf(n, p?.rec, p?.id))}</span></span></button>
    <button class="fav" data-fav="${esc(n)}" aria-pressed="${fav}" aria-label="${esc(disp(n))} 즐겨찾기">${fav?star:starO}</button></div>`;
}
const BC_OPEN = new Set();
function bcRow(i){
  const fav = state.favs.has(keyOf(i.name)), ko = korName(i.name);
  return `<div class="row" style="padding-right:6px"><button class="row" data-f="${esc(i.name)}" style="padding:0;flex:1;min-width:0">${avatar(i.name)}<span class="main"><span class="t">${nameHTML(i.name, { tag:true })}</span>
    <span class="s" style="white-space:normal"><b style="color:var(--ink);font-family:var(--f-display);font-size:14.5px">${esc(i.rec || `${i.w}-${i.l}-${i.d}`)}</b> · 블랙컴뱃 ${i.w}승 ${i.l}패${i.tw ? ` · 타이틀전 ${i.tw}승` : ''}<br>${ko ? esc(i.name) : ''}${i.nick ? `${ko ? ' · ' : ''}"${esc(i.nick)}"` : ''}</span></span></button>
    <button class="fav" data-fav="${esc(i.name)}" aria-pressed="${fav}" aria-label="${esc(disp(i.name))} 즐겨찾기">${fav?star:starO}</button></div>`;
}
function renderBCFighters(match){
  if (!BC.at) { $('#fightersWrap').innerHTML = '<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>'; loadBC().then(() => state.fK === 'bc' && renderFighters()).catch(() => { $('#fightersWrap').innerHTML = '<div class="empty"><b>블랙컴뱃 선수 기록을 불러오지 못했어요</b>잠시 뒤 다시 시도해 주세요.</div>'; }); return; }
  const all = [...BCI.values()].filter(i => match(i.name, null, [korName(i.name), i.nick, i.tag, wc(i.wc)].join(' ')));
  const by = new Map(); all.forEach(i => (by.get(i.wc) || by.set(i.wc, []).get(i.wc)).push(i));
  const order = [...BC_ORDER, ...[...by.keys()].filter(w => !BC_ORDER.includes(w)).sort()];
  const q = state.q.trim();
  let html = `<p class="sub" style="margin-top:0">블랙컴뱃에 나온 선수 ${BCI.size}명. 빨간 사선은 챔피언·타이틀전 경험자·블랙컴뱃 4승 이상 선수예요.</p>`;
  order.filter(w => by.has(w)).forEach(w => {
    const list = by.get(w).sort((a,b) => b.score - a.score || b.last.localeCompare(a.last));
    const top = list.filter(i => i.famous), rest = list.filter(i => !i.famous), open = q || BC_OPEN.has(w) || !top.length;
    html += `<div class="section-h"><h2>${esc(wc(w))}</h2><span>${list.length}명${top.length ? ` · 주요 선수 ${top.length}명` : ''}</span></div>
      <div class="group">${(open ? list : top).map(bcRow).join('')}${!open && rest.length ? `<button class="row" data-bcopen="${esc(w)}" style="justify-content:center;font-weight:700;font-size:13.5px">선수 ${rest.length}명 더 보기</button>` : ''}</div>`;
  });
  if (!all.length) html = `<div class="empty"><b>"${esc(state.q)}"에 맞는 블랙컴뱃 선수가 없어요</b>한글·영문 이름이나 링네임으로 찾을 수 있어요.</div>`;
  $('#fightersWrap').innerHTML = html + `<p class="foot">선수 정보와 전적은 Sherdog 기록이에요. 한글 이름은 영문 표기를 바꾼 것이라 실제 이름과 한두 글자 다를 수 있어요. 링네임은 Sherdog에 등록된 표기 그대로예요.</p>`;
  applyWiki();
}
function renderFighters(){
  const q = keyOf(state.q).replace(/ /g,''), qRaw = state.q.trim().toLowerCase(), k = state.fK === 'mma' ? 'all' : state.fK;
  if (k === 'bc') return renderBCFighters((n, f, extra) => !qRaw || keyOf(n).replace(/ /g,'').includes(q) || String(extra||'').toLowerCase().includes(qRaw));
  const match = (n, f) => !qRaw || keyOf(n).replace(/ /g,'').includes(q) || (f && [f.ko,f.nick,f.tag,f.div,f.org].join(' ').toLowerCase().includes(qRaw)) || disp(n).replace(/ /g,'').includes(state.q.trim().replace(/ /g,'')) || (bcInfo(n)?.nick||'').toLowerCase().includes(qRaw);
  let html = '';
  const favs = [...state.favs].map(x => FIGHTERS.find(f=>keyOf(f.name)===x)?.name || PEOPLE.get(x)?.name || PROS.get(x)?.name || KORS.get(x)?.name || (BCI.get?.(x)?.name)).filter(Boolean).filter(n=>match(n,famous(n)));
  if ((k==='fav' || k==='all') && favs.length) {
    html += secH('즐겨찾기', `${favs.length}명`) + fgrid(favs.map(n => fcard(n)));
    const ff = favFights();
    html += secH('내 선수 경기', ff.length ? `${ff.length}경기 · 새 경기는 자동 추가` : '') + (ff.length ? popStrip(ff) : `<div class="empty"><b>잡힌 경기가 아직 없어요</b>즐겨찾기한 선수의 경기가 발표되면 여기와 일정 탭에 바로 떠요.</div>`);
  }
  if (k==='fav' && !favs.length) html += `<div class="empty"><b>즐겨찾기한 선수가 없어요</b>선수 카드의 별을 누르면 여기 모이고, 그 선수의 경기가 잡히는 대로 알려 드려요.</div>`;
  if (k !== 'fav') {
    const ups = k === 'boxing' ? [] : upcomingPeople().filter(s => !/^(미정|TBA|Opponent TBA)$/i.test(s.name)).map(s => ({ ...s, sc: promScore(s, s.f, s.ev) }));
    if (k === 'all') {
      const hot = ups.filter(s => s.sc >= 40 && match(s.name, famous(s.name))).sort((a,b) => b.sc - a.sc || new Date(a.ev.date) - new Date(b.ev.date));
      if (hot.length) html += secH('주목할 출전 선수', `${hot.length}명 · 랭킹·화제성 순`) + fgrid(hot.slice(0, state.moreHot ? 99 : 10).map(s => fcard(s.name, { id:s.id, rec:s.rec }))) + (hot.length > 10 && !state.moreHot ? `<button class="more-btn" data-more="Hot">${hot.length - 10}명 더 보기</button>` : '');
      const pros = (window.PROSPECTS||[]).filter(p => match(p.name));
      if (pros.length) html += secH('떠오르는 유망주', '신인·하위 랭커 중 주목할 선수') + fstrip(pros.map(p => fcard(p.name, { id:p.id, tag:p.tag, why:p.why, sub:'' })));
      const korSeen = new Set(), kor = [...FIGHTERS.filter(isKorFamous).map(f => f.name), ...(window.KOREANS||[]).map(x => x.name)].filter(n => { const d = disp(n); return !korSeen.has(d) && korSeen.add(d) && match(n, famous(n)); });
      if (kor.length) html += secH('코리안 파이터', `${kor.length}명`) + fstrip(kor.map(n => fcard(n)));
    }
    const stars = FIGHTERS.filter(f => (k === 'all' || f.sport === k) && match(f.name, f));
    const mma = stars.filter(f => f.sport === 'mma'), box = stars.filter(f => f.sport === 'boxing');
    if (mma.length) html += secH('MMA 레전드 & 스타', `${mma.length}명`) + fgrid(mma.map(f => fcard(f.name)));
    if (box.length) html += secH('복싱 레전드 & 스타', `${box.length}명`) + fgrid(box.map(f => fcard(f.name, { nx:false })));
    if (k !== 'boxing' && BC.at) {
      const bcTop = [...BCI.values()].filter(i => i.famous && (i.champ || i.tw) && match(i.name)).sort((a,b) => b.score - a.score);
      if (bcTop.length) html += `<div class="section-h"><h2>블랙컴뱃 챔피언 출신</h2><button class="s" data-fk="bc" style="font-size:13px">블랙컴뱃 전체 선수</button></div>` +
        fgrid(bcTop.map(i => fcard(i.name, { tag:i.tag || (i.champ ? '챔피언' : ''), rec:i.rec || `${i.w}-${i.l}-${i.d}`, nx:false, sub:`블랙컴뱃 ${i.w}승 ${i.l}패${i.tw ? ` · 타이틀전 ${i.tw}승` : ''}` })));
    }
    if (k === 'all') {
      const rest = ups.filter(s => s.sc < 40 && match(s.name));
      if (rest.length) {
        html += secH('그 밖의 출전 선수', `${rest.length}명 · 대회별`);
        if (state.moreRest || qRaw) {
          const byEv = new Map(); rest.sort((a,b) => new Date(a.ev.date) - new Date(b.ev.date)).forEach(s => { const key = s.ev.lg + s.ev.id; if (!byEv.has(key)) byEv.set(key, { e:s.ev, l:[] }); byEv.get(key).l.push(s); });
          html += [...byEv.values()].map(({ e, l }) => `<div class="evblk"><button class="evh" data-ev="${e.lg}:${e.id}">${orgBadge(e.lg)}<b>${esc(evName(e))}</b><span>${kst(e.date,{month:'numeric',day:'numeric'})}</span>${chev}</button><div class="mini">${l.map(miniRow).join('')}</div></div>`).join('');
        } else html += `<button class="more-btn" data-more="Rest">대회별로 ${rest.length}명 모두 보기</button>`;
      }
      if (qRaw) {
        const shown = new Set([...stars.map(f=>keyOf(f.name)), ...ups.map(s=>keyOf(s.name)), ...[...BCI.values()].filter(i => i.champ || i.tw).map(i => keyOf(i.name))]);
        const others = [...PEOPLE.values()].filter(p => !shown.has(keyOf(p.name)) && match(p.name)).slice(0,40);
        if (others.length) html += secH('기록 속 선수', `${others.length}명`) + fgrid(others.map(p => fcard(p.name)));
      }
    }
    if (!html) html = `<div class="empty"><b>"${esc(state.q)}"에 맞는 선수가 없어요</b>한글·영문 이름이나 별명으로 찾을 수 있어요.</div>`;
  }
  $('#fightersWrap').innerHTML = html;
  initStrips();
}

/* ───────── 시트 */
const sheetStack = [];
function openSheet(title, html, push=true){
  if (push) sheetStack.push({ title, html }); else sheetStack.splice(0, sheetStack.length, { title, html });
  drawSheet();
}
function drawSheet(){
  const top = sheetStack[sheetStack.length-1]; if (!top) return closeSheet();
  $('#sheetTitle').innerHTML = (sheetStack.length>1 ? `<button data-back style="margin-right:6px;color:var(--blue);font-weight:600" aria-label="뒤로">‹ 뒤로</button>` : '') + esc(top.title);
  $('#sheetBody').innerHTML = top.html; $('#sheetBody').scrollTop = 0;
  const sh = $('#sheet'); sh.classList.add('on'); sh.setAttribute('aria-hidden','false'); $('#scrim').classList.add('on');
  document.body.style.overflow = 'hidden'; setTimeout(()=>$('#sheetClose').focus({preventScroll:true}), 50);
}
function closeSheet(){
  sheetStack.length = 0; const sh = $('#sheet'); sh.classList.remove('on'); sh.setAttribute('aria-hidden','true');
  $('#scrim').classList.remove('on'); document.body.style.overflow = '';
}
function fightHTML(f, isMain, e){
  const side = (s, c) => { const lost = f.done && (f.a.w||f.b.w) && !s.w;
    return `<button class="side ${c} ${lost?'lost':''}" data-f="${esc(s.name)}">${avatar(s.name, s.id)}<span class="who"><span class="nm">${nameHTML(s.name)}${s.w?'<span class="wflag">승</span>':''}</span>
      <span class="rec">${rankBadge(s.name)}${s.flag?`<img src="${esc(s.flag)}" alt="${esc(s.country)}" loading="lazy">`:''}${recOf(s.name, s.rec, s.id) || '—'}</span></span></button>`; };
  return `<div class="fight">${f.legend?`<button class="legend-ribbon" data-legend="${f.legend.i}">레전드 매치</button>`:''}
    <div class="meta">${isMain?'<span class="mthd" style="background:var(--ink);color:var(--bg)">메인 이벤트</span>':''}${titleBadge(titleOf(f, e))}<span class="wc">${esc(wc(f.wc))}</span><span>${f.rounds}라운드</span></div>
    <div class="vsrow">${side(f.a,'a')}<span class="vsmid">VS</span>${side(f.b,'b')}</div>
    ${resultLine(f)?`<div class="result">${resultLine(f)}</div>`:''}
    ${e && f.a.name!=='미정' && f.b.name!=='미정' ? `<button class="mu-btn" data-mu="${muKey(e, f)}"><span>${storyOf(f) ? `<b>${esc(storyOf(f).h)}</b>` : ''}${f.done ? '경기 분석' : '관전 포인트'} · 테일 오브 더 테이프</span>${chev}</button>` : ''}${wpMini(e, f)}${e ? pickMini(muKey(e, f)) : ''}</div>`;
}
function openEvent(key){
  const e = EVENTS.get(key); if (!e) return;
  const fs = e.fights.slice().reverse();
  const when = kst(e.date,{year:'numeric',month:'long',day:'numeric',weekday:'short',hour:'numeric',minute:'2-digit'});
  const done = e.fights.filter(f=>f.done).length;
  const html = `<div class="hero">${e.state==='in'?'<span class="live">LIVE</span>':orgBadge(e.lg)}<h3>${esc(evName(e))}</h3>${evName(e)!==e.name?`<p class="en">${esc(e.name)}</p>`:''}
    <p>${when} KST</p><p>${esc([e.venue, placeKo(e.city)].filter(Boolean).join(' · '))}</p>${(e.tv||[]).length?`<p>미국 중계 · ${esc(e.tv.join(', '))}</p>`:''}
    ${e.state==='pre'?`<div class="ev-actions"><button class="chip" data-ics="${e.lg}:${e.id}"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><rect x="3.5" y="5" width="17" height="15.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>캘린더에 추가</button></div>`:''}</div>
    ${e.state==='pre'?`<div class="stats"><div class="stat"><b>${e.fights.length}</b><small>경기</small></div><div class="stat"><b>${Math.max(0,Math.ceil((new Date(e.date)-Date.now())/864e5))}</b><small>일 남음</small></div><div class="stat"><b>${e.fights.filter(f=>famous(f.a.name)||famous(f.b.name)).length}</b><small>스타 출전</small></div></div>`
    : `<div class="stats"><div class="stat"><b>${done}/${e.fights.length}</b><small>경기 종료</small></div><div class="stat"><b>${e.fights.filter(f=>/KO/.test(f.method)).length}</b><small>KO/TKO</small></div><div class="stat"><b>${e.fights.filter(f=>f.method==='서브미션').length}</b><small>서브미션</small></div></div>`}
    <div class="card-sec">대진표</div><div class="group">${fs.map((f,i)=>fightHTML(f, i===0, e)).join('') || '<div class="empty" style="margin:0;border:0">대진이 아직 발표되지 않았어요.</div>'}</div>
    ${e.state==='in'?'<p class="foot">경기 중에는 30초마다 자동으로 갱신돼요.</p>':''}`;
  openSheet(evName(e), html, $('#sheet').classList.contains('on'));
}
function legendHTML(l){
  const side = (n, c, w) => `<button class="side ${c} ${!l.draw&&!w?'lost':''}" data-f="${esc(n)}">${avatar(n)}<span class="who"><span class="nm">${nameHTML(n)}${w&&!l.draw?'<span class="wflag">승</span>':''}</span><span class="rec">${esc(famous(n)?.tag||'')}</span></span></button>`;
  return `<div class="hero"><span class="org ${l.sport==='boxing'?'boxing':'ufc'}">${l.sport==='boxing'?'복싱':'MMA'}</span>
    <h3 style="font-weight:900;font-size:28px;line-height:1.2;letter-spacing:-.03em">${esc(l.hook)}</h3>
    <p>${esc(l.org)} · ${kst(dayISO(l.date),{year:'numeric',month:'long',day:'numeric'})}</p></div>
    <div class="group"><div class="fight"><div class="meta"><span class="wc">${esc(l.title)}</span></div>
    <div class="vsrow">${side(l.a,'a',true)}<span class="vsmid">VS</span>${side(l.b,'b',false)}</div>
    <div class="result"><span class="${mClass(l.method)}">${esc(l.method)}</span><span>${l.round}라운드${l.time?' '+esc(l.time):''}</span></div></div></div>
    ${l.story?`<div class="note">${esc(l.story)}</div>`:''}`;
}
function openLegend(i){ const l = LEGENDS[i]; openSheet('레전드 매치', legendHTML(l), sheetStack.length>0 && $('#sheet').classList.contains('on')); }
function openBox(i){ const b = BOXING_RESULTS[i]; openSheet('복싱', legendHTML({ ...b, sport:'boxing', hook: disp(b.a)+' 승' }), false); }

function fightsOf(n){
  const k = keyOf(n), out = [];
  EVENTS.forEach(e => e.fights.forEach(f => { if (keyOf(f.a.name)===k || keyOf(f.b.name)===k) out.push({ e, f }); }));
  const seen = new Set();
  return out.filter(x => !seen.has(x.f.id) && seen.add(x.f.id)).sort((a,b)=>new Date(b.f.date||b.e.date)-new Date(a.f.date||a.e.date));
}
function openFighter(n){
  const f = famous(n), p = PEOPLE.get(keyOf(n)), k = keyOf(n), fav = state.favs.has(k);
  const all = fightsOf(n), next = all.filter(x=>!x.f.done && x.e.state!=='post').pop(), past = all.filter(x=>x.f.done);
  const legends = LEGENDS.filter(l => keyOf(l.a)===k || keyOf(l.b)===k);
  const titleFights = all.filter(x => x.f.done && titleOf(x.f, x.e)).length;
  const boxing = BOXING_RESULTS.filter(b => keyOf(b.a)===k || keyOf(b.b)===k);
  const wl = past.reduce((a,x)=>{ const me = keyOf(x.f.a.name)===k ? x.f.a : x.f.b; if (me.w) a.w++; else if (x.f.a.w||x.f.b.w) a.l++; return a; }, {w:0,l:0});
  const id = idOf(n, p?.id), fid = BC.byName.get(k), sd = fid && sherdogDetail(fid);
  const pre = sd || (id ? cachedDetail('e'+id, 12*36e5) : cachedDetail('w'+k, 7*864e5));
  const rec = pre?.sum || p?.rec || (f?.name==='Floyd Mayweather' ? '50-0-0' : f?.name==='Khabib Nurmagomedov' ? '29-0-0' : '');
  const pastRow = x => { const me = keyOf(x.f.a.name)===k ? x.f.a : x.f.b, op = me===x.f.a ? x.f.b : x.f.a;
    const r = me.w ? '<b class="win">승</b>' : (x.f.a.w||x.f.b.w) ? '<b style="color:var(--red)">패</b>' : '<b style="color:var(--muted)">무</b>';
    return `<button class="row" data-ev="${x.e.lg}:${x.e.id}"><span class="datebox" style="width:30px">${r}</span><span class="main"><span class="t">vs ${nameHTML(op.name)}</span><span class="s">${titleOf(x.f,x.e)?`<span class="tt">${esc(titleOf(x.f,x.e).k)}</span> · `:''}${x.f.method?esc(x.f.method)+' · ':''}${kst(x.e.date,{year:'numeric',month:'short',day:'numeric'})} · ${esc(evName(x.e))}</span></span>${chev}</button>`; };
  const nick = f?.nick || pre?.nick || bcInfo(n)?.nick, rk = rankOf(n), pid = idOf(n, p?.id), psrc = pid ? shot(pid) : bcImg(n);
  const html = `<div class="pf-hero">${psrc ? `<img class="cut ${pid?'':'sd'}" src="${esc(psrc)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : `<span class="ini" aria-hidden="true">${esc((disp(n)||'?')[0])}</span>`}
      <div class="pfx"><div class="pchips">${isChamp(n)?'<span class="pchip gold">현 챔피언</span>':''}${rk?`<span class="pchip">UFC ${esc(rk.div)} ${rk.r?'#'+rk.r:'챔피언'}</span>`:''}${f?`<span class="pchip red">${esc(f.tag)}</span>`:''}${bcInfo(n)?.tag && !(isChamp(n) && bcInfo(n).tag==='챔피언')?`<span class="pchip">${esc(bcInfo(n).tag)}</span>`:''}</div>
      <h3>${esc(disp(n))}${f||bcInfo(n)?.famous?'<span class="mark" aria-hidden="true"></span>':''}</h3>
      <div class="nick">${esc(n)}${nick?` · "${esc(nick)}"`:''}</div>
      <div class="pmeta">${p?.flag?`<img src="${esc(p.flag)}" alt="${esc(p.country)}">`:''}<span>${esc(f?`${f.org} ${f.div}`:[p?.country, bcInfo(n) ? '블랙컴뱃 '+wc(bcInfo(n).wc) : ''].filter(Boolean).join(' · '))}</span></div></div></div>
    <div class="pf-actions"><button class="chip" data-fav="${esc(n)}" aria-pressed="${fav}">${fav?'즐겨찾기됨':'+ 즐겨찾기'}</button><button class="chip" data-cmp="${esc(n)}">다른 선수와 비교</button></div>
    <div class="stats"><div class="stat"><b id="pfRec">${esc(rec||'—')}</b><small>통산 전적</small></div><div class="stat"><b>${rk ? (rk.r ? '#'+rk.r : 'C') : past.length?`${wl.w}-${wl.l}`:'—'}</b><small>${rk ? `UFC ${esc(rk.div)} 랭킹` : '앱 기록 승-패'}</small></div><div class="stat"><b>${titleFights || legends.length}</b><small>${titleFights ? '타이틀전(앱 기록)' : '레전드 매치'}</small></div></div>
    ${(b => b ? `<div class="note">블랙컴뱃 ${esc(wc(b.wc))}${b.tag ? ` · ${esc(b.tag)}` : ''}<br>블랙컴뱃 전적 ${b.w}승 ${b.l}패${b.d ? ` ${b.d}무` : ''}${b.tf ? ` · 타이틀전 ${b.tw}승 ${b.tf - b.tw}패` : ''} · 통산 ${esc(b.rec || '—')}</div>` : '')(bcInfo(n))}
    ${(CHAMP.get(k)||[]).length?`<div class="note champ-note">현 챔피언 · ${(CHAMP.get(k)||[]).map(c=>`${esc(c.org)} ${esc(wc(c.div))}`).join(', ')}</div>`:''}
    ${f?`<div class="note">${esc(f.note)}</div>`:''}
    ${profileHTML(n)}
    ${next?`<div class="card-sec">다음 경기</div><div class="group"><button class="row" data-mu="${muKey(next.e, next.f)}">${orgBadge(next.e.lg)}<span class="main"><span class="t">vs ${nameHTML(keyOf(next.f.a.name)===k?next.f.b.name:next.f.a.name)}</span><span class="s">${kst(next.e.date,{month:'long',day:'numeric',weekday:'short'})} · ${esc(evName(next.e))}</span></span>${chev}</button></div>`:''}
    ${legends.length?`<div class="card-sec">레전드 매치</div><div class="group">${legends.map(l=>`<button class="row" data-legend="${l.i}"><span class="main"><span class="t"><span class="lgd"></span>${esc(l.hook)}</span><span class="s">${esc(disp(l.a))} ${l.draw?'vs':'def.'} ${esc(disp(l.b))} · ${l.date.slice(0,4)}</span></span>${chev}</button>`).join('')}</div>`:''}
    <div id="pfDetail" data-k="${esc(k)}">${pre ? detailHTML(pre) : '<div class="card-sec">상세 기록</div><div class="skeleton" style="height:120px"></div>'}</div>
    ${past.length && !(pre?.hist||[]).length ?`<div id="pfPast"><div class="card-sec">최근 경기</div><div class="group">${past.slice(0,10).map(pastRow).join('')}</div></div>`:''}
    ${boxing.length?`<div class="card-sec">복싱 기록</div><div class="group">${boxing.map(boxRow).join('')}</div>`:''}
`;
  openSheet(disp(n), html, $('#sheet').classList.contains('on'));
  if (pre) return;
  const job = id ? espnDetail(id).catch(() => wikiDetail(n, f?.sport==='boxing')) : wikiDetail(n, f?.sport==='boxing');
  job.catch(() => null).then(D => {
    const box = $('#pfDetail'); if (!box || box.dataset.k !== k) return;
    box.innerHTML = D && !D.none ? detailHTML(D) : (past.length || legends.length ? '' : '<p class="foot">이 선수의 상세 기록을 찾지 못했어요.</p>');
    if (D?.sum && $('#pfRec')?.textContent === '—') $('#pfRec').textContent = D.sum;
    if ((D?.hist||[]).length) $('#pfPast')?.remove();
    applyWiki();
    const top = sheetStack[sheetStack.length-1]; if (top) top.html = $('#sheetBody').innerHTML;
  });
}

/* ───────── 스타일 · 스토리 · 랭킹 · 매치업 분석 */
const PROF = new Map(Object.entries(window.PROFILES||{}).map(([n,p]) => [keyOf(n), { ...p, name:n }]));
const profOf = n => PROF.get(keyOf(n));
const pairKey = (a, b) => [keyOf(a), keyOf(b)].sort().join('|');
const STORY = new Map((window.STORYLINES||[]).map(s => [pairKey(s.a, s.b), s]));
const storyOf = f => STORY.get(pairKey(f.a.name, f.b.name));
let RANK = new Map(), RANK_V = '';
function rankOf(n){
  const v = (UFC.updated||'') + (UFC.rankings||[]).length;
  if (RANK_V !== v) {
    RANK = new Map(); RANK_V = v;
    (UFC.rankings||[]).forEach(g => { if (g.p4p) return;
      if (g.champ) RANK.set(keyOf(g.champ.name), { div:g.div, r:0 });
      (g.list||[]).forEach(x => { const k = keyOf(x.name); if (!RANK.has(k)) RANK.set(k, { div:g.div, r:x.rank }); }); });
  }
  return RANK.get(keyOf(n));
}
const rankBadge = n => { const r = rankOf(n); if (r && !r.r && isChamp(n)) return ''; return r ? `<span class="rkb${r.r ? '' : ' c'}" title="UFC ${esc(r.div)} 랭킹">${r.r ? '#'+r.r : 'C'}</span>` : ''; };
const isKR = s => /korea/i.test(s?.country||'') || (!famous(s?.name) && !!korName(s?.name||''));

/* 기록으로 본 스타일 · 최근 폼 */
function styleTags(D){
  const r = D?.rec; if (!r || !r.w) return [];
  const t = [], w = r.w, ko = r.ko / w, sub = (r.sub||0) / w, dec = (r.dec||0) / w;
  if (ko >= .6) t.push('KO형 타격가'); else if (ko >= .4) t.push('한 방 있는 타격');
  if (sub >= .4) t.push('서브미션 스페셜리스트'); else if (sub >= .25) t.push('서브미션 위협');
  if (!D.boxing && dec >= .55) t.push('판정 운영형');
  const st = D.st; if (st && st.n >= 3) { if (st.tdl / st.n >= 1.8) t.push('레슬링 압박'); if (st.ssl / st.n >= 70) t.push('볼륨 타격'); if (st.ssa && st.ssl / st.ssa >= .55) t.push('높은 정확도'); }
  if (r.l === 0 && w >= 5) t.push('무패');
  else if (r.l >= 2 && !r.lko && !r.lsub && !D.boxing) t.push('피니시당한 적 없음');
  if (w + r.l >= 30) t.push('베테랑');
  return t;
}
const formOf = D => (D?.hist||[]).slice(0, 5).map(x => x.res);
const formHTML = (fm, rtl) => fm.length ? `<span class="form${rtl?' rtl':''}" aria-label="최근 ${fm.length}경기">${fm.map(r => `<i class="${r==='W'?'w':r==='L'?'l':'d'}">${r==='W'?'승':r==='L'?'패':r==='D'?'무':'NC'}</i>`).join('')}</span>` : '';
function streakOf(D){ const h = D?.hist||[]; if (!h.length) return null; const f = h[0].res; let n = 0; for (const x of h) { if (x.res === f) n++; else break; } return (f==='W'||f==='L') ? { w: f==='W', n } : null; }
const bioVal = (D, k) => { const v = (D?.bio||[]).find(b => b[0] === k)?.[1] || ''; return /^[-–—\s]*$/.test(v) ? '' : v; };
const ageOf = D => { const m = /(\d+)세/.exec(bioVal(D, '나이')); return m ? +m[1] : null; };
const cmOf = v => { v = String(v||''); let m = /(\d+(?:\.\d+)?)\s*cm/.exec(v); if (m) return +m[1]; m = /(\d+)'\s*(\d+(?:\.\d+)?)?"/.exec(v); if (m) return Math.round((+m[1]*12 + (+m[2]||0)) * 2.54); m = /^(\d+(?:\.\d+)?)"/.exec(v.trim()); if (m) return Math.round(+m[1] * 2.54); m = /(\d\.\d\d)\s*m/.exec(v); return m ? Math.round(+m[1]*100) : null; };

/* 선수 상세 기록 가져오기 (캐시 → ESPN → Sherdog → 위키백과) */
function detailFor(s){
  const n = s.name, k = keyOf(n), fid = BC.byName.get(k);
  if (fid) { const d = sherdogDetail(fid); if (d) return { pre:d, job:Promise.resolve(d) }; }
  const id = idOf(n, s.id || PEOPLE.get(k)?.id);
  const pre = id ? cachedDetail('e'+id, 12*36e5) : cachedDetail('w'+k, 7*864e5);
  if (pre) return { pre, job:Promise.resolve(pre) };
  const boxing = famous(n)?.sport === 'boxing';
  return { pre:null, job:(id ? espnDetail(id).catch(() => wikiDetail(n, boxing)) : wikiDetail(n, boxing)).catch(() => null) };
}

/* 관전 포인트 자동 생성 */
function h2hOf(f, A, B){
  const out = [], ka = keyOf(f.a.name), kb = keyOf(f.b.name), seen = new Set();
  (A?.hist||[]).forEach(x => { if (same(x.opp, f.b.name)) { const d = (x.date||'').slice(0,10); if (!seen.has(d)) { seen.add(d); out.push({ date:d, win: x.res==='W' ? f.a.name : x.res==='L' ? f.b.name : '', method:x.method, ev:x.ev }); } } });
  (B?.hist||[]).forEach(x => { if (same(x.opp, f.a.name)) { const d = (x.date||'').slice(0,10); if (!seen.has(d)) { seen.add(d); out.push({ date:d, win: x.res==='W' ? f.b.name : x.res==='L' ? f.a.name : '', method:x.method, ev:x.ev }); } } });
  fightsOf(f.a.name).forEach(x => { if (x.f === f || !x.f.done) return; const o = keyOf(x.f.a.name)===ka ? x.f.b : x.f.a; if (keyOf(o.name) !== kb) return; const d = (x.f.date||x.e.date).slice(0,10); if ([...seen].some(s => Math.abs(new Date(s) - new Date(d)) < 3*864e5)) return; seen.add(d); const w = x.f.a.w ? x.f.a : x.f.b.w ? x.f.b : null; out.push({ date:d, win:w?.name||'', method:x.f.method, ev:x.e.name }); });
  LEGENDS.forEach(l => { if (pairKey(l.a, l.b) !== pairKey(f.a.name, f.b.name)) return; if ([...seen].some(s => Math.abs(new Date(s) - new Date(l.date)) < 3*864e5)) return; seen.add(l.date); out.push({ date:l.date, win:l.draw ? '' : l.a, method:l.method, ev:l.org }); });
  const fd = new Date(f.date || 0).getTime();
  return out.filter(x => x.date && (!f.date || Math.abs(new Date(x.date).getTime() - fd) > 2*864e5) && new Date(x.date).getTime() < (f.date ? fd : Date.now())).sort((x,y) => y.date.localeCompare(x.date));
}
const josa = (w, a, b) => { const c = String(w||'').trim().slice(-1).charCodeAt(0); if (c >= 0xAC00 && c <= 0xD7A3) return w + ((c - 0xAC00) % 28 ? a : b); return w + a + '(' + b + ')'; };
function autoPoints(f, e, A, B){
  const P = [], na = disp(f.a.name), nb = disp(f.b.name), t = titleOf(f, e);
  const ca = isChamp(f.a.name), cb = isChamp(f.b.name);
  if (t && (ca || cb) && !(ca && cb)) P.push(`현 챔피언 ${ca?na:nb}에게 ${josa(ca?nb:na,'이','가')} 도전하는 ${t.k}`);
  else if (t) P.push(`${wc(f.wc)} ${t.k}: 이기는 쪽이 벨트를 가져간다`);
  const h = h2hOf(f, A, B);
  if (h.length) { const l = h[0]; P.push(`${h.length+1}번째 맞대결. ${l.date.slice(0,4)}년 ${h.length>1?'직전 대결':'1차전'}은 ${l.win ? disp(l.win)+' 승' : '무승부'}${l.method ? ` · ${l.method}` : ''}`); }
  const ra = rankOf(f.a.name), rb = rankOf(f.b.name);
  if (!t && ra && rb) P.push(`UFC 랭킹 ${ra.r?'#'+ra.r:'챔피언'} ${na} vs ${rb.r?'#'+rb.r:'챔피언'} ${nb}`);
  else if (!t && (ra || rb) && e.lg === 'ufc') { const [r, rn, un] = ra ? [ra, na, nb] : [rb, nb, na]; if (r.r) P.push(`${josa(un,'이','가')} 랭킹 #${r.r} ${josa(rn,'을','를')} 잡으면 단숨에 랭킹 상위권으로 올라간다`); }
  [[A, na], [B, nb]].forEach(([D, n]) => { const s = streakOf(D), un = D?.rec && D.rec.l === 0 && D.rec.w >= 5; if (s && s.n >= 3 && !(un && s.w)) P.push(s.w ? `${n} ${s.n}연승 중` : `${n} ${s.n}연패, 반등이 절실하다`); const r = D?.rec; if (r && r.l === 0 && r.w >= 5) P.push(`${n} ${r.w}전 전승 무패`); });
  const ka = A?.rec, kb = B?.rec;
  if (ka?.w && kb?.w) {
    const ko = r => r.ko / r.w, sub = r => (r.sub||0) / r.w;
    if (ko(ka) >= .55 && sub(kb) >= .35) P.push(`타격가 vs 그래플러: ${josa(na,'은','는')} 승리의 ${pct(ka.ko, ka.w)}%가 KO, ${josa(nb,'은','는')} ${pct(kb.sub, kb.w)}%가 서브미션`);
    else if (ko(kb) >= .55 && sub(ka) >= .35) P.push(`타격가 vs 그래플러: ${josa(nb,'은','는')} 승리의 ${pct(kb.ko, kb.w)}%가 KO, ${josa(na,'은','는')} ${pct(ka.sub, ka.w)}%가 서브미션`);
    else if (ko(ka) >= .55 && ko(kb) >= .55) P.push(`KO 승률 ${pct(ka.ko, ka.w)}% vs ${pct(kb.ko, kb.w)}%. 판정까지 가기 어려운 화력전`);
  }
  const aa = ageOf(A), ab = ageOf(B);
  if (aa && ab && Math.abs(aa - ab) >= 6) P.push(`${Math.abs(aa-ab)}살 차이 신구 대결: ${aa < ab ? na : nb} ${Math.min(aa,ab)}세, ${aa < ab ? nb : na} ${Math.max(aa,ab)}세`);
  const xa = cmOf(bioVal(A, '리치')), xb = cmOf(bioVal(B, '리치'));
  if (xa && xb && Math.abs(xa - xb) >= 8) P.push(`리치 차이 ${Math.abs(xa-xb)}cm. ${josa(xa > xb ? na : nb,'이','가')} 더 길다`);
  [f.a, f.b].forEach(s => { if (isKR(s)) P.push(`${disp(s.name)}: 한국 파이터 출전`); });
  return P;
}

/* 테일 오브 더 테이프 */
function taleHTML(f, A, B){
  const rows = [];
  const add = (lab, a, b, better) => { if (!a && !b) return; let wa = false, wb = false; if (better && a != null && b != null && a !== '' && b !== '') { const x = better(a), y = better(b); if (x != null && y != null && x !== y) { wa = x > y; wb = y > x; } } rows.push(`<div class="tr"><b class="${wa?'adv a':''}">${a ?? '—'}</b><span>${lab}</span><b class="${wb?'adv b':''}">${b ?? '—'}</b></div>`); };
  const num = v => { const m = /-?\d+(\.\d+)?/.exec(String(v)); return m ? +m[0] : null; };
  const rec = (D, s) => D?.sum || recOf(s.name, s.rec, s.id).replace(/<[^>]+>/g,'') || '';
  add('전적', rec(A, f.a) || '—', rec(B, f.b) || '—');
  const wra = winRate(recNums(f.a, A)), wrb = winRate(recNums(f.b, B));
  if (wra != null || wrb != null) add('통산 승률', wra != null ? wra+'%' : '', wrb != null ? wrb+'%' : '', num);
  const ra = rankOf(f.a.name), rb = rankOf(f.b.name);
  if (ra || rb) add('UFC 랭킹', ra ? (ra.r ? '#'+ra.r : '챔피언') : '—', rb ? (rb.r ? '#'+rb.r : '챔피언') : '—');
  add('나이', ageOf(A) ? ageOf(A)+'세' : '', ageOf(B) ? ageOf(B)+'세' : '');
  const ha = cmOf(bioVal(A, '키')), hb = cmOf(bioVal(B, '키')), xa = cmOf(bioVal(A, '리치')), xb = cmOf(bioVal(B, '리치'));
  add('키', ha ? ha+'cm' : bioVal(A, '키'), hb ? hb+'cm' : bioVal(B, '키'), num);
  add('리치', xa ? xa+'cm' : bioVal(A, '리치'), xb ? xb+'cm' : bioVal(B, '리치'), num);
  add('스탠스', bioVal(A, '스탠스'), bioVal(B, '스탠스'));
  const r1 = A?.rec || {}, r2 = B?.rec || {};
  if (r1.w || r2.w) {
    add('KO/TKO 승', r1.w != null ? `${r1.ko||0}` : '', r2.w != null ? `${r2.ko||0}` : '', num);
    if (!A?.boxing && !B?.boxing) add('서브미션 승', r1.w != null ? `${r1.sub||0}` : '', r2.w != null ? `${r2.sub||0}` : '', num);
    add('피니시율', r1.w ? pct((r1.ko||0)+(A?.boxing?0:(r1.sub||0)), r1.w)+'%' : '', r2.w ? pct((r2.ko||0)+(B?.boxing?0:(r2.sub||0)), r2.w)+'%' : '', num);
  }
  const s1 = A?.st?.n ? A.st : null, s2 = B?.st?.n ? B.st : null;
  if (s1 || s2) {
    add('유효타 적중률', s1 ? pct(s1.ssl, s1.ssa)+'%' : '', s2 ? pct(s2.ssl, s2.ssa)+'%' : '', num);
    add('경기당 유효타', s1 ? (s1.ssl/s1.n).toFixed(1) : '', s2 ? (s2.ssl/s2.n).toFixed(1) : '', num);
    add('테이크다운 성공', s1 ? `${s1.tdl}/${s1.tda}` : '', s2 ? `${s2.tdl}/${s2.tda}` : '');
  }
  const fa = formOf(A), fb = formOf(B);
  if (fa.length || fb.length) rows.push(`<div class="tr"><b>${formHTML(fa)||'—'}</b><span>최근 경기</span><b>${formHTML(fb, true)||'—'}</b></div>`);
  return rows.length ? `<div class="tot"><div class="th"><b class="a">${esc(disp(f.a.name))}</b><span></span><b class="b">${esc(disp(f.b.name))}</b></div>${rows.join('')}</div>` : '';
}
function styleCompare(f, A, B){
  const col = (s, D, c) => { const p = profOf(s.name), tg = styleTags(D);
    if (!p && !tg.length) return `<div class="scol ${c}"><b>${esc(disp(s.name))}</b><p class="muted">스타일 정보가 아직 없어요.</p></div>`;
    return `<div class="scol ${c}"><b>${esc(disp(s.name))}</b>${p ? `<p>${esc(p.s)}</p>${p.w?.length ? `<div class="pills">${p.w.map(x => `<span class="pill">${esc(x)}</span>`).join('')}</div>` : ''}` : ''}${tg.length ? `<div class="pills">${tg.map(x => `<span class="pill ghost">${esc(x)}</span>`).join('')}</div>` : ''}</div>`; };
  return `<div class="scmp">${col(f.a, A, 'a')}${col(f.b, B, 'b')}</div>`;
}
function muFace(s, cls){
  const id = s.id || PEOPLE.get(keyOf(s.name))?.id || famous(s.name)?.id, src = id ? shot(id) : bcImg(s.name);
  return `<div class="face ${cls}">${src ? `<img src="${esc(src)}" referrerpolicy="no-referrer" class="${id?'':'sd'}" alt="" onerror="this.remove()">` : ''}<span class="ph" aria-hidden="true">${esc((disp(s.name)||'?')[0])}</span></div>`;
}
const muKey = (e, f) => `${e.lg}:${e.id}:${f.id}`;
function findFight(key){ const i = key.lastIndexOf(':'), e = EVENTS.get(key.slice(0, i)), f = e?.fights.find(x => String(x.id) === key.slice(i+1)); return e && f ? { e, f } : null; }
function openMatchup(key){
  const hit = findFight(key); if (!hit) return;
  const { e, f } = hit, t = titleOf(f, e), story = storyOf(f), when = f.date || e.date;
  const da = detailFor(f.a), db = detailFor(f.b);
  const w = f.done ? (f.a.w ? f.a : f.b.w ? f.b : null) : null;
  const side = (s, c) => { const p = PEOPLE.get(keyOf(s.name)), fm = famous(s.name), nick = fm?.nick || bcInfo(s.name)?.nick;
    return `<button class="mside ${c} ${w && w !== s ? 'lost' : ''}" data-f="${esc(s.name)}"><span class="mn">${esc(disp(s.name))}${isChamp(s.name)?'<span class="belt">C</span>':''}</span>
      <span class="me">${esc(s.name)}${nick ? ` · "${esc(nick)}"` : ''}</span>
      <span class="mr">${rankBadge(s.name)}<span>${recOf(s.name, s.rec, s.id) || '—'}</span>${(s.flag||p?.flag) ? `<img src="${esc(s.flag||p.flag)}" alt="${esc(s.country||p?.country||'')}">` : ''}</span>${w === s ? '<span class="wflag">승</span>' : ''}</button>`; };
  const html = `<div class="mu-hero">
      <div class="top">${e.state==='in'?'<span class="live">LIVE</span>':orgBadge(e.lg)}${t?`<span class="slot gold">${esc(t.k)}</span>`:''}<span>${esc(wc(f.wc))} · ${f.rounds}라운드</span></div>
      <div class="faces">${muFace(f.a, 'a')}${muFace(f.b, 'b')}<span class="vs">VS</span></div>
      <div class="msides">${side(f.a, 'a')}${side(f.b, 'b')}</div>
      ${f.done ? `<div class="mres">${resultLine(f)}</div>` : f.state === 'in' ? `<div class="mres">${resultLine(f)}</div>` : `<div class="count" data-to="${when}" aria-label="남은 시간"><div><b data-u="d">0</b><small>일</small></div><div><b data-u="h">00</b><small>시간</small></div><div><b data-u="m">00</b><small>분</small></div><div><b data-u="s">00</b><small>초</small></div></div>`}
    </div>
    ${!f.done ? wpCard(winProb(f, e, da.pre, db.pre), f, key) : ''}
    ${f.a.name !== '미정' && f.b.name !== '미정' ? pickBox(key) : ''}
    <button class="row evlink" data-ev="${e.lg}:${e.id}"><span class="main"><span class="t">${esc(evName(e))}</span><span class="s">${kst(when,{year:'numeric',month:'long',day:'numeric',weekday:'short',hour:'numeric',minute:'2-digit'})} KST${e.venue?' · '+esc(e.venue):''}</span></span>${chev}</button>
    ${story ? `<div class="story"><small>경기 전 이야기</small><h4>${esc(story.h)}</h4><p>${esc(story.t)}</p></div>` : ''}
    <div class="card-sec">${f.done ? '경기 전 관전 포인트' : '관전 포인트'}</div><ul class="kpts" id="muPts">${ptsHTML(story, autoPoints(f, e, da.pre, db.pre))}</ul>
    <div class="card-sec">테일 오브 더 테이프</div><div id="muTot">${da.pre && db.pre ? taleHTML(f, da.pre, db.pre) : '<div class="skeleton" style="height:260px"></div>'}</div>
    <div class="card-sec">파이팅 스타일</div><div id="muSty">${styleCompare(f, da.pre, db.pre)}</div>
    <div id="muH2h">${h2hHTML(f, da.pre, db.pre)}</div>
    <p class="foot">관전 포인트는 기록(ESPN·Sherdog·위키백과)과 UFC 랭킹으로 자동 정리하고, 주요 경기는 직접 쓴 이야기를 함께 보여 줘요.</p>`;
  openSheet('매치업', html, $('#sheet').classList.contains('on'));
  tickCountdown(); loadMkt(e, f);
  if (da.pre && db.pre) return;
  Promise.all([da.job, db.job]).then(([A, B]) => {
    A = A && !A.none ? A : null; B = B && !B.none ? B : null;
    WPD.set(key, [A, B]); refreshWP(key);
    if (!$('#muTot') || findFight(key)?.f !== f) return;
    $('#muTot').innerHTML = taleHTML(f, A, B) || '<p class="foot" style="margin-top:0">두 선수의 상세 기록을 찾지 못했어요.</p>';
    $('#muPts').innerHTML = ptsHTML(story, autoPoints(f, e, A, B));
    $('#muSty').innerHTML = styleCompare(f, A, B);
    $('#muH2h').innerHTML = h2hHTML(f, A, B);
    const top = sheetStack[sheetStack.length-1]; if (top) top.html = $('#sheetBody').innerHTML;
  });
}
const ptsHTML = (story, auto) => { const list = [...(story?.p||[]), ...auto.filter(x => !(story?.p||[]).includes(x))].slice(0, 7); return list.length ? list.map(x => `<li>${esc(x)}</li>`).join('') : '<li class="muted">두 선수의 기록을 모으는 중이에요.</li>'; };
function h2hHTML(f, A, B){
  const h = h2hOf(f, A, B); if (!h.length) return '';
  return `<div class="card-sec">맞대결 기록 · ${h.length}경기</div><div class="group">${h.map(x => `<div class="row"><span class="datebox" style="width:44px"><b style="font-size:16px">${x.date.slice(0,4)}</b></span><span class="main"><span class="t">${x.win ? `${esc(disp(x.win))} 승` : '무승부'}</span><span class="s">${[x.method, x.ev].filter(Boolean).map(esc).join(' · ')}</span></span></div>`).join('')}</div>`;
}

/* 선수 프로필: 스타일 · 스토리 · 라이벌 */
function profileHTML(n){
  const p = profOf(n); if (!p) return '';
  return `<div class="card-sec">파이팅 스타일</div><div class="pstyle"><p class="lead">${esc(p.s)}</p>
      ${p.b?.length ? `<div class="kv"><small>베이스</small><div class="pills">${p.b.map(x => `<span class="pill ghost">${esc(x)}</span>`).join('')}</div></div>` : ''}
      ${p.w?.length ? `<div class="kv"><small>주무기</small><div class="pills">${p.w.map(x => `<span class="pill">${esc(x)}</span>`).join('')}</div></div>` : ''}</div>
    ${p.st ? `<div class="card-sec">스토리</div><div class="story plain"><p>${esc(p.st)}</p></div>` : ''}
    ${p.r?.length ? `<div class="card-sec">라이벌</div><div class="rivals">${p.r.map(x => `<button class="rival" data-f="${esc(x)}">${avatar(x)}<span>${esc(disp(x))}</span></button>`).join('')}</div>` : ''}`;
}

/* 캘린더에 추가 (.ics) */
function downloadICS(key){
  const e = EVENTS.get(key); if (!e) return;
  const t = s => String(s||'').replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
  const fmt = d => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const card = e.fights.slice().reverse().filter(f => f.a.name !== '미정').slice(0, 6).map(f => `${disp(f.a.name)} vs ${disp(f.b.name)}`).join('\n');
  const ics = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//CORNER//KO','CALSCALE:GREGORIAN','BEGIN:VEVENT',
    `UID:${e.lg}-${e.id}@corner-fight-app`, `DTSTAMP:${fmt(Date.now())}`, `DTSTART:${fmt(e.date)}`, `DTEND:${fmt(new Date(e.date).getTime() + 5*36e5)}`,
    `SUMMARY:${t(evName(e))}`, `LOCATION:${t([e.venue, e.city].filter(Boolean).join(', '))}`, `DESCRIPTION:${t(card)}`,
    'BEGIN:VALARM','TRIGGER:-PT30M','ACTION:DISPLAY',`DESCRIPTION:${t(evName(e))} 30분 전`,'END:VALARM','END:VEVENT','END:VCALENDAR'].join('\r\n');
  const url = URL.createObjectURL(new Blob([ics], { type:'text/calendar;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = `${e.name.replace(/[\\/:*?"<>|]/g, '')}.ics`; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000); toast('캘린더 파일을 받았어요. 열면 일정에 추가돼요');
}

/* ───────── 대회 이름·장소 한글화 */
const PLACE_KO = {
  'Las Vegas':'라스베이거스','Vegas':'라스베이거스','Paradise':'라스베이거스','Abu Dhabi':'아부다비','Dubai':'두바이','Riyadh':'리야드','Jeddah':'제다','Doha':'도하','Baku':'바쿠',
  'Paris':'파리','Lyon':'리옹','Marseille':'마르세유','Nice':'니스','London':'런던','Manchester':'맨체스터','Birmingham':'버밍엄','Belfast':'벨파스트','Dublin':'더블린','Glasgow':'글래스고',
  'Brussels':'브뤼셀','Antwerp':'안트베르펜','Amsterdam':'암스테르담','Rotterdam':'로테르담','Hamburg':'함부르크','Berlin':'베를린','Cologne':'쾰른','Munich':'뮌헨','Stockholm':'스톡홀름',
  'Copenhagen':'코펜하겐','Prague':'프라하','Warsaw':'바르샤바','Krakow':'크라쿠프','Madrid':'마드리드','Barcelona':'바르셀로나','Lisbon':'리스본','Rome':'로마','Milan':'밀라노',
  'Sydney':'시드니','Perth':'퍼스','Melbourne':'멜버른','Brisbane':'브리즈번','Adelaide':'애들레이드','Auckland':'오클랜드','Singapore':'싱가포르','Macau':'마카오','Shanghai':'상하이',
  'Beijing':'베이징','Tokyo':'도쿄','Saitama':'사이타마','Osaka':'오사카','Nagoya':'나고야','Seoul':'서울','Busan':'부산','Manila':'마닐라','Bangkok':'방콕',
  'Mexico City':'멕시코시티','Guadalajara':'과달라하라','Monterrey':'몬테레이','Sao Paulo':'상파울루','São Paulo':'상파울루','Rio de Janeiro':'리우데자네이루','Belo Horizonte':'벨루오리존치','Buenos Aires':'부에노스아이레스',
  'Toronto':'토론토','Montreal':'몬트리올','Vancouver':'밴쿠버','Edmonton':'에드먼턴','Calgary':'캘거리','Winnipeg':'위니펙','Ottawa':'오타와',
  'New York':'뉴욕','Brooklyn':'브루클린','Newark':'뉴어크','Boston':'보스턴','Philadelphia':'필라델피아','Washington':'워싱턴','Atlanta':'애틀랜타','Miami':'마이애미','Tampa':'탬파',
  'Orlando':'올랜도','Jacksonville':'잭슨빌','Hollywood':'할리우드','Nashville':'내슈빌','Louisville':'루이빌','Charlotte':'샬럿','Columbus':'콜럼버스','Cleveland':'클리블랜드','Detroit':'디트로이트',
  'Chicago':'시카고','Milwaukee':'밀워키','Minneapolis':'미니애폴리스','St. Louis':'세인트루이스','Kansas City':'캔자스시티','Dallas':'댈러스','Houston':'휴스턴','Austin':'오스틴',
  'San Antonio':'샌안토니오','Denver':'덴버','Salt Lake City':'솔트레이크시티','Phoenix':'피닉스','Glendale':'글렌데일','Los Angeles':'로스앤젤레스','Inglewood':'잉글우드','Anaheim':'애너하임',
  'San Diego':'샌디에이고','San Jose':'새너제이','Sacramento':'새크라멘토','Seattle':'시애틀','Portland':'포틀랜드','Uncasville':'언캐스빌','Atlantic City':'애틀랜틱시티','Baton Rouge':'배턴루지',
  'Norfolk':'노퍽','Sioux Falls':'수폴스','Wichita':'위치토','Tulsa':'털사','Albuquerque':'앨버커키','Fort Worth':'포트워스','Hidalgo':'이달고','Ontario':'온타리오',
  'USA':'미국','United States':'미국','France':'프랑스','England':'영국','United Kingdom':'영국','UK':'영국','Ireland':'아일랜드','Northern Ireland':'북아일랜드','Scotland':'스코틀랜드',
  'Australia':'호주','New Zealand':'뉴질랜드','Canada':'캐나다','Mexico':'멕시코','Brazil':'브라질','Argentina':'아르헨티나','Japan':'일본','China':'중국','South Korea':'한국','Korea':'한국',
  'Singapore':'싱가포르','United Arab Emirates':'아랍에미리트','UAE':'아랍에미리트','Saudi Arabia':'사우디아라비아','Qatar':'카타르','Azerbaijan':'아제르바이잔','Belgium':'벨기에',
  'Netherlands':'네덜란드','Germany':'독일','Sweden':'스웨덴','Denmark':'덴마크','Czech Republic':'체코','Czechia':'체코','Poland':'폴란드','Spain':'스페인','Portugal':'포르투갈','Italy':'이탈리아',
  'Philippines':'필리핀','Thailand':'태국','Macao':'마카오'
};
const US_STATE = /^(AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC)$/;
const placeKo = s => String(s||'').split(/,\s*/).filter(p => p && !US_STATE.test(p.trim())).map(p => PLACE_KO[p.trim()] || p.trim()).join(', ');
const EV_PRE = [[/^UFC Fight Night\b/i,'UFC 파이트 나이트'],[/^Noche UFC\b/i,'노체 UFC'],[/\bDana White'?s Contender Series\b/i,'데이나 화이트 컨텐더 시리즈'],[/\bRoad to UFC\b/i,'로드 투 UFC'],
  [/\bWorld Tournament\b/i,'월드 토너먼트'],[/\bChampions Series\b/i,'챔피언스 시리즈'],[/\bSuper Fights\b/i,'슈퍼 파이트'],[/\bPlayoffs?\b/i,'플레이오프'],[/\bSemifinals?\b/i,'준결승'],
  [/\bFinals?\b/i,'결승'],[/\bChampionship\b/i,'챔피언십'],[/\bFight Night\b/i,'파이트 나이트'],[/\bon (ESPN|ABC|FOX|Paramount\+?)\b/i,'파이트 나이트']];
function surKo(t, e){
  const ws = keyOf(t).split(' ');
  for (const f of e.fights) for (const s of [f.a, f.b]) {
    const k = keyOf(s.name).split(' ');
    if (!ws.every(w => k.includes(w))) continue;
    const ko = disp(s.name); if (/[a-z]/i.test(ko)) return t;
    const p = ko.split(' '); return p.length > 1 ? p.slice(1).join(' ') : ko;
  }
  return t;
}
function evName(e){
  const n = e?.name || '';
  if (!/[a-z]/i.test(n)) return n;
  const i = n.indexOf(':');
  let pre = i >= 0 ? n.slice(0, i) : /\svs\.?\s/i.test(n) ? '' : n, mu = i >= 0 ? n.slice(i + 1).trim() : /\svs\.?\s/i.test(n) ? n : '';
  EV_PRE.forEach(([re, ko]) => { pre = pre.replace(re, ko); });
  pre = pre.replace(/\b[A-Z][a-zé]+(?: [A-Z][a-zé]+)*\b/g, m => PLACE_KO[m] || m);
  const place = x => x.replace(/\b[A-Z][a-zé]+(?: [A-Z][a-zé]+)*\b/g, m => PLACE_KO[m] || m);
  if (mu) mu = /\svs\.?\s/i.test(mu) ? mu.split(/\s+vs\.?\s+/i).map(x => { const m = /^(.*?)(\s+\d+)?$/.exec(x.trim()); return surKo(m[1], e) + (m[2] || ''); }).join(' vs ') : place(mu);
  return pre && mu ? `${pre}: ${mu}` : (pre || mu);
}

/* ───────── 선수 카드 · 유망주 · 내 선수 경기 */
const PROS = new Map((window.PROSPECTS||[]).map(p => [keyOf(p.name), p]));
const KORS = new Map((window.KOREANS||[]).map(p => [keyOf(p.name), p]));
const isKorFamous = f => f.sport === 'mma' && /^[가-힣]{3}$/.test(f.ko || '') && !/^(Zhang|Wang|Li|Song|Yan|Wu)\b/.test(f.name);
function nextOf(n){
  const k = keyOf(n);
  for (const e of [...state.live, ...state.upcoming]) for (const f of e.fights) {
    if (keyOf(f.a.name) === k || keyOf(f.b.name) === k) return { e, f, op: keyOf(f.a.name) === k ? f.b : f.a };
  }
  return null;
}
function fcard(n, { id, tag, sub, why, rec, nx = true } = {}){
  const f = famous(n), k = keyOf(n), p = PEOPLE.get(k), pr = PROS.get(k), fav = state.favs.has(k);
  id = id || f?.id || p?.id || pr?.id || KORS.get(k)?.id;
  tag = tag ?? (f?.tag || pr?.tag || '');
  const nxt = nx ? nextOf(n) : null;
  if (sub === undefined) sub = f ? [f.nick && `"${esc(f.nick)}"`, esc(f.div)].filter(Boolean).join(' · ') : nxt ? esc(wc(nxt.f.wc)) : esc(p?.country || '');
  const r = recOf(n, rec ?? p?.rec, id);
  const when = nxt && (nxt.f.state === 'in' ? '<span class="live">LIVE</span>' : `<b>${dayLabel(nxt.f.date || nxt.e.date) || kst(nxt.f.date || nxt.e.date, { month:'numeric', day:'numeric' })}</b>`);
  return `<div class="fc${fav ? ' on' : ''}"><button class="fc-b" data-f="${esc(n)}">${avatar(n, id)}
    <span class="fc-n">${nameHTML(n)}</span>${tag ? `<span class="fc-tag">${esc(tag)}</span>` : ''}
    ${sub ? `<span class="fc-s">${sub}</span>` : ''}<span class="fc-r">${rankBadge(n)}${r}</span>
    ${why ? `<span class="fc-why">${esc(why)}</span>` : ''}
    ${nxt ? `<span class="fc-nx">${when} vs ${esc(disp(nxt.op.name))}</span>` : ''}</button>
    <button class="fav" data-fav="${esc(n)}" aria-pressed="${fav}" aria-label="${esc(disp(n))} 즐겨찾기">${fav ? star : starO}</button></div>`;
}
const fgrid = cards => `<div class="fgrid">${cards.join('')}</div>`;
function fstrip(cards){
  const arrow = (dir, d) => `<button class="nav ${dir}" data-scroll="${d}" aria-label="${d < 0 ? '이전' : '다음'}" ${d < 0 ? 'hidden' : ''}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="${d < 0 ? 'm14.5 6-6 6 6 6' : 'm9.5 6 6 6-6 6'}"/></svg></button>`;
  return `<div class="strip">${arrow('prev', -1)}<div class="pop fstrip">${cards.join('')}</div>${arrow('next', 1)}</div>`;
}
const secH = (h, s) => `<div class="section-h"><h2>${h}</h2>${s ? `<span>${s}</span>` : ''}</div>`;
function promScore(s, f, e){
  const n = s.name, k = keyOf(n), r = rankOf(n);
  let x = 0;
  if (isChamp(n)) x += 100; if (famous(n)) x += 70; if (profOf(n)) x += 40; if (PROS.has(k)) x += 45; if (KORS.has(k) || isKR(s)) x += 45;
  if (r) x += r.r === 0 ? 90 : 62 - r.r * 2;
  if (storyOf(f)) x += 40; if (titleOf(f, e)) x += 40; if (f === mainOf(e)) x += 30;
  return x;
}
function miniRow(s){
  const op = keyOf(s.f.a.name) === keyOf(s.name) ? s.f.b : s.f.a, r = recOf(s.name, s.rec, s.id);
  return `<button data-f="${esc(s.name)}">${avatar(s.name, s.id)}<span class="mn"><span class="t">${esc(disp(s.name))}</span><span class="s">vs ${esc(disp(op.name))}${r ? ` · ${r}` : ''}</span></span></button>`;
}
function favFights(){
  if (!state.favs.size) return [];
  const cut = Date.now() - 3 * 864e5, out = [], seen = new Set();
  [...state.live, ...state.upcoming, ...state.recent.filter(e => new Date(e.date) > cut)].forEach(e => e.fights.forEach(f => {
    if (!(state.favs.has(keyOf(f.a.name)) || state.favs.has(keyOf(f.b.name)))) return;
    const key = muKey(e, f); if (seen.has(key)) return; seen.add(key); out.push({ e, f });
  }));
  const ord = x => x.f.state === 'in' ? 0 : x.f.done || x.e.state === 'post' ? 2 : 1;
  return out.sort((a, b) => ord(a) - ord(b) || (ord(a) === 2 ? -1 : 1) * (new Date(a.f.date || a.e.date) - new Date(b.f.date || b.e.date)));
}
state.favNew = (() => { const o = store.get('favNew') || {}, cut = Date.now() - 3 * 864e5; Object.keys(o).forEach(k => { if (o[k] < cut) delete o[k]; }); return o; })();
function markFavSeen(n){
  const seen = new Set(store.get('favSeen') || []), k = n && keyOf(n);
  favFights().forEach(x => { if (!k || keyOf(x.f.a.name) === k || keyOf(x.f.b.name) === k) seen.add(muKey(x.e, x.f)); });
  store.set('favSeen', [...seen].slice(-500));
}
function checkFavNew(){
  if (!state.favs.size) return;
  const raw = store.get('favSeen');
  if (!raw) return markFavSeen();
  const seen = new Set(raw), fresh = [];
  favFights().forEach(x => { if (x.f.done || x.e.state === 'post') return; const k = muKey(x.e, x.f); if (!seen.has(k)) { seen.add(k); fresh.push(x); } });
  if (!fresh.length) return;
  const now = Date.now(); fresh.forEach(x => { state.favNew[muKey(x.e, x.f)] = now; }); store.set('favNew', state.favNew);
  store.set('favSeen', [...seen].slice(-500));
  const x = fresh[0], me = state.favs.has(keyOf(x.f.a.name)) ? x.f.a : x.f.b, op = me === x.f.a ? x.f.b : x.f.a;
  return toast(`새 경기 잡힘 · ${disp(me.name)} vs ${disp(op.name)} (${kst(x.f.date || x.e.date, { month:'numeric', day:'numeric' })})${fresh.length > 1 ? ` 외 ${fresh.length - 1}경기` : ''}`), true;
}

/* ───────── 햅틱 · 알림 */
const buzz = (ms = 8) => { try { if (navigator.vibrate && navigator.userActivation?.hasBeenActive !== false) navigator.vibrate(ms); } catch {} };
function notify(title, body){
  try {
    if (!store.get('notif') || !('Notification' in window) || Notification.permission !== 'granted' || !document.hidden) return;
    const o = { body, icon:'icons/icon-192.png', badge:'icons/icon-192.png', tag:title };
    if (navigator.serviceWorker?.controller) navigator.serviceWorker.ready.then(r => r.showNotification(title, o)); else new Notification(title, o);
  } catch {}
}

/* ───────── 승부 예측 */
state.picks = store.get('picks') || {};
const savePicks = () => store.set('picks', state.picks);
const winSide = f => f.done ? (f.a.w ? 'a' : f.b.w ? 'b' : 'x') : null;
const canPick = f => f && !f.done && f.state === 'pre' && f.a.name !== '미정' && f.b.name !== '미정';
function setPick(key, side){
  const hit = findFight(key); if (!hit) return;
  const { e, f } = hit;
  if (!canPick(f)) return toast('시작된 경기는 예측할 수 없어요');
  if (state.picks[key]?.side === side) { delete state.picks[key]; toast('예측을 취소했어요'); }
  else { state.picks[key] = { side, a:f.a.name, b:f.b.name, date:f.date || e.date, ev:evName(e), lg:e.lg, at:Date.now() }; toast(`${disp(f[side].name)} 승리로 예측했어요`); }
  savePicks(); buzz(12); refreshPicks(key); if (state.tab === 'schedule') renderSchedule();
}
function settlePicks(){
  const fresh = [];
  Object.entries(state.picks).forEach(([k, p]) => {
    if (p.res) return; const h = findFight(k); if (!h || !h.f.done) return;
    const w = winSide(h.f); p.res = w === 'x' ? 'void' : w === p.side ? 'hit' : 'miss'; p.method = h.f.method || ''; fresh.push(p);
  });
  if (!fresh.length) return false;
  savePicks();
  const hits = fresh.filter(p => p.res === 'hit').length, msg = fresh.length === 1 ? `${disp(fresh[0][fresh[0].side])} ${fresh[0].res === 'hit' ? '승리 · 예측 적중!' : fresh[0].res === 'miss' ? '패배 · 예측 빗나감' : '무효 경기'}` : `예측 결과 ${fresh.length}경기 · ${hits}경기 적중`;
  toast(msg); notify('예측 결과가 나왔어요', msg);
  return true;
}
function pickStats(){
  const all = Object.values(state.picks), done = all.filter(p => p.res === 'hit' || p.res === 'miss').sort((a,b) => new Date(b.date) - new Date(a.date));
  const hit = done.filter(p => p.res === 'hit').length;
  let streak = 0; for (const p of done) { if (p.res === 'hit') streak++; else break; }
  let best = 0, cur = 0; done.slice().reverse().forEach(p => { cur = p.res === 'hit' ? cur + 1 : 0; best = Math.max(best, cur); });
  return { total:all.length, pending:all.filter(p => !p.res).length, done:done.length, hit, rate: done.length ? Math.round(hit / done.length * 100) : null, streak, best, list:done };
}
function pickTitle(s){
  if (s.done < 5) return { t:'새내기 예측가', d:`결과가 난 예측이 5경기 이상이면 칭호가 바뀌어요 (${s.done}/5)` };
  return s.rate >= 70 ? { t:'옥타곤의 예언자', d:'열 번 중 일곱 번 넘게 맞히고 있어요' } : s.rate >= 60 ? { t:'날카로운 분석가', d:'시장보다 한발 앞서 읽고 있어요' }
    : s.rate >= 50 ? { t:'관전 고수', d:'절반 이상 맞히고 있어요' } : { t:'이변 사냥꾼', d:'언더독을 좋아하는 타입이에요' };
}
function pickBox(key){
  const hit = findFight(key); if (!hit) return '';
  const { f } = hit, p = state.picks[key], w = winSide(f), open = canPick(f);
  const btn = s => { const side = f[s], on = p?.side === s, won = w === s;
    return `<button class="pk-b ${s}${on ? ' on' : ''}${won ? ' won' : ''}" ${open ? `data-pick="${key}|${s}"` : 'disabled'} aria-pressed="${on}">${avatar(side.name, side.id)}<span class="pk-n">${esc(disp(side.name))}</span><span class="pk-s">${on ? (w ? (won ? '내 예측 · 적중' : '내 예측') : '내 예측') : won ? '승리' : open ? '이 선수 승리' : ''}</span></button>`; };
  const head = p?.res === 'hit' ? '<b class="ok">예측 적중!</b>' : p?.res === 'miss' ? '<b class="no">예측이 빗나갔어요</b>' : p?.res === 'void' ? '<b>무효 경기</b>'
    : f.state === 'in' ? '<b>경기 중 · 예측 마감</b>' : f.done ? '<b>경기 종료</b>' : p ? '<b>예측 완료</b><span>다시 누르면 취소, 반대쪽을 누르면 변경</span>' : '<b>누가 이길까요?</b><span>경기 시작 전까지 바꿀 수 있어요</span>';
  return `<div class="pickbox" data-pickbox="${key}"><div class="pk-h">${head}</div><div class="pk-row">${btn('a')}<span class="pk-vs">VS</span>${btn('b')}</div></div>`;
}
function pickMini(key){
  const hit = findFight(key); if (!hit) return '';
  const { f } = hit, p = state.picks[key];
  if (!canPick(f) && !p) return '';
  if (!canPick(f)) return `<div class="pk-mini" data-pickmini="${key}"><span class="pk-res ${p.res || ''}">${p.res === 'hit' ? '적중' : p.res === 'miss' ? '빗나감' : '예측'} · ${esc(disp(f[p.side].name))}</span></div>`;
  const b = s => `<button data-pick="${key}|${s}" class="${p?.side === s ? 'on' : ''}" aria-pressed="${p?.side === s}">${esc(disp(f[s].name))}</button>`;
  return `<div class="pk-mini" data-pickmini="${key}"><span>예측</span>${b('a')}${b('b')}</div>`;
}
const pickBadge = (e, f) => { const p = state.picks[muKey(e, f)]; return p ? `<span class="pk-res ${p.res || ''}">${p.res === 'hit' ? '✓ 적중' : p.res === 'miss' ? '✗ 빗나감' : '내 예측'} ${esc(disp(f[p.side].name))}</span>` : ''; };
function refreshPicks(key){
  document.querySelectorAll(`[data-pickbox="${key}"]`).forEach(el => { el.outerHTML = pickBox(key); });
  document.querySelectorAll(`[data-pickmini="${key}"]`).forEach(el => { el.outerHTML = pickMini(key); });
  const top = sheetStack[sheetStack.length - 1]; if (top && $('#sheet').classList.contains('on')) top.html = $('#sheetBody').innerHTML;
}

/* ───────── 베팅 시장 예상 승률 (ESPN이 받는 DraftKings 머니라인 → 승률, 수수료 빼고 정규화) */
const MKT = new Map();
const mlProb = v => { v = Number(String(v ?? '').replace('+', '')); return !v || isNaN(v) ? null : v < 0 ? -v / (-v + 100) : 100 / (v + 100); };
function loadMkt(e, f){
  const key = muKey(e, f);
  if (MKT.has(key) || !['ufc','pfl'].includes(e.lg) || f.done || !f.a.id) return;
  MKT.set(key, 'wait');
  getJSON(`https://sports.core.api.espn.com/v2/sports/mma/leagues/${e.lg}/events/${e.id}/competitions/${f.id}/odds`, 9000).then(j => {
    const it = (j.items || [])[0]; if (!it) throw 0;
    const ml = x => x?.moneyLine ?? x?.current?.moneyLine?.american;
    const ph = mlProb(ml(it.homeAthleteOdds)), pa = mlProb(ml(it.awayAthleteOdds)); if (ph == null || pa == null) throw 0;
    const aid = /athletes\/(\d+)/.exec(it.awayAthleteOdds?.athlete?.$ref || '')?.[1], hid = /athletes\/(\d+)/.exec(it.homeAthleteOdds?.athlete?.$ref || '')?.[1];
    const aSide = String(f.a.id) === aid ? pa : String(f.a.id) === hid ? ph : null; if (aSide == null) throw 0;
    const pA = aSide / (ph + pa);
    MKT.set(key, { a: Math.round(pA * 100), src: it.provider?.name || '' });
  }).catch(() => MKT.set(key, null)).finally(() => {
    refreshWP(key);
    document.querySelectorAll(`[data-mkt="${key}"]`).forEach(el => { el.innerHTML = mktHTML(key); });
    const top = sheetStack[sheetStack.length - 1]; if (top && $('#sheet').classList.contains('on')) top.html = $('#sheetBody').innerHTML;
  });
}
function mktHTML(key){
  const m = MKT.get(key); if (!m || m === 'wait') return '';
  const b = 100 - m.a, fav = m.a === b ? '' : m.a > b ? 'a' : 'b';
  return `<div class="mkt-bar"><i class="a" style="width:${m.a}%"></i><i class="b" style="width:${b}%"></i></div>
    <div class="mkt-l"><b class="${fav === 'a' ? 'fav' : ''}">${m.a}%</b><span>시장 예상 승률${m.src ? ` · ${esc(m.src)}` : ''}</span><b class="${fav === 'b' ? 'fav' : ''}">${b}%</b></div>`;
}

/* ───────── 코너 예상 승률: 통산 기록·랭킹·최근 흐름·나이·리치·피니시력·맞대결로 계산하고, 배당이 있으면 시장 승률과 섞음 */
const parseRec = t => { const m = /(\d+)-(\d+)(?:-(\d+))?/.exec(String(t||'').replace(/<[^>]+>/g, '')); return m ? { w:+m[1], l:+m[2], d:+(m[3]||0) } : null; };
function recNums(s, D){
  if (D?.rec && (D.rec.w || D.rec.l)) return D.rec;
  const k = keyOf(s.name), id = idOf(s.name, s.id || PEOPLE.get(k)?.id);
  return parseRec(D?.sum || s.rec || (id && RECS[id]?.[0]) || PEOPLE.get(k)?.rec || bcInfo(s.name)?.rec);
}
const winRate = r => r && (r.w + r.l + (r.d||0)) ? Math.round(r.w / (r.w + r.l + (r.d||0)) * 100) : null;
/* 캐시에 있는 상세 기록만 읽음 (네트워크 요청 없음) */
function preDetail(s){
  const k = keyOf(s.name), fid = BC.byName.get(k);
  if (fid) { const d = sherdogDetail(fid); if (d) return d; }
  const id = idOf(s.name, s.id || PEOPLE.get(k)?.id);
  const d = id ? cachedDetail('e'+id, 12*36e5) : cachedDetail('w'+k, 7*864e5);
  return d && !d.none ? d : null;
}
function winProb(f, e, A, B){
  if (!f || f.a.name === '미정' || f.b.name === '미정') return null;
  const na = disp(f.a.name), nb = disp(f.b.name), F = [];
  const add = (k, z, txt) => { if (z && isFinite(z)) F.push({ k, z, txt, side: z > 0 ? 'a' : 'b' }); };
  const ra = recNums(f.a, A), rb = recNums(f.b, B);
  if (!ra && !rb) return null;
  let n = 0;
  if (ra && rb) {
    n += 2;
    const sw = r => (r.w + 2) / (r.w + r.l + 4);
    add('통산 승률', (sw(ra) - sw(rb)) * 2.4, `${winRate(ra)}% vs ${winRate(rb)}%`);
    const ea = ra.w + ra.l, eb = rb.w + rb.l;
    add('경험', Math.max(-.25, Math.min(.25, (Math.log1p(ea) - Math.log1p(eb)) * .15)), `${ea}전 vs ${eb}전`);
    if (ra.w >= 3 && rb.w >= 3 && ra.ko != null && rb.ko != null) {
      const fin = (r, D) => ((r.ko||0) + (D?.boxing ? 0 : (r.sub||0))) / r.w;
      add('피니시 능력', (fin(ra, A) - fin(rb, B)) * .45, `${Math.round(fin(ra, A)*100)}% vs ${Math.round(fin(rb, B)*100)}%`);
    }
    if (ra.lko != null && rb.lko != null && ea >= 5 && eb >= 5) {
      const fl = r => ((r.lko||0) + (r.lsub||0)) / (r.w + r.l);
      add('맷집·방어', (fl(rb) - fl(ra)) * .6, `피니시 패 ${Math.round(fl(ra)*100)}% vs ${Math.round(fl(rb)*100)}%`);
    }
  }
  const rkA = rankOf(f.a.name), rkB = rankOf(f.b.name), rs = r => r ? (r.r ? 16 - r.r : 17) : 0;
  if ((rkA && rkB) || ((rkA || rkB) && e?.lg === 'ufc')) { n++; add('UFC 랭킹', (rs(rkA) - rs(rkB)) * .055, `${rkA ? (rkA.r ? '#'+rkA.r : '챔피언') : '랭킹 밖'} vs ${rkB ? (rkB.r ? '#'+rkB.r : '챔피언') : '랭킹 밖'}`); }
  const ca = isChamp(f.a.name) && !(rkA && !rkA.r), cb = isChamp(f.b.name) && !(rkB && !rkB.r);
  if (ca !== cb) add('현 챔피언', ca ? .35 : -.35, `${ca ? na : nb} 챔피언`);
  const form = D => (D?.hist||[]).slice(0, 5).reduce((s, x, i) => s + (x.res === 'W' ? 1 : x.res === 'L' ? -1 : 0) * [1, .8, .6, .45, .3][i], 0);
  if (A?.hist?.length && B?.hist?.length) {
    n++; const fa = formOf(A), fb = formOf(B), wc5 = x => x.filter(r => r === 'W').length;
    add('최근 흐름', (form(A) - form(B)) * .14, `최근 ${fa.length}경기 ${wc5(fa)}승 vs ${fb.length}경기 ${wc5(fb)}승`);
  }
  const aa = ageOf(A), ab = ageOf(B);
  if (aa && ab) { n++; const pen = a => Math.max(0, a - 31) * .075; add('나이', pen(ab) - pen(aa), `${aa}세 vs ${ab}세`); }
  const xa = cmOf(bioVal(A, '리치')), xb = cmOf(bioVal(B, '리치'));
  if (xa && xb) add('리치', Math.max(-15, Math.min(15, xa - xb)) * .012, `${xa}cm vs ${xb}cm`);
  const sa = A?.st?.n >= 3 && A.st.ssa ? A.st : null, sb = B?.st?.n >= 3 && B.st.ssa ? B.st : null;
  if (sa && sb) add('타격 정확도', (sa.ssl / sa.ssa - sb.ssl / sb.ssa) * 1.2, `${pct(sa.ssl, sa.ssa)}% vs ${pct(sb.ssl, sb.ssa)}%`);
  if (A || B) { const h = h2hOf(f, A, B), wa = h.filter(x => x.win && same(x.win, f.a.name)).length, wb = h.filter(x => x.win && same(x.win, f.b.name)).length;
    if (wa !== wb) add('맞대결', (wa - wb) * .3, `${na} ${wa}승 · ${nb} ${wb}승`); }
  const z = F.reduce((s, x) => s + x.z, 0);
  const model = Math.min(.9, Math.max(.1, 1 / (1 + Math.exp(-z))));
  const m = e ? MKT.get(muKey(e, f)) : null, mk = m && m !== 'wait' ? m.a / 100 : null;
  const p = mk != null ? mk * .6 + model * .4 : model;
  const a = Math.round(p * 100);
  return { a, b: 100 - a, model: Math.round(model * 100), mkt: mk != null ? m.a : null, src: m?.src || '', conf: n >= 4 ? 'high' : n >= 2 ? 'mid' : 'low',
    factors: F.filter(x => Math.abs(x.z) >= .04).sort((x, y) => Math.abs(y.z) - Math.abs(x.z)) };
}
const WPD = new Map();
function wpOf(e, f){ const k = muKey(e, f), d = WPD.get(k); return winProb(f, e, d?.[0] || preDetail(f.a), d?.[1] || preDetail(f.b)); }
function wpCard(w, f, key){
  if (!w) return '';
  const na = disp(f.a.name), nb = disp(f.b.name), fav = w.a === w.b ? '' : w.a > w.b ? 'a' : 'b';
  const src = w.mkt != null ? `기록 분석 ${w.model}% · 시장${w.src ? `(${esc(w.src)})` : ''} ${w.mkt}%를 4:6으로 섞었어요` : w.conf === 'low' ? '기록이 적어서 참고용이에요' : '통산 기록·랭킹·최근 흐름·신체 조건으로 계산했어요';
  const fl = w.factors.slice(0, 5).map(x => `<li><i class="${x.side}"></i><b>${esc(x.k)}</b><span>${esc(x.txt)}</span><em class="${x.side}">${esc(x.side === 'a' ? na : nb)} 우세</em></li>`).join('');
  return `<div class="wp" ${key ? `data-wp="${key}"` : ''}>
    <div class="wp-h"><b>코너 예상 승률</b><span class="wp-c ${w.conf}">${w.conf === 'high' ? '데이터 충분' : w.conf === 'mid' ? '데이터 보통' : '데이터 부족'}</span></div>
    <div class="wp-n"><div class="a${fav === 'a' ? ' wp-up' : ''}"><b>${w.a}<small>%</small></b><span>${esc(na)}</span></div><div class="b${fav === 'b' ? ' wp-up' : ''}"><b>${w.b}<small>%</small></b><span>${esc(nb)}</span></div></div>
    <div class="wp-bar"><i class="a" style="width:${w.a}%"></i><i class="b" style="width:${w.b}%"></i></div>
    <p class="wp-src">${src}</p>
    ${fl ? `<ul class="wp-f">${fl}</ul>` : ''}
    <p class="wp-note">재미로 보는 참고 수치예요. 실제 결과를 보장하지 않아요.</p></div>`;
}
function wpMini(e, f, cls){
  if (!e || f.done || f.a.name === '미정' || f.b.name === '미정') return '';
  const w = wpOf(e, f); if (!w) return `<div class="wpm ${cls||''}" data-wpm="${muKey(e, f)}" hidden></div>`;
  const fav = w.a === w.b ? '' : w.a > w.b ? 'a' : 'b';
  return `<div class="wpm ${cls||''}" data-wpm="${muKey(e, f)}" aria-label="코너 예상 승률 ${esc(disp(f.a.name))} ${w.a}%, ${esc(disp(f.b.name))} ${w.b}%"><b class="a${fav === 'a' ? ' wp-up' : ''}">${w.a}%</b><span class="wpx"><span class="wp-bar"><i class="a" style="width:${w.a}%"></i><i class="b" style="width:${w.b}%"></i></span><small>예상 승률</small></span><b class="b${fav === 'b' ? ' wp-up' : ''}">${w.b}%</b></div>`;
}
function refreshWP(key){
  const hit = findFight(key); if (!hit) return;
  const { e, f } = hit, d = WPD.get(key), w = winProb(f, e, d?.[0] || preDetail(f.a), d?.[1] || preDetail(f.b));
  document.querySelectorAll(`[data-wp="${key}"]`).forEach(el => { el.outerHTML = wpCard(w, f, key); });
  document.querySelectorAll(`[data-wpm="${key}"]`).forEach(el => { const c = [...el.classList].filter(x => x !== 'wpm').join(' '); el.outerHTML = wpMini(e, f, c); });
  const top = sheetStack[sheetStack.length - 1]; if (top && $('#sheet').classList.contains('on')) top.html = $('#sheetBody').innerHTML;
}
const refreshAllWP = () => new Set([...document.querySelectorAll('[data-wpm]')].map(el => el.dataset.wpm)).forEach(refreshWP);

/* ───────── 시즌 기록 (결과 탭) */
function seasonHTML(evs, y){
  const fs = evs.flatMap(e => e.fights.filter(f => f.done && f.method).map(f => ({ e, f })));
  if (fs.length < 8) return '';
  const cnt = re => fs.filter(x => re.test(x.f.method)).length;
  const ko = cnt(/KO/), sub = cnt(/서브/), dec = cnt(/판정/), oth = fs.length - ko - sub - dec;
  const fin = ko + sub, r1 = fs.filter(x => !/판정/.test(x.f.method) && +x.f.rd === 1).length;
  const secOf = x => { const m = /^(\d+):(\d{2})$/.exec(x.f.clk || ''); return m && x.f.rd ? (x.f.rd - 1) * 300 + (+m[1]) * 60 + (+m[2]) : null; };
  const fast = fs.filter(x => /KO|서브/.test(x.f.method) && secOf(x) != null).sort((a,b) => secOf(a) - secOf(b)).slice(0, 3);
  const wins = new Map();
  fs.forEach(x => { const w = x.f.a.w ? x.f.a : x.f.b.w ? x.f.b : null; if (!w) return; const k = keyOf(w.name), o = wins.get(k) || { s:w, w:0, fin:0 }; o.w++; if (/KO|서브/.test(x.f.method)) o.fin++; wins.set(k, o); });
  const top = [...wins.values()].filter(o => o.w >= 2).sort((a,b) => b.w - a.w || b.fin - a.fin).slice(0, 5);
  const pct = n => Math.round(n / fs.length * 100);
  const seg = (n, c, l) => n ? `<i class="${c}" style="flex:${n}" title="${l} ${n}"></i>` : '';
  return `<div class="section-h"><h2>${y}년 시즌 기록</h2><span>끝난 경기 ${fs.length}개 기준</span></div>
    <div class="season">
      <div class="ss-tiles"><div><b>${pct(fin)}<small>%</small></b><span>피니시율</span></div><div><b>${ko}</b><span>KO·TKO</span></div><div><b>${sub}</b><span>서브미션</span></div><div><b>${r1}</b><span>1R 피니시</span></div></div>
      <div class="ss-bar">${seg(ko,'k','KO·TKO')}${seg(sub,'s','서브미션')}${seg(dec,'d','판정')}${seg(oth,'o','기타')}</div>
      <div class="ss-leg"><span><i class="k"></i>KO·TKO ${pct(ko)}%</span><span><i class="s"></i>서브미션 ${pct(sub)}%</span><span><i class="d"></i>판정 ${pct(dec)}%</span>${oth ? `<span><i class="o"></i>기타 ${pct(oth)}%</span>` : ''}</div>
      ${fast.length ? `<div class="ss-h">가장 빠른 피니시</div>${fast.map((x, i) => { const w = x.f.a.w ? x.f.a : x.f.b, l = w === x.f.a ? x.f.b : x.f.a;
        return `<button class="ss-row" data-mu="${muKey(x.e, x.f)}"><span class="no">${i + 1}</span>${avatar(w.name, w.id)}<span class="mn"><b>${esc(disp(w.name))}</b><small>vs ${esc(disp(l.name))} · ${esc(x.f.method)}</small></span><span class="tm">R${x.f.rd} ${esc(x.f.clk)}</span></button>`; }).join('')}` : ''}
      ${top.length ? `<div class="ss-h">최다승</div><div class="ss-top">${top.map(o => `<button data-f="${esc(o.s.name)}">${avatar(o.s.name, o.s.id)}<b>${esc(disp(o.s.name))}</b><small>${o.w}승${o.fin ? ` · 피니시 ${o.fin}` : ''}</small></button>`).join('')}</div>` : ''}
    </div>`;
}

/* ───────── 통합 검색 · 선수 비교 */
const recentQ = () => store.get('recentQ') || [];
function openSearch(cmp){
  state.cmpA = cmp || null;
  openSheet(cmp ? `${josa(disp(cmp), '과', '와')} 비교할 선수` : '검색', `<div class="search sx"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/></svg><input id="sq" type="search" placeholder="${cmp ? '선수 이름을 입력하세요' : '선수, 대회, 레전드 매치 검색'}" autocomplete="off" enterkeyhint="search"></div><div id="sres">${searchHTML('')}</div>`, !!cmp && $('#sheet').classList.contains('on'));
  setTimeout(() => $('#sq')?.focus(), 120);
}
function allPeople(){
  const m = new Map(), add = (n, id) => { const k = keyOf(n); if (n && !m.has(k)) m.set(k, { name:n, id }); };
  FIGHTERS.forEach(f => add(f.name, f.id)); (window.PROSPECTS||[]).forEach(p => add(p.name, p.id)); (window.KOREANS||[]).forEach(p => add(p.name, p.id));
  upcomingPeople().forEach(s => add(s.name, s.id)); BCI.forEach(i => add(i.name)); PEOPLE.forEach(p => add(p.name, p.id));
  return [...m.values()];
}
function searchHTML(q){
  const cmp = state.cmpA, act = n => cmp ? `data-vs="${esc(n)}"` : `data-f="${esc(n)}"`;
  const row = (p, sub) => `<button class="row" ${act(p.name)}>${avatar(p.name, p.id)}<span class="main"><span class="t">${nameHTML(p.name)}${rankBadge(p.name)}</span><span class="s">${sub}</span></span>${chev}</button>`;
  const subOf = p => { const f = famous(p.name), b = bcInfo(p.name), r = rankOf(p.name); return esc([disp(p.name) !== p.name ? p.name : '', f ? `${f.org} ${f.div}` : r ? r.div : b ? '블랙컴뱃' : ''].filter(Boolean).join(' · ')); };
  const t = q.trim();
  if (!t) {
    const rq = recentQ(), sug = (cmp ? FIGHTERS.filter(f => f.sport === (famous(cmp)?.sport || 'mma')) : FIGHTERS).slice(0, 8);
    return (rq.length && !cmp ? `<div class="card-sec">최근 검색</div><div class="qchips">${rq.map(x => `<button class="chip" data-q="${esc(x)}">${esc(x)}</button>`).join('')}<button class="chip ghost" data-q-clear>지우기</button></div>` : '') +
      `<div class="card-sec">${cmp ? '많이 찾는 선수' : '인기 선수'}</div><div class="group">${sug.map(f => row({ name:f.name, id:f.id }, subOf(f))).join('')}</div>`;
  }
  const k = keyOf(t).replace(/ /g, ''), ko = t.replace(/\s/g, ''), low = t.toLowerCase();
  const hitP = p => (k && keyOf(p.name).replace(/ /g, '').includes(k)) || disp(p.name).replace(/\s/g, '').includes(ko) || (low.length > 1 && (famous(p.name)?.nick || bcInfo(p.name)?.nick || '').toLowerCase().includes(low));
  const ppl = allPeople().filter(hitP).sort((a, b) => (!!famous(b.name) - !!famous(a.name)) || (!!rankOf(b.name) - !!rankOf(a.name))).slice(0, 15);
  let html = ppl.length ? `<div class="card-sec">선수 ${ppl.length}${ppl.length === 15 ? '+' : ''}</div><div class="group">${ppl.map(p => row(p, subOf(p))).join('')}</div>` : '';
  if (!cmp) {
    const seen = new Set(), evs = [...EVENTS.values()].filter(e => !seen.has(e.lg + e.id) && seen.add(e.lg + e.id) && (evName(e).replace(/\s/g, '').includes(ko) || e.name.toLowerCase().includes(low)))
      .sort((a, b) => Math.abs(new Date(a.date) - Date.now()) - Math.abs(new Date(b.date) - Date.now())).slice(0, 8);
    if (evs.length) html += `<div class="card-sec">대회</div><div class="group">${evs.map(e => eventRow(e)).join('')}</div>`;
    const lgs = LEGENDS.map((l, i) => ({ l, i })).filter(({ l }) => [l.hook, l.org, disp(l.a), disp(l.b), l.a, l.b].join(' ').toLowerCase().replace(/\s/g, '').includes(low.replace(/\s/g, ''))).slice(0, 6);
    if (lgs.length) html += `<div class="card-sec">레전드 매치</div><div class="group">${lgs.map(({ l, i }) => `<button class="row" data-legend="${i}"><span class="main"><span class="t">${esc(l.hook || '')}</span><span class="s">${esc(disp(l.a))} vs ${esc(disp(l.b))} · ${esc(l.date.slice(0, 4))} ${esc(l.org || '')}</span></span>${chev}</button>`).join('')}</div>`;
  }
  return html || `<div class="empty"><b>"${esc(t)}" 검색 결과가 없어요</b>한글·영문 이름, 별명, 대회 이름으로 찾아보세요.</div>`;
}
function saveQ(){ const q = ($('#sq')?.value || '').trim(); if (!q || state.cmpA) return; store.set('recentQ', [q, ...recentQ().filter(x => x !== q)].slice(0, 8)); }
function openVersus(na, nb){
  const sa = { name:na, id: famous(na)?.id || PEOPLE.get(keyOf(na))?.id || PROS.get(keyOf(na))?.id }, sb = { name:nb, id: famous(nb)?.id || PEOPLE.get(keyOf(nb))?.id || PROS.get(keyOf(nb))?.id };
  const f = { id:'vs', a:sa, b:sb, wc:'', rounds:3, done:false, state:'pre' };
  const da = detailFor(sa), db = detailFor(sb);
  const side = (s, c) => `<button class="mside ${c}" data-f="${esc(s.name)}"><span class="mn">${esc(disp(s.name))}${isChamp(s.name) ? '<span class="belt">C</span>' : ''}</span><span class="me">${esc(s.name)}</span><span class="mr">${rankBadge(s.name)}<span>${recOf(s.name, '', s.id) || '—'}</span></span></button>`;
  const html = `<div class="mu-hero"><div class="top"><span class="slot gold">가상 매치업</span><span>기록으로 비교</span></div>
      <div class="faces">${muFace(sa, 'a')}${muFace(sb, 'b')}<span class="vs">VS</span></div><div class="msides">${side(sa, 'a')}${side(sb, 'b')}</div></div>
    <div id="vsWp">${wpCard(winProb(f, null, da.pre, db.pre), f)}</div>
    <div class="card-sec">테일 오브 더 테이프</div><div id="vsTot">${da.pre && db.pre ? taleHTML(f, da.pre, db.pre) : '<div class="skeleton" style="height:260px"></div>'}</div>
    <div class="card-sec">파이팅 스타일</div><div id="vsSty">${styleCompare(f, da.pre, db.pre)}</div><div id="vsH2h">${h2hHTML(f, da.pre, db.pre)}</div>
    <p class="foot">실제로 잡힌 경기가 아니라 두 선수의 기록을 나란히 놓고 본 가상 매치업이에요.</p>`;
  openSheet('가상 매치업', html, true);
  sheetStack[sheetStack.length - 1].link = `vs=${encodeURIComponent(na)}|${encodeURIComponent(nb)}`; updateShare();
  if (da.pre && db.pre) return;
  Promise.all([da.job, db.job]).then(([A, B]) => {
    if (!$('#vsTot')) return; A = A && !A.none ? A : null; B = B && !B.none ? B : null;
    $('#vsWp').innerHTML = wpCard(winProb(f, null, A, B), f);
    $('#vsTot').innerHTML = taleHTML(f, A, B) || '<p class="foot" style="margin-top:0">두 선수의 상세 기록을 찾지 못했어요.</p>';
    $('#vsSty').innerHTML = styleCompare(f, A, B); $('#vsH2h').innerHTML = h2hHTML(f, A, B);
    const top = sheetStack[sheetStack.length - 1]; if (top) top.html = $('#sheetBody').innerHTML;
  });
}

/* ───────── MY: 예측 기록 · 즐겨찾기 · 설정 */
let installEvt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; });
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;
function myHTML(){
  const s = pickStats(), t = pickTitle(s), r = s.rate ?? 0, C = 2 * Math.PI * 42;
  const pend = Object.entries(state.picks).filter(([, p]) => !p.res).sort((a, b) => new Date(a[1].date) - new Date(b[1].date));
  const pRow = ([k, p]) => { const me = p[p.side], op = p[p.side === 'a' ? 'b' : 'a'];
    return `<button class="row" data-mu="${k}"><span class="pk-dot ${p.res || 'wait'}">${p.res === 'hit' ? '✓' : p.res === 'miss' ? '✗' : p.res === 'void' ? '–' : '?'}</span><span class="main"><span class="t">${esc(disp(me))} <small style="color:var(--muted);font-weight:600">vs ${esc(disp(op))}</small></span><span class="s">${kst(p.date, { month:'numeric', day:'numeric', weekday:'short' })} · ${esc(p.ev || '')}${p.method ? ` · ${esc(p.method)}` : ''}</span></span>${chev}</button>`; };
  const favs = [...state.favs].map(x => FIGHTERS.find(f => keyOf(f.name) === x)?.name || PEOPLE.get(x)?.name || PROS.get(x)?.name || KORS.get(x)?.name || BCI.get?.(x)?.name).filter(Boolean);
  const th = store.get('theme') || 'system', nt = !!store.get('notif') && 'Notification' in window && Notification.permission === 'granted';
  const inst = standalone() ? '<span class="set-v">설치됨</span>' : installEvt ? '<button class="chip" data-install>설치</button>' : /iphone|ipad/i.test(navigator.userAgent) ? '<span class="set-v">공유 → 홈 화면에 추가</span>' : '<span class="set-v">브라우저 메뉴 → 앱 설치</span>';
  return `<div class="my-hero">
      <div class="ring"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="42" class="bg"/><circle cx="50" cy="50" r="42" class="fg" style="stroke-dasharray:${C};stroke-dashoffset:${C * (1 - r / 100)}"/></svg><div><b>${s.rate == null ? '–' : s.rate}<small>${s.rate == null ? '' : '%'}</small></b><span>적중률</span></div></div>
      <div class="my-t"><small>나의 칭호</small><h3>${t.t}</h3><p>${t.d}</p>${s.done ? `<button class="chip" data-share-my>기록 공유</button>` : ''}</div>
    </div>
    <div class="stats my4"><div class="stat"><b>${s.hit}<small style="font-size:14px;color:var(--muted)">/${s.done}</small></b><small>적중</small></div><div class="stat"><b>${s.streak}</b><small>연속 적중</small></div><div class="stat"><b>${s.best}</b><small>최고 연속</small></div><div class="stat"><b>${s.pending}</b><small>결과 대기</small></div></div>
    ${pend.length ? `<div class="card-sec">결과 기다리는 예측</div><div class="group">${pend.map(pRow).join('')}</div>` : `<div class="empty"><b>아직 예측한 경기가 없어요</b>경기 화면에서 이길 것 같은 선수를 눌러 보세요. 결과가 나오면 자동으로 채점해요.<br><button data-goto="schedule" data-close>일정 보러 가기</button></div>`}
    ${s.list.length ? `<div class="card-sec">지난 예측</div><div class="group">${Object.entries(state.picks).filter(([, p]) => p.res).sort((a, b) => new Date(b[1].date) - new Date(a[1].date)).slice(0, 30).map(pRow).join('')}</div>` : ''}
    <div class="card-sec">즐겨찾기 선수 ${favs.length}명</div>${favs.length ? `<div class="my-favs">${favs.map(n => `<button data-f="${esc(n)}">${avatar(n)}<span>${esc(disp(n))}</span></button>`).join('')}</div>` : '<p class="foot" style="margin-top:0">선수 카드의 별을 누르면 여기 모여요.</p>'}
    <div class="card-sec">설정</div>
    <div class="group sets">
      <div class="set"><span>화면 모드</span><div class="seg mini-seg">${[['system','자동'],['light','라이트'],['dark','다크']].map(([k, l]) => `<button data-theme-set="${k}" aria-pressed="${th === k}">${l}</button>`).join('')}</div></div>
      <div class="set"><span>알림<small>내 선수 새 경기·경기 시작·예측 결과</small></span><button class="switch" data-notif aria-pressed="${nt}" aria-label="알림"><i></i></button></div>
      <div class="set"><span>홈 화면에 앱 설치<small>설치하면 오프라인에서도 열려요</small></span>${inst}</div>
      <div class="set"><span>예측 기록 지우기</span><button class="chip danger" data-clear-picks>지우기</button></div>
    </div>
    <p class="foot">코너는 ESPN·Sherdog·위키백과·UFC 한국어 사이트의 공개 정보를 모아 보여 줘요. 예측·즐겨찾기·설정은 이 기기에만 저장돼요.</p>`;
}
function openMy(){ openSheet('MY', myHTML(), false); sheetStack[sheetStack.length - 1].link = ''; updateShare(); }
function redrawMy(){ const top = sheetStack[sheetStack.length - 1]; if (top?.title === 'MY') { top.html = myHTML(); const y = $('#sheetBody').scrollTop; $('#sheetBody').innerHTML = top.html; $('#sheetBody').scrollTop = y; } }
function setTheme(k){
  store.set('theme', k === 'system' ? null : k);
  if (k === 'system') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = k;
  redrawMy(); buzz();
}
async function toggleNotif(){
  if (!('Notification' in window)) return toast('이 브라우저는 알림을 지원하지 않아요');
  if (store.get('notif') && Notification.permission === 'granted') { store.set('notif', false); toast('알림을 껐어요'); return redrawMy(); }
  const p = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
  if (p !== 'granted') { store.set('notif', false); toast('브라우저 설정에서 알림이 막혀 있어요'); return redrawMy(); }
  store.set('notif', true); toast('알림을 켰어요. 앱이 열려 있거나 백그라운드일 때 알려 드려요'); redrawMy();
}
function shareMy(){
  const s = pickStats(), t = pickTitle(s);
  shareLink(`코너 승부 예측 · ${t.t}`, `${s.done}경기 중 ${s.hit}경기 적중 (${s.rate}%), 최고 ${s.best}연속 적중`, location.origin + location.pathname);
}

/* ───────── 공유 · 딥링크 · 뒤로 가기로 시트 닫기 */
async function shareLink(title, text, url){
  try { if (navigator.share) { await navigator.share({ title, text, url }); return; } } catch (e) { if (e?.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(text ? `${text}\n${url}` : url); toast('링크를 복사했어요'); } catch { toast(url); }
}
function updateShare(){ const top = sheetStack[sheetStack.length - 1]; $('#sheetShare').hidden = !top?.link; }
const wrapLink = (fn, mk) => function(x){
  const before = sheetStack[sheetStack.length - 1], r = fn.apply(this, arguments), top = sheetStack[sheetStack.length - 1];
  if (top && top !== before) { top.link = mk(x); updateShare(); } return r;
};
openFighter = wrapLink(openFighter, n => `fighter=${encodeURIComponent(n)}`);
openEvent = wrapLink(openEvent, k => `event=${encodeURIComponent(k)}`);
openMatchup = wrapLink(openMatchup, k => `match=${encodeURIComponent(k)}`);
function openDeep(h){
  const m = /^(fighter|event|match|vs)=(.+)$/.exec(h || ''); if (!m) return false;
  const v = decodeURIComponent(m[2]);
  if (m[1] === 'fighter') openFighter(v); else if (m[1] === 'event') openEvent(v); else if (m[1] === 'match') openMatchup(v);
  else { const [a, b] = m[2].split('|').map(decodeURIComponent); if (a && b) openVersus(a, b); }
  return true;
}
let shDepth = 0, shClosing = false;
const _openSheet = openSheet, _closeSheet = closeSheet;
openSheet = function(title, html, push = true){
  const was = $('#sheet').classList.contains('on');
  _openSheet(title, html, push); updateShare();
  if (!was) shDepth = 0;
  if (!was || push) { try { history.pushState({ sh:1 }, ''); shDepth++; } catch {} }
};
closeSheet = function(){
  if (shDepth > 0 && !shClosing) { shClosing = true; const n = shDepth; shDepth = 0; _closeSheet(); try { history.go(-n); } catch { shClosing = false; } setTimeout(() => { shClosing = false; }, 600); }
  else _closeSheet();
};
window.addEventListener('popstate', () => {
  if (shClosing) { shClosing = false; return; }
  if (!$('#sheet').classList.contains('on')) return;
  shDepth = Math.max(0, shDepth - 1); sheetStack.pop();
  if (sheetStack.length) { drawSheet(); updateShare(); } else _closeSheet();
});

/* ───────── 경기 시작 알림 (즐겨찾기 선수) */
function checkFavLive(){
  if (!state.favs.size) return;
  const seen = new Set(store.get('liveSeen') || []); let add = false;
  favFights().forEach(x => { if (x.f.state !== 'in') return; const k = muKey(x.e, x.f); if (seen.has(k)) return; seen.add(k); add = true;
    const msg = `${disp(x.f.a.name)} vs ${disp(x.f.b.name)}`; toast(`지금 시작 · ${msg}`); notify('내 선수 경기가 시작됐어요', msg); });
  if (add) store.set('liveSeen', [...seen].slice(-200));
}

/* ───────── 당겨서 새로고침 */
(() => {
  const ind = document.createElement('div'); ind.className = 'ptr'; ind.setAttribute('aria-hidden', 'true');
  ind.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>';
  document.body.appendChild(ind);
  let y0 = null, d = 0, busy = false;
  const reset = () => { ind.style.transform = ''; ind.style.opacity = ''; ind.classList.remove('ready'); };
  window.addEventListener('touchstart', e => { if (busy || scrollY > 0 || $('#sheet').classList.contains('on') || e.touches.length > 1) return; y0 = e.touches[0].clientY; d = 0; }, { passive:true });
  window.addEventListener('touchmove', e => { if (y0 == null) return; if (scrollY > 0) { y0 = null; return reset(); } d = Math.max(0, e.touches[0].clientY - y0);
    const p = Math.min(d * .45, 74); ind.style.transform = `translate(-50%, ${p}px) rotate(${d * 2.2}deg)`; ind.style.opacity = Math.min(1, d / 70);
    if (d > 120 && !ind.classList.contains('ready')) { ind.classList.add('ready'); buzz(6); } else if (d <= 120) ind.classList.remove('ready'); }, { passive:true });
  window.addEventListener('touchend', () => { if (y0 == null) return; y0 = null;
    if (d > 120) { busy = true; ind.classList.add('spin'); ind.style.transform = 'translate(-50%, 54px)'; sync(true).finally(() => { busy = false; ind.classList.remove('spin'); reset(); }); } else reset(); });
})();

/* ───────── 오프라인·설치 (서비스 워커) */
if ('serviceWorker' in navigator && location.protocol === 'https:') window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));

/* ───────── 동기화 */
async function refreshChamps(force){
  CH.loading = !CH.ufc; if (state.tab==='champs') renderChamps();
  try { await loadChampions(force); } catch {}
  CH.loading = false;
  if (state.tab==='champs') renderChamps();
  if (state.tab==='results') renderResults();
  if (state.tab==='fighters') renderFighters();
  renderSchedule();
}
let pollT = 0;
function setSync(mode){
  const el = $('#sync'), t = $('#syncText');
  el.className = 'sync' + (mode==='busy'?' busy':'') + (state.err?' err':'');
  if (mode==='busy') { t.textContent = '업데이트 중'; return; }
  if (state.err) { t.textContent = state.lastSync ? `오프라인 · ${ago(state.lastSync)} 기준` : '연결 안 됨'; return; }
  t.textContent = state.live.length ? `LIVE · ${ago(state.lastSync)}` : ago(state.lastSync) + ' 업데이트';
}
const ago = t => { const s = (Date.now()-t)/1000; return s < 60 ? '방금' : s < 3600 ? `${Math.floor(s/60)}분 전` : s < 172800 ? `${Math.floor(s/3600)}시간 전` : `${Math.floor(s/86400)}일 전`; };
async function sync(manual){
  clearTimeout(pollT); setSync('busy'); $('#refreshBtn').classList.add('spin');
  try {
    if (manual) BC.at = 0;
    await loadUpcoming(); state.err = false; state.lastSync = Date.now(); let gotNew = false; try { gotNew = checkFavNew(); } catch {} try { gotNew = settlePicks() || gotNew; checkFavLive(); } catch {}
    if (state.tab==='results' && state.year===NOW_Y) renderResults(true);
    if (manual && !gotNew) toast('최신 정보로 업데이트했어요');
  } catch { state.err = true; if (manual) toast('연결할 수 없어요. 저장된 정보를 보여드려요'); }
  $('#refreshBtn').classList.remove('spin');
  renderSchedule(); if (state.tab==='fighters') renderFighters();
  setSync();
  pollT = setTimeout(sync, state.live.length ? POLL_LIVE : POLL_IDLE);
}
function toast(msg){ const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(t._t); t._t = setTimeout(()=>t.classList.remove('on'), 2600); }

/* ───────── 탭 & 이벤트 */
const TITLES = { schedule:'일정', results:'결과', news:'뉴스', champs:'챔피언', legends:'레전드 매치', fighters:'선수' };
function enter(el, soft){
  if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const c = soft ? 'enter-soft' : 'enter'; el.classList.remove('enter', 'enter-soft'); void el.offsetWidth; el.classList.add(c);
  clearTimeout(el._en); el._en = setTimeout(() => el.classList.remove(c), 1200);
}
function go(tab){
  state.tab = tab;
  document.querySelectorAll('.tabbar [role=tab]').forEach(b => b.setAttribute('aria-selected', b.dataset.v===tab));
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('on', v.id==='v-'+tab));
  $('#miniTitle').textContent = TITLES[tab]; window.scrollTo({ top:0 }); enter($('#v-'+tab));
  if (tab==='results') renderResults(); if (tab==='news') { renderNews(); loadUFC().then(() => state.tab==='news' && renderNews()).catch(() => state.tab==='news' && renderNews()); } if (tab==='champs') renderChamps(); if (tab==='legends') renderLegends(); if (tab==='fighters') renderFighters();
  try { history.replaceState(null, '', '#'+tab); } catch {}
}
function toggleFav(n){
  const k = keyOf(n); state.favs.has(k) ? state.favs.delete(k) : state.favs.add(k);
  store.set('favs', [...state.favs]); if (state.favs.has(k)) markFavSeen(n); toast(state.favs.has(k) ? `${disp(n)} 즐겨찾기에 추가했어요` : `${disp(n)} 즐겨찾기를 해제했어요`);
  if (state.tab==='fighters') renderFighters(); if (state.tab==='schedule') renderSchedule();
  document.querySelectorAll(`[data-fav]`).forEach(b => { if (keyOf(b.dataset.fav)===k && state.favs.has(k)) { b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); } });
  document.querySelectorAll(`#sheet [data-fav]`).forEach(b => { if (keyOf(b.dataset.fav)===k) { const on = state.favs.has(k); b.setAttribute('aria-pressed', on); b.textContent = on?'즐겨찾기됨':'+ 즐겨찾기'; const top = sheetStack[sheetStack.length-1]; if (top) top.html = $('#sheetBody').innerHTML; } });
}
document.addEventListener('click', ev => {
  const t = ev.target.closest('[data-mu],[data-ics],[data-bcopen],[data-fk],[data-scroll],#chSeg button,[data-v],[data-ev],[data-f],[data-legend],[data-box],[data-fav],[data-year],[data-rorg],[data-sorg],[data-goto],[data-retry],[data-back],[data-more],[data-pick],[data-cmp],[data-vs],[data-q],[data-q-clear],[data-theme-set],[data-notif],[data-install],[data-clear-picks],[data-share-my],#legendSeg button,#fSeg button');
  if (!t) return;
  const d = t.dataset;
  if (t.closest('#sres') && (d.f || d.ev || d.legend !== undefined)) saveQ();
  if (d.pick) { const [k, sd] = d.pick.split('|'); return setPick(k, sd); }
  if (d.cmp) { buzz(); return openSearch(d.cmp); }
  if (d.vs) { const a = state.cmpA; state.cmpA = null; return a && a !== d.vs ? openVersus(a, d.vs) : toast('다른 선수를 골라 주세요'); }
  if (d.q !== undefined && t.closest('#sres')) { $('#sq').value = d.q; return $('#sres').innerHTML = searchHTML(d.q); }
  if (d.qClear !== undefined) { store.set('recentQ', []); return $('#sres').innerHTML = searchHTML(''); }
  if (d.themeSet) return setTheme(d.themeSet);
  if (d.notif !== undefined) return toggleNotif();
  if (d.install !== undefined) { if (!installEvt) return; installEvt.prompt(); return installEvt.userChoice.finally(() => { installEvt = null; redrawMy(); }); }
  if (d.clearPicks !== undefined) { if (t.dataset.armed) { state.picks = {}; savePicks(); toast('예측 기록을 지웠어요'); return redrawMy(); } t.dataset.armed = 1; t.textContent = '한 번 더 누르면 지워요'; return setTimeout(() => { if (t.isConnected) { delete t.dataset.armed; t.textContent = '지우기'; } }, 3000); }
  if (d.shareMy !== undefined) return shareMy();
  if (d.bcopen) { BC_OPEN.add(d.bcopen); return renderFighters(); }
  if (d.more) { state['more' + d.more] = true; renderFighters(); return enter($('#v-fighters'), true); }
  if (d.fk) { state.fK = d.fk; document.querySelectorAll('#fSeg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.k === d.fk)); window.scrollTo({ top:0 }); return renderFighters(); }
  if (d.scroll) { const sc = t.parentElement.querySelector('.pop'); return sc.scrollBy({ left: (+d.scroll) * Math.max(240, sc.clientWidth * .85), behavior:'smooth' }); }
  if (d.fav !== undefined) return toggleFav(d.fav);
  if (d.v) { if (d.v === state.tab) return window.scrollTo({ top:0, behavior:'smooth' }); buzz(5); return go(d.v); }
  if (d.back !== undefined) { if (shDepth > 0) return history.back(); sheetStack.pop(); return drawSheet(); }
  if (d.legend !== undefined) return openLegend(+d.legend);
  if (d.box !== undefined) return openBox(+d.box);
  if (d.mu) return openMatchup(d.mu);
  if (d.ics) return downloadICS(d.ics);
  if (d.ev) return openEvent(d.ev);
  if (d.f) return openFighter(d.f);
  if (d.year) { state.year = +d.year; renderResults(); return enter($('#v-results')); }
  if (d.rorg) { state.resOrg = d.rorg; renderResults(); return enter($('#v-results')); }
  if (d.sorg) { state.schedOrg = d.sorg; renderSchedule(); return enter($('#v-schedule')); }
  if (d.goto) { if (d.close !== undefined) closeSheet(); if (d.fk2) { state.fK = d.fk2; document.querySelectorAll('#fSeg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.k === d.fk2)); } return go(d.goto); }
  if (d.retry === 'champs') return refreshChamps(true);
  if (d.retry === 'news') { ufcAt = 0; return go('news'); }
  if (d.retry) return renderResults(true);
  if (t.closest('#chSeg')) { state.chK = d.k; renderChamps(); return enter($('#v-champs')); }
  if (t.closest('#legendSeg')) { state.legendK = d.k; document.querySelectorAll('#legendSeg button').forEach(b=>b.setAttribute('aria-pressed', b===t)); renderLegends(); return enter($('#v-legends')); }
  if (t.closest('#fSeg')) { state.fK = d.k; document.querySelectorAll('#fSeg button').forEach(b=>b.setAttribute('aria-pressed', b===t)); renderFighters(); return enter($('#v-fighters')); }
});
$('#q').addEventListener('input', e => { state.q = e.target.value; renderFighters(); });
$('#refreshBtn').addEventListener('click', () => sync(true));
$('#searchBtn').addEventListener('click', () => { buzz(5); openSearch(); });
$('#myBtn').addEventListener('click', () => { buzz(5); openMy(); });
$('#sheetShare').addEventListener('click', () => { const top = sheetStack[sheetStack.length - 1]; if (top?.link) shareLink(`${top.title} · 코너`, '', `${location.origin}${location.pathname}#${top.link}`); });
document.addEventListener('input', e => { if (e.target.id === 'sq') $('#sres').innerHTML = searchHTML(e.target.value); });
document.addEventListener('keydown', e => { if (e.target.id === 'sq' && e.key === 'Enter') { saveQ(); e.target.blur(); } if ((e.key === '/' || (e.key === 'k' && (e.ctrlKey || e.metaKey))) && !e.target.closest?.('input,textarea')) { e.preventDefault(); openSearch(); } });
$('#sheetClose').addEventListener('click', closeSheet);
$('#scrim').addEventListener('click', closeSheet);
document.addEventListener('keydown', e => { if (e.key==='Escape' && $('#sheet').classList.contains('on')) closeSheet(); });
window.addEventListener('scroll', () => $('#topbar').classList.toggle('scrolled', scrollY > 36), { passive:true });
document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now()-state.lastSync > 60e3) sync(); });
window.addEventListener('online', () => sync());
window.addEventListener('hashchange', () => { const h = location.hash.slice(1); if (TITLES[h] && h !== state.tab) go(h); else openDeep(h); });
// 시트 아래로 끌어 닫기
(() => { const sh = $('#sheet'); let y0 = null, dy = 0;
  sh.addEventListener('touchstart', e => { const inBody = e.target.closest('.body'); if (inBody && inBody.scrollTop > 0) return; y0 = e.touches[0].clientY; dy = 0; sh.style.transition = 'none'; }, { passive:true });
  sh.addEventListener('touchmove', e => { if (y0==null) return; dy = Math.max(0, e.touches[0].clientY - y0); if (dy > 0) sh.style.transform = `translateY(${dy}px)`; }, { passive:true });
  sh.addEventListener('touchend', () => { if (y0==null) return; sh.style.transition = ''; sh.style.transform = ''; if (dy > 110) closeSheet(); y0 = null; });
})();
setInterval(tickCountdown, 1000);
setInterval(() => { if (!$('#sync').classList.contains('busy')) setSync(); }, 15e3);

/* ───────── 앱처럼: 확대(핀치·두 번 탭·Ctrl+휠·Ctrl±)와 복사(선택·우클릭·끌기) 막기 */
(() => {
  const editable = t => t && t.closest && t.closest('input, textarea, [contenteditable="true"]');
  ['gesturestart','gesturechange','gestureend'].forEach(n => document.addEventListener(n, e => e.preventDefault(), { passive:false }));
  document.addEventListener('touchmove', e => { if (e.touches.length > 1 || (e.scale && e.scale !== 1)) e.preventDefault(); }, { passive:false });
  document.addEventListener('dblclick', e => { if (!editable(e.target)) e.preventDefault(); }, { passive:false });
  document.addEventListener('wheel', e => { if (e.ctrlKey) e.preventDefault(); }, { passive:false });
  document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && ['+','-','=','_','0'].includes(e.key)) e.preventDefault(); });
  ['copy','cut','selectstart','dragstart'].forEach(n => document.addEventListener(n, e => { if (!editable(e.target)) e.preventDefault(); }));
  document.addEventListener('contextmenu', e => { if (!editable(e.target)) e.preventDefault(); });
})();

/* ───────── 시작 */
try { const c = store.get('champs'); if (c) { Object.assign(CH, c); indexChamps(); } } catch {}
const had = restoreUpcoming();
if (had) renderSchedule();
const start = (location.hash||'').slice(1);
if (TITLES[start] && start !== 'schedule') go(start);
loadUFC().then(() => { if (state.tab==='champs') renderChamps(); if (state.tab==='news') renderNews(); }).catch(() => {});
refreshChamps(false);
setInterval(() => refreshChamps(false), 30*60e3);
const deep = /^(fighter|event|match|vs)=/.test(start) ? start : '';
if (deep.startsWith('fighter=') || deep.startsWith('vs=')) openDeep(deep);
sync().then(() => {
  if (deep && !deep.startsWith('fighter=') && !deep.startsWith('vs=')) { openDeep(deep); try { history.replaceState(history.state, '', '#schedule'); } catch {} }
  // 선수 사진·전적을 채우기 위해 올해와 작년 UFC 기록을 미리 받아 둡니다
  setTimeout(() => Promise.allSettled([loadYear('ufc', NOW_Y), loadYear('ufc', NOW_Y-1), loadYear('pfl', NOW_Y)]).then(() => { if (state.tab==='fighters') renderFighters(); renderSchedule(); }), 800);
});
})();
