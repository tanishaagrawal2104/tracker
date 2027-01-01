import { addDays, isScheduled, todayKey } from './date'

export function reconciliation(habits, logs) {
  const today = todayKey()
  const nextLogs = [...logs]
  const existing = new Set(logs.map((log) => `${log.habit_id}:${log.log_date}`))

  for (const habit of habits.filter((item) => !item.is_archived)) {
    const created = (habit.created_at || '').slice(0, 10)
    let cursor = created || today
    while (cursor <= today) {
      if (cursor < today && isScheduled(habit, cursor) && !existing.has(`${habit.id}:${cursor}`)) {
        nextLogs.push({
          id: `local-${habit.id}-${cursor}`,
          habit_id: habit.id,
          log_date: cursor,
          status: 'missed',
          completed_at: null,
          created_at: `${cursor}T00:00:00`,
          updated_at: `${cursor}T00:00:00`,
        })
        existing.add(`${habit.id}:${cursor}`)
      }
      cursor = addDays(cursor, 1)
    }
  }
  return nextLogs
}

export function habitStreak(habitId, habits, logs) {
  const habit = habits.find((item) => item.id === habitId)
  if (!habit) return { current: 0, longest: 0 }

  const completed = new Set(
    logs.filter((log) => log.habit_id === habitId && log.status === 'completed').map((log) => log.log_date),
  )
  const missed = new Set(
    logs.filter((log) => log.habit_id === habitId && log.status === 'missed').map((log) => log.log_date),
  )
  const today = todayKey()
  const start = (habit.created_at || '').slice(0, 10) || today
  let longest = 0
  let run = 0
  let cursor = start

  while (cursor <= today) {
    if (isScheduled(habit, cursor)) {
      if (completed.has(cursor)) {
        run += 1
        longest = Math.max(longest, run)
      } else if (missed.has(cursor)) {
        run = 0
      }
    }
    cursor = addDays(cursor, 1)
  }

  run = 0
  cursor = today
  const earliest = start
  while (cursor >= earliest) {
    if (isScheduled(habit, cursor)) {
      if (completed.has(cursor)) run += 1
      else if (missed.has(cursor)) break
      else if (cursor === today) {
        // Pending today does not break the streak.
      } else break
    }
    cursor = addDays(cursor, -1)
  }
  return { current: run, longest }
}

export function overallStreak(habits, logs) {
  const active = habits.filter((habit) => !habit.is_archived)
  const today = todayKey()
  const start = active.reduce(
    (earliest, habit) => (!earliest || (habit.created_at || '').slice(0, 10) < earliest ? (habit.created_at || '').slice(0, 10) : earliest),
    '',
  ) || today

  let longest = 0
  let run = 0
  let cursor = start
  while (cursor <= today) {
    const scheduled = active.filter((habit) => isScheduled(habit, cursor))
    if (scheduled.length) {
      const allCompleted = scheduled.every((habit) =>
        logs.some((log) => log.habit_id === habit.id && log.log_date === cursor && log.status === 'completed'),
      )
      if (allCompleted) {
        run += 1
        longest = Math.max(longest, run)
      } else {
        const allResolved = scheduled.every((habit) =>
          logs.some((log) => log.habit_id === habit.id && log.log_date === cursor && ['completed', 'missed'].includes(log.status)),
        )
        if (allResolved && cursor < today) run = 0
        else if (cursor < today) run = 0
      }
    }
    cursor = addDays(cursor, 1)
  }

  run = 0
  cursor = today
  while (cursor >= start) {
    const scheduled = active.filter((habit) => isScheduled(habit, cursor))
    if (scheduled.length) {
      const allCompleted = scheduled.every((habit) =>
        logs.some((log) => log.habit_id === habit.id && log.log_date === cursor && log.status === 'completed'),
      )
      if (allCompleted) run += 1
      else if (cursor < today) break
    }
    cursor = addDays(cursor, -1)
  }
  return { current: run, longest }
}
