# Active Markdown P2 技术方案：批注（P2a）

> 状态：设计定稿（2026-11-17），已实现。2026-12-14 反馈投递从文件附件改为 Markdown 引用，见第 6 节。定位见 [POSITIONING.md](POSITIONING.md)，阶段见 [ROADMAP.md](ROADMAP.md)，地基见 [P0-TECH.md](P0-TECH.md)，翻译见 [P1-TECH.md](P1-TECH.md)。
>
> 本文只覆盖 P2a 批注。P2 原计划把「批注 + 变化」放在一个迭代；现在拆成两段：P2a 做选区批注、组件批注、反馈投递、草稿持久化与发送后清空；P2b 再做块级更新标记（不做「只看变化」）。本文不实现 diff；更新标记改读 DSH 的按轮变更记录，见 [P2b-CHANGES-TECH.md](P2b-CHANGES-TECH.md)。
>
> 本轮明确不做标签、不做译文批注、不做 AskUserQuestion、不做编辑、不写 DSH 源码。

## 1. 目标与非目标

**目标**

- 在原文上选中任意文字，右键「批注」，写意见；同一条选区可以跨行、跨段落、跨标题、跨列表与引用。
- 对表格、代码块以及后续富组件做整块批注；一类组件一个统一外壳，不为每个组件重写批注入口。
- 批注草稿在刷新页面、重启 DSH 后仍在；不把未发送的批注永久留在磁盘上。
- 反馈以 Markdown 引用加入输入框，由用户确认后发送；发送成功后自动清空对应文档的批注。
- 两个文档的批注可以同时进入输入框，也可以只发其中一个；清理必须逐文档正确，不能串。

**非目标**

- 标签、优先级、审阅状态机。
- 译文上的批注。译文是视图，不是第二份真源。
- AskUserQuestion 或任何「组件问用户、答案回传 Agent」的能力。
- 源码编辑、保存、版本守卫。
- P2b 的块级 diff 与更新标记。
- 富组件本身（Callout、Mermaid、Markmap）；本轮只预留组件外壳。

**一句话分工**：正文选区与组件外壳在 Client；批注草稿在 Host；发送判定与逐文档提交由 session 级 committer 负责，不挂在某个文档 tab 上。

## 2. 本轮定下的结论

| 项 | 结论 |
|---|---|
| 文本批注 | 任意非空选区；同一行、跨行、跨文本块都可以 |
| 右键触发 | 只有非空选区才打开我们的菜单；没有选区走浏览器原生菜单 |
| 原文菜单 | `批注`、`复制` |
| 译文菜单 | `查看原文`、`复制`；不允许批注 |
| 组件批注 | 表格、代码块、后续非文本块；从组件右上角进入，不走右键 |
| 标签 | 不做。每条批注只有一个 `body`，没有 tag 字段 |
| 草稿范围 | `sessionId + 文档路径`，不是全局按文档 |
| 草稿寿命 | 刷新、重启不丢；20 份文档 / 30 天，LRU + TTL |
| 反馈形态 | Markdown 引用：插入输入框的是 `> ` 文本，消息里按 DSH 自己的 message-quotes 规则渲染 |
| 反馈身份 | `roundId` + 草稿和消息里的 `dsh-active-markdown-review: <roundId>` 标记 + 批注草稿存在性 |
| 发送判定 | session 级 committer 监听 `input.draft`、`phase`，用最近用户消息正文兜底 |
| 清空时机 | 引用真正进入会话后；发送失败、手动移除都不清 |
| 组件外壳 | `ComponentFrame` 统一标签、动作区、批注状态；全屏与折叠先留槽 |
| 译文 | 不批注，不自动保存译文 |

## 3. 概念与数据模型

### 3.1 文档键

批注草稿按 **`sessionId + 文档路径`** 存，不按文档单独存。

理由：反馈引用属于某个会话的输入框。同一份文档在两个会话各开一个 tab 时，如果草稿只按文档存，两份 `pendingReview` 会抢同一个 key。按会话隔离后，每个会话各有自己的草稿与引用，互不覆盖。

- 路径统一用 `readBytes` 返回的规范绝对路径；相对地址会随工作目录变化，不能让两份草稿抢同一个键。
- Host 记录键是 `sha1(sessionId + '\0' + 绝对路径)` 的十六进制串，记录里保留 `sessionId` 与完整路径。
- 引用文本里的 `source:` 行仍用适合 Agent 读的显示路径；身份判定不依赖它。
- 刷新页面、重启 DSH 后 sessionId 不变，草稿仍能恢复。

### 3.2 文本行原子

批注锚点不拿整块 `innerText` 或 `Range.toString()` 直接算偏移。渲染器按源行产出带 `data-line` 的元素，每个元素就是一行文本的原子：

```ts
interface TextLineAtom {
  line: number          // 1-based，相对整份源文件
  blockId: string
  text: string          // 这一行的纯文本投影
}
```

选区起止落在两个 line atom 上；跨行时把中间的 line atom 按文档顺序串起来，行与行之间用 `\n`。这样列表、引用嵌套、软换行、硬换行都不会把偏移算歪，反馈里的行号也能精确到选中行的起止，而不是整块起止。

### 3.3 批注

```ts
type AnnotationKind = 'text' | 'block'

interface Annotation {
  id: string
  seq: number                 // 文档内只增不重排
  kind: AnnotationKind
  body: string                // 唯一用户内容；没有 tag
  quote: string               // 选中的原文，或组件的标签
  prefix: string              // 前 32 个 UTF-16 单元，组件为空
  suffix: string              // 后 32 个 UTF-16 单元，组件为空
  startOffset: number         // 文本批注在行拼接串里的偏移；组件为 0
  blockStartId: string
  blockEndId: string
  blockSignature: string      // 组件批注用；文本批注为空
  section: string             // 捕获时的标题路径，供抽屉分组与无法定位时参考
  lineStart: number           // 1-based，选中行的起止
  lineEnd: number
  createdAt: string
}
```

- 文本批注：`kind: 'text'`，`blockSignature` 为空。
- 组件批注：`kind: 'block'`，`quote` 是组件标签，例如 `表格 · 3 列 × 5 行` 或 `代码块 · ts`；一个组件只允许一条。
- 没有 `tag`、没有 `priority`、没有 `status`。反馈里也不会出现标签。

### 3.4 待发送记录

```ts
interface PendingReview {
  roundId: string
  annotations: Annotation[]   // 加入输入框时冻结的副本
  createdAt: string
}
```

一个批注草稿最多一条 `PendingReview`。它是「这份文档的批注引用」的唯一凭据，也是发送判定的关联点。

`annotations` 是冻结副本。引用本身也是快照：加入对话后继续编辑批注不会更新它，提交时用冻结副本，避免「发出去的是旧文本、清掉的是新批注」。

### 3.5 草稿记录

```ts
interface AnnotationDraft {
  sessionId: string
  path: string
  annotations: Annotation[]
  pending?: PendingReview
  updatedAt: string
  createdAt: string
}
```

### 3.6 审阅轮次

审阅轮次快照已在 2026-12 的改动里取消：发送成功后只用 `PendingReview` 的冻结副本清掉这一轮的批注，不再落盘轮次快照。更新标记改读 DSH 自己的按轮变更记录，见 [P2b-CHANGES-TECH.md](P2b-CHANGES-TECH.md)。

## 4. 选区、右键与恢复

### 4.1 取消「右键任意行看原文」

P1 的「译文里右键任意一行查看原文」在 P2a 去掉。统一改成：

- 没有非空选区：不打开我们的菜单，保留浏览器原生菜单。
- 选区在原文里：菜单是 `批注`、`复制`。
- 选区在译文里：菜单是 `查看原文`、`复制`。`查看原文` 显示选中行对应的原文行；跨行就显示多行，不再只显示一行。
- 译文未对齐：只给 `复制`，不给 `查看原文`；提示切回原文。
- 选区跨到表格或代码块：不弹文本批注菜单，保留原生菜单，并用 toast 提示「选区包含组件，请单独批注该组件」。
- 组件不通过右键批注；组件有自己的右上角动作区。

### 4.2 选区捕获

1. `contextmenu` 只在选区非空、且右击点落在选区内时处理。
2. 在 `.am-doc` 内找到起止 `[data-line]` 元素；取 `data-line` 与 `data-block-id`。
3. 在起止行元素内用 `Range.cloneRange()` 量出字符偏移，映射到 line atom 的纯文本。
4. 从起止 line atom 之间依次拼接文本，行间用 `\n`；去掉首尾空白后作为 `quote`。
5. 记录前 32 / 后 32 个 UTF-16 单元作为 `prefix` / `suffix`，记录拼接串内的 `startOffset`。
6. `lineStart` / `lineEnd` 取起止行的真实行号；`section` 取起始块的标题路径。
7. 选区中间夹着组件块时拒绝；只允许纯文本块。
8. 一次性把选区值、矩形与文档实例 id 放进菜单 target；菜单打开后即使选区被浏览器清掉，也不再依赖 DOM 选区。

### 4.3 恢复

文本批注的恢复顺序：

1. 按 `startOffset` 取原文，且 `prefix` / `suffix` 都对上：定位成功。
2. 否则在全文按 `quote + prefix + suffix` 唯一搜索：命中一条则定位成功。
3. 零命中或多命中：标记「无法定位」，保留原文与意见，不放到相近文本上。

刻意不做「块级降级」：文本批注被模糊放到另一段会静默错位，比明确失败更糟。

组件批注按 `blockStartId` + 类型 + `blockSignature` 恢复。块 id 找不到、类型变了、签名变了，都标「无法定位 / 内容已变化」，条目保留，允许编辑或删除。

### 4.4 展示

- 正文高亮优先用 CSS Custom Highlight API，不往 React 文本树里插 `<mark>`。不支持时退化为只在抽屉里定位。
- 行号侧或正文右侧放编号 pin；同一起始行有多条时纵向错开。点 pin 打开编辑浮窗。
- 编号按 `seq` 只增不重排；删除不回收编号。
- 抽屉按 `section` 分组；每条显示编号、行号、原文摘要、意见、定位/编辑/删除。
- 删除提供 6 秒撤销；撤销复用原 `id` 与 `seq`。

高亮本身没有 DOM，点击落在正文元素上。渲染高亮时把每条的 `Range` 另存一份，点击用 `range.getClientRects()` 命中点击点，取区间最短、编号最大的那条，在击中的那一行下方打开浮窗。双击（选词）、非折叠选区（拖选）、`a` / `button` 等控件上都不触发；只有落在 `.am-doc` 里的单击才算。

### 4.5 区间不重叠

一条批注对应一段原文区间，点高亮与右键都只能落到唯一一条上，所以新选区不与已有区间重叠：

- 右键选区与已有批注重叠时，菜单项从「批注」换成「编辑批注 #N」，点了直接开那条的编辑器；不再给「撞了几条」的提示。
- 挑选规则（`client/src/annotate/overlap.ts`）：先比重合长度，多者胜；并列取区间更短的那条，再并列取编号更大的。点击没有选区长度可比，直接取最短、再取最新。
- 旧草稿与文档改动后重新定位出来的重叠区间不改写、不删除，只按上面的顺序解析，同一个点永远打开同一条。
- 捕获期拦在菜单上，写入路径不额外校验：这样「重叠一定意味着编辑已有那条」，模型里不需要一个失败态。

### 4.6 抽屉的落地盒与原地编辑

- 抽屉与它的遮罩是 `.am-frame` 里的 `position: absolute`，从工具栏下沿（`--am-toolbar-height`）到面板底部。原先的 `position: fixed` 会按视口算，盖住页签栏与整个应用，也让遮罩吞掉面板外的点击。
- 工具栏高度只有一处定义：`.am-toolbar` 用 `--am-toolbar-height`，抽屉用它当 `top`，两者不会各写一个 44px。
- 抽屉里的「编辑」不再走浮窗（浮窗按正文坐标定位，在抽屉里会飘到窗口右上角），而是把该条的 `am-drawer-body` 换成共用的 `AnnotationForm`；引用仍显示在条目里，表单不再重复一遍。
- 同一时刻只允许一条在编辑；关抽屉、定位、删除、发送中都取消编辑。保存走与浮窗同一条写入路径；已经插入的引用是快照，不随之重做。
- 抽屉有 Esc 收起；条目里正在输入时，表单先消费 Esc（`defaultPrevented`），抽屉保持打开。

## 5. 组件批注标准

### 5.1 组件定义

P2a 的组件是**非文本块**：当前是 `table`、`code`；后续扩展 Callout、Mermaid、Markmap 等。段落、标题、列表、引用仍然只走文本选区，不套组件外壳。

```ts
type ComponentKind = 'table' | 'code' | 'callout' | 'mermaid' | 'markmap'

interface ComponentDefinition {
  kind: ComponentKind
  label: string
  actions: readonly ('annotate' | 'copy' | 'fullscreen' | 'collapse')[]
}
```

`componentOf(block)` 负责把块投影成组件；文本块返回 `null`。

### 5.2 ComponentFrame

所有组件共用一个 `ComponentFrame`：

- 顶部：类型标签、可选语言/维度、右侧动作区。
- 动作区：当前放 `批注`；代码块保留 `复制`；`全屏`、`展开/折叠` 先留位置，后续接入。
- 正文：组件自己的渲染内容。
- 外层带 `data-component`、`data-block-id`、`data-source-line`，并显示批注状态。
- 一个组件只允许一条整块批注；已批注时按钮进入「编辑」，不新增第二条。
- 组件批注的 `quote` 用标签，不复制组件全文；行号与块 id 足够让 Agent 定位。

组件外壳是后续富渲染的扩展点：新增组件只注册类型、标签和可用动作，不再各写一套批注入口。

### 5.3 全屏面板内的批注抽屉

组件进入全屏后，正文被遮罩盖住，按文档坐标定位的浮窗会浮在遮罩上、位置对不上，所以面板头部那个批注按钮不走浮窗，而是打开一个按面板布局设计的右侧抽屉：

- 抽屉铺在面板正文上（头部仍可点），宽 320px，左侧 0.5px 描边、`--dsw-alias-bg-layer-1` 背景、轻微阴影；抽屉自己滚动，不撑破面板。
- 遮罩透明、不改亮度，只做「点空白收起」的命中区与正文误点的阻断，不挂键盘监听。
- 头部是标题、已有批注的 `#编号` 与关闭按钮，下面是和浮窗共用的 `AnnotationForm`（引用、textarea、保存 / 取消；已有批注时左侧多一个删除）。
- Esc 先收抽屉并把焦点还给面板头部的批注按钮，再按一次才关面板；保存、取消、点遮罩同样还焦点。
- 不做「收起但保留草稿」：任何关闭路径都等同取消。
- 浮窗与抽屉共用一个保存入口 `savedBlockAnnotation(base, block, body, options, quote)`：已有同块批注改正文、保留 id 与编号，没有才追加。

浮窗同时补上点空白收起：`pointerdown` 命中在浮窗之外就关，后续的 click 仍落到被点的元素上（链接照常打开）；右键空白时先收浮窗，再开选区菜单。

## 6. 反馈引用与身份

### 6.1 为什么用引用

反馈以 Markdown 引用插入输入框，不生成附件文件。附件方案要求连续几次异步调用（建 draft、加入、落盘 hash）与输入框状态保持同步，还要在每个文档上维护文件 hash 与 draft id；引用把这些都收掉了：

- 身份只看草稿里的 `dsh-active-markdown-review: <roundId>` 这一行，与正文格式解耦。
- 输入框里是一张紧凑的引用卡片，用户可另写一句话，也可只发引用。
- Agent 直接在消息正文里读到反馈，不需要再读附件文件。
- 发送后由 DSH 的 message-quotes 规则在会话里渲染，插件不自己画。

### 6.2 引用文本

首行是人类标题，也是引用卡片显示的那一行：

```text
批注 · example.md · 2 条

行号：42-44
原文：
> 原文第一行
> 原文第二行

意见：
> 用户意见

行号：40
原文：
> 表格 · 3 列 × 5 行

意见：
> 表格第三列的时间范围不对

dsh-active-markdown-review: <roundId>
source: docs/example.md
```

- `roundId` 是短随机串，只含 `[a-z0-9]`。
- 标记行必须原样保留：草稿存在性判定与发送兜底都按 `dsh-active-markdown-review: <roundId>` 匹配。
- 首行是标题，记录放最后：会话里的引用卡片显示正文开头，标记不能出现在那里。
- 没有 `文件路径：` 行，没有结尾指令，路径只出现在 `source:` 一次。
- 原文与意见按行加 `> `；无法定位的条目排最后，行号后注明「原文可能已变化」。
- 加入对话后原文被改过时，提示行紧跟在末尾的 `source:` 后：「本文件已被用户修改，请重新读取。」
- 末尾空行去掉。

### 6.3 加入对话

- 组件拿到 slot 的 `inputActions.insertQuote(text, summary)`。
- `summary` 是 `{ label, title, detail?, body }`：`label` 是抽屉标题，`title` 是工作区显示路径，`detail` 是条数，`body` 是「文档名 · N 条」（不再重复 label 里的「批注」两个字）。
- 先写 `pendingReview`，再调用 `insertQuote`；`insertQuote` 返回 false 时回滚 pending，返回拒绝，保留批注。
- 不调用 `inputActions.submit()`，不自动发送。
- 没有附件通道可退：输入框不支持 `insertQuote` 时明确报错。

### 6.4 批注改动后的引用

引用是快照，不是实时视图。批注增、删、改后，已经插入的引用不更新，也不锁批注编辑：

- 不重建、不替换、不提示。
- 要带新意见，用户点引用卡片上的 × 移除引用；committer 发现标记离开草稿就清掉 pending，抽屉回到「加入对话」。
- 重新点「加入对话」生成新的 `roundId` 与新快照。

发送中使用 `PendingReview` 里冻结的 `annotations` 提交。发送中的批注编辑会被拦住，不会进入这一轮。

同一份文档只允许一个待发送引用。已加入时按钮显示「已在对话」，抽屉底部也只显示「已在对话」；移除只走引用卡片上的 ×。

## 7. 发送判定

### 7.1 三重绑定

| 条件 | 作用 |
|---|---|
| 本文件批注草稿里有 `pendingReview`，且 `annotations.length > 0` | 证明来源是批注 |
| 草稿里还有 `dsh-active-markdown-review: <roundId>` | 证明引用还在输入框 |
| 发送后最近用户消息的正文里出现同一行 | 证明已进入会话 |

不扫描别的引用或文本。任何不含本文件 `roundId` 的文本都过不了第二、三条。

### 7.2 输入状态

`InputState` 提供：

- `draft`：输入框的纯文本投影。引用节点按 `formatQuoteText` 展开，所以标记行以 `> dsh-active-markdown-review: <roundId>` 出现，判定用 `includes`。
- `phase`：`plain` / `adjudicating` / `claimed` / `submitting` / `sending`。

`submit()` 会把草稿冻结进 `SubmitAttempt`，成功后才 `commit-draft` 清空；失败保留。

### 7.3 在线判定

committer 的观察是 `{ phase, present, sent }`，其中 `present` 与 `sent` 都是候选 `roundId` 的集合：

1. `phase === 'sending'` 且 `present` 含本文件的 `roundId`：latch，记为候选发送。
2. 回到 `plain` 后：
   - 标记已从草稿消失：发送成功，提交本文件的 round。
   - 标记还在：发送失败，保留草稿与批注，并清掉 latch。
3. `phase === 'plain'` 时标记消失，且此前 latch 过：提交；此前只 attached 过：用户手动移除引用，detach 待发送记录，保留批注。
4. 只处理普通消息。slash 命令走 `submitting`，本版不把命令提交当成批注发送；引用与批注保留。
5. 排队发送只要进入消息就算已发送；后续从队列撤回不自动恢复批注。

### 7.4 兜底确认

刷新、关 tab、或 session manager 晚挂载时，扫最近 8 条 `user` / `steering` 消息的文本块：

- 文本里出现 `dsh-active-markdown-review: <roundId>`。
- 同时本文件仍有 `pendingReview`。
- 命中即补做提交与清理。

### 7.5 两个文档的场景

| 场景 | 结果 |
|---|---|
| 只把 A 的引用放进输入框并发送 | A 提交；B 完全不动 |
| A、B 的引用同时发送 | 两个标记都在候选集，成功后各自按 `roundId` 提交 |
| A 的引用 + 别的引用 | 只处理 A；别的引用没有本文件的 `roundId` |
| 手动移除 A 的引用 | A 的待发送记录被清掉，批注保留 |
| 发送失败 | 两个标记都还在草稿里，A、B 都不提交 |
| A 的 tab 未激活或已关闭 | session manager 不依赖 tab，照常提交 |
| 同一文档两个 tab | 共享一个 `pendingReview`，只允许一条引用 |
| 两个文档各发一次 | 两次独立的 `sending → plain`，各自提交 |

## 8. Session 级 committer

### 8.1 为什么不放在文档 Body 里

我看了右栏 tab：document tab 没有 `keepMounted`，非当前 tab 的 Body 会卸载。把 watcher 放在每个文档 Body 里时，只有当前 tab 能及时处理发送；另一个文档的引用虽然发出去了，却没人提交，只能等重新打开再补。

所以把「提交/清理」从文档 Body 提到 session 级 committer。文档 Body 只负责渲染、编辑、加入对话；committer 负责判发送、清草稿。

### 8.2 挂载位置

注册一个不渲染的组件到 `conversation.input.left`：

- 它是 session 作用域，标准 props 带 `sessionId`、`useInput`、`useChat`。
- 只要 composer 挂着，它就在；能点发送就说明它一定在。
- 每个会话一个，不随右栏 tab 切换而卸载。
- 它订阅一个 session 级 pending store；文档 Body 加入对话时更新这个 store。

### 8.3 职责

- 按 session 加载全部 `pendingReview`。
- 监听 `phase`、`input.draft` 与最近用户消息的文本块。
- 发送成功时逐个提交；提交用 `PendingReview` 的冻结副本，不用当前草稿；一个 round 的提交失败不影响另一个。
- 手动移除引用时 detach 待发送记录，不删批注。
- 清空当前文档时同步删草稿与 pending 记录。
- 提交后通知仍打开的文档 Body 清空 UI；已关闭的 tab 不需要通知。

### 8.4 同一文档两个 tab

- 共享同一个 `pendingReview` 与批注草稿。
- 已加入对话时按钮为「已在对话」，不重复插入引用。
- 两个 tab 看同一份 pending 记录；并发插入由 store 的锁与 `already-pending` 拒绝兜住。
- 两个 tab 的编辑都写同一个 session + 文档的草稿；client store 做序列化，避免后写覆盖先写。

## 9. 存储

### 9.1 草稿 domain

单独开一个 storageDomain，不和翻译缓存混版本：

```ts
defineDomain({
  name: 'active_markdown_annotations',
  version: 2,
  compatibleVersions: [1],
  layout: 'per-record',
  invalidRecords: 'backup-and-skip',
  tables: {
    drafts: domainTable<string, StoredAnnotationDraft>(annotationDraftSchema),
  },
})
```

- key：`sha1(sessionId + '\0' + canonicalPath)` 的十六进制串。`per-record` JSON 后端只接受 `[A-Za-z0-9_-]`，不能用 `sessionId + '\0' + path` 直接做 key；`sessionId` 与完整路径存在记录里，`annotationPending` 用记录字段过滤。
- 版本 2 是「pending 不再带反馈文件」的记录形状；版本 1 的记录仍能读出，读边界上丢掉旧 pending，批注保留。
- 读取同步，写入 durable；domain 打不开时退回内存并提示，不阻塞批注。
- 单份草稿上限 512 KiB；超过拒绝落盘，保留内存并提示。
- 清理：最多 20 份文档草稿，按 `updatedAt` LRU；超过 30 天未更新删除；当前打开的文档不淘汰。
- 在打开 domain 与每次写入时顺手清理，不开定时器。
- 抽屉里提供当前文档「清空」；插件页后续提供「清空全部批注草稿」。

### 9.2 pending 全文快照（已取消）

旧方案在加入输入框时把当前原文全文写到 `.dsh-active-markdown/reviews/pending/<roundId>.md`，供发送后落旧版快照。轮次快照已在 2026-12-14 取消；引用本身就是消息里的反馈文本，不再需要 pending 全文快照。

### 9.3 审阅轮次快照（已取消）

旧方案在发送成功后把 pending 转正到 `.dsh-active-markdown/reviews/<文档>/<roundId>.md` 并写同名元数据。该机制已取消，更新标记改读 DSH 自己的按轮变更记录，见 [P2b-CHANGES-TECH.md](P2b-CHANGES-TECH.md)。

### 9.4 清理

- 草稿：20 份文档 / 30 天。
- pending：跟草稿一起清，或 30 天 TTL。
- 旧版本写下的 `.dsh-active-markdown/reviews/` 不再使用，可以直接删除。
- 工作区外文档的批注草稿按 key hash 存在插件存储里，不写工作区。

## 10. 反馈文本

完整形状见 6.2。文案规则：

- 首行是本地化标题：中文「批注 · 文档名 · N 条」，英文 `Annotations · 文档名 · N`。
- 路径只出现在 `source:` 一次；每条不重复路径。
- 每条只有行号、原文、意见；没有标签、没有优先级、没有版本号。
- 原文按行加 `> `；意见同样按行加 `> `。
- 无法定位的条目排最后，行号写捕获时的行号并注明「原文可能已变化」。
- 组件批注的「原文」用组件标签与维度/语言，不复制组件全文。
- 条数、总字节受草稿 512 KiB 上限约束；超出时提示用户删减，不静默截断。

## 11. 交互与 UI

- 工具栏显示批注数「批注 N」；点击打开抽屉。
- 原文视图支持选区批注；译文视图隐藏批注入口，只保留 `查看原文` 与 `复制`。
- 抽屉在译文视图仍可打开；点条目自动切回原文并滚动到对应行。
- 选择文字后不自动弹浮层；只有右键菜单。避免与宿主选择菜单打架。
- 组件右上角动作区常驻可聚焦；窄栏不溢出。
- 批注浮窗：引用原文、textarea、保存/取消；回车保存，`Shift+回车` 换行，Esc 取消。
- 抽屉条目：编号、行号、原文摘要、意见、定位、编辑、删除；删除 6 秒撤销。
- 「加入对话」把反馈作为引用插进 composer；已插入时显示「已在对话」，抽屉底部不提供移除按钮，移除只走引用卡片上的 ×。
- 发送成功后抽屉清空；不再保留旧版快照。
- 全部使用 `--dsw-alias-*` token，不硬编码颜色。

## 12. 失败矩阵

| 失败 | 行为 |
|---|---|
| 选区为空 | 不弹菜单，原生菜单 |
| 选区跨到组件 | 原生菜单 + toast「请单独批注组件」 |
| 译文未对齐 | 只给复制；不能查看原文 |
| 输入框不支持 `insertQuote` | 报错，保留批注，不退回文件附件 |
| composer 忙 | `insertQuote` 返回 false；回滚 pending，保留批注 |
| 草稿 domain 打不开 | 内存模式 + 警告；刷新会丢 |
| 草稿超过 512 KiB | 拒绝落盘，保留内存并提示 |
| 发送失败 | 草稿里的标记还在，草稿与批注保留 |
| 手动移除引用 | detach 待发送记录，批注保留 |
| 源文件在批注期间变化 | 锚点重算；无法定位的条目标记，不静默挪位 |
| 加入对话后源文件变化 | 引用是快照，不重建；移除后重新加入会生成新 `roundId` |
| 组件内容变化 | 组件批注标记「无法定位 / 内容已变化」，保留意见 |
| 同一文档两个 tab 并发加入 | 只保留一个 pending 记录；后一次加入被拒绝为 duplicate |

## 13. 模块划分

Client：

| 文件 | 职责 |
|---|---|
| `client/src/annotate/model.ts` | Annotation、PendingReview、DraftRecord |
| `client/src/annotate/selection.ts` | line atom、选区捕获、锚点恢复 |
| `client/src/annotate/feedback.ts` | 引用文本、标记行、roundId |
| `client/src/annotate/quote.ts` | 加入对话事务：写 pending、调用 `insertQuote`、回滚、detach |
| `client/src/annotate/committer.ts` | 纯 reducer：`present` / `sent`、latch、提交与 detach 判定 |
| `client/src/annotate/committer.tsx` | 挂在 `conversation.input.left` 的 session 级 committer |
| `client/src/annotate/drawer.tsx` | 批注列表、编辑、删除、加入对话 |
| `client/src/annotate/popover.tsx` | 选区浮窗与组件浮窗 |
| `client/src/markdown/component-frame.tsx` | ComponentFrame、组件注册与动作区 |
| `client/src/menus.ts` | 由 line menu 改为 selection menu |
| `client/src/store/kernel/notes.ts` | 按 composer 的批注快照、锁与 Host 写入 |

Host：

| 文件 | 职责 |
|---|---|
| `src/annotate/store.ts` | 草稿 domain、20/30 清理、512 KiB 限制、旧 pending 丢弃 |
| `src/annotate/schema.ts` | zod 记录结构（含旧版 pending 兼容） |
| `src/index.ts` | annotationLoad / annotationSave / annotationClear / annotationPending |

## 14. 实施切片

1. **P2a-1 选区与草稿**：line atom、右键菜单、锚点恢复、session+文档草稿 domain、抽屉、删除撤销。
2. **P2a-2 组件外壳**：ComponentFrame、表格/代码接入、组件批注、统一动作区。
3. **P2a-3 引用与 committer**：反馈引用文本、`insertQuote`、标记身份、session committer、两文档同时发送。
4. **P2a-4 打磨**：高亮、pin、键盘、空态、文案、性能与浏览器验收。

每一片都可独立验收；P2a-1 不依赖引用，P2a-3 之前可以先用手动清空验证草稿。

## 15. 验收清单

- 原文选中同一行、跨行、跨三个段落，右键都有「批注」；保存后正文高亮与编号正确。
- 没有选区时右键是原生菜单；译文里选中文字只有「查看原文」「复制」，没有「批注」。
- 选区跨到表格或代码块时被拒绝，并提示用组件按钮；组件按钮能创建、编辑、删除一条整块批注。
- 刷新页面、重启 DSH，未发送的批注草稿还在；超过 20 份或 30 天的草稿按规则清理。
- 加入对话后输入框里是一张引用卡片；发出的消息正文是 `> ` 开头的引用，首行是「批注 · 文档名 · N 条」。
- 引用里有 `dsh-active-markdown-review: <roundId>` 标记行；没有 `文件路径：` 行与结尾指令。
- 两个文档的引用同时发送，两个文档各自清空；只发一个时另一个不受影响。
- 别的引用或手工粘贴的文本不会触发任何批注清理。
- 手动移除引用后批注保留；发送失败后引用与批注都保留。
- 发送成功后只清掉冻结进 pending 的批注，发送后新加的批注留下。
- 同一文档两个 tab 共享草稿，不会插入两条待发送引用。
- 加入对话后再改批注，已插入的引用不更新；移除后重新加入会带新内容。
- 无法定位的文本批注与组件批注有明确标记，不静默错位。
- 译文未对齐时「查看原文」不出现；对齐时跨行选区能显示对应多行原文。
- 全程没有标签字段、没有标签 UI、没有标签进入反馈。
- 没有修改 DSH 源码；只新增本插件 Client/Host 代码与宿主公开 API 调用。

## 16. 待验证与风险

- `inputActions.insertQuote` 在文档预览 slot 的 composer 里可用；需要桌面版与 Web 版各验一次。
- `InputState.draft` 是否在发送成功、`commit-draft` 清空后立即反映标记消失；以 `phase` 回 `plain` 后标记消失为准，并用最近 8 条用户消息的文本兜底。
- 引用节点在草稿里按 `formatQuoteText` 展开，标记行带 `> ` 前缀；判定用 `includes`，不要求行首。
- CSS Custom Highlight API 在 DSH Web / Desktop 的可用性；不可用时退化为抽屉定位。
- session committer 挂 `conversation.input.left` 是否在全部布局（全屏、窄栏、只读预览）都挂载；不挂载时靠重新打开文档时补提交。
- 20 份 / 30 天是默认值，实测后再调；当前不做用户可配置。
- 同一文档两个会话各有草稿，用户可能误以为共享；README 要写清。
- slash 命令的提交走 `submitting`，本版不清理；这是刻意限制，不是漏判。

## 17. 变更记录

- 2026-12-14：反馈投递从文件附件改为 Markdown 引用。加入对话只写 `PendingReview`（`roundId` + 冻结批注 + 时间），再调用 `inputActions.insertQuote(text, summary)`；身份改为 `roundId` 标记与草稿存在性，不再有文件名、哈希与 draft id。引用是快照，批注改动不重建、不锁编辑；移除引用由 committer 的 detach 收尾。`active_markdown_annotations` 升到版本 2，读版本 1 的记录时丢掉旧 pending、保留批注。
- 2026-11-19：全屏面板改用专用批注抽屉（见 5.3）。面板里的批注按钮不再打开按文档坐标定位的浮窗：抽屉贴在面板右侧、按面板布局，Esc 先收抽屉再关面板，保存 / 取消 / 点遮罩都把焦点还给批注按钮；批注表单抽成 `AnnotationForm` 由浮窗与抽屉共用，块的保存收敛成纯函数 `savedBlockAnnotation`。浮窗补上点空白收起（`pointerdown`）。代码级自测通过，Web 与桌面端待复核。
- 2026-11-17：P2a 设计定稿。批注只做文本选区与组件整块，不设标签；反馈改为 Markdown 文件附件，用 `roundId` + `fileHash` + `draftAttachmentId` + 草稿存在性四重绑定；发送判定从文档 Body 提到 session 级 committer，解决两个文档/未激活 tab 的清理；草稿按 session + 文档存，20 份 / 30 天；发送成功写全文旧版快照，保留 5 轮 / 30 天 / 50 MiB；译文不允许批注。
- 2026-11-17：P2a 实现完成。落库时记录几个实现偏差：草稿键使用 `sha1(sessionId + '\0' + 规范绝对路径)`（`per-record` 后端不接受原始路径，绝对路径也不会随工作目录漂移）；`AnnotationDraft.nextSeq` 保留编号高水位，删掉的编号不回收；`annotationSave` 返回 `saved` / `too-large` 区分视图而不是抛错；组件标签走 locale 键；原文在加入附件后变化时拒绝同轮次 regenerate，先移除再重新加入；attach 失败在 pending 记录落盘前会清掉已写的 pending 快照；committer 的 `FileBlock` 兜底同时读 legacy 节点的顶层 `content` 与 keyed 节点的 `data.content`；发送成功后只清掉冻结进 `pending.annotations` 的批注，发送后才新增的批注作为下一轮草稿保留。该版的文件附件、四重身份与旧版快照已由 2026-12-14 的引用方案取代。
