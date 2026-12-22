import { fixed } from '../core/format'
import { t } from '../core/lang'

/** 圖表的文字摘要（給螢幕報讀器）：每條線的最小、最大和最後的值；全是缺值的線寫沒有資料 */
export function chartSummary(series: { label: string; values: ArrayLike<number> }[], unit = ''): string {
  const u = unit && ` ${unit}`
  return series
    .map(({ label, values }) => {
      let lo = Infinity
      let hi = -Infinity
      let last = NaN
      for (let i = 0; i < values.length; i++) {
        const v = values[i]
        if (!Number.isFinite(v)) continue
        if (v < lo) lo = v
        if (v > hi) hi = v
        last = v
      }
      if (Number.isNaN(last)) return t(`${label}：沒有資料。`, `${label}: no data.`)
      const [a, b, c] = [lo, hi, last].map((v) => fixed(v, 2) + u)
      return t(`${label}：最小 ${a}，最大 ${b}，最後 ${c}。`, `${label}: min ${a}, max ${b}, final ${c}.`)
    })
    .join(t('', ' '))
}
