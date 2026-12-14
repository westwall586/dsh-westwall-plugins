# Callout

在引用块第一行写 `> [!type] 标题`，整段引用就变成 callout。`type` 不区分大小写。

```
> [!warning] 数据会丢失
> 先备份再操作。
```

- 标记必须在引用块第一行，`]` 之后到行尾是标题，可以留空。标题是短标签，正文从下一行带 `>` 开始写。
- 把整段话写在标记行上，它会全部成为标题，正文为空。
- 只有标题没有正文、标记不在首行、标记写在列表项或另一层引用里，`validate` 分别报 `callout/empty-body`、`callout/marker-not-first`、`callout/not-top-level`，都是 warning。
- 未知的 `type` 不报错，整块仍按普通引用渲染。
- 紧跟在 `]` 后的 `-` 或 `+` 是折叠语法，不算 callout。
- 可用类型与别名：

| 类型 | 别名 |
| --- | --- |
| `note` | — |
| `abstract` | `summary`、`tldr` |
| `info` | — |
| `todo` | — |
| `tip` | `hint`、`important` |
| `success` | `check`、`done` |
| `question` | `help`、`faq` |
| `warning` | `caution`、`attention` |
| `failure` | `fail`、`missing` |
| `danger` | `error` |
| `bug` | — |
| `example` | — |
| `quote` | `cite` |
> 内置 0.0.1
