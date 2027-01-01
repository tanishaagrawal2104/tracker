export const TZ = 'Asia/Kolkata'

export function todayKey() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date()).replace(/\//g, '-')
}

export function toDateKey(date) {
  if (typeof date === 'string') return date.slice(0, 10)
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date).replace(/\//g, '-')
}

export function fromDateKey(key) {
  const [year, month, day] = key.split('-').map(Number)
  return new Date(year, month - 1, day)
}

export function addDays(key, amount) {
  const date = fromDateKey(key)
  date.setDate(date.getDate() + amount)
  return toDateKey(date)
}

export function weekdayIndex(key) {
  return fromDateKey(key).getDay()
}

export function isScheduled(habit, key) {
  const days = habit.schedule_days || [0, 1, 2, 3, 4, 5, 6]
  return days.includes(weekdayIndex(key))
}

export function monthKey(key) {
  return key.slice(0, 7)
}

export function formatDate(key, options = {}) {
  return fromDateKey(key).toLocaleDateString('en-IN', options)
}

export function daysBetween(startKey, endKey) {
  const start = fromDateKey(startKey)
  const end = fromDateKey(endKey)
  return Math.round((end - start) / 86400000)
}
