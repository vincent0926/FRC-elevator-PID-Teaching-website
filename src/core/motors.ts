import { t } from './lang'
/**
 * 馬達常數，數值與 WPILib DCMotor 相同（單顆馬達）。
 * 由四個規格推出直流馬達模型：
 *   R  = 12 / stallCurrent               繞組電阻（Ω）
 *   kT = stallTorque / stallCurrent      扭矩常數（N·m/A）
 *   Kv = ω_free / (12 − R · freeCurrent)  轉速常數（rad/s/V）
 */

export type MotorId = 'krakenX60' | 'krakenX60Foc' | 'falcon500' | 'falcon500Foc' | 'neo' | 'gobilda5203' | 'revHdHex' | 'revCoreHex'

export interface MotorSpec {
  id: MotorId
  label: string
  vendor: 'CTRE' | 'REV' | 'goBILDA'
  /** FTC 馬達：只給射球飛輪用（電梯、手臂的參數格式只收 FRC 馬達），3F 不產生程式碼（決策 163） */
  ftc?: boolean
  /** 規格的補充說明（例如原廠沒寫的數字怎麼處理），選這顆馬達時顯示 */
  note?: string
  nominalVoltage: number
  stallTorque: number // N·m
  stallCurrent: number // A
  freeCurrent: number // A
  freeSpeedRpm: number
}

export interface MotorModel extends MotorSpec {
  R: number
  kT: number
  Kv: number
  freeSpeedRadPerSec: number
}

export const MOTOR_SPECS: Record<MotorId, MotorSpec> = {
  krakenX60: { id: 'krakenX60', label: 'Kraken X60', vendor: 'CTRE', nominalVoltage: 12, stallTorque: 7.09, stallCurrent: 366, freeCurrent: 2, freeSpeedRpm: 6000 },
  krakenX60Foc: { id: 'krakenX60Foc', label: t('Kraken X60（FOC）', 'Kraken X60 (FOC)'), vendor: 'CTRE', nominalVoltage: 12, stallTorque: 9.37, stallCurrent: 483, freeCurrent: 2, freeSpeedRpm: 5800 },
  falcon500: { id: 'falcon500', label: 'Falcon 500', vendor: 'CTRE', nominalVoltage: 12, stallTorque: 4.69, stallCurrent: 257, freeCurrent: 1.5, freeSpeedRpm: 6380 },
  falcon500Foc: { id: 'falcon500Foc', label: t('Falcon 500（FOC）', 'Falcon 500 (FOC)'), vendor: 'CTRE', nominalVoltage: 12, stallTorque: 5.84, stallCurrent: 304, freeCurrent: 1.5, freeSpeedRpm: 6080 },
  neo: { id: 'neo', label: t('NEO（REV，第一版不支援輸出）', 'NEO (REV, no code output in the first version)'), vendor: 'REV', nominalVoltage: 12, stallTorque: 2.6, stallCurrent: 105, freeCurrent: 1.8, freeSpeedRpm: 5676 },
  // FTC 馬達：原廠規格（goBILDA、REV 產品頁），12 V
  // goBILDA 5203-2402-0001：堵轉扭矩原廠寫 1.47 kg·cm
  gobilda5203: { id: 'gobilda5203', label: t('goBILDA 5203 1:1（6000 RPM）', 'goBILDA 5203 1:1 (6000 RPM)'), vendor: 'goBILDA', ftc: true, nominalVoltage: 12, stallTorque: 1.47 * 0.0980665, stallCurrent: 9.2, freeCurrent: 0.25, freeSpeedRpm: 6000 },
  // REV-41-1291：不帶減速箱的 HD Hex
  revHdHex: { id: 'revHdHex', label: t('REV HD Hex（不帶減速箱）', 'REV HD Hex (no gearbox)'), vendor: 'REV', ftc: true, nominalVoltage: 12, stallTorque: 0.105, stallCurrent: 8.5, freeCurrent: 0.4, freeSpeedRpm: 6000 },
  // REV-41-1300：內建 72:1，125 RPM、3.2 N·m 當成輸出軸的規格；空載電流原廠沒寫
  revCoreHex: {
    id: 'revCoreHex',
    label: t('REV Core Hex（內建 72:1）', 'REV Core Hex (built-in 72:1)'),
    vendor: 'REV',
    ftc: true,
    nominalVoltage: 12,
    stallTorque: 3.2,
    stallCurrent: 4.4,
    freeCurrent: 0,
    freeSpeedRpm: 125,
    note: t(
      '規格是內建 72:1 減速後的輸出軸（125 RPM），齒比填輸出軸到飛輪。原廠沒寫空載電流，這裡當 0 算，kV 會稍微算大一點。轉速很低，通常不拿來射球。',
      'These specs are for the output shaft after the built-in 72:1 (125 RPM), so enter the gear ratio from the output shaft to the flywheel. REV doesn’t list the free current, so it’s taken as 0 here, which makes kV come out slightly high. It’s very slow and usually not used for shooting.',
    ),
  },
}

/** 電梯、手臂的馬達選單：只有 FRC 馬達 */
export const FRC_MOTORS = Object.values(MOTOR_SPECS).filter((s) => !s.ftc)

export function motorModel(id: MotorId): MotorModel {
  const s = MOTOR_SPECS[id]
  const R = s.nominalVoltage / s.stallCurrent
  const kT = s.stallTorque / s.stallCurrent
  const freeSpeedRadPerSec = (s.freeSpeedRpm * 2 * Math.PI) / 60
  const Kv = freeSpeedRadPerSec / (s.nominalVoltage - R * s.freeCurrent)
  return { ...s, R, kT, Kv, freeSpeedRadPerSec }
}
