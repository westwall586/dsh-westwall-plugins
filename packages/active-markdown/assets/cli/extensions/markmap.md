# Markmap

用 `markmap` 或 `mindmap` 围栏写思维导图，围栏内是普通 Markdown 大纲：标题与列表的层级就是节点层级。

```markmap
# 根节点
## 分支一
- 叶子
## 分支二
```

- 两种围栏等价：`markmap` 是规范写法，`mindmap` 是别名。
- 内容按 Markdown 标题与列表解析，任何合法 Markdown 都能成为思维导图。
- 不校验内容；节点过多或过深只影响可读性，不算错误。
> 内置 0.0.1
