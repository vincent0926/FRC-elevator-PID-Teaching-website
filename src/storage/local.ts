/**
 * localStorage 包一層：私密視窗、被封鎖時不讓頁面壞掉。
 * 只放偏好與小狀態；參數歷程放 IndexedDB（db.ts）。
 */

const PREFIX = 'elevator-tuner:'

export function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key)
    return raw === null ? fallback : (JSON.parse(raw) as T)
  } catch {
    return fallback
  }
}

/** 回傳有沒有存成功（私密視窗、空間滿了會失敗）；失敗不影響使用，只是重新整理後會回到上次存的值 */
export function saveJson(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

/** sessionStorage：這個分頁關掉就忘記（機構選擇用：每次進站都要選，重新整理不用重選） */
export function loadSession(key: string): string | null {
  try {
    return sessionStorage.getItem(PREFIX + key)
  } catch {
    return null
  }
}

export function saveSession(key: string, value: string | null): void {
  try {
    if (value === null) sessionStorage.removeItem(PREFIX + key)
    else sessionStorage.setItem(PREFIX + key, value)
  } catch {
    // 儲存失敗不影響使用
  }
}

/** 這個網站存在瀏覽器裡的所有東西（備份用）；讀不懂的項目略過 */
export function dumpAll(): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (!k?.startsWith(PREFIX)) continue
      try {
        out[k.slice(PREFIX.length)] = JSON.parse(localStorage.getItem(k)!)
      } catch {
        // 壞掉的項目不備份
      }
    }
  } catch {
    // 瀏覽器不給讀：當成沒有資料
  }
  return out
}

/** 用備份蓋掉同名的項目。中途失敗（空間滿了）就全部改回原本的，不會只還原一半 */
export function restoreAll(data: Record<string, unknown>): boolean {
  const before = dumpAll()
  for (const [k, v] of Object.entries(data)) {
    if (saveJson(k, v)) continue
    for (const key of Object.keys(data)) {
      if (key in before) saveJson(key, before[key])
      else removeItem(key)
    }
    return false
  }
  return true
}

function removeItem(key: string): void {
  try {
    localStorage.removeItem(PREFIX + key)
  } catch {
    // 刪不掉就算了
  }
}
