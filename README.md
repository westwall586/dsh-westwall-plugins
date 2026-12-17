# DSH 插件库

为 [DeepSeek Harness](https://www.deepseek.com/harness/)（DSH）提供的插件集合。
每个插件独立安装、独立升级；也可以一次装齐全部。

## 安装插件

按你的场景选一种方式。桌面版对应左侧栏 → **插件** → **Add plugin**，Web 版对应 `dsh plugin --profile <profile> add <spec>`。

### 从 npm 安装

适用于已经发布的插件：

```sh
dsh plugin --profile <profile> add @westwall/dsh-<插件名>
```

### 从 GitHub 安装

适用于尚未发布、或想固定某个提交的插件：

```sh
dsh plugin --profile <profile> add \
  "git+https://github.com/westwall586/dsh-westwall-plugins.git#<commit>&path:/<分类目录>/<插件目录>"
```

- `<commit>` 是 40 位提交 SHA；`<分类目录>` 是 `packages`、`knowledge-base` 或 `development`，`<插件目录>` 是包所在的目录名。
- 固定提交意味着内容可复现；升级时换成新的 SHA 重新安装。
- 仓库是公开的，安装不需要登录 GitHub。

### 从本地目录安装

适用于开发调试：

```sh
dsh plugin --profile <profile> add link:/绝对路径/<分类目录>/<插件目录>
```

本地目录是符号链接，改动代码后重启宿主即可生效，不需要重新安装（除非改了依赖）。

### 一次性安装全部

仓库根目录本身是一个聚合 bundle，但它的依赖按 npm 版本解析：

```sh
dsh plugin --profile <profile> add \
  "git+https://github.com/westwall586/dsh-westwall-plugins.git#<commit>"
```

> 只有在**聚合里列出的插件都已发布**时才能这样装。当前仓库里的插件多为草稿（未发布），
> 请用上面的「从 GitHub 安装」逐个装子目录。

## 插件

| 插件 | 简介 | 状态 |
|---|---|---|
| [可交互 Markdown](packages/active-markdown/README.md) | 接管右侧栏的 Markdown 预览正文并按块渲染；点「译文」按行对齐翻译，右键看某行原文，译文可保存到工作区，路径与刷新仍用原生 | **草稿** · 推荐本地安装 |
| [Jira 工时记录](packages/jira-worklogs/README.md) | 月历查看工时缺口、日详情与 Git 素材，就地起草、确认后写入 Jira | **草稿** · 推荐本地安装 |
| [资讯工作台](packages/feed-ultra/README.md) | RSS、GitHub 榜单、每日早报与 X 书签收进一个工作区，按天阅读并做 AI 翻译 | **草稿** · 推荐本地安装 |
| [网页剪藏](packages/web-clipper/README.md) | 把侧栏浏览器当前页作为 Markdown 附件加进会话，并在可配置目录保存可读副本（桌面版） | **草稿** · 推荐本地安装 |
| [友好表达](packages/friendly-expression/README.md) | 用可编辑的受控表达约束 Agent 的措辞与结构，并把 Mermaid 代码块渲染成可缩放的图 | **v0.1** · npm 安装 |
| [Web Profiles](packages/web-profiles/README.md) | 在侧栏管理多个隔离的 DSH Web profile；关闭 Desktop 后已启动的实例继续运行，重开仍能控制 | **草稿** · 推荐本地安装 |
| [知识库看板](knowledge-base/kb-kanban/README.md) | 在会话视图查看知识库概览、最近新增、随机回顾、活动与类型/领域分布，按关键词、类型、领域与日期搜索 wiki 笔记 | **草稿** · 推荐本地安装 |
| [OAR 外部子代理](development/oar-orchestrator/README.md) | 用 OAR 把本机 Codex / Claude Code 接成可续接的外部子代理：主 Agent 可启动、续接、列举、中断并接收完成通知；与内置子代理风格一致 | **草稿** · 推荐本地安装 |

## 兼容性

- 每个插件在清单顶层的 `engines.dsh` 中声明自己需要的 DSH 版本（`peerDependencies` 里写同一区间）。
- 宿主在安装前与启动时都会校验版本，不满足会拒绝安装或加载。

## 卸载

```sh
dsh plugin --profile <profile> remove <包名>
```

桌面版与 Web 版也可以在 **插件** 页里直接移除。

## 文档

- [开发指南](docs/DEVELOPMENT.md)：目录结构、构建、测试、新增插件
- [插件文案与图标规范](docs/PLUGIN-GUIDE.md)：标题、描述、README 与图标写法
- [设计决定](docs/decisions.md)：命名、产物、分发与兼容性约定

## 许可证

[Apache-2.0](LICENSE)
