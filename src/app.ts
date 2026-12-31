/* ==========================================================================
   生命长进（LifeGrouth）· 应用主逻辑
   Tauri 环境：数据/朗读模型全部经由 Rust 后端；浏览器 dev 预览：dev-data 回退
   ========================================================================== */
import './styles.css';
import * as api from './api';

const app = document.getElementById('app') as HTMLDivElement;
const overlay = document.getElementById('overlay') as HTMLDivElement;
const toastEl = document.getElementById('toast') as HTMLDivElement;

/* ---------------- 基础工具 ---------------- */
const $ = <T extends Element = HTMLElement>(sel: string, el: ParentNode = document): T | null => el.querySelector(sel) as T | null;
const $$ = <T extends Element = HTMLElement>(sel: string, el: ParentNode = document): T[] => Array.from(el.querySelectorAll(sel)) as T[];
const esc = (s: any): string => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const fmtNum = (n: number): string => Number(n).toLocaleString('en-US');
const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));

const ICONS: Record<string, string> = {
  bookOpen: '<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  bookmark: '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
  map: '<path d="M14.1 6a2 2 0 0 0 1.8 0l3.7-1.9A1 1 0 0 1 21 5v12.8a1 1 0 0 1-.6.9l-4.5 2.3a2 2 0 0 1-1.8 0l-4.2-2.2a2 2 0 0 0-1.8 0l-3.7 1.9A1 1 0 0 1 3 19.8V7a1 1 0 0 1 .6-.9l4.5-2.3a2 2 0 0 1 1.8 0z"/><path d="M15 5.8v15"/><path d="M9 3.2v15"/>',
  settings: '<path d="M12.2 2h-.4a2 2 0 0 0-2 2v.2a2 2 0 0 1-1 1.7l-.4.3a2 2 0 0 1-2 0l-.2-.1a2 2 0 0 0-2.7.7l-.2.4a2 2 0 0 0 .7 2.7l.2.1a2 2 0 0 1 1 1.7v.5a2 2 0 0 1-1 1.7l-.2.1a2 2 0 0 0-.7 2.7l.2.4a2 2 0 0 0 2.7.7l.2-.1a2 2 0 0 1 2 0l.4.3a2 2 0 0 1 1 1.7v.2a2 2 0 0 0 2 2h.4a2 2 0 0 0 2-2v-.2a2 2 0 0 1 1-1.7l.4-.3a2 2 0 0 1 2 0l.2.1a2 2 0 0 0 2.7-.7l.2-.4a2 2 0 0 0-.7-2.7l-.2-.1a2 2 0 0 1-1-1.7v-.5a2 2 0 0 1 1-1.7l.2-.1a2 2 0 0 0 .7-2.7l-.2-.4a2 2 0 0 0-2.7-.7l-.2.1a2 2 0 0 1-2 0l-.4-.3a2 2 0 0 1-1-1.7V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  chevronLeft: '<path d="m15 18-6-6 6-6"/>',
  arrowLeft: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  arrowRight: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.9 4.9 1.4 1.4"/><path d="m17.7 17.7 1.4 1.4"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.3 17.7-1.4 1.4"/><path d="m19.1 4.9-1.4 1.4"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z"/>',
  list: '<path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  zoomIn: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/><path d="M11 8v6"/><path d="M8 11h6"/>',
  zoomOut: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/><path d="M8 11h6"/>',
  expand: '<path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="M21 3l-7 7"/><path d="M3 21l7-7"/>',
  reset: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M9 21v-6h6v6"/>',
  play: '<path d="m8 5 11 7-11 7z"/>',
  pause: '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>',
  volume: '<path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/>',
  download: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>',
};
function icon(name: string, size?: number, extra?: string): string {
  size = size || 20;
  return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ' + (extra || '') + '>' + (ICONS[name] || '') + '</svg>';
}
const LOGO_SVG = '<svg viewBox="0 0 40 40" width="100%" height="100%" aria-hidden="true">' +
  '<defs><linearGradient id="lblogo" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#A26C42"/><stop offset="1" stop-color="#7A4D2A"/></linearGradient></defs>' +
  '<rect width="40" height="40" rx="11" fill="url(#lblogo)"/>' +
  '<circle cx="20" cy="13.2" r="3" fill="#FBE9CC"/>' +
  '<g stroke="#FBE9CC" stroke-width="1.3" stroke-linecap="round"><path d="M20 6.8v1.6"/><path d="M14.4 9.2l1.1 1.1"/><path d="M25.6 9.2l-1.1 1.1"/></g>' +
  '<path d="M9.2 19.4c3.7-1.3 7.2-1 10.8 1.2 3.6-2.2 7.1-2.5 10.8-1.2v10.4c-3.7-1.2-7.2-.9-10.8 1.3-3.6-2.2-7.1-2.5-10.8-1.3z" fill="#FBF1E2"/>' +
  '<path d="M20 20.6v10.4" stroke="#B98A62" stroke-width="1.2"/></svg>';

const CHARTS_DATA: [string, string, string][] = [
  ['map_1', '国度图表', '见 彼得后书 第十二篇'],
  ['map_2', '永远图（一）', '见 使徒行传 第三十一篇'],
  ['map_3', '永远图（二）', '见 使徒行传 第三十一篇'],
  ['map_4', '亚伯拉罕、以撒、雅各经历图', '见 创世记 第三十八篇'],
  ['map_5', '门洞平面图', '见 以西结书 第十九篇'],
  ['map_6', '耶稣基督的谱系', '见 马太福音 第四篇'],
  ['map_7', '神新约的经纶', '见 马可福音 第六十九篇'],
  ['map_8', '神殿布置图', '见 诗篇 第三十三篇'],
  ['map_9', '神圣经纶的过程', '见 歌罗西书 第二十七篇'],
  ['map_10', '马可福音的逐步发展', '见 马可福音 第五十二篇'],
  ['map_11', '诸天之国与神的国分别图', '见 马太福音 第三十七篇'],
  ['map_12', '帐幕', '见 出埃及记 第一百四十七篇'],
  ['map_13', '祭坛尺寸图', '见 以西结书 第二十一篇'],
  ['map_14', '圣地分配图', '见 以西结书 第二十七篇'],
  ['map_15', '圣殿及其内外纲领图', '见 以西结书 第十九篇'],
  ['map_16', '圣殿平面图', '见 以西结书 第二十二篇'],
  ['map_17', '诗篇结构图', '见 诗篇 第六篇'],
];
const CHARTS: Record<string, { id: string; title: string; sub: string }> = {};
CHARTS_DATA.forEach((c) => { CHARTS[c[0]] = { id: c[0], title: c[1], sub: c[2] }; });

const NAV = [
  { id: 'library', label: '书库', icon: 'bookOpen', hash: '#/library' },
  { id: 'search', label: '搜索', icon: 'search', hash: '#/search' },
  { id: 'bookmarks', label: '书签', icon: 'bookmark', hash: '#/bookmarks' },
  { id: 'maps', label: '图表', icon: 'map', hash: '#/maps' },
  { id: 'settings', label: '设置', icon: 'settings', hash: '#/settings' },
];
const TABS = [NAV[0], NAV[1], NAV[2], NAV[4]];

/* ---------------- 数据仓库 ---------------- */
const D: { books: any[]; chapters: Record<string, api.ChapterData | null>; meta: { messages: number; books: number }; loadedLang: string | null } = {
  books: [], chapters: {}, meta: { messages: 1984, books: 63 }, loadedLang: null,
};
const BOOK_BY_INDEX: Record<number, any> = {};
async function ensureLibrary(): Promise<void> {
  if (D.loadedLang === state.lang) return;
  const lib = await api.getLibrary(state.lang);
  D.books = lib.books;
  D.meta.messages = lib.messages;
  D.meta.books = lib.books.length;
  Object.keys(BOOK_BY_INDEX).forEach((k) => delete BOOK_BY_INDEX[k]);
  lib.books.forEach((b: any) => { BOOK_BY_INDEX[b.index] = b; });
  D.loadedLang = state.lang;
}
function chapterKey(bi: number, ch: number): string { return `${state.lang}:${bi}:${ch}`; }
async function ensureChapter(bi: number, ch: number): Promise<void> {
  const k = chapterKey(bi, ch);
  if (k in D.chapters) return;
  try {
    D.chapters[k] = await api.getChapter(state.lang, bi, ch);
  } catch (e) {
    D.chapters[k] = null;
    throw e;
  }
}
function chapterData(bi: number, ch: number): api.ChapterData | null {
  return D.chapters[chapterKey(bi, ch)] || null;
}

/* ---------------- 状态与持久化 ---------------- */
const LS_KEY = 'lifegrouth_v1';
const LS_SKIP_UPDATE = 'lifegrouth_skip_update';
const TTS_ENGINES: any = {
  piper: {
    name: '超文（推荐）', short: '超文',
    size: '约 14MB',
    desc: 'Piper 中文男声「超文」：体积最小、合成快、语速正常、语气柔和（推荐默认）；如需更清晰女声可选 MeloTTS，手机性能好时可选 ZipVoice 高保真克隆（最像真人但较慢）',
    prompt: '离线朗读使用 <b>Piper 中文男声「超文」</b>（int8 量化模型），全程离线、不需要联网。<br>首次使用需要下载约 <b>14MB</b> 的语音模型，下载后可随时在「设置」中删除。<br>下载前会自动测速，优先使用可用的加速镜像，失败时自动切换。',
  },
  melo: {
    name: 'MeloTTS（推荐）', short: 'MeloTTS',
    size: '约 160MB',
    desc: 'MeloTTS 中英文女声：音质清晰、合成较快，首次朗读需加载模型稍慢，之后流畅（推荐默认）；手机性能很好时可切换 ZipVoice 高保真克隆（音色更像真人，但较慢）',
    prompt: '离线朗读使用 <b>MeloTTS 中英文语音模型</b>（自然女声），全程离线、不需要联网。<br>首次使用需要下载约 <b>160MB</b> 的语音模型，下载后可随时在「设置」中删除。<br>下载前会自动测速，优先使用可用的加速镜像，失败时自动切换。',
  },
  clone: {
    name: '高保真克隆', short: 'ZipVoice',
    size: '约 163MB',
    desc: 'ZipVoice 离线语音模型，音色仿 Mat-020，最接近真人朗读；但合成很慢（手机每句十几秒，普通笔记本电脑也会朗读卡顿），仅在性能很好的设备上推荐使用，日常请用「超文」',
    prompt: '离线朗读使用 <b>ZipVoice 中文语音模型</b>（仿 Mat-020 音色），全程离线、不需要联网。<br>首次使用需要下载约 <b>163MB</b> 的语音模型（模型 109MB + 声码器 54MB），下载后可随时在「设置」中删除。<br><b>注意：该模型合成较慢，手机与普通电脑上朗读可能卡顿</b>，如遇卡顿请切换回「超文」。<br>下载前会自动测速，优先使用可用的加速镜像，失败时自动切换。',
  },
};
function engineInfo(): any { return TTS_ENGINES[state.ttsEngine] || TTS_ENGINES.piper; }
function load(): any {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || '{}') || {}; } catch (e) { return {}; }
}
const saved = load();
const state: any = {
  theme: saved.theme || 'paper',
  fontSize: saved.fontSize || 18,
  font: saved.font || 'serif',
  lineHeight: saved.lineHeight || '1.9',
  lang: saved.lang || 'gb',
  syncSearch: saved.syncSearch !== false,
  ttsRate: saved.ttsRate || 1,
  ttsAutoNext: saved.ttsAutoNext !== false,
  // 所有平台默认使用 Piper「超文」男声（体积小、速度快，普通手机/电脑都流畅）
  ttsEngine: saved.ttsEngineVer === 3 && TTS_ENGINES[saved.ttsEngine] ? saved.ttsEngine : 'piper',
  ttsEngineChosen: saved.ttsEngineVer === 3 && !!TTS_ENGINES[saved.ttsEngine],
  appVersion: '0.2.1',
  updateChecking: false,
  updateModal: null as any,
  bookmarks: Array.isArray(saved.bookmarks) ? saved.bookmarks : null,
  progress: saved.progress || null,
  route: { name: 'library' } as any,
  expanded: { 1: true } as Record<number, boolean>,
  searchQuery: '',
  search: { q: '', total: 0, results: [] as api.SearchHit[], loading: false, error: '' },
  lightbox: null as any,
  sheet: false,
  modelModal: null as any,
  ttsInstalled: null as boolean | null,
  ttsDownloading: false,
  currentSec: null as any,
  readPct: 0,
  focusSearch: false,
  tocItemsHtml: '',
  renderedSecs: [] as number[],
};
function save(): void {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify({
      theme: state.theme, fontSize: state.fontSize, font: state.font,
      lineHeight: state.lineHeight, lang: state.lang, syncSearch: state.syncSearch,
      ttsRate: state.ttsRate, ttsAutoNext: state.ttsAutoNext, ttsEngine: state.ttsEngine, ttsEngineVer: 3,
      bookmarks: state.bookmarks, progress: state.progress,
    }));
  } catch (e) { /* 忽略 */ }
}

/* ---------------- 小视图辅助 ---------------- */
let toastTimer = 0;
function toast(msg: string): void {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), 2400);
}
function chartThumb(id: string): string { return '/charts/' + id + '.png'; }
function chartFull(id: string): string { return id === 'map_6' ? '/charts/cmap_6.png' : '/charts/' + id + '.png'; }
function mHeader(title: string, opts: any = {}): string {
  let h = '<div class="m-header">';
  if (opts.back) h += '<button class="m-back" data-action="go" data-hash="' + opts.back + '">' + icon('chevronLeft', 18) + (opts.backLabel || '返回') + '</button>';
  h += '<div class="m-title">' + esc(title) + '</div>';
  // 非主页的头部都提供「回到主页」按钮
  if (opts.home !== false && title !== '生命长进') {
    h += '<button class="icon-btn" data-action="go" data-hash="#/library" title="回到主页" aria-label="回到主页">' + icon('home', 20) + '</button>';
  }
  (opts.actions || []).forEach((a: any) => {
    h += '<button class="icon-btn" data-action="go" data-hash="' + a.hash + '" title="' + esc(a.label) + '">' + icon(a.icon, 20) + '</button>';
  });
  return h + '</div>';
}

function chapterPos(bi: number, ch: number): { bookPos: number; chPos: number } | null {
  for (let i = 0; i < D.books.length; i++) {
    const b = D.books[i];
    if (b.index === bi) {
      for (let j = 0; j < b.chapters.length; j++) {
        if (b.chapters[j].chapter === ch) return { bookPos: i, chPos: j };
      }
      return null;
    }
  }
  return null;
}
function neighbor(bi: number, ch: number, dir: number): any {
  const pos = chapterPos(bi, ch);
  if (!pos) return null;
  const b = D.books[pos.bookPos];
  let bPos = pos.bookPos;
  let cPos = pos.chPos + dir;
  if (cPos < 0) { bPos--; if (bPos < 0) return null; cPos = D.books[bPos].chapters.length - 1; }
  if (cPos >= b.chapters.length) { bPos++; if (bPos >= D.books.length) return null; cPos = 0; }
  const nb = D.books[bPos];
  const nc = nb.chapters[cPos];
  return { bi: nb.index, ch: nc.chapter, bookName: nb.name, num: nc.num, title: nc.title };
}

function makeBookmark(bi: number, ch: number, s: number, time?: number): any {
  const book = BOOK_BY_INDEX[bi];
  const data = chapterData(bi, ch);
  let meta: any = null;
  let bname = book ? book.name : '';
  let ctitle = '';
  let cnum = '';
  if (book) meta = book.chapters.find((c: any) => c.chapter === ch);
  if (meta) { cnum = meta.num; ctitle = meta.title; }
  let secTitle = '';
  let excerpt = '';
  if (data) {
    const outs = data.outline.filter((o) => o.f !== 0 && o.s === s);
    if (outs.length) secTitle = outs.map((o) => o.t).join(' ');
    const inSec = data.content.filter((c) => c.s === s);
    const c0 = inSec.find((c) => c.f === 'c') || inSec[0];
    if (c0) excerpt = c0.x.slice(0, 90) + (c0.x.length > 90 ? '…' : '');
  }
  if (!excerpt) excerpt = '（图表）' + (secTitle || '');
  return { id: bi + '-' + ch + '-' + s, bi, ch, s, bname, cnum, ctitle, secTitle, excerpt, time: time || Date.now() };
}
function defaultBookmarks(): any[] {
  const now = Date.now();
  return [
    makeBookmark(1, 2, 3, now - 1000 * 60 * 60 * 5),
    makeBookmark(2, 23, 1, now - 1000 * 60 * 60 * 27),
    makeBookmark(1, 38, 19, now - 1000 * 60 * 60 * 24 * 3),
  ];
}
let seedBookmarksPending = false;
if (!state.bookmarks) { state.bookmarks = []; seedBookmarksPending = true; }

function fmtTime(ts: number): string {
  const d = new Date(ts), n = new Date();
  const pad = (x: number) => (x < 10 ? '0' + x : '' + x);
  const sameDay = d.toDateString() === n.toDateString();
  const y = new Date(n.getTime() - 86400000);
  if (sameDay) return '今天 ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  if (d.toDateString() === y.toDateString()) return '昨天 ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  if (d.getFullYear() === n.getFullYear()) return (d.getMonth() + 1) + '月' + d.getDate() + '日';
  return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日';
}

/* ---------------- 路由 ---------------- */
const ROUTES = ['library', 'book', 'read', 'search', 'bookmarks', 'maps', 'settings'];
function parseHash(): any {
  const raw = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
  const qi = raw.indexOf('?');
  const path = qi >= 0 ? raw.slice(0, qi) : raw;
  const queryStr = qi >= 0 ? raw.slice(qi + 1) : '';
  const parts = path.split('/').filter(Boolean);
  const r: any = { name: parts[0] || 'library' };
  if (ROUTES.indexOf(r.name) < 0) r.name = 'library';
  if (r.name === 'read') {
    r.bi = Number(parts[1]) || 1; r.ch = Number(parts[2]) || 1;
    const q = new URLSearchParams(queryStr);
    r.s = q.get('s') ? Number(q.get('s')) : null;
  } else if (r.name === 'book') {
    r.bi = Number(parts[1]) || 1;
  } else if (r.name === 'search') {
    const q = new URLSearchParams(queryStr);
    r.q = q.has('q') ? q.get('q') : null;
  }
  return r;
}
function go(hash: string): void {
  if (location.hash === hash) handleRoute();
  else location.hash = hash;
}
let routeSeq = 0;
async function handleRoute(): Promise<void> {
  const seq = ++routeSeq;
  const r = parseHash();
  state.sheet = false; state.lightbox = null;
  if (TTS.active && !ttsAutostartPending) stopTts(true);
  try {
    await ensureLibrary();
    if (r.name === 'read') await ensureChapter(r.bi, r.ch);
  } catch (e: any) {
    toast('加载失败：' + (e && e.message ? e.message : e));
  }
  if (seq !== routeSeq) return;
  if (r.name === 'search' && r.q != null) { state.searchQuery = r.q; r.q = null; }
  if (state.route && state.route.name === 'read' && (state.route.bi !== r.bi || state.route.ch !== r.ch || state.route.name !== r.name)) {
    // 离开阅读页时停止朗读（自动连播除外）
    if (TTS.active && !ttsAutostartPending) stopTts(true);
  }
  state.route = r; state.currentSec = null;
  render();
  if (r.name === 'search' && state.searchQuery.trim()) scheduleSearch();
}

/* ---------------- 变量应用 ---------------- */
function applyVars(): void {
  document.documentElement.setAttribute('data-theme', state.theme);
  app.style.setProperty('--reader-fs', state.fontSize + 'px');
  app.style.setProperty('--font-read', state.font === 'sans' ? 'var(--font-ui)' : 'var(--font-serif)');
  app.style.setProperty('--reader-lh', state.lineHeight);
  syncSystemBars();
}
// Android：同步系统状态栏 / 导航栏图标明暗（深色界面用浅色图标）
function syncSystemBars(): void {
  try {
    const dark = state.theme === 'dark' || !!state.lightbox;
    (window as any).LifeGrouthInsets?.setDarkIcons?.(dark);
  } catch (e) { /* 非 Android */ }
}

/* ---------------- 外壳 ---------------- */
function renderRail(active: string): string {
  let h = '<nav class="rail" aria-label="主导航">';
  h += '<button class="rail-logo" data-action="go" data-hash="#/library" title="回到主页" aria-label="回到主页">' + LOGO_SVG + '</button>';
  NAV.forEach((n) => {
    h += '<button class="rail-item' + (active === n.id ? ' active' : '') + '" data-action="go" data-hash="' + n.hash + '" title="' + n.label + '">' + icon(n.icon, 21) + '<span>' + n.label + '</span></button>';
  });
  h += '<div class="rail-spacer"></div>';
  h += '<button class="rail-item mini" data-action="cycle-theme" title="切换主题（纸白 / 米黄 / 夜间）">' + icon(state.theme === 'dark' ? 'sun' : 'moon', 20) + '</button>';
  return h + '</nav>';
}

function renderPanel(): string {
  const r = state.route;
  const curBi = (r.name === 'read' || r.name === 'book') ? r.bi : null;
  const curCh = r.name === 'read' ? r.ch : null;
  if (curBi) state.expanded[curBi] = true;
  const group = (title: string, books: any[]) => {
    let h = '<div class="tree-group">' + title + '</div>';
    books.forEach((b) => {
      const open = !!state.expanded[b.index];
      h += '<button class="tree-book-head' + (curBi === b.index ? ' current' : '') + '" data-action="toggle-book" data-bi="' + b.index + '" aria-expanded="' + (open ? 'true' : 'false') + '">' +
        '<span class="badge">' + esc(b.abbr) + '</span>' +
        '<span class="tree-book-name">' + esc(b.name) + '</span>' +
        '<span class="tree-book-count">' + b.chapters.length + '</span>' +
        icon('chevronRight', 15, 'class="chev"') + '</button>';
      if (open) {
        h += '<div class="tree-chapters">';
        b.chapters.forEach((c: any) => {
          const on = curCh === c.chapter && curBi === b.index;
          h += '<button class="tree-ch' + (on ? ' active' : '') + '" data-action="go" data-hash="#/read/' + b.index + '/' + c.chapter + '">' +
            '<span class="tree-ch-num">' + c.chapter + '</span><span class="tree-ch-name">' + esc(c.title || ('第' + c.num + '篇')) + '</span></button>';
        });
        h += '</div>';
      }
    });
    return h;
  };
  const ot = D.books.filter((b) => b.index <= 39);
  const nt = D.books.filter((b) => b.index > 39);
  return '<aside class="panel" aria-label="书库">' +
    '<div class="panel-head"><div class="panel-title">书库</div><div class="panel-meta">' + D.books.length + ' 卷 · ' + fmtNum(D.meta.messages) + ' 篇</div></div>' +
    '<div class="panel-scroll" id="panel-scroll">' + group('旧约 · ' + ot.length + ' 卷', ot) + group('新约 · ' + nt.length + ' 卷', nt) + '</div>' +
    '</aside>';
}
function refreshPanel(): void {
  const old = $('#panel-scroll');
  const top = old ? old.scrollTop : 0;
  const el = $('.panel');
  if (!el) return;
  const tmp = document.createElement('div');
  tmp.innerHTML = renderPanel();
  el.replaceWith(tmp.firstElementChild!);
  const sc = $('#panel-scroll');
  if (sc) sc.scrollTop = top;
}

function renderTabbar(active: string): string {
  let h = '<nav class="tabbar" aria-label="底部导航">';
  TABS.forEach((t) => {
    h += '<button class="tab' + (active === t.id ? ' active' : '') + '" data-action="go" data-hash="' + t.hash + '">' + icon(t.icon, 22) + '<span>' + t.label + '</span></button>';
  });
  return h + '</nav>';
}

/* ==========================================================================
   书库首页
   ========================================================================== */
function currentProgress(): any {
  if (state.progress) return state.progress;
  const b = D.books[0];
  const c = b && b.chapters ? b.chapters[0] : null;
  return { bi: b ? b.index : 1, ch: c ? c.chapter : 1, pct: 0, sec: 0 };
}
function renderLibrary(): string {
  const p = currentProgress();
  const book = BOOK_BY_INDEX[p.bi] || D.books[0];
  if (!book) return '<div class="page"><div class="empty">加载中…</div></div>';
  const meta = book.chapters.find((c: any) => c.chapter === p.ch) || book.chapters[0];
  const pct = Math.round(clamp(p.pct, 0, 1) * 100);

  let h = '<div class="page"><div class="page-inner">';
  h += mHeader('生命长进', { actions: [
    { icon: 'search', label: '搜索', hash: '#/search' },
    { icon: 'map', label: '研读图表', hash: '#/maps' },
  ] });

  h += '<section class="hero">' +
    '<div class="hero-main">' +
      '<div class="hero-kicker">离线阅读与朗读 · 书架收录《生命读经》全 ' + fmtNum(D.meta.messages) + ' 篇</div>' +
      '<div class="hero-title">生命长进</div>' +
      '<div class="hero-sub">《生命读经》新旧约 ' + D.meta.books + ' 卷 · ' + fmtNum(D.meta.messages) + ' 篇 · 简体 / 繁体全文离线可读</div>' +
    '</div>' +
    '<div class="hero-resume">' +
      '<div class="hero-resume-kicker">' + icon('play', 13, 'fill="currentColor"') + ' 继续阅读<span class="hero-pct">已读 ' + pct + '%</span></div>' +
      '<div class="hero-resume-book">' + esc(book.name) + ' · 第' + esc(meta.num) + '篇</div>' +
      '<div class="hero-resume-title">' + esc(meta.title) + '</div>' +
      '<div class="hero-bar"><i style="width:' + pct + '%"></i></div>' +
      '<button class="btn btn-primary" data-action="go" data-hash="#/read/' + book.index + '/' + meta.chapter + (p.sec ? '?s=' + p.sec : '') + '">继续阅读' + icon('arrowRight', 16) + '</button>' +
    '</div>' +
  '</section>';

  const stripIds = ['map_4', 'map_7', 'map_1', 'map_9'];
  h += '<div class="section-head"><h2 class="section-title">研读图表 <span class="count">' + CHARTS_DATA.length + ' 张</span></h2>' +
    '<button class="section-link" data-action="go" data-hash="#/maps">查看全部' + icon('chevronRight', 14) + '</button></div>';
  h += '<div class="chart-strip">';
  stripIds.forEach((id) => {
    const c = CHARTS[id];
    h += '<button class="chart-card" data-action="open-map" data-id="' + id + '">' +
      '<div class="chart-thumb"><img src="' + chartThumb(id) + '" alt="" loading="lazy"></div>' +
      '<div class="chart-card-body"><div class="chart-card-title">' + esc(c.title) + '</div><div class="chart-card-sub">' + esc(c.sub) + '</div></div></button>';
  });
  h += '</div>';

  const bookSection = (title: string, books: any[]) => {
    let s = '<div class="section-head"><h2 class="section-title">' + title + ' <span class="count">' + books.length + ' 卷</span></h2></div><div class="book-grid">';
    books.forEach((b) => {
      s += '<button class="book-card" data-action="go" data-hash="#/book/' + b.index + '">' +
        '<span class="badge">' + esc(b.abbr) + '</span>' +
        '<span><div class="book-card-name">' + esc(b.name) + '</div><div class="book-card-meta">' + b.chapters.length + ' 篇</div></span></button>';
    });
    return s + '</div>';
  };
  const ot = D.books.filter((b) => b.index <= 39);
  const nt = D.books.filter((b) => b.index > 39);
  h += bookSection('旧约', ot);
  h += bookSection('新约', nt);
  h += '</div></div>';
  return h;
}

/* ==========================================================================
   书卷详情
   ========================================================================== */
function renderBook(bi: number): string {
  const book = BOOK_BY_INDEX[bi];
  if (!book) return '<div class="page"><div class="page-inner"><div class="empty"><div class="empty-title">未找到该书卷</div></div></div></div>';
  const isOt = book.index <= 39;
  let h = '<div class="page"><div class="page-inner">';
  h += mHeader(book.name, { back: '#/library', backLabel: '书库' });
  h += '<div class="book-hero"><span class="badge lg">' + esc(book.abbr) + '</span>' +
    '<div><div class="book-hero-name">' + esc(book.name) + '</div>' +
    '<div class="book-hero-meta">' + (isOt ? '旧约' : '新约') + ' · 共 ' + book.chapters.length + ' 篇信息</div></div></div>';
  h += '<div class="ch-list">';
  book.chapters.forEach((c: any) => {
    h += '<button class="ch-row" data-action="go" data-hash="#/read/' + book.index + '/' + c.chapter + '">' +
      '<span class="ch-row-num">第 ' + c.chapter + ' 篇</span><span class="ch-row-title">' + esc(c.title || ('第' + c.num + '篇')) + '</span></button>';
  });
  h += '</div></div></div>';
  return h;
}

/* ==========================================================================
   阅读页
   ========================================================================== */
let currentReaderCtx: any = null;

function targetOfSec(s: number): number {
  const rs = state.renderedSecs as number[];
  if (!rs.length) return s;
  for (let i = 0; i < rs.length; i++) if (rs[i] >= s) return rs[i];
  return rs[rs.length - 1];
}
function hasReadable(s: string): boolean {
  return /[\p{L}\p{N}]/u.test(s);
}
function splitSentences(text: string): string[] {
  const out: string[] = [];
  let cur = '';
  const enders = '。！？；!?;.';
  const closers = '”’」』）)】》…"\'’”';
  const spaceClosers = '”’」』）)】》…';
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    cur += ch;
    if (enders.indexOf(ch) >= 0) {
      if (ch === '.' && /\d/.test(text[i - 1] || '') && /\d/.test(text[i + 1] || '')) { i++; continue; }
      let j = i + 1;
      while (j < text.length && (closers.indexOf(text[j]) >= 0 || text[j] === ' ' || text[j] === '\u00a0')) {
        if (text[j] === ' ' || text[j] === '\u00a0') {
          let k = j + 1;
          while (k < text.length && (text[k] === ' ' || text[k] === '\u00a0')) k++;
          if (k < text.length && spaceClosers.indexOf(text[k]) >= 0) { j++; continue; }
          break;
        }
        cur += text[j];
        j++;
      }
      const chunk = cur.trim();
      if (chunk && hasReadable(chunk)) out.push(chunk);
      cur = '';
      i = j;
      continue;
    }
    i++;
  }
  if (cur.trim() && hasReadable(cur)) out.push(cur.trim());
  return out.length ? out : [text];
}
function sentSpans(text: string): string {
  return splitSentences(text).map((x) => '<span class="s">' + esc(x) + '</span>').join('');
}

function buildArticle(data: api.ChapterData): { html: string; chars: number; rendered: number[] } {
  const outBySec: Record<number, api.OutlineRow[]> = {}, cntBySec: Record<number, api.ContentRow[]> = {};
  data.outline.forEach((o) => { (outBySec[o.s] = outBySec[o.s] || []).push(o); });
  data.content.forEach((c) => { (cntBySec[c.s] = cntBySec[c.s] || []).push(c); });
  const secSet = new Set<number>();
  Object.keys(outBySec).forEach((k) => secSet.add(Number(k)));
  Object.keys(cntBySec).forEach((k) => secSet.add(Number(k)));
  const secs = Array.from(secSet).sort((a, b) => a - b);
  const rendered: number[] = [];
  let html = '', chars = 0;

  secs.forEach((s) => {
    const os = outBySec[s] || [], cs = cntBySec[s] || [];
    let inner = '';
    os.forEach((o) => {
      if (o.f === 0) return;
      if (o.f <= 4) {
        const tag = o.f <= 2 ? 'h2' : 'h3';
        inner += '<' + tag + ' class="oh oh-' + o.f + '" data-sec="' + s + '" id="sec-' + s + '">' + esc(o.t) + '</' + tag + '>';
      }
    });
    let i = 0;
    while (i < cs.length) {
      const c = cs[i];
      if (c.f === 'poem') {
        const lines: string[] = [];
        while (i < cs.length && cs[i].f === 'poem') { lines.push(cs[i].x); i++; }
        chars += lines.join('').length;
        inner += '<div class="poem">' + lines.map((l) => '<div class="poem-line s">' + esc(l) + '</div>').join('') + '</div>';
        continue;
      }
      if (c.f === 'reading') {
        const txt = c.x.replace(/^读经[：:]\s*/, '');
        chars += txt.length;
        inner += '<div class="reading"><span class="reading-label">读经</span><p><span class="s">' + esc(txt) + '</span></p></div>';
      } else if (c.f === 'map') {
        const id = c.x.trim();
        const cm = CHARTS[id] || { title: id, sub: '' };
        inner += '<figure class="chart-fig"><button class="chart-img" data-action="open-map" data-id="' + esc(id) + '" title="点击放大">' +
          '<img src="' + chartFull(id) + '" alt="' + esc(cm.title) + '" loading="lazy">' +
          '<span class="zoom-hint">' + icon('expand', 16) + '</span></button>' +
          '<figcaption><span><b>图表</b> · ' + esc(cm.title) + '</span><span>' + esc(cm.sub) + ' · 点击放大</span></figcaption></figure>';
      } else {
        chars += c.x.length;
        inner += '<p class="para">' + sentSpans(c.x) + '</p>';
      }
      i++;
    }
    if (inner) {
      html += '<section class="sec" data-sec="' + s + '">' + inner + '</section>';
      rendered.push(s);
    }
  });
  return { html, chars, rendered };
}

function buildTocItems(outline: api.OutlineRow[]): string {
  let h = '';
  outline.forEach((o) => {
    if (o.f === 0) return;
    const lv = Math.min(Math.max(o.f, 1), 5);
    const on = state.currentSec != null && targetOfSec(o.s) === Number(state.currentSec);
    h += '<button class="toc-item toc-lv' + lv + (on ? ' active' : '') + '" data-action="toc-jump" data-sec="' + o.s + '"' + (on ? ' aria-current="true"' : '') + '>' + esc(o.t) + '</button>';
  });
  return h || '<div class="search-empty" style="padding:16px 10px">本篇无纲目</div>';
}

function renderReader(bi: number, ch: number): string {
  const book = BOOK_BY_INDEX[bi];
  if (!book) return '<div class="page"><div class="page-inner"><div class="empty"><div class="empty-title">未找到该书卷</div></div></div></div>';
  const meta = book.chapters.find((c: any) => c.chapter === ch);
  if (!meta) return '<div class="page"><div class="page-inner"><div class="empty"><div class="empty-title">未找到该篇</div></div></div></div>';
  const data = chapterData(bi, ch);
  const prev = neighbor(bi, ch, -1);
  const next = neighbor(bi, ch, 1);
  currentReaderCtx = { bi, ch, prev, next };

  let articleHtml = '', tocHtml = '', readingText = '';
  if (data) {
    const art = buildArticle(data);
    state.renderedSecs = art.rendered;
    state.tocItemsHtml = buildTocItems(data.outline);
    readingText = '约 ' + fmtNum(art.chars) + ' 字 · 预计 ' + Math.max(1, Math.round(art.chars / 400)) + ' 分钟';
    articleHtml = art.html;
    tocHtml = state.tocItemsHtml;
  } else {
    state.renderedSecs = [];
    state.tocItemsHtml = '';
    articleHtml = '<div class="empty" style="padding:48px 10px"><div class="empty-icon">' + icon('bookOpen', 30) + '</div><div class="empty-title">这一篇暂时无法加载</div><div class="empty-sub">请返回书库重新打开，或检查内容数据库文件是否完整。</div></div>';
  }

  const pnCard = (n: any, dir: string) => {
    if (!n) return '<button class="pn-card ' + dir + '" disabled><span class="pn-label">' + (dir === 'prev' ? '已是第一篇' : '已是最后一篇') + '</span></button>';
    return '<button class="pn-card ' + dir + '" data-action="go" data-hash="#/read/' + n.bi + '/' + n.ch + '">' +
      '<span class="pn-label">' + (dir === 'prev' ? icon('chevronLeft', 14) + '上一篇' : '下一篇' + icon('chevronRight', 14)) + '</span>' +
      '<span class="pn-src">' + esc(n.bookName) + ' · 第' + esc(n.num) + '篇</span>' +
      '<span class="pn-title">' + esc(n.title) + '</span></button>';
  };
  const foot = '<footer class="art-foot"><div class="art-end">本篇完</div><div class="pn-grid">' + pnCard(prev, 'prev') + pnCard(next, 'next') + '</div></footer>';

  let h = '<div class="reader"><div class="reader-col">';
  h += '<div class="reader-bar">' +
    '<button class="icon-btn rb-back" data-action="go" data-hash="#/book/' + bi + '" title="返回书卷">' + icon('arrowLeft', 20) + '</button>' +
    '<button class="icon-btn rb-home" data-action="go" data-hash="#/library" title="回到主页" aria-label="回到主页">' + icon('home', 20) + '</button>' +
    '<div class="crumb-m"><span class="crumb-m-book">' + esc(book.name) + '</span><span class="crumb-m-ch">第' + esc(meta.num) + '篇</span></div>' +
    '<div class="crumb"><span class="crumb-book">' + esc(book.name) + '</span><span class="crumb-sep">/</span><span class="crumb-ch">第' + esc(meta.num) + '篇 · ' + esc(meta.title) + '</span></div>' +
    '<div class="bar-spacer"></div>' +
    '<div class="fs-ctl hide-m"><button data-action="font-dec" title="缩小字号 (−)">A−</button><span class="fs-val">' + state.fontSize + '</span><button data-action="font-inc" title="放大字号 (+)">A+</button></div>' +
    '<button class="icon-btn" id="btn-tts" data-action="tts-speak" title="朗读 (P)">' + icon('volume', 20) + '</button>' +
    '<button class="icon-btn" id="btn-bookmark" data-action="toggle-bookmark" title="书签 (B)">' + icon('bookmark', 20) + '</button>' +
    '<button class="icon-btn only-toc-btn" data-action="open-toc" title="本篇纲目">' + icon('list', 20) + '</button>' +
    '<div class="reader-progress"><i></i></div>' +
  '</div>';

  h += '<div class="reader-scroll" id="reader-scroll"><article class="article">' +
    '<header class="art-head">' +
      '<div class="art-kicker">' + esc(book.name) + ' · 第 ' + ch + ' / ' + book.chapters.length + ' 篇</div>' +
      '<h1 class="art-title">第' + esc(meta.num) + '篇　' + esc(meta.title) + '</h1>' +
      '<div class="art-meta">' + (readingText ? '<span>' + icon('clock', 14) + readingText + '</span>' : '') + '<span>' + (bi <= 39 ? '旧约' : '新约') + '</span></div>' +
    '</header>' +
    articleHtml + foot +
  '</article></div>' +
  '<div class="tts-bar" id="tts-bar"></div>';

  h += '</div>';
  if (data) {
    h += '<aside class="toc" aria-label="本篇纲目"><div class="toc-head"><span>本篇纲目</span><span>' + Math.max(0, data.outline.length - 1) + ' 节</span></div><div class="toc-list" id="toc-list">' + tocHtml + '</div></aside>';
  }
  h += '</div>';
  return h;
}

function isBookmarked(s: number): boolean {
  const r = state.route;
  return state.bookmarks.some((b: any) => b.bi === r.bi && b.ch === r.ch && b.s === s);
}
function updateBookmarkBtn(): void {
  const btn = $('#btn-bookmark');
  if (!btn) return;
  const s = Number(state.currentSec || 1);
  const on = isBookmarked(s);
  btn.classList.toggle('active', on);
  btn.innerHTML = icon('bookmark', 20, on ? 'fill="currentColor"' : '');
}
function updateTocActive(): void {
  const cur = Number(state.currentSec || 0);
  $$('.toc-item').forEach((el) => {
    const on = targetOfSec(Number((el as HTMLElement).dataset.sec)) === cur;
    el.classList.toggle('active', on);
    if (on) el.setAttribute('aria-current', 'true'); else el.removeAttribute('aria-current');
  });
  const side = $('.toc .toc-item.active');
  if (side) side.scrollIntoView({ block: 'nearest' });
}
function jumpToSec(s: number, instant: boolean): void {
  const sc = $('#reader-scroll');
  if (!sc) return;
  const secs = $$('section.sec', sc);
  if (!secs.length) return;
  let el = secs.find((x) => Number(x.dataset.sec) === s);
  if (!el) el = secs.find((x) => Number(x.dataset.sec) > s) || secs[secs.length - 1];
  const top = Math.max(0, el.offsetTop - 62);
  if (instant) sc.scrollTop = top;
  else sc.scrollTo({ top, behavior: 'smooth' });
}

let scrollRaf = 0, saveTimer = 0;
function onReaderScroll(): void {
  if (scrollRaf) return;
  scrollRaf = requestAnimationFrame(() => {
    scrollRaf = 0;
    const sc = $('#reader-scroll');
    if (!sc) return;
    const secs = $$('section.sec', sc);
    let cur: any = secs.length ? secs[0].dataset.sec : '1';
    for (let i = 0; i < secs.length; i++) {
      if (secs[i].getBoundingClientRect().top <= 150) cur = secs[i].dataset.sec; else break;
    }
    const max = sc.scrollHeight - sc.clientHeight;
    const pct = max > 4 ? clamp(sc.scrollTop / max, 0, 1) : 1;
    const bar = $('.reader-progress > i');
    if (bar) bar.style.width = (pct * 100).toFixed(1) + '%';
    if (String(cur) !== String(state.currentSec) || Math.abs(pct - state.readPct) > 0.004) {
      state.currentSec = cur; state.readPct = pct;
      updateTocActive(); updateBookmarkBtn();
      const r = state.route;
      if (r.name === 'read' && chapterData(r.bi, r.ch)) {
        state.progress = { bi: r.bi, ch: r.ch, pct, sec: Number(cur) };
        clearTimeout(saveTimer); saveTimer = window.setTimeout(save, 250);
      }
    }
  });
}

function afterReaderRender(): void {
  const r = state.route;
  const sc = $('#reader-scroll');
  if (!sc) return;
  state.currentSec = null;
  sc.addEventListener('scroll', onReaderScroll, { passive: true });
  const hasData = !!chapterData(r.bi, r.ch);
  if (hasData) {
    if (r.s) requestAnimationFrame(() => { jumpToSec(r.s, true); onReaderScroll(); });
    else if (state.progress && state.progress.bi === r.bi && state.progress.ch === r.ch && state.progress.pct > 0.02 && state.progress.pct < 0.98) {
      requestAnimationFrame(() => { const max = sc.scrollHeight - sc.clientHeight; sc.scrollTop = state.progress.pct * max; onReaderScroll(); });
    } else { sc.scrollTop = 0; onReaderScroll(); }
  }
  // 左右滑动切换上一篇 / 下一篇（单指横向快速滑动；双指、长按、选中文字时不触发）
  let swX = 0, swY = 0, swT = 0, swTrack = false;
  sc.addEventListener('touchstart', (e: TouchEvent) => {
    if (e.touches.length !== 1) { swTrack = false; return; }
    const t = e.touches[0];
    swX = t.clientX; swY = t.clientY; swT = Date.now(); swTrack = true;
  }, { passive: true });
  sc.addEventListener('touchcancel', () => { swTrack = false; }, { passive: true });
  sc.addEventListener('touchend', (e: TouchEvent) => {
    if (!swTrack) return;
    swTrack = false;
    const t = e.changedTouches[0];
    if (!t) return;
    const dx = t.clientX - swX, dy = t.clientY - swY, dt = Date.now() - swT;
    if (dt > 800 || Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.6) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return;
    stepChapter(dx < 0 ? 1 : -1);
  }, { passive: true });
  updateBookmarkBtn();
  if (ttsAutostartPending) { ttsAutostartPending = false; startTts(0); }
}

/* ==========================================================================
   搜索
   ========================================================================== */
const SEARCH_SUGGEST = ['撒但', '逾越节', '那灵', '恩典'];
function hlText(text: string, q: string): string {
  if (!q) return esc(text);
  let out = '', i = 0;
  while (true) {
    const j = text.indexOf(q, i);
    if (j < 0) { out += esc(text.slice(i)); break; }
    out += esc(text.slice(i, j)) + '<mark>' + esc(text.slice(j, j + q.length)) + '</mark>';
    i = j + q.length;
  }
  return out;
}
function searchResultsHtml(): string {
  const typed = state.searchQuery.trim();
  const s = state.search;
  if (!typed) {
    let h = '<div class="search-summary">试试这些关键词</div><div class="suggest-grid">';
    SEARCH_SUGGEST.forEach((k) => {
      h += '<button class="suggest-card" data-action="search-term" data-q="' + esc(k) + '"><div class="suggest-word">' + esc(k) + '</div><div class="suggest-meta">点击搜索全文</div></button>';
    });
    return h + '</div>';
  }
  if (s.loading && s.q !== typed) return '<div class="search-empty">搜索中…</div>';
  if (s.error) return '<div class="search-empty">搜索出错：' + esc(s.error) + '</div>';
  if (s.q !== typed) return '<div class="search-empty">搜索中…</div>';
  if (s.total === 0) {
    return '<div class="search-empty">没有找到「' + esc(typed) + '」。<br>可以换个关键词，或在下方开启「简繁互通」。</div>';
  }
  let h = '<div class="search-summary">找到 <b>' + fmtNum(s.total) + '</b> 处「' + esc(typed) + '」</div><div class="result-list">';
  s.results.forEach((r: api.SearchHit) => {
    const bk = BOOK_BY_INDEX[r.bi];
    h += '<button class="result" data-action="open-result" data-bi="' + r.bi + '" data-ch="' + r.ch + '" data-s="' + r.s + '">' +
      '<div class="result-src"><span class="badge">' + esc(bk ? bk.abbr : '') + '</span><span>' + esc(r.b) + '</span><span class="result-ch">· ' + esc(r.title) + '</span></div>' +
      '<div class="result-text">' + hlText(r.snip, typed) + '</div></button>';
  });
  h += '</div>';
  if (s.total > s.results.length) h += '<div class="search-empty" style="padding:16px 4px">仅显示前 ' + s.results.length + ' 条（共 ' + fmtNum(s.total) + ' 条）</div>';
  return h;
}
function refreshSearchResults(): void {
  const box = $('#search-results');
  if (box) box.innerHTML = searchResultsHtml();
}
let searchTimer = 0, searchSeq = 0;
function scheduleSearch(): void {
  clearTimeout(searchTimer);
  const q = state.searchQuery.trim();
  if (!q) {
    state.search = { q: '', total: 0, results: [], loading: false, error: '' };
    refreshSearchResults();
    return;
  }
  state.search.loading = true;
  refreshSearchResults();
  searchTimer = window.setTimeout(() => runSearch(q), 180);
}
async function runSearch(q: string): Promise<void> {
  const seq = ++searchSeq;
  try {
    const r = await api.search(state.lang, q, state.syncSearch);
    if (seq !== searchSeq) return;
    state.search = { q, total: r.total, results: r.results, loading: false, error: '' };
  } catch (e: any) {
    if (seq !== searchSeq) return;
    state.search = { q, total: 0, results: [], loading: false, error: e && e.message ? e.message : String(e) };
  }
  refreshSearchResults();
}
function renderSearch(): string {
  const q = state.searchQuery;
  let h = '<div class="page"><div class="page-inner page-narrow">';
  h += mHeader('搜索', {});
  h += '<div class="search-hero">' +
    '<h1 class="page-title">全文搜索</h1>' +
    '<p class="page-sub">在《生命读经》全部 ' + fmtNum(D.meta.messages) + ' 篇信息中查找关键词</p>' +
    '<div class="search-box" style="margin-top:18px">' + icon('search', 20) +
      '<input id="search-input" type="search" placeholder="搜索关键词，如：撒但、逾越节、恩典" value="' + esc(q) + '" autocomplete="off" spellcheck="false" enterkeyhint="search">' +
      '<kbd>Ctrl K</kbd></div>' +
    '<div class="search-tools"><span class="label">试试：</span>';
  SEARCH_SUGGEST.forEach((k) => {
    h += '<button class="chip" data-action="search-term" data-q="' + esc(k) + '">' + esc(k) + '</button>';
  });
  h += '<span class="spacer"></span><label class="switch" title="用简体搜也能命中繁体，反之亦然（当前文字没有结果时自动尝试另一种文字）"><input type="checkbox" data-action="toggle-sync"' + (state.syncSearch ? ' checked' : '') + '><span class="track"></span>简繁互通</label></div>' +
    '</div>';
  h += '<div id="search-results">' + searchResultsHtml() + '</div>';
  h += '</div></div>';
  return h;
}
function bindSearch(): void {
  const inp = $('#search-input') as HTMLInputElement | null;
  if (!inp) return;
  inp.addEventListener('input', () => {
    state.searchQuery = inp.value;
    scheduleSearch();
  });
  if (state.focusSearch) {
    state.focusSearch = false;
    inp.focus();
    inp.setSelectionRange(inp.value.length, inp.value.length);
  }
}

/* ==========================================================================
   书签
   ========================================================================== */
function renderBookmarks(): string {
  const list = state.bookmarks.slice().sort((a: any, b: any) => b.time - a.time);
  let h = '<div class="page"><div class="page-inner page-narrow">';
  h += mHeader('书签', {});
  h += '<div class="page-head"><h1 class="page-title">书签</h1><p class="page-sub">' + (list.length ? '共 ' + list.length + ' 条 · 仅保存在本机' : '阅读时点击右上角书签按钮，即可收藏当前段落') + '</p></div>';
  if (!list.length) {
    h += '<div class="empty"><div class="empty-icon">' + icon('bookmark', 30) + '</div><div class="empty-title">还没有书签</div><div class="empty-sub">在阅读页点击右上角的书签按钮，<br>就能把当前段落收藏到这里，方便随时回看。</div></div>';
  } else {
    h += '<div class="bm-list">';
    list.forEach((b: any) => {
      h += '<div class="bm-card">' +
        '<div class="bm-top"><span class="badge">' + esc((BOOK_BY_INDEX[b.bi] || {}).abbr || '') + '</span>' +
        '<span class="bm-src">' + esc(b.bname) + ' · 第' + esc(b.cnum) + '篇 ' + esc(b.ctitle) + '</span>' +
        '<span class="bm-time">' + fmtTime(b.time) + '</span></div>' +
        (b.secTitle ? '<div class="bm-sec">纲目 · ' + esc(b.secTitle) + '</div>' : '') +
        '<div class="bm-text" data-action="go" data-hash="#/read/' + b.bi + '/' + b.ch + '?s=' + b.s + '">' + esc(b.excerpt) + '</div>' +
        '<div class="bm-actions">' +
          '<button class="btn btn-sm btn-ghost" data-action="go" data-hash="#/read/' + b.bi + '/' + b.ch + '?s=' + b.s + '">' + icon('arrowRight', 15) + '跳转到此处</button>' +
          '<button class="btn btn-sm btn-ghost" data-action="del-bookmark" data-id="' + esc(b.id) + '">' + icon('trash', 15) + '删除</button>' +
        '</div></div>';
    });
    h += '</div>';
  }
  h += '</div></div>';
  return h;
}

/* ==========================================================================
   图表与灯箱
   ========================================================================== */
function renderMaps(): string {
  let h = '<div class="page"><div class="page-inner">';
  h += mHeader('研读图表', { back: '#/library', backLabel: '书库' });
  h += '<div class="page-head"><h1 class="page-title">研读图表</h1><p class="page-sub">' + CHARTS_DATA.length + ' 张结构图 · 帮助把握神圣启示的脉络 · 点击查看大图</p></div>';
  h += '<div class="maps-grid">';
  CHARTS_DATA.forEach((c) => {
    h += '<button class="chart-card" data-action="open-map" data-id="' + c[0] + '">' +
      '<div class="chart-thumb"><img src="' + chartThumb(c[0]) + '" alt="" loading="lazy"></div>' +
      '<div class="chart-card-body"><div class="chart-card-title">' + esc(c[1]) + '</div><div class="chart-card-sub">' + esc(c[2]) + '</div></div></button>';
  });
  h += '</div></div></div>';
  return h;
}
function lightboxHtml(): string {
  const l = state.lightbox;
  const idx = CHARTS_DATA.findIndex((c) => c[0] === l.id);
  const c = CHARTS_DATA[idx] || ['', '图表', ''];
  return '<div class="lightbox' + (l.showOps ? ' show-ops' : '') + '" role="dialog" aria-modal="true" aria-label="' + esc(c[1]) + '">' +
    '<div class="lb-top"><div class="lb-title">' + esc(c[1]) + '</div><div class="lb-sub">' + esc(c[2]) + '</div>' +
    '<div class="lb-actions">' +
      '<button class="icon-btn" data-action="lb-prev" title="上一张 (←)">' + icon('chevronLeft') + '</button>' +
      '<button class="icon-btn" data-action="lb-next" title="下一张 (→)">' + icon('chevronRight') + '</button>' +
      '<button class="icon-btn" data-action="lb-zoom-out" title="缩小 (-)">' + icon('zoomOut') + '</button>' +
      '<span class="lb-zoom" id="lb-zoom">' + Math.round(l.scale * 100) + '%</span>' +
      '<button class="icon-btn" data-action="lb-zoom-in" title="放大 (+)">' + icon('zoomIn') + '</button>' +
      '<button class="icon-btn" data-action="lb-reset" title="适应窗口 (0)">' + icon('reset') + '</button>' +
      '<button class="icon-btn" data-action="lb-close" title="关闭 (Esc)">' + icon('x') + '</button>' +
    '</div></div>' +
    '<div class="lb-stage" id="lb-stage"><img id="lb-img" src="' + chartFull(l.id) + '" alt="' + esc(c[1]) + '" draggable="false" style="transform: translate(' + l.tx + 'px, ' + l.ty + 'px) scale(' + l.scale + ')"></div>' +
    '<div class="lb-foot"><span>' + (idx + 1) + ' / ' + CHARTS_DATA.length + '</span><span>双指/滚轮缩放 · 单指拖动 · 双击放大</span></div>' +
    '</div>';
}
function sheetHtml(): string {
  return '<div class="sheet-backdrop" data-action="close-sheet"></div>' +
    '<div class="sheet" role="dialog" aria-modal="true" aria-label="本篇纲目">' +
    '<div class="sheet-grip"></div>' +
    '<div class="sheet-head"><div class="sheet-title">本篇纲目</div>' +
      '<div class="fs-ctl"><button data-action="font-dec" title="缩小字号">A−</button><span class="fs-val">' + state.fontSize + '</span><button data-action="font-inc" title="放大字号">A+</button></div>' +
      '<button class="icon-btn" data-action="close-sheet" title="关闭">' + icon('x') + '</button></div>' +
    '<div class="toc-list">' + state.tocItemsHtml + '</div>' +
    '</div>';
}
function modalHtml(): string {
  const m = state.modelModal;
  const pct = m.total > 0 ? Math.min(100, Math.round(m.received / m.total * 100)) : 0;
  let body = '', actions = '';
  if (m.stage === 'prompt') {
    body = '<p class="modal-text">' + engineInfo().prompt + '</p>';
    actions = '<button class="btn" data-action="model-close">暂不下载</button><button class="btn btn-primary" data-action="model-download">' + icon('download', 16) + '下载语音模型</button>';
  } else if (m.stage === 'error') {
    body = '<p class="modal-text">下载失败：' + esc(m.error) + '<br>请检查网络连接后重试。</p>';
    actions = '<button class="btn" data-action="model-close">关闭</button><button class="btn btn-primary" data-action="model-download">重试</button>';
  } else if (m.stage === 'extracting') {
    body = '<div class="dl-bar"><i id="dl-progress" style="width:100%"></i></div><div class="dl-text" id="dl-text">正在解压语音模型…</div>';
    actions = '<button class="btn" data-action="model-close">后台进行</button>';
  } else if (m.stage === 'done') {
    body = '<p class="modal-text">语音模型已就绪，可以开始朗读了。</p>';
    actions = '<button class="btn btn-primary" data-action="model-close">完成</button>';
  } else {
    body = '<div class="dl-bar"><i id="dl-progress" style="width:' + pct + '%"></i></div><div class="dl-text" id="dl-text">' + esc(m.file || '准备下载…') + (m.total > 0 ? ' · ' + (m.received / 1048576).toFixed(1) + ' / ' + (m.total / 1048576).toFixed(1) + ' MB（' + pct + '%）' : '') + '</div>';
    actions = '<button class="btn" data-action="model-close">后台下载</button>';
  }
  return '<div class="modal-backdrop" data-action="modal-backdrop"><div class="modal" role="dialog" aria-modal="true" aria-label="下载中文语音模型"><h3 class="modal-title">下载中文语音模型</h3>' + body + '<div class="modal-actions">' + actions + '</div></div></div>';
}
function updateModalHtml(): string {
  const u = state.updateModal; const info = u.info;
  const pct = u.total > 0 ? Math.min(100, Math.round(u.received / u.total * 100)) : 0;
  const sizeTxt = (info.size / 1048576).toFixed(1) + ' MB';
  let body = '', actions = '';
  if (u.stage === 'prompt') {
    body = '<p class="modal-text">当前版本 <b>v' + esc(info.current) + '</b>，可用新版本 <b>v' + esc(info.version) + '</b>（' + sizeTxt + '）。</p>' +
      (info.notes && info.notes.length ? '<ul class="upd-notes">' + info.notes.map((n: string) => '<li>' + esc(n) + '</li>').join('') + '</ul>' : '');
    actions = '<button class="btn" data-action="update-skip">跳过此版本</button><button class="btn" data-action="update-close">稍后</button><button class="btn btn-primary" data-action="update-download">' + icon('download', 16) + '立即更新</button>';
  } else if (u.stage === 'downloading') {
    body = '<div class="dl-bar"><i id="upd-progress" style="width:' + pct + '%"></i></div><div class="dl-text" id="upd-text">' + esc(u.file || '准备下载…') + (u.total > 0 ? ' · ' + (u.received / 1048576).toFixed(1) + ' / ' + (u.total / 1048576).toFixed(1) + ' MB（' + pct + '%）' : '') + '</div>';
    actions = '<button class="btn" data-action="update-close">后台下载</button>';
  } else if (u.stage === 'done') {
    body = '<p class="modal-text">' + esc(u.message || '更新包已下载完成。') + '</p>';
    actions = '<button class="btn btn-primary" data-action="update-close">完成</button>';
  } else {
    body = '<p class="modal-text">更新失败：' + esc(u.error) + '</p>';
    actions = '<button class="btn" data-action="update-close">关闭</button><button class="btn btn-primary" data-action="update-download">重试</button>';
  }
  return '<div class="modal-backdrop" data-action="update-backdrop"><div class="modal" role="dialog" aria-modal="true" aria-label="软件更新"><h3 class="modal-title">' + (u.stage === 'prompt' ? '发现新版本 v' + esc(info.version) : '软件更新') + '</h3>' + body + '<div class="modal-actions">' + actions + '</div></div></div>';
}
function renderOverlay(): void {
  if (state.lightbox) { overlay.innerHTML = lightboxHtml(); bindLbDrag(); }
  else if (state.updateModal) { overlay.innerHTML = updateModalHtml(); }
  else if (state.modelModal) { overlay.innerHTML = modalHtml(); }
  else if (state.sheet) { overlay.innerHTML = sheetHtml(); }
  else overlay.innerHTML = '';
  syncSystemBars();
}
let lbDrag: any = null;
function lbUpdate(): void {
  const l = state.lightbox; const img = $('#lb-img') as HTMLImageElement | null;
  if (!l || !img) return;
  img.style.transform = 'translate(' + l.tx + 'px, ' + l.ty + 'px) scale(' + l.scale + ')';
  const z = $('#lb-zoom'); if (z) z.textContent = Math.round(l.scale * 100) + '%';
}
function lbZoom(f: number): void {
  const l = state.lightbox; if (!l) return;
  l.scale = clamp(+(l.scale * f).toFixed(3), 1, 6);
  if (l.scale <= 1) { l.tx = 0; l.ty = 0; }
  lbUpdate();
}
function lbReset(): void { const l = state.lightbox; if (!l) return; l.scale = 1; l.tx = 0; l.ty = 0; lbUpdate(); }
function lbStep(dir: number): void {
  const l = state.lightbox; if (!l) return;
  const idx = CHARTS_DATA.findIndex((c) => c[0] === l.id);
  const n = (idx + dir + CHARTS_DATA.length) % CHARTS_DATA.length;
  state.lightbox = { id: CHARTS_DATA[n][0], scale: 1, tx: 0, ty: 0, showOps: true };
  renderOverlay();
}
function bindLbDrag(): void {
  const stage = $('#lb-stage'); if (!stage) return;
  stage.addEventListener('wheel', (e: WheelEvent) => {
    e.preventDefault();
    lbZoom(e.deltaY < 0 ? 1.15 : 1 / 1.15);
  }, { passive: false });
  stage.addEventListener('dblclick', () => {
    const l = state.lightbox; if (!l) return;
    if (l.scale > 1) { l.scale = 1; l.tx = 0; l.ty = 0; } else { l.scale = 2; l.tx = 0; l.ty = 0; }
    lbUpdate();
  });
  // 移动端手势：单指拖动平移（放大后），双指捏合缩放；单指轻点切换操作按钮显隐
  const pointers = new Map<number, { x: number; y: number }>();
  let drag: any = null;
  let pinch: any = null;
  let tapStart: { x: number; y: number; t: number; moved: boolean } | null = null;
  const beginDrag = (e: PointerEvent, l: any) => {
    drag = { x: e.clientX, y: e.clientY, tx: l.tx, ty: l.ty };
  };
  stage.addEventListener('pointerdown', (e: PointerEvent) => {
    const l = state.lightbox; if (!l) return;
    if (pointers.size === 0) tapStart = { x: e.clientX, y: e.clientY, t: Date.now(), moved: false };
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { (stage as any).setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    if (pointers.size === 2) {
      const pts = Array.from(pointers.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      pinch = {
        dist, scale: l.scale, tx: l.tx, ty: l.ty,
        mx: (pts[0].x + pts[1].x) / 2, my: (pts[0].y + pts[1].y) / 2,
      };
      drag = null;
      stage.classList.add('dragging');
    } else if (pointers.size === 1 && l.scale > 1) {
      beginDrag(e, l);
      stage.classList.add('dragging');
    }
  });
  stage.addEventListener('pointermove', (e: PointerEvent) => {
    const l = state.lightbox; if (!l || !pointers.has(e.pointerId)) return;
    if (tapStart && Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y) > 14) tapStart.moved = true;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size >= 2 && pinch) {
      const pts = Array.from(pointers.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      const mx = (pts[0].x + pts[1].x) / 2, my = (pts[0].y + pts[1].y) / 2;
      l.scale = +clamp(pinch.scale * (dist / pinch.dist), 1, 6).toFixed(3);
      if (l.scale <= 1) { l.tx = 0; l.ty = 0; }
      else { l.tx = pinch.tx + (mx - pinch.mx); l.ty = pinch.ty + (my - pinch.my); }
      lbUpdate();
    } else if (pointers.size === 1 && drag) {
      l.tx = drag.tx + (e.clientX - drag.x);
      l.ty = drag.ty + (e.clientY - drag.y);
      lbUpdate();
    }
  });
  const end = (e: PointerEvent) => {
    const wasSingle = pointers.size === 1;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 1) {
      // 双指松开一根后，剩下的一根继续用于拖动（仅在放大状态）
      const l = state.lightbox;
      const rest = Array.from(pointers.values())[0];
      if (l && l.scale > 1 && rest) drag = { x: rest.x, y: rest.y, tx: l.tx, ty: l.ty };
      else drag = null;
      tapStart = null;
    } else if (pointers.size === 0) {
      const ts = tapStart;
      drag = null; pinch = null; tapStart = null;
      stage.classList.remove('dragging');
      if (ts && wasSingle && !ts.moved && Date.now() - ts.t < 500 && Date.now() - (bindLbDrag as any)._lastTap > 300) {
        const l = state.lightbox;
        if (l) {
          l.showOps = !l.showOps;
          (bindLbDrag as any)._lastTap = Date.now();
          renderOverlay();
          return;
        }
      }
    }
  };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', end);
  stage.addEventListener('pointerleave', (e: PointerEvent) => { if (e.buttons === 0) end(e); });
  // 触屏兜底（与指针事件互斥，防止 Android WebView 不派发 pointer 轻点）
  let tStart: { x: number; y: number; t: number; moved: boolean } | null = null;
  stage.addEventListener('touchstart', (e: TouchEvent) => {
    if (e.touches.length === 1) {
      const p = e.touches[0];
      tStart = { x: p.clientX, y: p.clientY, t: Date.now(), moved: false };
    } else tStart = null;
  }, { passive: true });
  stage.addEventListener('touchmove', (e: TouchEvent) => {
    if (!tStart || !e.touches[0]) return;
    const p = e.touches[0];
    if (Math.hypot(p.clientX - tStart.x, p.clientY - tStart.y) > 14) tStart.moved = true;
  }, { passive: true });
  stage.addEventListener('touchend', (e: TouchEvent) => {
    const ts = tStart; tStart = null;
    if (!ts || e.touches.length > 0) return;
    if (ts.moved || Date.now() - ts.t > 500) return;
    if (Date.now() - (bindLbDrag as any)._lastTap < 300) return;
    const l = state.lightbox;
    if (l) {
      l.showOps = !l.showOps;
      (bindLbDrag as any)._lastTap = Date.now();
      renderOverlay();
    }
  }, { passive: true });
}

/* ==========================================================================
   设置
   ========================================================================== */
function renderSettings(): string {
  const themes = [
    { id: 'paper', name: '纸白', bg: '#F6F1E9', card: '#FFFDF9', text: '#2C221B', line: '#8B5A34' },
    { id: 'sepia', name: '米黄', bg: '#EEE3CB', card: '#F7EEDB', text: '#3A2D1E', line: '#8A5730' },
    { id: 'dark', name: '夜间', bg: '#14110E', card: '#1D1915', text: '#E9E0D4', line: '#D7A46E' },
  ];
  let h = '<div class="page"><div class="page-inner page-narrow">';
  h += mHeader('设置', {});
  h += '<div class="page-head"><h1 class="page-title">设置</h1><p class="page-sub">所有设置即时生效，并保存在本机</p></div>';

  // 外观
  h += '<div class="set-group"><div class="set-group-title">外观</div><div class="set-card"><div class="theme-tiles">';
  themes.forEach((t) => {
    const on = state.theme === t.id;
    h += '<button class="theme-tile' + (on ? ' on' : '') + '" data-action="set-theme" data-theme="' + t.id + '">' +
      '<div class="theme-prev" style="background:' + t.bg + '">' +
        '<div class="tp-title" style="color:' + t.text + '">生命长进</div>' +
        '<div class="tp-line" style="background:' + t.line + '"></div>' +
        '<div class="tp-line short" style="background:' + t.line + '"></div>' +
        '<div class="tp-line" style="background:' + t.text + ';opacity:.18"></div>' +
      '</div>' +
      '<div class="theme-name">' + t.name + '<span>' + (on ? icon('check', 15) : '') + '</span></div></button>';
  });
  h += '</div></div></div>';

  // 阅读
  h += '<div class="set-group"><div class="set-group-title">阅读</div><div class="set-card">' +
    '<div class="set-row"><div class="set-label"><div class="set-name">正文字号</div><div class="set-desc">15 – 24 px，也可在阅读页用 A− / A+ 或键盘 + − 调整</div></div>' +
      '<div class="stepper"><button class="icon-btn" data-action="font-dec" title="缩小">−</button><span class="val fs-val">' + state.fontSize + '</span><button class="icon-btn" data-action="font-inc" title="放大">+</button></div></div>' +
    '<div class="set-row"><div class="set-label"><div class="set-name">正文字体</div><div class="set-desc">衬线（宋体）更有书卷气；黑体更清晰</div></div>' +
      '<div class="seg"><button class="' + (state.font === 'serif' ? 'on' : '') + '" data-action="set-font" data-val="serif">衬线</button><button class="' + (state.font === 'sans' ? 'on' : '') + '" data-action="set-font" data-val="sans">黑体</button></div></div>' +
    '<div class="set-row"><div class="set-label"><div class="set-name">行距</div><div class="set-desc">宽松行距适合长时间阅读</div></div>' +
      '<div class="seg"><button class="' + (state.lineHeight === '1.9' ? 'on' : '') + '" data-action="set-lh" data-val="1.9">标准</button><button class="' + (state.lineHeight === '2.15' ? 'on' : '') + '" data-action="set-lh" data-val="2.15">宽松</button></div></div>' +
  '</div></div>';

  // 语言与显示
  h += '<div class="set-group"><div class="set-group-title">语言与显示</div><div class="set-card">' +
    '<div class="set-row"><div class="set-label"><div class="set-name">正文文字</div><div class="set-desc">简体与繁体全文均内置，切换不影响阅读位置</div></div>' +
      '<div class="seg"><button class="' + (state.lang === 'gb' ? 'on' : '') + '" data-action="set-lang" data-lang="gb">简体</button><button class="' + (state.lang === 'big5' ? 'on' : '') + '" data-action="set-lang" data-lang="big5">繁體</button></div></div>' +
    '<div class="set-row"><div class="set-label"><div class="set-name">简繁互通搜索</div><div class="set-desc">用简体搜索也能找到繁体内容，反之亦然（当前文字无结果时自动换另一种文字查找）</div></div>' +
      '<label class="switch"><input type="checkbox" data-action="toggle-sync"' + (state.syncSearch ? ' checked' : '') + '><span class="track"></span></label></div>' +
  '</div></div>';

  // 朗读
  const inst = state.ttsInstalled;
  const eng = engineInfo();
  let engineRight = '';
  if (!api.isTauri) engineRight = '<span class="chip" style="pointer-events:none">浏览器演示</span>';
  else if (inst === true) engineRight = '<span class="chip set-chip-ok" style="pointer-events:none">' + icon('check', 14) + '已安装</span><button class="btn btn-sm" data-action="model-remove">删除模型</button>';
  else if (inst === false) engineRight = '<button class="btn btn-sm btn-primary" data-action="model-prompt">' + icon('download', 14) + '下载模型（' + eng.size + '）</button>';
  else engineRight = '<span class="chip" style="pointer-events:none">检测中…</span>';
  h += '<div class="set-group"><div class="set-group-title">朗读</div><div class="set-card">' +
    '<div class="set-row col"><div class="set-label"><div class="set-name">朗读引擎</div><div class="set-desc">' + esc(eng.desc) + '</div></div>' +
      '<div class="seg full"><button class="' + (state.ttsEngine === 'piper' ? 'on' : '') + '" data-action="set-tts-engine" data-val="piper">超文（推荐）</button><button class="' + (state.ttsEngine === 'melo' ? 'on' : '') + '" data-action="set-tts-engine" data-val="melo">MeloTTS</button><button class="' + (state.ttsEngine === 'clone' ? 'on' : '') + '" data-action="set-tts-engine" data-val="clone">高保真克隆</button></div></div>' +
    '<div class="set-row"><div class="set-label"><div class="set-name">语速</div><div class="set-desc">朗读语速（播放端变速，保持音高），也可在播放条上快速切换</div></div>' +
      '<div class="seg">' + [['0.8', '慢'], ['1', '正常'], ['1.25', '快']].map((p) => {
        return '<button class="' + (Number(state.ttsRate) === Number(p[0]) ? 'on' : '') + '" data-action="set-tts-rate" data-val="' + p[0] + '">' + p[1] + '</button>';
      }).join('') + '</div></div>' +
    '<div class="set-row"><div class="set-label"><div class="set-name">自动连播下一篇</div><div class="set-desc">本篇读完后自动翻到下一篇，从开头继续朗读</div></div>' +
      '<label class="switch"><input type="checkbox" data-action="toggle-tts-next"' + (state.ttsAutoNext ? ' checked' : '') + '><span class="track"></span></label></div>' +
    '<div class="set-row"><div class="set-label"><div class="set-name">语音模型</div><div class="set-desc">' + esc(eng.short) + ' 离线语音模型（' + esc(eng.size) + '）；不内置任何音频文件，模型仅在首次使用时按需下载</div></div>' +
      '<div style="display:flex;align-items:center;gap:8px;flex:none">' + engineRight + '</div></div>' +
  '</div></div>';

  // 数据
  h += '<div class="set-group"><div class="set-group-title">数据</div><div class="set-card">' +
    '<div class="set-row"><div class="set-label"><div class="set-name">书签、阅读进度与设置</div><div class="set-desc">仅保存在本机，不上传任何服务器</div></div>' +
      '<button class="btn btn-sm" data-action="reset-data">' + icon('trash', 15) + '清除本地记录</button></div>' +
  '</div></div>';

  // 关于
  h += '<div class="set-group"><div class="set-group-title">关于</div><div class="set-card about-card">' +
    '<div class="about-row"><div class="about-logo">' + LOGO_SVG + '</div><div><div class="about-name">生命长进</div><div class="about-ver">版本 ' + esc(state.appVersion) + ' · Tauri 2 + Rust</div></div></div>' +
    '<p class="about-note">LifeGrouth（生命长进）是一个离线阅读与朗读应用，书架收录《生命读经》新旧约 63 卷，共 ' + fmtNum(D.meta.messages) + ' 篇，含纲领、图表与全文。<br>仅供内部传阅，不上架、不公开发布。<br>正文与图表的相关权利归其权利人所有。</p>' +
  '</div></div>';

  const updRight = !api.isTauri ? ''
    : (state.updateChecking ? '<span class="chip" style="pointer-events:none">检查中…</span>'
      : '<button class="btn btn-sm" data-action="update-check">' + icon('reset', 14) + '检查更新</button>');
  h += '<div class="set-group"><div class="set-group-title">更新</div><div class="set-card">' +
    '<div class="set-row"><div class="set-label"><div class="set-name">检查更新</div><div class="set-desc">从 GitHub Releases 获取最新安装包（自动测速优选镜像下载）</div></div>' +
      '<div style="display:flex;align-items:center;gap:8px;flex:none">' + updRight + '</div></div>' +
  '</div></div>';

  h += '</div></div>';
  return h;
}

/* ---------------- 字体 ---------------- */
function setFontSize(v: number): void {
  state.fontSize = clamp(v, 15, 24);
  applyVars(); save();
  $$('.fs-val').forEach((el) => { el.textContent = state.fontSize; });
}

/* ==========================================================================
   渲染主入口
   ========================================================================== */
function render(): void {
  if (TTS.active && TTS.mode === 'native') { /* 原生模式在重建 DOM 前停止 */ stopTts(true); }
  applyVars();
  const r = state.route;
  if (r.name === 'search' && r.q != null) { state.searchQuery = r.q; r.q = null; }
  const showPanel = r.name === 'library' || r.name === 'book' || r.name === 'read';
  const activeNav = r.name === 'read' || r.name === 'book' ? 'library' : r.name;

  let mainHtml = '';
  switch (r.name) {
    case 'library': mainHtml = renderLibrary(); break;
    case 'book': mainHtml = renderBook(r.bi); break;
    case 'read': mainHtml = renderReader(r.bi, r.ch); break;
    case 'search': mainHtml = renderSearch(); break;
    case 'bookmarks': mainHtml = renderBookmarks(); break;
    case 'maps': mainHtml = renderMaps(); break;
    case 'settings': mainHtml = renderSettings(); break;
    default: mainHtml = renderLibrary();
  }

  app.className = 'route-' + r.name;
  app.innerHTML = renderRail(activeNav) + (showPanel ? renderPanel() : '') +
    '<main class="main" id="main">' + mainHtml + '</main>' + renderTabbar(activeNav);

  renderOverlay();

  if (showPanel && (r.name === 'read' || r.name === 'book')) {
    const head = $('.tree-book-head.current');
    if (head) {
      const sc = $('#panel-scroll');
      if (sc) sc.scrollTop = Math.max(0, head.offsetTop - 8);
    }
  }
  if (r.name === 'read') afterReaderRender();
  if (r.name === 'search') bindSearch();
}

/* ==========================================================================
   朗读：原生模式（Rust ZipVoice + Web Audio 播放）与演示模式（浏览器预览）
   ========================================================================== */
const TTS: any = {
  active: false, playing: false, buffering: false, idx: 0, sentences: [] as HTMLElement[],
  mode: 'demo', voice: null as any, timer: 0, remain: 0, endAt: 0, token: 0, simNotified: false,
  ctx: null as AudioContext | null, buffers: new Map<number, AudioBuffer>(), fetching: new Map<number, Promise<AudioBuffer>>(),
  source: null as AudioBufferSourceNode | null, startedAt: 0, offset: 0,
};
let ttsAutostartPending = false;
let ttsPendingStart: number | null = null;
let modelUnlisten: any = null;

function detectZhVoice(): any {
  try {
    if (!('speechSynthesis' in window)) return null;
    const vs = window.speechSynthesis.getVoices() || [];
    return vs.find((v) => /^zh[-_](CN|Hans)/i.test(v.lang)) || vs.find((v) => /^zh/i.test(v.lang)) || null;
  } catch (e) { return null; }
}

/* ---------- 原生模式 ---------- */
function nativeCtx(): AudioContext {
  if (!TTS.ctx) {
    const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
    TTS.ctx = new AC();
  }
  if (TTS.ctx!.state === 'suspended') TTS.ctx!.resume();
  return TTS.ctx!;
}
function stopSource(): void {
  if (TTS.source) {
    try { TTS.source.onended = null; TTS.source.stop(); TTS.source.disconnect(); } catch (e) { /* ignore */ }
    TTS.source = null;
  }
}
function fetchSentenceBuffer(i: number): Promise<AudioBuffer> {
  if (TTS.buffers.has(i)) return Promise.resolve(TTS.buffers.get(i));
  if (TTS.fetching.has(i)) return TTS.fetching.get(i);
  const el = TTS.sentences[i];
  const text = el ? el.textContent || '' : '';
  const p: Promise<AudioBuffer> = api.ttsSpeak(text, state.ttsEngine)
    .then((ab) => nativeCtx().decodeAudioData(ab))
    .then((buf) => { TTS.buffers.set(i, buf); TTS.fetching.delete(i); return buf; })
    .catch((err) => { TTS.fetching.delete(i); throw err; });
  TTS.fetching.set(i, p);
  return p;
}
function nativeElapsed(): number {
  if (!TTS.source || !TTS.ctx) return TTS.offset;
  const rate = Number(state.ttsRate) || 1;
  const buf = TTS.buffers.get(TTS.idx);
  const el = (TTS.ctx.currentTime - TTS.startedAt) * rate;
  return clamp(el, 0, buf ? buf.duration : el);
}
function nativePlay(i: number, offset: number): void {
  // 先停掉上一次的音频节点，避免变速/重播时新旧两路声音叠加（也不会留下停不掉的遗留节点）
  stopSource();
  const tk = ++TTS.token;
  TTS.idx = i; TTS.offset = offset || 0;
  TTS.buffering = !TTS.buffers.has(i);
  setNow(i); updateTtsBar();
  for (const k of [i + 1, i + 2]) {
    if (k < TTS.sentences.length && !TTS.buffers.has(k)) fetchSentenceBuffer(k).catch(() => {});
  }
  fetchSentenceBuffer(i).then((buf) => {
    if (tk !== TTS.token || !TTS.playing) return;
    TTS.buffering = false;
    if (offset > 0 && offset >= buf.duration - 0.03) {
      if (i + 1 >= TTS.sentences.length) { nativeFinish(); return; }
      nativePlay(i + 1, 0);
      return;
    }
    const ctx = nativeCtx();
    const rate = Number(state.ttsRate) || 1;
    stopSource();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    src.connect(ctx.destination);
    TTS.source = src;
    TTS.startedAt = ctx.currentTime - (offset / rate);
    src.onended = () => {
      if (tk !== TTS.token || !TTS.playing) return;
      TTS.source = null;
      if (i + 1 >= TTS.sentences.length) nativeFinish();
      else nativePlay(i + 1, 0);
    };
    src.start(0, Math.min(offset || 0, Math.max(0, buf.duration - 0.01)));
    updateTtsBar();
  }).catch((err: any) => {
    if (tk !== TTS.token) return;
    const msg = err && err.message ? String(err.message) : String(err);
    if (msg.indexOf('空文本') >= 0 && i + 1 < TTS.sentences.length) {
      nativePlay(i + 1, 0);
      return;
    }
    TTS.buffering = false; TTS.playing = false; updateTtsBar();
    toast('语音合成失败：' + msg);
  });
}
function nativeStart(startIdx: number | null): void {
  const sc = $('#reader-scroll');
  if (!sc) return;
  if (state.ttsInstalled === null) {
    api.ttsStatus(state.ttsEngine).then((st) => {
      state.ttsInstalled = st.installed;
      state.ttsDownloading = !!st.downloading;
      if (st.installed) nativeStart(startIdx);
      else if (st.downloading) {
        try { if (!modelUnlisten) modelUnlisten = api.onTtsDownload(onDownloadEvent).catch(() => null); } catch (err) { /* ignore */ }
        toast('语音模型正在下载，请稍后');
      } else openModelModal(startIdx);
    }).catch(() => openModelModal(startIdx));
    return;
  }
  if (state.ttsInstalled === false) {
    if (state.ttsDownloading) { toast('语音模型正在下载，请稍后'); return; }
    openModelModal(startIdx);
    return;
  }
  const sents = $$<HTMLElement>('.s', sc).filter((el) => {
    const plain = (el.textContent || '').replace(/["'“”‘’「」『』（）()\[\]{}]/g, '').trim();
    return hasReadable(plain);
  });
  if (!sents.length) { toast('本篇暂无可朗读的正文'); return; }
  nativeCtx();
  TTS.sentences = sents; TTS.active = true; TTS.playing = true; TTS.mode = 'native';
  TTS.buffers.clear(); TTS.fetching.clear(); stopSource();
  if (startIdx == null) {
    const top = sc.getBoundingClientRect().top + 110;
    const i = sents.findIndex((el) => el.getBoundingClientRect().bottom > top);
    startIdx = i < 0 ? 0 : i;
  }
  TTS.idx = clamp(startIdx, 0, sents.length - 1);
  nativePlay(TTS.idx, 0);
}
function nativePause(): void {
  if (!TTS.active || !TTS.playing) return;
  TTS.offset = nativeElapsed();
  TTS.playing = false; TTS.token++; stopSource(); updateTtsBar();
}
function nativeResume(): void {
  if (!TTS.active || TTS.playing) return;
  TTS.playing = true; nativePlay(TTS.idx, TTS.offset);
}
function nativeStop(silent: boolean): void {
  const was = TTS.active;
  TTS.active = false; TTS.playing = false; TTS.buffering = false; TTS.token++; stopSource();
  TTS.sentences.forEach((el) => el.classList.remove('now'));
  TTS.sentences = []; TTS.buffers.clear(); TTS.fetching.clear();
  updateTtsBar(); updateTtsBtn();
  if (was && !silent) toast('已停止朗读');
}
function nativeJump(i: number): void {
  if (!TTS.active) return;
  TTS.playing = true; TTS.offset = 0;
  nativePlay(clamp(i, 0, TTS.sentences.length - 1), 0);
}
function nativeFinish(): void {
  const nxt = currentReaderCtx && currentReaderCtx.next;
  nativeStop(true);
  if (state.ttsAutoNext && nxt) {
    ttsAutostartPending = true;
    toast('本篇朗读完成，继续下一篇');
    go('#/read/' + nxt.bi + '/' + nxt.ch);
  } else {
    toast(nxt ? '本篇朗读完成' : '全部朗读完成');
  }
}

/* ---------- 演示模式（浏览器预览，无 TTS 后端） ---------- */
function demoStart(startIdx: number | null): void {
  const sc = $('#reader-scroll');
  if (!sc) return;
  const sents = $$<HTMLElement>('.s', sc).filter((el) => hasReadable((el.textContent || '').replace(/["'“”‘’「」『』（）()\[\]{}]/g, '').trim()));
  if (!sents.length) { toast('本篇暂无可朗读的正文'); return; }
  TTS.sentences = sents; TTS.active = true; TTS.playing = true; TTS.mode = 'demo';
  const voice = detectZhVoice();
  TTS.voice = voice; TTS.simMode = !voice;
  if (startIdx == null) {
    const top = sc.getBoundingClientRect().top + 110;
    const i = sents.findIndex((el) => el.getBoundingClientRect().bottom > top);
    startIdx = i < 0 ? 0 : i;
  }
  TTS.idx = clamp(startIdx, 0, sents.length - 1);
  demoSpeakCurrent();
  if (TTS.simMode && !TTS.simNotified) {
    TTS.simNotified = true;
    toast('浏览器预览：未检测到中文语音引擎，以模拟节奏展示朗读高亮与自动翻篇');
  }
}
function demoSpeakCurrent(): void {
  clearTimeout(TTS.timer);
  const tk = ++TTS.token;
  if (!TTS.simMode) {
    try { window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
    const el = TTS.sentences[TTS.idx]; if (!el) return;
    const u = new SpeechSynthesisUtterance(el.textContent || '');
    u.lang = 'zh-CN'; if (TTS.voice) u.voice = TTS.voice; u.rate = Number(state.ttsRate) || 1;
    u.onstart = () => { if (tk !== TTS.token) return; setNow(TTS.idx); updateTtsBar(); };
    u.onend = () => { if (tk !== TTS.token || !TTS.playing) return; demoNext(tk); };
    u.onerror = () => { if (tk !== TTS.token) return; TTS.simMode = true; setNow(TTS.idx); demoSchedule(); };
    setNow(TTS.idx); updateTtsBar();
    try { window.speechSynthesis.speak(u); } catch (e) { TTS.simMode = true; demoSchedule(); }
  } else {
    setNow(TTS.idx); updateTtsBar(); demoSchedule();
  }
}
function demoSchedule(): void {
  clearTimeout(TTS.timer);
  if (!TTS.playing || !TTS.simMode) return;
  const el = TTS.sentences[TTS.idx]; if (!el) return;
  const rate = Number(state.ttsRate) || 1;
  const ms = Math.max(650, ((el.textContent || '').length * 235) / rate);
  TTS.endAt = performance.now() + ms;
  const tk = TTS.token;
  TTS.timer = window.setTimeout(() => { if (tk !== TTS.token || !TTS.playing) return; demoNext(tk); }, ms);
}
function demoNext(tk: number): void {
  if (tk !== TTS.token) return;
  if (TTS.idx + 1 >= TTS.sentences.length) { demoFinish(); return; }
  TTS.idx++;
  demoSpeakCurrent();
}
function demoPause(): void {
  if (!TTS.active || !TTS.playing) return;
  TTS.playing = false; TTS.token++;
  clearTimeout(TTS.timer);
  if (!TTS.simMode) { try { window.speechSynthesis.cancel(); } catch (e) { /* ignore */ } }
  else TTS.remain = Math.max(200, TTS.endAt - performance.now());
  updateTtsBar();
}
function demoResume(): void {
  if (!TTS.active || TTS.playing) return;
  TTS.playing = true;
  if (!TTS.simMode) { demoSpeakCurrent(); }
  else {
    const tk = ++TTS.token;
    const ms = TTS.remain || 800;
    TTS.endAt = performance.now() + ms;
    TTS.timer = window.setTimeout(() => { if (tk !== TTS.token || !TTS.playing) return; demoNext(tk); }, ms);
    updateTtsBar();
  }
}
function demoJump(i: number): void {
  if (!TTS.active) return;
  TTS.playing = true; TTS.idx = clamp(i, 0, TTS.sentences.length - 1); demoSpeakCurrent();
}
function demoStop(silent: boolean): void {
  const was = TTS.active;
  TTS.active = false; TTS.playing = false; TTS.token++;
  clearTimeout(TTS.timer);
  try { if ('speechSynthesis' in window) window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
  TTS.sentences.forEach((el) => el.classList.remove('now'));
  TTS.sentences = [];
  updateTtsBar(); updateTtsBtn();
  if (was && !silent) toast('已停止朗读');
}
function demoFinish(): void {
  const nxt = currentReaderCtx && currentReaderCtx.next;
  demoStop(true);
  if (state.ttsAutoNext && nxt) {
    ttsAutostartPending = true;
    toast('本篇朗读完成，继续下一篇');
    go('#/read/' + nxt.bi + '/' + nxt.ch);
  } else {
    toast(nxt ? '本篇朗读完成' : '全部朗读完成');
  }
}

/* ---------- 统一出口 ---------- */
function ttsIsNative(): boolean { return api.isTauri; }
function startTts(startIdx: number | null): void { if (ttsIsNative()) nativeStart(startIdx); else demoStart(startIdx); }
function stopTts(silent: boolean): void { if (TTS.mode === 'native') nativeStop(silent); else demoStop(silent); }
function pauseTts(): void { if (TTS.mode === 'native') nativePause(); else demoPause(); }
function resumeTts(): void { if (TTS.mode === 'native') nativeResume(); else demoResume(); }
function jumpTts(i: number): void { if (TTS.mode === 'native') nativeJump(i); else demoJump(i); }
function restartCurrentWithRate(elapsed?: number): void {
  if (TTS.mode === 'native') { stopSource(); nativePlay(TTS.idx, elapsed || 0); }
  else demoSpeakCurrent();
}

function setNow(i: number): void {
  TTS.idx = i;
  TTS.sentences.forEach((el, k) => el.classList.toggle('now', k === i));
  const el = TTS.sentences[i], sc = $('#reader-scroll');
  if (el && sc) {
    const r = el.getBoundingClientRect(), sr = sc.getBoundingClientRect();
    if (r.top < sr.top + 90 || r.bottom > sr.bottom - 140) {
      sc.scrollTo({ top: sc.scrollTop + (r.top - sr.top - sr.height * 0.36), behavior: 'smooth' });
    }
  }
}
function updateTtsBtn(): void {
  const b = $('#btn-tts');
  if (b) b.classList.toggle('active', TTS.active);
}
function updateTtsBar(): void {
  const bar = $('#tts-bar');
  if (!bar) return;
  if (!TTS.active) { bar.innerHTML = ''; bar.classList.remove('tts-buffering'); return; }
  const r = state.route, book = BOOK_BY_INDEX[r.bi];
  const meta = book && book.chapters.find((c: any) => c.chapter === r.ch);
  const total = TTS.sentences.length;
  const pct = total ? (TTS.idx / total) * 100 : 0;
  const el = TTS.sentences[TTS.idx];
  const stateTxt = TTS.playing ? (TTS.buffering ? '语音合成中…' : '朗读中') : '已暂停';
  bar.classList.toggle('tts-buffering', !!TTS.buffering);
  bar.innerHTML = '<div class="tts-progress"><i style="width:' + Math.min(100, pct).toFixed(1) + '%"></i></div>' +
    '<button class="tts-play" data-action="tts-toggle" title="播放 / 暂停 (P)">' + icon(TTS.playing ? 'pause' : 'play', 18, TTS.playing ? '' : 'fill="currentColor"') + '</button>' +
    '<div class="tts-info"><div class="tts-title">' + stateTxt + ' · ' + esc(book ? book.name : '') + ' 第' + esc(meta ? meta.num : '') + '篇 · 第 ' + (TTS.idx + 1) + ' / ' + total + ' 句</div>' +
    '<div class="tts-now">' + esc(el ? el.textContent : '') + '</div></div>' +
    '<button class="tts-chip" data-action="tts-rate" title="切换语速">' + state.ttsRate + '×</button>' +
    '<button class="icon-btn" data-action="tts-stop" title="停止朗读">' + icon('x', 20) + '</button>';
  updateTtsBtn();
}

/* ---------- 语音模型下载 ---------- */
function openModelModal(pendingStart: number | null): void {
  ttsPendingStart = pendingStart == null ? null : pendingStart;
  state.modelModal = { stage: 'prompt', file: '', received: 0, total: 0, error: '' };
  renderOverlay();
}
function onDownloadEvent(p: api.DownloadProgress): void {
  if (p.stage === 'done') {
    state.ttsInstalled = true;
    state.ttsDownloading = false;
    state.modelModal = null;
    renderOverlay();
    toast('语音模型已就绪');
    const ps = ttsPendingStart; ttsPendingStart = null;
    if (ps !== null && state.route.name === 'read') startTts(ps);
    if (state.route.name === 'settings') render();
    return;
  }
  state.ttsDownloading = true;
  if (!state.modelModal || state.modelModal.stage === 'prompt' || state.modelModal.stage === 'error') return;
  const bar = $('#dl-progress') as HTMLElement | null;
  const txt = $('#dl-text');
  if (p.stage === 'probe') {
    state.modelModal.stage = 'downloading';
    if (txt) txt.textContent = '正在测速选择最快的下载源…';
  } else if (p.stage === 'download') {
    state.modelModal.stage = 'downloading'; state.modelModal.file = '正在下载：' + p.file;
    state.modelModal.received = p.received; state.modelModal.total = p.total;
    const pc = p.total > 0 ? Math.min(100, Math.round((p.received / p.total) * 100)) : 0;
    if (bar && p.total > 0) bar.style.width = pc + '%';
    if (txt && p.total > 0) txt.textContent = p.file + ' · ' + (p.received / 1048576).toFixed(1) + ' / ' + (p.total / 1048576).toFixed(1) + ' MB（' + pc + '%）';
  } else if (p.stage === 'retry') {
    state.modelModal.stage = 'downloading';
    if (bar) bar.style.width = '0%';
    if (txt) txt.textContent = '正在连接下载源：' + p.file + ' …';
  } else if (p.stage === 'fallback') {
    state.modelModal.stage = 'downloading';
    if (bar) bar.style.width = '0%';
    if (txt) txt.textContent = p.file + ' 下载失败，正在切换备用源…';
  } else if (p.stage === 'extract') {
    state.modelModal.stage = 'extracting';
    if (bar) bar.style.width = '100%';
    if (txt) txt.textContent = '正在解压语音模型…';
  }
}
async function startModelDownload(): Promise<void> {
  if (state.modelModal && (state.modelModal.stage === 'downloading' || state.modelModal.stage === 'extracting')) {
    state.modelModal = null; renderOverlay(); return; // 后台下载
  }
  if (state.ttsDownloading) { toast('语音模型正在下载，请稍后'); return; }
  state.ttsDownloading = true;
  state.modelModal = { stage: 'downloading', file: '准备下载…', received: 0, total: 0, error: '' };
  renderOverlay();
  try {
    if (!modelUnlisten) modelUnlisten = await api.onTtsDownload(onDownloadEvent);
  } catch (e) { /* ignore */ }
  try {
    const eng = state.ttsEngine;
    await api.ttsDownloadModel(eng);
    state.ttsDownloading = false;
    if (state.ttsEngine === eng) state.ttsInstalled = true;
    if (state.modelModal) { state.modelModal = null; renderOverlay(); toast('语音模型已就绪'); }
    if (state.route.name === 'settings') render();
  } catch (e: any) {
    const msg = e && typeof e === 'object' && 'message' in e ? e.message : String(e);
    state.ttsDownloading = false;
    try { state.ttsInstalled = (await api.ttsStatus(state.ttsEngine)).installed; } catch (err) { /* ignore */ }
    state.modelModal = { stage: 'error', file: '', received: 0, total: 0, error: msg };
    renderOverlay();
  }
}

/* ---------- 应用更新 ---------- */
let updateUnlisten: any = null;
async function checkForUpdate(auto: boolean): Promise<void> {
  if (!api.isTauri || state.updateChecking) return;
  state.updateChecking = true;
  const btn = document.querySelector('[data-action="update-check"]') as HTMLButtonElement | null;
  const btnHtml = btn ? btn.innerHTML : '';
  if (btn) { btn.disabled = true; btn.textContent = '检查中…'; }
  try {
    const info = await api.checkUpdate();
    if (!info) { if (!auto) toast('已是最新版本'); return; }
    let skip = '';
    try { skip = localStorage.getItem(LS_SKIP_UPDATE) || ''; } catch (e) { /* ignore */ }
    if (auto && skip === info.version) return;
    state.updateModal = { stage: 'prompt', info, file: '', received: 0, total: 0, error: '', message: '' };
    renderOverlay();
  } catch (e: any) {
    const msg = e && typeof e === 'object' && 'message' in e ? e.message : String(e);
    if (!auto) toast('检查更新失败：' + msg);
  } finally {
    state.updateChecking = false;
    if (btn && btn.isConnected) { btn.disabled = false; btn.innerHTML = btnHtml; }
  }
}
function onUpdateEvent(p: api.DownloadProgress): void {
  const u = state.updateModal;
  if (!u || u.stage !== 'downloading') return;
  const bar = $('#upd-progress') as HTMLElement | null;
  const txt = $('#upd-text');
  if (p.stage === 'probe') {
    if (txt) txt.textContent = '正在测速选择最快的下载源…';
  } else if (p.stage === 'download') {
    u.received = p.received; u.total = p.total; u.file = '正在下载：' + p.file;
    const pc = p.total > 0 ? Math.min(100, Math.round((p.received / p.total) * 100)) : 0;
    if (bar && p.total > 0) bar.style.width = pc + '%';
    if (txt && p.total > 0) txt.textContent = p.file + ' · ' + (p.received / 1048576).toFixed(1) + ' / ' + (p.total / 1048576).toFixed(1) + ' MB（' + pc + '%）';
  } else if (p.stage === 'retry') {
    if (bar) bar.style.width = '0%';
    if (txt) txt.textContent = '正在连接下载源：' + p.file + ' …';
  } else if (p.stage === 'fallback') {
    if (bar) bar.style.width = '0%';
    if (txt) txt.textContent = p.file + ' 下载失败，正在切换备用源…';
  }
}
async function startUpdateDownload(): Promise<void> {
  const u = state.updateModal;
  if (!u || !u.info) return;
  const info = u.info;
  u.stage = 'downloading'; u.file = '准备下载…'; u.received = 0; u.total = 0; u.error = ''; u.message = '';
  renderOverlay();
  try { if (!updateUnlisten) updateUnlisten = await api.onUpdateProgress(onUpdateEvent); } catch (e) { /* ignore */ }
  try {
    const path = await api.downloadUpdate(info);
    const bridge = (window as any).LifeGrouthInsets;
    const isAndroid = bridge && typeof bridge.installApk === 'function';
    u.stage = 'done';
    if (isAndroid) {
      const ok = !!bridge.installApk(path);
      u.message = ok
        ? '安装包已下载并校验通过，正在打开系统安装界面，请按提示完成安装（如提示「允许安装未知应用」请选择允许）。'
        : '安装包已下载到：' + path + '，但无法自动打开安装界面，请在文件管理器中手动安装。';
    } else {
      u.message = '新版本已下载到：' + path + '，请关闭应用后手动安装。';
    }
    renderOverlay();
  } catch (e: any) {
    const msg = e && typeof e === 'object' && 'message' in e ? e.message : String(e);
    u.stage = 'error'; u.error = msg; renderOverlay();
  }
}

/* ==========================================================================
   事件
   ========================================================================== */
document.addEventListener('click', async (e) => {
  const target = e.target as HTMLElement;
  const sent = target.closest ? target.closest('.s') as HTMLElement | null : null;
  if (sent && TTS.active && state.route.name === 'read' && !target.closest('[data-action]')) {
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return;
    const i = TTS.sentences.indexOf(sent);
    if (i >= 0) { jumpTts(i); return; }
  }
  const el = target.closest('[data-action]') as HTMLElement | null;
  if (!el) return;
  const a = el.dataset.action;
  switch (a) {
    case 'go':
      e.preventDefault();
      go(el.dataset.hash!);
      break;
    case 'toggle-book': {
      const bi = Number(el.dataset.bi);
      state.expanded[bi] = !state.expanded[bi];
      refreshPanel();
      break;
    }
    case 'font-inc': setFontSize(state.fontSize + 1); break;
    case 'font-dec': setFontSize(state.fontSize - 1); break;
    case 'set-theme':
      state.theme = el.dataset.theme; save(); render();
      break;
    case 'cycle-theme': {
      const order = ['paper', 'sepia', 'dark'];
      state.theme = order[(order.indexOf(state.theme) + 1) % order.length];
      save(); render();
      toast('主题：' + (({ paper: '纸白', sepia: '米黄', dark: '夜间' }) as any)[state.theme]);
      break;
    }
    case 'set-font': state.font = el.dataset.val; save(); render(); break;
    case 'set-lh': state.lineHeight = el.dataset.val; save(); render(); break;
    case 'set-lang': {
      const nl = el.dataset.lang;
      if (nl === state.lang) break;
      state.lang = nl; save();
      try { await ensureLibrary(); } catch (err) { toast('切换文字失败'); break; }
      if (state.route.name === 'read') { try { await ensureChapter(state.route.bi, state.route.ch); } catch (err) { /* ignore */ } }
      if (state.route.name === 'search') state.search = { q: '', total: 0, results: [], loading: false, error: '' };
      render();
      toast(nl === 'gb' ? '已切换为简体' : '已切换为繁體');
      if (state.route.name === 'search' && state.searchQuery.trim()) scheduleSearch();
      break;
    }
    case 'toggle-sync':
      state.syncSearch = !state.syncSearch; save(); render();
      if (state.route.name === 'search' && state.searchQuery.trim()) scheduleSearch();
      break;
    case 'toggle-bookmark': toggleBookmark(); break;
    case 'open-toc': {
      const data = chapterData(state.route.bi, state.route.ch);
      if (data) state.tocItemsHtml = buildTocItems(data.outline);
      state.sheet = true; renderOverlay();
      break;
    }
    case 'close-sheet': state.sheet = false; renderOverlay(); break;
    case 'toc-jump': {
      const s = Number(el.dataset.sec);
      state.sheet = false; renderOverlay();
      jumpToSec(s, false);
      break;
    }
    case 'search-term': {
      state.searchQuery = el.dataset.q || '';
      const inp = $('#search-input') as HTMLInputElement | null;
      if (inp) { inp.value = state.searchQuery; inp.focus(); }
      scheduleSearch();
      break;
    }
    case 'open-result':
      go('#/read/' + el.dataset.bi + '/' + el.dataset.ch + '?s=' + el.dataset.s);
      break;
    case 'del-bookmark': {
      state.bookmarks = state.bookmarks.filter((b: any) => b.id !== el.dataset.id);
      save(); render(); toast('已删除书签');
      break;
    }
    case 'reset-data': {
      try { localStorage.removeItem(LS_KEY); } catch (err) { /* ignore */ }
      location.reload();
      break;
    }
    case 'open-map':
      state.lightbox = { id: el.dataset.id, scale: 1, tx: 0, ty: 0, showOps: false };
      renderOverlay();
      break;
    case 'lb-close': state.lightbox = null; renderOverlay(); break;
    case 'lb-zoom-in': lbZoom(1.25); break;
    case 'lb-zoom-out': lbZoom(1 / 1.25); break;
    case 'lb-reset': lbReset(); break;
    case 'lb-prev': lbStep(-1); break;
    case 'lb-next': lbStep(1); break;
    case 'tts-speak':
    case 'tts-toggle':
      if (TTS.active) { if (TTS.playing) pauseTts(); else resumeTts(); }
      else startTts(null);
      break;
    case 'tts-stop': stopTts(false); break;
    case 'tts-rate': {
      const rates = [0.8, 1, 1.25];
      const el0 = TTS.mode === 'native' && TTS.active && TTS.playing ? nativeElapsed() : 0;
      const i = rates.indexOf(Number(state.ttsRate));
      state.ttsRate = rates[(i + 1) % rates.length];
      save();
      if (TTS.active && TTS.playing) restartCurrentWithRate(el0);
      updateTtsBar();
      break;
    }
    case 'set-tts-rate': state.ttsRate = Number(el.dataset.val); save(); render(); break;
    case 'toggle-tts-next': state.ttsAutoNext = !state.ttsAutoNext; save(); render(); break;
    case 'model-prompt': {
      if (api.isTauri) {
        try {
          const st = await api.ttsStatus(state.ttsEngine);
          state.ttsInstalled = st.installed;
          state.ttsDownloading = !!st.downloading;
          if (st.downloading) {
            state.modelModal = { stage: 'downloading', file: '正在后台下载…', received: 0, total: 0, error: '' };
            try { if (!modelUnlisten) modelUnlisten = await api.onTtsDownload(onDownloadEvent); } catch (err) { /* ignore */ }
            renderOverlay();
            break;
          }
        } catch (err) { /* ignore */ }
      }
      openModelModal(null);
      break;
    }
    case 'model-download': startModelDownload(); break;
    case 'model-close': state.modelModal = null; renderOverlay(); break;
    case 'modal-backdrop': if (e.target === el) { state.modelModal = null; renderOverlay(); } break;
    case 'set-tts-engine': {
      const v = ['piper', 'melo', 'clone'].indexOf(el.dataset.val || '') >= 0 ? el.dataset.val! : 'piper';
      if (v === state.ttsEngine) break;
      if (TTS.active) stopTts(true);
      state.ttsEngine = v; state.ttsInstalled = null; save(); render();
      if (v === 'clone') toast('高保真克隆合成较慢，若朗读卡顿请切回「超文」');
      api.ttsStatus(v).then((st) => {
        if (state.ttsEngine === v) { state.ttsInstalled = st.installed; if (state.route.name === 'settings') render(); }
      }).catch(() => {
        if (state.ttsEngine === v) { state.ttsInstalled = false; if (state.route.name === 'settings') render(); }
      });
      break;
    }
    case 'update-check': checkForUpdate(false); break;
    case 'update-download': startUpdateDownload(); break;
    case 'update-close': state.updateModal = null; renderOverlay(); break;
    case 'update-backdrop': if (e.target === el) { state.updateModal = null; renderOverlay(); } break;
    case 'update-skip': {
      const info = state.updateModal && state.updateModal.info;
      if (info) { try { localStorage.setItem(LS_SKIP_UPDATE, info.version); } catch (err) { /* ignore */ } }
      state.updateModal = null; renderOverlay(); toast('已跳过此版本');
      break;
    }
    case 'model-remove': {
      try {
        await api.ttsRemoveModel(state.ttsEngine);
        state.ttsInstalled = false;
        if (TTSEmptySafe()) { /* ignore */ }
        render();
        toast('已删除语音模型');
      } catch (err: any) { toast('删除失败：' + (err && err.message ? err.message : err)); }
      break;
    }
  }
});
function TTSEmptySafe(): boolean { return true; }

function toggleBookmark(): void {
  const r = state.route;
  if (r.name !== 'read') return;
  const s = Number(state.currentSec || 1);
  const id = r.bi + '-' + r.ch + '-' + s;
  const i = state.bookmarks.findIndex((b: any) => b.id === id);
  if (i >= 0) {
    state.bookmarks.splice(i, 1); save(); updateBookmarkBtn(); toast('已取消书签');
  } else {
    state.bookmarks.unshift(makeBookmark(r.bi, r.ch, s));
    save(); updateBookmarkBtn(); toast('已添加书签，可在「书签」中查看');
  }
}
function stepChapter(dir: number): void {
  if (!currentReaderCtx) return;
  const n = dir < 0 ? currentReaderCtx.prev : currentReaderCtx.next;
  if (n) go('#/read/' + n.bi + '/' + n.ch);
  else toast(dir < 0 ? '已是第一篇' : '已是最后一篇');
}

document.addEventListener('keydown', (e) => {
  const tgt = e.target as HTMLElement;
  const tag = (tgt.tagName || '').toUpperCase();
  const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tgt.isContentEditable;

  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    state.focusSearch = true;
    if (state.route.name === 'search') bindSearch(); else go('#/search');
    return;
  }
  if (state.lightbox) {
    if (e.key === 'Escape') { state.lightbox = null; renderOverlay(); }
    else if (e.key === 'ArrowRight') lbStep(1);
    else if (e.key === 'ArrowLeft') lbStep(-1);
    else if (e.key === '+' || e.key === '=') lbZoom(1.25);
    else if (e.key === '-') lbZoom(1 / 1.25);
    else if (e.key === '0') lbReset();
    return;
  }
  if (typing) return;
  if (e.key === 'Escape') {
    if (state.updateModal) { state.updateModal = null; renderOverlay(); return; }
    if (state.modelModal) { state.modelModal = null; renderOverlay(); return; }
    if (state.sheet) { state.sheet = false; renderOverlay(); return; }
  }
  if (state.route.name === 'read') {
    if (e.key === 'ArrowLeft') { e.preventDefault(); stepChapter(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); stepChapter(1); }
    else if (e.key === 'b' || e.key === 'B') toggleBookmark();
    else if (e.key === 'p' || e.key === 'P') { if (TTS.active) { if (TTS.playing) pauseTts(); else resumeTts(); } else startTts(null); }
    else if (e.key === '+' || e.key === '=') setFontSize(state.fontSize + 1);
    else if (e.key === '-') setFontSize(state.fontSize - 1);
  }
});

window.addEventListener('hashchange', () => { handleRoute(); });

/* ---------------- 启动 ---------------- */
(async function init() {
  if (!location.hash) location.replace('#/library');
  try {
    await ensureLibrary();
    if (seedBookmarksPending) {
      try { await Promise.all([ensureChapter(1, 2), ensureChapter(2, 23), ensureChapter(1, 38)]); } catch (e) { /* ignore */ }
      state.bookmarks = defaultBookmarks();
      seedBookmarksPending = false;
      save();
    }
  } catch (e: any) {
    toast('加载书库失败：' + (e && e.message ? e.message : e));
  }
  if (api.isTauri) {
    api.ttsStatus(state.ttsEngine).then((st) => {
      state.ttsInstalled = st.installed;
      if (state.route.name === 'settings') render();
    }).catch(() => { state.ttsInstalled = false; });
    api.appVersion().then((v) => { if (v) { state.appVersion = v; if (state.route.name === 'settings') render(); } }).catch(() => {});
    setTimeout(() => { checkForUpdate(true); }, 2000);
  }
  await handleRoute();
})();
