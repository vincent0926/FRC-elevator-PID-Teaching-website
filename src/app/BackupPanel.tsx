import { useRef, useState } from 'react'
import { buildBackup, parseBackup } from '../core/backup'
import { t } from '../core/lang'
import { dumpAll, restoreAll } from '../storage/local'
import { downloadText } from './download'

/** 每一頁最下面的「備份我的資料」：資料只存在這台電腦的瀏覽器，換電腦或清瀏覽器就沒了（決策 167） */
export function BackupPanel() {
  const file = useRef<HTMLInputElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState<{ data: Record<string, unknown>; name: string; createdAt: string | null } | null>(null)

  const pick = async (f: File) => {
    setError(null)
    setPending(null)
    if (f.size > 5_000_000) return setError(t('檔案太大，不像這個網站的備份檔', 'The file is too big to be a backup from this site'))
    try {
      const r = parseBackup(await f.text())
      if (r.ok) setPending({ data: r.data, name: f.name, createdAt: r.createdAt })
      else setError(r.error)
    } catch {
      setError(t('檔案讀不到，再選一次', 'Couldn’t read the file; pick it again'))
    }
  }

  return (
    <details className="site-foot-stats">
      <summary>{t('備份我的資料', 'Back up my data')}</summary>
      <p>
        {t(
          '機構資料、參數和學習進度只存在這台裝置的瀏覽器。換電腦或清除瀏覽器資料前，先下載備份檔，再到新的電腦還原。',
          'Mechanism data, gains and learning progress live only in this device’s browser. Before switching computers or clearing browser data, download a backup and restore it on the new one.',
        )}
      </p>
      <div className="row">
        <button type="button" className="btn small" onClick={() => downloadText(`tuner-backup-${new Date().toISOString().slice(0, 10)}.json`, buildBackup(dumpAll(), __APP_VERSION__, new Date()), 'application/json')}>
          {t('下載備份檔', 'Download backup')}
        </button>
        <button type="button" className="btn small" onClick={() => file.current?.click()}>
          {t('從備份檔還原', 'Restore from backup')}
        </button>
        <input
          ref={file}
          type="file"
          accept=".json,application/json"
          hidden
          aria-label={t('備份檔', 'Backup file')}
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void pick(f)
          }}
        />
      </div>
      {error && (
        <p className="fail" role="alert">
          {error}
        </p>
      )}
      {pending && (
        <div className="note" role="alert" style={{ marginTop: 10 }}>
          {t(
            `要用「${pending.name}」${pending.createdAt ? `（${new Date(pending.createdAt).toLocaleString('zh-TW')}）` : ''}蓋掉這台裝置現在的資料嗎？蓋掉後不能復原。`,
            `Replace the data on this device with “${pending.name}”${pending.createdAt ? ` (${new Date(pending.createdAt).toLocaleString('en-US')})` : ''}? This can’t be undone.`,
          )}
          <div className="row" style={{ marginTop: 8 }}>
            <button
              type="button"
              className="btn small"
              onClick={() => {
                if (restoreAll(pending.data)) location.reload()
                else {
                  setPending(null)
                  setError(t('瀏覽器存不下（空間滿了或私密視窗），資料沒有改', 'The browser couldn’t save it (storage full or private window); nothing was changed'))
                }
              }}
            >
              {t('蓋掉並還原', 'Replace and restore')}
            </button>
            <button type="button" className="btn small" onClick={() => setPending(null)}>
              {t('取消', 'Cancel')}
            </button>
          </div>
        </div>
      )}
    </details>
  )
}
