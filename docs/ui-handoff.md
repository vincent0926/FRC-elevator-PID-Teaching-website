# UI 優化交接說明（給其他 AI 讀）

這份文件讓你**只改畫面外觀與版面**，不弄壞教學內容和計算。開始前先讀 `CLAUDE.md`，要動架構才讀 `docs/decisions.md`。

## 1. 專案一句話

FRC 9427 的電梯、單關節手臂、射球飛輪前饋與 PID 學習網站。React 19 + TypeScript + Vite，純前端 PWA（部署在 GitHub Pages）。使用者是高中生隊員，介面是**繁體中文為主、附英文**。

## 2. 先跑起來

```bash
npm install
npm run dev        # 開發伺服器
npm test           # Vitest（含配色對比、版本、說明文字的檢查）
npm run typecheck
npm run lint       # oxlint
npm run build      # 建置，也是上線前最後一關
```

用瀏覽器看中文版：語言設 `zh-TW`；看英文版：`localStorage['elevator-tuner:lang'] = '"en"'`。
Service Worker 會快取舊版，測建置結果時換新的瀏覽器設定檔或清掉 SW。

## 3. 畫面在哪裡改

| 想改的東西 | 檔案 |
|---|---|
| **所有樣式（唯一的 CSS 檔，約 890 行）** | `src/app/theme.css` |
| 顏色、圓角、陰影、字型（CSS 變數） | `theme.css` 最上面 `:root`（淺色）、`:root[data-theme="dark"]`（深色） |
| 5 種配色風格（預設、隊服 team、北歐 nordic、科技 tech、可愛 cute） | `theme.css` 的 `:root[data-palette="…"]` 段落；`src/app/palette.ts` 是選單 |
| 整體外框：左側「井道」樓層導覽、手機底部導覽 | `src/app/Shell.tsx` + theme.css 的 `.shaft`、`.floor`、`.app`（約 201–230 行） |
| 進站畫面、選機構、電梯門過場 | `src/app/` 的 `Splash.tsx`、`Chooser.tsx`、`Doors.tsx`、`motion.ts` |
| 每頁底部、語言切換、更新提示 | `src/app/` 的 `SiteFooter.tsx`、`BackupPanel.tsx`、`LangToggle.tsx`、`UpdateBanner.tsx` |
| 共用元件（卡片、輸入、測驗、折疊、流程、滑桿） | `src/components/`：`ParamCard`、`NumberField`、`Quiz`、`Exercise`、`Fold`、`Workflow`、`StepBar`、`TuneSliders`、`HelpLink`、`QuickStart`、`LessonList` |
| 圖表（uPlot） | `src/components/Chart.tsx`、`seriesStyle.ts` |
| 各頁內容 | `src/pages/{home,calculate,tuning,simulate,learn,lessons,arm,flywheel,guide}/` |
| 模擬動畫圖（SVG） | `simulate/ElevatorView.tsx`、`arm/ArmView.tsx`、`flywheel/FlywheelView.tsx`、`MoveView.tsx` |

通用 class（`.panel`、`.btn`、`.btn.primary`、`.grid2`、`.stack`、`.row`、`.tag`、`.muted`、`.small`、`.fields`、`.metrics`…）定義在 theme.css 前半。**先找現成 class 再新增。**

## 4. 一定要遵守（違反會被測試擋或造成錯誤）

1. **顏色只用 CSS 變數**（`var(--panel)`、`var(--ink)`、`var(--blue)`…），不可寫死色碼。深色、淺色、5 種配色都要能看。
2. **改配色變數要同步**：每種風格深色那段要把淺色段的顏色變數全部重寫一次；`test/palette.test.ts` 會檢查完整性與**小字對比 ≥ 4.5:1（WCAG AA）**。
3. **`--mark` 一律是黃色**（模擬圖的托架、手臂、球），畫面文字寫「黃色：托架」，換風格也不能變。
4. **動畫只用 CSS**（theme.css 最後的動畫段落），要有用途；必須支援 `@media (prefers-reduced-motion: reduce)` 全部關掉。唯一允許的動畫 JS 是 `FlashValue` 和 `motion.ts` 的 `afterMotion`（毫秒數要跟 CSS 一致）。不要加動畫函式庫。
5. **所有畫面文字用 `t('中文', 'English')`**（來自 `src/core/lang.ts`），中英都要寫。函式裡不要有叫 `t` 的區域變數（會蓋掉 `t()`）。
6. **改按鈕或介面名稱要一起改說明**：`guide/guideContent.ts`（和 `guideContentEn.ts`）裡用「」引用的介面名稱有測試檢查；`HelpLink` 的說明也要同步。
7. **數字顯示用 `core/format.ts` 的 `fixed()`**，不要另寫 `toFixed`。
8. `src/core/` 是純 TypeScript，**不可 import React 或 DOM**；UI 優化不要動它。
9. 存 localStorage 一律用 `src/storage/usePersisted.ts`（`parse` 必填）。
10. 不用 SharedArrayBuffer、不連線機器人、不新增大型套件（離線 PWA，套件越少越好）。
11. 達標標準、模擬結果、診斷正確率要維持「模擬／合成資料」「教學用」的標示，**不可拿掉這類警告字樣**。
12. 版本只以 `package.json` 為準；改版本要同步 README「目前進度」（`test/version.test.ts` 檢查）。
13. 參數缺值時的警告不可為了版面好看而刪掉。

## 5. 響應式斷點（現有）

`max-width: 980px`（雙欄變單欄）、`720px`（手機：側欄變底部導覽、`main` 底部留 110px）、`640px`、`560px`、`360px`（320px 窄螢幕）；`max-height: 860px / 720px`（矮螢幕縮樓層高度）。改版面時**至少用 1440、980、720、390、320 寬度各看一次**，不可出現橫向捲動。

3F 模擬另有 `1200px`：以上滑桿和圖並排，以下第一張圖黏在滑桿上方（`.sim-live`，決策 166）。比畫面寬的表格用 `.scroll-x`，不要自己寫 `overflow-x`（決策 168）。

## 6. 可以優先改善的方向（建議，不是規定）

- 資訊層級：標題、說明、數值的大小與間距；長頁面加強分段與視覺節奏。
- 3F 模擬頁：圖表、動畫圖、滑桿的排版密度，手機上的操作面積（按鈕至少約 32–44px）。
- 表單與參數卡：欄位分組、單位的對齊、錯誤與警告的醒目程度。
- 空狀態、載入中、錯誤訊息的呈現。
- 鍵盤操作、焦點樣式、`aria-*`、色彩以外的狀態提示（色盲友善）。
- 各配色風格之間的一致性（同一元件在 5 種風格下都不破版）。

## 7. 不要動的東西

- `src/core/**`、`src/schema/**`、`src/workers/**`（計算、資料格式、模擬）。
- `robot-example/`（機器人端 Java 範例；改了要跑 `UPDATE_ROBOT_EXAMPLE=1 npm test`）。
- `docs/decisions.md` 已定案的決策——要違反某條，先在最後面新增一條說明理由。
- 深層連結的情境與單元 id（`deepLink.ts`，課程網站依賴）。

## 8. 交付前檢查（每輪都要過）

```bash
npm test && npm run typecheck && npm run lint && npm run build
```

再用瀏覽器（Playwright 已內建 Chromium）檢查：中文／英文、淺色／深色、5 種配色至少預設與一種、五種寬度、`prefers-reduced-motion: reduce`。完成後在最後回報：改了哪些檔案、為什麼、怎麼驗證的、有哪些沒驗證。

## 9. 可直接貼給其他 AI 的提示詞

```
你要優化「FRC elevator-tuner」教學網站的 UI（只改外觀與版面，不改計算與教學內容）。
請先完整閱讀 CLAUDE.md 與 docs/ui-handoff.md，並遵守其中「一定要遵守」的全部規則。
樣式集中在 src/app/theme.css，元件在 src/components/ 與 src/pages/。
目標：<在這裡寫你要的方向，例如「讓手機版 3F 模擬頁更好操作」>。
限制：顏色只用 CSS 變數、文字用 t('中文','English')、動畫只用 CSS 並支援 reduced-motion、不可動 src/core。
完成後依文件第 8 節跑測試、建置、瀏覽器檢查，並用中文回報。
```
