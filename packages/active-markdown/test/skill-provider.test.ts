import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

import {
  BUNDLED_SKILL_RANK,
  SKILL_DESCRIPTION,
  SKILL_NAME,
  createSkillProvider,
  registerSkillProvider,
  type SkillEntry,
  type SkillHostContext,
  type SkillProviderLike,
} from '../src/skill-provider.ts'

const BODY = fileURLToPath(new URL('../assets/skill/active-markdown.md', import.meta.url))

test('provider 只暴露一个用户可调用的 bundled 技能', async () => {
  const provider = createSkillProvider()
  assert.equal(provider.name, SKILL_NAME)
  const entries = await provider.list()
  assert.equal(entries.length, 1)
  const entry = entries[0]!
  assert.equal(entry.name, SKILL_NAME)
  assert.equal(entry.description, SKILL_DESCRIPTION)
  assert.deepEqual(entry.invocation, { modelInvocable: false, userInvocable: true })
  assert.equal(entry.source, 'bundled')
  assert.equal(entry.provider, SKILL_NAME)
  assert.equal(entry.rank, BUNDLED_SKILL_RANK)
  assert.equal(entry.resourceBase.path, fileURLToPath(new URL('../assets/skill/', import.meta.url)))
})

test('get 读取当前正文文件', async () => {
  const provider = createSkillProvider()
  const [candidate] = await provider.list()
  const loaded = await provider.get(candidate as SkillEntry)
  assert.equal(loaded.content, await readFile(BODY, 'utf8'))
})

test('注册走 skills 服务，且在服务出现后才注册', () => {
  const registered: SkillProviderLike[] = []
  const injected: string[][] = []
  const ctx: SkillHostContext = {
    inject(deps, callback) {
      injected.push([...deps])
      callback({ skills: { registerProvider: (create: () => SkillProviderLike) => registered.push(create()) } })
    },
  }
  registerSkillProvider(ctx)
  assert.deepEqual(injected, [['skills']])
  assert.equal(registered.length, 1)
  assert.equal(registered[0]!.name, SKILL_NAME)
})

test('skills 服务缺失时跳过注册', () => {
  let called = false
  const ctx: SkillHostContext = {
    inject(_deps, callback) {
      callback({})
      called = true
    },
  }
  registerSkillProvider(ctx)
  assert.equal(called, true)
})
