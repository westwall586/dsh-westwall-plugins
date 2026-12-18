# OAR 外部子代理 使用手册

> **状态：草稿。** 尚未发布到 npm；推荐用本地目录 `link:` 安装试用。

DSH 的内置子代理很强，但外部编程智能体通常只能「委派一次、等一个答案」。这个插件用 OAR（`@botiverse/oar`）驱动你本机已经安装、已经登录的 **Codex** 或 **Claude Code**，把每一轮对话放在对方原生的会话里，让 DSH 主 Agent 可以像用内置子代理一样**启动、续接、列举、中断**它们，并在结束时收到完成通知。外部子代理保持自己的原生 prompt、工具、skills、MCP、模型和权限，对话过程留在外部。

外部子代理在界面里也能看到。成功启动后，会话面板会出现「外部子代理」区，启动工具的回执卡有「查看会话」，右侧栏只读标签按轮次显示请求、回复、推理和工具调用。轮次可以折叠，展开后能读发送的消息、思考过程和 Markdown 回复；查看器还能把恢复原生会话的命令填进 DSH 终端或复制出来。

## 快速开始

1. 确认本机 DSH 的版本满足本插件清单的 `engines.dsh`（`dsh --version` 查看），并已装好、登录了 Codex 或 Claude Code（至少一个）。在终端里能正常运行 `codex --version` / `claude --version` 即可。
2. 在 DSH 所在机器上安装插件（在仓库根执行；路径按你的实际检出替换）：

   ```sh
   dsh plugin --profile <profile> add link:/绝对路径/development/oar-orchestrator
   ```

3. 重启该 profile，打开侧栏「插件」页，确认出现「OAR 外部子代理」且已启用。
4. 打开「设置」→「OAR 外部子代理」，确认对应运行时显示「可用」；按需打开或关闭某个 runtime，保存设置。
5. 新建会话，让主 Agent 启动一个外部子代理，例如说「用 OAR 起一个 Codex 子代理，帮我看看这个仓库的测试为什么失败」。
6. 首次成功启动后，从**下一步**起主 Agent 的工具里出现 `send_message`、`list_agents`、`interrupt_agent`；直接和它说「继续让 codex-1 修一下」「列出所有子代理」或「停掉 claude-1」即可。

## 配置

安装插件时会随依赖一起安装 `@botiverse/oar`（固定在 0.155.1），不需要单独安装 OAR。

在「设置」→「OAR 外部子代理」里配置，保存后立即生效，不会重启宿主，也不会中断正在运行的外部子代理。

| 配置项 | 说明 |
|---|---|
| Codex 启用 | 本机探测到可用 Codex 且此项打开时，注册 `subagent_oar_codex`。默认开。 |
| Codex 权限档 | 默认 `inherit`：不覆盖本机 Codex 的审批与沙箱配置；可选 `read-only`、`workspace-write`、`danger-full-access`，由 OAR 明确指定沙箱。 |
| Claude Code 启用 | 本机探测到可用 Claude Code 且此项打开时，注册 `subagent_oar_claude_code`。默认开。 |
| Claude Code 权限档 | 默认 `dontAsk`：未预先授权的请求一律拒绝。可选 `default`、`acceptEdits`、`plan`。 |

- OAR 会话的默认是 YOLO（跳过审批、关闭沙箱），本插件不会什么都不传就打开会话；保存的权限档在创建时快照，之后每次续接原样重传。
- 权限快照存在插件记录里；**之后改设置只影响新建的外部子代理**，已有句柄保持创建时的档位。
- 「刷新探测」会重新检查两个 runtime 的可执行文件与版本；探测不需要账号登录。
- 外部子代理没有 DSH Session：不进 Session 列表 / 日志 / Agent Teams / workflow / 子会话 UI，不能被 DSH Session ID 寻址；它们通过插件的「外部子代理」区与只读查看器呈现。

## 日常使用

### 会话面板、回执卡与只读查看器

- 会话面板（header 的「会话面板」开关）多出「外部子代理」区。运行中的行显示计时，面板收起时 header 显示运行数量和图标；每一行带 Codex / Claude Code 图标和状态点。
- 点一行打开的右侧栏标签是只读查看器，标题为 `Codex · codex-sleeper` 这样的运行时与名字。标签不提供输入框，不会改写或续接外部会话。
- 正文按轮次折叠：最新一轮默认展开，历史轮只显示序号、状态和输入摘要，整行可点。展开后，每条输入先显示为独立的「发送的消息」纯文本块，过长的消息先收起约四行并可展开全文；后续每个助手回合按原顺序显示运行时标签、思考过程、回复、工具调用的输入与结果、重试与错误等通知，以及回合结局。轮次和工具状态在子代理运行时自动更新，不需要手动刷新或重开标签。
- 回复按 Markdown 排版，标题、列表、粗体、代码块、引用、表格与链接都按层级显示。思考过程默认只在最新一轮运行且还没有回答正文时展开并显示「思考中」；回答正文出现或本轮结束后自动收起，手动开关过则保留你的选择。
- 回复的 Markdown 由打包进 `client.js` 的 markdown-it 渲染，不需要额外安装运行期依赖；原始 HTML 不会被当作标记执行，链接只保留 http / https / mailto 并在新标签页打开，Markdown 图片不会自动加载。
- 对话里 `subagent_oar_codex` / `subagent_oar_claude_code` 的回执卡显示品牌图标、任务描述、子代理名字和「查看会话」。它在 DSH 默认折叠的步骤里，展开该步骤即可看到。
- 刷新页面后内容标签会关闭；从会话面板的「外部子代理」区再点一次，已保存的步骤会从 OAR 记录重放。
- 查看记录只覆盖启用这个界面之后、由本插件启动或续接的轮次。更早的句柄没有步骤记录，查看器会显示元数据和最近一次结果，仍可使用下面的 CLI 入口。原生会话文件不会被解析。

### 在原生 CLI 中查看或继续

查看器顶部有「原生 CLI」区，给出在句柄原来工作目录下恢复原生会话的命令。命令只占一行，过长时做视觉省略；完整命令保留在悬停提示和复制结果里：

```sh
claude --resume <session-id>    # Claude Code
codex resume <session-id>       # Codex
```

- 「复制」按钮把完整的 `cd … && …` 命令放进剪贴板，成功后短暂显示「已复制」。读屏标签是「复制完整命令」，成功后变为「已复制完整命令」，并播报成功。
- 第一行的「打开」按钮会在右侧栏新建一个用户终端并填入这条命令，**不会按 Enter**。它会等 shell 进入可编辑提示符并短暂静默后再写，避免提示符还没就绪时命令出现两遍。若等不到可编辑标记，就退回“看到可见输出后静默一段时间”。悬停提示与读屏标签为「在终端打开」，打开中变为「正在打开…」。确认无误后自己按下即可进入原生 CLI。
- 命令按 POSIX shell 的引用规则生成，在 macOS 验证过；Windows 下的打开方式尚未验证。
- 子代理运行中时终端按钮不可用，说明行会提示结束后可在终端打开；复制仍然可用。等本轮结束或先中断它，避免两个进程同时占用同一个原生会话。原生 CLI 还开着时，DSH 的 `send_message` 可能返回 native session in use。
- 说明、复制失败和终端打开错误共用一条状态行；运行中显示禁用原因。
- 原生 CLI 的输入、工具和权限由它自己管理，不经过 DSH，也不会出现在查看器里；之后用 `send_message` 续接时会回到同一个原生会话。

### 启动与续接

- 主 Agent 使用 `subagent_oar_codex` / `subagent_oar_claude_code` 启动，参数只有 `description`、`prompt` 和可选的 `name`；默认名字是 `codex-1` / `claude-1` 这样的 runtime 前缀。
- 启动调用在 OAR 会话打开、首条输入被接受之后才返回名字。启动失败不会留下幽灵名字。
- 子代理在运行中，可以用 `send_message` 给它 **steer**；运行中无法接受 steer 时返回「忙」，不会排队。空闲（或上次被中断）后，`send_message` 会用保存的原生会话 ID 恢复会话并开始新一轮。
- 完成、失败或中断后，主 Agent 会收到与内置子代理同款的 `Background subagent <名字> ...` 通知，带收尾文本；同一个完成事件可能重发（at-least-once），以同一块记录去重。

### 查看与中断

- `list_agents` 递归列出整棵子树：本地子代理（含根 `lead`、既有状态与诊断行）与外部子代理，并给出合并后的容量计数。
- `interrupt_agent` 对本地子代理走内置中断；对**外部**子代理只中断当前轮，保留可续接的原生会话，不会永久结束它。
- 只有创建者或它的祖先可以中断外部子代理。`wait_agent` 保持 DSH 原生行为，只等调用者自己的 inbox。

### 与内置工具的关系

- 首次成功启动外部子代理之前，本插件**不替换**任何控制工具；纯本地的会话树完全使用 DSH 原生工具。
- 一旦该树有已发布的外部子代理，整棵树（含之后创建的本地子代理）从下一步起使用插件提供的 `send_message` / `list_agents` / `interrupt_agent`；本地目标仍然转给 DSH 的 `ctx.subagents` 服务，行为、授权、容量与错误码保持原生语义。
- 启动工具始终是全局工具；可以和官方的 Codex / Claude Code 子智能体 bundle 同时安装。官方的一次性 `subagent_codex` 与本插件的可续接 `subagent_oar_codex` 名字不同、共存；官方的一次性运行不会出现在本插件的 `list_agents` 里，也不能被本插件续接。
- 工具定义在每个模型步骤开始时捕获，所以首次启动外部子代理后，**下一步**才看得到三个控制工具；在 PTC 的同一段程序里启动后，要等下一次模型调用才能用控制工具——这不是失败。

## 故障排查

| 现象 | 先查 |
|---|---|
| 设置页里某个 runtime 显示「未找到」 | 在运行 DSH 的同一环境执行 `codex --version` / `claude --version`；若 DSH 从图形界面启动，PATH 可能和终端不同。 |
| 设置页显示「可用」，但没有出现启动工具 | 对应 runtime 的开关是否打开；改完设置等探测完成；工具按模型步骤生效，开新一步或新会话再看。 |
| 启动返回「capacity is full」 | 共享的 `maxActiveSubagents` 被本地与外部子代理占满；等待正在跑的结算，或减少同时启动数。 |
| 新启动后第一步看不到 `interrupt_agent` | 这是正常的按步捕获：控制工具在启动成功后的**下一步**才出现。 |
| 启动时提示 native session 丢失或被占用 | 原生会话可能被归档、删除，或被 Codex/Claude 原生客户端等其它进程占用；先在原生端处理，再重试。 |
| 外部子代理停在「inactive」但任务好像没做完 | `inactive` 只表示当前没有活动轮次，不代表任务成功；看最近一次完成通知的收尾文本与诊断。 |
| Claude Code 长时间停在思考、迟迟不给收尾 | 可能是外部模型触及输出上限或请求本身很慢，不是插件状态错误。用 `interrupt_agent` 停下，再用 `send_message` 在同一原生会话里要求它以更短的输出续接；必要时在 Claude Code 原生端换模型。 |
| 查看器里没有「外部子代理」区或一行也没有 | 只有已成功发布的外部子代理才会出现；先在会话里启动一个，再打开「会话面板」。切换视图（例如轨迹）时面板不可用。 |
| 查看器显示「还没有可以显示的步骤记录」 | 这个句柄在启用查看器之前就已存在，旧步骤没有记录。继续一轮后新步骤会出现；旧步骤可在原生 CLI 查看。 |
| 查看器里的「打开」终端按钮是灰的 | 子代理正在运行。等本轮结束或先中断它。 |
| 终端里出现了命令但没有执行 | 这是有意的。命令只被填入 shell，按 Enter 才会启动原生 CLI。 |
| 想看内部保存了什么 | 句柄在 `subagent_external` 域，只含映射、名字、路径、权限快照、状态与结果摘要。查看器的事件记录在 DSH home 的 `state/oar-orchestrator/transcripts/<handle-id>.jsonl`，每个句柄一个文件，只保存在本机。 |
| 同一份数据被两个 Host 打开 | 不支持：本插件按单 Host / 单 profile 设计，持久化和外部会话不会被多进程协调；只启动一个使用该 DSH home 的 Host。 |

## 卸载与清理

1. 在插件页禁用，或执行 `dsh plugin --profile <profile> remove @westwall/dsh-oar-orchestrator`，然后重启 profile。
2. 停用时会中断运行中的外部轮次并标记为 `interrupted`；已保存的记录不会自动删除。
3. 需要彻底清掉插件数据时，可在卸载后删除 DSH home 下 `storageDomain` 的 `subagent_external` 单元（具体位置取决于宿主使用的存储后端；这是可选的彻底清理）。查看器记录单独存放在 `state/oar-orchestrator/transcripts/`，可以只删某个句柄的 jsonl 来清掉它的步骤；不会删除任何原生会话。
4. 外部 Codex / Claude Code 的原生会话与凭据不在插件里；不想保留它们时，用各自的原生客户端清理。

## 相关链接

- 作者主页 [github.com/westwall586](https://github.com/westwall586)
- 插件仓库 [dsh-westwall-plugins](https://github.com/westwall586/dsh-westwall-plugins)
- 维护者文档 [docs/DESIGN.md](docs/DESIGN.md)

### 更多插件

```sh
dsh plugin --profile <profile> add \
  "git+https://github.com/westwall586/dsh-westwall-plugins.git#<commit>&path:/development/oar-orchestrator"
```

### 许可

Apache-2.0，见仓库根 `LICENSE`。
