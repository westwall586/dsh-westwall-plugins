# 知识库插件

这个目录放我的个人知识库插件（DSH 侧），与 `packages/` 同级。

**状态**：首期需求已定稿，尚未实现。需求文档见 [docs/kb-kanban-requirements.md](docs/kb-kanban-requirements.md)，定稿线稿在 [designs/kb-kanban](../designs/kb-kanban/)（C 方案）。

## 目标

- **短期**：右侧栏首页 —— 在 DSH 右侧栏提供知识库的检索/浏览入口，替代我在 Obsidian 里的「wiki 看板」这个最常用入口。
- **长期**：构建完整的基于 DSH 的个人知识库，最终替代 Obsidian。

长期目标暂不拆解；先让右侧栏首页跑起来，再根据实际使用扩大范围。

## 知识库

知识库是一个 Obsidian vault（`JohnXi-KB`）。插件不依赖 Obsidian 运行，直接读取 vault 里的文件；vault 路径由插件配置提供。本机路径见 `CONTEXT.local.md`（本地文件，不入库）。

- `wiki/`：知识库唯一正式文档目录，按 `type` 分 8 个子目录（`concept`、`method`、`practice`、`viewpoint`、`tool`、`opensource`、`resource`、`topic`）。当前 493 篇。
- 每篇 wiki 是带 frontmatter 的 Markdown：`type`、`domains`（多值）、`aliases`（多值）、`description`、`sources`。
- 我在 Obsidian 里最常用的检索入口是 vault 根目录的 `wiki看板.base`：Bases 表格视图，范围 `wiki` 目录，按 `type` 分组，列 名称、`domains`、创建时间、`description`，创建时间倒序。右侧栏首页要对齐这个入口。
- 知识库自身的规范（type/domain 枚举、写作规则等）在 vault 的 `AGENTS.md`；知识库工具在 `_tools/johnxi_kb`；Agent 侧的检索技能在 `.agents/skills/retrieve-wiki/`。

## 右侧栏首页（已定稿）

首期范围、界面结构、交互状态机、数据口径与验收标准见 [docs/kb-kanban-requirements.md](docs/kb-kanban-requirements.md)。定稿线稿在同级目录 `designs/kb-kanban/` 的「C 细化 · 定稿」页；方案对比与早期线稿也保留在同画布其他页。

## 技术参考

- 右侧栏：`ctx.sidebarRightTabs.register({ id, kind, title, guide })` 注册 tab 类型，body 放在 `sidebar.right.pane.tab` 槽里，`ctx.sidebarRight.openTab(kind)` 打开；guide 卡片是用户发现 tab 类型的地方。
- Host/Client：现有插件用 `TypertRemoteService` 暴露 Host 服务，Client 经 `dsh.client` 注入读取；数据量很小，首页可以让 Host 一次返回元数据快照。
- 仓库约束见 `../AGENTS.md` 与 `../packages/AGENTS.md`：公开仓库不写本机路径与个人信息；文档类改动直接进 `main`。这个目录与 `packages/` 同级，工作区 `pnpm-workspace.yaml` 目前只收 `packages/*`，包形态与安装路径要在动手前定。
