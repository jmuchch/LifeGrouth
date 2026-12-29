/* 数据访问层：Tauri 环境调用 Rust 命令；浏览器开发预览时回退到 dev-data 静态 JSON */
export interface ChapterMeta { chapter: number; num: string; title: string; }
export interface Book { index: number; name: string; abbr: string; chapters: ChapterMeta[]; }
export interface Library { books: Book[]; messages: number; }
export interface OutlineRow { s: number; f: number; t: string; }
export interface ContentRow { s: number; f: string; x: string; }
export interface ChapterData { outline: OutlineRow[]; content: ContentRow[]; }
export interface SearchHit { bi: number; b: string; ch: number; s: number; title: string; snip: string; embedded: boolean; }
export interface SearchResult { total: number; results: SearchHit[]; }
export interface TtsStatus { engine: string; installed: boolean; downloading: boolean; loaded: boolean; model_dir: string; }
export interface UpdateInfo { version: string; current: string; notes: string[]; file: string; sha256: string; size: number; }
export interface DownloadProgress { stage: string; file: string; received: number; total: number; }

export const isTauri = typeof (window as any).__TAURI_INTERNALS__ !== 'undefined';

let _invoke: ((cmd: string, args?: any) => Promise<any>) | null = null;
async function invoke(cmd: string, args?: any): Promise<any> {
  if (!_invoke) {
    const core = await import('@tauri-apps/api/core');
    _invoke = core.invoke;
  }
  return _invoke!(cmd, args);
}

/* ---------------- 浏览器开发预览回退 ---------------- */
interface DevLib { books: Book[]; messages: number; _titleMap?: Record<string, string>; }
const devLibs: Record<string, DevLib> = {};
const devContents: Record<string, Record<string, { o: [number, number, string][]; c: [number, string, string][] }>> = {};
const devLoading: Record<string, Promise<any>> = {};

async function devGetLibrary(lang: string): Promise<DevLib> {
  if (!devLibs[lang]) {
    const r = await fetch(`/dev-data/library${lang === 'big5' ? '-big5' : ''}.json`);
    if (!r.ok) throw new Error('加载书库数据失败');
    const data = (await r.json()) as DevLib;
    const tm: Record<string, string> = {};
    data.books.forEach((b) => b.chapters.forEach((c) => { tm[`${b.index}-${c.chapter}`] = `第${c.num}篇　${c.title}`; }));
    data._titleMap = tm;
    devLibs[lang] = data;
  }
  return devLibs[lang];
}

async function devGetContent(lang: string) {
  if (!devContents[lang]) {
    if (!devLoading[lang]) {
      devLoading[lang] = fetch(`/dev-data/content${lang === 'big5' ? '-big5' : ''}.json`)
        .then((r) => { if (!r.ok) throw new Error('加载正文数据失败'); return r.json(); })
        .then((d) => { devContents[lang] = d.chapters; return d.chapters; });
    }
    await devLoading[lang];
  }
  return devContents[lang];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function devSnippet(text: string, q: string): string {
  const idx = text.indexOf(q);
  if (idx < 0) return text.slice(0, 90);
  const chars = Array.from(text);
  // 按字符计算匹配位置
  let acc = 0;
  let mStart = 0;
  for (let i = 0; i < chars.length; i++) { if (acc >= idx) { mStart = i; break; } acc += chars[i].length; }
  let mEnd = mStart;
  let mLen = 0;
  while (mEnd < chars.length && mLen < q.length) { mLen += chars[mEnd].length; mEnd++; }
  const s = Math.max(0, mStart - 36);
  const e = Math.min(chars.length, mEnd + 58);
  return (s > 0 ? '…' : '') + chars.slice(s, e).join('') + (e < chars.length ? '…' : '');
}

async function devSearch(lang: string, q: string, sync: boolean): Promise<SearchResult> {
  const runLang = async (l: string): Promise<SearchResult> => {
    const lib = await devGetLibrary(l);
    const chapters = await devGetContent(l);
    const names: Record<number, string> = {};
    lib.books.forEach((b) => { names[b.index] = b.name; });
    let total = 0;
    const results: SearchHit[] = [];
    for (const key of Object.keys(chapters)) {
      const [bi, ch] = key.split('-').map(Number);
      for (const row of chapters[key].c) {
        const [s, f, x] = row;
        if (f !== 'c' && f !== 'reading') continue;
        if (x.indexOf(q) >= 0) {
          total++;
          if (results.length < 60) {
            results.push({ bi, b: names[bi] || '', ch, s, title: lib._titleMap?.[key] || '', snip: devSnippet(x, q), embedded: true });
          }
        }
      }
    }
    return { total, results };
  };
  const primary = await runLang(lang);
  if (primary.total > 0 || !sync) return primary;
  return runLang(lang === 'gb' ? 'big5' : 'gb');
}

/* ---------------- 对外接口 ---------------- */
export async function getLibrary(lang: string): Promise<Library> {
  if (isTauri) {
    const lib = await invoke('get_library', { lang });
    return { books: lib.books, messages: lib.messages };
  }
  const lib = await devGetLibrary(lang);
  return { books: lib.books, messages: lib.messages };
}

export async function getChapter(lang: string, bi: number, ch: number): Promise<ChapterData | null> {
  if (isTauri) {
    const d = await invoke('get_chapter', { lang, bi, ch });
    if (!d || (!d.outline.length && !d.content.length)) return null;
    return { outline: d.outline, content: d.content };
  }
  const chapters = await devGetContent(lang);
  const v = chapters[`${bi}-${ch}`];
  if (!v) return null;
  return { outline: v.o.map(([s, f, t]) => ({ s, f, t })), content: v.c.map(([s, f, x]) => ({ s, f, x })) };
}

export async function search(lang: string, q: string, sync: boolean): Promise<SearchResult> {
  if (isTauri) {
    const r = await invoke('search', { lang, q, sync });
    return { total: r.total, results: r.results };
  }
  return devSearch(lang, q, sync);
}

export async function ttsStatus(engine: string): Promise<TtsStatus> {
  if (!isTauri) return { engine, installed: false, downloading: false, loaded: false, model_dir: '' };
  return invoke('tts_status', { engine });
}

export async function ttsDownloadModel(engine: string): Promise<void> {
  await invoke('tts_download_model', { engine });
}

export async function ttsRemoveModel(engine: string): Promise<void> {
  await invoke('tts_remove_model', { engine });
}

export async function ttsSpeak(text: string, engine: string): Promise<ArrayBuffer> {
  const res = await invoke('tts_speak', { text, engine });
  if (res instanceof ArrayBuffer) return res;
  if (ArrayBuffer.isView(res)) return (res as Uint8Array).slice().buffer as ArrayBuffer;
  // 兜底：数字数组
  return new Uint8Array(res as number[]).buffer;
}

export async function onTtsDownload(cb: (p: DownloadProgress) => void): Promise<() => void> {
  const { listen } = await import('@tauri-apps/api/event');
  return listen<DownloadProgress>('tts-download', (e) => cb(e.payload));
}

export async function appPlatform(): Promise<string> {
  if (!isTauri) return 'web';
  return invoke('app_platform');
}

export async function appVersion(): Promise<string> {
  if (!isTauri) return '0.0.0';
  return invoke('app_version');
}

export async function checkUpdate(): Promise<UpdateInfo | null> {
  if (!isTauri) return null;
  return invoke('check_update');
}

export async function downloadUpdate(info: UpdateInfo): Promise<string> {
  return invoke('download_update', {
    version: info.version, file: info.file, sha256: info.sha256, size: info.size,
  });
}

export async function onUpdateProgress(cb: (p: DownloadProgress) => void): Promise<() => void> {
  const { listen } = await import('@tauri-apps/api/event');
  return listen<DownloadProgress>('update-progress', (e) => cb(e.payload));
}

export { sleep };
