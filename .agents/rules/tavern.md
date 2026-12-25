---
trigger: always_on
---

# AGY Tavern 仓库规则

1. **对话推进走脚本闭环**：进入角色对话前，优先运行 `node bin/agy-tavern.mjs context --input "<用户消息>"` 读取当前活跃角色、命中世界书、固定记忆与状态；生成角色回复后调用 `node bin/agy-tavern.mjs record-turn` 落盘，避免手动拼接覆盖 `data/saves/*.json`。
2. **数值与检定保持确定性**：开启 `stat` 模式后，涉及随机检定必须执行 `node bin/agy-tavern.mjs roll`，不得在正文内虚构骰子点数。
3. **兼容移动端预览限制**：前端服务（`scripts/serve.mjs`）必须保持纯标准 HTTP REST，不引入 WebSocket 或 SSE，确保 Android Antigravity 的 `http://localhost:3721` 隔离预览可正常读写。
4. **保持语言克制**：系统提示与状态摘要采用简洁客观的中文，不堆砌修辞；角色回复严格按当前所选角色设定与 `styleId` 执行。
