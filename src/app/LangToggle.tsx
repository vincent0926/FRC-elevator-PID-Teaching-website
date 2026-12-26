import { getLang } from '../core/lang'
import { switchLang } from './langInit'

/** 右上角的中/EN 切換：目前的語言是粗體，按另一個就換；手機樓層內嵌在頂部工具列 */
export function LangToggle({ className }: { className?: string } = {}) {
  const lang = getLang()
  return (
    <nav className={className ? `lang-toggle ${className}` : 'lang-toggle'} aria-label="Language / 語言">
      <button type="button" aria-pressed={lang === 'zh'} lang="zh-Hant" onClick={() => lang !== 'zh' && switchLang('zh')}>
        中
      </button>
      <button type="button" aria-pressed={lang === 'en'} lang="en" onClick={() => lang !== 'en' && switchLang('en')}>
        EN
      </button>
    </nav>
  )
}
