import { lazy, Suspense, useEffect, useState, type ComponentType } from 'react'
import { Chooser } from './app/Chooser'
import { Splash } from './app/Splash'
import { Doors } from './app/Doors'
import { UpdateBanner } from './app/UpdateBanner'
import { loadSession, saveSession } from './storage/local'
import { Shell } from './app/Shell'
import { useStore } from './app/store'
import { countView } from './app/telemetry'
import { pageTitle, visiblePage } from './app/pageTitle'
import { t } from './core/lang'

/**
 * 每一頁分開下載（決策 165）：進站畫面不用等整個網站載完。第一個畫面出來、瀏覽器有空之後把其他頁先抓好，
 * 換樓層就不用等；離線時由 Service Worker 的快取提供。
 */
const loaders: (() => Promise<unknown>)[] = []
function page(load: () => Promise<ComponentType>) {
  loaders.push(load)
  return lazy(() => load().then((c) => ({ default: c })))
}

const HomePage = page(() => import('./pages/home/HomePage').then((m) => m.HomePage))
const CalcPage = page(() => import('./pages/calculate/CalcPage').then((m) => m.CalcPage))
const TuningPage = page(() => import('./pages/tuning/TuningPage').then((m) => m.TuningPage))
const SimPage = page(() => import('./pages/simulate/SimPage').then((m) => m.SimPage))
const LearnPage = page(() => import('./pages/learn/LearnPage').then((m) => m.LearnPage))
const ArmHomePage = page(() => import('./pages/arm/ArmHomePage').then((m) => m.ArmHomePage))
const ArmCalcPage = page(() => import('./pages/arm/ArmCalcPage').then((m) => m.ArmCalcPage))
const ArmSimPage = page(() => import('./pages/arm/ArmSimPage').then((m) => m.ArmSimPage))
const ArmTuningPage = page(() => import('./pages/arm/ArmTuningPage').then((m) => m.ArmTuningPage))
const ArmLearnPage = page(() => import('./pages/arm/ArmLearnPage').then((m) => m.ArmLearnPage))
const GuidePage = page(() => import('./pages/guide/GuidePage').then((m) => m.GuidePage))
const FlywheelSimPage = page(() => import('./pages/flywheel/FlywheelSimPage').then((m) => m.FlywheelSimPage))
const FlywheelCalcPage = page(() => import('./pages/flywheel/FlywheelCalcPage').then((m) => m.FlywheelCalcPage))
const FlywheelTuningPage = page(() => import('./pages/flywheel/FlywheelTuningPage').then((m) => m.FlywheelTuningPage))
const FlywheelLearnPage = page(() => import('./pages/flywheel/FlywheelLearnPage').then((m) => m.FlywheelLearnPage))
const ArmLessonsPage = page(() => import('./pages/lessons/LessonsPage').then((m) => m.ArmLessonsPage))
const ElevatorLessonsPage = page(() => import('./pages/lessons/LessonsPage').then((m) => m.ElevatorLessonsPage))
const FlywheelLessonsPage = page(() => import('./pages/lessons/LessonsPage').then((m) => m.FlywheelLessonsPage))

function usePreloadPages() {
  useEffect(() => {
    // 先讓目前這一頁載完再抓其他頁；抓不到（離線又沒快取）就算了，真的點進去時才顯示錯誤
    const id = window.setTimeout(() => loaders.forEach((l) => void l().catch(() => {})), 1500)
    return () => window.clearTimeout(id)
  }, [])
}

export default function App() {
  const { track, page } = useStore()
  usePreloadPages()
  // 從課程連結、分享連結直接進機構的人已經在網站裡了，之後按「換機構」不用再看進站畫面
  const [splash, setSplash] = useState(() => track === null && loadSession('splashSeen') !== '1')
  // 匿名使用統計：進站畫面、選機構、每個機構的每一層（射球飛輪沒有的樓層算 1F，跟畫面一樣）
  const viewPage = visiblePage(track, page)
  useEffect(() => {
    countView(track, track ? viewPage : splash ? 'splash' : 'chooser')
  }, [track, viewPage, splash])
  useEffect(() => {
    if (track) saveSession('splashSeen', '1')
  }, [track])
  useEffect(() => {
    document.title = pageTitle(track, viewPage)
  }, [track, viewPage])
  const [fromSplash, setFromSplash] = useState(false)
  // 剛從選機構進來才放電梯門滑開；重新整理、深層連結直接進樓層就不放（決策 147）
  const [prevTrack, setPrevTrack] = useState(track)
  const [entered, setEntered] = useState(false)
  if (prevTrack !== track) {
    setPrevTrack(track)
    setFromSplash(false)
    setEntered(prevTrack === null && track !== null)
  }
  return (
    <>
      <UpdateBanner hidden={!track} />
      {track ? (
        <>
          {entered && <Doors />}
          <Floors />
        </>
      ) : splash ? (
        <Splash
          onStart={() => {
            setSplash(false)
            setFromSplash(true)
          }}
        />
      ) : (
        <Chooser fromSplash={fromSplash} />
      )}
    </>
  )
}

function Floors() {
  return (
    <Shell>
      <Suspense
        fallback={
          <p className="muted" role="status">
            {t('載入中…', 'Loading…')}
          </p>
        }
      >
        <Floor />
      </Suspense>
    </Shell>
  )
}

function Floor() {
  const { page, track } = useStore()
  if (track === 'flywheel') {
    if (page === 'sim') return <FlywheelSimPage />
    if (page === 'tune') return <FlywheelTuningPage />
    if (page === 'learn') return <FlywheelLearnPage />
    if (page === 'lessons') return <FlywheelLessonsPage />
    // 沒有總覽和使用說明：停在那裡（例如深層連結）就顯示 1F
    return <FlywheelCalcPage />
  }
  if (page === 'guide') return <GuidePage />
  if (track === 'arm') {
    if (page === 'calc') return <ArmCalcPage />
    if (page === 'lessons') return <ArmLessonsPage />
    if (page === 'tune') return <ArmTuningPage />
    if (page === 'sim') return <ArmSimPage />
    if (page === 'learn') return <ArmLearnPage />
    return <ArmHomePage />
  }
  if (page === 'calc') return <CalcPage />
  if (page === 'lessons') return <ElevatorLessonsPage />
  if (page === 'tune') return <TuningPage />
  if (page === 'sim') return <SimPage />
  if (page === 'learn') return <LearnPage />
  return <HomePage />
}
