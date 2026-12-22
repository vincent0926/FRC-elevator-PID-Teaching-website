import { t } from '../core/lang'
import type { PageId, Track } from './store'

/** 射球飛輪有的樓層（沒有總覽和使用說明）；停在其他樓層就顯示 1F */
export const FLYWHEEL_PAGES: PageId[] = ['learn', 'sim', 'tune', 'calc', 'lessons']
export const visiblePage = (track: Track | null, page: PageId): PageId => (track === 'flywheel' && !FLYWHEEL_PAGES.includes(page) ? 'calc' : page)

/** 分頁標題：同時開好幾個分頁、看瀏覽記錄時分得出是哪個機構的哪一層 */
export function pageTitle(track: Track | null, page: PageId): string {
  const site = t('機構調參工作站｜FRC 9427', 'Mechanism Tuning Station | FRC 9427')
  if (!track) return site
  const tracks: Record<Track, string> = { elevator: t('電梯', 'Elevator'), arm: t('手臂', 'Arm'), flywheel: t('射球飛輪', 'Flywheel shooter') }
  const pages: Record<PageId, string> = {
    home: t('總覽', 'Overview'),
    calc: t('計算參數', 'Calculate gains'),
    tune: t('調參建議', 'Tuning advice'),
    sim: t('模擬', 'Simulate'),
    learn: t('實機資料教學', 'Real-robot lessons'),
    lessons: t('教學關卡', 'Lessons'),
    guide: t('使用說明', 'Guide'),
  }
  return `${tracks[track]}・${pages[page]}｜${site}`
}
