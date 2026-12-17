# 知识库插件

这个目录放我的个人知识库插件（DSH 侧），与 `packages/` 同级。

**状态**：首期与会话视图迭代已实现，插件见 [kb-kanban](kb-kanban/README.md)。首期需求见 [docs/kb-kanban-requirements.md](docs/kb-kanban-requirements.md)，本次迭代需求见 [docs/kb-kanban-session-view-requirements.md](docs/kb-kanban-session-view-requirements.md)。定稿线稿在 [designs/kb-kanban](../designs/kb-kanban/)（C 方案）。

## 目标

- **短期**：会话视图首页 —— 在 DSH 会话的「知识库」视图提供知识库的检索/浏览入口，替代我在 Obsidian 里的「wiki 看板」这个最常用入口。
- **长期**：构建完整的基于 DSH 的个人知识库，最终替代 Obsidian。

长期目标暂不拆解；先让会话视图首页跑起来，再根据实际使用扩大范围。

## 知识库

知识库是一个 Obsidian vault。插件不依赖 Obsidian 运行，直接读取 vault 里的文件；vault 路径由插件配置提供。本机路径见 `CONTEXT.local.md`（本地文件，不入库）。

- `wiki/`：知识库唯一正式文档目录，按 `type` 分 8 个子目录（`concept`、`method`、`practice`、`viewpoint`、`tool`、`opensource`、`resource`、`topic`）。当前 490+ 篇。
- 每篇 wiki 是带 frontmatter 的 Markdown：`type`、`domains`（多值）、`aliases`（多值）、`description`、`sources`。
- 我在 Obsidian 里最常用的检索入口是 vault 根目录的 `wiki看板.base`：Bases 表格视图，范围 `wiki` 目录，按 `type` 分组，列 名称、`domains`、创建时间、`description`，创建时间倒序。会话视图看板要对齐这个入口。
- 知识库自身的规范（type/domain 枚举、写作规则等）在 vault 的 `AGENTS.md`；知识库工具在 `_tools/` 下；Agent 侧的检索技能在 `.agents/skills/retrieve-wiki/`。

## 会话视图首页（已实现）

首期范围、界面结构、交互状态机、数据口径与验收标准见 [docs/kb-kanban-requirements.md](docs/kb-kanban-requirements.md)。会话视图入口、日期筛选、随机回顾与可点击统计见 [docs/kb-kanban-session-view-requirements.md](docs/kb-kanban-session-view-requirements.md)。定稿线稿在同级目录 `designs/kb-kanban/` 的「C 细化 · 定稿」页；方案对比与早期线稿也保留在同画布其他页。

## 仓库集成

- 工作区收 `packages/*` 与 `knowledge-base/*`；分类目录列表由 `scripts/package-dirs.mjs` 统一维护。
- 插件包形态与通用规则见 [../packages/AGENTS.md](../packages/AGENTS.md) 与 [kb-kanban/docs/ARCHITECTURE.md](kb-kanban/docs/ARCHITECTURE.md)。
- 仓库约束见 [../AGENTS.md](../AGENTS.md)：公开仓库不写本机路径与个人信息；文档类改动直接进 `main`。
