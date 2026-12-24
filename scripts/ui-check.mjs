/**
 * 介面自動檢查：改完外觀後跑 `npm run ui:check`（先跑測試、型別、lint、建置，再跑這支）。
 *
 *   node scripts/ui-check.mjs                 檢查 dist/，截圖存到 ui-shots/（不進 git）
 *   node scripts/ui-check.mjs --only=sim      只跑名稱含 sim 的畫面（邊改邊看時用）
 *   node scripts/ui-check.mjs --scope         只檢查有沒有改到不該動的檔案，不開瀏覽器
 *
 * 會擋的：改到保護的檔案、頁面有錯誤、頁面沒畫出來、比螢幕寬（橫向捲動）。
 * 好不好看它看不出來，截圖要自己打開看。
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const args = process.argv.slice(2)
const only = args.find((a) => a.startsWith('--only='))?.slice(7)
const problems = []

// ── 1. 有沒有改到不該動的檔案 ────────────────────────────────
const PROTECTED = ['src/core/', 'src/schema/', 'src/workers/', 'src/storage/', 'robot-example/', 'test/', '.github/', 'scripts/', 'package.json', 'package-lock.json', 'vite.config.ts']

function git(...a) {
  try {
    return execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return null
  }
}

/** package.json、package-lock.json 只改版本號可以，加套件不行 */
function onlyVersion(f) {
  if (f !== 'package.json' && f !== 'package-lock.json') return false
  const strip = (text) => {
    const j = JSON.parse(text)
    delete j.version
    if (j.packages?.['']) delete j.packages[''].version
    return JSON.stringify(j)
  }
  const old = git('show', `${base}:${f}`)
  return old !== null && existsSync(root + f) && strip(old) === strip(readFileSync(root + f, 'utf8'))
}

const base = git('merge-base', 'HEAD', 'origin/main') ?? git('merge-base', 'HEAD', 'main')
if (base === null) console.warn('找不到 main 分支，略過「不該動的檔案」檢查')
else {
  // --no-renames：把保護的檔案搬走也要看得到
  const changed = [git('diff', '--name-only', '--no-renames', base), git('ls-files', '--others', '--exclude-standard')].filter(Boolean).join('\n').split('\n').filter(Boolean)
  for (const f of changed) if (PROTECTED.some((p) => (p.endsWith('/') ? f.startsWith(p) : f === p)) && !onlyVersion(f)) problems.push(`改到不該動的檔案：${f}`)
}

function finish() {
  if (problems.length) {
    console.error(`\n✗ ${problems.length} 個問題：\n` + problems.map((p) => '  - ' + p).join('\n'))
    process.exit(1)
  }
  console.log('\n✓ 自動檢查都過了')
  process.exit(0)
}
if (args.includes('--scope')) finish()

// ── 2. 用瀏覽器看建置結果 ────────────────────────────────────
if (!existsSync(root + 'dist/index.html')) {
  console.error('沒有 dist/，先跑 npm run build')
  process.exit(1)
}

let chromium
try {
  ;({ chromium } = createRequire(import.meta.url)('playwright'))
} catch {
  console.error('沒有 Playwright。執行下面兩行再重跑（--no-save 不會改 package.json）：\n  npm install --no-save playwright\n  npx playwright install chromium')
  process.exit(1)
}

const { preview } = await import('vite')
const server = await preview({ root, logLevel: 'error', preview: { port: 4179, host: '127.0.0.1' } })
const url = server.resolvedUrls.local[0]

const FLOORS = { elevator: ['home', 'calc', 'tune', 'sim', 'learn', 'lessons', 'guide'], arm: ['home', 'calc', 'tune', 'sim', 'learn', 'lessons'], flywheel: ['calc', 'tune', 'sim', 'learn', 'lessons'] }
const PALETTES = ['default', 'team', 'nordic', 'tech', 'cute']
const DESKTOP = 1440
const PHONE = 390

/** 一筆是一張截圖：{ name, track, page, width, theme, palette, lang } */
const shots = []
const add = (s) => shots.push({ width: DESKTOP, theme: 'light', palette: 'default', lang: 'zh', ...s })
for (const page of ['splash', 'chooser']) for (const width of [DESKTOP, PHONE, 320]) add({ name: `${page}-${width}`, page, width })
for (const [track, pages] of Object.entries(FLOORS))
  for (const page of pages) for (const width of [DESKTOP, 980, 720, PHONE, 320]) add({ name: `${track}-${page}-${width}`, track, page, width })
// 深色、五種配色、英文（英文字比較長，最容易撐破手機版）
for (const palette of PALETTES)
  for (const theme of ['light', 'dark']) if (palette !== 'default' || theme === 'dark') for (const page of ['calc', 'sim']) add({ name: `elevator-${page}-${palette}-${theme}`, track: 'elevator', page, theme, palette })
for (const [track, pages] of Object.entries(FLOORS)) for (const page of pages) for (const width of [PHONE, 320]) add({ name: `${track}-${page}-en-${width}`, track, page, width, lang: 'en' })

const out = root + 'ui-shots/'
if (!only) rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

const todo = shots.filter((s) => !only || s.name.includes(only))
if (!todo.length) problems.push(`沒有名稱含「${only}」的畫面`)

async function shoot(browser, s) {
  const context = await browser.newContext({
    viewport: { width: s.width, height: s.width <= 720 ? 844 : 900 },
    locale: s.lang === 'zh' ? 'zh-TW' : 'en-US',
    colorScheme: s.theme,
    reducedMotion: 'reduce',
    serviceWorkers: 'block', // 不然會看到快取的舊版
  })
  await context.addInitScript((x) => {
    localStorage.setItem('elevator-tuner:lang', JSON.stringify(x.lang))
    localStorage.setItem('elevator-tuner:theme', JSON.stringify(x.theme))
    localStorage.setItem('elevator-tuner:palette', JSON.stringify(x.palette))
    if (x.page === 'chooser') sessionStorage.setItem('elevator-tuner:splashSeen', '1')
  }, s)
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  // 字型、統計這類外部資源載不到不算
  page.on('console', (m) => m.type() === 'error' && !m.text().startsWith('Failed to load resource') && errors.push(m.text()))
  try {
    await page.goto(s.track ? `${url}?track=${s.track}#${s.page}` : url, { waitUntil: 'load' })
    await page.locator('h1').first().waitFor({ timeout: 15000 })
    await page.waitForTimeout(700) // 模擬、圖表畫完
    const r = await page.evaluate(() => {
      const w = document.documentElement.clientWidth
      const wide = document.documentElement.scrollWidth - w
      if (wide <= 1) return { wide, who: [] }
      // 自己會捲的容器（.scroll-x）裡面的不算
      const clipped = (el) => {
        for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (getComputedStyle(p).overflowX !== 'visible') return true
        return false
      }
      const who = [...document.querySelectorAll('body *')].filter((el) => el.getBoundingClientRect().right > w + 1 && !clipped(el)).slice(0, 3)
      return { wide, who: who.map((el) => el.tagName.toLowerCase() + (el.getAttribute('class') ? '.' + el.getAttribute('class').trim().split(/\s+/).join('.') : '')) }
    })
    if (r.wide > 1) problems.push(`${s.name}：比螢幕寬 ${r.wide}px（${r.who.join('、') || '找不到是誰'}）`)
    // 手機的底部導覽固定在視窗底部，整頁截圖會蓋在中間：先把視窗拉到跟頁面一樣高
    if (s.width <= 720) await page.setViewportSize({ width: s.width, height: Math.max(844, await page.evaluate(() => document.documentElement.scrollHeight)) })
    await page.screenshot({ path: `${out}${s.name}.jpg`, type: 'jpeg', quality: 80, fullPage: true })
  } catch (e) {
    problems.push(`${s.name}：頁面沒畫出來（${String(e.message).split('\n')[0]}）`)
  }
  for (const e of new Set(errors)) problems.push(`${s.name}：頁面錯誤：${e}`)
  await context.close()
}

const browser = await chromium.launch()
const queue = [...todo]
await Promise.all(
  Array.from({ length: 6 }, async () => {
    for (let s = queue.shift(); s; s = queue.shift()) await shoot(browser, s)
  }),
)
await browser.close()
await server.close()
console.log(`看了 ${todo.length} 個畫面，截圖在 ui-shots/`)
finish()
