# 设计：oar-orchestrator

面向维护者。用户使用说明见 [../README.md](../README.md)。

## 定位

本包是 `development/`（ADE，Agentic development environment）分类的首个插件，DSH 插件 id `oar-orchestrator`，包 `@westwall/dsh-oar-orchestrator`。它把本机 Codex / Claude Code 接成可续接的外部子代理，让 DSH 主 Agent 成为 Leader：不修改 DSH 内核，也不把外部子代理伪装成 DSH Session。

方案的冻结版本是笔记《用 OAR 做可续接外部子智能体：方案主笔记》中的 PD2-H 与 PD6′：

- **PD2-H**：只有子代理树里存在已发布的外部 handle 时，才在该树在线 Agent 的 agent 作用域安装三个与内置同名的控制工具；纯本地树保持原生工具面。
- **PD6′**：启动工具使用 `subagent_oar_codex` / `subagent_oar_claude_code`，与官方一次性工具共存；控制工具名不变。

## 模块

| 文件 | 责任 |
|---|---|
| `src/types.ts` | 共享领域类型：ExternalRecord、Phase、InputRecord、PolicySnapshot |
| `src/errors.ts` | 稳定的 `OarSubagentError` 与 `SUBAGENT_*` 错误码 |
| `src/state.ts` | 纯函数：名字规则、默认名、路径、engaged 判定、容量计数、策略构造 |
| `src/outcome.ts` | OAR 结果 → DSH stopReason 映射、通知摘要、诊断截断 |
| `src/store.ts` | `storageDomain` 域 `subagent_external` v1（per-record，zod） |
| `src/oar/types.ts` | OarPort / OarSession 窄接口（可替换测试替身） |
| `src/oar/oar-port.ts` | 真实 OAR 适配：安装探测、open/resume、事件折叠、env 清洗、SessionOptions 快照重放 |
| `src/transcript.ts` | 每句柄的 OAR 原始记录日志（JSONL，分段）；加载、追加、实时订阅 |
| `src/engine.ts` | 状态机：起新句柄、续接、串行队列、每树锁、结算、通知、出错/重启回落 |
| `src/tools.ts` | 五个模型可见工具的 schema / 渲染 / execute |
| `src/mount.ts` | 按树挂载控制工具：根 `agent/created`、本地子代理 `subagent/start`、`step/end`、idle |
| `src/index.ts` | Host 插件入口：Config（volatile）、探测刷新、启停工具、生命周期 |
| `src/remote.ts` | `oarRuntime` Remote：`status` / `refresh`，以及 `watchTree` / `watchTranscript` 两条实时流 |
| `client/src/live.ts` | 客户端句柄列表与 transcript 的 live store；按需开关 Remote 流 |
| `client/src/visibility.tsx` | 会话面板的「外部子代理」activity、条目图标、启动工具回执卡、查看器注册 |
| `client/src/viewer.tsx` | 右侧栏只读查看器：可折叠轮次、发送消息、Markdown 回复、受控推理与工具折叠、CLI 入口与反馈 |
| `client/src/rounds.ts` | 纯函数：轮次分组、状态与摘录、答案检测、推理默认展开和手动覆盖规则 |
| `client/src/markdown.ts` | markdown-it 安全渲染：禁用 HTML、仅放行 http/https/mailto 链接、外链新标签 |
| `client/src/styles.css` | 查看器、设置与入口样式；查看器使用宿主主题令牌并保留 fallback |
| `client/src/presentation.ts` | 状态、时间、标签与恢复命令的纯函数 |
| `client/src/terminal-open.ts` | 新建右侧栏终端，等可写后仅写入恢复命令，不按 Enter |
| `client/src/brand.tsx` | OAR 运行时品牌图标的主题适配 |
| `client/` 其余部分 | 浏览器半体入口与 `settings.section` 页面；读取 configForms、显示探测结果 |

## 关键机制

- **启动**：在每树锁内预留名字、检查 `capacityOf(creator).running + 本树 active`，落库 `starting`；`ctx.workingDirectory.ensure` 取创建时有效目录；`OarPort.open`；首条输入被 OAR 接受后才写 `publishedAt` 并返回名字。启动失败把记录标成 `abandoned`（名字从未发布）。
- **续接**：空闲/中断的句柄用保存的 `nativeSessionId` + 创建时的 cwd 与权限快照 `open`；运行中用 OAR `steer`，没有 steer 能力明确报忙，不排队。
- **安全点**：DSH 在每个模型步骤开头捕获工具定义。插件只在 `agent/created`（根）、`subagent/start`（本地子代理，manager 已 `resident.set` 后、首条 prompt 前）、`session/event` 的 `step/end`、idle 上同步挂载。`agent/created` 对 delegated child 只做一次 best-effort（此时 `rootOf` 会因尚未 `resident.set` 而抛错，异常被吞掉），真正的挂载保证是 `subagent/start`。`session/event` 回调的 Promise 不被 await，注册必须同步完成。
- **按树**：engaged 以持久记录 `publishedAt != null 且 phase != abandoned` 判定，跨重启稳定；`subagent/start` 让冷恢复的深层成员也覆盖。preset 切换不重挂；preset 的 `tools.restrict` 不隐藏 agent 作用域的自有注册（已写入已知限制）。
- **通知**：每个 activation 结算发一条 `subagent-settled` 用户消息（复用 DSH 的 `boundContextSummary` 摘要与同款文案）。父在线时 followup/steer；不在线留 pending，父重新打开时 `inject()` 补发。`session/event` 观察到这条 `user/message` 后才把 notice 标为 delivered（at-least-once，可能重发）。外部子代理的 senderSessionId 用插件 handleId（不是 DSH Session）。
- **重启**：插件加载把 `starting`（未发布）标 `abandoned`，把已发布的 `running` 标 `interrupted` 并写 `aborted` + 诊断的 pending notice；不自动重放；未终结输入标 `unknown`。
- **容量**：沿用内置 `maxActiveSubagents`；`list_agents` 的 `running` 合并原生 capacity 与本树插件 active，`limit` 取原生；内置看不到外部运行，首版仍可能超过上限。
- **权限**：Codex 默认 `nativePermissions: 'inherit'`；Claude 默认 `launchArgs: ['--permission-mode','dontAsk']`；不落回 OAR 的 YOLO 默认。环境用 DSH `scrubbedParentEnv` 转为 OAR env overlay（`null` 删除），每次 open/resume 重传。
- **输出**：OAR `text_delta` 按 `messageId` 折叠；Codex 取最后一个非空 `final_answer`，其次 `partial_answer`，其次无 phase，排除 commentary；Claude 取最后一个非空消息。
- **持久化**：`subagent_external` 域 v1，per-record，zod 严格校验；只存映射、名字、cwd、权限快照、状态和最后结果，不存原生 transcript。

## 可视化与实时查看

- **录制**：每次 `OarPort.open`（新启动，或 `send_message` 的空闲续接）都分配新的 segment UUID。OAR 适配器在 `rawEvents(onRecord, { sessionId, afterSeq: -1 })` 上接收该次打开的全部原始记录；记录按 `{ segment, record }` 逐行追加到一个句柄一个文件，位置是 `dshPath('state', 'oar-orchestrator', 'transcripts')/<handleId>.jsonl`。目录 0700、文件 0600。OAR 在 resume 时让 `seq` 从 0 重新开始，因此 segment 也作为 `reduceSessionView` 的 `streamId`，不同打开的序号域互不冲突。旧句柄没有这个日志。
- **实时**：`oarRuntime.watchTranscript(handleId)` 先返回日志快照，再推送 `records` 和 `handle` 事件。日志追加用每句柄 Promise 链串行，订阅和快照在同一个队列任务里完成，避免漏事件或重复；推送依靠 OAR 的实时记录和 `engine.onChanged`，不是轮询。`watchTree(sessionId)` 在句柄状态变化时推送去重后的句柄摘要，`recordsForView` 对根会话给出整棵树的句柄，对创建过外部句柄的本地子会话给出该树的句柄。
- **折叠**：客户端直接引入浏览器安全的 `@botiverse/oar/observe`（`initialSessionView` + `reduceSessionView`），按 segment 重放原始记录，再按 DSH 的 `client.js` 构建；不在 Host 侧另做一份 UI DTO。文本流用 40ms 的合并通知，避免每个 token 一次重绘。
- **入口**：客户端注册 `sessionPanelActivities` 的 `oar-external-subagents`（order 210，原生 Subagents 是 200）。条目状态映射为 DSH 的 activity status；自定义 `conversation.session.panel.activity.item.status` 画运行时 logo 和小状态点，`conversation.session.panel.activity.icon` 画 header island 图标。两个启动工具注册 `tool.call.toolview`，在回执卡上读结果 `meta.name`（没有时读文本）找句柄并提供「查看会话」。点击任一入口用 `sidebarRight.openContent('oar-external-viewer', { handleId, sessionId, label }, { key: handleId })` 打开或聚焦标签。
- **只读查看器**：`sidebarRightTabs` 注册页类型 `oar-external-viewer`；`sidebar.right.pane.tab` 与 `.title` 用同一个定义 id 注册。标签按 sessionId 的浏览器级布局保留，内容标签刷新后关闭。正文没有输入框；不通过它发送消息或改写记录。
- **轮次折叠**：`groupRounds` 让每条 `input` 开启新一轮，之后的 turn / activity / notice 依次归入当前轮；开头的非 input 消息单独成轮。轮次从 1 顺序编号，用 input 或首条消息的 id 生成稳定轮次 id。最新一轮默认展开、历史轮默认收起，收起时整行是带 `aria-expanded` 的 `<button>`。展开/收起是查看器挂载期间的内存覆盖（按轮次 id），不写入持久化状态；新轮到达时，没有手动覆盖的轮次回到默认（新的最新轮展开，其余收起），有覆盖的轮次保持选择。轮次头状态取该轮最后一个 turn 的结局（completed → done、aborted → canceled、failed → failed），或最新轮仍在运行且无结局时的 running，其余不显示状态。
- **发送的消息与回复**：展开轮里的 input 渲染成独立的「发送的消息」块，标签旁显示 `发给 <runtimeLabel>` 和未 accepted 的输入状态；内容是纯文本、保留空白，超过门槛（字符数或行数）时用 CSS line-clamp 收起到约四行并可展开/收起全文。每个 turn 显示运行时 BrandMark、runtime 标签与「回复」，随后按原顺序渲染 section 与 part，保留 section 的 agentPath 标签；同一轮可有多个 turn，activity 与 notice 也原样保留。
- **受控推理**：推理 part 改为按钮加正文的受控 disclosure，头部显示「思考过程」、字符数、已收起/已展开，运行中展开时显示脉冲点与「思考中」。默认只在最新一轮、句柄运行，且该轮最后一个 turn 和 turn 之外的 activity 都没有非空回答文本时展开；当前 turn 的回答文本或结局出现后自动收起。用户点过对应 part 后，挂载期间以内存覆盖为准（key 含轮次 id、消息索引、section 索引与 part 索引）。正文仍是等宽的 `<pre>` 文本。
- **Markdown**：文本 part 通过 memo 组件调用 `markdownToHtml` 并写入 `dangerouslySetInnerHTML`。`markdown-it@14.1.0` 与 `@types/markdown-it` 是 devDependency，由 `tools/build-client.mjs` 的 esbuild 打进 `client.js`，不是运行期依赖。实例使用 `html:false`、`linkify:true`、`typographer:false` 并关闭 image 规则，覆盖 `validateLink` 只放行 http/https/mailto，并为生成的链接加 `target="_blank" rel="noopener noreferrer"`，因此回复里的远程图片不会自动发起请求。样式限定在 `.doar-md` 下，覆盖标题、段落、列表、粗体、行内 code、code block、引用、表格、链接与 hr；查看器使用 `--dsw-alias-*` 主题令牌与 fallback，进出场动画尊重 `prefers-reduced-motion`。
- **命令区**：第一行是带终端图标的「原生 CLI」标签与独立的「打开」按钮（`title` 为「在终端打开」，`aria-label` 默认「在终端打开」、打开中「正在打开…」，运行中或打开中禁用；命令区窄于 560px 时只留图标）；第二行是单行省略的命令（`title={command}`）与行尾「复制」按钮（`aria-label` 默认「复制完整命令」、成功时「已复制完整命令」，成功后约 1.5 秒显示「已复制」并由隐藏的 `role=status` 区域播报，定时器在卸载时清理）。复制始终使用完整命令字符串。说明、复制失败和终端错误共用一条 `role=status` 的 note：默认为「在右侧栏终端填入命令，不按 Enter。」，运行中为「运行中，结束后可在终端打开。」。`openTerminalWithCommand` 仍只把命令填进右侧栏终端，不按 Enter。
- **原生 CLI**：`resumeCommandFor` 用句柄保存的 cwd 与 nativeSessionId 生成 `cd … && claude --resume …` / `cd … && codex resume …`。命令的 `cd` 必要，因为两个 CLI 都按目录索引会话，而句柄的 cwd 可能和当前 DSH 会话不同。终端入口调用 `sidebarRight.openTabIn(sessionId, 'terminal')`（没有时退回 `openTab`），从 `openTabs` 找到新标签，经 `webTerminals.view(...)` 等 `writable && connected`。DSH 的 `writable` 早于新 shell 画出提示符；立即写会让 tty 回声和 zsh 重绘各出现一次命令。等 `state.render` 出现可见文本后，优先等 zsh 打开 bracketed-paste 的 `\x1b[?2004h` 标记再静默 80ms，再调用 `view.write(command)`；拿不到该标记时退回可见输出后静默 400ms。跨帧保留标记尾部，断线或再次进入非 connected 时清空已见状态。只写一次，不写回车；20 秒内等不到就提示超时。复制走 `navigator.clipboard`。
- **数据范围**：日志只保存 OAR 说过的原始记录，可能包含工具输入输出和可读推理。它只在 DSH home 的本地文件里，不进 `subagent_external` 存储，不发给模型；用户可删除单个句柄的 jsonl。没有自动 TTL。

## 测试

- `test/outcome.test.ts`：纯映射、折叠、名字、容量和策略。
- `test/plugin-integration.test.ts`：真实 DSH 组合（AgentLoop + SubagentRuntime + JSONL + storageDomain）下的门关基线、首次发布、send/list/settle。
- `test/safepoint.test.ts`：步骤捕获与 `step/end` 安全点、同批本地调用不破坏、通知、steer 与空闲 resume。
- `test/ptc.test.ts`：真实 PTC root（fake PtcRuntime）下 `getAll` 只有 `run_code`、控制工具作为 `tools.*` 绑定下一步可用。
- `test/settings.test.ts`：启用开关与探测状态对启动工具的影响。
- `test/transcript.test.ts`：日志分段持久化/重载、快照后实时追加、`watchTree` 的运行→完成、`watchTranscript` 的续接新 segment。
- `test/presentation.test.ts`：恢复命令、状态/时间映射、构建后的客户端带有各个入口与流方法。
- `test/rounds.test.ts`：轮次分组与编号、摘录、轮次状态、回答与结局检测、推理默认展开、手动覆盖语义与长输入门槛。
- `test/markdown.test.ts`：标题/列表/粗体/行内 code、原始 HTML 转义、危险链不发锚点、安全链接的 `target`/`rel`、裸链接与段落。

- `test/real-cli.test.ts`：默认跳过。设 `OAR_REAL_CLI=1` 后，用真实 OAR 与真实 Codex / Claude Code CLI 各跑一遍启动、完成通知、`send_message` 续接同一原生会话。

按主笔记的测试分层，真实 Codex/Claude 的 CLI 验收是人工/显式层；默认 `pnpm test` 不调用真实模型或 CLI。

2026-12-18 维护者 Desktop 实测（创造模式，`agentPreset: cordis`）：Codex 启动、完成通知、`send_message` 续接同一原生会话完成第二轮；Claude Code 启动 → `interrupt_agent` → `send_message` 续接同一原生会话返回评审。四条结算通知均 `delivered`，原生会话 ID 与 OAR 记录一致。实测中 Codex 的 `turn_ended` 不带逐输入 ID，对应输入按设计记为 `unknown`（不重试）；Claude 的 prompt 记为 `consumed`，运行中 steer 无证据记 `unknown`。

## 已知限制（与主笔记一致）

- 单 Host / 单 profile；不跨 DSH 退出继续执行；无 DSH Session 身份。
- PTC 同一程序内首次启动后，控制工具下一步才可用。
- `rootSessionId` 在 `clear` / `compact` 下是否变化未核实；依赖 DSH 的 `step/end`、`subagent/start` 时序，升级必须重跑组合测试。
- engaged 树里自定义 preset 的 `tools.restrict` 不会隐藏插件写在 agent 作用域的控制工具。
- 与官方 bundle 共存时模型可能选到官方一次性工具；靠名字、描述、自有 guidance 与指南区分。
- 查看器只显示启用后由本插件启动或续接的 OAR 轮次；没有解析 Codex/Claude 的原生会话文件，所以更早的句柄只显示元数据与最近结果。原生 CLI 中的新活动也不会出现在查看器里。
- 查看器每次订阅会把该句柄的全部记录交给 SessionView 重放；很长的句柄可能初始加载较慢。Remote 流断开时查看器显示错误，重新打开标签会重新订阅。
- 只有根会话和创建过外部句柄的本地子会话能列出该树的句柄；没有句柄的中间本地子会话看不到外部子代理区。
- 恢复命令按 POSIX shell 引用规则生成；尚未在 Windows 上验证。

## 开发命令

```sh
pnpm --filter @westwall/dsh-oar-orchestrator test
pnpm --filter @westwall/dsh-oar-orchestrator typecheck
pnpm --filter @westwall/dsh-oar-orchestrator build
```

`lib/` 与 `client.js` 都入库。构建后运行仓库级 `pnpm aggregate`（已生成）与 `pnpm -r build && pnpm -r typecheck && pnpm -r test`。
