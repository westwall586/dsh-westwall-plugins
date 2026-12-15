# 扩展、命令行与底座技能

> 状态：设计稿，已评审（2026-12-12）。开发以本文件与 [COMPONENTS.md](COMPONENTS.md) 为准；
> 两份文档冲突时，组件契约以 COMPONENTS.md 为准，命令契约以本文件为准。

## 1. 目标

1. 提供一条**全局命令**，回答两件事：某个扩展怎么写、一份 Markdown 里认识的扩展有没有语法错误。
   命令装到用户主目录，可被任意 harness 调用，**运行期不依赖 DSH**。
2. 提供一份 **bundled 技能**，仅在 DSH 内手工调用：安装或更新命令，说明它如何在其他技能里使用，并介绍用「头脑风暴」起草、成文的基本流程。
3. 渲染器、命令、校验器、技能、说明文档的扩展知识来自**同一份注册表**；新增或替换扩展时漏改会被测试挡住。

非目标：

- 不教标准 Markdown。front matter、标题、链接、表格、代码块都没有契约。
- 不做场景写作规范或文体指导；场景技能的内容约定不在本包。
- 不校验围栏里的 Mind Elixir 纯文本（mindmap）；callout 只做结构检查，不做语法检查。
- 不把渲染组件（table、code）暴露到命令行。
- 不提供 `--help`。参数少且无互斥，裸命令即完整用法。
- 不接管用户的 shell 配置：只在配置里写一段带标记的 PATH 块，移除时删掉，其他内容不动。

## 2. 名词与边界

| 词 | 含义 |
|---|---|
| 扩展（extension） | Active Markdown 相对标准 Markdown 增加的构造，目前四个 |
| 渲染组件（component） | 渲染器内部的块类型：table、code、callout、mermaid、mindmap、math；table 与 code 不是扩展 |
| 全局命令 | 安装到 `~/.dsh-active-markdown/` 的 `active-markdown` |
| 场景技能 | 用户与 Agent 一起编写的技能，落到 `~/.agents/skills/<name>/SKILL.md` |
| 底座技能 | 本包随附的 bundled 技能 `active-markdown`，只创建场景技能 |

当前扩展清单（注册表是权威，本表只是快照）：

| id | 语法 | 有校验 | 说明文件 |
|---|---|---|---|
| callout | `> [!type] 标题` | 是（结构） | `extensions/callout.md` |
| mermaid | ```` ```mermaid ```` | 是（mermaid） | `extensions/mermaid.md` |
| mindmap | ```` ```mindmap ```` | 否 | `extensions/mindmap.md` |
| math | `$…$` / `$$…$$` / ```` ```math ```` | 是（katex） | `extensions/math.md` |

“有校验”指该扩展有校验器。mindmap 的输入是 Mind Elixir 纯文本，只做围栏识别，不校验节点内容；callout 的标记本身是一段合法引用，没有解析器能判定的语法错误，所以只查结构（标记位置与正文存在性），不查语法。

## 3. 分层与依赖方向

```mermaid
flowchart TB
  L2["第二层 · 解析核心 src/format<br/>扩展注册表 · 解析 · 块模型 · 文本 · 定位 · 校验规则 · 引擎配置"]
  L3a["第三层 · 命令行<br/>assets/cli → ~/.dsh-active-markdown"]
  L3b["第三层 · 渲染器<br/>client/src/components + rich chunks"]
  L1["第一层 · 第三方库<br/>markdown-it / mermaid / katex / mind-elixir / linkedom"]
  L2 --> L3a
  L2 --> L3b
  L3a -- 注入引擎实例 --> L2
  L3b -- 注入引擎实例 --> L2
  L1 -.打包进.-> L3a
  L1 -.打包进.-> L3b
```

命令行入口的源码放在 `src/format/cli/`：它只消费核心层，不被核心层引用；放同一棵树是为了共享那份
“无 DOM” tsconfig 与相对导入。

四条硬规则：

1. **依赖单向**：`src/format/` 不 import `client/`；`client/` 与命令行入口都只 import `src/format/`。
2. **核心层无 DOM、无 React**：`src/format/` 里不出现 `document`、`window`、`react`。类型检查用一份不含 DOM lib 的 tsconfig 强制（见 §10）。
   唯一豁免是 `src/format/validate/mermaid/engine.ts`：它只打进 `mermaid-check.mjs`，必须在导入 mermaid 前装 DOM 全局。
   它不 import `client/`，也不进客户端产物。
3. **重库不静态进核心层**：`mermaid`（3.3MB）、`katex`（260KB）由上层注入，不在 `format` 里静态 import。否则客户端入口会把懒加载的 mermaid 拉进 `client.js`。
4. **同源的是版本与配置，不是 bundle**：`mermaid` 的 initialize 配置、`katex` 的选项、各库版本号都只在 `src/format/engines.ts` 写一次；两边各自打包自己的副本。

注册表的完整形状、组件的面清单与守卫见 [COMPONENTS.md](COMPONENTS.md)。

## 4. 扩展注册表

`src/format/extensions.ts` 是扩展的唯一事实来源，字段与约束见 [COMPONENTS.md §3](COMPONENTS.md)。
命令行只读 `id`、`title`、`summary`、`syntax` 与 `validate`（后者决定有没有校验器，`engines` 决定注入哪个引擎）；
`renderer` 对命令行不可见，也不出现在任何输出里。

三个面都由它生成：

| 面 | 生成方式 |
|---|---|
| `extensions` 索引 | 运行时按注册表顺序生成 |
| `extensions <id>` | 打印安装目录里 `extensions/<id>.md` 原文（版本行在构建期已注入） |
| `validate` | 按 `validate` 字段分派校验器，`engines` 决定注入哪个引擎 |

## 5. 全局命令契约

### 5.1 安装布局

```
~/.dsh-active-markdown/
  versions.json           # schema / 插件版本 / 各引擎版本（构建生成）
  active-markdown.mjs     # 入口，ESM，node >= 22.19
  mermaid-check.mjs       # 懒加载引擎：linkedom 垫片 + mermaid，只在出现 mermaid 块时载入
  bin/active-markdown     # POSIX sh 启动器，exec node 入口
  bin/active-markdown.cmd # Windows 启动器，cmd 与 PowerShell 通过 PATHEXT 解析
  extensions/
    callout.md
    mermaid.md
    mindmap.md
    math.md
```

- 安装目录固定。底座技能与场景技能模板写死它；换路径等于让已装的场景技能失效。
- **短名分两路生效**。交互终端靠安装脚本写进 shell 配置的 PATH 块：
  macOS/Linux 按 `$SHELL` 选 `~/.zshrc`、`~/.bashrc` 或 fish 的 `config.fish`，块首尾带标记，
  重复安装替换同一段，移除时删掉。Windows 不写注册表或用户环境变量，安装输出里给出要加入的目录。
- **agent 的 shell 靠宿主注入**。DSH 的子进程继承宿主进程的 PATH，且不读 rc，所以宿主半体在启动时
  把 `<安装目录>/bin` 前置进 `process.env.PATH`。这一步保证底座技能与场景技能直接写 `active-markdown` 就能解析。
  非 DSH 环境没有这一步，场景技能在解析失败时回退到 `"$HOME/.dsh-active-markdown/bin/active-markdown"`。
- 目录里没有 `SKILL.md`，不会被任何技能发现机制当成技能。
- 入口按自身位置定位 `extensions/` 与 `versions.json`（`new URL(..., import.meta.url)`），不依赖当前目录。
- `versions.json` 是唯一版本文件，不再单独写 `VERSION`：

```json
{
  "schema": 1,
  "plugin": "0.0.1",
  "engines": { "mermaid": "11.15.0", "katex": "0.16.47", "markdownit": "14.1.0", "linkedom": "0.18.15" }
}
```

启动器：

```sh
#!/bin/sh
set -eu
dir=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
command -v node >/dev/null 2>&1 || {
  echo '[env/node-missing] 找不到 node：请先安装 Node.js 22.19 或更高版本（启动器）' >&2
  exit 1
}
exec node "$dir/active-markdown.mjs" "$@"
```

### 5.2 命令与参数

```
active-markdown extensions [<id>] [--json]
active-markdown validate <path|-> [--json]
active-markdown --version
```

- 操作数至多一个，顺序即契约：第一个词是子命令，第二个词是操作数。
- `extensions` 无操作数打印索引，有操作数打印该扩展说明。
- `validate` 的操作数是文件路径或 `-`。`-` 表示读标准输入一次；若 `stdin` 是 TTY，
  不等待，直接 `[usage]` 失败（“无交互”优先于“读一次”）。
- `--json` 只与子命令连用，跟在子命令（及其操作数）之后；出现在 `--version` 上或任意位置之前是 `[usage]`。
- `--version` 输出单行版本号（等于 `package.json` 版本，无前缀）到 stdout，退出 0；它不读其他参数。
- 不提供 `--help`。无参数时输出一行错误加完整用法到 stderr，并以 `[usage]` 失败——裸命令就是用法页。
- 参数解析失败时，用法文本里给出可直接复制的命令；用法是固定的多行文本，不带动态内容。
- 路径原样使用，不展开 `~`，不做相对路径补全；`validate -` 之外不读 stdin。
- 不读 TTY、不等待确认、不读环境变量（`HOME` 由 shell 展开）。

### 5.3 输出通道与退出码

- **退出码二值**：0 成功（允许 warning），1 失败。失败类型只由 stderr 首行的 code 表达。
- **通道分离**：Markdown 说明、校验报告、JSON 走 stdout；失败类别与用法走 stderr。stdout 被重定向时，诊断不混入。
- **成功静默**：`validate` 没有诊断时 stdout 为空、退出 0；有 warning 时只打印 warning 行。`extensions` 成功时正常输出内容。
- **失败首行固定**：stderr 第一行是 `[code] 发生了什么：原因（位置）`，code 可枚举、可分支。
- 报告列出全部诊断，不截断；人类可读格式一条一行。
- 确定性：无时间戳、无颜色、无进度条、无耗时；同输入同输出。诊断顺序固定：行、列、code 依次升序，未知列排在本行末尾。

### 5.4 失败码表

| code | 触发条件 |
|---|---|
| `[validate/errors]` | 报告里至少一个 error。列在诊断之后，stderr 只有这一行摘要 |
| `[usage]` | 无参数、未知子命令、多余操作数、未知选项、未知扩展 id、`-` 且 stdin 是 TTY |
| `[io/read-error]` | 目标不存在、不是普通文件（目录、设备）、无读权限、读取中断；安装目录缺 `versions.json` 或缺该扩展的说明文件（装坏了，提示重装） |
| `[target/too-large]` | 输入超过 2 MiB（`2 * 1024 * 1024` 字节，UTF-8，文件与 stdin 同规则） |
| `[internal]` | 未预期异常。stdout 不写半份报告；stderr 带异常首行，不打印栈 |
| `[env/node-missing]` | 仅启动器：找不到 `node` |
| `[env/node-version]` | 仅入口：`node` 低于 22.19 |

`[validate/errors]` 是唯一“报告已产出但仍失败”的码；其余失败不产出报告。它的首行摘要固定为：

```
[validate/errors] 校验失败：<n> 个 error（报告已在 stdout）
```

### 5.5 人类可读格式

每条诊断一行，字段顺序固定，空格分隔，message 压成单行：

```
<line>:<column> <severity> <code> <message>
42:1 error mermaid/parse-error Expecting 'AMP', got 'EOF'
7:- warning mermaid/unsupported-diagram 该图类型无法在当前环境校验
```

- `line` 是源文件 1-based 行号，恒有值。
- `column` 是 1-based 列号；无法确定时输出 `-`。
- `severity` 取 `error` 或 `warning`。
- message 不含换行；多行解析器输出（mermaid PEG、KaTeX）压成单行。
- `extensions` 索引一行一条，字段用制表符分隔：`<id>\t<title>\t<summary>`，顺序即注册表顺序。
  `extensions <id>` 原样输出安装目录里的说明文件，含构建注入的版本行。

### 5.6 JSON 格式

`validate --json`：

```json
{
  "schema": 1,
  "ok": false,
  "diagnostics": [
    { "severity": "error", "code": "mermaid/parse-error", "line": 42, "column": 1, "message": "Parse error on line 3: Expecting 'AMP', got 'EOF'" }
  ]
}
```

`extensions --json`（索引）：

```json
{
  "schema": 1,
  "extensions": [
    { "id": "callout", "title": "Callout", "summary": "引用块开头的类型标记" }
  ]
}
```

`extensions <id> --json`：

```json
{ "schema": 1, "id": "mermaid", "title": "Mermaid", "summary": "…", "doc": "<说明文件原文，含构建注入的版本行>" }
```

- 成功时 `ok` 为 `true`、`diagnostics` 为空数组；`extensions` 没有 `ok` 字段（它没有“失败报告”的概念）。
- 不包含命令名、版本号、诊断总数、截断标记。
- `column` 未知时为 `null`。
- 失败时 stdout 仍然只有 JSON（若报告已产出），stderr 另有一行 `[validate/errors]`。

### 5.7 契约稳定性

`code`、JSON 字段名、`schema` 版本、退出码语义只增不改。新增 code 前先检查 [COMPONENTS.md §11](COMPONENTS.md) 的守卫是否覆盖它的 fixture。

## 6. 校验契约

### 6.1 输入与限制

- 输入按 UTF-8 解码；文件开头的 BOM 被忽略（不影响行号）；CRLF 与 LF 都按一行结束处理，行号按 `\n` 计数。
- 上限 2 MiB 字节；超限直接 `[target/too-large]`，不解析、不产出报告。
- 解析整份文档一次，复用渲染器的块模型：校验器看到的块边界与渲染器完全一致。
- 只校验 `validate` 字段非空的扩展；其余块原样跳过。

### 6.2 mermaid

校验器必须与渲染器使用**同一份配置**（`src/format/engines.ts`）：

```ts
export const MERMAID_CONFIG = {
  startOnLoad: false,
  securityLevel: 'strict',
  suppressErrorRendering: true,
  theme: 'base',
  maxTextSize: 20000,
  maxEdges: 500,
} as const
```

执行顺序与硬约束：

1. **先装 DOM 全局，再加载 mermaid**。`mermaid-check.mjs` 用 linkedom 造 `window`、`document`、
   `DOMParser`、`Node`、`Element`、`SVGElement`，然后 `await import('mermaid')`。
   顺序反了就有一批图类型报错（实测：无 DOM 时 classDiagram、stateDiagram、gantt、pie、journey、
   mindmap、timeline、quadrantChart、xychart、sankey 全部抛 `DOMPurify.addHook is not a function`）。
   esbuild 会把静态 import 提升到文件顶部，所以**入口必须用动态 import**，不能把垫片写在静态 import 之后。
2. `mermaid.initialize(MERMAID_CONFIG)`。`mermaid.detectType` 在 initialize 之前不可用。
3. 用 `detectType(code)` 判类型。它抛错（未知类型）时按 `mermaid/parse-error` 报——渲染器同样会失败，
   这不是环境问题。
4. 对判出的类型跑一次**自检**：解析 `samples.ts` 里该类型的最小合法样例，结果按类型缓存。
   自检失败说明该类型在当前环境无法校验，该块报 `mermaid/unsupported-diagram`（warning），不报语法错。
   样例本身由守卫保证在 CI 里能通过，所以自检失败只可能来自运行环境，不会掩盖样例写错。
5. 自检通过后解析用户内容。失败时归一化错误：

| 解析器 | 行号来源 | 消息来源 |
|---|---|---|
| 老解析器（flowchart、sequence、class…） | `error.hash.line`（块内 1-based） | `error.message`：去掉 `Parse error on line N:` 前缀、源码回显与插入符行，只留期望列表 |
| 新 langium 解析器（pie、requirement、venn…） | 消息里的 `on line N, column M` | 同上，去掉 `Parsing failed:` 前缀与位置段 |

JSON 里的 `message` 与人类可读格式一致，不带行号与源码回显——行号在独立字段里。

**行号换算**：fenced 块的内容第 1 行是 fence 行 +1，`hash.line` 是从内容第 1 行起算的 1-based 行号，
所以 `源行 = fence 行 + hash.line`（等价于 `块起始行 + 块内行`）。
`$$…$$` 块按公式首行换算，块模型必须带“公式首行”字段（见 §6.3）。列号：langium 消息带列号时用它，
否则给 `-`；不要用消息里的行号覆盖 `hash.line`（实测两者会差 1）。

**尺寸**：`mermaid.parse` 不检查 `maxTextSize`、`maxEdges`（实测：3.4KB 流程图通过，`maxTextSize: 200`
时仍通过）。所以校验器自己判：单个 mermaid 块内容超过 `MERMAID_CONFIG.maxTextSize` 字符 →
`mermaid/too-large`（error）。`maxEdges` 不判——它只作用于布局，判定需要图的内部结构，绑定 mermaid
内部实现不划算；这条写进承诺边界（§6.5）。

**惰性**：没有 mermaid 块时不加载 `mermaid-check.mjs`，不付 DOM 与解析器的启动成本。

### 6.3 math

选项与渲染器同源（`KATEX_OPTIONS`：`throwOnError: true`、`strict: 'ignore'`、`trust: false`、
`displayMode` 按行内/行间给）。两种形态都要覆盖：

| 形态 | 定位方式 |
|---|---|
| 行内 `$…$` | 行内节点带 `line`、`column`（见 COMPONENTS §6 定位面），KaTeX `ParseError.position` 是**字符偏移**（不是对象），加到 tex 起点即得列 |
| 行间 `$$…$$`、```` ```math ```` | 块模型带“公式首行”与“公式首列”，偏移内换行数换算成行 |

- 消息用 `error.rawMessage`（不含 `KaTeX parse error:` 前缀和位置后缀），压成一行。
- 行内公式的列号按行内内容计；该行位于列表或引用前缀里时可能与原始列号有偏移，这是可接受的精度，
  文档写明即可（见 §6.5）。
- 没有 `validate` 的扩展不写校验器；mindmap 不校验。

### 6.4 callout

callout 没有解析器能判定的语法错误，校验器只查结构；三条诊断都是 warning，`validate` 仍退出 0：

| code | 触发条件 |
|---|---|
| `callout/empty-body` | 解析出的 callout 没有任何正文块 |
| `callout/marker-not-first` | 标记出现在引用块首个内容行之后，整块按普通引用渲染 |
| `callout/not-top-level` | 合法标记位于列表项或另一层引用里的引用块首行；解析器只认顶层引用 |

- 行号是标记所在的源文件行；列号是原始行里 `[!` 的 1-based 位置，找不到时为 `-`。
- 以下情况不报：未知类型（§15 第 2 条）、`]` 后紧跟 `-`/`+` 的折叠语法、围栏代码块里的示例。
- 嵌套引用里的标记只报 `callout/not-top-level`，不再叠加 `callout/marker-not-first`。

### 6.5 承诺边界

**通过 = mermaid 与 math 能被对应解析器解析，且没有 error 级诊断。** callout 只产 warning，不改变退出码；这不等于渲染一定成功，具体不覆盖：

- `maxEdges` 超限（布局阶段才判定）；
- mindmap 与标准 Markdown 的排版问题；
- callout 只查标记位置与正文存在性，不查排版与标题内容；
- 渲染期资源失败（字体、图标、主题）；
- 行内公式在列表/引用前缀里的精确列号。

## 7. 底座技能

### 7.1 目标与缺口

底座技能只做三件事：安装或更新命令，说明命令如何在其他技能里使用，说明用「头脑风暴」起草、成文的基本流程和两种落地方式。它不创建场景技能，不替场景技能决定正式文档的结构、命名与写作风格。

默认模型在这件事上的失败方向：

| 缺口 | 表现 | 对应段落 |
|---|---|---|
| 不知道命令存在 | 不安装，凭记忆写扩展语法 | 前置检查 |
| 不确认就写主目录 | 直接覆盖安装目录与 shell 配置 | 安装检查点 |
| 装完不说明用法 | 用户拿到一行安装结果，不知道下一步 | 命令如何被其他技能使用 |
| 不知道可以用导图起草 | 先写普通 Markdown 大纲，或前面加了标题/front matter 导致无法在「头脑风暴」里编辑 | 用「头脑风暴」起草文档 |
| 把格式抄进技能 | 把围栏、类型表抄进别的技能正文 | 不做 |

### 7.2 形态与文件

- 名称 `active-markdown`（`/active-markdown`）。宿主半体注册一个 bundled provider：
  `source: 'bundled'`、`rank: BUNDLED_SKILL_RANK`、`invocation: { modelInvocable: false, userInvocable: true }`。
  复用现有插件，不新增 bundle 行。
- 源文件是标准的 `skill/active-markdown/SKILL.md`，带 frontmatter：`name`、`description`、`disable-model-invocation: true`。
- 构建把 `skill/` 复制到 `assets/skill/`，再替换 `assets/skill/active-markdown/SKILL.md` 标记区里的版本与扩展清单。
  `skill/` 不随包分发，`assets/` 入库。
- provider 读 `assets/skill/active-markdown/SKILL.md`，解析 frontmatter，只把正文作为 `content` 交给模型，
  frontmatter 不进上下文。`invocation` 由 `disable-model-invocation` 推导。
- provider 不引入 `@deepseek-ai/dsh-skill`：候选与定义按结构化类型声明，rank 600 写成本地常量并注明来源。
- 注册用 `ctx.inject(['skills'], …)`。服务不存在时跳过；正文读不出来时 `list` 返回空、`get` 返回 undefined，
  不弄崩技能目录。
- 技能里的安装脚本用相对路径指向插件 `assets/`，因此只支持随插件分发；只把 `SKILL.md` 复制到
  `~/.agents/skills/active-markdown/` 时安装命令不可用。

### 7.3 正文结构

1. 一句定位：安装或更新命令，说明如何在其他技能里复用；写清触发手势 `/active-markdown`。
2. 前置检查：`node "<技能目录>/../../install.mjs" --status`，读 `installed`、`bundled`、`target`。
   相等就跳到第 5 步；`null` 进入安装；不等则交给用户决定。
3. 安装或更新（检查点）：说明目标目录、体积和 PATH 配置（见平台），用户确认后运行 install；
   随后复验 `installed` 等于 `bundled`。`[install/failed]` 原样转述并停；`[install/warn]` 说明终端短名可能缺失。
   移除只在用户明确要求时做，同样先确认。
4. 平台：macOS/Linux 写 shell rc；Windows 给目录让用户自己加。
5. 命令如何被其他技能使用：三步——前置 `active-markdown --version`、取格式 `active-markdown extensions`、
   写完 `active-markdown validate <文件>`。说明写法由那个技能决定，格式细节在 `extensions` 的输出里，不抄进正文。
6. 用「头脑风暴」起草文档：这是头脑风暴模式下的特有格式，用 `active-markdown extensions mindmap` 的语法把整份提纲写成一个以 `- ` 开头的 `.md` 文件，不加标题、front matter 或 `mindmap` 围栏；与用户讨论，讨论中用户可能在 Markdown 视图（源码编辑）或「头脑风暴」里直接改文件，继续前重新读取；结束后由场景技能选择把同一份文件改写成正式文档（不能以 `- ` 开头），或保留提纲、另开 Markdown 写正式文档。这里只做功能说明，不抄语法、不替场景技能规定写作规范。
7. 不做：不创建场景技能、不替场景技能决定正式文档的结构与写作风格、不教标准 Markdown、不抄扩展语法。

### 7.4 自查

安装分支结束后：

1. `--status` 的 `installed` 等于 `bundled`。
2. 没有把 `[install/failed]` 或 `[install/warn]` 当成成功。
3. 安装前说明过目标目录与体积并得到确认；移除前同样确认。

正文边界：

4. 正文没有扩展语法、类型表与字段说明。
5. 正文不包含创建技能的步骤或模板。
6. 正文说明头脑风暴起草、讨论、成文的两条路径，说明不用围栏且正式文档不以 `- ` 开头，并明确选择由场景技能或用户决定。

## 8. 安装、版本与卸载

- 默认不安装。底座技能在用户确认后执行安装；没有 DSH 或不想走技能的人，手工运行同一个脚本。
- 安装脚本是包内的一份源码：`assets/install.mjs`，不进安装目录，不参与构建生成。
  它的源是包内 `assets/cli/`，目标是 `~/.dsh-active-markdown`（可用 `--target` 覆盖，或设 `DSH_ACTIVE_MARKDOWN_HOME`，供测试与自定义位置）。
- 子命令：
  - `install`：安装或更新，幂等。
  - `remove`：删除目标目录，缺失时视为已移除。
  - `--status`：输出 JSON `{"installed": <版本|null>, "bundled": <版本>, "target": "<路径>"}`，不改动磁盘。
- **安装是原子替换**：先复制到 `<target>.installing-<pid>/`，成功后把现有目录改名为 `<target>.old-<pid>`、
  把临时目录改名为目标、再删备份；任一步失败就删除临时目录并报错，不留半份产物
  （`mermaid-check.mjs` 有 3.8MB，写到一半就坏）。不能直接把临时目录 rename 到非空目录上。
- 幂等：重复安装的结果是同一份内容；目标目录里不存放用户数据，替换不会丢东西。
- 版本比对由底座技能做：读 `--status` 的 `installed` 与 `bundled`，不一致时提示更新，不自动写盘。
- 移除删目标目录与 shell 配置里的 PATH 块，不碰 `~/.agents/skills/`；插件卸载也不自动删除命令。
- 不提供设置页。插件设置页只保留阅读相关配置。
- 非 DSH 环境：包内 `assets/cli/` 就是同一份产物，README 给一行脚本命令；也可以手工复制。
- 包 `README.md` 增加一节用户视角的说明：安装/更新/移除、短名的两种生效方式、卸载后命令不再可用；不写内部设计。
- macOS 与 Linux 由安装脚本写 shell rc 的 PATH 块；Windows 提供 `active-markdown.cmd` 启动器，安装脚本不改 PATH，按输出提示手动加入。

## 9. 构建与产物

`pnpm build` 在现有 `tsc + build-client` 之后增加 `node tools/build-cli.mjs`，产物写到 `assets/cli/`，
目录结构与 §5.1 一一对应：

1. esbuild 把 `src/format/cli/index.ts` 打成 `active-markdown.mjs`：`platform: 'node'`、`format: 'esm'`、
   `target: 'node22'`、minify，除 `./mermaid-check.mjs` 外全部内联。
2. esbuild 把 `src/format/validate/mermaid/engine.ts` 打成 `mermaid-check.mjs`：内联 linkedom 与 mermaid，
   入口先装 DOM 全局再动态导入 mermaid（§6.2）。
3. 复制 `tools/cli/active-markdown` 到 `assets/cli/bin/`，`chmod 755`。
4. 生成 `versions.json`：插件版本取 `package.json`，引擎版本取已安装包的 `package.json`。
5. 复制 `docs/extensions/*.md` 到 `assets/cli/extensions/`，并在末尾注入一行版本信息
   （格式见 [COMPONENTS.md §9](COMPONENTS.md)；源文件不写版本行，所以 §5.2 的“原文输出”成立）。
6. 把 `skill/` 复制到 `assets/skill/`，再替换 `assets/skill/active-markdown/SKILL.md` 的标记区
   （插件版本与扩展清单），标记区之外不生成。
7. 体积门：`active-markdown.mjs` ≤ 2 MiB、`mermaid-check.mjs` ≤ 5 MiB，超限让构建失败
   （防止有人把 mermaid 静态打进入口）。

产物形态：

- `assets/install.mjs` 是手写源码，`build-cli` 只写 `assets/cli/`，不碰它。
- `lib/` **不含 `src/format/`**：根 `tsconfig.json` 的 `exclude` 掉它，避免发布后的 `lib/` 引用
  devDependency（`markdown-it`）。`src/format/` 的类型检查由自己的 tsconfig 与 client tsconfig 覆盖（§10）。
- `assets/cli/`、`assets/skill/` 入库，CI 的 `git diff --exit-code -- packages` 校验重新生成后无 diff。
- `package.json#files` 增加 `assets`（`docs` 已在其中）。

## 10. 类型检查与 CI

三份 tsconfig，各管一段：

| 文件 | 覆盖 | 作用 |
|---|---|---|
| `tsconfig.json`（宿主） | `src/**`，排除 `src/format` | `lib/` 产物，不引入 format |
| `client/tsconfig.json` | `client/src` + `../src/format` | 渲染器与共享核心（带 DOM lib） |
| `src/format/tsconfig.json` | `src/format`，继承 `tsconfig.base.json` | 核心层**无 DOM**的强制检查：`lib` 只有 `ES2023`，`noEmit` + `allowImportingTsExtensions` |

基础配置已经是 `lib: ["ES2023"]`、`skipLibCheck: true`、`types: ["node"]`，所以核心层可以用
`Object.assign(globalThis, { window, document, ... })` 注入垫片、而不必为它打开 DOM lib。
第三方声明里出现的 DOM 类型由 `skipLibCheck` 跳过，不会放宽这条约束。

`typecheck` 脚本跑这三份；CI 跑 `pnpm -r --if-present build` 后校验生成物无 diff，再跑测试。
源码级另加禁词检查（`document`、`window`、`react`），挡住用 `as any` 或 `globalThis` 绕过类型检查的写法。

## 11. 守卫（与命令相关的部分）

完整清单在 [COMPONENTS.md §11](COMPONENTS.md)。与命令行直接相关的四条：

1. 每个注册表条目都有说明文件，`docs/extensions/` 下没有游离文件。
2. 说明文件源 ≤40 行，注入版本行后 ≤41 行；H1 与 `title` 一致。
3. 有 `validate` 的扩展必须有正反 fixture，`validate` 端到端跑出预期的退出码、code、行列。
4. `assets/cli/**`、`versions.json`、技能正文的生成块重新生成后无 diff。

## 12. 端到端用法

1. 用户发送 `/active-markdown`，按提示安装或更新命令。
2. 用户或别的工具写一个场景技能，例如 `codebase-reader`，按 §7.3 第 4 步的三步调用命令。本技能不生成它。
3. 场景技能落到 `~/.agents/skills/codebase-reader/`，下一次会话即可用 `/codebase-reader` 调用。
4. 每次调用：先检查命令版本，再取格式，生成文档后校验。
5. 在别的 harness 里：命令提供检查、格式与校验，底座技能不参与（它只存在于 DSH 的插件里）。

场景技能的文件内容就是 §7.4 的骨架，填上名称、描述与写作约定；不在两个地方各写一份。

## 13. 风险与取舍

| 风险 | 处理 |
|---|---|
| mermaid 在 Node 无 DOM 时解析失败 | 打包 linkedom 垫片，且必须在 mermaid 模块求值前装好全局；每类型自检兜底，失败降级为 warning 而不是假语法错 |
| 校验器与渲染器配置漂移 | `MERMAID_CONFIG`、`KATEX_OPTIONS` 只在 `src/format/engines.ts` 写一次，两个消费者都引用 |
| `parse` 不检查尺寸上限 | 校验器自己判 `maxTextSize`；`maxEdges` 明确不判，写进承诺边界 |
| 说明文件手写后与代码漂移 | H1、callout 类型表、行数、生成块都有测试比对 |
| 全局副本落后于插件 | 技能用 `--status` 比对已装与内置版本；场景技能前置检查兜底 |
| 命令变大 | 入口与 mermaid 校验拆两个文件，按需加载；体积门挡住误内联 |
| 非交互 shell 不加载 PATH | 宿主启动时把 bin 目录前置进 `process.env.PATH`；非 DSH 环境回退绝对路径 |
| 解释器版本不一致 | 命令与渲染器同包发布，`versions.json` 同源 |
| 标准 SKILL.md 的 frontmatter 被当正文送进上下文 | provider 解析并剥离；测试断言正文不以 `---` 开头 |

## 14. 分期

1. **P1** 抽 `src/format/`（含 `extensions.ts`、`engines.ts`）与 `client/src/components/`，客户端改为引用；
   行为零变化，现有测试全绿，三份 tsconfig 到位。
2. **P2** 命令行：`extensions`、`validate`、JSON、fixture、打包脚本、体积门。
3. **P3** 安装脚本：`install` / `remove` / `--status`，原子替换与测试，README 一段。
4. **P4** 底座技能：provider 注册、标准 SKILL.md、生成块。
5. **P5** 示例场景技能（不在本技能内生成）与端到端验收；两份维护文档随实现更新。

## 15. 已定口径

1. 非 DSH 环境里“安装或更新”只检查并提示，不给命令另设发布渠道。
2. callout 未知类型不校验、不给 warning，按普通引用渲染。
3. 命令随插件同版本发布，`--version` 等于插件版本；版本比对以 `--status` 为准。
4. 安装由底座技能触发，不提供设置页。
