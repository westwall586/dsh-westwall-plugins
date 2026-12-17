# 知识库看板实现说明

需求依据是 [首期需求文档](../../docs/kb-kanban-requirements.md) 与 [会话视图迭代需求](../../docs/kb-kanban-session-view-requirements.md)。本文件记录实现结构、状态机与验证命令，面向维护者。

## 目录

| 路径 | 作用 |
|---|---|
| `src/index.ts` | 宿主服务 `kbKanban`，只暴露无参 `snapshot()` |
| `src/config.ts` | `knowledgeBasePath` schema 与读取，每次请求都从当前配置取路径 |
| `src/scan.ts` | 验证根目录与 `wiki/`，递归扫描、跳过符号链接、逐文件失败跳过 |
| `src/frontmatter.ts` | 文首 frontmatter 的四个字段解析，不引入 YAML 依赖 |
| `src/contract.ts` | Host / Client 共享的快照结果类型 |
| `client/src/model/day.ts` | 本地 `Day` / `MonthId` / `DateRange`、日期解析与月区间 |
| `client/src/model/query.ts` | 固定选项、`SearchDraft` / `Query`、`commitDraft`、已知值规则 |
| `client/src/model/intent.ts` | `ChartIntent`、点击可点性与草稿映射 |
| `client/src/model/search.ts` | 查询匹配、日期过滤、排序与高亮 |
| `client/src/model/stats.ts` | 看板统计与随机回顾 |
| `client/src/model/state.ts` | 页面 reducer 与视图派生，全部不依赖 React |
| `client/src/host.ts` | `kbKanban.snapshot` 的 Remote 描述与惰性桥接 |
| `client/src/Page.tsx` | 会话视图主体：状态机、挂载取数、手动刷新、打开笔记 |
| `client/src/SearchPanel.tsx` | 两行搜索面板与范围 / 类型 / 领域 / 日期弹层 |
| `client/src/Dashboard.tsx` | 看板模块、可点击统计与分布 |
| `client/src/NoteTitleList.tsx` | 最近新增与随机回顾共用的标题列表与详情 portal |
| `client/src/Results.tsx`、`States.tsx` | 结果与页面状态 |
| `client/src/MigratedNotice.tsx` | 旧右侧栏「知识库」标签的迁移提示 |
| `client/src/settings.tsx` | 插件页的「知识库设置」 |
| `client/src/main.tsx` | `conversation.view`、迁移提示与设置页注册 |

## 入口与生命周期

`main.tsx` 向 `conversation.view` 注册 id `kb-kanban`、order 15、label「知识库」的会话视图。DSH 只在已开始的会话里显示视图切换，空会话发送第一条消息后才出现该视图。`conversation.view` 只挂载当前选中的视图；Page 没有 `useTabInfo`、`tab.visible` 或 `keepMounted`，挂载时 dispatch `activate`，切走时卸载，切回时是新实例。聚焦打开文件用 `ctx.sidebarRight.openResource(sessionFileAddress(sessionId, note.path))`。

右侧栏 guide 不再有知识库入口。为旧持久化标签保留一个无 guide 的 `sidebarRightTabs` 兼容类型，主体是 `MigratedNotice`，只显示迁移说明与关闭按钮。插件不改写 DSH 的右侧栏持久化布局。

## 页面状态

页面只保存 `fetch`、`draft`、`applied`、`popover` 与 `randomReview`。`dirty`、清除按钮可见性、字段错误、结果与看板统计都由 `selectPageView` 派生。

- 初始 `fetch` 为 `idle`。`activate` / `refresh` / `retry` 在没有在途请求时进入 `loading`；从 `ready` 刷新时保留旧快照并让刷新按钮忙碌。
- 同一时刻只允许一个请求。`settled` 携带 `requestId`，与当前 `loading.requestId` 不同的结算被丢弃。
- 刷新失败进入 `error`，隐藏搜索面板，但保留 `draft` 与 `applied`；重试成功后按保留的 `applied` 重新计算结果。
- `draft` 是 `SearchDraft`，保存关键词、类型、领域、两个日期字符串与固定的 `scope` / `mode`、`caseSensitive`。`applied` 是 `commitDraft(draft)` 产生的规范 `Query`；`terms`、排序去重后的固定选项、`DateRange | null` 都在这个边界一次算好。
- 非法日期或开始晚于结束返回 `DraftIssue`，不产生 Query。问题不存进页面状态，而是每次由 `commitDraft(state.draft)` 派生。失败的 `submit` 与 `apply-intent` 不改 `applied`，并把 `popover` 设为 `dates`。
- `submit` 替换 `applied` 并关闭弹层。`apply-intent` 先用 `draftWithIntent` 替换被点维度，再提交整份草稿，所以未提交的关键词与其他条件也一起生效。
- `clear-all` 清掉 `draft` 与 `applied` 的关键词、类型、领域和日期，保留各自的 `caseSensitive` 与固定设置，回到看板。
- 空知识库优先于搜索条件；未配置、读取中与读取失败不显示搜索面板。只有类型、领域或日期时也算有查询条件。
- `randomReview` 初始为 `null`。只有 `settled` 成功且 `requestId` 匹配时，才用 `drawRandomReview(snapshot.notes, random)` 重抽；`reduce` 接受可注入的 random，默认 `Math.random`。加载、失败、过期结算、草稿编辑、提交与清空都不改样本。样本不持久化，重新挂载后自然重抽。

## 统计口径

- 关键词按空白分词，每个词必须命中标题、别名或描述。同维度取并集，跨维度与日期取交集。日期过滤先把 `createdAt` 转为本地自然日键，再与含首尾的 `from` / `to` 字符串比较，避免 UTC 与夏令时边界问题。
- 类型与领域分布只包含固定选项中有笔记的项，按篇数降序，同数按固定选项顺序，`ratio` 对最大项归一化。领域按篇去重，一篇的多个领域分别计数。未分类、未标注领域、未知值与 trim 后为空的值不进入分布；搜索命中使用同一套 `knownTypeOf` / `knownDomainsOf` 规则。
- 最近新增按 `createdAt` 降序、id 升序，最多 10 篇。随机回顾排除同样的最新 10 篇后，用 Fisher–Yates 洗牌（可注入随机源）取最多 10 篇，无重复。
- 活动窗口是 84 个本地日期格，周一起始，未来格为空。按月新增是当前自然月与前两个月，`MonthStats.id` 是带年份的 `MonthId`，点击时用 `monthBounds` 得到整月范围。
- 有笔记且非未来的热力格、有笔记的月份条、已知类型与领域行都能产生 `ChartIntent` 并立即提交；无笔记、未来日期与空月份返回无意图，渲染为 disabled 按钮。

## Host 边界

- Remote 调用时 `this.ctx` 会指向调用方上下文，Host 在构造时保存插件自己的上下文 `owner`，从它读取当前配置；否则保存后的目录不会被下一次快照看到。
- 除了 `wiki/` 扫描，配置的根目录必须是绝对路径；`~` 与环境变量不展开。
- `wiki/` 本身及其下条目都不跟随符号链接；配置的根目录按正常目录校验。
- 为解析 frontmatter 只读取每篇文件开头的 64 KiB；正文不进入快照。

热力图的月份标签只显示在窗口内开始的月份，窗口首月的残角不贴标签，避免与相邻月份重叠。

## 文件地址

点击结果或看板标题时，Client 按 `sessionFileAddress` 的规则拼出 `dsh-resource://file/session/<sessionId>/<绝对路径>`，交给当前 `ctx.sidebarRight.openResource`。Host 的文件读取本来就允许工作区外的路径，插件不自行渲染 Markdown，也不依赖 `active-markdown`。

## 布局、字号与浮层

搜索面板固定在顶部，内容区滚动；内容宽度上限 980px 并居中。`.kb-page` 占满高度并使用 `--dsh-composer-height` 预留底部，根节点的 `data-conversation-composer-overlay` 让 DSH 使用 overlay 的会话布局。`.kb-dash` 是 size container，`.kb-dash` 的 container query 在窄宽度把并排模块改为单列，再窄时把活动区上下叠放。

看板字号由 DSH 的 `--dsh-content-font-size` 派生，默认 14px 时与定稿线稿一致，最小设置下有下限；等宽标签用 `--ds-font-family-code`。详情浮层经 `useDocumentPortal()` 渲染到 document body，不 import `react-dom`。`.kb-portal` 根重新声明 `--kb-*` 变量、颜色与字体，字号继续使用同一组变量；行高不写死像素。浮层在离开、失焦、滚动、窗口大小变化与 Escape 时关闭，并按视口测量结果钳制位置。

## 验证

```sh
cd knowledge-base/kb-kanban
pnpm test
pnpm typecheck
pnpm build
```

`pnpm test` 覆盖 frontmatter、扫描状态、本地日期与夏令时边界、草稿规范化、图表意图、搜索、排序、看板统计、随机回顾、页面 reducer、文件地址与样式约束。Web 端验收按 [会话视图迭代需求](../../docs/kb-kanban-session-view-requirements.md) 与 `docs/DEVELOPMENT.md` 的 Web 自主测试流程进行；安装到 Web profile 后用控制台打印的 `dsh web: <URL>?token=<token>` 访问。
