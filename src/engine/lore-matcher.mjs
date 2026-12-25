/**
 * Deterministic lorebook trigger matcher.
 * Supports `always` entries, case-insensitive `keyword` matching over recent turns + user input,
 * optional 1-level recursive scanning, and token budget capping.
 */
export function matchLorebook(lorebook, { inputText = '', recentTexts = [], maxTokens = 2400 } = {}) {
  const entries = Array.isArray(lorebook?.entries) ? lorebook.entries : [];
  const adv = lorebook?.advanced || { depth: 4, budget: 20, recursive: true };
  const depth = Math.max(1, Math.min(20, Number(adv.depth) || 4));
  const recursive = adv.recursive !== false;
  const budgetCap = Math.max(200, Number(maxTokens) || 2400);

  const scanCorpusBase = [
    String(inputText || ''),
    ...recentTexts.slice(-depth).map(String),
  ]
    .join('\n')
    .toLowerCase();

  const matched = [];
  const matchedIds = new Set();
  let usedTokens = 0;

  // Pass 1: always-on entries first
  for (const entry of entries) {
    if (!entry || !entry.on) continue;
    if (entry.type === 'always') {
      const tok = Math.max(10, Number(entry.tok) || Math.round(String(entry.body || '').length * 1.3));
      if (usedTokens + tok <= budgetCap || matched.length === 0) {
        matched.push({ ...entry, tok, hitReason: '常驻', matchedKeywords: [] });
        matchedIds.add(entry.id);
        usedTokens += tok;
      }
    }
  }

  // Pass 2: direct keyword matches
  const runKeywordPass = (corpus, reasonPrefix) => {
    let added = 0;
    for (const entry of entries) {
      if (!entry || !entry.on || entry.type !== 'keyword' || matchedIds.has(entry.id)) continue;
      const kws = Array.isArray(entry.kws) ? entry.kws : [];
      const hits = kws.filter(k => k && corpus.includes(String(k).toLowerCase()));
      if (hits.length > 0) {
        const tok = Math.max(10, Number(entry.tok) || Math.round(String(entry.body || '').length * 1.3));
        if (usedTokens + tok <= budgetCap) {
          matched.push({
            ...entry,
            tok,
            hitReason: `${reasonPrefix}：${hits.join('、')}`,
            matchedKeywords: hits,
          });
          matchedIds.add(entry.id);
          usedTokens += tok;
          added++;
        }
      }
    }
    return added;
  };

  runKeywordPass(scanCorpusBase, '命中');

  // Pass 3: optional 1-hop recursive trigger (entry A body activates entry B)
  if (recursive && matched.length > 0) {
    const recursiveCorpus = matched.map(m => `${m.title || ''}\n${m.body || ''}`).join('\n').toLowerCase();
    runKeywordPass(recursiveCorpus, '递归命中');
  }

  return {
    entries: matched,
    hitCount: matched.length,
    totalTokens: usedTokens,
    budgetCap,
  };
}
