# AGY Tavern

面向 Google Antigravity（Android Remote Agents 与桌面 App）的轻量级角色对话引擎与液态玻璃配置界面。零外部 npm 依赖，使用 Node.js 20+ 原生模块运行。

## 功能构成

- **角色与群聊管理**：支持导入 SillyTavern V1/V2/V3 的 `.png`（解析 `tEXt`/`zTXt` 的 `chara` 与 `ccv3` 数据块，自动保存原图与内嵌世界书）及 `.json` 角色卡，支持单人会话、多角色群聊与用户身份（Persona）切换。
- **世界书与长期记忆**：划分为「常驻条目」与「关键词触发」两档，支持 1 跳递归匹配、上下文 token 预算控制、实时触发测试以及长期记忆固定（Pin）。
- **纯文本 / 状态栏双模式**：默认纯文本对话，按需开启状态栏、随身物品、线索记录与确定性 `d20` 检定。
- **液态玻璃与壁纸配置**：浮岛（Islands）/ 贴合（Flush）布局切换、多层渐变高光切边、磨砂微粒与光学参数实时滑块、内置 4 套着色器壁纸、当前角色图背景、本地图片上传与自动强调色提取。
- **快照分支与 Git 同步**：所有数据以可读 JSON 存放在 `data/` 下，支持节点回档、平行分支，在 Git 仓库中每轮自动提交检查点。

## 在安卓 Antigravity 上使用（Remote Agents，无需开电脑）

1. 将本目录推送至你个人的 **GitHub 私有仓库**（保持角色卡、壁纸与对话记录私密）：
   ```bash
   cd agy-tavern
   git init
   git add .
   git commit -m "init agy-tavern"
   git branch -M main
   git remote add origin https://github.com/<你的用户名>/<你的私有仓库名>.git
   git push -u origin main
   ```
2. 在安卓手机打开 **Google Antigravity App**，切换至 **Remote**，选择 **From GitHub repo…** 绑定该私有仓库。
3. 云沙盒启动时，`.agents/environment.json` 会自动在后台拉起 `http://localhost:3721`（纯 HTTP REST，无 WebSocket/SSE）。
4. 对话推进直接在 Antigravity 原生聊天框输入（消耗账号既有模型额度）；需要切换角色、调壁纸或编辑世界书时，在对话中发送 `/tavern 打开配置面板`，点击返回的 `http://localhost:3721` 链接即可在 App 内打开液态玻璃界面并保存配置。

## 在本机桌面启动或作为插件安装

- **直接启动 Web 面板**：
  ```bash
  node scripts/serve.mjs --port 3721
  ```
- **运行单元测试**：
  ```bash
  node --test test/*.test.mjs
  ```
- **安装为桌面全局插件（含右侧 Aux Pane Sidecar）**：
  ```bash
  node scripts/install-local.mjs
  ```

## 目录说明

- `.agents/environment.json`：Remote Agents 自动启动配置。
- `.agents/skills/tavern/SKILL.md` & `.agents/rules/tavern.md`：Remote Agents 仓库模式下的技能与规则（桌面插件模式对应 `skills/tavern/SKILL.md` & `rules/AGENTS.md`）。
- `bin/agy-tavern.mjs`：命令行工具（`status` / `context` / `record-turn` / `roll` / `lore-test` / `import` / `use` / `branch` / `render-stage` / `serve`）。
- `src/server/http-server.mjs`：纯 HTTP REST 服务端（仅监听 `127.0.0.1` + CSRF 校验）。
- `src/web/index.html`：零 CDN 依赖的单文件液态玻璃前端。
- `data/`：持久化配置、角色卡、世界书、存档与上传壁纸。
