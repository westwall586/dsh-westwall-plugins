# development

ADE（Agentic development environment）类插件：让 DSH 调度、连接或增强其他开发智能体与开发工作流。

这里的每个子目录仍是一个可独立安装、独立版本的 bundle，通用规则见 [../packages/AGENTS.md](../packages/AGENTS.md)。
分类目录由 `scripts/package-dirs.mjs` 的 `CATEGORY_DIRS` 维护；新增插件用 `pnpm create-plugin <name> --category development`。

| 目录 | 说明 | 状态 |
|---|---|---|
| [oar-orchestrator](oar-orchestrator/README.md) | 用 OAR 把本机 Codex / Claude Code 接成可续接的外部子代理，让 DSH 主 Agent 成为 Leader | 草稿 · 推荐本地安装 |
