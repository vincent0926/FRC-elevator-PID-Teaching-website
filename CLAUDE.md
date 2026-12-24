# elevator-tuner：給 Claude Code 的專案說明

FRC 9427 的電梯與單關節手臂前饋與 PID 學習網站，另有射球飛輪的速度控制模擬（進站先選機構）。目標是讓隊員**搞懂**前饋和 PID，最後能自己把電梯調好，不是抄數字。
完整計畫書在 Google 文件；已定案的設計決策在 `docs/decisions.md`，改架構前先讀。

> 只想改介面外觀、版面的 AI 先讀 `docs/ui-handoff.md`（哪裡改、哪些規則不能破、怎麼驗證）。入口是根目錄的 `AGENTS.md`、`GEMINI.md`。

## 指令

```
npm install
npm run dev        # 開發伺服器
npm test           # Vitest 單元測試（core/ 必須有測試）
npm run typecheck  # tsc
npm run build      # 輸出到 dist/，GitHub Actions 自動部署到 Pages
npm run ui:check   # 測試、lint、建置，再用瀏覽器看 150 個畫面（破版、頁面錯誤），截圖在 ui-shots/
```

## 結構

- `src/core/`：純 TypeScript，**不可 import React 或 DOM**，Web Worker 與測試都直接用
  - `lang.ts` 介面語言：`t('中文', 'English')`，預設中文；`app/langInit.ts` 決定語言、`app/LangToggle.tsx` 右上角中／EN（換語言重新載入，決策 132）
  - `units.ts` SI ↔ Phoenix 6 轉數制；`motors.ts` 馬達常數（FTC 馬達標 `ftc`，只給射球飛輪，電梯、手臂用 `FRC_MOTORS`，決策 163）；`feedforward.ts` kG、kV、kA、等效質量
  - `profile.ts` Motion Magic 梯形軌跡；`controller/slot0.ts` Slot0 控制公式（含積分防飽和教學選項）
  - `physics/` 受控體（控制輸入 u 以電壓 [V] 表示，不是「電壓是力」）與 RK4 閉迴路模擬、達標標準 `spec.ts`、穩健性測試 `robustness.ts`、模型校正 `calibrate.ts`
  - `arm/` 手臂前饋 `feedforward.ts`（kG·cos θ、轉動慣量）、受控體 `plant.ts`（共用 physics 的 simulate，`gravityCosine`）、範例日誌 `sampleLog.ts`（ArmIO 欄位）
  - `flywheel/` 射球飛輪：前饋（kV、kA、轉動慣量；球的另一邊可以是固定導板或對面滾輪，見決策 120）、受控體與速度控制模擬（VelocityVoltage、連射掉速）、指標、球速與落點（拋體，不計空氣阻力；目標距離、高度、開口寬度，往下掉經過目標高度算落點）、邊移動邊射（球對地速度 = 發射速度 + 機器人速度，解轉速和底盤偏角，決策 124）、轉速上限 `wheelLimit`（決策 126）、參數修正意見 `moveFixes`（決策 127）、畫面的角度是砲台角度 `turretDeg`（正上方 0°、往目標倒變大，= 90° − 仰角，決策 131）、砲台位置（`height` 是轉軸高度、`barrel` 轉軸到出射點、`distanceFrom`／`pivotAhead` 目標距離從哪裡量；公式先用 `releasePlan` 換成從出射點算，決策 133）；沒有 kG
  - `flywheel/log.ts` 飛輪日誌欄位、單位、範例日誌（兩種轉速各射 4 發），`flywheel/diagnose.ts` 飛輪 2F 的資料檢查、推回參數、診斷（決策 169、170）
  - `deepLink.ts` 課程網站的深層連結（`?track=&scenario=&section=&from=course&ch=`），情境與 4F 單元 id 改了要通知課程那邊
  - `challenge.ts` 3F 挑戰模式出題與判斷；`twoPoint.ts` 兩點法量 kS、kG；`ratioSweep.ts` 1F 齒比掃描；`shareLink.ts` 分享機構資料的網址編碼；`paramDiff.ts` 參數組逐項比較
  - `log/` .wpilog 串流解析、寫入器、欄位對應與對齊
  - `analysis/` 步驟 0 資料檢查 `checks.ts`、切段 `segment.ts`、迴歸 `regression.ts`、診斷規則 `diagnose.ts`（決策 21–29）、SysId 比較 `sysid.ts`
  - `codegen/` Java 範本與 JSON 設定檔（**唯一做單位換算輸出的地方**；手臂在 `arm.ts`，GravityType = Arm_Cosine；飛輪在 `flywheel.ts`，rps；邊移動邊射的 `ShootOnTheMove.java` 是 `moveShotJava`，決策 129）、`zip.ts` 不壓縮的 ZIP 寫入器
- `src/storage/`：`local.ts` localStorage／sessionStorage 包一層；`usePersisted.ts` 是全站唯一存 localStorage 狀態的 hook，`parse` 一定要給（決策 150）；備份與還原 `app/BackupPanel.tsx`、`core/backup.ts`（決策 167）
- `src/schema/`：zod。`ParameterSet` 是電梯的參數格式，`armParameterSet.ts` 是手臂的（角度 rad，0 = 水平）
- `src/workers/`：`log.worker.ts`、`sim.worker.ts`，資料用 Transferable Float64Array 傳
- `src/pages/`：`guide/`（使用說明 `GuidePage.tsx`、內容 `guideContent.ts`，文字裡「」引用的介面名稱有測試檢查；各樓層頁的「怎麼用這一頁？」是 `src/components/HelpLink.tsx`，改介面名稱要一起改說明）、`home/`、`lessons/`（教學關卡獨立一頁 `LessonsPage.tsx`，電梯、手臂、射球飛輪共用 `components/LessonList.tsx`；關卡內容仍在各機構的 `lessons.tsx`／`armLessons.tsx`／`flywheelLessons.tsx`，決策 137）、`calculate/`（1F，教學關卡內容 `lessons.tsx`、齒比掃描與分享 `RatioSweep.tsx`、完整子系統打包 `subsystemExport.ts`：用 `?raw` 直接打包 robot-example，改範例常數名稱要一起改；v0.14.1 起沒接到畫面，見決策 93）、`tuning/`（2F，電梯、手臂共用：匯入流程 `TuningWorkspace.tsx`、診斷 `DiagnosisView.tsx`，各機構的 `TuningPage`／`DiagnosisPanel` 只給設定，決策 151）、`simulate/`（3F，親手調參數滑桿範圍 `tuneRange.ts`（元件 `src/components/TuneSliders.tsx`，電梯、手臂共用）、受控體開關 `plantKnobs.ts`、教學情境 `simScenarios.ts`、側視圖 `ElevatorView.tsx`、達標標準 `SpecEditor.tsx`、積分防飽和 `AntiWindupEditor.tsx`、照順序調 `TuningGuide.tsx`／`tuningSteps.ts`、挑戰、校正、穩健性測試各一個 Panel）、`arm/`（手臂線：`armStore.tsx` 狀態、`ArmCalcPage`／`armLessons.tsx` 1F、`armSubsystemExport.ts`（打包 robot-example 的 arm/，沒接到畫面）、`ArmTuningPage`／`ArmDiagnosisPanel`／`armLogScenarios.ts`／`armTuning.ts` 2F（`diagnose` 用 `mechanism: 'arm'`）、`ArmSimPage`／`armSim.ts`／`armScenarios.ts`／`ArmView.tsx` 3F、`ArmLearnPage`／`ArmUnit4`／`armAssessment.ts` 4F）、`flywheel/`（射球飛輪沒有總覽和使用說明；2F `FlywheelTuningPage.tsx`、4F `FlywheelLearnPage.tsx`（期末檢核 `flywheelAssessment.ts`、範例情境 `flywheelLogScenarios.ts`，決策 169–172），1F `FlywheelCalcPage.tsx`（進站選「彈道」時是算轉速和仰角 `FlywheelAim.tsx`，選「客製化」時是原本的計算頁；教學關卡內容 `flywheelLessons.tsx` 在 `lessons/` 那一頁顯示；選「邊移動邊射」時是 `FlywheelAim` 多填機器人速度）和 3F `FlywheelSimPage.tsx`（連射模擬；側視動畫 `FlywheelView.tsx`，邊移動邊射的俯視圖 `MoveView.tsx`，滑桿範圍與「試試看」在 `flywheelTune.ts`）；各頁共用的機構、射球、自訂參數在 `flywheelStore.ts`，表單在 `FlywheelForms.tsx`；目標距離量到 HUB 中心或前面 tag 是 `GoalDistanceField`，計算一律用到中心的距離，決策 134）、`learn/`（4F，單元一 `Unit1.tsx`、單元二 `Unit2.tsx`、單元三常見的坑 `Unit3.tsx`、單元四期末檢核 `Unit4.tsx`／`assessment.ts`、兩點法 `MeasureKsKg.tsx`、SysId 比較；程式片段 `snippets.ts` 摘自 robot-example，改範例要一起改）
- `src/main.tsx` 只決定語言，再動態 import `boot.tsx`（靜態 import 別的東西會讓 `t()` 在語言決定前執行）；各頁在 `App.tsx` 用 `page()` 分開下載（決策 165）；瀏覽記錄帶機構（決策 164）；3F 主圖和滑桿的排版是 `.sim-live`（決策 166）
- `src/components/`：Chart（uPlot，文字摘要 `chartSummary.ts`）、NumberField、Quiz、Exercise（填空練習）、ParamCard、Workflow（理論 → 鑑別 → 調參 → 驗證流程）、FlashValue（數值改變時閃一下）；`src/app/`：store（全站共用：`track`：電梯、手臂或射球飛輪，存在 sessionStorage、樓層、教學關卡；電梯的狀態在 `elevatorStore.tsx`（`useElevator()`），跟手臂 store 共用 `mechanismStore.ts` 的介面，決策 149；`simLog.ts` 是 3F 送模擬資料給 2F 的交接格式）、`Splash.tsx` 進站畫面（機器人照片輪播 `public/splash/`，決策 139）、`Doors.tsx`／`motion.ts` 進站的電梯門過場和按「開始」的爆光（決策 147、148）、`Chooser.tsx` 進站選機構（射球飛輪再選彈道、客製化或邊移動邊射）、Shell（井道導覽、換機構）、更新提示、`telemetry.ts`／`SiteFooter.tsx` 每頁最下面的「回報問題／給建議」和匿名使用統計（GoatCounter；純函式在 `core/telemetry.ts`，設定只改 `TELEMETRY`，後台說明 `docs/feedback-and-stats.md`，決策 159、160）
- `robot-example/`：機器人端 Java 範例（AdvantageKit + Phoenix 6，隊上 IO 架構）
- `prototype/v0.1.html`：舊的單檔原型，只當參考

## 規則

- 改完要自己審查 5 遍（讀一次 diff，再跑 5 輪：單元測試、型別檢查、lint、建置、瀏覽器測試），5 遍都沒問題就合併上線，不用等 CodeRabbit
- 內部一律 SI（m、m/s、kg、V；手臂角度 rad，0 = 水平、往上為正，畫面顯示度）。座標是**鼓輪線位移**；`controlTop` 只影響位置換算，不影響轉數制增益
- 前饋公式：`kG = (m_G·g − F_cb)·r/G · R/(n·kT)`、`kV = G/(r·Kv)`、`kA = m_A·r·R/(G·n·kT)`；`m_G = Σmᵢkᵢ`、`m_A = Σmᵢkᵢ²`
- 控制器照 Phoenix 6：前饋用**參考**速度與加速度，只有 P、D 用誤差；kS 正負號跟 v_ref
- kS、kI 預設 0（kS 可以在 1F 填量到的值）；參數缺值時要警告並用安全預設，**不可默默讀成 0**
- 最高速度、加速度要扣 kS；沒量 kS 時要標明是不含摩擦的理論上限
- 達標標準是教學用的，不可寫成 FRC 標準；模擬結果、診斷正確率要標明是模擬／合成資料
- 版本只以 package.json 為準，README「目前進度」要一起改（`test/version.test.ts` 會檢查）
- 網站不連線機器人、不寫馬達參數，急停一律用 Driver Station
- 數字顯示一律用 `core/format.ts` 的 `fixed()`，不要在頁面裡另寫 `toFixed` 的小函式（決策 152）
- 介面文字用繁體中文，語氣直接，對象是高中生隊員；每段畫面文字都要用 `t('中文', 'English')` 附英文（使用說明英文版在 `guide/guideContentEn.ts`，畫面的按鈕名稱改了要一起改）。函式裡有叫 `t` 的區域變數（時間）要改名，不然會蓋掉 `t()`
- 瀏覽器測試用 `locale: 'zh-TW'` 看中文版；英文版設 `localStorage['elevator-tuner:lang'] = '"en"'`
- 顏色只用 `src/app/theme.css` 的 CSS 變數，深淺色都要能看
- 動畫只用 CSS（`theme.css` 最後的動畫段落），要有用途；`prefers-reduced-motion: reduce` 時全部關掉（決策 103–106）
- 不用 SharedArrayBuffer（GitHub Pages 無法設 COOP/COEP）
- 用瀏覽器測試建置結果時，Service Worker 會快取舊版：換新的瀏覽器設定檔或清掉 SW
- 改了 codegen 範本要執行 `UPDATE_ROBOT_EXAMPLE=1 npm test` 重新產生 `robot-example/` 的參數檔
