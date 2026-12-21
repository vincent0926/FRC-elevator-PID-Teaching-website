import './app/langInit'

/**
 * 語言一定要先決定：其他模組在載入時就會呼叫 t()。
 * 程式分成好幾個檔案之後，共用檔案會比這個檔案的內容先執行，所以其他東西改用動態 import，順序才有保證（決策 165）。
 */
// 網站更新後，舊分頁要抓的檔案可能已經不在了：重新載入一次拿新版（一分鐘內只試一次，避免一直重整）
window.addEventListener('vite:preloadError', (e) => {
  const KEY = 'elevator-tuner:chunk-reload'
  try {
    if (!navigator.onLine || Date.now() - Number(sessionStorage.getItem(KEY) ?? 0) < 60_000) return
    sessionStorage.setItem(KEY, String(Date.now()))
  } catch {
    return
  }
  e.preventDefault()
  location.reload()
})

void import('./boot.tsx')
