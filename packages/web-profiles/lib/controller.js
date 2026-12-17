import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmod, lstat, mkdir, open, readFile, rename, rm, stat, unlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, sep } from 'node:path';
import { initProfile } from '@deepseek-ai/dsh-app-boot';
import { PROFILE_TEMPLATES, } from '@deepseek-ai/dsh-official-bundles';
import { readConfig, writeConfig } from "./config.js";
import { discoverWebProfiles, isWebProfileDirectory, listExistingProfileNames, reservedProfileNames, } from "./discovery.js";
import { checkLaunchUrl } from "./launch-url.js";
import { readTailLines } from "./log-tail.js";
import { canonicalizePath, copyProfileDefinition, pathsOverlap } from "./dsh-home.js";
import { listLocalAddresses, LOOPBACK_HOST } from "./network.js";
import { storePaths } from "./paths.js";
import { findFreePort, isPortBindable, isPortListening } from "./ports.js";
import { redactText } from "./redact.js";
import { actionsFor, heartbeatFresh, HEARTBEAT_GRACE_MS, isActivePhase, LOCK_STATE_GRACE_MS, parseLockRecord, parseRunRecord, projectRecord, readJsonRecord, } from "./state.js";
import { buildRunnerCommand, childEnvironment, resolveLaunchRuntime, runnerFlags, } from "./runtime.js";
import { isSafeExistingName, normalizeDescription, normalizeDshHome, normalizeListenHost, normalizeProfileName, parsePort, } from "./validate.js";
const STAGING_PREFIX = '.web-profiles-staging-';
const URL_UNAVAILABLE = '登录地址不可用，请重新启动该 Profile';
const BUSY = { starting: '正在启动', running: '正在运行', stopping: '正在停止' };
function delay(ms) {
    return new Promise(resolveDelay => setTimeout(resolveDelay, ms));
}
async function unlinkQuiet(path) {
    try {
        await unlink(path);
    }
    catch (error) {
        if (error.code !== 'ENOENT')
            throw error;
    }
}
function errorMessage(error) {
    return error instanceof Error ? error.message : String(error);
}
function displayPath(path) {
    const user = homedir();
    if (path === user)
        return '~';
    if (path.startsWith(user + sep))
        return `~${path.slice(user.length)}`;
    return path;
}
function isObject(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
export class WebProfilesController {
    paths;
    templates;
    runtime;
    runnerPath;
    installAnchor;
    env;
    now;
    listen;
    bindable;
    listAddresses;
    dataHomeRoot;
    queue = Promise.resolve();
    freshRuns = new Set();
    suspectSince = new Map();
    constructor(options) {
        this.paths = storePaths(options.home);
        this.installAnchor = options.installAnchor;
        this.runnerPath = options.runnerPath;
        this.templates = options.templates ?? PROFILE_TEMPLATES;
        this.runtime = options.runtime ?? resolveLaunchRuntime({ installAnchor: options.installAnchor });
        this.env = options.env ?? process.env;
        this.now = options.now ?? (() => Date.now());
        this.listen = options.isPortListening ?? ((port, host) => isPortListening(port, host));
        this.bindable = options.isPortBindable ?? ((port, host) => isPortBindable(port, host));
        this.listAddresses = options.listAddresses ?? (() => listLocalAddresses());
        this.dataHomeRoot = options.dataHomeRoot ?? join(homedir(), '.dsh-web-profiles');
    }
    hostAvailable(host) {
        return host === LOOPBACK_HOST || this.listAddresses().some(entry => entry.address === host);
    }
    assertHostAvailable(host) {
        if (!this.hostAvailable(host))
            throw new Error(`监听地址 ${host} 不在本机，请重新选择`);
    }
    withMutation(fn) {
        const run = this.queue.then(fn, fn);
        this.queue = run.then(() => undefined, () => undefined);
        return run;
    }
    async readRunAndLock(name) {
        return {
            record: await readJsonRecord(this.paths.statePath(name), parseRunRecord),
            lock: await readJsonRecord(this.paths.lockPath(name), parseLockRecord),
        };
    }
    async ensureStateDirs(name) {
        for (const directory of [this.paths.stateRoot, this.paths.locksDir, this.paths.runsDir, this.paths.runDir(name)]) {
            await mkdir(directory, { recursive: true, mode: 0o700 });
            await chmod(directory, 0o700).catch(() => { });
        }
    }
    /**
     * Reconcile the console config with the Web profiles on disk: every live
     * profile gets a port, while configured ports keep their owner.
     */
    async loadAndSyncConfig() {
        const profiles = await discoverWebProfiles(this.paths.profilesDir, { templates: this.templates });
        const config = await readConfig(this.paths.configPath);
        const reserved = new Set(Object.values(config.profiles).map(entry => entry.port));
        const livePorts = new Set();
        let changed = false;
        for (const profile of profiles) {
            const entry = config.profiles[profile.name];
            if (entry !== undefined && !livePorts.has(entry.port)) {
                livePorts.add(entry.port);
                continue;
            }
            const port = await findFreePort({ reserved, bindable: port => this.bindable(port, LOOPBACK_HOST) });
            config.profiles[profile.name] = {
                port,
                description: entry?.description ?? '',
                ...(entry?.host === undefined ? {} : { host: entry.host }),
                ...(entry?.dshHome === undefined ? {} : { dshHome: entry.dshHome }),
                ...(entry?.definitionFrom === undefined ? {} : { definitionFrom: entry.definitionFrom }),
            };
            reserved.add(port);
            livePorts.add(port);
            changed = true;
        }
        if (changed)
            await writeConfig(this.paths.configPath, config);
        return { config, profiles };
    }
    async readLaunchCheck(name, host, port) {
        try {
            const text = await readFile(this.paths.launchUrlPath(name), 'utf8');
            const checked = checkLaunchUrl(text, host, port);
            if (!checked.ok)
                return { ok: false, problem: URL_UNAVAILABLE };
            return { ok: true };
        }
        catch {
            return { ok: false, problem: URL_UNAVAILABLE };
        }
    }
    portListening(port, host) {
        return this.listen(port, host);
    }
    async viewFor(profile, entry, now) {
        const port = entry.port;
        const host = entry.host ?? LOOPBACK_HOST;
        const configuredHome = entry.dshHome ?? this.paths.home;
        const hostAvailable = this.hostAvailable(host);
        const recordRead = await readJsonRecord(this.paths.statePath(profile.name), parseRunRecord);
        const lockRead = await readJsonRecord(this.paths.lockPath(profile.name), parseLockRecord);
        const portListening = hostAvailable ? await this.portListening(port, host) : false;
        let state;
        if (recordRead.kind === 'corrupt') {
            state = { kind: 'error', reason: '运行状态文件损坏', portOccupied: portListening };
        }
        else if (recordRead.kind === 'missing') {
            if (lockRead.kind === 'ok') {
                const age = now - Date.parse(lockRead.value.createdAt);
                if (age >= 0 && age < LOCK_STATE_GRACE_MS) {
                    state = { kind: 'starting', startedAt: lockRead.value.createdAt, source: lockRead.value.source };
                }
                else {
                    state = { kind: 'error', reason: '启动状态未知（运行记录缺失）', portOccupied: portListening };
                }
            }
            else if (lockRead.kind === 'corrupt') {
                state = { kind: 'error', reason: '运行锁文件损坏', portOccupied: portListening };
            }
            else {
                state = { kind: 'stopped', portOccupied: portListening };
            }
        }
        else {
            const record = recordRead.value;
            if (isActivePhase(record.phase) && record.port !== port) {
                state = { kind: 'error', reason: '配置端口与运行记录不一致，请重新启动该 Profile', portOccupied: portListening };
            }
            else if (isActivePhase(record.phase) && (record.host ?? LOOPBACK_HOST) !== host) {
                state = { kind: 'error', reason: '配置的监听地址与运行记录不一致，请重新启动该 Profile', portOccupied: portListening };
            }
            else if (isActivePhase(record.phase) && (record.dshHome ?? this.paths.home) !== configuredHome) {
                state = { kind: 'error', reason: '配置的 DSH_HOME 与运行记录不一致，请重新启动该 Profile', portOccupied: portListening };
            }
            else if (isActivePhase(record.phase)) {
                if (lockRead.kind !== 'ok' || lockRead.value.runId !== record.runId) {
                    this.freshRuns.delete(record.runId);
                    this.suspectSince.delete(record.runId);
                    state = { kind: 'error', reason: '运行状态与锁不一致', portOccupied: portListening };
                }
                else {
                    const url = record.phase === 'running'
                        ? await this.readLaunchCheck(profile.name, host, record.port)
                        : { ok: true };
                    const fresh = heartbeatFresh(record, now);
                    if (fresh) {
                        this.freshRuns.add(record.runId);
                        this.suspectSince.delete(record.runId);
                        state = projectRecord({ record, fresh: true, portListening, url, hostAvailable });
                    }
                    else if (this.freshRuns.has(record.runId)) {
                        const since = this.suspectSince.get(record.runId);
                        if (since === undefined) {
                            this.suspectSince.set(record.runId, now);
                            state = projectRecord({ record, fresh: true, portListening, url, hostAvailable });
                        }
                        else if (now - since < HEARTBEAT_GRACE_MS) {
                            state = projectRecord({ record, fresh: true, portListening, url, hostAvailable });
                        }
                        else {
                            this.freshRuns.delete(record.runId);
                            this.suspectSince.delete(record.runId);
                            state = projectRecord({ record, fresh: false, portListening, url, hostAvailable });
                        }
                    }
                    else {
                        state = projectRecord({ record, fresh: false, portListening, url, hostAvailable });
                    }
                }
            }
            else {
                this.freshRuns.delete(record.runId);
                this.suspectSince.delete(record.runId);
                state = projectRecord({ record, fresh: false, portListening, url: { ok: false }, hostAvailable });
            }
        }
        const actions = actionsFor(state, profile.builtin);
        return {
            name: profile.name,
            port,
            host,
            hostAvailable,
            dshHome: entry.dshHome === undefined
                ? null
                : {
                    path: entry.dshHome,
                    displayPath: displayPath(entry.dshHome),
                    definitionFrom: entry.definitionFrom ?? null,
                },
            description: entry.description,
            builtin: profile.builtin,
            profilePath: displayPath(join(this.paths.profilesDir, profile.name)),
            state,
            actions,
        };
    }
    async list() {
        const { config, profiles } = await this.withMutation(() => this.loadAndSyncConfig());
        const now = this.now();
        const views = await Promise.all(profiles.map(profile => this.viewFor(profile, config.profiles[profile.name], now)));
        return { profiles: views };
    }
    async suggestPort() {
        return this.withMutation(async () => {
            const { config } = await this.loadAndSyncConfig();
            const reserved = new Set(Object.values(config.profiles).map(entry => entry.port));
            return findFreePort({ reserved, bindable: port => this.bindable(port, LOOPBACK_HOST) });
        });
    }
    async localAddresses() {
        return { addresses: this.listAddresses() };
    }
    async resolveDshHomeInput(name, raw) {
        if (raw === undefined)
            return undefined;
        if (!isObject(raw))
            throw new Error('DSH_HOME 设置格式无效');
        if (raw.mode === 'shared')
            return {};
        if (raw.mode !== 'isolated')
            throw new Error('DSH_HOME 设置格式无效');
        const pathRaw = raw.path;
        const dshHome = pathRaw === undefined || pathRaw === null
            || (typeof pathRaw === 'string' && pathRaw.trim() === '')
            ? join(this.dataHomeRoot, name)
            : normalizeDshHome(pathRaw);
        const fromRaw = raw.definitionFrom;
        if (fromRaw !== undefined && fromRaw !== null && typeof fromRaw !== 'string') {
            throw new Error('Profile 定义来源无效');
        }
        const value = typeof fromRaw === 'string' ? fromRaw.trim() : '';
        if (value !== '' && !isSafeExistingName(value))
            throw new Error('Profile 定义来源无效');
        return { dshHome, ...(value === '' ? {} : { definitionFrom: value }) };
    }
    async assertDshHomeNoOverlap(name, dshHome, config) {
        const candidate = await canonicalizePath(dshHome);
        if (pathsOverlap(await canonicalizePath(this.paths.home), candidate)) {
            throw new Error('独立 DSH_HOME 不能与共享 DSH_HOME 重叠');
        }
        for (const [otherName, other] of Object.entries(config.profiles)) {
            if (otherName === name || other.dshHome === undefined)
                continue;
            if (pathsOverlap(candidate, await canonicalizePath(other.dshHome))) {
                throw new Error(`独立 DSH_HOME 不能与 Profile「${otherName}」的独立目录重叠`);
            }
        }
    }
    async assertDshHomeUsable(name, dshHome, config, definitionFrom, profiles) {
        await this.assertDshHomeNoOverlap(name, dshHome, config);
        if (definitionFrom !== undefined && !profiles.some(item => item.name === definitionFrom)
            && !await isWebProfileDirectory(join(dshHome, 'profiles', name))) {
            throw new Error(`Profile 定义来源「${definitionFrom}」不存在或不是 Web Profile`);
        }
    }
    /**
     * Give an isolated DSH_HOME its first definition of this profile. Copying is
     * skipped when the profile already exists there, so repeated starts and
     * concurrently prepared copies converge on the same directory.
     */
    async ensureIsolatedProfile(name, entry) {
        if (entry.dshHome === undefined)
            return;
        const profilesDir = join(entry.dshHome, 'profiles');
        const targetDir = join(profilesDir, name);
        try {
            await mkdir(entry.dshHome, { recursive: true, mode: 0o700 });
            let present = true;
            try {
                await lstat(targetDir);
            }
            catch (error) {
                if (error.code === 'ENOENT')
                    present = false;
                else
                    throw error;
            }
            if (present) {
                if (!await isWebProfileDirectory(targetDir)) {
                    throw new Error(`独立 DSH_HOME 中已有同名目录，但它不是 Web Profile：${targetDir}`);
                }
                return;
            }
            await mkdir(profilesDir, { recursive: true, mode: 0o700 });
            const stagingRoot = join(profilesDir, `${STAGING_PREFIX}seed-${randomUUID()}`);
            const stagingProfile = join(stagingRoot, name);
            try {
                await mkdir(stagingRoot, { mode: 0o700 });
                if (entry.definitionFrom === undefined) {
                    const template = this.templates.web;
                    if (template === undefined)
                        throw new Error('当前 DSH 安装缺少 Web profile 模板');
                    initProfile(stagingProfile, template.bundles);
                }
                else {
                    const source = (await discoverWebProfiles(this.paths.profilesDir, { templates: this.templates }))
                        .find(item => item.name === entry.definitionFrom);
                    if (source === undefined) {
                        throw new Error(`Profile 定义来源「${entry.definitionFrom}」不存在或不是 Web Profile`);
                    }
                    await copyProfileDefinition(source.dir, stagingProfile);
                }
                if (!await isWebProfileDirectory(stagingProfile))
                    throw new Error('来源不是有效的 Web Profile');
                try {
                    await rename(stagingProfile, targetDir);
                }
                catch (error) {
                    if (await isWebProfileDirectory(targetDir))
                        return;
                    throw error;
                }
            }
            finally {
                await rm(stagingRoot, { recursive: true, force: true }).catch(() => { });
            }
        }
        catch (error) {
            if (error instanceof Error && error.message.startsWith('无法初始化独立 DSH_HOME'))
                throw error;
            throw new Error(`无法初始化独立 DSH_HOME：${errorMessage(error)}`);
        }
    }
    async assertNotRunning(profile, entry, verb) {
        const view = await this.viewFor(profile, entry, this.now());
        if (view.state.kind === 'starting' || view.state.kind === 'running' || view.state.kind === 'stopping') {
            throw new Error(`Profile「${profile.name}」当前无法${verb}，请先停止并等待状态稳定`);
        }
    }
    async create(input) {
        const raw = isObject(input) ? input : {};
        const name = normalizeProfileName(raw.name);
        const port = parsePort(raw.port);
        const description = normalizeDescription(raw.description);
        const host = normalizeListenHost(raw.host, LOOPBACK_HOST);
        const dshInput = await this.resolveDshHomeInput(name, raw.dshHome);
        await this.withMutation(async () => {
            const { config, profiles } = await this.loadAndSyncConfig();
            if (reservedProfileNames(this.templates).has(name.toLowerCase())) {
                throw new Error(`「${name}」是保留名称，不能用作 Profile 名称`);
            }
            const existing = await listExistingProfileNames(this.paths.profilesDir);
            if (existing.some(item => item.toLowerCase() === name.toLowerCase())) {
                throw new Error(`已存在同名 Profile「${name}」`);
            }
            for (const [otherName, entry] of Object.entries(config.profiles)) {
                if (otherName !== name && entry.port === port) {
                    throw new Error(`端口 ${port} 已被 Profile「${otherName}」使用`);
                }
            }
            this.assertHostAvailable(host);
            if (dshInput?.dshHome !== undefined) {
                await this.assertDshHomeUsable(name, dshInput.dshHome, config, dshInput.definitionFrom, profiles);
            }
            if (!await this.bindable(port, host))
                throw new Error(`端口 ${port} 已被占用，请换一个端口`);
            const template = this.templates.web;
            if (template === undefined)
                throw new Error('当前 DSH 安装缺少 Web profile 模板');
            await mkdir(this.paths.profilesDir, { recursive: true });
            const stagingRoot = join(this.paths.profilesDir, `${STAGING_PREFIX}${randomUUID()}`);
            const stagingProfile = join(stagingRoot, name);
            const finalDir = join(this.paths.profilesDir, name);
            let moved = false;
            try {
                await mkdir(stagingRoot, { mode: 0o700 });
                initProfile(stagingProfile, template.bundles);
                if (!await isWebProfileDirectory(stagingProfile))
                    throw new Error('生成的 Profile 不是有效的 Web Profile');
                try {
                    await lstat(finalDir);
                    throw new Error(`已存在同名 Profile「${name}」`);
                }
                catch (error) {
                    if (error.code !== 'ENOENT')
                        throw error;
                }
                await rename(stagingProfile, finalDir);
                moved = true;
                await rm(stagingRoot, { recursive: true, force: true }).catch(() => { });
                config.profiles[name] = {
                    port,
                    description,
                    ...(host === LOOPBACK_HOST ? {} : { host }),
                    ...(dshInput?.dshHome === undefined ? {} : { dshHome: dshInput.dshHome }),
                    ...(dshInput?.definitionFrom === undefined ? {} : { definitionFrom: dshInput.definitionFrom }),
                };
                try {
                    await writeConfig(this.paths.configPath, config);
                }
                catch (error) {
                    await rm(finalDir, { recursive: true, force: true }).catch(() => { });
                    moved = false;
                    throw error;
                }
            }
            catch (error) {
                await rm(stagingRoot, { recursive: true, force: true }).catch(() => { });
                if (moved)
                    await rm(finalDir, { recursive: true, force: true }).catch(() => { });
                if (error instanceof Error && error.message.startsWith('已存在同名 Profile'))
                    throw error;
                throw new Error(`创建 Profile 失败：${errorMessage(error)}`);
            }
        });
    }
    async update(input) {
        const raw = isObject(input) ? input : {};
        const name = raw.name;
        if (!isSafeExistingName(name))
            throw new Error('Profile 名称无效');
        const port = parsePort(raw.port);
        const description = normalizeDescription(raw.description);
        const dshInput = await this.resolveDshHomeInput(name, raw.dshHome);
        await this.withMutation(async () => {
            const { config, profiles } = await this.loadAndSyncConfig();
            const profile = profiles.find(item => item.name === name);
            if (profile === undefined)
                throw new Error(`Profile「${name}」不存在或不是 Web Profile`);
            const entry = config.profiles[name];
            await this.assertNotRunning(profile, entry, '编辑');
            const currentHost = entry.host ?? LOOPBACK_HOST;
            const host = normalizeListenHost(raw.host, currentHost);
            this.assertHostAvailable(host);
            const dshHome = dshInput === undefined ? entry.dshHome : dshInput.dshHome;
            const definitionFrom = dshInput === undefined ? entry.definitionFrom : dshInput.definitionFrom;
            if (dshHome !== undefined) {
                await this.assertDshHomeUsable(name, dshHome, config, definitionFrom, profiles);
            }
            for (const [otherName, other] of Object.entries(config.profiles)) {
                if (otherName !== name && other.port === port) {
                    throw new Error(`端口 ${port} 已被 Profile「${otherName}」使用`);
                }
            }
            if ((port !== entry.port || host !== currentHost) && !await this.bindable(port, host)) {
                throw new Error(`端口 ${port} 已被占用，请换一个端口`);
            }
            config.profiles[name] = {
                port,
                description,
                ...(host === LOOPBACK_HOST ? {} : { host }),
                ...(dshHome === undefined ? {} : { dshHome }),
                ...(dshHome === undefined || definitionFrom === undefined ? {} : { definitionFrom }),
            };
            await writeConfig(this.paths.configPath, config);
        });
    }
    async remove(name, options) {
        if (!isSafeExistingName(name))
            throw new Error('Profile 名称无效');
        const deleteData = isObject(options) && options.deleteDshHome === true;
        await this.withMutation(async () => {
            const { config, profiles } = await this.loadAndSyncConfig();
            const profile = profiles.find(item => item.name === name);
            if (profile === undefined)
                throw new Error(`Profile「${name}」不存在或不是 Web Profile`);
            if (profile.builtin)
                throw new Error(`内置 Profile「${name}」不能删除`);
            const entry = config.profiles[name];
            const view = await this.viewFor(profile, entry, this.now());
            if (!view.actions.remove)
                throw new Error(`Profile「${name}」正在使用中，请先停止再删除`);
            if (deleteData && entry.dshHome !== undefined) {
                await this.assertDshHomeNoOverlap(name, entry.dshHome, config);
            }
            const profileDir = profile.dir;
            if (profileDir !== join(this.paths.profilesDir, name))
                throw new Error('拒绝删除不在 profiles 目录内的路径');
            let info;
            try {
                info = await lstat(profileDir);
            }
            catch (error) {
                throw new Error(`删除失败：${errorMessage(error)}`);
            }
            try {
                if (info.isSymbolicLink())
                    await unlink(profileDir);
                else
                    await rm(profileDir, { recursive: true, force: false });
            }
            catch (error) {
                throw new Error(`删除 Profile 失败：${errorMessage(error)}`);
            }
            await rm(this.paths.runDir(name), { recursive: true, force: true }).catch(() => { });
            await unlinkQuiet(this.paths.lockPath(name)).catch(() => { });
            delete config.profiles[name];
            await writeConfig(this.paths.configPath, config);
            if (deleteData && entry.dshHome !== undefined) {
                try {
                    await rm(entry.dshHome, { recursive: true, force: true });
                }
                catch (error) {
                    throw new Error(`Profile 已删除，但独立 DSH_HOME 未能删除：${errorMessage(error)}`);
                }
            }
        });
    }
    lockRecord(runId, profile) {
        return { version: 1, runId, profile, source: 'panel', createdAt: new Date(this.now()).toISOString() };
    }
    async createLock(path, lock) {
        let handle;
        try {
            handle = await open(path, 'wx', 0o600);
        }
        catch (error) {
            if (error.code === 'EEXIST')
                return false;
            throw new Error(`无法写入运行锁：${errorMessage(error)}`);
        }
        try {
            await handle.writeFile(`${JSON.stringify(lock)}\n`, 'utf8');
            await handle.sync();
        }
        finally {
            await handle.close();
        }
        await chmod(path, 0o600).catch(() => { });
        return true;
    }
    async lastLogLine(name) {
        try {
            const lines = await readTailLines(this.paths.logPath(name), 5);
            for (let index = lines.length - 1; index >= 0; index -= 1) {
                const line = lines[index].trim();
                if (line !== '') {
                    const stripped = line.startsWith('[web-profiles] ') ? line.slice('[web-profiles] '.length) : line;
                    return redactText(stripped).slice(0, 240);
                }
            }
        }
        catch { /* the error below still names the exit */ }
        return null;
    }
    async waitForStart(name, runId, child) {
        const exited = { value: null };
        child.once('exit', (code, signal) => { exited.value = { code, signal }; });
        const deadline = Date.now() + 1500;
        while (Date.now() < deadline) {
            const state = await readJsonRecord(this.paths.statePath(name), parseRunRecord);
            if (state.kind === 'ok' && state.value.runId === runId) {
                if (state.value.phase === 'failed')
                    throw new Error(state.value.lastError ?? '启动失败');
                if (state.value.phase === 'stopped')
                    throw new Error('启动已停止');
                if (state.value.phase === 'starting' || state.value.phase === 'running')
                    return;
            }
            if (exited.value !== null) {
                const detail = await this.lastLogLine(name);
                const code = exited.value.signal ?? String(exited.value.code);
                throw new Error(detail === null ? `启动器异常退出（${code}）` : `启动失败：${detail}`);
            }
            await delay(40);
        }
    }
    async start(name) {
        await this.withMutation(async () => {
            const { config, profiles } = await this.loadAndSyncConfig();
            const profile = profiles.find(item => item.name === name);
            if (profile === undefined)
                throw new Error(`Profile「${name}」不存在或不是 Web Profile`);
            const entry = config.profiles[name];
            if (!isSafeExistingName(name))
                throw new Error('Profile 名称无效');
            const host = entry.host ?? LOOPBACK_HOST;
            this.assertHostAvailable(host);
            await this.ensureIsolatedProfile(name, entry);
            await this.ensureStateDirs(name);
            const lockPath = this.paths.lockPath(name);
            const launchPath = this.paths.launchUrlPath(name);
            for (let attempt = 0; attempt < 6; attempt += 1) {
                const { record, lock } = await this.readRunAndLock(name);
                if (lock.kind === 'ok') {
                    const lockValue = lock.value;
                    if (lockValue.profile !== name)
                        throw new Error('运行锁属于其他 Profile');
                    if (record.kind === 'ok' && record.value.runId === lockValue.runId && isActivePhase(record.value.phase)) {
                        const value = record.value;
                        if (heartbeatFresh(value, this.now())) {
                            throw new Error(`Profile「${name}」${BUSY[value.phase]}，无法再次启动`);
                        }
                        await delay(HEARTBEAT_GRACE_MS + 150);
                        const again = await this.readRunAndLock(name);
                        if (again.lock.kind === 'ok' && again.lock.value.runId === lockValue.runId
                            && again.record.kind === 'ok' && again.record.value.runId === lockValue.runId
                            && isActivePhase(again.record.value.phase)) {
                            if (heartbeatFresh(again.record.value, this.now())) {
                                throw new Error(`Profile「${name}」${BUSY[again.record.value.phase]}，无法再次启动`);
                            }
                            if (await this.portListening(entry.port, host)) {
                                throw new Error(`Profile「${name}」的端口 ${entry.port} 仍被占用，无法启动`);
                            }
                        }
                        else if (again.lock.kind === 'ok' && again.lock.value.runId === lockValue.runId) {
                            throw new Error(`Profile「${name}」状态正在变化，请稍后再试`);
                        }
                        await unlinkQuiet(lockPath);
                        await unlinkQuiet(launchPath);
                        continue;
                    }
                    if (record.kind === 'ok' && record.value.runId === lockValue.runId) {
                        await unlinkQuiet(lockPath);
                        await unlinkQuiet(launchPath);
                        continue;
                    }
                    const born = Date.parse(lockValue.createdAt);
                    if (Number.isFinite(born) && this.now() - born < LOCK_STATE_GRACE_MS) {
                        throw new Error(`Profile「${name}」正在启动，请稍候`);
                    }
                    await unlinkQuiet(lockPath);
                    await unlinkQuiet(launchPath);
                    continue;
                }
                if (lock.kind === 'corrupt') {
                    let age = Number.POSITIVE_INFINITY;
                    try {
                        age = this.now() - (await stat(lockPath)).mtimeMs;
                    }
                    catch { /* vanished */ }
                    if (age < LOCK_STATE_GRACE_MS)
                        throw new Error(`Profile「${name}」正在启动，请稍候`);
                    await unlinkQuiet(lockPath);
                    await unlinkQuiet(launchPath);
                    continue;
                }
                if (record.kind === 'ok' && isActivePhase(record.value.phase)) {
                    if (await this.portListening(entry.port, host)) {
                        throw new Error(`Profile「${name}」的端口 ${entry.port} 仍被占用，无法启动`);
                    }
                    await unlinkQuiet(launchPath);
                }
                if (!await this.bindable(entry.port, host))
                    throw new Error(`端口 ${entry.port} 已被占用，无法启动`);
                const runId = randomUUID();
                if (!await this.createLock(lockPath, this.lockRecord(runId, name)))
                    continue;
                try {
                    const flags = runnerFlags({
                        home: this.paths.home, profile: name, port: entry.port, host, source: 'panel',
                        dshHome: entry.dshHome ?? this.paths.home, installAnchor: this.installAnchor, runId,
                    });
                    const child = spawn(this.runtime.node, [this.runnerPath, ...flags], {
                        cwd: this.paths.home,
                        env: childEnvironment(this.env, this.paths.home, this.runtime),
                        detached: true,
                        stdio: 'ignore',
                        windowsHide: true,
                    });
                    child.unref();
                    await this.waitForStart(name, runId, child);
                    return;
                }
                catch (error) {
                    await unlinkQuiet(lockPath).catch(() => { });
                    await unlinkQuiet(launchPath).catch(() => { });
                    throw error;
                }
            }
            throw new Error('无法取得 Profile 启动锁，请稍后重试');
        });
    }
    async stop(name) {
        if (!isSafeExistingName(name))
            throw new Error('Profile 名称无效');
        await this.withMutation(async () => {
            const { profiles } = await this.loadAndSyncConfig();
            if (!profiles.some(item => item.name === name))
                throw new Error(`Profile「${name}」不存在或不是 Web Profile`);
            const { record, lock } = await this.readRunAndLock(name);
            if (record.kind === 'missing')
                return;
            if (record.kind === 'corrupt')
                throw new Error('运行状态文件损坏，无法停止');
            const value = record.value;
            if (!isActivePhase(value.phase))
                return;
            if (lock.kind !== 'ok' || lock.value.runId !== value.runId)
                throw new Error('运行状态与锁不一致，无法停止');
            const recentlyFresh = heartbeatFresh(value, this.now()) || this.freshRuns.has(value.runId);
            if (!recentlyFresh)
                throw new Error('心跳中断，无法安全停止该 Profile，请查看日志后手动处理');
            if (value.phase === 'stopping')
                return;
            try {
                process.kill(value.runnerPid, 'SIGTERM');
            }
            catch (error) {
                if (error.code === 'ESRCH') {
                    const again = await this.readRunAndLock(name);
                    if (again.record.kind === 'ok' && again.record.value.runId === value.runId && isActivePhase(again.record.value.phase)) {
                        throw new Error('启动器已退出，无法停止该 Profile');
                    }
                    return;
                }
                throw new Error(`无法向启动器发送停止信号：${errorMessage(error)}`);
            }
            const deadline = Date.now() + 1500;
            while (Date.now() < deadline) {
                const now = await this.readRunAndLock(name);
                if (now.record.kind !== 'ok' || now.record.value.runId !== value.runId
                    || !isActivePhase(now.record.value.phase) || now.record.value.phase === 'stopping')
                    return;
                await delay(40);
            }
        });
    }
    async readyLaunchUrl(name) {
        const view = (await this.list()).profiles.find(item => item.name === name);
        if (view === undefined)
            throw new Error(`Profile「${name}」不存在或不是 Web Profile`);
        if (view.state.kind !== 'running')
            throw new Error(`Profile「${name}」尚未运行`);
        if (!view.state.openable)
            throw new Error(view.state.urlProblem ?? URL_UNAVAILABLE);
        let text;
        try {
            text = await readFile(this.paths.launchUrlPath(name), 'utf8');
        }
        catch {
            throw new Error(URL_UNAVAILABLE);
        }
        const checked = checkLaunchUrl(text, view.host, view.port);
        if (!checked.ok)
            throw new Error(URL_UNAVAILABLE);
        return { url: checked.url };
    }
    async open(name) {
        return this.readyLaunchUrl(name);
    }
    async accessUrl(name) {
        return this.readyLaunchUrl(name);
    }
    async logs(name) {
        if (!isSafeExistingName(name))
            throw new Error('Profile 名称无效');
        const { profiles } = await this.withMutation(() => this.loadAndSyncConfig());
        if (!profiles.some(item => item.name === name))
            throw new Error(`Profile「${name}」不存在或不是 Web Profile`);
        const lines = await readTailLines(this.paths.logPath(name), 200);
        return { lines: lines.map(line => redactText(line)) };
    }
    async command(name) {
        if (!isSafeExistingName(name))
            throw new Error('Profile 名称无效');
        const view = (await this.list()).profiles.find(item => item.name === name);
        if (view === undefined)
            throw new Error(`Profile「${name}」不存在或不是 Web Profile`);
        if (!view.actions.copy)
            throw new Error(`Profile「${name}」当前状态不能复制启动命令`);
        this.assertHostAvailable(view.host);
        let dshHome = view.dshHome?.path ?? this.paths.home;
        if (view.dshHome !== null) {
            await this.withMutation(async () => {
                const { config } = await this.loadAndSyncConfig();
                const entry = config.profiles[name];
                if (entry === undefined)
                    throw new Error(`Profile「${name}」不存在或不是 Web Profile`);
                dshHome = entry.dshHome ?? this.paths.home;
                await this.ensureIsolatedProfile(name, entry);
            });
        }
        const command = buildRunnerCommand(this.runtime, this.runnerPath, {
            home: this.paths.home, profile: name, port: view.port, host: view.host, source: 'command',
            dshHome, installAnchor: this.installAnchor,
        });
        return { profile: name, port: view.port, command };
    }
}
//# sourceMappingURL=controller.js.map