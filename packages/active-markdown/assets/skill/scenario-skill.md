---
name: <name>
description: <description>
---

## 前置
运行 `active-markdown --version`。命令不存在或版本低于 <最低版本> 时，先让用户执行 `/active-markdown` 安装或更新，不要继续。

## 写作约定
<用户原话；没有则连同本节标题一起删掉>

## 格式
写文档前运行 `active-markdown extensions` 取扩展清单。
需要一个扩展的说明时运行 `active-markdown extensions <id>`。

## 校验
写完后运行 `active-markdown validate <文件>`。
退出码 0 才交付；非 0 时按 stderr 首行的 code 修正后重跑。
