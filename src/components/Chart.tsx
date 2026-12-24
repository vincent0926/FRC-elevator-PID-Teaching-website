import { useEffect, useMemo, useRef } from 'react'
import uPlot from 'uplot'
import 'uplot/dist/uPlot.min.css'
import { t } from '../core/lang'
import { lineCues } from './seriesStyle'
import { chartSummary } from './chartSummary'

/**
 * uPlot 包一層。顏色用 CSS 變數名稱，主題切換時重畫。
 * 大量時序資料（日誌 6 萬點以上）也順。
 */

export interface ChartSeries {
  label: string
  /** CSS 變數名稱，例如 '--blue' */
  color: string
  dash?: boolean
  width?: number
  values: ArrayLike<number>
  scale?: string
}

export interface ChartProps {
  title?: string
  x: ArrayLike<number>
  series: ChartSeries[]
  height?: number
  yLabel?: string
  /** 同一組 key 的圖表游標與縮放連動 */
  syncKey?: string
  /** 標示的時段（x 軸單位） */
  bands?: [number, number][]
  xLabel?: string
  /** 圖例裡 x 的名稱（預設「時間」） */
  xName?: string
  /** 圖的說明：看什麼、怎麼判斷（標題下面的小字） */
  note?: string
  /** 播放中的時間（x 軸單位）：畫一條直線，圖例顯示這個時間的數值；null = 不畫 */
  cursorX?: number | null
}

/** 圖的說明只先顯示第一句，其餘點開才看（一頁五張圖時不會變成一整面字） */
function ChartNote({ note }: { note: string }) {
  const m = /^(.+?(?:。|\.(?=\s)))\s*(.+)$/s.exec(note)
  if (!m) return <p className="chart-note small muted">{note}</p>
  return (
    <details className="chart-note small muted">
      <summary>{m[1]}</summary>
      <span>{m[2]}</span>
    </details>
  )
}

/** uPlot 只認 null 為斷點，NaN 會弄壞 y 軸範圍 */
function withGaps(v: ArrayLike<number>): ArrayLike<number | null> {
  for (let i = 0; i < v.length; i++) {
    if (!Number.isFinite(v[i])) return Array.from(v, (y) => (Number.isFinite(y) ? y : null))
  }
  return v
}

/** 把游標放到時間 t（null 或不是有限數字就移到圖外，不顯示） */
function placeCursor(u: uPlot, t: number | null) {
  if (t === null || !Number.isFinite(t)) u.setCursor({ left: -10, top: -10 })
  else u.setCursor({ left: u.valToPos(t, 'x'), top: u.bbox.height / (2 * devicePixelRatio) })
}

function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888'
}

export function Chart({ title, x, series, height = 220, yLabel, syncKey, bands, xLabel = 's', xName = t('時間', 'Time'), note, cursorX = null }: ChartProps) {
  const box = useRef<HTMLDivElement>(null)
  const plot = useRef<uPlot | null>(null)
  // 目前的播放時間：重畫（換主題）之後要把時間線放回去
  const cursorRef = useRef<number | null>(cursorX)

  useEffect(() => {
    const el = box.current
    if (!el) return
    let disposed = false

    const build = () => {
      plot.current?.destroy()
      const ink3 = cssVar('--ink-3')
      const grid = cssVar('--line-2')
      const bandColor = cssVar('--mark')
      const cues = lineCues(series)
      // 第二條以後的實線每隔一段畫一個圓點（等距挑 8 個資料點）
      const markerIdx = () => Array.from({ length: 8 }, (_, i) => Math.round(((i + 0.5) * (x.length - 1)) / 8))
      // 每個軸各自一份：uPlot 會改寫傳進去的 grid、ticks 物件，共用會讓 y 軸不畫刻度
      const axis = (): uPlot.Axis => ({ stroke: ink3, grid: { stroke: grid, width: 1 }, ticks: { stroke: grid, width: 1 }, font: '12px ' + cssVar('--font') })
      const opts: uPlot.Options = {
        width: Math.max(200, el.clientWidth),
        height,
        // 只畫垂直的時間線；水平線在播放時會停在圖中間，看起來像一條資料
        cursor: syncKey ? { y: false, sync: { key: syncKey, setSeries: false }, drag: { x: true, y: false } } : { y: false, drag: { x: true, y: false } },
        legend: { show: true },
        scales: { x: { time: false } },
        axes: [
          {
            ...axis(),
            size: 24,
            space: 48,
            values: (_u, splits) =>
              splits.map((v, i) => (v == null || !Number.isFinite(v) ? '' : xLabel && i === 0 ? `${+v.toFixed(4)} ${xLabel}` : `${+v.toFixed(4)}`)),
          },
          { ...axis(), label: yLabel, labelSize: yLabel ? 14 : 0, labelGap: 2, labelFont: '12px ' + cssVar('--font'), size: 46 },
        ],
        series: [
          { label: xName, value: (_u, v) => (v == null || !Number.isFinite(v) ? '' : xLabel ? `${+v.toFixed(3)} ${xLabel}` : `${+v.toFixed(3)}`) },
          ...series.map((s, i) => ({
            label: s.label,
            value: (_u: uPlot, v: number) => (v == null || !Number.isFinite(v) ? '' : `${+v.toFixed(3)}`),
            stroke: cssVar(s.color),
            width: s.width ?? 1.75,
            dash: cues[i].dash,
            // 明確傳 undefined 會蓋掉 uPlot 預設的 'y'，y 軸就畫不出刻度
            ...(s.scale ? { scale: s.scale } : {}),
            points: cues[i].marker
              ? { show: true, size: 6, width: 1.5, stroke: cssVar(s.color), fill: cssVar('--panel'), space: 0, filter: markerIdx }
              : { show: false },
          })),
        ],
        hooks: bands?.length
          ? {
              drawClear: [
                (u: uPlot) => {
                  const ctx = u.ctx
                  ctx.save()
                  ctx.fillStyle = bandColor
                  ctx.globalAlpha = 0.2
                  for (const [a, b] of bands) {
                    const x0 = u.valToPos(a, 'x', true)
                    const x1 = u.valToPos(b, 'x', true)
                    ctx.fillRect(x0, u.bbox.top, Math.max(2, x1 - x0), u.bbox.height)
                  }
                  ctx.restore()
                },
              ],
            }
          : undefined,
      }
      const data = [x, ...series.map((s) => withGaps(s.values))] as unknown as uPlot.AlignedData
      plot.current = new uPlot(opts, data, el)
      placeCursor(plot.current, cursorRef.current)
    }

    build()
    const ro = new ResizeObserver(() => {
      if (!disposed && plot.current) plot.current.setSize({ width: Math.max(200, el.clientWidth), height })
    })
    ro.observe(el)
    const onTheme = () => build()
    window.addEventListener('themechange', onTheme)
    const mq = matchMedia('(prefers-color-scheme: dark)')
    mq.addEventListener('change', onTheme)
    return () => {
      disposed = true
      ro.disconnect()
      window.removeEventListener('themechange', onTheme)
      mq.removeEventListener('change', onTheme)
      plot.current?.destroy()
      plot.current = null
    }
  }, [x, series, height, yLabel, syncKey, bands, xLabel, xName])

  // 播放時把游標放到目前時間：圖上有一條直線，圖例顯示這一刻每條線的數值
  // ref 在 commit 之後才更新：被丟掉的 render 不會影響之後的重畫
  useEffect(() => {
    cursorRef.current = cursorX
    if (plot.current) placeCursor(plot.current, cursorX)
  }, [cursorX, x, series])

  const summary = useMemo(() => chartSummary(series, yLabel), [series, yLabel])

  return (
    <figure className="chart-box" style={{ margin: 0 }}>
      {title && <figcaption className="chart-title">{title}</figcaption>}
      {note && <ChartNote note={note} />}
      {/* 圖是畫在 canvas 上的，螢幕報讀器讀不到：給一段文字摘要 */}
      <p className="sr-only">{summary}</p>
      <div ref={box} />
    </figure>
  )
}
