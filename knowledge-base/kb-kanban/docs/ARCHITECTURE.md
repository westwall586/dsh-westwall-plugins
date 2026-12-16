# 知识库看板实现说明

需求依据是 [知识库看板需求文档](../../docs/kb-kanban-requirements.md)。本文件记录首期实现的结构、状态机与验证命令，面向维护者。

## 目录

| 路径 | 作用 |
|---|---|
| `src/index.ts` | 宿主服务 `kbKanban`，只暴露无参 `snapshot()` |
| `src/config.ts` | `knowledgeBasePath` schema 与读取，每次请求都从当前配置取路径 |
| `src/scan.ts` | 验证根目录与 `wiki/`，递归扫描、跳过符号链接、逐文件失败跳过 |
| `src/frontmatter.ts` | 文首 frontmatter 的四个字段解析，不引入 YAML 依赖 |
| `src/contract.ts` | Host / Client 共享的快照结果类型 |
| `client/src/model/` | 搜索、筛选、看板统计、页面 reducer 与视图派生，全部不依赖 React |
| `client/src/host.ts` | `kbKanban.snapshot` 的 Remote 描述与惰性桥接 |
| `client/src/Page.tsx` | 右侧栏主体：状态机、激活与手动刷新、打开笔记 |
| `client/src/SearchPanel.tsx` | 两行搜索面板与范围 / 类型 / 领域弹层 |
| `client/src/Dashboard.tsx`、`Results.tsx`、`States.tsx` | 看板、结果与页面状态 |
| `client/src/settings.tsx` | 插件页的「知识库设置」 |
| `client/src/main.tsx` | tab 类型、guide、主体与设置页注册 |

## 页面状态

页面只保存输入：`fetch`（快照请求）、`draft`、`applied`、`popover`。`dirty`、清除按钮可见性、结果显示与看板统计都由 `selectPageView` 派生。

- 初始 `fetch` 为 `idle`。`activate` / `refresh` / `retry` 在没有在途请求时进入 `loading`；从 `ready` 刷新时保留旧快照并让刷新按钮忙碌。
- 同一时刻只允许一个请求。`settled` 携带 `requestId`，与当前 `loading.requestId` 不同的结算被丢弃。
- 刷新失败进入 `error`，隐藏搜索面板，但保留 `draft` 与 `applied`；重试成功后按保留的 `applied` 重新计算结果。
- `draft` 变化只改输入。`submit` 把 `draft` 提交为 `applied`（关键词 trim、筛选按固定选项顺序规范化）；`clear-all` 同时清空两份条件并立即回到看板。
- 空知识库优先于搜索条件；未配置、读取中与读取失败不显示搜索面板。

tab 定义声明 `keepMounted: true`，所以隐藏标签页时主体保持挂载，搜索状态与滚动位置不丢。刷新在 `tab.visible` 从不可见变为可见时触发一次；挂载时也由此入口触发。

## Host 边界

- Remote 调用时 `this.ctx` 会指向调用方上下文，Host 在构造时保存插件自己的上下文 `owner`，从它读取当前配置；否则保存后的目录不会被下一次快照看到。
- 除了 `wiki/` 扫描，配置的根目录必须是绝对路径；`~` 与环境变量不展开。
- `wiki/` 本身及其下条目都不跟随符号链接；配置的根目录按正常目录校验。
- 为解析 frontmatter 只读取每篇文件开头的 64 KiB；正文不进入快照。

热力图的月份标签只显示在窗口内开始的月份，窗口首月的残角不贴标签，避免与相邻月份重叠。

## 文件地址

点击结果或最近新增时，Client 按 `sessionFileAddress` 的规则拼出 `dsh-resource://file/session/<sessionId>/<绝对路径>`，交给当前 tab 的 `openResource`。Host 的文件读取本来就允许工作区外的路径，插件不自行渲染 Markdown，也不依赖 `active-markdown`。

## 字号

看板字号由 DSH 的 `--dsh-content-font-size` 派生，默认 14px 时与定稿线稿一致，最小设置下有下限；等宽标签用 `--ds-font-family-code`。

## 验证

```sh
cd knowledge-base/kb-kanban
pnpm test
pnpm typecheck
pnpm build
```

`pnpm test` 覆盖 frontmatter、扫描状态、搜索、筛选、排序、看板统计、页面 reducer 与文件地址编码。Web 端验收按需求文档第 11.2 节在 3:4 与 1:1 各走一遍；安装到 Web profile 后用控制台打印的 `dsh web: <URL>?token=<token>` 访问。
