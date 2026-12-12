---
name: active-markdown
description: 安装或更新 active-markdown 命令，并说明它如何在其他技能里使用。
disable-model-invocation: true
---

安装或更新 `active-markdown` 命令，并说明它如何在其他技能里复用。

<!-- begin:extensions -->
本技能随插件 0.0.1 发布，支持的扩展：callout、mermaid、markmap、math。
<!-- end:extensions -->

## 前置

本技能目录由 `<skill_resources>` 给出。安装脚本在它的上两级：`<技能目录>/../../install.mjs`。

运行：

```
node "<技能目录>/../../install.mjs" --status
```

输出一个 JSON 对象：

- `installed`：已装版本，未安装是 `null`。
- `bundled`：本技能内置的版本。
- `target`：安装目录，默认 `~/.dsh-active-markdown`。

| 条件 | 处理 |
|---|---|
| `installed` 等于 `bundled` | 命令可用，跳到「命令如何被其他技能使用」 |
| `installed` 是 `null` | 未安装，先完成安装 |
| `installed` 与 `bundled` 不等 | 可更新或重装，交给用户决定 |

命令统一写 `active-markdown`。DSH 在插件启动时把 `<target>/bin` 前置进子进程 PATH，裸名应当可用。`command -v active-markdown` 失败时改用 `"<target>/bin/active-markdown"`，并告诉用户 DSH 的 PATH 注入没生效。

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
node "<技能目录>/../../install.mjs" install
```

成功时 stdout 是一行 `installed <版本> -> <target>`。

- stdout 或 stderr 出现 `[install/failed]`：把该行原样告诉用户，停下。
- 出现 `[install/warn]`：安装成功但 shell 配置没写上。告诉用户终端里可能没有短名，DSH 内不受影响。

然后重新运行 `--status`，`installed` 必须等于 `bundled`。不等就说安装失败，把两次输出贴给用户，停下。

用户明确要求移除时才做，先确认，然后运行：

```
node "<技能目录>/../../install.mjs" remove
```

## 命令如何被其他技能使用

其他技能按三步调用，本技能不生成它们：

1. 前置检查：`active-markdown --version`。缺失或低于它要求的最低版本时停下。
2. 取格式：`active-markdown extensions`；需要某个扩展的说明时用 `active-markdown extensions <id>`。
3. 校验：写完后 `active-markdown validate <文件>`，退出码 0 才交付，非 0 按 stderr 首行的 code 修正。

写法由那个技能决定。扩展语法、类型表与字段说明都在 `extensions` 的输出里，不要抄进技能正文。

## 平台

- macOS / Linux：安装脚本按 `$SHELL` 往 `~/.zshrc`、`~/.bashrc` 或 fish 的 `config.fish` 写 PATH 块，重开终端生效。
- Windows：安装脚本不改 PATH，只在输出里给出目录。让用户把 `<target>\bin` 加进用户 PATH，或直接用该目录里的 `active-markdown.cmd`。

## 不做

- 不创建技能，不写 `~/.agents/skills/`。
- 不生成文档内容，不替用户写正文。
- 不教标准 Markdown，不把扩展语法抄进正文。
