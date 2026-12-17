/**
 * Detached (or foreground) supervisor for one Web profile run. It owns the
 * run record, the heartbeat, the launch URL and the DSH child process.
 * This file is also the executable copied by「复制命令」, so it only imports
 * Node built-ins and local modules; it never depends on the DSH loader.
 */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmodSync, closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync, writeSync, } from 'node:fs';
import { join, resolve } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { pathToFileURL } from 'node:url';
import { checkLaunchUrl } from "./launch-url.js";
import { LOOPBACK_HOST } from "./network.js";
import { storePaths } from "./paths.js";
import { isPortListening } from "./ports.js";
import { redactText } from "./redact.js";
import { HEARTBEAT_INTERVAL_MS, START_TIMEOUT_MS, STOP_TIMEOUT_MS, parseLockRecord, } from "./state.js";
import { childEnvironment, resolveLaunchRuntime } from "./runtime.js";
import { isSafeExistingName, normalizeListenHost, parsePort } from "./validate.js";
function parseRunnerArgs(argv) {
    const values = new Map();
    for (let index = 0; index < argv.length; index += 1) {
        const flag = argv[index];
        if (!flag.startsWith('--'))
            throw new Error(`未知参数：${flag}`);
        const value = argv[index + 1];
        if (value === undefined)
            throw new Error(`参数缺少值：${flag}`);
        values.set(flag.slice(2), value);
        index += 1;
    }
    const allowed = new Set(['home', 'profile', 'port', 'host', 'dsh-home', 'source', 'install-anchor', 'run-id']);
    for (const key of values.keys())
        if (!allowed.has(key))
            throw new Error(`未知参数：--${key}`);
    const home = values.get('home');
    const profile = values.get('profile');
    const port = values.get('port');
    const source = values.get('source');
    const installAnchor = values.get('install-anchor');
    if (home === undefined || home === '')
        throw new Error('缺少 --home');
    if (profile === undefined || !isSafeExistingName(profile))
        throw new Error('缺少合法的 --profile');
    if (port === undefined)
        throw new Error('缺少 --port');
    const host = normalizeListenHost(values.get('host'), LOOPBACK_HOST);
    const dshHome = values.get('dsh-home');
    if (source !== 'panel' && source !== 'command')
        throw new Error('--source 只能是 panel 或 command');
    if (installAnchor === undefined || installAnchor === '')
        throw new Error('缺少 --install-anchor');
    const runId = values.get('run-id');
    return {
        home: resolve(home), profile, port: parsePort(port), host,
        dshHome: dshHome === undefined || dshHome === '' ? resolve(home) : resolve(dshHome),
        source, installAnchor,
        ...(runId === undefined || runId === '' ? {} : { runId }),
    };
}
function errorMessage(error) {
    return error instanceof Error ? error.message : String(error);
}
function writeAll(fd, text) {
    try {
        writeSync(fd, text);
    }
    catch { /* a closed terminal or /dev/null has no reader */ }
}
function lockFile(paths, profile) {
    return paths.lockPath(profile);
}
function readLockSync(path) {
    try {
        return parseLockRecord(JSON.parse(readFileSync(path, 'utf8')));
    }
    catch {
        return null;
    }
}
/** Write JSON to a fresh file so a concurrent reader never sees a partial record. */
function writePrivateAtomic(path, text, temp) {
    writeFileSync(temp, text, { mode: 0o600 });
    chmodSync(temp, 0o600);
    renameSync(temp, path);
}
export async function runRunner(argv) {
    const invocation = parseRunnerArgs(argv);
    const { home, profile, port, host, dshHome, source, installAnchor } = invocation;
    const paths = storePaths(home);
    const statePath = paths.statePath(profile);
    const launchUrlPath = paths.launchUrlPath(profile);
    const lockPath = lockFile(paths, profile);
    const logPath = paths.logPath(profile);
    const runId = invocation.runId ?? randomUUID();
    let logFd;
    let child;
    let record;
    let finalized = false;
    let stopping = false;
    let failure = null;
    let exitWanted = 0;
    let stopSignal = null;
    let childExit = null;
    let heartbeatTimer;
    let startTimer;
    let stopTimer;
    let forceTimer;
    let streamWaiters = [];
    let streamsOpen = 0;
    const secrets = new Set();
    const logLine = (line) => {
        if (logFd === undefined)
            return;
        try {
            writeSync(logFd, `${line}\n`);
        }
        catch { /* the state file is the authority if the log cannot be written */ }
    };
    const terminalLine = (stream, line) => {
        if (source === 'command')
            writeAll(stream, `${line}\n`);
    };
    const writeState = () => {
        if (record === undefined)
            throw new Error('运行记录尚未创建');
        record.heartbeatAt = new Date().toISOString();
        const text = `${JSON.stringify(record, undefined, 2)}\n`;
        writePrivateAtomic(statePath, text, `${statePath}.${process.pid}.tmp`);
    };
    const removeLaunchUrl = () => {
        try {
            unlinkSync(launchUrlPath);
        }
        catch (error) {
            if (error.code !== 'ENOENT')
                logLine(`[web-profiles] 清理登录地址失败：${errorMessage(error)}`);
        }
    };
    const releaseLock = () => {
        try {
            const lock = readLockSync(lockPath);
            if (lock !== null && lock.runId === runId)
                unlinkSync(lockPath);
        }
        catch { /* a leftover lock is recognised as stale by the Host */ }
    };
    const clearTimers = () => {
        if (heartbeatTimer !== undefined)
            clearInterval(heartbeatTimer);
        if (startTimer !== undefined)
            clearTimeout(startTimer);
        if (stopTimer !== undefined)
            clearTimeout(stopTimer);
        if (forceTimer !== undefined)
            clearTimeout(forceTimer);
        heartbeatTimer = undefined;
        startTimer = undefined;
        stopTimer = undefined;
        forceTimer = undefined;
    };
    const finish = (phase, reason, exitCode) => {
        if (finalized)
            return;
        finalized = true;
        clearTimers();
        if (record !== undefined) {
            record.phase = phase;
            record.lastError = reason;
            record.endedAt = new Date().toISOString();
            if (childExit !== null) {
                record.exitCode = childExit.code;
                record.exitSignal = childExit.signal;
            }
            removeLaunchUrl();
            try {
                writeState();
            }
            catch (error) {
                logLine(`[web-profiles] 写入最终状态失败：${errorMessage(error)}`);
            }
        }
        else {
            removeLaunchUrl();
        }
        releaseLock();
        if (phase === 'failed')
            logLine(`[web-profiles] ${reason ?? '运行失败'}`);
        if (logFd !== undefined) {
            try {
                closeSync(logFd);
            }
            catch { /* close is best effort */ }
            logFd = undefined;
        }
        writeAll(1, '');
        process.exit(exitCode);
    };
    const afterStreams = async () => {
        if (streamsOpen > 0) {
            await new Promise((done) => {
                streamWaiters.push(done);
                setTimeout(done, 500).unref();
            });
        }
    };
    const afterChildExit = async () => {
        await afterStreams();
        if (finalized)
            return;
        const info = childExit;
        if (failure !== null) {
            finish('failed', failure, exitWanted !== 0 ? exitWanted : 1);
            return;
        }
        if (stopping) {
            if (await isPortListening(port, host).catch(() => false)) {
                finish('failed', '停止后端口仍被占用', 1);
            }
            else {
                finish('stopped', null, exitWanted);
            }
            return;
        }
        let reason;
        if (info === null)
            reason = 'DSH 进程已退出';
        else if (info.signal !== null)
            reason = `DSH 进程被信号 ${info.signal} 终止`;
        else
            reason = info.code === 0 ? 'DSH 进程已退出（退出码 0）' : `DSH 进程退出（退出码 ${String(info.code)}）`;
        finish('failed', reason, 1);
    };
    const forceKill = () => {
        if (finalized || child === undefined || child.exitCode !== null || child.signalCode !== null)
            return;
        if (failure === null)
            logLine('[web-profiles] 停止超时，强制终止 DSH 进程');
        try {
            process.kill(-child.pid, 'SIGKILL');
        }
        catch {
            try {
                child.kill('SIGKILL');
            }
            catch { /* the process may already be gone */ }
        }
        forceTimer = setTimeout(() => {
            if (finalized)
                return;
            failure ??= '停止超时，DSH 进程未退出';
            finish('failed', failure, exitWanted !== 0 ? exitWanted : 1);
        }, 5000);
        forceTimer.unref();
    };
    const requestStop = (reason) => {
        if (finalized)
            return;
        if (reason !== undefined && failure === null)
            failure = reason;
        if (child === undefined)
            return;
        if (stopping)
            return;
        stopping = true;
        if (child.exitCode !== null || child.signalCode !== null)
            return;
        record.phase = 'stopping';
        record.lastError = failure;
        try {
            writeState();
        }
        catch (error) {
            logLine(`[web-profiles] 写入停止状态失败：${errorMessage(error)}`);
        }
        try {
            child.kill('SIGTERM');
        }
        catch (error) {
            logLine(`[web-profiles] 无法向 DSH 进程发送停止信号：${errorMessage(error)}`);
        }
        stopTimer = setTimeout(forceKill, STOP_TIMEOUT_MS);
    };
    const installSignalHandlers = () => {
        const handler = (signal) => {
            if (signal === 'SIGINT')
                exitWanted = 130;
            stopSignal = signal;
            if (child === undefined)
                return;
            requestStop();
        };
        process.on('SIGINT', () => handler('SIGINT'));
        process.on('SIGTERM', () => handler('SIGTERM'));
        process.on('SIGHUP', () => handler('SIGHUP'));
    };
    installSignalHandlers();
    try {
        for (const directory of [paths.stateRoot, paths.locksDir, paths.runsDir, paths.runDir(profile)]) {
            mkdirSync(directory, { recursive: true, mode: 0o700 });
            chmodSync(directory, 0o700);
        }
        if (invocation.runId !== undefined) {
            const lock = readLockSync(lockPath);
            if (lock === null || lock.runId !== invocation.runId || lock.profile !== profile) {
                throw new Error('启动锁不存在或与本次启动不匹配，请重试');
            }
        }
        else {
            const lock = {
                version: 1, runId, profile, source: 'command', createdAt: new Date().toISOString(),
            };
            try {
                const fd = openSync(lockPath, 'wx', 0o600);
                try {
                    writeSync(fd, `${JSON.stringify(lock)}\n`);
                    fsyncSync(fd);
                }
                finally {
                    closeSync(fd);
                }
            }
            catch (error) {
                if (error.code === 'EEXIST') {
                    throw new Error(`Profile「${profile}」已有实例在运行或正在启动`);
                }
                throw error;
            }
        }
        logFd = openSync(logPath, 'w', 0o600);
        chmodSync(logPath, 0o600);
        removeLaunchUrl();
        const startedAt = new Date().toISOString();
        record = {
            version: 1, runId, profile, port, host, dshHome, phase: 'starting', source,
            runnerPid: process.pid, childPid: null, startedAt, heartbeatAt: startedAt,
            logPath, lastError: null, exitCode: null, exitSignal: null,
        };
        writeState();
        let runtime;
        try {
            runtime = resolveLaunchRuntime({ installAnchor });
        }
        catch (error) {
            record.phase = 'failed';
            record.lastError = `无法启动：${errorMessage(error)}`;
            record.endedAt = new Date().toISOString();
            removeLaunchUrl();
            try {
                writeState();
            }
            catch { /* reported through the log below */ }
            logLine(`[web-profiles] ${record.lastError}`);
            releaseLock();
            writeAll(2, `[web-profiles] ${record.lastError}\n`);
            return 1;
        }
        const args = [
            '--expose-internals', runtime.cli,
            '--profile', profile, '--port', String(port), '--host', host, '--no-open',
        ];
        try {
            mkdirSync(dshHome, { recursive: true, mode: 0o700 });
        }
        catch (error) {
            finish('failed', `无法创建 DSH_HOME：${errorMessage(error)}`, 1);
            return 1;
        }
        if (!existsSync(join(dshHome, 'profiles', profile, 'package.json'))) {
            finish('failed', `DSH_HOME 中没有 Profile「${profile}」的定义，请停止后在面板重新启动一次`, 1);
            return 1;
        }
        child = spawn(runtime.node, args, {
            cwd: dshHome,
            env: childEnvironment(process.env, dshHome, runtime),
            detached: true,
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true,
        });
        const childProcess = child;
        if (childProcess.pid !== undefined) {
            record.childPid = childProcess.pid;
            try {
                writeState();
            }
            catch (error) {
                logLine(`[web-profiles] 写入子进程信息失败：${errorMessage(error)}`);
            }
        }
        const attachReader = (stream, channel) => {
            if (stream === null)
                return;
            streamsOpen += 1;
            const decoder = new StringDecoder('utf8');
            let pending = '';
            const emit = (line) => handleLine(line, channel);
            const onLine = (line) => {
                const clean = line.endsWith('\r') ? line.slice(0, -1) : line;
                emit(clean);
            };
            stream.on('data', (chunk) => {
                pending += typeof chunk === 'string' ? chunk : decoder.write(chunk);
                for (;;) {
                    const newline = pending.indexOf('\n');
                    if (newline < 0)
                        break;
                    onLine(pending.slice(0, newline));
                    pending = pending.slice(newline + 1);
                }
                if (pending.length > 65536) {
                    onLine(pending);
                    pending = '';
                }
            });
            stream.on('end', () => {
                pending += decoder.end();
                if (pending.length > 0)
                    onLine(pending);
                pending = '';
                streamsOpen -= 1;
                if (streamsOpen === 0) {
                    const waiters = streamWaiters;
                    streamWaiters = [];
                    for (const wake of waiters)
                        wake();
                }
            });
            stream.on('error', () => {
                streamsOpen -= 1;
            });
        };
        const handleLine = (line, channel) => {
            if (record === undefined)
                return;
            if (channel === 1 && record.phase === 'starting') {
                const match = /dsh web: (https?:\/\/[^\s]+)/u.exec(line.replace(/\u001B\[[0-9;]*[A-Za-z]/g, ''));
                if (match !== null) {
                    const checked = checkLaunchUrl(match[1], host, port);
                    if (!checked.ok) {
                        requestStop(`启动失败：${checked.reason}`);
                        terminalLine(channel, redactText(line, secrets));
                        logLine(redactText(line, secrets));
                        return;
                    }
                    secrets.add(checked.token);
                    let saved = false;
                    try {
                        writePrivateAtomic(launchUrlPath, checked.url, `${launchUrlPath}.${process.pid}.tmp`);
                        saved = true;
                    }
                    catch (error) {
                        requestStop(`启动失败：无法保存登录地址（${errorMessage(error)}）`);
                    }
                    if (saved) {
                        record.phase = 'running';
                        record.lastError = null;
                        if (startTimer !== undefined)
                            clearTimeout(startTimer);
                        startTimer = undefined;
                        try {
                            writeState();
                        }
                        catch (error) {
                            requestStop(`启动失败：无法写入运行状态（${errorMessage(error)}）`);
                        }
                    }
                }
            }
            const redacted = redactText(line, secrets);
            terminalLine(channel, redacted);
            logLine(redacted);
        };
        attachReader(childProcess.stdout, 1);
        attachReader(childProcess.stderr, 2);
        childProcess.once('error', (error) => {
            if (finalized)
                return;
            failure ??= `无法启动 DSH 进程：${errorMessage(error)}`;
            finish('failed', failure, 1);
        });
        childProcess.once('exit', (code, signal) => {
            childExit = { code, signal };
            void afterChildExit();
        });
        startTimer = setTimeout(() => {
            if (record?.phase === 'starting')
                requestStop('启动超时（30 秒内未就绪）');
        }, START_TIMEOUT_MS);
        heartbeatTimer = setInterval(() => {
            if (finalized || record === undefined)
                return;
            try {
                writeState();
            }
            catch (error) {
                logLine(`[web-profiles] 心跳写入失败：${errorMessage(error)}`);
                requestStop(`写入运行状态失败：${errorMessage(error)}`);
            }
        }, HEARTBEAT_INTERVAL_MS);
        if (stopSignal !== null)
            requestStop();
        return await new Promise(() => { });
    }
    catch (error) {
        const message = errorMessage(error);
        if (finalized)
            return typeof process.exitCode === 'number' ? process.exitCode : 1;
        finish('failed', message, 1);
        return 1;
    }
}
const isEntry = process.argv[1] !== undefined && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (isEntry) {
    runRunner(process.argv.slice(2)).then((code) => {
        process.exitCode = code;
        process.exit(code);
    }, (error) => {
        writeAll(2, `[web-profiles] ${errorMessage(error)}\n`);
        process.exit(1);
    });
}
//# sourceMappingURL=runner.js.map