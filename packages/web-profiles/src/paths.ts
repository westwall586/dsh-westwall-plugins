import { join, resolve } from 'node:path'

/** Every file the console owns under one DSH home. */
export interface StorePaths {
  readonly home: string
  readonly profilesDir: string
  readonly configDir: string
  readonly configPath: string
  readonly stateRoot: string
  readonly locksDir: string
  readonly runsDir: string
  lockPath(name: string): string
  runDir(name: string): string
  statePath(name: string): string
  launchUrlPath(name: string): string
  logPath(name: string): string
}

export const CONFIG_FILENAME = 'dsh-web-profiles.json'
export const STATE_DIR_NAME = 'dsh-web-profiles'

export function storePaths(home: string): StorePaths {
  const root = resolve(home)
  const configDir = join(root, 'config')
  const stateRoot = join(root, 'state', STATE_DIR_NAME)
  const locksDir = join(stateRoot, 'locks')
  const runsDir = join(stateRoot, 'runs')
  return {
    home: root,
    profilesDir: join(root, 'profiles'),
    configDir,
    configPath: join(configDir, CONFIG_FILENAME),
    stateRoot,
    locksDir,
    runsDir,
    lockPath: name => join(locksDir, `${name}.lock`),
    runDir: name => join(runsDir, name),
    statePath: name => join(runsDir, name, 'state.json'),
    launchUrlPath: name => join(runsDir, name, 'launch-url'),
    logPath: name => join(runsDir, name, 'server.log'),
  }
}
