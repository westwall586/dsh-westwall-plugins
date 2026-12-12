# Mermaid

用 `mermaid` 围栏包住一段完整的 Mermaid 图定义，围栏内第一行是图类型关键字。

```mermaid
flowchart TD
  A[开始] --> B[结束]
```

常见图类型：`flowchart`、`sequenceDiagram`、`classDiagram`、`stateDiagram-v2`、`erDiagram`、`journey`、`gantt`、`pie`、`quadrantChart`、`requirementDiagram`、`gitGraph`、`mindmap`、`timeline`、`sankey-beta`、`xychart-beta`。

约束：

- 围栏标记只写 `mermaid`，不要写其他语言名。
- 内容必须是当前 Mermaid 版本能解析的图；语法错误会让整份文档校验失败，并给出行号。
- 单个图的源码上限为 20000 个字符，超出按错误报告。
> 内置 0.0.1 · 引擎 mermaid 11.15.0
