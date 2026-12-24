# 介面美化交接說明（給 Gemini 等其他 AI 讀）

照這份做就好，**不用使用者手動改任何檔案**。只改外觀和版面，不改計算和教學內容。

React 19 + TypeScript + Vite，純前端 PWA，合併到 `main` 後自動部署到 GitHub Pages。使用者是高中生隊員，手機和筆電都會用；介面繁體中文為主、附英文。

## 1. 先跑起來

```bash
npm install
npm install --no-save playwright && npx playwright install chromium   # 檢查用的瀏覽器，不會改 package.json
npm run ui:check
```

`npm run ui:check` 依序跑單元測試、lint、型別加建置，再用瀏覽器開 150 個畫面（三種機構的每一頁、1440／980／720／390／320 寬、深淺色、5 種配色、英文手機版）。會擋：改到不該動的檔案、頁面錯誤、頁面沒畫出來、橫向捲動。截圖存在 `ui-shots/`（不進 git）。

- 邊改邊看：`npm run build && node scripts/ui-check.mjs --only=elevator-sim`
- **它看不出醜不醜**，每一項做完都要打開相關截圖自己看，跟 `docs/ui-screens/`（v0.64 改之前的樣子）比。
- 環境裝不了瀏覽器時，至少跑 `npm test && npm run lint && npm run build && node scripts/ui-check.mjs --scope`，並在回報寫明「沒有用瀏覽器看過」。

## 2. 設計方向

**精緻的工程儀表，不是行銷網頁。** 保留現有的特色：左側像電梯井道的樓層導覽、黃色車廂、5 種配色。要改善的是層次、對齊、留白和手機操作，不是整個換風格。

- 每一頁一眼看得出「先看哪裡、下一步按哪裡」：一個畫面只有一個主要按鈕（`.btn.primary`）。
- 用字級、字重、間距做層次，少加框、少加陰影、少加漸層。間距固定用 4 的倍數。
- 數值是主角：對齊、等寬數字（`font-variant-numeric: tabular-nums`）、單位小而淡。
- 不要：表情符號當圖示、玻璃霧面、大面積漸層、裝飾用動畫、每個區塊都不同樣式。

## 3. 要做的事（照順序，一項一次提交）

| # | 問題（看這張圖） | 做到這樣算完成 | 主要改哪裡 |
|---|---|---|---|
| 1 | 字級、間距是一處一處寫的，頁面之間不一致 | 在 `:root` 加字級和間距的變數（`--fs-*`、`--sp-*`，跟配色無關，不用每種配色重寫），先套到標題、`.panel`、`.btn`、`.fields`、`.tag` | `theme.css` |
| 2 | 手機最上面兩列都是工具：中／EN 自己一列、配色和換機構又一列，標題被往下推（`elevator-home-390`） | 390 寬時合成一列，320 寬和英文版不擠破；按鈕至少 32px 高 | `Shell.tsx` 的 `.track-mobile`、`LangToggle.tsx`、`theme.css` |
| 3 | 手機沒有深淺色按鈕（側欄底部那顆在手機被藏起來） | 手機工具列加一顆，共用 `Shell.tsx` 現有的 `toggleTheme` | `Shell.tsx` |
| 4 | 3F 桌機：電梯動畫那欄下面一大片空白，左邊滑桿比右邊圖短也留白；圖例的「--」和橫軸單位「s」佔掉很多高度（`elevator-sim-1440`） | 動畫捲動時留在看得到的地方；圖例更緊湊；整頁變短，五張圖都還在 | `SimPage.tsx`、`ArmSimPage.tsx`、`Chart.tsx`、`theme.css` 的 `.sim-live` |
| 5 | 3F 手機：三張摺疊卡把模擬擠到第二個螢幕（`elevator-sim-390`） | 三張卡在手機變矮，不用捲太多就看得到動畫；滑桿上方黏住的圖要保留（決策 166） | `theme.css`、`SimPage.tsx`、`ArmSimPage.tsx` |
| 6 | 1F 手機：「刪除」斷成兩行、架構選單的字被切掉（`elevator-calc-390`） | 按鈕字不斷行、選單看得到完整名稱 | `MechanismForm.tsx`、`ArmForm.tsx`、`theme.css` |
| 7 | 1F 參數卡：數值、單位、說明的對齊不整齊；飛輪的 Slot0 表「要量」和單位擠在一起（`elevator-calc-1440`、`flywheel-calc-1440`） | 數值靠同一條線、單位同一欄；三種機構看起來是同一套 | `ParamCard.tsx`、`ArmParamCard.tsx`、`FlywheelCalcPage.tsx` |
| 8 | 飛輪 1F 的「轉速 → 球速 → 進不進目標」一長串欄位沒有分組，結果埋在最下面（`flywheel-calc-1440`） | 欄位分成轉速與球、目標、砲台三組；「進了／沒進」一眼看得到 | `FlywheelForms.tsx`、`FlywheelCalcPage.tsx` |
| 9 | 總覽、2F 桌機很空，入口卡長得都一樣，看不出該先點哪個（`elevator-home-1440`、`elevator-tune-1440`） | 主要入口明顯、次要入口退後；2F 匯入區看起來就是可以拖檔案的地方。**不要加新文案** | `HomePage.tsx`、`ArmHomePage.tsx`、`QuickStart.tsx`、`TuningWorkspace.tsx`、`FlywheelTuningPage.tsx` |
| 10 | 頁首說明在桌機太早換行，最後一兩個字掉到下一行 | 桌機不出現只剩一兩個字的行（可用 `text-wrap: pretty`） | `theme.css` 的 `.lead` |
| 11 | 摺疊卡、步驟列、測驗、提示框各有各的樣子 | 同一類元件的圓角、內距、焦點框、滑過效果一致；鍵盤 Tab 每個都看得到焦點 | `src/components/`、`theme.css` |
| 12 | 收尾 | 5 種配色 × 深淺色都看過截圖；版本加一號（見第 6 節） | `theme.css`、`README.md` |

手臂、射球飛輪有對應的頁面就一起改，不要只改電梯。做不到或會違反第 5 節的，跳過並在回報寫原因。

## 4. 畫面在哪裡改

| 想改的東西 | 檔案 |
|---|---|
| **所有樣式（唯一的 CSS 檔）** | `src/app/theme.css` |
| 顏色、圓角、陰影、字型 | `theme.css` 最上面 `:root`（淺色）、`:root[data-theme="dark"]`（深色） |
| 5 種配色（預設、隊服 team、北歐 nordic、科技 tech、可愛 cute） | `theme.css` 的 `:root[data-palette="…"]`；選單在 `src/app/palette.ts` |
| 外框：左側井道導覽、手機底部導覽 | `src/app/Shell.tsx`，樣式 `.shaft`、`.floor`、`.app` |
| 進站、選機構、電梯門過場 | `src/app/` 的 `Splash.tsx`、`Chooser.tsx`、`Doors.tsx`、`motion.ts` |
| 頁尾、語言切換、更新提示 | `src/app/` 的 `SiteFooter.tsx`、`BackupPanel.tsx`、`LangToggle.tsx`、`UpdateBanner.tsx` |
| 共用元件 | `src/components/`：`ParamCard`、`NumberField`、`Quiz`、`Exercise`、`Fold`、`Workflow`、`StepBar`、`TuneSliders`、`HelpLink`、`QuickStart`、`LessonList` |
| 圖表（uPlot） | `src/components/Chart.tsx`、`seriesStyle.ts` |
| 各頁內容 | `src/pages/{home,calculate,tuning,simulate,learn,lessons,arm,flywheel,guide}/` |
| 模擬動畫圖（SVG） | `simulate/ElevatorView.tsx`、`arm/ArmView.tsx`、`flywheel/FlywheelView.tsx`、`flywheel/MoveView.tsx` |

通用 class（`.panel`、`.btn`、`.grid2`、`.stack`、`.row`、`.tag`、`.muted`、`.small`、`.fields`、`.metrics`…）在 `theme.css` 前半。**先找現成 class 再新增。**

斷點：`980px`（雙欄變單欄）、`720px`（側欄變底部導覽）、`640px`、`560px`、`360px`；3F 另有 `1200px`（以上滑桿和圖並排，以下第一張圖黏在滑桿上方）。矮螢幕 `max-height: 860px / 720px` 縮樓層高度。比畫面寬的表格用 `.scroll-x`。

## 5. 一定要遵守

1. **只能動** `src/app/`、`src/components/`、`src/pages/`、`README.md` 的目前進度、`docs/decisions.md`（只能在最後加），和 `package.json`／`package-lock.json` 的版本號。`src/core/`、`src/schema/`、`src/workers/`、`src/storage/`、`robot-example/`、`test/`、`scripts/`、`.github/` 一律不動。
2. 就算在 `src/pages/` 裡，也不改計算、預設值、題目答案、單位、情境和單元 id、localStorage 的名稱、元素的 `id`（課程網站會連進來）。
3. **不加套件**（離線 PWA）、不加外部圖片或 CDN、不換框架、不用 Tailwind。
4. **顏色只用 CSS 變數**，不寫死色碼。新增顏色變數時，每種配色的淺色、系統深色、手動深色三段都要加，色碼寫 `#RRGGBB`；`test/palette.test.ts` 檢查完整性和小字對比 ≥ 4.5:1。
5. **不要用格式化工具重排 `theme.css`**：測試直接讀 `選擇器 {` 這個寫法，重排也會讓差異看不出改了什麼。
6. **`--mark` 一律是黃色**，畫面文字寫「黃色：托架」。圖表顏色也固定：灰虛線目標、藍實線實際、綠前饋、紅虛線回授。
7. **動畫只用 CSS**，要有用途，`prefers-reduced-motion: reduce` 時全部關掉。改 `Doors`、`Splash` 的動畫時間要跟 `motion.ts` 的毫秒數一致。
8. **盡量不改文字**。真的要加，用 `t('中文', 'English')` 中英都寫；函式裡不要有叫 `t` 的區域變數。按鈕、標題名稱被使用說明（`guide/guideContent.ts`、`guideContentEn.ts`）用「」引用，改了測試會擋。
9. **不可拿掉或弄淡**：安全和急停提醒、「教學用，不是 FRC 標準」、「模擬／合成資料」、參數缺值和理論上限的警告。
10. 數字用 `core/format.ts` 的 `fixed()`，不另寫 `toFixed`。
11. 狀態不能只靠顏色分（要有字、符號或形狀）；點得到的東西保留焦點樣式和 `aria-*`。

## 6. 收尾

1. `package.json`、`package-lock.json` 的版本加一號（例如 0.64.0 → 0.65.0），`README.md` 的「目前進度：vX.YY」一起改並在最上面加幾行這次改了什麼（舊的那幾行移到自己的 `### vX.YY` 底下）。
2. `npm run ui:check` 全過，打開截圖看過。
3. 推分支、開 Pull Request（不要自己合併）。說明寫：每一項改了什麼、改前改後的差別、哪些沒做、哪些沒驗證。
