import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildTestStCardPng, parseStCardPngBuffer } from '../src/shared/st-card.mjs';
import { matchLorebook } from '../src/engine/lore-matcher.mjs';
import { rollDice } from '../src/engine/dice.mjs';
import { createTavernServer } from '../src/server/http-server.mjs';
import { REPO_ROOT } from '../src/shared/paths.mjs';

function makeTempDataDir() {
  return mkdtempSync(join(tmpdir(), 'agy-tavern-test-'));
}

test('SillyTavern PNG tEXt chara parser extracts metadata, greetings, and embedded lorebook', () => {
  const sampleCard = {
    spec: 'chara_card_v2',
    spec_version: '2.0',
    data: {
      name: '林远',
      description: '旧书修复馆档案员，做事按编号归类。',
      first_mes: '“地方志已调出，翻阅前请戴棉手套。”',
      alternate_greetings: ['“阅览室六点闭馆。”'],
      character_book: {
        entries: [
          { comment: '阅览室规定', keys: ['档案', '地方志'], content: '禁止使用闪光灯拍照。' },
        ],
      },
    },
  };
  const pngBuf = buildTestStCardPng(sampleCard);
  const parsed = parseStCardPngBuffer(pngBuf);
  assert.equal(parsed.spec, 'ST V2');
  assert.equal(parsed.name, '林远');
  assert.equal(parsed.greetings.length, 2);
  assert.equal(parsed.lorebookEntries.length, 1);
  assert.deepEqual(parsed.lorebookEntries[0].kws, ['档案', '地方志']);
});

test('Lorebook matcher supports always, keyword, 1-hop recursive trigger, and budget cap', () => {
  const lb = {
    advanced: { depth: 4, budget: 20, recursive: true },
    entries: [
      { id: 'a1', title: '常驻', type: 'always', kws: [], on: true, tok: 50, body: '基础设定' },
      { id: 'k1', title: '闸口', type: 'keyword', kws: ['提单'], on: true, tok: 80, body: '提单核验需要比对电子封条记录。' },
      { id: 'k2', title: '封条', type: 'keyword', kws: ['电子封条'], on: true, tok: 90, body: '封条编号为四位校验码。' },
      { id: 'k3', title: '关闭项', type: 'keyword', kws: ['提单'], on: false, tok: 60, body: '不应触发' },
    ],
  };
  const res = matchLorebook(lb, { inputText: '核对一下这份提单', maxTokens: 500 });
  const ids = res.entries.map(e => e.id);
  assert.deepEqual(ids, ['a1', 'k1', 'k2']);
  assert.equal(res.entries[2].hitReason.startsWith('递归命中'), true);

  const capped = matchLorebook(lb, { inputText: '核对一下这份提单', maxTokens: 200 });
  assert.equal(capped.entries.length, 2);
});

test('Deterministic dice roller produces valid bounds and summary', () => {
  for (let i = 0; i < 30; i++) {
    const r = rollDice({ skill: '观察', mod: 3, dc: 14 });
    assert.ok(r.rolls[0] >= 1 && r.rolls[0] <= 20);
    assert.equal(r.total, r.rolls[0] + 3);
    assert.ok(r.summary.includes('观察'));
  }
});

test('Pure HTTP REST server persists config, ST PNG import, wallpaper upload, turns, branches, and stage HTML', async () => {
  const tmpDir = makeTempDataDir();
  const instance = createTavernServer({ dataDir: tmpDir, repoRoot: tmpDir });
  const info = await instance.listen(0);
  const base = `http://127.0.0.1:${info.port}`;
  const hdr = { 'Content-Type': 'application/json', 'X-Tavern-CSRF': instance.csrfToken };

  try {
    // 1. HTML serves without CDN dependency and injects CSRF token
    const htmlRes = await fetch(`${base}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.ok(html.includes(instance.csrfToken));
    assert.equal(html.includes('tailwindcss.min.js'), false);

    // 2. CSRF rejection on mutating endpoint without token
    const badRes = await fetch(`${base}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playMode: 'stat' }),
    });
    assert.equal(badRes.status, 403);

    // 3. Config persistence
    const cfgRes = await fetch(`${base}/api/config`, {
      method: 'PUT',
      headers: hdr,
      body: JSON.stringify({ playMode: 'stat', optics: { blur: 28, layout: 'flush' } }),
    });
    assert.equal(cfgRes.status, 200);
    const cfgJson = await cfgRes.json();
    assert.equal(cfgJson.config.playMode, 'stat');
    assert.equal(cfgJson.config.optics.blur, 28);
    assert.equal(cfgJson.config.optics.layout, 'flush');

    // 4. Import real ST PNG card & serve its portrait
    const pngBuf = buildTestStCardPng({
      spec: 'chara_card_v2',
      data: {
        name: '测试档案员',
        description: '用于自动化测试的角色卡。',
        first_mes: '“测试开场白。”',
        character_book: { entries: [{ comment: '测试词条', keys: ['档案号'], content: '编号以 A 开头。' }] },
      },
    });
    const impRes = await fetch(`${base}/api/cards/import`, {
      method: 'POST',
      headers: hdr,
      body: JSON.stringify({ filename: 'tester.png', fileBase64: pngBuf.toString('base64') }),
    });
    assert.equal(impRes.status, 201);
    const impJson = await impRes.json();
    assert.equal(impJson.card.name, '测试档案员');
    assert.equal(impJson.importedLoreCount, 1);

    const portraitRes = await fetch(`${base}${impJson.card.portraitUrl}`);
    assert.equal(portraitRes.status, 200);
    assert.equal(portraitRes.headers.get('content-type'), 'image/png');

    // Path traversal blocked
    const travRes = await fetch(`${base}/api/media/cards/..%2Fconfig.json`);
    assert.equal(travRes.status, 400);

    // 5. Upload custom wallpaper
    const wpDataUrl = 'data:image/png;base64,' + pngBuf.toString('base64');
    const wpRes = await fetch(`${base}/api/wallpapers/upload`, {
      method: 'POST',
      headers: hdr,
      body: JSON.stringify({ filename: 'bg.png', dataUrl: wpDataUrl }),
    });
    assert.equal(wpRes.status, 201);
    const wpJson = await wpRes.json();
    const wpFetch = await fetch(`${base}${wpJson.url}`);
    assert.equal(wpFetch.status, 200);

    // 6. Record turn, fork branch, checkout earlier branch
    const origBranchId = impJson.save.activeBranchId;
    const turnRes = await fetch(`${base}/api/chat/turn`, {
      method: 'POST',
      headers: hdr,
      body: JSON.stringify({
        charId: impJson.card.id,
        userText: '帮我查档案号 A01。',
        assistantText: '“A01 档案已在三号柜找到。”',
        statDeltas: { 熟悉度: 5 },
        checkpointTitle: '查到 A01',
      }),
    });
    assert.equal(turnRes.status, 200);
    const turnJson = await turnRes.json();
    assert.equal(turnJson.save.turns, 3);
    assert.equal(turnJson.save.stats[0].val, 55);

    const forkRes = await fetch(`${base}/api/branches/fork`, {
      method: 'POST',
      headers: hdr,
      body: JSON.stringify({ charId: impJson.card.id, fromBranchId: origBranchId, title: '平行分支测试' }),
    });
    assert.equal(forkRes.status, 201);
    const forkJson = await forkRes.json();
    assert.equal(forkJson.save.turns, 1);

    // 7. Render self-contained stage HTML
    const stageRes = await fetch(`${base}/api/stage/render`, {
      method: 'POST',
      headers: hdr,
      body: JSON.stringify({ charId: impJson.card.id }),
    });
    assert.equal(stageRes.status, 200);
    const stageJson = await stageRes.json();
    assert.ok(existsSync(stageJson.path));
    assert.ok(readFileSync(stageJson.path, 'utf8').includes('测试档案员'));
  } finally {
    await new Promise(r => instance.server.close(r));
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('CLI commands execute cleanly with isolated AGY_TAVERN_DATA_DIR', () => {
  const tmpDir = makeTempDataDir();
  const cli = join(REPO_ROOT, 'bin', 'agy-tavern.mjs');
  const env = { ...process.env, AGY_TAVERN_DATA_DIR: tmpDir };
  try {
    const statusOut = JSON.parse(execFileSync('node', [cli, 'status'], { env, encoding: 'utf8' }));
    assert.equal(statusOut.activeChar.id, 'zhouyan');

    const ctxOut = JSON.parse(execFileSync('node', [cli, 'context', '--input', '看看胶片机快门'], { env, encoding: 'utf8' }));
    assert.ok(ctxOut.loreMatches.some(l => l.id === 'l2'));

    const rollOut = JSON.parse(execFileSync('node', [cli, 'roll', '--skill', '机械', '--mod', '4', '--dc', '14'], { env, encoding: 'utf8' }));
    assert.equal(rollOut.skill, '机械');
    assert.equal(rollOut.mod, 4);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
