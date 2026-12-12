import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

import {
  BUNDLED_SKILL_RANK,
  SKILL_NAME,
  createSkillProvider,
  parseSkillFile,
  registerSkillProvider,
  type SkillHostContext,
  type SkillProviderLike,
} from '../src/skill-provider.ts'

const ASSET = fileURLToPath(new URL('../assets/skill/active-markdown/SKILL.md', import.meta.url))

test('frontmatter 解析出三个键，正文去掉 frontmatter', () => {
  const { frontmatter, content } = parseSkillFile('---\nname: a\ndescription: b\ndisable-model-invocation: true\n---\n\n正文。\n')
  assert.deepEqual(frontmatter, { name: 'a', description: 'b', disableModelInvocation: true })
  assert.equal(content, '\n正文。\n')
})

test('缺少 name 或 description 时拒绝解析', () => {
  assert.throws(() => parseSkillFile('---\ndescription: b\n---\n'), /缺少 name/)
  assert.throws(() => parseSkillFile('---\nname: a\n---\n'), /缺少 description/)
  assert.throws(() => parseSkillFile('没有 frontmatter'), /缺少 frontmatter/)
})

test('provider 的元数据来自 SKILL.md，正文不含 frontmatter', async () => {
  const provider = createSkillProvider()
  assert.equal(provider.name, SKILL_NAME)

  const [candidate] = await provider.list()
  assert.ok(candidate !== undefined, '缺少候选')
  assert.equal(candidate.name, SKILL_NAME)
  assert.equal(candidate.provider, SKILL_NAME)
  assert.equal(candidate.source, 'bundled')
  assert.equal(candidate.rank, BUNDLED_SKILL_RANK)
  assert.equal(candidate.resourceBase.path, fileURLToPath(new URL('../assets/skill/active-markdown/', import.meta.url)))
  assert.deepEqual(candidate.invocation, { modelInvocable: false, userInvocable: true })

  const loaded = await provider.get(candidate)
  assert.ok(loaded !== undefined)
  assert.ok(loaded.content !== undefined)
  assert.doesNotMatch(loaded.content, /^---/)
  assert.match(loaded.content, /安装或更新/)
  assert.match(loaded.description, /安装或更新 active-markdown 命令/)
})

test('正文与 frontmatter 与文件一致', async () => {
  const source = await readFile(ASSET, 'utf8')
  const parsed = parseSkillFile(source)
  const provider = createSkillProvider()
  const loaded = await provider.get((await provider.list())[0]!)
  assert.ok(loaded !== undefined)
  assert.equal(loaded.description, parsed.frontmatter.description)
  assert.equal(loaded.content, parsed.content)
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
