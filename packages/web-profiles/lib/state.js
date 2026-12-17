import { readFile } from 'node:fs/promises';
import { isListenHostLiteral } from "./network.js";
export const HEARTBEAT_INTERVAL_MS = 2000;
export const HEARTBEAT_STALE_MS = 6000;
export const START_TIMEOUT_MS = 30_000;
export const STOP_TIMEOUT_MS = 10_000;
export const HEARTBEAT_GRACE_MS = 2000;
export const LOCK_STATE_GRACE_MS = 5000;
export function isActivePhase(phase) {
    return phase === 'starting' || phase === 'running' || phase === 'stopping';
}
function isObject(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function numberField(value) {
    return typeof value === 'number' && Number.isInteger(value) && value > 0;
}
function isIsoString(value) {
    return typeof value === 'string' && Number.isFinite(Date.parse(value));
}
function isSource(value) {
    return value === 'panel' || value === 'command';
}
export function parseRunRecord(raw) {
    if (!isObject(raw) || raw.version !== 1)
        return null;
    if (typeof raw.runId !== 'string' || raw.runId === '')
        return null;
    if (typeof raw.profile !== 'string' || raw.profile === '')
        return null;
    if (typeof raw.port !== 'number' || !Number.isInteger(raw.port))
        return null;
    if (raw.host !== undefined && !isListenHostLiteral(raw.host))
        return null;
    if (raw.dshHome !== undefined && (typeof raw.dshHome !== 'string' || raw.dshHome === ''))
        return null;
    if (raw.phase !== 'starting' && raw.phase !== 'running' && raw.phase !== 'stopping'
        && raw.phase !== 'stopped' && raw.phase !== 'failed')
        return null;
    if (!isSource(raw.source))
        return null;
    if (!numberField(raw.runnerPid))
        return null;
    if (raw.childPid !== null && !numberField(raw.childPid))
        return null;
    if (!isIsoString(raw.startedAt) || !isIsoString(raw.heartbeatAt))
        return null;
    if (raw.endedAt !== undefined && !isIsoString(raw.endedAt))
        return null;
    if (typeof raw.logPath !== 'string')
        return null;
    if (raw.lastError !== null && typeof raw.lastError !== 'string')
        return null;
    if (raw.exitCode !== undefined && raw.exitCode !== null && typeof raw.exitCode !== 'number')
        return null;
    if (raw.exitSignal !== undefined && raw.exitSignal !== null && typeof raw.exitSignal !== 'string')
        return null;
    return raw;
}
export function parseLockRecord(raw) {
    if (!isObject(raw) || raw.version !== 1)
        return null;
    if (typeof raw.runId !== 'string' || raw.runId === '')
        return null;
    if (typeof raw.profile !== 'string' || raw.profile === '')
        return null;
    if (!isSource(raw.source))
        return null;
    if (!isIsoString(raw.createdAt))
        return null;
    return raw;
}
export async function readJsonRecord(path, parse) {
    let text;
    try {
        text = await readFile(path, 'utf8');
    }
    catch (error) {
        if (error.code === 'ENOENT')
            return { kind: 'missing' };
        return { kind: 'corrupt', error: error.message };
    }
    let raw;
    try {
        raw = JSON.parse(text);
    }
    catch {
        return { kind: 'corrupt', error: '不是有效的 JSON' };
    }
    const value = parse(raw);
    if (value === null)
        return { kind: 'corrupt', error: '字段不完整或格式不符' };
    return { kind: 'ok', value };
}
export function heartbeatFresh(record, nowMs) {
    const heartbeat = Date.parse(record.heartbeatAt);
    return Number.isFinite(heartbeat) && nowMs - heartbeat <= HEARTBEAT_STALE_MS;
}
/** Turn a Runner record plus live probes into the state the browser renders. */
export function projectRecord(input) {
    const { record, fresh, portListening, url } = input;
    if (record.phase === 'stopped') {
        return { kind: 'stopped', ...(record.endedAt === undefined ? {} : { endedAt: record.endedAt }), portOccupied: portListening };
    }
    if (record.phase === 'failed') {
        return {
            kind: 'error',
            reason: record.lastError ?? '运行失败',
            ...(record.endedAt === undefined ? {} : { endedAt: record.endedAt }),
            portOccupied: portListening,
        };
    }
    if (fresh) {
        if (record.phase === 'starting')
            return { kind: 'starting', startedAt: record.startedAt, source: record.source };
        if (record.phase === 'stopping') {
            return { kind: 'stopping', startedAt: record.startedAt, pid: record.childPid ?? record.runnerPid };
        }
        if (input.hostAvailable === false) {
            return {
                kind: 'running',
                startedAt: record.startedAt,
                pid: record.childPid ?? record.runnerPid,
                source: record.source,
                openable: false,
                urlProblem: '监听地址已不在本机，请停止后重新选择',
            };
        }
        if (!portListening) {
            return { kind: 'error', reason: '端口未在监听，进程可能已卡住', portOccupied: false };
        }
        return {
            kind: 'running',
            startedAt: record.startedAt,
            pid: record.childPid ?? record.runnerPid,
            source: record.source,
            openable: url.ok,
            ...(url.ok ? {} : { urlProblem: url.problem ?? '登录地址不可用，请重新启动该 Profile' }),
        };
    }
    if (record.phase === 'starting') {
        return portListening
            ? { kind: 'error', reason: '心跳中断，端口仍被占用', portOccupied: true }
            : { kind: 'error', reason: '启动已中断，进程已退出', portOccupied: false };
    }
    if (record.phase === 'running') {
        return portListening
            ? { kind: 'error', reason: '心跳中断，端口仍被占用', portOccupied: true }
            : { kind: 'error', reason: '进程已退出，心跳中断', portOccupied: false };
    }
    if (portListening) {
        return { kind: 'error', reason: '停止未完成：心跳中断，端口仍被占用', portOccupied: true };
    }
    return { kind: 'stopped', ...(record.endedAt === undefined ? {} : { endedAt: record.endedAt }), portOccupied: false };
}
export function actionsFor(state, builtin) {
    switch (state.kind) {
        case 'stopped':
            return { lifecycle: 'start', open: false, copy: true, edit: true, remove: !builtin, logs: true };
        case 'starting':
            return { lifecycle: 'cancel', open: false, copy: false, edit: false, remove: false, logs: true };
        case 'running':
            return { lifecycle: 'stop', open: state.openable, copy: false, edit: false, remove: false, logs: true };
        case 'stopping':
            return { lifecycle: 'none', open: false, copy: false, edit: false, remove: false, logs: true };
        case 'error':
            return { lifecycle: 'retry', open: false, copy: true, edit: true, remove: !builtin, logs: true };
    }
}
/** Reasons a stopped row is not runnable without a failed start attempt yet. */
export function stateAllowsRemoval(state) {
    return state.kind === 'stopped' || state.kind === 'error';
}
//# sourceMappingURL=state.js.map