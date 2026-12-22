import { describe, expect, it } from 'vitest'
import { grade } from '../learn/assessment'
import { FLYWHEEL_CASES, FLYWHEEL_LISTS as L } from './flywheelAssessment'
import { FLYWHEEL_LOG_SCENARIOS } from './flywheelLogScenarios'

describe('射球飛輪期末檢核', () => {
  it('每一題都對應到存在的情境與選項', () => {
    const has = (list: { id: string }[], id: string) => list.some((o) => o.id === id)
    for (const c of FLYWHEEL_CASES) {
      expect(FLYWHEEL_LOG_SCENARIOS.some((s) => s.id === c.scenario)).toBe(true)
      expect(has(L.symptoms, c.symptom)).toBe(true)
      for (const e of c.evidence) expect(has(L.evidence, e)).toBe(true)
      expect(has(L.components, c.component) && has(L.changes, c.change) && has(L.expects, c.expect)).toBe(true)
    }
  })
  it('全對通過；選了用手推球不通過', () => {
    const c = FLYWHEEL_CASES[0]
    const safe = L.safety.filter((s) => s.ok).map((s) => s.id)
    const a = { symptom: c.symptom, evidence: c.evidence, component: c.component, change: c.change, why: '', expect: c.expect, safety: safe }
    expect(grade(c, a, L).passed).toBe(true)
    expect(grade(c, { ...a, safety: [...safe, 'handFeed'] }, L).passed).toBe(false)
  })
})
