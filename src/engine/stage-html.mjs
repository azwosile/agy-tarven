import { existsSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { writeFileAtomic } from '../shared/fs-atomic.mjs';

function esc(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fileToDataUri(absPath) {
  if (!absPath || !existsSync(absPath)) return '';
  const ext = extname(absPath).toLowerCase();
  const mime = ext === '.webp' ? 'image/webp' : ext === '.png' ? 'image/png' : 'image/jpeg';
  return `data:${mime};base64,${readFileSync(absPath).toString('base64')}`;
}

/**
 * Generates a self-contained single-file Liquid Glass HTML stage card artifact
 * suitable for inline/side-pane preview on Android Antigravity Mobile.
 */
export function renderStageCardHtml(store, { charId = '', outputPath = '' } = {}) {
  const state = store.getFullState();
  const cfg = state.config;
  const ch = (charId ? store.getCard(charId) : null) || state.characters.find(c => c.id === cfg.activeCharId) || state.characters[0];
  const save = store.getSave(ch.id, ch);
  const persona = state.personas.find(p => p.id === cfg.personaId) || state.personas[0];
  const isLight = cfg.optics?.polarity === 'light';

  const portraitUri = ch.portraitFile
    ? fileToDataUri(join(store.paths.cardsDir, ch.portraitFile))
    : '';
  const lastAi = [...(save.messages || [])].reverse().find(m => m.role === 'ai');
  const latestText = lastAi
    ? lastAi.swipes[((lastAi.swipeIdx || 0) % lastAi.swipes.length + lastAi.swipes.length) % lastAi.swipes.length]
    : '';

  const formattedText = latestText
    .split('\n')
    .filter(Boolean)
    .map(line => `<p>${esc(line).replace(/\*([^*]+)\*/g, '<em class="act">$1</em>')}</p>`)
    .join('');

  const statHtml = cfg.playMode === 'stat'
    ? `<section class="panel stat-box">
        <div class="sec-head"><span>状态记录</span><span>第 ${save.turns} 轮</span></div>
        <div class="bars">${(save.stats || []).map(st => `
          <div class="bar-row">
            <div class="bar-meta"><span>${esc(st.label)}</span><span class="tab">${st.val}/${st.max}</span></div>
            <div class="track"><div class="fill" style="width:${Math.min(100, Math.round(st.val / st.max * 100))}%"></div></div>
          </div>`).join('')}
        </div>
        <div class="two-col">
          <div><div class="sub">物品</div><ul>${(save.inv || []).map(i => `<li>${esc(i)}</li>`).join('') || '<li>无</li>'}</ul></div>
          <div><div class="sub">线索</div><ul>${(save.clues || []).map(i => `<li>${esc(i)}</li>`).join('') || '<li>无</li>'}</ul></div>
        </div>
      </section>`
    : '';

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${esc(ch.name)} · AGY Tavern Stage</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0; padding: 14px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans SC", sans-serif;
      color: ${isLight ? '#111827' : '#f2f4f8'};
      background: ${isLight ? 'linear-gradient(135deg,#e4eef9,#f5f8fc)' : 'linear-gradient(135deg,#080d18,#14253e 55%,#0b1322)'};
      font-size: 14px; line-height: 1.72;
    }
    .wrap { max-width: 680px; margin: 0 auto; display: flex; flex-direction: column; gap: 12px; }
    .panel {
      position: relative; border-radius: 18px; overflow: hidden;
      background: ${isLight ? 'rgba(255,255,255,0.68)' : 'rgba(18,22,32,0.58)'};
      backdrop-filter: blur(20px) saturate(160%); -webkit-backdrop-filter: blur(20px) saturate(160%);
      border: 1px solid ${isLight ? 'rgba(15,23,42,0.12)' : 'rgba(255,255,255,0.16)'};
      box-shadow: inset 0 1px 0 ${isLight ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.22)'}, 0 16px 36px -18px rgba(0,0,0,0.45);
    }
    .hero { display: flex; gap: 14px; padding: 14px; align-items: center; }
    .avatar { width: 72px; height: 92px; border-radius: 12px; object-fit: cover; object-position: top; flex-shrink: 0; border: 1px solid rgba(255,255,255,0.18); }
    .meta h1 { margin: 0; font-size: 16px; font-weight: 600; }
    .sub { font-size: 12px; opacity: 0.68; margin-top: 2px; }
    .prose { padding: 16px; border-top: 1px solid ${isLight ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.1)'}; }
    .prose p { margin: 0 0 10px; } .prose p:last-child { margin-bottom: 0; }
    .act { opacity: 0.72; font-style: italic; }
    .stat-box { padding: 14px 16px; }
    .sec-head { display: flex; justify-content: space-between; font-size: 12px; opacity: 0.7; margin-bottom: 10px; }
    .bars { display: flex; flex-direction: column; gap: 8px; }
    .bar-meta { display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 4px; }
    .tab { font-variant-numeric: tabular-nums; }
    .track { height: 6px; border-radius: 99px; background: rgba(128,140,160,0.24); overflow: hidden; }
    .fill { height: 100%; border-radius: 99px; background: ${esc(cfg.optics?.accent || '#74a9f7')}; }
    .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 12px; padding-top: 10px; border-top: 1px solid rgba(128,140,160,0.2); }
    ul { margin: 4px 0 0; padding-left: 16px; font-size: 12px; }
    .sugs { padding: 12px 16px; display: flex; flex-direction: column; gap: 6px; }
    .sug-btn {
      text-align: left; padding: 9px 12px; border-radius: 10px; font-size: 13px; cursor: pointer;
      color: inherit; background: ${isLight ? 'rgba(15,23,42,0.05)' : 'rgba(255,255,255,0.06)'};
      border: 1px solid ${isLight ? 'rgba(15,23,42,0.1)' : 'rgba(255,255,255,0.12)'};
    }
    .sug-btn:active { opacity: 0.75; }
    #copied { font-size: 12px; opacity: 0.72; min-height: 18px; }
  </style>
</head>
<body>
  <div class="wrap">
    <section class="panel">
      <div class="hero">
        ${portraitUri ? `<img class="avatar" src="${portraitUri}" alt="${esc(ch.name)}" />` : ''}
        <div class="meta">
          <h1>${esc(ch.name)}</h1>
          <div class="sub">${esc(ch.role)} · ${esc(save.scene || ch.scene)}</div>
          <div class="sub">用户身份：${esc(persona.name)} · 模式：${cfg.playMode === 'stat' ? '状态栏' : '纯文本'}</div>
        </div>
      </div>
      <div class="prose">${formattedText}</div>
    </section>
    ${statHtml}
    <section class="panel sugs">
      <div class="sub">点击可复制回应内容到 Antigravity 输入框</div>
      ${(ch.suggestions || []).map(s => `<button type="button" class="sug-btn" data-copy="${esc(s)}">${esc(s)}</button>`).join('')}
      <div id="copied"></div>
    </section>
  </div>
  <script>
    document.querySelectorAll('[data-copy]').forEach(b => {
      b.addEventListener('click', async () => {
        const text = b.getAttribute('data-copy');
        try { await navigator.clipboard.writeText(text); document.getElementById('copied').textContent = '已复制：' + text; }
        catch { document.getElementById('copied').textContent = text; }
      });
    });
  </script>
</body>
</html>
`;

  const outPath = outputPath || store.paths.stageFile;
  writeFileAtomic(outPath, html);
  return { path: outPath, bytes: Buffer.byteLength(html, 'utf8') };
}
