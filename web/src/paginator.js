// ===== 纯计算（可单测）=====
export function pageCount(scrollWidth, pageWidth, gap) {
  if (!(pageWidth > 0)) return 1
  const stride = pageWidth + gap
  return Math.max(1, Math.round((scrollWidth + gap) / stride))
}

export function pageForOffset(offsetLeft, pageWidth, gap) {
  if (!(pageWidth > 0)) return 0
  return Math.max(0, Math.round(offsetLeft / (pageWidth + gap)))
}

// anchors: [{fraction, page}] 按 fraction 升序；返回 fraction ≤ 目标的最后一个 page
export function nearestPageForFraction(anchors, fraction) {
  let page = 0
  for (const a of anchors) {
    if (a.fraction <= fraction + 1e-9) page = a.page
    else break
  }
  return page
}

// ===== DOM 工厂 =====
// contentEl 是多栏容器；trackEl 包住它做 translateX；viewportEl 固定尺寸 overflow:hidden
export function createPager(contentEl, viewportEl, trackEl, { sideMargin = 24 } = {}) {
  let pageWidth = 0   // 列宽
  let gap = 0         // = 2*sideMargin
  let count = 1
  let current = 0
  let anchors = []

  function paginate() {
    const vw = viewportEl.clientWidth
    const vh = viewportEl.clientHeight
    gap = sideMargin * 2
    pageWidth = Math.max(1, vw - gap) // 列宽；stride = pageWidth + gap = vw
    Object.assign(contentEl.style, {
      boxSizing: 'border-box',
      columnWidth: `${pageWidth}px`,
      columnGap: `${gap}px`,
      columnFill: 'auto',
      height: `${vh}px`,
      width: 'auto',
      padding: `${sideMargin}px ${sideMargin}px`,
    })
    count = pageCount(contentEl.scrollWidth, pageWidth, gap)
    const total = (contentEl.textContent || '').length || 1
    let acc = 0
    anchors = []
    for (const el of contentEl.children) {
      anchors.push({ fraction: acc / total, page: pageForOffset(el.offsetLeft, pageWidth, gap) })
      acc += (el.textContent || '').length
    }
    if (!anchors.length) anchors = [{ fraction: 0, page: 0 }]
    current = Math.min(current, count - 1)
  }

  function goTo(page, animate) {
    const p = Math.max(0, Math.min(count - 1, page))
    if (!animate) {
      trackEl.style.transition = 'none'
      trackEl.style.transform = `translateX(${-p * (pageWidth + gap)}px)`
      void trackEl.offsetWidth // 强制回流
      trackEl.style.transition = ''
    } else {
      trackEl.style.transform = `translateX(${-p * (pageWidth + gap)}px)`
    }
    current = p
    return p
  }

  function pageToFraction(page) {
    let frac = 0
    for (const a of anchors) {
      if (a.page <= page) frac = a.fraction
      else break
    }
    return frac
  }

  function fractionToPage(fraction) {
    return nearestPageForFraction(anchors, fraction)
  }

  function destroy() {
    for (const k of ['boxSizing', 'columnWidth', 'columnGap', 'columnFill', 'height', 'width', 'padding']) {
      contentEl.style[k] = ''
    }
    trackEl.style.transform = ''
    trackEl.style.transition = ''
  }

  return {
    paginate,
    goTo,
    pageToFraction,
    fractionToPage,
    destroy,
    get pageCount() { return count },
    get currentPage() { return current },
    get pageWidth() { return pageWidth },
    get gap() { return gap },
  }
}
