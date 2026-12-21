import { describe, expect, it } from 'vitest'
import { buildBackup, parseBackup } from './backup'

const now = new Date('2026-12-21T00:00:00Z')

describe('備份檔', () => {
  it('存了再讀回來一樣，不帶語言和統計設定', () => {
    const text = buildBackup({ lessons: { kg: true }, 'flywheel:gains': { gains: null }, lang: 'en', 'stats-off': true }, '1.0.0', now)
    expect(parseBackup(text)).toEqual({ ok: true, data: { lessons: { kg: true }, 'flywheel:gains': { gains: null } }, createdAt: now.toISOString() })
  })
  it('匯入時也不收語言、統計設定和奇怪的名稱', () => {
    const r = parseBackup(JSON.stringify({ app: 'elevator-tuner-backup', format: 1, data: { 'stats-off': false, 'a b': 1, theme: 'dark' } }))
    expect(r).toEqual({ ok: true, data: { theme: 'dark' }, createdAt: null })
  })
  it.each(['', 'null', '[]', '{}', '{"app":"elevator-tuner-backup","format":2,"data":{"a":1}}', '{"app":"elevator-tuner-backup","format":1}', '{"app":"elevator-tuner-backup","format":1,"data":{}}'])('不合格的檔案給錯誤：%s', (s) => {
    expect(parseBackup(s).ok).toBe(false)
  })
})
