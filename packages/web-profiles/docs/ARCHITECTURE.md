# Web Profiles 架构

## 边界

| 层 | 文件 | 职责 |
| --- | --- | --- |
| 宿主服务 | `src/index.ts` | 用 `TypertRemoteService` 把 `webProfiles` 暴露为 Remote；只做接线。 |
| 控制面 | `src/controller.ts` | 列表、创建、编辑、删除、启停、打开、日志、命令；串行化所有写操作；判断状态与动作。 |
| 独立 Runner | `src/runner.ts` | 每个实例一个进程；拿锁、派生 DSH、写状态与心跳、捕获登录地址、脱敏日志、处理停止。复制命令跑的就是它。 |
| 浏览器半体 | `client/src/**` + 构建出的 `client.js` | 侧栏入口、带 DSH_HOME 列的面板、对话框、日志抽屉；只通过 Remote 调控制面。 |
| 纯规则 | `contract.ts`、`state.ts`、`validate.ts`、`launch-url.ts`、`redact.ts`、`runtime.ts`、`ports.ts`、`config.ts`、`discovery.ts`、`network.ts`、`dsh-home.ts` | 可单测的数据结构、状态投影与校验；`network.ts` 枚举本机非回环 IPv4 地址并判断 `--host` 字面量；`dsh-home.ts` 判定路径重叠、规范化路径并复制 profile 定义。 |

产品规则以设计阶段确认的 Web Profiles 产品定义 v1.2 为准；本文件只记录实现结构。

## 数据形状

`src/contract.ts` 是两端共用的线形契约。

- `ProfileView`：`name`、`port`、`host`、`hostAvailable`、`dshHome`、`description`、`builtin`、`profilePath`、`state`、`actions`。`host` 缺省为 `127.0.0.1`；`hostAvailable` 表示该地址是否仍在当前机器的网卡上。`dshHome` 为 `null`（共用共享 home）或 `{ path, displayPath, definitionFrom }`（独立）。
- `state` 是判别联合：`stopped` / `starting` / `running` / `stopping` / `error`。运行中才带 `pid`、`openable` 与 `urlProblem`。
- `actions` 由宿主算好：`lifecycle`、`open`、`copy`、`edit`、`remove`、`logs`。浏览器不重新推导能力，只据此禁用或隐藏。
- `state.json`（`RunRecord`）是 Runner 的运行记录，包含 `runId`、`phase`、`runnerPid`、`childPid`、`host`、`dshHome`、`heartbeatAt`、`lastError`、`exitCode` 等；不含 token。旧记录没有 `host` 时按 `127.0.0.1` 读取，没有 `dshHome` 时按共享 home 读取。
- `launch-url` 是唯一存放完整访问地址的 0600 文件。`launch-url` 不进入 `state.json`。
- 锁（`LockRecord`）只含 `runId`、`profile`、`source`、`createdAt`；用 `open(..., 'wx')` 原子取得，定义唯一写者。
- 控制台配置（`ConsoleConfig`）存 `profile -> { port, description, host?, dshHome?, definitionFrom? }`；`host` 缺省或等于回环地址时不写入。`dshHome` 是独立的绝对路径；`definitionFrom` 是首次种子复制的共享 Web profile 名，缺省表示官方 Web 模板。

## 写者与并发

- `WebProfilesController` 用一条 Promise 队列串行化所有写操作（创建、编辑、删除、启动、停止）和配置对账。`list()` 的对账也在队列里，之后的读状态/探端口在队列外。
- Runner 是运行记录、心跳、日志和 `launch-url` 的唯一写者。控制面只读它们，或者通过已核验的 Runner PID 发送 `SIGTERM`。
- 同一 profile 的独占由锁文件保证：面板启动由控制面先拿锁再把 `runId` 交给 Runner；复制命令由 Runner 自己拿锁。Runner 只删除 `runId` 与自身一致锁。
- 状态文件用临时文件 + 原子 rename 写；配置文件同样。Runner 写完最终状态（`stopped` 或 `failed`）后才释放锁，并在结束时删除 `launch-url`。
- 独立 DSH_HOME 的 profile 定义由控制面在 `start()`/`command()` 之前预备：先写同目录的 `.web-profiles-staging-seed-<uuid>/<name>`，再原子改名到 `profiles/<name>`。目标已存在有效 Web profile 时跳过，因此重复启动或两个进程同时预备会收敛到同一目录。

## 生命周期

1. `start` 校验 profile、锁、现有状态与端口，必要时在独立 DSH_HOME 里预备 profile 定义，拿锁，`spawn` Runner（`detached`、`stdio: 'ignore'`、`unref()`），最多等约 1.5 秒确认 Runner 写入了本次 `runId` 的初始状态。拿不到就清理并报错。
2. Runner 写 `starting`，从 `installAnchor` 定位当前 DSH 的 CLI，剥离继承的 `DSH_*`（保留 `DSH_HOME`）后以 `--profile <name> --port <port> --host <配置的地址> --no-open` 派生 DSH。子进程的 `DSH_HOME` 和 cwd 是配置的独立 home（未配置时为共享 home），由 `--dsh-home` 传入；`--home` 仍是控制面自己的共享 home，锁、状态与日志都留在那里。地址缺省是 `127.0.0.1`。Electron 运行时用 `ELECTRON_RUN_AS_NODE=1`；普通 Node CLI 直接用 `process.execPath`。
3. 每 2 秒写一次心跳（`HEARTBEAT_INTERVAL_MS`）。读到 `dsh web: <host>:<port>/?token=...` 后校验协议、主机必须等于配置的监听地址、端口和 token，写 `launch-url` 再写 `running`。
4. 30 秒未就绪、URL 无效、子进程提前退出、写状态失败都转为失败：Runner 先对子进程发 `SIGTERM`，10 秒后对子进程进程组发 `SIGKILL`。`cancel` 与正常停止同样等 10 秒。
5. Runner 收到 `SIGTERM` / `SIGHUP`（正常停止）或 `SIGINT`（前台中断，退出码 130）时写 `stopping`，停子进程，等待退出，检查端口是否真的释放，写最终状态，移除 `launch-url`，释放锁。
6. 子进程意外退出：没有停止请求就写 `failed`，原因包含退出码或信号。停止超时强杀后仍监听端口也写 `failed`。

## 状态投影与心跳容错

`state.ts` 的 `projectRecord()` 是纯函数，消费 Runner 记录、心跳是否新鲜、端口是否监听、登录地址是否有效。

- 心跳超过 6 秒算旧；控制面记住曾经见过新鲜的 `runId`。同一宿主进程里先给一个 2 秒的复查宽限（`HEARTBEAT_GRACE_MS`），下一次 `list` 仍旧才判异常，避免系统睡眠唤醒误判。
- 新的宿主进程没有宽限记忆。启动后第一次 `list` 若心跳已旧就立即按端口探测结果判 `异常`：端口仍在 →「心跳中断，端口仍被占用」；端口空闲 →「进程已退出，心跳中断」。控制面不会自动杀进程。
- 端口探测和可绑定性检查都使用配置的 `host`，不再固定探测回环地址。运行记录的 `host` 与配置不一致时显示「配置的监听地址与运行记录不一致，请重新启动该 Profile」。
- 运行记录的 `dshHome` 与配置不一致时显示「配置的 DSH_HOME 与运行记录不一致，请重新启动该 Profile」。旧记录缺少 `dshHome` 时等同共享 home。
- 旧心跳 + 端口仍监听的状态不能打开。`open()` 与 `accessUrl()` 在返回前重新读 `launch-url` 并验配置的 host、端口与 token；它们不缓存地址。
- 心跳仍新鲜、实例显示运行中，但配置的监听地址已不在本机时，仍显示「运行中」并保留「停止」能力，只是 `openable` 为 false、`urlProblem` 提示停止后重新选择地址。这样换网络后不会因为端口探测失败而失去停止入口。
- 有锁无状态（Runner 刚开始）在 5 秒内显示 `启动中`；状态文件损坏显示 `异常`，`start` 会用新记录覆盖它；运行记录和锁的 `runId` 不匹配显示「运行状态与锁不一致」。
- 未托管进程占用配置端口时，`stopped` 状态带 `portOccupied`，界面显示「被未托管进程占用」，启动被拒绝。

## 文件与权限

所有路径由 `paths.ts` 从 `DSH_HOME` 推导：

- `config/dsh-web-profiles.json`：控制台配置；原子替换，文件 0600。
- `state/dsh-web-profiles/locks/<name>.lock`：独占锁，文件 0600。
- `state/dsh-web-profiles/runs/<name>/state.json`：运行记录，0600。
- `state/dsh-web-profiles/runs/<name>/launch-url`：当前登录地址，0600，结束时删除。
- `state/dsh-web-profiles/runs/<name>/server.log`：本次运行的脱敏日志，0600，最多读取末尾 200 行/256 KiB。

状态目录、锁目录、运行目录由 Runner 以 0700 创建/校正。日志里的 `token=` 值和已捕获的 token 字面量都替换为 `••••`；复制到终端的也是脱敏后的行。

独立 DSH_HOME 是别的目录树：控制面只写其中的 `profiles/<name>`（首次种子复制），DSH 子进程自己写 `sessions/`、`storages/`、状态和缓存。默认目录是 `~/.dsh-web-profiles/<name>`。独立 home 不能与共享 home 或另一个 profile 的独立 home 重叠（相等、包含或位于其中都算重叠）；比较前用 `canonicalizePath()` 解析已存在部分的符号链接。

## 创建与删除

- 新建校验名称形状、保留名（当前安装的 `PROFILE_TEMPLATES` 键 + `desktop`）、磁盘上已有 profile、配置端口冲突和真实端口可绑定性。用官方 `initProfile` 和官方 Web 模板的 `bundles` 在 `profiles/.web-profiles-staging-<uuid>/<name>` 生成，再原子改名到最终目录，最后原子写配置；中途失败会清理 staging（以及已改名的目录）。
- 监听地址输入只接受本机当前分配的非回环 IPv4 字面量或 `127.0.0.1`；创建、编辑和启动前都校验。编辑地址和编辑端口一样需要先停止且通过目标 host 上的端口可绑定性检查。控制面通过 `localAddresses` 返回当前可选项，表单据此渲染。
- 配置对账会给每个没有配置的现存 Web profile 分配当前空闲端口，写入配置文件；端口一经配置就保留其归属，即使 profile 暂时损坏或被外部删除。
- 删除只接受非内置的自定义 Web profile 且不在 `starting/running/stopping`；删除 profile 目录失败时什么都不改。成功后移除运行目录、锁与配置条目。
- 设置独立 DSH_HOME 时校验绝对路径（支持 `~/` 展开）、不与共享 home 或其他独立目录重叠；`definitionFrom` 必须是当前可管理的 Web profile，缺省用官方 Web 模板。两者只在 `create`/`update` 的输入边界解析。
- 首次种子复制只发生在 `start()` 和 `command()` 之前：目标 `profiles/<name>` 已存在有效的 Web Profile 时直接使用，不覆盖；否则用 `initProfile` 生成官方模板，或用 `copyProfileDefinition` 复制来源 profile 目录（文件、目录权限与符号链接；指向来源内部的链接映射到副本，指向外部的链接保留解析后的绝对目标）。
- 删除 profile 时默认保留它的独立 DSH_HOME。`removeProfile(name, { deleteDshHome: true })` 才连同目录一起删除；删除前重新做一次重叠校验，删除数据目录放在共享 profile 目录、锁和配置移除之后，失败时报「Profile 已删除，但独立 DSH_HOME 未能删除」。

## 运行时与命令

- `runtime.ts` 从 `profileContext.installAnchor` 定位同安装的 CLI：优先同作用域的 `dsh-desktop-host/lib/cli.js`，否则 `dsh/lib/bin.js`。不依赖全局 `dsh` 或 PATH。
- 复制命令是 `process.execPath`（Electron 时带 `ELECTRON_RUN_AS_NODE=1` 前缀）加上本包 `lib/runner.js` 的绝对路径和一组 `--home/--profile/--port/--host/--dsh-home/--source command/--install-anchor` 参数，全部 shell 引用。没有 token、没有裸 `dsh`、不依赖 PATH。Runner 兼容缺省 `--host`（回环）和缺省 `--dsh-home`（共享 home），前台与面板启动使用同一监听地址和 DSH_HOME。`command()` 返回可执行命令前会先预备独立 home 的 profile 定义；Runner 启动前检查 `<dshHome>/profiles/<name>/package.json`，缺失就直接报错。

## 测试

```sh
pnpm --filter @westwall/dsh-web-profiles test      # node:test，含真实 Runner 进程 + 假 DSH CLI
pnpm --filter @westwall/dsh-web-profiles typecheck
pnpm --filter @westwall/dsh-web-profiles build
```

单测覆盖纯状态投影与动作矩阵、名称/端口/描述/监听地址/DSH_HOME 校验、本机地址枚举、路径重叠与 profile 定义复制（符号链接）、配置与权限、启动 URL 的 host 校验、发现规则、脱敏、日志尾部、命令引用、含 token 的访问地址读取，以及用假安装布局驱动的真实 Runner 生命周期（启动、恢复、停止、崩溃、坏 URL、占端口、心跳宽限、损坏状态、局域网地址、地址消失后仍可停止、从指定 Web profile 复制定义、官方模板初始化、独立 home 子进程环境、删除时保留/删除独立目录、复制命令 Ctrl+C）。真实 DSH Web profile 的浏览器面与原生远程连接由仓库「Web 端实测」流程验证。
