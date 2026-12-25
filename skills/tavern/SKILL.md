---
name: tavern
description: 运行和管理 AGY Tavern 角色对话引擎：加载当前角色卡与世界书命中条目、推进对话并写入持久化存档、执行确定性 d20 检定、导入 SillyTavern V2/V3 角色卡、管理分支回档以及打开 http://localhost:3721 液态玻璃配置界面。当用户使用 /tavern 或要求开始/继续角色对话、换卡、查世界书、开面板时激活。
---

# AGY Tavern 操作流程

本仓库同时兼容 **Android Remote Agents（云端沙盒）** 与 **桌面 Antigravity / Remote Control**。

## 1. 打开可视化控制台（液态玻璃前端）

当用户要求打开酒馆面板、修改壁纸/毛玻璃参数、导入角色卡或管理世界书时：

1. 检查本地纯 HTTP 服务是否已运行：
   ```bash
   node -e "fetch('http://127.0.0.1:3721/api/health').then(r=>console.log(r.status)).catch(()=>process.exit(1))"
   ```
2. 若未运行（或 `.agents/environment.json` 后台终端未拉起），在后台启动：
   ```bash
   node scripts/serve.mjs --port 3721
   ```
3. 将 `http://localhost:3721` 链接返回给用户。该服务仅使用标准 HTTP REST（无 WebSocket / SSE），Android 端内置预览页可直接读写配置并实时落盘。

## 2. 推进一轮角色对话（标准闭环）

每次用户以角色扮演方式输入消息时，按顺序执行以下三步：

### 第一步：拉取本轮精简上下文
```bash
node bin/agy-tavern.mjs context --input "<用户消息>"
```
严格依据返回的 `characters`、`persona`、`style`、`authorsNote`、`constraints`、`loreMatches`、`memories` 与 `state`（若 `mode === "stat"`）组织回复：
- 只采用 `loreMatches` 命中的世界书条目，避免将无关设定塞入上下文。
- 遵守 `constraints`（例如不代写玩家动作与台词、保持角色既有口吻与篇幅）。
- 若处于 `roomMode === "group"`，按 `groupPolicy` 决定发言角色。

### 第二步：需要数值检定时调用确定性骰子
当 `mode === "stat"` 且剧情需要判定成败时，禁止口算，必须先执行：
```bash
node bin/agy-tavern.mjs roll --skill "<技能名>" --mod <加值> --dc <难度>
```
将返回的真实点数与结果作为剧情推进依据。

### 第三步：回复并持久化存档
向用户输出角色回应后，将本轮写入持久化存档（若在 Git 仓库内会自动提交检查点）：
```bash
node bin/agy-tavern.mjs record-turn \
  --user "<用户消息>" \
  --assistant "<角色回复>" \
  --think "<简短构思摘要，可选>" \
  --stat-delta '{"熟悉度":1}'
```
按需附带 `--scene`、`--add-inv`、`--add-clue`、`--add-memory` 或 `--checkpoint`。

## 3. 常用管理命令

- **查看状态与角色列表**：`node bin/agy-tavern.mjs status`
- **切换角色与模式**：`node bin/agy-tavern.mjs use <charId> --mode text|stat`
- **导入 SillyTavern 角色卡**：`node bin/agy-tavern.mjs import <path/to/card.png|json>`
- **测试世界书触发**：`node bin/agy-tavern.mjs lore-test --input "<测试句>"`
- **分支与回档**：
  - `node bin/agy-tavern.mjs branch list`
  - `node bin/agy-tavern.mjs branch fork <fromId> --title "<分支名>"`
  - `node bin/agy-tavern.mjs branch checkout <branchId>`
- **生成单文件 HTML 舞台卡**：`node bin/agy-tavern.mjs render-stage`（输出至 `data/stage-card.html`，可在移动端直接作为静态 HTML 预览）
