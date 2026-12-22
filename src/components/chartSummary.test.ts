import { describe, expect, it } from 'vitest'
import { chartSummary } from './chartSummary'

describe('圖表文字摘要', () => {
  it('每條線列出最小、最大、最後，略過缺值', () => {
    expect(chartSummary([{ label: '位置', values: [0, 2, NaN, 1, NaN] }], 'm')).toBe('位置：最小 0.00 m，最大 2.00 m，最後 1.00 m。')
  })
  it('整條都是缺值', () => {
    expect(chartSummary([{ label: 'a', values: [NaN] }, { label: 'b', values: [] }])).toBe('a：沒有資料。b：沒有資料。')
  })
})
