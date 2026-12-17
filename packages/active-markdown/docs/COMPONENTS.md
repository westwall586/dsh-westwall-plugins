# Active Markdown 组件契约

> 面向本包维护者。改动渲染器、命令行、校验器或扩展说明前读这份。
> 命令契约（参数、退出码、JSON、安装）在 [CLI-SKILL.md](CLI-SKILL.md)；本文件只管组件本身：
> 一个组件有哪些面、每个面写在哪、由哪条守卫挡住漏改。

## 1. 名词

| 词 | 含义 |
|---|---|
| 扩展 | Active Markdown 相对标准 Markdown 增加的构造：callout、mermaid、mindmap、math |
| 渲染组件 | 渲染器内部的块类型：table、code、callout、mermaid、mindmap、math。table 与 code 是标准 Markdown，不是扩展 |
| 渲染器 | 浏览器半体里把块变成视图的部分，运行在 `client.js` 与懒加载 chunk 里 |
| 核心层 | `src/format/`：解析、块模型、扩展注册表、校验规则、引擎配置。无 DOM、无 React |
| 面（face） | 组件的一个可独立演进的关注点，见 §6 |

扩展与渲染组件是**两个集合**，由 `renderer` 字段连接：四个扩展各对应一个组件，table 与 code 只有组件没有扩展。

## 2. 分层与依赖方向

```
src/format/           核心层：extensions · parse · blocks · model · callout · math · engines · validate · cli
client/src/components 渲染层：组件表 · chunks 元数据 · 视图分派 · 懒加载入口
client/src/rich       视图实现：mermaid / mindmap / math / 外壳 / 降级
client/src/brainstorm 头脑风暴：导图输入分类、草稿/保存状态机、全页视图
```

规则：

1. 核心层不 import `client/`；渲染层与命令行入口都只 import 核心层。
2. 核心层不出现 `document`、`window`、`react`。`src/format/tsconfig.json` 的 lib 不含 DOM，写了就类型检查失败。
   唯一豁免是 `validate/mermaid/engine.ts`（Node 引擎入口，必须在 mermaid 求值前装 DOM 全局，只进 `mermaid-check.mjs`）。
3. 核心层不静态 import 重库（mermaid、katex、linkedom）。核心层只导出**配置与规则**，引擎由上层注入：

```ts
export interface Engines {
  mermaid?: { parse(code: string): Promise<unknown> }
  katex?: { renderToString(tex: string, options: object): string }
}
```

4. 客户端引用核心层用相对路径 `../../../src/format/...`，**不引入路径别名**，构建脚本因此无需额外配置。
5. `lib/` 不含 `src/format/`（根 tsconfig 排除），避免发布产物引用 devDependency。

P1 的迁移映射（行为零变化）：

| 现位置 | 新位置 |
|---|---|
| `client/src/markdown/parse.ts`、`blocks.ts`、`math.ts` | `src/format/` 同名 |
| `client/src/markdown/model.ts` | 拆：`Inline`/`Block` 类型、`ComponentKind`、文本 helper（`inlineText`/`blockText`/`slugify`/`hashText`）进 `src/format/model.ts`；`COMPONENT_REGISTRY`、`componentOf`、`componentLabel`、签名格式进 `client/src/components/registry.ts` |
| `client/src/markdown/callout.ts` | 拆：类型表、别名解析、`CALLOUT_TYPES` 进 `src/format/callout.ts`；13 个 SVG 图标留客户端 |
| `client/src/markdown/render.tsx` | 保留，改成只按组件表分派 |
| `tools/build-client.mjs` 的 chunk 常量 | `client/src/components/chunks.ts`（纯数据），构建脚本与组件表共同引用 |

## 3. 契约 A：扩展声明

唯一事实来源：`src/format/extensions.ts`。

```ts
export type Syntax =
  | { kind: 'fence'; info: string }                          // ```mermaid  ```math  ```mindmap
  | { kind: 'block-delimiter'; open: string; close: string }  // $$…$$
  | { kind: 'inline-delimiter'; open: string; close: string } // $…$
  | { kind: 'quote-marker' }                                  // > [!type] 标题

export interface Extension {
  /** 稳定标识，同时是说明文件名与 CLI 参数。 */
  id: string
  /** 展示名，用于索引与说明文件 H1。 */
  title: string
  /** 一句话用途，用于索引。 */
  summary: string
  /** 识别规则；围栏与定界符分开，守卫才能分别断言。 */
  syntax: readonly Syntax[]
  /** 有校验器时写引擎 id；没有该字段表示不校验。 */
  validate?: 'mermaid' | 'katex'
  /** 校验与打包用到的库；与 validate 必须相容。 */
  engines: readonly ('mermaid' | 'katex')[]
  /** 渲染组件标识，只给渲染层看；命令行不读、不输出。 */
  renderer: ComponentKind
}

export const EXTENSIONS: readonly Extension[]
```

约束：

- `id` 是**稳定契约**：kebab-case，等于说明文件名，等于 CLI 参数。
- `syntax` 登记当前接受的写法；规范写法放第一个，别名排在其后。
- `title`、`summary` 是**单语**（中文），给命令输出与模型看；界面文案走 `locale/*.json` 的双语通道。两条通道不互相翻译。
- 说明文件路径固定为 `${id}.md`，不再单设 `doc` 字段。
- `ComponentKind` 定义在 `src/format/model.ts`（块类型），只有渲染能力位留在组件表；命令层不读它。
- `validate` 与 `engines` 必须相容：`validate: 'mermaid'` 时 `engines` 含 `'mermaid'`；没有 `validate` 的条目不得有校验器文件。
- 注册表只描述“是什么”，不描述“怎么写文档”，也不携带渲染能力位。
- 新增校验引擎要同时改：`validate` 与 `engines` 的联合类型、`Engines` 注入接口、`versions.json` 的引擎段、打包脚本。
- 数组顺序即索引输出顺序：callout、mermaid、mindmap、math。

## 4. 契约 B：组件定义

唯一事实来源：`client/src/components/registry.ts`。

```ts
export interface ComponentDefinition {
  kind: ComponentKind
  /** 外壳能力位，逐项显式声明，没有默认值。 */
  capabilities: ComponentCapabilities
  /** 占用宽度：prose | wide | graphic。 */
  measure: ComponentMeasure
  /** 需要重库或交互时声明懒加载 chunk 的种类；元数据见 chunks.ts。 */
  chunk?: ChunkKind
  /** 无法渲染时的降级形态。 */
  degraded: 'source-with-error' | 'plain'
}

export const COMPONENT_REGISTRY: Record<ComponentKind, ComponentDefinition>
```

约束：

- 键必须覆盖 `ComponentKind` 全部 6 种：类型强制。
- 能力位、`measure`、`degraded` 必须显式写全，不做默认值合并。“忘了声明能力”应当是类型错误，而不是静默少一个按钮。
- 换行能力只写 `capabilities.wrap: 'none' | 'default-off' | 'default-on'`。头部是否出现换行按钮与 body 的初始换行状态都由 `wrapBehaviour` 从这一个值派生；没有单独的面板换行位，页面内与全屏共用同一个开关。
- 组件表只回答“这个组件是什么”：能力位、宽度、懒加载种类、降级形态。它不持有视图函数。
- **视图分派留在 `render.tsx`**：视图需要渲染器的 inline/块回调，把视图放进表会把注册表变成回调集线器。
  守卫 10 保证每个 `ComponentKind` 都有分派分支。
- `componentOf(block)` 把块投影成 `ComponentView`，负责 label、签名与可复制文本；`label` 为 `null` 表示该块不进外壳
  （当前只有 callout 的未知类型）。
- `degraded` 为 `source-with-error` 的组件必须能拿到原始源码（mermaid、mindmap、math 的源码字段）；`plain` 表示只显示文本。
- 文档注释写在表的条目上，视图里不再判断“我是什么类型”。

## 5. 两张表怎么对齐

| 关系 | 保证方式 |
|---|---|
| 每个扩展有对应组件 | `EXTENSIONS[].renderer` 的集合 = 扩展型组件的集合（测试） |
| 每个组件都有定义 | `Record<ComponentKind, ComponentDefinition>`（类型） |
| 每个 chunk 都有归属 | `COMPONENT_REGISTRY[].chunk` ↔ `chunks.ts` 的键双向一致（测试）；构建脚本从 `chunks.ts` 取入口 |
| table、code 不是扩展 | 测试断言 `EXTENSIONS` 的 `renderer` 不含 `table`、`code` |
| 新组件漏写扩展 | 测试断言 `COMPONENT_REGISTRY` 的每个非标准键都被某个 `EXTENSIONS[].renderer` 引用 |

## 6. 组件的面

一个组件有 13 个面。新增或替换时按这张表逐面检查；右列是挡漏改的守卫（编号见 §11）。

| # | 面 | 写在哪 | 守卫 |
|---|---|---|---|
| 1 | 识别 | `extensions.ts` 的 `syntax` | 2、3 |
| 2 | 解析 | `blocks.ts` 分支 + `model.ts` 块类型 | 2 |
| 3 | 文本 | `model.ts` 的 `blockText`（按块类型查表，穷尽） | 2、10 |
| 4 | 定位 | 块 `sourceStartLine/EndLine`；行内节点 `line/column`；`MathBlock.texLine/texColumn` | 4 |
| 5 | 校验 | `validate/<id>.ts` + 正反 fixture | 5、6、14 |
| 6 | 说明 | `docs/extensions/<id>.md` | 7、8 |
| 7 | 外壳 | `components/registry.ts` 的能力位、`measure`、`degraded` | 9 |
| 8 | 视图与懒加载 | `render.tsx` 分派 + `chunk` + `rich/<id>/` | 9、12 |
| 9 | 降级 | `degraded` + `rich/fallback.tsx` 的使用 | 9 |
| 10 | 本地化 | `locale/*.json` 两种语言 + `componentLabel` 查表 | 13 |
| 11 | 签名 | `componentOf` 的签名分支 | 10、16 |
| 12 | 产物与体积 | `versions.json` 的 `engines`、chunk 体积门 | 12 |
| 13 | 守卫与 fixture | `test/` 与 `test/fixtures/` | 全部 |

面的依赖方向：1 → 2 → 3/4 → 5；7 → 8；11 依赖 3。改动上游面时下游面要一起过一遍。

## 7. 新增一个扩展

按面推进，每步都有验收：

1. **识别**：`extensions.ts` 加条目。验收：`active-markdown extensions` 索引里出现它（需要先跑构建生成产物，见第 8 步）。
2. **解析**：`blocks.ts` 加围栏/定界符分支，`model.ts` 加块类型。验收：`parseDocument` 对样例产出新块。
3. **文本与定位**：`blockText` 查表加一项（穷尽类型会强制），块上补 `sourceStartLine/EndLine`；行内构造补 `line/column`。验收：新增块能进 TOC/翻译/标注，且行号落在源文件内。
4. **校验（有语法时）**：写 `validate/<id>.ts`，在 `extensions.ts` 写 `validate`，放正反 fixture。验收：两种样例的退出码、诊断码、行号符合预期。
5. **说明**：写 `docs/extensions/<id>.md`。验收：H1 与 `title` 一致，源文件 ≤40 行。
6. **外壳与视图**：`components/registry.ts` 加一项（能力位、measure、degraded，需要重库或交互时加 `chunk`），在 `render.tsx` 加一条视图分支，在 `rich/<id>/` 写视图。验收：预览里能看到；没有该扩展的文档不多加载字节。
7. **本地化**：两种语言各加标签键；界面新文件要进 `locales.test.ts` 的 `SOURCES`。验收：键集一致、扫到的 key 双语齐全。
8. **构建**：重新生成 `assets/cli/`、`versions.json`、技能正文的扩展清单。验收：`git diff` 只有预期改动。
9. **测试**：`pnpm typecheck && pnpm test`。验收：全绿；CI 校验生成物无 diff。

第 5、6、7 步不是可选项。没有说明文件、没有组件定义、缺本地化，守卫会失败。

## 8. 替换一个扩展的实现

扩展换渲染引擎是正常演进，不是例外。

- **公开契约**：`id`、`syntax`、块语义、在普通 Markdown 里的降级形态、说明文件描述的写法。
- **要改**：`renderer` 指向的实现、`engines` 的版本、`rich/<id>/` 的视图、`chunk` 的体积、`versions.json`。
- **不改**：说明文件除版本行外不动；需要改变语法时，注册表、说明文件、解析器与守卫同一次更新，不保留旧围栏的兼容渲染。
- **校验器**：只有解析规则变化（不再被同一解析器接受）时才改，并在 fixture 与 `samples.ts` 同步。
- 替换后必须重跑守卫：围栏仍能产块、行内定界符仍带定位、说明文件的 H1 与类型表仍对得上。

## 9. 说明文件

- 位置 `docs/extensions/<id>.md`，构建时复制到 `assets/cli/extensions/` 并**注入一行版本信息**；源文件不写版本行。
  注入格式固定（无对应引擎时省略引擎段）：

  ```
  > 内置 <插件版本> · 引擎 <name> <version>[, <name> <version>]
  ```

- 结构：H1（与 `title` 一致）、用法、必要的语法规则与约束；从上游格式继承语法的扩展（如 mindmap）要把完整语法写进来，不能只留一句指针。
- 源文件 ≤40 行，注入后 ≤41 行。它直接进模型上下文，不二次总结。
- callout 的类型表与 `CALLOUT_TYPES` 逐项一致，由测试比对。
- 不教标准 Markdown，不写写作建议，不写实现细节（换实现时整份不动，除版本行外）。

## 10. 校验器

- 只给 `validate` 非空的扩展写；没有语法错误的构造（mindmap）不写。callout 不查语法，只查结构：标记位置与正文存在性。
- 输入：整份文档（校验器内部按块分派）；输出：诊断数组，每条含 `severity`、`code`、`line`、`column`、`message`。
- 块一律来自渲染器的 `parseDocument`——校验器不得另写解析器。
- 行号约定：
  - fenced 块（mermaid、mindmap、```` ```math ````）的内容第 1 行 = fence 行 +1，所以 `源行 = 块起始行 + 块内行`。
  - `$$…$$` 块必须带“公式首行/首列”，因为 `$$` 可能单独一行、也可能与公式同行。
  - 行内 `$…$` 必须在解析阶段写入 `line`、`column`：`mathInline` 规则把 `state.pos` 存进 `token.meta`，`blocks.ts` 用父 inline token 的 `content` 与块起始行换算。列号按行内内容计，列表/引用前缀会造成偏移，属可接受精度。
- 错误归一化（两种解析器都要覆盖，各有 fixture）：

| 引擎 | 行号 | 消息 |
|---|---|---|
| mermaid 老解析器 | `error.hash.line`（块内 1-based） | 去掉 `Parse error on line N:` 前缀、源码回显与插入符行，只留期望列表 |
| mermaid 新 langium 解析器 | 消息中的 `on line N, column M` | 去掉 `Parsing failed:` 前缀与位置段 |
| KaTeX | `error.position` 是**字符偏移**，按换行换算 | `error.rawMessage`（已不含前缀与位置后缀） |

- mermaid：先 `initialize(MERMAID_CONFIG)`，再 `detectType`，再对该类型跑 `samples.ts` 的自检，最后解析用户内容。
  自检失败 → `mermaid/unsupported-diagram`（warning）；`detectType` 抛错 → `mermaid/parse-error`。
- 尺寸：`mermaid.parse` 不检查 `maxTextSize`/`maxEdges`（实测），校验器自己判 `maxTextSize`；
  `maxEdges` 不判，写进承诺边界。
- 未知或无法校验的情况给 warning，不静默放过；不代表“通过”的块不得静默跳过。
- 消息只取单行，多行解析器输出压平。

## 11. 一致性守卫

以下测试是“同步更新”的执行机制，缺一不可（编号供 §6、§7 引用）：

1. 每个注册表条目都有说明文件；`docs/extensions/` 下没有游离文件。
2. 每条 `syntax` 都能被 `parseDocument` 识别：`fence` 与 `block-delimiter` 产出对应块；`inline-delimiter` 产出带
   `line`/`column` 的行内节点；`quote-marker` 用第一个规范类型产出 callout 块。
3. `EXTENSIONS[].renderer` 的集合等于扩展型组件集合；`table`、`code` 不出现在 `EXTENSIONS` 里。
4. 每个行内节点在行内公式上都有定位；`MathBlock` 有公式首行/首列（纯函数测试，不需要浏览器）。
5. `validate` 字段、`validate/<id>.ts`、正反 fixture 三者双向一致；没有 `validate` 的扩展没有校验器文件。
6. fixture 端到端：对合法/非法样例跑 `validate`，校验退出码、诊断 code、行列。
7. 说明文件 H1 与 `title` 一致；源文件 ≤40 行；callout 说明里的类型表与 `CALLOUT_TYPES` 一致；
   `mindmap` 说明覆盖纯文本的节点、引用 ID、样式、连接线、概要与转义规则，示例能被 `plaintextToMindElixir` 解析。
8. 生成物无 diff：`assets/cli/**`、`versions.json`、技能正文的扩展清单块。
9. `COMPONENT_REGISTRY[].chunk` 与 `chunks.ts` 的键双向一致；能力位、`measure`、`degraded` 全部显式；
   `capabilities.wrap` 是三态值之一且没有 `panelWrap`，带 `chunk` 的组件必须有降级形态。
10. `blockText`、`componentOf` 对组件型 `Block` 的每个类型都有分支（查表穷尽或 `never` 兜底）；
    `render.tsx` 的组件分派覆盖 `ComponentKind` 全部 6 种。
11. `src/format/` 无 DOM 与 React：tsconfig 的 lib 不含 DOM，源码禁词检查（`document`、`window`、`react`）；
    豁免 `validate/mermaid/engine.ts`，并断言该文件不 import `client/`。
12. 每个 `chunk` 的文件名与 `globalName` 在构建产物里都存在；体积门通过：`client.js` ≤1.5 MiB、
    每个 chunk ≤4 MiB、CLI 入口 `active-markdown.mjs` ≤2 MiB、CLI 引擎 `mermaid-check.mjs` ≤5 MiB。
13. `locale/*.json` 两种语言键集一致；`locales.test.ts` 扫到的每个 key 双语齐全，新增界面文件已加进 `SOURCES`。
14. `samples.ts` 覆盖当前 mermaid 注册的全部图类型：用 `getRegisteredDiagramsMetadata()` 枚举 id 比对，
    **不写死类型数量**。注册 id 与 `detectType()` 的返回值不一定相同（如 `classDiagram` → `class`），
    守卫先按别名归一化再比对；自检样例在装入垫片后的 Node 环境里全部能解析（守卫测试走与被测 CLI 相同的入口，
    自己装 DOM 全局，不复制垫片逻辑）。
15. 技能正文：含指令安装/更新与平台、命令复用、头脑风暴起草流程与 `/active-markdown` 触发说明；不含围栏标记、`> [!`、扩展字段说明；
    扩展清单块重新生成后无 diff。
16. 签名稳定：每个组件型块有 golden 测试（同内容同签名、改内容变签名、跨版本格式变更需显式更新并带迁移）。

## 12. 构建与产物

- `pnpm build` = `tsc` + `build-client` + `build-cli`。
- `assets/cli/`：`active-markdown.mjs`、`mermaid-check.mjs`、`bin/active-markdown`、`versions.json`、
  `extensions/*.md`；`assets/skill/`：底座技能正文与场景技能骨架。均入库。
- `package.json#files` 含 `assets`。
- 体积以构建实测为准：当前 mermaid chunk 3.32MB、mindmap chunk 333KB、math chunk 262KB；CLI 引擎实测约 3.8MB。
  CLI 入口不得包含 mermaid，客户端入口不得包含任何 chunk 的重库——体积门会失败。

## 13. 提交前检查表

- 新扩展或新实现已跑过构建，`assets/` 是新的。
- 说明文件与代码一致：H1、类型表、行数、版本行是注入的而非手写。
- 有校验的扩展有正反 fixture，`validate` 的退出码与 code 符合预期。
- 块文本、行号、行内定位三样齐全，TOC/翻译/标注不受影响。
- 组件表写了能力位、measure、degraded 与（必要的）chunk。
- 没有把格式细节写进场景技能或技能正文。
- `pnpm typecheck && pnpm test` 全绿。

## 14. 版本与兼容

- 扩展的 `id` 与 `syntax` 是公开契约，改动时注册表、说明文件、解析器与生成物同一次更新。
- 命令退出码只有 0/1；失败 code 与诊断 code 只增不改。
- 说明文件的版本行来自构建，不手写。
- 块模型新增字段（如 `texLine`）只加不改，旧字段语义不动。
- 签名格式变化必须带标注迁移；无迁移就保持签名格式。
