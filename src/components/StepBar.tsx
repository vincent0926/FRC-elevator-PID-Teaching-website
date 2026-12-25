import { useState } from 'react'
import { t } from '../core/lang'

/**
 * 2F 上方的「0 匯入並檢查 → 3 上機驗證」步驟列。點一下捲到那一步的面板；
 * 那一步還沒出現（要先做完前面）就直接說明要先做什麼，不讓人點了沒反應。
 * 面板的 id 是 `${prefix}-step-N`（電梯 tune、手臂 arm-tune）。
 */

export type ReportState = 'none' | 'failed' | 'ok'

const STEPS = t(['匯入並檢查', '找出問題', '處理一個問題', '上機驗證'], ['Import & check', 'Find the problem', 'Fix one problem', 'Verify on the robot'])

/** 畫面上現在有哪些步驟面板、步驟 2 有沒有「套用」鈕：提示照實際狀況說，不要叫人做做不到的事 */
interface Seen {
  has: (n: number) => boolean
  canApply: boolean
}

function whyMissing(step: number, report: ReportState, seen: Seen): string {
  if (step === 1) {
    return report === 'failed'
      ? t('步驟 0 有 ✕，這份日誌不能拿來分析。先照步驟 0 的說明處理，重錄一份再匯入。', 'Step 0 has a ✕, so this log can’t be analyzed. Follow the step 0 instructions, record a new log and import it.')
      : t('步驟 1 要先匯入日誌（沒有日誌可以用右邊的範例日誌）並通過步驟 0 的資料檢查。', 'Step 1 needs an imported log (no log? use a sample log on the right) that passes the step 0 data checks.')
  }
  if (step === 2) {
    // 沒找到問題時沒有步驟 2，做完步驟 1 直接是步驟 3
    return seen.has(3)
      ? t('這份日誌沒有找到要處理的問題（前饋和 PID 都沒有明顯問題），所以沒有步驟 2，直接看步驟 3。', 'No problem to fix was found in this log (feedforward and PID both look fine), so there is no step 2. Go straight to step 3.')
      : t('步驟 2 要先在步驟 1 找出最優先的問題（選對，或打開專家模式）才會出現。', 'Step 2 appears once you’ve found the top-priority problem in step 1 (pick the right one, or turn on expert mode).')
  }
  // 步驟 3：有問題但不是改參數能解決的（沒有「套用」鈕）就不會有
  return seen.has(2) && !seen.canApply
    ? t('這個問題不是改參數能解決的（步驟 2 沒有「套用」），所以沒有步驟 3。照步驟 2 的檢查清單處理機構，再重錄一份日誌。', 'This problem can’t be fixed by changing gains (step 2 has no “Apply”), so there is no step 3. Work through the step 2 checklist on the mechanism, then record a new log.')
    : t('步驟 3 要在步驟 2 按「套用」之後才會出現。', 'Step 3 appears after you press “Apply” in step 2.')
}

export function StepBar({ report, prefix }: { report: ReportState; prefix: string }) {
  const [hint, setHint] = useState<string | null>(null)
  const current = report === 'ok' ? 1 : 0
  const go = (step: number) => {
    const el = document.getElementById(`${prefix}-step-${step}`)
    if (!el) {
      // 步驟 0 還沒有面板（沒匯入）就回到頁面最上面，那裡是匯入區
      if (step === 0) {
        setHint(null)
        window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
      } else {
        const has = (n: number) => !!document.getElementById(`${prefix}-step-${n}`)
        const canApply = Array.from(document.getElementById(`${prefix}-step-2`)?.querySelectorAll('button') ?? []).some((b) => b.textContent?.trim().startsWith(t('套用', 'Apply')))
        setHint(whyMissing(step, report, { has, canApply }))
      }
      return
    }
    setHint(null)
    el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })
  }
  return (
    <>
      <ol className="steps" aria-label={t('目前步驟，點一下捲到那一步', 'Current step; click to scroll to that step')}>
        {STEPS.map((label, i) => (
          <li key={label} className={i === current ? 'cur' : undefined} aria-current={i === current ? 'step' : undefined}>
            <button type="button" className="step-btn" onClick={() => go(i)}>
              <span className="step-num">{i}</span>
              <span>{label}</span>
            </button>
          </li>
        ))}
      </ol>
      {hint && (
        <div className="note" role="status" style={{ marginTop: -8, marginBottom: 16 }}>
          {hint}
        </div>
      )}
    </>
  )
}
