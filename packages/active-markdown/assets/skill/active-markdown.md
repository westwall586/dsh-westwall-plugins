安装或更新 `active-markdown` 命令，或创建调用它的场景技能。用户发送 `/active-markdown` 时加载本技能。

<!-- begin:extensions -->
本技能随插件 0.0.1 发布，支持的扩展：callout、mermaid、markmap、math。
<!-- end:extensions -->

## 前置

`<skill_resources>` 给出本技能的资源目录。安装脚本在它上一级的 `install.mjs`，场景技能骨架是 `scenario-skill.md`。

运行：

```
node "<资源目录>/../install.mjs" --status
```

输出一个 JSON 对象：

- `installed`：已装版本，未安装是 `null`。
- `bundled`：本技能内置的版本。
- `target`：安装目录，默认 `~/.dsh-active-markdown`。

| 条件 | 处理 |
|---|---|
| `installed` 等于 `bundled` | 命令可用，进入分诊 |
| `installed` 是 `null` | 未安装，先完成安装 |
| `installed` 与 `bundled` 不等 | 可更新或重装，交给用户决定 |

命令统一写 `active-markdown`。DSH 在插件启动时把 `<target>/bin` 前置进子进程 PATH，裸名应当可用。`command -v active-markdown` 失败时改用绝对路径 `"<target>/bin/active-markdown"`，并告诉用户 DSH 的 PATH 注入没生效。

## 分诊

先读用户这一条消息：

- 说了安装、更新、装命令：只做安装。
- 说了创建、写一个场景技能：做创建；命令不可用时先安装。
- 都没有说清：问一次，等回答再动手。

```
你想做哪一件？
1. 安装或更新命令行
2. 创建场景技能
```

## 安装或更新

安装写用户主目录，先确认：

```
将把 active-markdown 命令装到 <target>，约 4MB。
安装会更新 shell 配置里的 PATH 块；Windows 不自动改 PATH。
确认后开始。
🔴 请确认：
```

确认后运行：

```
node "<资源目录>/../install.mjs" install
```

成功时 stdout 是一行 `installed <版本> -> <target>`。

- stdout 或 stderr 出现 `[install/failed]`：把该行原样告诉用户，停下。
- 出现 `[install/warn]`：安装成功但 shell 配置没写上。告诉用户终端里可能没有短名，DSH 内不受影响。

然后重新运行 `--status`，`installed` 必须等于 `bundled`。不等就说安装失败，把两次输出贴给用户，停下。

用户明确要求移除时才做，先确认，然后运行：

```
node "<资源目录>/../install.mjs" remove
```

## 创建场景技能

创建前，`installed` 必须等于 `bundled`。不满足就先完成安装。

### 访谈

一次问一个问题，等回答后再问下一个。

1. 场景名与一句话描述。
2. 这个场景的写作约定。用户没有就记“无”，不替用户发明。
3. 触发方式：
   - 模型触发：模型按 description 自行判断何时使用。
   - 用户触发：只有用户输入 `/<name>` 时使用。

### 写文件前确认

```
将创建场景技能 <name>，写入 <路径>。
描述：<description>
触发方式：<模型触发 / 用户触发>
写作约定：<用户原话摘要，或“无”>
🔴 请确认：
```

路径规则：

1. 默认 `~/.agents/skills/<name>/SKILL.md`。
2. 写入被沙箱拒绝时，向用户申请更宽权限。
3. 用户不同意，改用项目级 `.agents/skills/<name>/SKILL.md`，并在确认时说明作用范围只限当前项目。
4. 两种路径都不可用就停，不写到别处冒充完成。

### 写文件

复制 `<资源目录>/scenario-skill.md`，只改这几处：

1. `name`：与目录名一致，kebab-case，匹配 `^[a-z0-9]+(?:-[a-z0-9]+)*$`，不超过 64 字符。
2. `description`：模型触发写“做什么 + 什么时候用”；用户触发只写“做什么”。
3. 用户触发时在 frontmatter 加一行 `disable-model-invocation: true`。
4. `## 写作约定`：放用户原话。用户没有，连标题一起删掉这一节。
5. `<最低版本>`：换成 `--status` 的 `bundled` 值，写成具体版本号，不写区间，不写 `latest`。

「前置」「格式」「校验」三段的命令、路径、退出码不改写。

### 自查

创建完成后逐条核对，任一条不满足就改到满足再交付。

1. 目录名与 `name` 一致，符合命名规则。
2. frontmatter 只有 `name`、`description`；用户触发时有 `disable-model-invocation: true`。
3. 「前置」段检查版本并写了具体最低版本；「格式」段调用 `active-markdown extensions`；「校验」段调用 `active-markdown validate`。
4. 全文没有围栏标记、callout 类型表、扩展字段说明。
5. 「写作约定」来自用户原话，或整节不存在。

## 平台

- macOS / Linux：安装脚本按 `$SHELL` 往 `~/.zshrc`、`~/.bashrc` 或 fish 的 `config.fish` 写 PATH 块，重开终端生效。
- Windows：安装脚本不改 PATH，只在输出里给出目录。让用户把 `<target>\bin` 加进用户 PATH，或直接用该目录里的 `active-markdown.cmd`。

## 不做

- 不生成文档内容，不替用户写正文。
- 不教标准 Markdown。
- 不把扩展语法、类型表、字段说明抄进场景技能。
