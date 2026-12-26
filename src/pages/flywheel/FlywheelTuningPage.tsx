import { useEffect, useMemo, useRef, useState } from 'react'
import { downloadBlob } from '../../app/download'
import { useStore } from '../../app/store'
import { countEvent } from '../../app/telemetry'
import { Chart, type ChartSeries } from '../../components/Chart'
import { SERIES_STYLE } from '../../components/seriesStyle'
import { StepBar } from '../../components/StepBar'
import { computeFlywheelFeedforward, theoryGains, type FlywheelGains } from '../../core/flywheel/flywheel'
import { checkFlywheelLog, describeFlywheelChange, diagnoseFlywheel, estimateFlywheelGains, FLYWHEEL_ISSUE_LABEL, FLYWHEEL_ISSUE_ORDER, flywheelGainText, type FlywheelIssue, type FlywheelIssueKey } from '../../core/flywheel/diagnose'
import { alignFlywheel, FLYWHEEL_ROLES, flywheelOptions, flywheelWpilog, missingFlywheelRoles, parseFlywheelMapping, SPEED_UNITS, suggestFlywheelMapping, type FlywheelLog, type FlywheelMapping, type FlywheelRole } from '../../core/flywheel/log'
import { fixed } from '../../core/format'
import { t } from '../../core/lang'
import type { ScanResult } from '../../core/log/reader'
import { usePersisted } from '../../storage/usePersisted'
import { CYCLE_ENTRY } from '../../core/log/fieldMap'
import { extractLog, scanLog } from '../../workers/client'
import { entryLabel } from '../tuning/FieldMappingTable'
import { FLYWHEEL_LESSONS } from './flywheelLessons'
import { FLYWHEEL_LOG_SCENARIOS, makeFlywheelSample } from './flywheelLogScenarios'
import { clearFlywheelLog, peekFlywheelLog, useCustomGains, useFlywheelKnobs, useFlywheelMechanism, useFlywheelRounds, useShotPlan } from './flywheelStore'

/**
 * 射球飛輪 2F 調參建議：流程跟電梯、手臂一樣（資料檢查 → 找問題 → 處理一個 → 上機驗證），
 * 但速度控制看的欄位和規則不同，所以有自己的欄位表和診斷（core/flywheel/log.ts、diagnose.ts，決策 169）。
 */

const TAU = 2 * Math.PI
const STATUS_MARK = { pass: '✓', warn: '!', fail: '✕', skip: '–' } as const

interface Loaded {
  log: FlywheelLog
  name: string
  /** 練習用範例的情境 id */
  scenario?: string
  /** 3F 送來的：模擬時用的參數 */
  simGains?: FlywheelGains
  /** 範例改用預設飛輪做的：建議不能套用到使用者的飛輪 */
  standIn?: boolean
}

function initialLog(): Loaded | null {
  const h = peekFlywheelLog()
  return h ? { log: h.log, name: t('3F 模擬', '3F sim'), simGains: h.gains } : null
}

export function FlywheelTuningPage() {
  const [mech] = useFlywheelMechanism()
  const [plan] = useShotPlan()
  const [knobs] = useFlywheelKnobs()
  const [saved, setSaved] = usePersisted<Partial<FlywheelMapping>>('flywheel:fieldMapping', {}, { parse: parseFlywheelMapping })
  const [data, setData] = useState<Loaded | null>(initialLog)
  const [seq, setSeq] = useState(0)
  const [file, setFile] = useState<{ blob: Blob; name: string; scan: ScanResult; mapping: FlywheelMapping } | null>(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [over, setOver] = useState(false)
  const [scenarioId, setScenarioId] = useState(FLYWHEEL_LOG_SCENARIOS[0].id)
  const [bands, setBands] = useState<[number, number][] | null>(null)
  // 開新檔就加一；await 回來時號碼不同代表使用者已經換了，舊的結果丟掉
  const job = useRef(0)
  useEffect(clearFlywheelLog, [])

  const accept = (d: Loaded) => {
    setData(d)
    setSeq((k) => k + 1)
    setBands(null)
  }

  const read = async (blob: Blob, name: string, mapping: FlywheelMapping) => {
    const my = ++job.current
    setBusy(true)
    setProgress(0)
    setError(null)
    try {
      const names = Object.values(mapping).map((m) => m.entry).filter((n): n is string => !!n)
      const series = await extractLog(blob, [...names, CYCLE_ENTRY], (p) => my === job.current && setProgress(p))
      if (my !== job.current) return
      accept({ log: alignFlywheel(series, mapping), name })
      setSaved(mapping)
      countEvent('2f-read-file')
    } catch (e) {
      if (my === job.current) setError(e instanceof Error ? e.message : String(e))
    } finally {
      if (my === job.current) setBusy(false)
    }
  }

  const open = async (f: File) => {
    const my = ++job.current
    setBusy(true)
    setProgress(0)
    setError(null)
    setData(null)
    setFile(null)
    try {
      const scan = await scanLog(f, (p) => my === job.current && setProgress(p))
      if (my !== job.current) return
      if (!scan.entries.length) throw new Error(t('這個檔案裡沒有任何欄位。', 'This file has no fields at all.'))
      setFile({ blob: f, name: f.name, scan, mapping: suggestFlywheelMapping(scan.entries, saved) })
    } catch (e) {
      if (my !== job.current) return
      setError(t(`讀不了 ${f.name}：${e instanceof Error ? e.message : String(e)}（確認是 .wpilog，而不是 .hoot 或 .rlog）`, `Can’t read ${f.name}: ${e instanceof Error ? e.message : String(e)} (make sure it’s a .wpilog, not a .hoot or .rlog)`))
    } finally {
      if (my === job.current) setBusy(false)
    }
  }

  const loadSample = () => {
    job.current++
    setBusy(false)
    setError(null)
    setFile(null)
    const s = makeFlywheelSample(scenarioId, mech, plan.ballMass)
    accept({ log: s.log, name: `flywheel-sample-${scenarioId}.wpilog`, scenario: scenarioId, standIn: s.standIn })
    countEvent('2f-read-sample')
  }

  const report = useMemo(() => (data ? checkFlywheelLog(data.log, knobs.statorLimit) : null), [data, knobs.statorLimit])
  const scenario = data?.scenario ? FLYWHEEL_LOG_SCENARIOS.find((s) => s.id === data.scenario) : undefined
  const missing = file ? missingFlywheelRoles(file.mapping) : []
  const setRole = (k: FlywheelRole, patch: Partial<FlywheelMapping[FlywheelRole]>) => file && setFile({ ...file, mapping: { ...file.mapping, [k]: { ...file.mapping[k], ...patch } } })

  return (
    <section aria-labelledby="t-fw-tune">
      <div className="head">
        <div>
          <h1 id="t-fw-tune">{t('射球飛輪・調參建議', 'Flywheel shooter · Tuning advice')}</h1>
          <p className="lead">{t('匯入飛輪的實機日誌，先檢查資料能不能用，再看問題出在哪。一次只處理一個問題，改完再測。', 'Import a log from the flywheel, check the data is usable, then see where the problem is. Fix one problem at a time and test again after each change.')}</p>
        </div>
      </div>

      <StepBar report={!report ? 'none' : report.ok ? 'ok' : 'failed'} prefix="fw-tune" />

      <div className="grid2">
        <div className="stack">
          <div
            className={'drop' + (over ? ' over' : '')}
            onDragOver={(e) => {
              e.preventDefault()
              setOver(true)
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault()
              setOver(false)
              const f = e.dataTransfer.files[0]
              if (f && !busy) void open(f)
            }}
          >
            <svg className="drop-icon" viewBox="0 0 40 40" width="40" height="40" aria-hidden="true">
              <path d="M8 25v6a3 3 0 0 0 3 3h18a3 3 0 0 0 3-3v-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              <path d="M20 7v17m0 0-6-6m6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <b className="drop-title">{t('把飛輪的 .wpilog 拖到這裡', 'Drop the flywheel’s .wpilog here')}</b>
            <div className="drop-act">
              <span className="muted small">{t('或', 'or')}</span>
              <label className={!file && !data ? 'btn primary' : 'btn'}>
                {t('選擇檔案', 'Choose a file')}
                <input
                  type="file"
                  accept=".wpilog"
                  className="sr-only"
                  disabled={busy}
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    e.target.value = ''
                    if (f) void open(f)
                  }}
                />
              </label>
            </div>
            <span className="muted small drop-note">{t('檔案只在這台電腦的瀏覽器裡解析，不會上傳。要錄哪些欄位、什麼動作，看 4F 單元一。', 'The file is parsed only in this browser and never uploaded. See 4F unit 1 for which fields and what motion to record.')}</span>
            {busy && (
              <>
                <div className="progress" role="progressbar" aria-label={t('讀取進度', 'Reading progress')} aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
                  <div style={{ width: `${progress * 100}%` }} />
                </div>
                <span className="small muted">{t('讀取中…', 'Reading…')}</span>
              </>
            )}
          </div>

          {error && <div className="warn">{error}</div>}
          {data?.simGains && <div className="note">{t('這份是 3F 模擬出來的資料，不是實機日誌：用你在 3F 的參數，跑低、高兩種轉速各射幾發。拿來練習讀圖，數字以上機實測為準。', 'This came from the 3F sim, not a robot log: your 3F gains run at a low and a high speed with a few shots each. Use it to practice reading charts; real numbers come from testing on the robot.')}</div>}
          {data?.standIn && <div className="note">{t('你 1F 的飛輪做不出這個現象（太重、球太輕或太慢），這份改用範例飛輪模擬，所以建議不能套用到你的參數。', 'Your 1F flywheel can’t show this effect (too heavy, ball too light, or too slow), so this log uses the example flywheel and its advice can’t be applied to your gains.')}</div>}

          {file && (
            <div className="panel">
              <h2>{t('欄位對應', 'Field mapping')}</h2>
              <p className="small muted">
                {file.name}{t('・', ' · ')}{t(`${file.scan.entries.length} 個欄位`, `${file.scan.entries.length} fields`)}
                {file.scan.trailingBytes > 0 && t('・檔案結尾不完整（可能斷電）', ' · the end of the file is incomplete (maybe a power loss)')}
              </p>
              <details className="map-done" open={!report?.ok}>
                <summary className="small">{report?.ok ? t('資料已讀取。要改欄位或單位再展開', 'Data loaded. Expand to change fields or units') : t('對應表（自動猜的，讀取前確認欄位和單位）', 'Mapping table (auto-guessed; check fields and units before reading)')}</summary>
                <div className="scroll-x">
                  <table className="tbl" style={{ marginTop: 10 }}>
                    <thead>
                      <tr>
                        <th>{t('要用的資料', 'Data needed')}</th>
                        <th>{t('日誌欄位', 'Log field')}</th>
                        <th>{t('單位', 'Unit')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {FLYWHEEL_ROLES.map((r) => {
                        const m = file.mapping[r.key]
                        return (
                          <tr key={r.key}>
                            <td style={{ whiteSpace: 'nowrap' }}>
                              {r.label}
                              {r.required && <span className="fail"> *</span>}
                            </td>
                            <td style={{ minWidth: 200 }}>
                              <span className="inp">
                                <select aria-label={t(`${r.label}對應欄位`, `${r.label} field`)} title={m.entry ?? ''} value={m.entry ?? ''} onChange={(e) => setRole(r.key, { entry: e.target.value || null })}>
                                  <option value="">{t('（不使用）', '(not used)')}</option>
                                  {flywheelOptions(r, file.scan.entries).map((e) => (
                                    <option key={e.name} value={e.name}>
                                      {entryLabel(e)}
                                    </option>
                                  ))}
                                </select>
                              </span>
                            </td>
                            <td style={{ minWidth: 90 }}>
                              {r.speed ? (
                                <span className="inp">
                                  <select aria-label={t(`${r.label}單位`, `${r.label} unit`)} value={SPEED_UNITS.find((u) => Math.abs(u.scale - m.scale) < 1e-9)?.id ?? 'rad'} onChange={(e) => setRole(r.key, { scale: SPEED_UNITS.find((u) => u.id === e.target.value)!.scale })}>
                                    {SPEED_UNITS.map((u) => (
                                      <option key={u.id} value={u.id}>
                                        {u.label}
                                      </option>
                                    ))}
                                  </select>
                                </span>
                              ) : (
                                <span className="small muted">{r.unit || '—'}</span>
                              )}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                <p className="small muted" style={{ margin: '6px 0 0' }}>{t('* 必填。轉速是飛輪的，不是馬達的：程式沒設 SensorToMechanismRatio 時記到的是馬達轉速。', '* Required. Speeds are the flywheel’s, not the motor’s: without SensorToMechanismRatio set, the code logs motor speed.')}</p>
                <div className="row" style={{ marginTop: 12 }}>
                  <button className="btn primary" type="button" disabled={busy || missing.length > 0} onClick={() => void read(file.blob, file.name, file.mapping)}>
                    {data ? t('重新讀取並檢查', 'Re-read and check') : t('讀取並檢查', 'Read and check')}
                  </button>
                  {missing.length > 0 && (
                    <span className="small fail">
                      {t('還缺：', 'Still missing: ')}
                      {missing.map((r) => r.label).join(t('、', ', '))}
                    </span>
                  )}
                </div>
              </details>
            </div>
          )}

          {data && <FlywheelLogCharts log={data.log} bands={bands ?? undefined} />}
        </div>

        <div className="stack">
          {report && (
            <div className="panel" id="fw-tune-step-0">
              <h2>{t('步驟 0：資料檢查', 'Step 0: data checks')}</h2>
              <p className="small muted">{t(`Enable 時間 ${fixed(report.enabledSeconds, 1)} 秒。任何一項 ✕ 都不能拿來分析，先解決再重錄。`, `Enabled for ${fixed(report.enabledSeconds, 1)} s. Any ✕ means the log can’t be analyzed; fix it and record again.`)}</p>
              <ul className="checks">
                {report.items.map((it) => (
                  <li key={it.key}>
                    <span className={'st ' + it.status} role="img" aria-label={it.status}>
                      {STATUS_MARK[it.status]}
                    </span>
                    <div>
                      <b>{it.label}</b>
                      <div className="small">{it.detail}</div>
                    </div>
                  </li>
                ))}
              </ul>
              <div className={report.ok ? 'ok' : 'warn'}>{report.ok ? t('資料可以用。', 'The data is usable.') : t('資料檢查沒過，這份日誌不能拿來算建議，照上面說明處理後重錄。', 'Data checks failed, so this log can’t be used for advice. Fix what’s described above and record again.')}</div>
            </div>
          )}

          {/* 換日誌時整個重新掛載：面板在掛載時拍下參數的快照 */}
          {data && report?.ok && <Diagnosis key={seq} data={data} onHighlight={setBands} />}

          {report && scenario && (
            <details className="panel">
              <summary className="small" style={{ cursor: 'pointer' }}>
                {t(`練習用：這份範例日誌是「${scenario.label}」（先自己判斷再打開）`, `Practice: this sample log is “${scenario.label}” (decide for yourself before opening)`)}
              </summary>
              <p className="small" style={{ marginBottom: 0 }}>
                {scenario.lookFor}
              </p>
            </details>
          )}

          <div className="panel panel-sub">
            <h2>{t('沒有日誌？', 'No log?')}</h2>
            <p className="small">{t('用模擬器產生一份飛輪日誌（50 Hz，兩種轉速各射幾發），拿來練習。資料是模擬的，不是實機。', 'Generate a flywheel log from the simulator (50 Hz, a few shots at each of two speeds) to practice with. The data is simulated, not from a robot.')}</p>
            <label className="f">
              {t('情境', 'Scenario')}
              <span className="inp">
                <select value={scenarioId} onChange={(e) => setScenarioId(e.target.value)}>
                  {FLYWHEEL_LOG_SCENARIOS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </span>
            </label>
            <div className="row" style={{ marginTop: 10 }}>
              <button className="btn" type="button" onClick={loadSample}>
                {t('產生並匯入', 'Generate and import')}
              </button>
              <button
                className="btn"
                type="button"
                onClick={() => downloadBlob(`flywheel-sample-${scenarioId}.wpilog`, new Blob([flywheelWpilog(makeFlywheelSample(scenarioId, mech, plan.ballMass).log) as BlobPart], { type: 'application/octet-stream' }))}
              >
                {t('下載 .wpilog', 'Download .wpilog')}
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

/** 前饋、回授只畫到這裡 V：起步時回授可以算出幾十伏特，會把整張圖壓扁 */
const MAX_DRAW = 14

/** 轉速、電壓、電流三張圖，時間軸連動（2F、4F 期末檢核共用） */
export function FlywheelLogCharts({ log, bands }: { log: FlywheelLog; bands?: [number, number][] }) {
  const { vel, volt, power, hidden } = useMemo(() => {
    const c = log.cols
    const rps = (a: Float64Array) => a.map((v) => v / TAU)
    const clip = (a: Float64Array) => a.map((v) => Math.min(MAX_DRAW, Math.max(-MAX_DRAW, v)))
    // 有隊伍用 2000 rps 這種到不了的目標代表「全開」，照畫會把其他線壓平
    const top = c.velocity!.reduce((m, v) => Math.max(m, Math.abs(v)), 0) * 10
    const hidden = top > 0 && c.reference!.some((v) => v > top)
    const vel: ChartSeries[] = [
      { label: t('目標轉速', 'Target speed'), color: '--steel', dash: true, values: rps(hidden ? c.reference!.map((v) => (v > top ? NaN : v)) : c.reference!) },
      { label: t('實際轉速', 'Actual speed'), color: '--blue', values: rps(c.velocity!) },
    ]
    const volt: ChartSeries[] = [{ label: t('輸出電壓', 'Output voltage'), color: '--ink-2', values: c.appliedVolts! }]
    if (c.feedforwardOutput) volt.push({ label: t('前饋', 'Feedforward'), ...SERIES_STYLE.feedforward, values: clip(c.feedforwardOutput) })
    if (c.closedLoopOutput) volt.push({ label: t('回授（P+I+D）', 'Feedback (P+I+D)'), ...SERIES_STYLE.feedback, values: clip(c.closedLoopOutput) })
    if (c.supplyVoltage) volt.push({ label: t('電池電壓', 'Battery voltage'), color: '--amber', dash: true, values: c.supplyVoltage })
    const power: ChartSeries[] = c.statorCurrent ? [{ label: t('Stator 電流', 'Stator current'), color: '--amber', values: c.statorCurrent }] : []
    return { vel, volt, power, hidden }
  }, [log])
  return (
    <div className="panel stack">
      <Chart title={t('轉速', 'Speed')} x={log.t} series={vel} height={230} yLabel="rps" syncKey="fw-log" bands={bands} note={hidden ? t('目標超過實際最高轉速 10 倍的時段（開迴路全開）沒有畫，也不分析。', 'Stretches where the target is over 10× the top actual speed (open-loop full power) aren’t drawn or analyzed.') : undefined} />
      <Chart title={t('電壓', 'Voltage')} x={log.t} series={volt} height={210} yLabel="V" syncKey="fw-log" bands={bands} note={t('輸出最多就是電池電壓。起步時回授算出來會更大，圖上只畫到 ±14 V。', 'Output can’t exceed battery voltage. During spin-up the computed feedback is larger; the chart only draws up to ±14 V.')} />
      {power.length > 0 && <Chart title={t('電流', 'Current')} x={log.t} series={power} height={150} yLabel="A" syncKey="fw-log" bands={bands} />}
      <p className="small muted" style={{ margin: 0 }}>
        {t('在圖上拖曳放大時間軸，點兩下還原。', 'Drag on a chart to zoom the time axis; double-click to reset.')}
      </p>
    </div>
  )
}

type Source = 'sim' | 'log' | 'custom' | 'theory'
type Guess = FlywheelIssueKey | 'none'

function Diagnosis({ data, onHighlight }: { data: Loaded; onHighlight: (b: [number, number][] | null) => void }) {
  const { lessonsDone, go } = useStore()
  const [mech] = useFlywheelMechanism()
  const [knobs] = useFlywheelKnobs()
  const ff = useMemo(() => computeFlywheelFeedforward(mech), [mech])
  const theory = useMemo(() => theoryGains(ff), [ff])
  const [custom, setCustom] = useCustomGains()
  const [rounds, setRounds] = useFlywheelRounds()
  // 快照：套用建議會改掉自訂參數，不能回頭改變這份日誌的分析
  const [snap] = useState(custom.gains)
  const est = useMemo(() => estimateFlywheelGains(data.log, snap ?? theory), [data, snap, theory])
  const sources: { key: Source; label: string; gains: FlywheelGains | null }[] = [
    ...(data.simGains ? [{ key: 'sim' as const, label: t('3F 模擬用的', 'Used in the 3F sim'), gains: data.simGains }] : []),
    { key: 'log', label: t('從日誌推算', 'Estimated from the log'), gains: est?.gains ?? null },
    { key: 'custom', label: t('3F 自訂', '3F custom'), gains: snap },
    { key: 'theory', label: t('理論值', 'Theory'), gains: theory },
  ]
  const [picked, setPicked] = useState<Source>(() => sources.find((s) => s.gains)!.key)
  const source = sources.find((s) => s.key === picked)!
  const gains = source.gains ?? theory
  const diag = useMemo(() => diagnoseFlywheel(data.log, gains, { theoryKv: data.standIn ? undefined : ff.kV, statorLimit: knobs.statorLimit }), [data, gains, ff.kV, knobs.statorLimit])
  const answer: Guess = diag.primary?.key ?? 'none'

  const unlocked = FLYWHEEL_LESSONS.every((l) => lessonsDone[l.id])
  const [expert, setExpert] = useState(false)
  const [guess, setGuess] = useState<Guess | ''>('')
  const [reason, setReason] = useState('')
  const [wrong, setWrong] = useState(0)
  const [solved, setSolved] = useState(false)
  const [applied, setApplied] = useState(false)
  const showResult = expert || solved

  const changeSource = (s: Source) => {
    setPicked(s)
    setGuess('')
    setWrong(0)
    setSolved(false)
    setApplied(false)
    onHighlight(null)
  }
  const submit = () => {
    if (guess === answer) setSolved(true)
    else setWrong(wrong + 1)
    if (diag.primary && (guess === answer || wrong >= 1)) onHighlight(diag.primary.spans)
  }
  const apply = (i: FlywheelIssue) => {
    if (!i.change) return
    setCustom({ gains: { ...gains, [i.change.param]: i.change.to } })
    setRounds([...rounds, { at: new Date().toISOString(), logName: data.name, issue: FLYWHEEL_ISSUE_LABEL[i.key], change: describeFlywheelChange(i.change) }])
    setApplied(true)
  }

  return (
    <>
      <div className="panel">
        <h2>{t('機器人上當時的參數', 'Gains on the robot at the time')}</h2>
        <p className="small muted" style={{ marginTop: 0 }}>{t('建議是「在這組參數上改一個」，所以要先知道錄日誌時飛輪跑的是哪一組。', 'The advice is “change one thing from this set of gains”, so first you need to know which set the flywheel was running when the log was recorded.')}</p>
        <div className="seg" role="group" aria-label={t('參數來源', 'Gain source')}>
          {sources.map((s) => (
            <button key={s.key} type="button" aria-pressed={picked === s.key} disabled={!s.gains} onClick={() => changeSource(s.key)}>
              {s.label}
            </button>
          ))}
        </div>
        <table className="tbl" style={{ marginTop: 10 }}>
          <tbody>
            {(['kS', 'kV', 'kP', 'kI', 'kD'] as const).map((k) => (
              <tr key={k}>
                <th>{k}</th>
                <td className="num">{flywheelGainText(k, gains[k])}</td>
                <td className="small muted">{picked === 'log' && est?.fromFallback.includes(k) && t(`日誌推不出來，沿用${snap ? '自訂' : '理論值'}`, `can’t estimate from the log, using ${snap ? 'custom' : 'theory'}`)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {picked === 'log' && <p className="small muted" style={{ marginBottom: 0 }}>{t('由日誌的前饋和回授欄位反推。跟程式碼裡的不一樣時，以程式碼為準，改選其他來源。', 'Worked back from the log’s feedforward and feedback fields. If it doesn’t match the code, trust the code and pick another source.')}</p>}
        {!est && <p className="small muted" style={{ marginBottom: 0 }}>{t('日誌沒有前饋輸出欄位，推不出當時的參數，請選一組跟程式碼一樣的。', 'The log has no feedforward field, so the gains can’t be estimated; pick the set that matches the code.')}</p>}
      </div>

      <div className="panel" id="fw-tune-step-1">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0 }}>{t('步驟 1：找出問題', 'Step 1: find the problem')}</h2>
          <label className="check">
            <input type="checkbox" checked={expert} disabled={!unlocked} onChange={(e) => setExpert(e.target.checked)} />
            {t('專家模式', 'Expert mode')}
            {!unlocked && t('（完成飛輪的教學關卡後開放）', ' (unlocks after the flywheel lessons)')}
          </label>
        </div>
        {!showResult && (
          <>
            <p className="small">
              {t(
                <>
                先自己看圖。照順序檢查：<b>飽和 → 振盪 → 機構摩擦 → kV、kS → kI → kP</b>。先看「轉速穩住、沒射球」的時候，再看「射一發之後」。
                </>,
                <>
                  Look at the charts yourself first. Check in this order: <b>saturation → oscillation → mechanism friction → kV, kS → kI → kP</b>. Look first where the speed is settled with no shots, then right after a shot.
                </>,
              )}
            </p>
            <label className="f">
              {t('這份日誌最優先要處理的是', 'The top-priority problem in this log is')}
              <span className="inp">
                <select value={guess} onChange={(e) => setGuess(e.target.value as Guess | '')}>
                  <option value="">{t('選一個', 'Pick one')}</option>
                  {FLYWHEEL_ISSUE_ORDER.map((k) => (
                    <option key={k} value={k}>
                      {FLYWHEEL_ISSUE_LABEL[k]}
                    </option>
                  ))}
                  <option value="none">{t('沒有問題，已經達標', 'No problem, it already passes')}</option>
                </select>
              </span>
            </label>
            <label className="f" style={{ display: 'block', marginTop: 8 }}>
              {t('理由（看到圖上的什麼？）', 'Why? (what do you see on the chart?)')}
              <span className="inp">
                <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('例如：兩種轉速穩住時紅線都在 0 上面', 'e.g. settled at both speeds, the red line stays above 0')} />
              </span>
            </label>
            <div className="row" style={{ marginTop: 10 }}>
              <button type="button" className="btn primary" disabled={!guess || reason.trim().length < 4} onClick={submit}>
                {t('送出', 'Submit')}
              </button>
              {wrong >= 3 && (
                <button type="button" className="btn" onClick={() => setSolved(true)}>
                  {t('看答案', 'Show answer')}
                </button>
              )}
              {reason.trim().length < 4 && <span className="small muted">{t('寫一句理由才能送出', 'Write a reason to submit')}</span>}
            </div>
            <div aria-live="polite">
              {wrong > 0 && (
                <div className="note">
                  <b>{t(`提示 ${Math.min(wrong, 3)}：`, `Hint ${Math.min(wrong, 3)}: `)}</b>
                  {wrong === 1 && (answer === 'none' ? t('穩住時回授（紅線）是不是在 0 附近？每一發是不是很快就回來？', 'Is feedback (red) near 0 when settled? Does each shot recover quickly?') : t('照順序從最前面一項一項排除，不要跳著看。', 'Go through the order from the top, ruling things out one by one; don’t skip around.'))}
                  {wrong === 2 && (diag.primary ? t(`${diag.primary.lookAt}（圖上黃色是要看的地方）`, `${diag.primary.lookAt} (yellow on the chart is where to look)`) : t('轉速圖和紅線都很乾淨的話，就是沒有問題。', 'If the speed chart and the red line are both clean, there’s no problem.'))}
                  {wrong >= 3 && (diag.primary ? diag.primary.evidence.join(t('；', '; ')) : t('回授很小、恢復很快，沒有要處理的。', 'Feedback is small and recovery is quick; nothing to fix.'))}
                </div>
              )}
            </div>
          </>
        )}
        {showResult && (
          <div aria-live="polite">
            {!expert && (guess === answer ? <div className="ok">{t('答對了。對照一下下面的數字，跟你寫的理由一樣嗎？', 'Correct. Compare with the numbers below: do they match your reason?')}</div> : <div className="note">{t('讀一下下面的根據，下次試著自己找。', 'Read the evidence below and try to find it yourself next time.')}</div>)}
            {diag.primary ? <IssueCard issue={diag.primary} primary /> : <div className="ok">{t('沒有明顯問題：穩住時前饋夠準，射完很快回到目標。', 'No obvious problem: feedforward is accurate when settled, and shots recover quickly.')}</div>}
            {expert && diag.issues.length > 1 && (
              <details style={{ marginTop: 10 }}>
                <summary className="small" style={{ cursor: 'pointer' }}>
                  {t('其他也偵測到的問題（先處理上面那個，改完重錄再看）', 'Other problems also detected (fix the one above first, then re-record)')}
                </summary>
                {diag.issues.slice(1).map((i) => (
                  <IssueCard key={i.key} issue={i} />
                ))}
              </details>
            )}
          </div>
        )}
        {diag.notes.length > 0 && (
          <ul className="small muted" style={{ paddingLeft: 18, marginBottom: 0 }}>
            {diag.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        )}
      </div>

      {showResult && diag.primary && (
        <div className="panel" id="fw-tune-step-2">
          <h2>{t('步驟 2：處理這一個問題', 'Step 2: fix this one problem')}</h2>
          {diag.primary.change ? (
            <>
              <p className="small">
                {t('只改這一個，其他參數不要動：', 'Change only this one and leave the other gains alone: ')}
                <b>{describeFlywheelChange(diag.primary.change)}</b>
              </p>
              {data.standIn ? (
                <p className="small muted">{t('這份範例用的不是你的飛輪，不能套用。', 'This sample doesn’t use your flywheel, so it can’t be applied.')}</p>
              ) : !applied ? (
                <button type="button" className="btn primary" onClick={() => apply(diag.primary!)}>
                  {t('套用到 3F 的滑桿', 'Apply to the 3F sliders')}
                </button>
              ) : (
                <>
                  <div className="ok">{t('已存成 3F 的自訂參數。先到 3F 看看改完的樣子，再上機。', 'Saved as your 3F custom gains. Preview the change in 3F before going to the robot.')}</div>
                  <button type="button" className="btn primary" style={{ marginTop: 10 }} onClick={() => go('sim')}>
                    {t('模擬預覽', 'Preview in sim')}
                  </button>
                </>
              )}
            </>
          ) : (
            <p className="small">{t('這不是改一個數字能解決的，照上面的檢查清單處理，再重錄一份日誌。', 'This can’t be fixed by changing one number. Work through the checklist above, then record a new log.')}</p>
          )}
        </div>
      )}

      {(applied || (showResult && !diag.primary)) && (
        <div className="panel" id="fw-tune-step-3">
          <h2>{diag.primary ? t('步驟 3：上機驗證', 'Step 3: verify on the robot') : t('步驟 3：達標，輸出參數', 'Step 3: passed, export the gains')}</h2>
          {diag.primary ? (
            <ol className="small" style={{ paddingLeft: 18, margin: 0 }}>
              <li>{t('把上面改的那一個參數，改進機器人專案的程式碼（程式碼才是參數的最終依據）。', 'Put the one gain changed above into the robot project’s code (the code is the final source of truth).')}</li>
              <li>{t('照 4F 單元零上機：先低轉速、不放球，出球口前面不能有人。', 'Test following 4F unit 0: start at low speed with no ball, and nobody in front of the exit.')}</li>
              <li>{t('用同樣的動作再錄一份日誌，回到這裡匯入，看問題有沒有消失。', 'Record another log doing the same motion, import it here, and see whether the problem is gone.')}</li>
            </ol>
          ) : (
            <p className="small">{t('把這組參數寫進程式碼並 commit。3F 最下面有 Java 設定片段。之後換輪子、換球或改齒比，再重新走一次。', 'Put these gains into the code and commit; 3F has a Java settings snippet at the bottom. If you change the wheel, ball or gear ratio later, go around again.')}</p>
          )}
        </div>
      )}

      {rounds.length > 0 && (
        <div className="panel">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h2 style={{ margin: 0 }}>{t('調參歷程', 'Tuning history')}</h2>
            <button type="button" className="linkbtn small" onClick={() => setRounds([])}>
              {t('清除', 'Clear')}
            </button>
          </div>
          <div className="scroll-x">
            <table className="tbl" style={{ marginTop: 8 }}>
              <thead>
                <tr>
                  <th>#</th>
                  <th>{t('日誌', 'Log')}</th>
                  <th>{t('問題', 'Problem')}</th>
                  <th>{t('改了什麼', 'What changed')}</th>
                </tr>
              </thead>
              <tbody>
                {rounds.map((r, i) => (
                  <tr key={r.at + i}>
                    <td>{i + 1}</td>
                    <td className="small">{r.logName}</td>
                    <td className="small">{r.issue}</td>
                    <td className="small">{r.change}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  )
}

function IssueCard({ issue, primary }: { issue: FlywheelIssue; primary?: boolean }) {
  return (
    <div className={primary ? 'issue primary' : 'issue'}>
      <b>{FLYWHEEL_ISSUE_LABEL[issue.key]}</b>
      <p className="small" style={{ margin: '4px 0' }}>
        {issue.summary}
      </p>
      <ul className="small" style={{ paddingLeft: 18, margin: '4px 0' }}>
        {issue.evidence.map((e) => (
          <li key={e}>{e}</li>
        ))}
      </ul>
      {issue.change && (
        <p className="small" style={{ margin: '4px 0' }}>
          {t('建議：', 'Suggestion: ')}
          {describeFlywheelChange(issue.change)}
        </p>
      )}
      {issue.checklist && (
        <>
          <p className="small" style={{ margin: '6px 0 2px' }}>
            {t('檢查清單：', 'Checklist:')}
          </p>
          <ul className="small" style={{ paddingLeft: 18, margin: 0 }}>
            {issue.checklist.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
