// 數值核對：真實模型的每個開關、齒比掃描、兩點法、對面滾輪、砲台幾何，都用另外寫的算式（力、力矩、數值積分）再算一次
import { it, expect } from 'vitest'
import { computeFeedforward } from '../feedforward'
import { plantFromMechanism } from './elevator'
import { simulate } from './simulate'
import { ratioPoint } from '../ratioSweep'
import { twoPointKsKg } from '../twoPoint'
import { computeFlywheelFeedforward, DEFAULT_PLAN, simulateFlywheel, wheelForGoal } from '../flywheel/flywheel'
let sd = 77
const rnd = () => (sd = (sd * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
const U = (a: number, b: number) => a + (b - a) * rnd()
const R = 12 / 366, kT = 7.09 / 366, Kv = (6000 * 2 * Math.PI) / 60 / (12 - 2 * R)
const mk = (): any => ({ motor: 'krakenX60', motorCount: 2, statorCurrentLimit: 60, calcVoltage: 11, gearRatio: U(6, 9), drumRadius: 0.022, rig: 'cascade', type: 'cascade', travel: 1.4, stages: [{ mass: U(3, 6), speedRatio: 1 }, { mass: U(2, 4), speedRatio: 2 }], payloadMass: 1, counterweightForce: 0, measuredKs: 0 })
const trap = (d: number, vm: number, a: number) => { const ta = Math.min(vm / a, Math.sqrt(d / a)), vp = a * ta, tc = (d - a * ta * ta) / vp, T = 2 * ta + tc
  return (t: number) => t <= 0 ? [0, 0, 0] : t < ta ? [a * t * t / 2, a * t, a] : t < ta + tc ? [a * ta * ta / 2 + vp * (t - ta), vp, 0] : t < T ? [d - a * (T - t) ** 2 / 2, a * (T - t), -a] : [d, 0, 0] }
const OPTS: [string, any, any][] = [
  ['Supply 限流 25A', { supplyCurrentLimit: 25 }, {}], ['Stator 30A', { statorCurrentLimit: 30 }, {}], ['效率 80%', { gearboxEfficiency: 0.8 }, {}],
  ['kG 隨高度 0.6V', { kGVariation: 0.6 }, {}], ['換級跳 0.3V', { kGStepDelta: 0.3 }, {}], ['摩擦不對稱', { frictionKs: 0.35, frictionKsDown: 0.05 }, {}],
  ['機構重 30%', { kGScale: 1.3, kAScale: 1.3 }, {}], ['電池 11.5V', { batteryVoltage: 11.5 }, {}], ['沒有壓降', { batterySag: false }, {}], ['沒有限流', { currentLimit: false }, {}],
  ['roboRIO 50Hz', {}, { controlPeriod: 0.02 }], ['延遲 5ms', {}, { delay: 0.005 }], ['全部', { supplyCurrentLimit: 35, gearboxEfficiency: 0.85, kGVariation: 0.4, frictionKs: 0.3, frictionKsDown: 0.1, batteryVoltage: 12 }, { delay: 0.003 }]]
for (const [name, opt, ctl] of OPTS) it(name, () => {
  let worst = 0, wv = 0, wi = 0
  for (let c = 0; c < 5; c++) {
    const m = mk(), G = m.gearRatio, r = m.drumRadius, n = 2, ff = computeFeedforward(m)
    const M0 = m.stages[0].mass + 4 * (m.stages[1].mass + 1), W0 = 9.81 * (m.stages[0].mass + 2 * (m.stages[1].mass + 1))
    const plant = plantFromMechanism(m, ff, { realistic: true, ...opt })
    const g = { kS: 0.1, kG: ff.kG, kV: ff.kV, kA: ff.kA, kP: 40, kI: 0, kD: 0.2 }
    const T = ctl.controlPeriod ?? 0.001, cv = ff.maxVelocity * 0.8, ca = ff.maxAccelUp * 0.6
    const res = simulate({ plant, gains: g, motionMagic: { cruiseVelocity: cv, acceleration: ca }, controlPeriod: T, initialPosition: 0.1, moves: [{ time: 0.1, goal: 1.1 }, { time: 1.5, goal: 0.3 }], duration: 2.6, ...(ctl.delay ? { sensor: { delay: ctl.delay, positionNoise: 0, velocityNoise: 0 } } : {}) })
    // 力的單位寫：1 V（等效）= n·kT·G/(R·r) 牛頓
    const N = (n * kT * G) / (R * r), eta = opt.gearboxEfficiency ?? 1, V0 = opt.batteryVoltage ?? 12.5, rb = opt.batterySag === false ? 0 : 0.02
    const sl = opt.currentLimit === false ? 1e9 : opt.statorCurrentLimit ?? 60, pl = opt.supplyCurrentLimit ?? 1e9
    const M = M0 * (opt.kAScale ?? 1), W = (x: number) => W0 * (opt.kGScale ?? 1) + ((opt.kGVariation ?? 0) * (x - 0.7) / 1.4 + (x > 0.7 ? opt.kGStepDelta ?? 0 : 0)) * N
    const fu = (opt.frictionKs ?? 0.15) * N, fd = (opt.frictionKsDown ?? opt.frictionKs ?? 0.15) * N
    let x = 0.1, v = 0, vb = V0, u = 0, from = 0.1, tr: any = null, t0 = 0, dir = 1; const hx: number[] = [], hv: number[] = [], h = 2e-5, dl = Math.round((ctl.delay ?? 0) * 1000)
    for (let s = 0; s < 2600; s++) {
      hx.push(x); hv.push(v); const mx = hx[Math.max(0, s - dl)], mv = hv[Math.max(0, s - dl)]
      worst = Math.max(worst, Math.abs(x - res.pos[s])); wv = Math.max(wv, s % 20 ? 0 : Math.abs(v - res.vel[s]))
      if (s % Math.round(T * 1000) === 0) {
        if (s === 100 || s === 1500) { from = mx; const goal = s === 100 ? 1.1 : 0.3; dir = Math.sign(goal - from); tr = trap(Math.abs(goal - from), cv, ca); t0 = s }
        const [a0, a1, a2] = tr ? tr((s - t0) / 1000) : [0, 0, 0]; const rp = from + dir * a0, rv = dir * a1, ra = dir * a2
        u = g.kG + g.kS * Math.sign(rv) + g.kV * rv + g.kA * ra + g.kP * (rp - mx) + g.kD * (rv - mv); u = Math.max(-vb, Math.min(vb, u))
      }
      for (let j = 0; j < 50; j++) {
        const bemf = (v * G) / r / Kv; let i = (u - bemf) / R; i = Math.max(-sl, Math.min(sl, i))
        // Supply 限流：把電流一直往下調到 I·V = I_sup·Vbat（二分法，不用公式）
        if (i * (i * R + bemf) > pl * vb) { let lo = 0, hi = Math.abs(i); const q = Math.sign(i); for (let k = 0; k < 40; k++) { const c2 = (lo + hi) / 2; if (c2 * q * (c2 * q * R + bemf) > pl * vb) hi = c2; else lo = c2 } i = q * lo }
        const P = Math.abs(n * i * (i * R + bemf)); { let b = vb; for (let k = 0; k < 8; k++) b = V0 - (rb * P) / b; vb = b }
        let f = eta * (n * kT * G * i) / r - W(x); const free = f, st = Math.abs(v) < 1e-9, dd = Math.sign(st ? f : v), fr = dd > 0 ? fu : fd
        if (st && Math.abs(f) <= fr) f = 0; else f -= fr * dd
        let nv = v + (f / M) * h; if (v !== 0 && Math.sign(nv) !== Math.sign(v) && Math.abs(free) <= (free > 0 ? fu : fd)) nv = 0
        x += nv * h; v = nv
      }
      if (s % 20 === 10) wi = Math.max(wi, Math.abs(res.statorCurrent[s]) - sl)
    }
  }
  expect(worst).toBeLessThan(0.003); expect(wi).toBeLessThan(0.01)
})
it('齒比：最短時間、停住電流（逐步積分）', () => { let w = 0
  for (let c = 0; c < 40; c++) { const m = mk(), q = U(4, 30), p = ratioPoint(m, q); const M = m.stages[0].mass + 4 * (m.stages[1].mass + 1), W = 9.81 * (m.stages[0].mass + 2 * (m.stages[1].mass + 1))
    const hold = (W * 0.022) / q / (2 * kT), vm = ((11 - hold * R) * Kv * 0.022) / q
    const i0 = Math.min(60, 11 / R), am = ((2 * kT * q * i0) / 0.022 - W) / M
    if (am <= 0 || !Number.isFinite(p.travelTime)) { expect(Number.isFinite(p.travelTime)).toBe(false); continue }
    // 速度、加速度上限 75%；直接數值積分走完全程
    let x = 0, v = 0, t = 0; const a = p.acceleration, V = p.cruiseVelocity, dt = 1e-5; while (x < 1.4 && t < 20) { const brake = (v * v) / (2 * a); if (x + brake >= 1.4) { v -= a * dt; if (v <= 0) break } else v = Math.min(V, v + a * dt); x += v * dt; t += dt }
    w = Math.max(w, Math.abs(t / p.travelTime - 1), Math.abs(hold / p.holdCurrent - 1), Math.abs(vm * 0.75 / V - 1)); expect(Math.abs((am * 0.75) / a - 1)).toBeLessThan(0.01) }
  expect(w).toBeLessThan(0.005) })
it('兩點法', () => { for (let c = 0; c < 50; c++) { const kG = U(0.1, 1), kS = U(0.05, 0.4); const r: any = twoPointKsKg(kG + kS, kG - kS); expect(r.kG).toBeCloseTo(kG, 9); expect(r.kS).toBeCloseTo(kS, 9) } })
it('對面滾輪的飛輪連射', () => { let w0m = 0
  for (let c = 0; c < 8; c++) { const G = U(0.8, 1.4), rw = U(0.045, 0.06), mw = U(1, 2.5), rb = U(0.02, 0.04), mb = U(0.2, 0.6), rr = U(0.5, 2), b = U(0.1, 0.25)
    const mech: any = { motor: 'krakenX60', motorCount: 2, gearRatio: G, wheelMass: mw, wheelRadius: rw, shape: 0.7, back: 'rollers', backRadius: rb, backMass: mb, backRatio: rr }
    const Jw = 0.7 * mw * rw * rw, Jb = 0.5 * mb * rb * rb, f = computeFlywheelFeedforward(mech), wt = 0.55 * f.freeSpeed
    const g = { kS: 0.2, kV: G / Kv, kA: 0, kP: 0.05, kI: 0, kD: 0 }, res = simulateFlywheel(mech, g, { friction: 0.2, statorLimit: 80, noReverse: true }, { ...DEFAULT_PLAN, target: wt, shots: 4, interval: 0.35, firstShot: 1.5, ballMass: b })
    let w = 0, F1 = 0, F2 = 0
    for (let s = 0; s < res.t.length; s++) { w0m = Math.max(w0m, Math.abs(w - res.vel[s]) / wt); const u = Math.max(0, Math.min(12, 0.2 + g.kV * wt + g.kP * (wt - w))); const q = s - 1500, on = q >= 0 && q < 1400 && q % 350 < 30
      if (on && q % 350 === 0) { const s1 = w * rw, s2 = w * rr * rb, F = (b * (s1 + s2) / 2) / 0.03; F1 = (F * s1) / (s1 + s2); F2 = (F * s2) / (s1 + s2) }
      for (let j = 0; j < 50; j++) { const i = Math.max(0, Math.min(80, (u - (w * G) / Kv) / R)); // 功率守恆：對面滾輪的力矩乘轉速比
        let T = 2 * kT * G * i - (on ? F1 * rw + F2 * rb * rr : 0); const fr = (0.2 / R) * kT * 2 * G; T = w < 1e-9 && T <= fr ? 0 : T - fr; w = Math.max(0, w + (T / (Jw + Jb * rr * rr)) * 2e-5) } } }
  expect(w0m).toBeLessThan(0.005) })
it('砲台幾何＋落點（數值積分彈道）', () => { let w = 0, n = 0
  for (let c = 0; c < 200; c++) { const from = (['pivot', 'center', 'bumper'] as const)[c % 3], ang = U(0.6, 1.2), D = U(2.5, 6), bar = U(0, 0.3), pa = U(-0.4, 0.3), H = U(0.3, 0.8), gh = U(0, 2), r = 0.05
    const plan: any = { ...DEFAULT_PLAN, angle: ang, height: H, barrel: bar, distanceFrom: from, pivotAhead: pa, goalDistance: D, goalHeight: gh }
    const wh = wheelForGoal(r, plan); if (wh === null) continue; n++
    // 座標：量距離的那一點 x = 0
    const v = 0.5 * wh * r; let x = (from === 'pivot' ? 0 : pa) + bar * Math.cos(ang), y = H + bar * Math.sin(ang), vy = v * Math.sin(ang); const vx = v * Math.cos(ang), dt = 1e-4
    while (true) { const ny = y + vy * dt - 4.905 * dt * dt, nvy = vy - 9.81 * dt; if (nvy < 0 && ny <= gh) { const k = (y - gh) / (y - ny); x += vx * dt * k; break } y = ny; vy = nvy; x += vx * dt; if (y < -1) break }
    w = Math.max(w, Math.abs(x - D)) }
  expect(w).toBeLessThan(0.002); expect(n).toBeGreaterThan(120) })
