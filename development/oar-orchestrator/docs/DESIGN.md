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
| `src/engine.ts` | 状态机：起新句柄、续接、串行队列、每树锁、结算、通知、出错/重启回落 |
| `src/tools.ts` | 五个模型可见工具的 schema / 渲染 / execute |
| `src/mount.ts` | 按树挂载控制工具：根 `agent/created`、本地子代理 `subagent/start`、`step/end`、idle |
| `src/index.ts` | Host 插件入口：Config（volatile）、探测刷新、启停工具、生命周期 |
| `src/remote.ts` | 设置页使用的 `oarRuntime` Remote：`status` / `refresh` |
| `client/` | 浏览器半体：`settings.section` 页面；读取 configForms、显示探测结果 |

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

## 测试

- `test/outcome.test.ts`：纯映射、折叠、名字、容量和策略。
- `test/plugin-integration.test.ts`：真实 DSH 组合（AgentLoop + SubagentRuntime + JSONL + storageDomain）下的门关基线、首次发布、send/list/settle。
- `test/safepoint.test.ts`：步骤捕获与 `step/end` 安全点、同批本地调用不破坏、通知、steer 与空闲 resume。
- `test/ptc.test.ts`：真实 PTC root（fake PtcRuntime）下 `getAll` 只有 `run_code`、控制工具作为 `tools.*` 绑定下一步可用。
- `test/settings.test.ts`：启用开关与探测状态对启动工具的影响。

- `test/real-cli.test.ts`：默认跳过。设 `OAR_REAL_CLI=1` 后，用真实 OAR 与真实 Codex / Claude Code CLI 各跑一遍启动、完成通知、`send_message` 续接同一原生会话。

按主笔记的测试分层，真实 Codex/Claude 的 CLI 验收是人工/显式层；默认 `pnpm test` 不调用真实模型或 CLI。

2026-12-18 维护者 Desktop 实测（创造模式，`agentPreset: cordis`）：Codex 启动、完成通知、`send_message` 续接同一原生会话完成第二轮；Claude Code 启动 → `interrupt_agent` → `send_message` 续接同一原生会话返回评审。四条结算通知均 `delivered`，原生会话 ID 与 OAR 记录一致。实测中 Codex 的 `turn_ended` 不带逐输入 ID，对应输入按设计记为 `unknown`（不重试）；Claude 的 prompt 记为 `consumed`，运行中 steer 无证据记 `unknown`。

## 已知限制（与主笔记一致）

- 单 Host / 单 profile；不跨 DSH 退出继续执行；无 DSH Session 身份。
- PTC 同一程序内首次启动后，控制工具下一步才可用。
- `rootSessionId` 在 `clear` / `compact` 下是否变化未核实；依赖 DSH 的 `step/end`、`subagent/start` 时序，升级必须重跑组合测试。
- engaged 树里自定义 preset 的 `tools.restrict` 不会隐藏插件写在 agent 作用域的控制工具。
- 与官方 bundle 共存时模型可能选到官方一次性工具；靠名字、描述、自有 guidance 与指南区分。

## 开发命令

```sh
pnpm --filter @westwall/dsh-oar-orchestrator test
pnpm --filter @westwall/dsh-oar-orchestrator typecheck
pnpm --filter @westwall/dsh-oar-orchestrator build
```

`lib/` 与 `client.js` 都入库。构建后运行仓库级 `pnpm aggregate`（已生成）与 `pnpm -r build && pnpm -r typecheck && pnpm -r test`。
