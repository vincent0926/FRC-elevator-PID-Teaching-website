import { useEffect, type RefObject } from 'react'

const SCROLLERS = 'pre, .formula, .scroll-x'

/**
 * 內容比畫面寬、要左右捲的程式碼、公式、表格，加上 tabindex 讓鍵盤也捲得到（Safari 不會自動給）；
 * 放得下的不加，不然按 Tab 會多停很多次。
 */
export function useScrollFocus(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = root.current
    if (!el) return
    let frame = 0
    const update = () => {
      frame = 0
      const boxes = [...el.querySelectorAll<HTMLElement>(SCROLLERS)]
      // 先全部量完再改，不要一邊量一邊改
      const wide = boxes.map((b) => b.scrollWidth > b.clientWidth + 1)
      boxes.forEach((b, i) => {
        if (wide[i] !== b.hasAttribute('tabindex')) {
          if (wide[i]) b.tabIndex = 0
          else b.removeAttribute('tabindex')
        }
      })
    }
    const later = () => {
      frame ||= requestAnimationFrame(update)
    }
    const mo = new MutationObserver(later)
    mo.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] })
    const ro = new ResizeObserver(later)
    ro.observe(el)
    return () => {
      mo.disconnect()
      ro.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [root])
}
