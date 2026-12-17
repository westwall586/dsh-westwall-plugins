# Web Profiles 使用手册

> **状态：草稿。** 尚未发布；推荐用本地目录或 GitHub 固定提交安装。

在 DSH Desktop 里管理多个隔离的 Web profile 要记端口、敲命令，关掉 Desktop 后实例是否还在也说不准。侧栏的「Web Profiles」把它们列成可启动、停止、打开和删除的本地服务；用「启动」拉起的实例在 Desktop 退出后继续运行，重开 Desktop 仍能看到并控制它。它只读写自己的控制台配置和运行目录，不改 DSH 源码，也不碰 `desktop` profile。

## 快速开始

1. 安装到 Desktop 使用的 profile（Web 版把 `desktop` 换成 `web`）：

   ```sh
   dsh plugin --profile desktop add link:/绝对路径/packages/web-profiles
   ```

2. 重启 DSH Desktop，或重新加载插件。
3. 点左侧栏的「Web Profiles」，预期看到当前已有的 Web profile（内置 `web` 和自定义的 Web profile）。首次打开会给还没有端口的 Web profile 分配一个空闲端口。
4. 点右上角「新建 Web Profile」，填写英文名、端口和描述，点「创建 Profile」。新行应为「已停止」，不会自动启动。

## 配置

控制台只使用一份配置文件，没有单独的设置页。

| 文件 | 内容 |
| --- | --- |
| `$DSH_HOME/config/dsh-web-profiles.json` | 每个 Web profile 的端口和描述。没有条目的已有 Web profile 首次出现在列表时会自动分配一个空闲端口。 |
| `$DSH_HOME/state/dsh-web-profiles/` | 运行锁、运行记录、心跳、受保护的登录地址和脱敏日志。不要手动改这里的文件。 |

英文名创建后不能改；端口和描述可以随时在行尾的 ⋯ →「编辑」里修改，下一次启动生效。端口必须是 1024–65535 的整数，且不能和其他 Web profile 重复。

## 日常使用

### 新建与编辑

点「新建 Web Profile」，填写英文名（字母、数字、点、下划线和连字符，最长 48 个字符）、端口和可选的描述（最长 80 个字符）。端口旁的「自动选择」会找一个当前空闲的端口。英文名、端口重复或在端口被占用时，错误直接显示在对话框里，不会创建目录。

已有 profile 的「编辑」入口在行尾的 ⋯ 菜单里，可改端口和描述。运行中、启动中、停止中不能编辑。

### 启动、打开与停止

- 「已停止」或「异常」的行，第一格是「启动」或「重试启动」。启动需要等 30 秒内打出登录地址才算成功；启动中显示旋转状态，可点第一格「取消启动」。
- 「运行中」后，点英文名或第二格「打开」会在系统默认浏览器打开该实例的登录地址。地址只在点击时临时取得，不写进列表、日志或提示。
- 「运行中」时第一格是「停止」。停止先让 DSH 正常退出，最多等 10 秒，超时强制结束；结束后登录地址立即失效。
- 同一 profile 同一时间只会有一个托管实例。重复启动（包括另一份 Desktop 窗口或复制的命令）会被拒绝。

### Desktop 关闭或重启之后

用面板「启动」的实例由独立的 Runner 托管，不跟 Desktop 的生命周期走。关闭或重启 Desktop 后，实例继续运行；重新打开 Desktop 和「Web Profiles」会按运行记录、心跳和端口重新显示它，可以继续打开、停止和查看日志。进入 Desktop 不会自动启动或停止任何 profile。

同一个 profile 的端口如果被未托管的进程占用（例如你在终端里直接执行了 `dsh --profile <name> --port <port>`），行会提示「被未托管进程占用」，启动会报端口冲突。控制台不会接管或停止这类进程。

### 复制命令

「已停止」或「异常」的行可以点右侧第三格的「复制命令」图标。命令使用当前安装的绝对路径，不需要往 `PATH` 里加任何东西，也不含 token。

在终端执行后，它以 Runner 的前台模式运行：日志直接显示在终端，控制台里同时能看到「启动中 → 运行中」、打开和停止。按 `Ctrl+C`、关闭终端或收到 `SIGTERM` / `SIGHUP` 会走正常停止流程。需要关掉终端和 Desktop 后仍然运行，请用面板第一格的「启动」。

### 日志与删除

⋯ →「查看日志」打开右侧抽屉，显示当前或最近一次运行的最近 200 行日志，每 2 秒刷新。日志里的 token 会被替换为 `••••`。关闭抽屉不影响运行。

⋯ →「删除」只对自定义 Web profile 开放；内置 `web` 不能删除。删除前必须停止，确认框写的是即将永久删除的 profile 目录。删除会移走该目录及其中所有插件、配置和数据，并从控制台配置中移除其端口和描述，不可撤销。

## 故障排查

| 现象 | 先查 |
| --- | --- |
| 「端口已被占用」或「被未托管进程占用」 | 先用占用端口的程序停掉，或在 ⋯ →「编辑」里换一个端口。直接运行的 `dsh --profile ...` 不归控制台管理。 |
| 「心跳中断，端口仍被占用」 | Runner 可能已经退出，但 DSH 子进程仍在占用端口。先看日志；确认并结束占用端口的进程后点「重试启动」。控制台不会自动强杀。 |
| 「登录地址不可用，请重新启动该 Profile」 | 该进程的登录地址文件缺失或校验失败。点第一格停止，再启动一次换新的登录地址。 |
| 浏览器返回 401 | 用面板的「打开」重新进入；或在控制台停止后重新启动该 profile。 |
| 关闭终端后实例跟着停了 | 复制命令是前台模式。要长期运行请用面板的「启动」。 |
| 启动后日志停在某处、30 秒后变成「异常」 | 看日志末尾的 DSH 输出；常见原因是 profile 里的插件加载失败或端口冲突。 |

## 卸载与清理

先停止所有由「Web Profiles」托管的实例，再移除插件：

```sh
dsh plugin --profile desktop remove @westwall/dsh-web-profiles
```

卸载不会停止已经运行的 Runner，也不会删除已经创建的自定义 profile。需要清理时，可在还在运行时用面板停止，然后删除 `$DSH_HOME/state/dsh-web-profiles` 和 `$DSH_HOME/config/dsh-web-profiles.json`（后者只属于本插件）。自定义 profile 的目录只有在「删除」或手动删除时才会消失。重启 Desktop 后，如果还装回插件，会读取剩余的运行记录。

## 相关链接

- 作者主页 [github.com/westwall586](https://github.com/westwall586)
- 插件仓库 [dsh-westwall-plugins](https://github.com/westwall586/dsh-westwall-plugins)

### 更多插件

更多插件见 [dsh-westwall-plugins](https://github.com/westwall586/dsh-westwall-plugins)。固定提交安装。

```sh
dsh plugin --profile desktop add \
  "git+https://github.com/westwall586/dsh-westwall-plugins.git#<commit>&path:/packages/web-profiles"
```

### 维护者文档

- [架构与生命周期](docs/ARCHITECTURE.md)
- [插件文案与图标规范](../../docs/PLUGIN-GUIDE.md)

### 许可

Apache-2.0，见仓库 LICENSE。
