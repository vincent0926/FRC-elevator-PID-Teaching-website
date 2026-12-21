import { t } from './lang'

/**
 * 備份檔：把瀏覽器裡存的機構資料、參數、學習進度整包存成一個 JSON，換電腦或清瀏覽器前用（決策 167）。
 * 這裡只檢查檔案外形；每一項內容在讀進頁面時由 usePersisted 的 parse 檢查，壞掉的項目會用預設值。
 */
const APP = 'elevator-tuner-backup'
export const BACKUP_FORMAT = 1
/** 不跟著備份走的個人設定：語言，和有沒有關掉使用統計（不能因為匯入別人的檔案就被打開） */
export const BACKUP_SKIP = ['lang', 'stats-off']

const KEY = /^[A-Za-z0-9:_-]{1,60}$/

export function buildBackup(items: Record<string, unknown>, version: string, now: Date): string {
  const data = Object.fromEntries(Object.entries(items).filter(([k]) => KEY.test(k) && !BACKUP_SKIP.includes(k)))
  return JSON.stringify({ app: APP, format: BACKUP_FORMAT, version, createdAt: now.toISOString(), data }, null, 2)
}

export type BackupResult = { ok: true; data: Record<string, unknown>; createdAt: string | null } | { ok: false; error: string }

export function parseBackup(text: string): BackupResult {
  const bad = (error: string): BackupResult => ({ ok: false, error })
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return bad(t('這個檔案不是 JSON，打不開', 'This file isn’t valid JSON'))
  }
  const f = raw as { app?: unknown; format?: unknown; createdAt?: unknown; data?: unknown } | null
  if (!f || typeof f !== 'object' || f.app !== APP) return bad(t('這不是這個網站的備份檔', 'This isn’t a backup from this site'))
  if (f.format !== BACKUP_FORMAT) return bad(t('備份檔的格式比網站新，先更新網站再試', 'The backup format is newer than this site; update the site and try again'))
  if (!f.data || typeof f.data !== 'object' || Array.isArray(f.data)) return bad(t('備份檔裡沒有資料', 'The backup has no data'))
  const data = Object.fromEntries(Object.entries(f.data).filter(([k]) => KEY.test(k) && !BACKUP_SKIP.includes(k)))
  if (!Object.keys(data).length) return bad(t('備份檔裡沒有資料', 'The backup has no data'))
  const created = typeof f.createdAt === 'string' && !Number.isNaN(Date.parse(f.createdAt)) ? f.createdAt : null
  return { ok: true, data, createdAt: created }
}
