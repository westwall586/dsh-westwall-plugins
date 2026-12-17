# 知识库插件目录

这个目录放我的个人知识库插件（DSH 侧），是 `packages/` 之外的一个插件包分类目录。

- 背景与目标见 [README.md](README.md)；首期需求与开发依据见 [docs/kb-kanban-requirements.md](docs/kb-kanban-requirements.md)，会话视图迭代见 [docs/kb-kanban-session-view-requirements.md](docs/kb-kanban-session-view-requirements.md)。
- 本机知识库路径与环境事实见 `CONTEXT.local.md`（本地文件，不入库）。
- 仓库级规则见 [../AGENTS.md](../AGENTS.md)；插件包通用规则见 [../packages/AGENTS.md](../packages/AGENTS.md)。
- 分类目录列表由 `scripts/package-dirs.mjs` 统一维护，工作区与 CI 必须同步收这个目录。

## 插件目录

| 目录 | 说明 | 状态 |
|---|---|---|
| [kb-kanban](kb-kanban/README.md) | 知识库看板：在会话视图看概览、最近新增、随机回顾、活动与类型/领域分布，按关键词、类型、领域与日期搜索并打开 wiki 笔记 | 草稿 · 推荐本地安装 |

新增插件后把这一行补上。
