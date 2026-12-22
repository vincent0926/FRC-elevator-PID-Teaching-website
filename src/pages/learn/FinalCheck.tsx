import { useState } from 'react'
import { t } from '../../core/lang'
import { grade, PASS_SCORE, type Answers, type AssessmentCase, type OptionLists } from './assessment'
import { Multi, Radio } from './Unit4'

/** 期末檢核的七題與計分結果（手臂、射球飛輪共用）。換一份日誌時父層用 key 重新掛載。 */

const EMPTY: Answers = { symptom: null, evidence: [], component: null, change: null, why: '', expect: null, safety: [] }

interface Props {
  /** 單選題 name 的前綴 */
  id: string
  case_: AssessmentCase
  lists: OptionLists
  placeholder: string
  /** 交出後說明這份日誌其實是什麼 */
  reveal: string
  onPass: () => void
  onNext: () => void
}

export function FinalCheck({ id, case_: c, lists: L, placeholder, reveal, onPass, onNext }: Props) {
  const [a, setA] = useState<Answers>(EMPTY)
  const [submitted, setSubmitted] = useState(false)
  const g = submitted ? grade(c, a, L) : null
  const set = (patch: Partial<Answers>) => setA({ ...a, ...patch })
  const submit = () => {
    setSubmitted(true)
    if (grade(c, a, L).passed) onPass()
  }
  return (
    <>
      <h3>{t('1. 發生什麼事？', '1. What happened?')}</h3>
      <Radio name={`${id}-q1`} options={L.symptoms} value={a.symptom} onChange={(v) => set({ symptom: v })} disabled={submitted} />
      <h3>{t('2. 證據是什麼？（可以複選，選錯會扣分）', '2. What’s the evidence? (multiple choice; wrong picks cost points)')}</h3>
      <Multi options={L.evidence} value={a.evidence} onChange={(v) => set({ evidence: v })} disabled={submitted} />
      <h3>{t('3. 最可能是哪個參數或設定？', '3. Which gain or setting is most likely?')}</h3>
      <Radio name={`${id}-q3`} options={L.components} value={a.component} onChange={(v) => set({ component: v })} disabled={submitted} />
      <h3>{t('4. 第一個要改什麼？', '4. What do you change first?')}</h3>
      <Radio name={`${id}-q4`} options={L.changes} value={a.change} onChange={(v) => set({ change: v })} disabled={submitted} />
      <h3>{t('5. 為什麼？（用自己的話寫，交出後跟參考推理比）', '5. Why? (in your own words; compare with the reference reasoning after submitting)')}</h3>
      <textarea className="why-box" value={a.why} disabled={submitted} onChange={(e) => set({ why: e.target.value })} rows={3} placeholder={placeholder} />
      <h3>{t('6. 改完之後預期會看到什麼？', '6. What do you expect to see after the change?')}</h3>
      <Radio name={`${id}-q6`} options={L.expects} value={a.expect} onChange={(v) => set({ expect: v })} disabled={submitted} />
      <h3>{t('7. 上機前要做哪些檢查？（可以複選）', '7. What checks before going to the robot? (multiple choice)')}</h3>
      <Multi options={L.safety} value={a.safety} onChange={(v) => set({ safety: v })} disabled={submitted} />

      {!submitted ? (
        <div className="row" style={{ marginTop: 12 }}>
          <button className="btn primary" type="button" onClick={submit} disabled={!a.symptom || !a.component || !a.change || !a.expect}>
            {t('交出', 'Submit')}
          </button>
          <span className="small muted">{t('第 1、3、4、6 題要選才能交出。', 'Questions 1, 3, 4 and 6 must be answered to submit.')}</span>
        </div>
      ) : (
        g && (
          <div className="stack" style={{ marginTop: 12 }}>
            <div className={g.passed ? 'ok' : 'warn'}>
              {t(`${g.score} / ${g.max} 分，`, `${g.score} / ${g.max} points, `)}
              {g.passed ? t('通過。', 'passed.') : g.score >= PASS_SCORE ? t('分數夠了，但上機前檢查沒過（選了不安全的做法，或一項都沒選）：安全不能用其他題的分數換。', 'enough points, but the pre-robot checks failed (an unsafe choice, or none picked): safety can’t be traded for points elsewhere.') : t('還沒通過，看完下面的說明換一份再試。', 'not passed yet; read the explanation below and try another log.')}
            </div>
            <table className="tbl">
              <tbody>
                {g.parts.map((p) => (
                  <tr key={p.q}>
                    <td>{p.q}</td>
                    <td className={'num ' + (p.got === p.of ? 'pass' : 'fail')}>
                      {p.got} / {p.of}
                    </td>
                    <td className="small">{p.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="note">
              <b>{t('5. 參考推理：', '5. Reference reasoning:')}</b>
              {c.why}
              {a.why.trim() && (
                <>
                  <br />
                  <b>{t('你寫的：', 'What you wrote:')}</b>
                  {a.why}
                </>
              )}
            </div>
            <p className="small muted" style={{ margin: 0 }}>
              {reveal}
            </p>
            <button className="btn" type="button" onClick={onNext}>
              {t('換一份日誌', 'Try another log')}
            </button>
          </div>
        )
      )}
    </>
  )
}
