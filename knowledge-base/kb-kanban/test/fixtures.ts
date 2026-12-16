import type { KbNote, KbSnapshot } from '../src/contract.ts'

export function note(overrides: Partial<KbNote> & Pick<KbNote, 'id' | 'title'>): KbNote {
  return {
    path: `/vault/wiki/${overrides.id}`,
    type: '',
    domains: [],
    aliases: [],
    description: '',
    createdAt: 0,
    ...overrides,
  }
}

export function snapshot(notes: readonly KbNote[], total: number = notes.length): KbSnapshot {
  return { generatedAt: 0, scope: 'wiki', total, notes: [...notes] }
}
