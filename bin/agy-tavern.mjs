#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { TavernStore } from '../src/engine/store.mjs';
import { buildTurnContext } from '../src/engine/prompt-builder.mjs';
import { matchLorebook } from '../src/engine/lore-matcher.mjs';
import { rollDice } from '../src/engine/dice.mjs';
import { renderStageCardHtml } from '../src/engine/stage-html.mjs';
import { createTavernServer } from '../src/server/http-server.mjs';

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq > 2) {
        flags[a.slice(2, eq)] = a.slice(eq + 1);
      } else {
        const key = a.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('--')) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positional.push(a);
    }
  }
  return { positional, flags };
}

function outJson(obj) {
  process.stdout.write(JSON.stringify(obj, null, 2) + '\n');
}

async function main() {
  const { positional, flags } = parseArgs(process.argv.slice(2));
  const cmd = positional[0] || 'status';
  const dataDir = typeof flags['data-dir'] === 'string' ? flags['data-dir'] : undefined;
  const store = new TavernStore({ dataDir });

  if (cmd === 'help' || flags.help) {
    process.stdout.write(
      [
        'agy-tavern CLI',
        '  status                              输出当前角色、模式、分支与服务信息',
        '  context --input "<文本>" [--char id] 生成本轮所需精简上下文（含世界书命中与记忆）',
        '  record-turn --user "..." --assistant "..." [--think "..."] [--scene "..."] [--stat-delta \'{"熟悉度":2}\'] [--add-clue "..."] [--add-inv "..."] [--add-memory "..."] [--checkpoint "..."]',
        '  roll [--skill 观察] [--mod 3] [--dc 14] 执行确定性 d20 检定',
        '  lore-test --input "<文本>"           测试世界书关键词触发与 token 估算',
        '  import <file.png|file.json> [--mode text|stat] 导入 SillyTavern V1/V2/V3 角色卡',
        '  use <charId> [--mode text|stat]     切换当前活跃角色与模式',
        '  branch list|checkout|fork [args]    查看、回档或创建剧情分支',
        '  render-stage [--char id] [--out path] 生成单文件 HTML 舞台卡',
        '  serve [--port 3721]                 启动纯 HTTP 液态玻璃控制台服务',
      ].join('\n') + '\n'
    );
    process.exit(0);
  }

  if (cmd === 'status') {
    const st = store.getFullState();
    const active = st.characters.find(c => c.id === st.config.activeCharId) || st.characters[0];
    outJson({
      activeChar: active ? { id: active.id, name: active.name, role: active.role, turns: active.turns } : null,
      roomMode: st.config.roomMode,
      groupIds: st.config.groupIds,
      playMode: st.config.playMode,
      persona: st.personas.find(p => p.id === st.config.personaId) || null,
      characters: st.characters.map(c => ({ id: c.id, name: c.name, role: c.role, turns: c.turns })),
      loreEntries: st.lorebook.entries.length,
      activeBranchId: st.activeSave?.activeBranchId || null,
      git: st.git,
    });
    process.exit(0);
  }

  if (cmd === 'context') {
    const ctx = buildTurnContext(store, {
      inputText: typeof flags.input === 'string' ? flags.input : (positional[1] || ''),
      charId: typeof flags.char === 'string' ? flags.char : '',
      recentLimit: flags.recent ? Number(flags.recent) : 8,
    });
    outJson(ctx);
    process.exit(0);
  }

  if (cmd === 'record-turn') {
    let statDeltas = null;
    if (typeof flags['stat-delta'] === 'string') {
      statDeltas = JSON.parse(flags['stat-delta']);
    }
    const addInv = typeof flags['add-inv'] === 'string'
      ? flags['add-inv'].split(',').map(s => s.trim()).filter(Boolean)
      : [];
    const addClues = typeof flags['add-clue'] === 'string'
      ? flags['add-clue'].split(',').map(s => s.trim()).filter(Boolean)
      : [];
    const res = store.recordTurn({
      charId: typeof flags.char === 'string' ? flags.char : undefined,
      userText: typeof flags.user === 'string' ? flags.user : '',
      assistantText: typeof flags.assistant === 'string' ? flags.assistant : '',
      think: typeof flags.think === 'string' ? flags.think : '',
      scene: typeof flags.scene === 'string' ? flags.scene : '',
      statDeltas,
      addInv,
      addClues,
      addMemory: typeof flags['add-memory'] === 'string' ? flags['add-memory'] : '',
      checkpointTitle: typeof flags.checkpoint === 'string' ? flags.checkpoint : '',
    });
    outJson({
      ok: true,
      charId: res.save.charId,
      turns: res.save.turns,
      activeBranchId: res.save.activeBranchId,
      git: res.git,
    });
    process.exit(0);
  }

  if (cmd === 'roll') {
    const res = rollDice({
      skill: typeof flags.skill === 'string' ? flags.skill : '检定',
      mod: flags.mod !== undefined ? Number(flags.mod) : 0,
      dc: flags.dc !== undefined ? Number(flags.dc) : 14,
      sides: flags.sides !== undefined ? Number(flags.sides) : 20,
      count: flags.count !== undefined ? Number(flags.count) : 1,
    });
    outJson(res);
    process.exit(0);
  }

  if (cmd === 'lore-test') {
    const lb = store.getLorebook();
    const res = matchLorebook(lb, {
      inputText: typeof flags.input === 'string' ? flags.input : (positional[1] || ''),
    });
    outJson(res);
    process.exit(0);
  }

  if (cmd === 'import') {
    const fileArg = positional[1];
    if (!fileArg) throw new Error('请提供要导入的 PNG 或 JSON 文件路径');
    const abs = resolve(fileArg);
    const buf = readFileSync(abs);
    const res = store.importStCard({
      filename: basename(abs),
      rawBuffer: buf,
      defaultMode: flags.mode === 'stat' ? 'stat' : 'text',
    });
    store.updateConfig({ activeCharId: res.card.id, playMode: res.card.defaultMode });
    outJson({ ok: true, id: res.card.id, name: res.card.name, spec: res.spec, importedLoreCount: res.importedLoreCount });
    process.exit(0);
  }

  if (cmd === 'use') {
    const cid = positional[1];
    if (!cid) throw new Error('请指定角色 ID');
    const card = store.getCard(cid);
    if (!card) throw new Error(`未找到角色：${cid}`);
    const patch = { activeCharId: card.id };
    if (flags.mode === 'text' || flags.mode === 'stat') patch.playMode = flags.mode;
    const cfg = store.updateConfig(patch);
    outJson({ ok: true, activeCharId: cfg.activeCharId, name: card.name, playMode: cfg.playMode });
    process.exit(0);
  }

  if (cmd === 'branch') {
    const action = positional[1] || 'list';
    const cfg = store.getConfig();
    const cid = typeof flags.char === 'string' ? flags.char : cfg.activeCharId;
    if (action === 'list') {
      const save = store.getSave(cid);
      outJson({
        charId: cid,
        activeBranchId: save.activeBranchId,
        branches: save.branches.map(({ snapshot, ...meta }) => meta),
      });
    } else if (action === 'checkout') {
      const bid = positional[2] || flags.id;
      if (!bid) throw new Error('请指定目标分支节点 ID');
      const save = store.checkoutBranch({ charId: cid, branchId: String(bid) });
      outJson({ ok: true, activeBranchId: save.activeBranchId, turns: save.turns });
    } else if (action === 'fork') {
      const fromId = positional[2] || flags.from;
      const res = store.forkBranch({ charId: cid, fromBranchId: fromId, title: typeof flags.title === 'string' ? flags.title : '' });
      outJson({ ok: true, branch: { id: res.node.id, br: res.node.br, title: res.node.title, turn: res.node.turn } });
    } else {
      throw new Error(`未知 branch 子命令：${action}`);
    }
    process.exit(0);
  }

  if (cmd === 'render-stage') {
    const out = renderStageCardHtml(store, {
      charId: typeof flags.char === 'string' ? flags.char : '',
      outputPath: typeof flags.out === 'string' ? resolve(flags.out) : '',
    });
    outJson({ ok: true, ...out });
    process.exit(0);
  }

  if (cmd === 'serve') {
    const port = Number(flags.port || process.env.PORT || 3721);
    const srv = createTavernServer({ dataDir });
    const info = await srv.listen(port, { strictPort: Boolean(flags['strict-port']) });
    process.stdout.write(`AGY Tavern listening on ${info.url}\n`);
    return;
  }

  throw new Error(`未知命令：${cmd}，运行 help 查看可用子命令`);
}

main().catch(err => {
  process.stderr.write(`Error: ${err?.message || err}\n`);
  process.exit(1);
});
