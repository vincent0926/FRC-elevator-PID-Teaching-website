// 數值核對：另外寫的模擬器（半隱式 Euler 0.02 ms，從馬達電路和受力寫起，不用網站的公式）對網站的 RK4
import { it, expect } from 'vitest'
import { computeFeedforward } from '../feedforward'
import { computeArmFeedforward } from '../arm/feedforward'
import { plantFromMechanism } from './elevator'
import { plantFromArm } from '../arm/plant'
import { simulate } from './simulate'
import { simulateFlywheel, computeFlywheelFeedforward, DEFAULT_PLAN, type FlywheelMechanism } from '../flywheel/flywheel'
let sd = 5
const rnd = () => (sd = (sd * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
const U = (a: number, b: number) => a + (b - a) * rnd()
const SPEC: any = { krakenX60: [7.09, 366, 2, 6000], krakenX60Foc: [9.37, 483, 2, 5800], falcon500: [4.69, 257, 1.5, 6380], neo: [2.6, 105, 1.8, 5676] }
const mot = (k: string) => { const [T, I, i0, n] = SPEC[k]; const R = 12 / I; return { R, kT: T / I, Kv: (n * 2 * Math.PI) / 60 / (12 - R * i0) } }
const ids = Object.keys(SPEC)
// 梯形軌跡：獨立寫法（逐步積分速度，不用公式）
function trap(d: number, vm: number, a: number) { const ta = Math.min(vm / a, Math.sqrt(d / a)); const vp = a * ta; const tc = (d - a * ta * ta) / vp; const T = 2 * ta + tc
  return (t: number) => t <= 0 ? [0, 0, 0] : t < ta ? [a * t * t / 2, a * t, a] : t < ta + tc ? [a * ta * ta / 2 + vp * (t - ta), vp, 0] : t < T ? [d - a * (T - t) ** 2 / 2, a * (T - t), -a] : [d, 0, 0] }
for (const real of [false, true]) for (const arm of [false, true]) it(`${arm ? '手臂' : '電梯'} ${real ? '真實' : '理想'}`, () => {
  let worst = 0, at = ''
  for (let c = 0; c < 12; c++) {
    const k = ids[c % 4], m = mot(k), n = 1 + (c % 2)
    const G = arm ? U(50, 120) : U(5, 10), r = U(0.018, 0.028), m1 = U(3, 7), m2 = U(2, 4), pl = U(0, 2), L = U(0.4, 0.7), cg = L * 0.5
    const M = arm ? m1 * (L * L / 12 + cg * cg) + pl * L * L : m1 + 4 * (m2 + pl)
    const W = 9.81 * (arm ? m1 * cg + pl * L : m1 + 2 * (m2 + pl))
    const F = (i: number) => arm ? n * m.kT * i * G : n * m.kT * i * G / r // 電流 → 力或力矩
    const wm = (v: number) => arm ? v * G : v * G / r // 馬達轉速
    const mech: any = arm ? { motor: k, motorCount: n, statorCurrentLimit: 60, calcVoltage: 11, gearRatio: G, armMass: m1, armLength: L, cgDistance: cg, payloadMass: pl, payloadDistance: L, minAngle: -0.6, maxAngle: 2.2, measuredKs: 0 }
      : { motor: k, motorCount: n, statorCurrentLimit: 60, calcVoltage: 11, gearRatio: G, drumRadius: r, type: 'cascade', travel: 1.4, stages: [{ mass: m1, speedRatio: 1 }, { mass: m2, speedRatio: 2 }], payloadMass: pl, counterweightForce: 0, measuredKs: 0 }
    const ff: any = arm ? computeArmFeedforward(mech) : computeFeedforward(mech)
    if (!(ff.cruiseVelocity > 0.3) || !(ff.acceleration > 1)) continue
    const fr = 0.15, plant = (arm ? plantFromArm : plantFromMechanism)(mech, ff, { realistic: real, frictionKs: fr } as any)
    const gains = { kS: 0, kG: ff.kG * U(0.8, 1.1), kV: ff.kV * U(0.85, 1.05), kA: ff.kA, kP: arm ? U(5, 25) : U(20, 70), kI: c % 3 ? 0 : 5, kD: U(0, 0.5) }
    const x0 = arm ? -0.3 : 0.1, d = arm ? 1.5 : 0.9
    const res = simulate({ plant, gains, motionMagic: { cruiseVelocity: ff.cruiseVelocity, acceleration: ff.acceleration }, controlPeriod: 0.001, initialPosition: x0, moves: [{ time: 0.1, goal: x0 + d }], duration: 1.6, gravityType: arm ? 'armCosine' : 'constant' })
    let tr = trap(d, ff.cruiseVelocity, ff.acceleration); let x = x0, v = 0, I = 0, vb = 12.5, x1 = x0
    const h = 2e-5
    for (let s = 0; s < 1600; s++) {
      if (Math.abs(x - res.pos[s]) > worst) { worst = Math.abs(x - res.pos[s]); at = `c${c} ${k} t=${s} x=${x.toFixed(4)} v=${v.toFixed(3)} tau=${(1000*ff.kA/ff.kV).toFixed(1)}ms kD=${gains.kD.toFixed(2)} kP=${gains.kP.toFixed(1)} kPkA=${(gains.kP/ff.kA).toFixed(0)}` }
      const t = s / 1000
      if (s === 100) { x1 = x; tr = trap(x0 + d - x1, ff.cruiseVelocity, ff.acceleration) }
      const [dp, dv, da] = t > 0.1 - 1e-9 ? tr(t - 0.1) : [0, 0, 0], rp = x1 + dp, e = rp - x
      I += e * 0.001
      let u = gains.kG * (arm ? Math.cos(rp) : 1) + gains.kV * dv + gains.kA * da + gains.kP * e + gains.kI * I + gains.kD * (dv - v)
      u = Math.max(-vb, Math.min(vb, u))
      for (let j = 0; j < 50; j++) {
        let i = (u - wm(v) / m.Kv) / m.R
        if (real) { i = Math.max(-60, Math.min(60, i)); const ue = i * m.R + wm(v) / m.Kv; vb = (12.5 + Math.sqrt(12.5 ** 2 - 4 * 0.02 * Math.abs(n * i * ue))) / 2 }
        let f = F(i) - W * (arm ? Math.cos(x) : 1); const ffr = real ? F(fr / m.R) : 0
        const free = f
        if (Math.abs(v) < 1e-9 && Math.abs(f) <= ffr) f = 0; else f -= ffr * Math.sign(Math.abs(v) < 1e-9 ? f : v)
        let nv = v + (f / M) * h
        if (real && v !== 0 && Math.sign(nv) !== Math.sign(v) && Math.abs(free) <= ffr) nv = 0
        x += nv * h; v = nv
      }
    }
  }
  expect(worst, at).toBeLessThan(0.002)
})
it('飛輪連射', () => {
  let worst = 0, at = '', late = 0
  for (let c = 0; c < 12; c++) {
    const k = ids[c % 4], m = mot(k), n = 1 + (c % 3), G = U(0.8, 1.5), mw = U(0.8, 3), r = U(0.04, 0.06), J = 0.5 * mw * r * r, mb = U(0.1, 0.25)
    const mech: FlywheelMechanism = { motor: k as any, motorCount: n, gearRatio: G, wheelMass: mw, wheelRadius: r, shape: 0.5, back: 'hood', backRadius: 0.025, backMass: 0.3, backRatio: 1 }
    const f = computeFlywheelFeedforward(mech), w0 = 0.6 * f.freeSpeed, gains = { kS: 0.2, kV: f.kV, kA: f.kA, kP: U(0.1, 0.8) / 6.283, kI: 0, kD: 0 }
    const res = simulateFlywheel(mech, gains, { friction: 0.2, statorLimit: 80, noReverse: true }, { ...DEFAULT_PLAN, target: w0, shots: 4, interval: 0.4, firstShot: 1.2, ballMass: mb })
    let w = 0, L = 0
    for (let s = 0; s < res.t.length; s++) {
      { const e = Math.abs(w - res.vel[s]) / w0; if (e > worst) { worst = e; at = `c${c} t=${s} w/w0=${(w/w0).toFixed(3)} tau=${(1000*f.kA/f.kV).toFixed(1)}ms` }; if (s === 1199 || s === 2700) late = Math.max(late, e) }
      const u = Math.max(0, Math.min(12, gains.kS + gains.kV * w0 + gains.kP * (w0 - w)))
      const q = (s - 1200) / 400; const on = s >= 1200 && Math.floor(q) < 4 && (s - 1200) % 400 < 30
      if (on && (s - 1200) % 400 === 0) L = mb * 0.5 * w * r * r
      for (let j = 0; j < 50; j++) {
        const i = Math.max(0, Math.min(80, (u - (w * G) / m.Kv) / m.R))
        let T = n * m.kT * G * i - (on ? L / 0.03 : 0); const fr = (0.2 / m.R) * m.kT * n * G
        T = w < 1e-9 && T <= fr ? 0 : T - fr; w = Math.max(0, w + (T / J) * 2e-5)
      }
    }
  }
  expect(worst, `${at} 穩定後 ${late}`).toBeLessThan(0.005)
})
