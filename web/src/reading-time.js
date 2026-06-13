const DEFAULT_CPM = 400
const CPM_KEY = 'yantai-cpm'
const MIN_CPM = 150
const MAX_CPM = 1500

export function estimateMinutes(charsRemaining, cpm) {
  const rate = cpm > 0 ? cpm : DEFAULT_CPM
  return Math.max(1, Math.round(charsRemaining / rate))
}

export function updateCpm(prevCpm, chars, seconds) {
  if (!(seconds >= 10) || !(chars >= 20)) return prevCpm
  const sample = (chars / seconds) * 60
  const next = prevCpm * 0.7 + sample * 0.3
  return Math.max(MIN_CPM, Math.min(MAX_CPM, next))
}

export function loadCpm() {
  const v = Number(localStorage.getItem(CPM_KEY))
  return v >= MIN_CPM && v <= MAX_CPM ? v : DEFAULT_CPM
}

export function saveCpm(v) {
  if (v >= MIN_CPM && v <= MAX_CPM) localStorage.setItem(CPM_KEY, String(v))
}
