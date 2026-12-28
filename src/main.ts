import './app';

/* Android 边到边（edge-to-edge）安全区：
   MainActivity 通过 LifeGrouthInsets 桥（初始值）和 window.__lifegrouthSetInsets（变化时）注入。
   Android WebView 不支持 env(safe-area-inset-*)，所以用 CSS 变量 --sat/--sab/--sal/--sar 代替。 */
function setInsets(t: number, b: number, l: number, r: number): void {
  const s = document.documentElement.style;
  s.setProperty('--sat', Math.max(0, t) + 'px');
  s.setProperty('--sab', Math.max(0, b) + 'px');
  s.setProperty('--sal', Math.max(0, l) + 'px');
  s.setProperty('--sar', Math.max(0, r) + 'px');
}
(window as any).__lifegrouthSetInsets = setInsets;
try {
  const bridge = (window as any).LifeGrouthInsets;
  const raw = bridge && bridge.get ? String(bridge.get()) : '';
  const parts = raw.split(',').map(Number);
  if (parts.length === 4 && parts.every((n) => isFinite(n))) {
    setInsets(parts[0], parts[1], parts[2], parts[3]);
  }
} catch (e) { /* 非 Android 环境 */ }
