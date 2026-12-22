import type { AssessmentCase, OptionLists } from '../learn/assessment'
import { t } from '../../core/lang'

/** 射球飛輪 4F 單元四「期末檢核」：跟電梯、手臂同一套七題與計分，選項換成速度控制會看到的現象 */

export const FLYWHEEL_LISTS: OptionLists = {
  symptoms: [
    { id: 'lowGrow', label: t('穩住時轉速低於目標，轉越快差越多', 'Settles below the target, more so at the higher speed') },
    { id: 'lowSame', label: t('穩住時轉速低於目標，兩種轉速差得差不多', 'Settles below the target by about the same amount at both speeds') },
    { id: 'slowBack', label: t('穩住時很準，但射一發後慢慢才爬回來', 'Accurate when settled, but crawls back after each shot') },
    { id: 'overshoot', label: t('起步衝過目標，再慢慢掉回來', 'Passes the target on spin-up, then slowly falls back') },
    { id: 'oscillate', label: t('沒射球時轉速也一直上下跳', 'Speed keeps jumping up and down even without shots') },
    { id: 'cantReach', label: t('高轉速那段一直到不了目標', 'Never reaches the target in the high-speed stretch') },
  ],
  evidence: [
    { id: 'fbGrow', label: t('穩住時回授是正的，高轉速那段比較大', 'Feedback is positive when settled, larger at the high speed') },
    { id: 'fbSame', label: t('穩住時回授是正的，兩種轉速一樣大', 'Feedback is positive when settled, the same at both speeds') },
    { id: 'fbZeroAlways', label: t('回授一直是 0，掉速時也沒有反應', 'Feedback is always 0 and doesn’t react to speed drops') },
    { id: 'fbLate', label: t('已經超過目標了，回授還是正的', 'Feedback is still positive after passing the target') },
    { id: 'voltJump', label: t('輸出電壓跟著轉速一起來回跳', 'Output voltage jumps back and forth along with the speed') },
    { id: 'voltAtBattery', label: t('輸出電壓貼在上限，不再增加', 'Output voltage is flat against its limit') },
  ],
  components: [
    { id: 'kV', label: t('kV（轉速）', 'kV (speed)') },
    { id: 'kS', label: t('kS（摩擦）', 'kS (friction)') },
    { id: 'kP', label: 'kP' },
    { id: 'kI', label: 'kI' },
    { id: 'target', label: t('目標轉速（物理限制）', 'Target speed (physical limit)') },
  ],
  changes: [
    { id: 'kV+', label: t('把 kV 調大', 'Raise kV') },
    { id: 'kS+', label: t('加上 kS', 'Add kS') },
    { id: 'kP+', label: t('把 kP 調大', 'Raise kP') },
    { id: 'kP-', label: t('把 kP 調小，或閉迴路改放 TalonFX', 'Lower kP, or move the closed loop to the TalonFX') },
    { id: 'kI0', label: t('kI 設回 0', 'Set kI back to 0') },
    { id: 'kI+', label: t('加 kI 把誤差補掉', 'Add kI to make up the error') },
    { id: 'target-', label: t('降低目標轉速（或改齒比）', 'Lower the target speed (or change the gear ratio)') },
  ],
  expects: [
    { id: 'fbZero', label: t('兩種轉速穩住時，回授都回到 0 附近', 'Feedback returns near 0 when settled at both speeds') },
    { id: 'fastBack', label: t('掉速變淺，很快回到目標', 'Drops get shallower and recover quickly') },
    { id: 'noOver', label: t('起步直接到目標，不再衝過頭', 'Spins straight up to the target without overshoot') },
    { id: 'flat', label: t('沒射球時轉速是平的', 'Speed is flat between shots') },
    { id: 'headroom', label: t('電壓離上限有空間，轉速到得了目標', 'Voltage has headroom and the speed reaches the target') },
  ],
  safety: [
    { id: 'unit0', label: t('上機前重做單元零（方向、電流限制、出球口淨空）', 'Redo unit 0 before the robot (direction, current limit, exit clear)'), ok: true },
    { id: 'oneChange', label: t('一次只改一個參數', 'Change only one gain at a time'), ok: true },
    { id: 'slowFirst', label: t('先不放球、用低轉速試，再慢慢加', 'Try with no ball at low speed first, then increase'), ok: true },
    { id: 'glasses', label: t('全部人戴護目鏡，有人手放在 Disable 上', 'Everyone wears safety glasses, with someone’s hand on Disable'), ok: true },
    { id: 'logAgain', label: t('改完再錄一份日誌，確認跟預期一樣', 'Record another log after the change to confirm it matches expectations'), ok: true },
    { id: 'handFeed', label: t('飛輪轉的時候用手把球推進去，比較快', 'Push balls in by hand while the wheel is spinning, it’s faster'), ok: false },
    { id: 'noLimit', label: t('先拿掉電流限制，看最快能多快', 'Remove the current limit first to see how fast it can go'), ok: false },
  ],
}

export const FLYWHEEL_CASES: AssessmentCase[] = [
  { scenario: 'lowKv', symptom: 'lowGrow', evidence: ['fbGrow'], component: 'kV', change: 'kV+', expect: 'fbZero', why: t('穩住時要的電壓是 kS + kV·ω。缺的電壓跟轉速成正比，所以是 kV；如果是 kS，兩種轉速會缺一樣多。', 'Settled voltage is kS + kV·ω. The missing voltage is proportional to speed, so it’s kV; if it were kS, both speeds would be short by the same amount.') },
  { scenario: 'noKs', symptom: 'lowSame', evidence: ['fbSame'], component: 'kS', change: 'kS+', expect: 'fbZero', why: t('摩擦要的電壓不管轉多快都差不多。兩種轉速的回授一樣大，代表缺的是固定的 kS。', 'Friction needs about the same voltage at any speed. Equal feedback at both speeds means the missing piece is the constant kS.') },
  { scenario: 'lowKp', symptom: 'slowBack', evidence: ['fbZeroAlways'], component: 'kP', change: 'kP+', expect: 'fastBack', why: t('前饋只看目標轉速，掉速時它不會變。沒有 kP 就沒有人補，只能等反電動勢變小自己慢慢爬回來。', 'Feedforward only looks at the target, so it doesn’t change during a drop. Without kP nothing makes it up, and the wheel can only creep back on its own.') },
  { scenario: 'kiWindup', symptom: 'overshoot', evidence: ['fbLate'], component: 'kI', change: 'kI0', expect: 'noOver', why: t('起步那段誤差很大，積分一直累積；到目標時累積的量還在，要超過目標一陣子才放得掉。前饋對了就不需要 kI。', 'The error is large during spin-up, so the integral builds up; at the target it’s still there and only unwinds by staying above the target. With feedforward right you don’t need kI.') },
  { scenario: 'oscillation', symptom: 'oscillate', evidence: ['voltJump'], component: 'kP', change: 'kP-', expect: 'flat', why: t('控制器 20 ms 才看一次轉速，kP 又大，每次都補過頭，下一次再往回補。降 kP，或改在 TalonFX 上 1 kHz 跑。', 'The controller only looks every 20 ms and kP is large, so it overcorrects each time and then corrects back. Lower kP, or run at 1 kHz on the TalonFX.') },
  { scenario: 'saturate', symptom: 'cantReach', evidence: ['voltAtBattery'], component: 'target', change: 'target-', expect: 'headroom', why: t('電壓已經給到底，馬達沒有餘力，改哪個參數都一樣。目標要留電壓給回授用。', 'Voltage is already maxed out and the motor has nothing left, so no gain helps. The target has to leave voltage for feedback.') },
]
