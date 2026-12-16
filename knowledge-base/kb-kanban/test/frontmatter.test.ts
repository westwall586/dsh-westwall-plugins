import test from 'node:test'
import assert from 'node:assert/strict'

import { parseFrontmatter } from '../src/frontmatter.ts'

test('读取 type、块列表、描述与空列表', () => {
  const parsed = parseFrontmatter([
    '---',
    'type: opensource',
    'domains:',
    '  - AI-Agent',
    '  - AI-Coding',
    'aliases:',
    '  - LLM Wiki 桌面应用',
    '  - nashsu llm_wiki',
    'description: 把"知识"按四层显式化：业务、架构、系统与基建。',
    'sources:',
    '  - "[示例](https://example.com/a:b)"',
    '---',
    '',
    '正文不参与解析。',
  ].join('\n'))
  assert.deepEqual(parsed, {
    type: 'opensource',
    domains: ['AI-Agent', 'AI-Coding'],
    aliases: ['LLM Wiki 桌面应用', 'nashsu llm_wiki'],
    description: '把"知识"按四层显式化：业务、架构、系统与基建。',
  })
})

test('缺少字段与空列表回落默认值', () => {
  assert.deepEqual(parseFrontmatter('---\ntype: method\naliases: []\n---\nbody'), {
    type: 'method',
    domains: [],
    aliases: [],
    description: '',
  })
})

test('没有 frontmatter 或没有闭合分隔线时全部用默认值', () => {
  const defaults = { type: '', domains: [], aliases: [], description: '' }
  assert.deepEqual(parseFrontmatter('正文'), defaults)
  assert.deepEqual(parseFrontmatter('---\ntype: topic\ndescription: 未闭合'), defaults)
})

test('支持单值标量、引号与行内数组', () => {
  const parsed = parseFrontmatter([
    '---',
    'type: "viewpoint"',
    'domains: AI-Agent',
    'aliases: ["中文 引号", \'英文引号\']',
    'description: "包含冒号: 与括号（示例）"',
    '---',
  ].join('\n'))
  assert.deepEqual(parsed, {
    type: 'viewpoint',
    domains: ['AI-Agent'],
    aliases: ['中文 引号', '英文引号'],
    description: '包含冒号: 与括号（示例）',
  })
})
