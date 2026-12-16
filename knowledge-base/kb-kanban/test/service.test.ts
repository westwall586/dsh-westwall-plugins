import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'

import KbKanban from '../src/index.ts'

async function vaultWith(count: number): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'kb-kanban-service-'))
  await mkdir(join(root, 'wiki'), { recursive: true })
  for (let index = 0; index < count; index++) {
    await writeFile(join(root, 'wiki', `note-${index}.md`), '---\ntype: topic\n---\n')
  }
  return root
}

function setConfig(ctx: Context, root: string): void {
  ;(ctx as unknown as { fiber: { rawConfig: unknown } }).fiber.rawConfig = { knowledgeBasePath: root }
}

test('snapshot 每次读取构造时上下文里的当前配置路径', async () => {
  const first = await vaultWith(1)
  const second = await vaultWith(2)
  try {
    const ctx = new Context()
    const service = new KbKanban(ctx)
    setConfig(ctx, first)
    const one = await service.snapshot()
    assert.equal(one.status, 'ok')
    if (one.status === 'ok') assert.equal(one.snapshot.total, 1)

    setConfig(ctx, second)
    const two = await service.snapshot()
    assert.equal(two.status, 'ok')
    if (two.status === 'ok') assert.equal(two.snapshot.total, 2)
  } finally {
    await rm(first, { recursive: true, force: true })
    await rm(second, { recursive: true, force: true })
  }
})
