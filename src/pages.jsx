import { useEffect, useMemo, useRef, useState } from 'react'
import { Bell, ChevronLeft, ChevronRight, LockKeyhole, Moon, Sun, Check, X } from 'lucide-react'
import { BarChart, Bar, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { addDays, formatDate, fromDateKey, isScheduled, monthKey, todayKey, weekdayIndex } from './lib/date'
import { habitStreak } from './lib/habits'
import { isSupabaseConfigured } from './lib/supabase'

export function EmptyState({ title, text }) {
  return <div className="empty-state"><div className="empty-mark" /><h3>{title}</h3><p>{text}</p></div>
}

export function MiniCalendar({ data }) {
  const today = todayKey()
  const date = fromDateKey(today)
  const year = date.getFullYear()
  const month = date.getMonth()
  const first = new Date(year, month, 1).getDay()
  const days = new Date(year, month + 1, 0).getDate()
  const cells = []
  for (let i = 0; i < first; i++) cells.push(null)
  for (let d = 1; d <= days; d++) cells.push(d)
  return <section className="card mini-calendar"><div className="card-heading"><div><p className="eyebrow">Calendar</p><h2>{date.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</h2></div></div><div className="calendar-mini-grid">{['S','M','T','W','T','F','S'].map((d,i) => <b key={i}>{d}</b>)}{cells.map((d,i) => d ? <span key={i} className={d === date.getDate() ? 'today' : ''}>{d}</span> : <span key={i} />)}</div></section>
}

export function WeeklySummary({ data }) {
  const today = todayKey()
  const values = []
  for (let i = 6; i >= 0; i--) {
    const key = addDays(today, -i)
    const active = data.habits.filter((habit) => !habit.is_archived && isScheduled(habit, key))
    const done = active.filter((habit) => data.logs.some((log) => log.habit_id === habit.id && log.log_date === key && log.status === 'completed')).length
    values.push({ day: formatDate(key, { weekday: 'narrow' }), percent: active.length ? Math.round(done / active.length * 100) : 0 })
  }
  return <div className="week-bars">{values.map((item) => <div key={item.day}><span style={{ height: `${Math.max(item.percent, 8)}%` }} /><small>{item.day}</small></div>)}</div>
}

export function CalendarPage({ data, setData, call }) {
  const [cursor, setCursor] = useState(todayKey().slice(0, 7))
  const [selected, setSelected] = useState(todayKey())
  const [year, month] = cursor.split('-').map(Number)
  const first = new Date(year, month - 1, 1).getDay()
  const count = new Date(year, month, 0).getDate()
  const cells = [...Array(first).fill(null), ...Array.from({ length: count }, (_, i) => i + 1)]

  function move(amount) {
    const date = new Date(year, month - 1 + amount, 1)
    setCursor(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`)
  }

  function dayData(day) {
    const key = `${cursor}-${String(day).padStart(2, '0')}`
    const scheduled = data.habits.filter((habit) => !habit.is_archived && isScheduled(habit, key))
    const completed = scheduled.filter((habit) => data.logs.some((log) => log.habit_id === habit.id && log.log_date === key && log.status === 'completed')).length
    return { key, scheduled, completed, percent: scheduled.length ? Math.round(completed / scheduled.length * 100) : 0 }
  }

  async function toggle(habit) {
    const existing = data.logs.find((log) => log.habit_id === habit.id && log.log_date === selected)
    const status = existing?.status === 'completed' ? 'pending' : 'completed'
    const log = { id: existing?.id || `local-${habit.id}-${selected}`, habit_id: habit.id, log_date: selected, status, completed_at: status === 'completed' ? new Date().toISOString() : null, created_at: existing?.created_at || new Date().toISOString(), updated_at: new Date().toISOString() }
    const next = { ...data, logs: [...data.logs.filter((item) => !(item.habit_id === habit.id && item.log_date === selected)), log] }
    setData(next)
    try { await call('save-log', { log }) } catch {}
  }

  const selectedData = dayData(Number(selected.slice(-2)))
  return (
    <div className="page">
      <div className="page-heading"><div><p className="eyebrow">History</p><h1>Calendar</h1></div></div>
      <div className="calendar-layout">
        <section className="card month-card">
          <div className="month-heading"><button className="icon-button" onClick={() => move(-1)}><ChevronLeft size={18} /></button><h2>{new Date(year, month - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</h2><button className="icon-button" onClick={() => move(1)}><ChevronRight size={18} /></button></div>
          <div className="calendar-grid"><div className="weekdays">{['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map((d) => <b key={d}>{d}</b>)}</div><div className="month-grid">{cells.map((day,i) => day ? (() => { const info = dayData(day); const hasMissed = info.scheduled.some((habit) => data.logs.some((log) => log.habit_id === habit.id && log.log_date === info.key && log.status === 'missed')); return <button key={i} className={`day-cell ${selected === info.key ? 'selected' : ''} ${info.percent === 100 && info.scheduled.length ? 'complete' : info.percent > 0 ? 'partial' : hasMissed ? 'missed' : ''}`} onClick={() => setSelected(info.key)}><span>{day}</span>{info.scheduled.length > 0 && <small>{info.percent}%</small>}</button> })() : <span key={i} />)}</div></div>
        </section>
        <section className="card day-detail">
          <div className="card-heading"><div><p className="eyebrow">Selected day</p><h2>{formatDate(selected, { month: 'long', day: 'numeric' })}</h2></div></div>
          {selectedData.scheduled.map((habit) => {
            const log = data.logs.find((item) => item.habit_id === habit.id && item.log_date === selected)
            return <button className={`habit-row ${log?.status === 'completed' ? 'completed' : ''}`} key={habit.id} onClick={() => toggle(habit)}><span className="habit-check">{log?.status === 'completed' && <Check size={16} />}</span><span className="habit-row-copy"><strong>{habit.name}</strong><small>{log?.status || 'pending'}</small></span></button>
          })}
          {!selectedData.scheduled.length && <EmptyState title="Nothing scheduled" text="No habits were planned for this date." />}
        </section>
      </div>
      <ConsistencyHeatmap data={data} />
    </div>
  )
}

export function ConsistencyHeatmap({ data }) {
  const today = todayKey()
  const values = []
  for (let i = 104; i >= 0; i--) {
    const key = addDays(today, -i)
    const scheduled = data.habits.filter((habit) => !habit.is_archived && isScheduled(habit, key))
    const completed = scheduled.filter((habit) => data.logs.some((log) => log.habit_id === habit.id && log.log_date === key && log.status === 'completed')).length
    values.push({ key, level: !scheduled.length ? 0 : completed === scheduled.length ? 4 : completed / scheduled.length > 0.5 ? 3 : completed > 0 ? 2 : 1 })
  }
  return <section className="card heatmap-card"><div className="card-heading"><div><p className="eyebrow">Consistency</p><h2>Last 15 weeks</h2></div></div><div className="heatmap">{values.map((item) => <span key={item.key} className={`heat level-${item.level}`} title={`${item.key}: level ${item.level}`} />)}</div></section>
}

export function AnalyticsPage({ data }) {
  const [range, setRange] = useState('month')
  const [habitId, setHabitId] = useState('all')
  const today = todayKey()
  const days = range === 'week' ? 7 : range === 'year' ? 365 : 30
  const trend = []
  for (let i = days - 1; i >= 0; i--) {
    const key = addDays(today, -i)
    const scheduled = data.habits.filter((habit) => !habit.is_archived && (habitId === 'all' || habit.id === habitId) && isScheduled(habit, key))
    const completed = scheduled.filter((habit) => data.logs.some((log) => log.habit_id === habit.id && log.log_date === key && log.status === 'completed')).length
    trend.push({ date: formatDate(key, { month: 'short', day: 'numeric' }), percent: scheduled.length ? Math.round(completed / scheduled.length * 100) : 0 })
  }
  const weekly = []
  for (let i = 7; i >= 0; i--) {
    const start = addDays(today, -i * 7)
    let scheduled = 0, completed = 0
    for (let d = 0; d < 7; d++) {
      const key = addDays(start, d)
      const list = data.habits.filter((habit) => !habit.is_archived && (habitId === 'all' || habit.id === habitId) && isScheduled(habit, key))
      scheduled += list.length
      completed += list.filter((habit) => data.logs.some((log) => log.habit_id === habit.id && log.log_date === key && log.status === 'completed')).length
    }
    weekly.push({ week: i === 0 ? 'Now' : `${i}w`, percent: scheduled ? Math.round(completed / scheduled * 100) : 0 })
  }
  const habitPerformance = data.habits.filter((habit) => !habit.is_archived).map((habit) => {
    const logs = data.logs.filter((log) => log.habit_id === habit.id)
    const scheduled = logs.filter((log) => isScheduled(habit, log.log_date)).length
    const done = logs.filter((log) => log.status === 'completed').length
    return { name: habit.name.length > 12 ? `${habit.name.slice(0,12)}…` : habit.name, percent: scheduled ? Math.round(done / scheduled * 100) : 0 }
  })
  const chartProps = { width: '100%', height: 260 }

  return (
    <div className="page">
      <div className="page-heading"><div><p className="eyebrow">Insights</p><h1>Analytics</h1></div><div className="analytics-controls"><select value={range} onChange={(e) => setRange(e.target.value)}><option value="week">Last 7 days</option><option value="month">Last 30 days</option><option value="year">Last year</option></select><select value={habitId} onChange={(e) => setHabitId(e.target.value)}><option value="all">All habits</option>{data.habits.filter((h) => !h.is_archived).map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select></div></div>
      <div className="analytics-grid">
        <section className="card chart-card wide"><div className="card-heading"><div><p className="eyebrow">Daily trend</p><h2>Completion</h2></div></div>{trend.length ? <ResponsiveContainer {...chartProps}><LineChart data={trend} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e8e4da" /><XAxis dataKey="date" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={24} /><YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} domain={[0,100]} /><Tooltip /><Line type="monotone" dataKey="percent" stroke="#7a8063" strokeWidth={2.5} dot={false} /></LineChart></ResponsiveContainer> : <EmptyState title="No data" text="Complete a habit to see trends." />}</section>
        <section className="card chart-card"><div className="card-heading"><div><p className="eyebrow">Weekly</p><h2>Performance</h2></div></div><ResponsiveContainer {...chartProps}><BarChart data={weekly} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e8e4da" /><XAxis dataKey="week" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} /><YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} domain={[0,100]} /><Tooltip /><Bar dataKey="percent" fill="#9da38a" radius={[5,5,0,0]} /></BarChart></ResponsiveContainer></section>
        <section className="card chart-card"><div className="card-heading"><div><p className="eyebrow">Habit-wise</p><h2>Performance</h2></div></div>{habitPerformance.length ? <ResponsiveContainer {...chartProps}><BarChart data={habitPerformance} layout="vertical" margin={{ top: 8, right: 8, left: 8, bottom: 0 }}><CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e8e4da" /><XAxis type="number" domain={[0,100]} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} /><YAxis type="category" dataKey="name" width={75} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} /><Tooltip /><Bar dataKey="percent" fill="#b9b09f" radius={[0,5,5,0]} /></BarChart></ResponsiveContainer> : <EmptyState title="No habits" text="Habit performance will appear here." />}</section>
        <section className="card streak-card"><div className="card-heading"><div><p className="eyebrow">Streaks</p><h2>Statistics</h2></div></div>{data.habits.filter((h) => !h.is_archived).length ? data.habits.filter((h) => !h.is_archived).map((habit) => { const streak = habitStreak(habit.id, data.habits, data.logs); return <div className="streak-row" key={habit.id}><span>{habit.name}</span><div><b>{streak.current}</b> current <b>{streak.longest}</b> longest</div></div> }) : <EmptyState title="No streaks" text="Create and complete habits to build streaks." />}</section>
      </div>
      <ConsistencyHeatmap data={data} />
    </div>
  )
}

export function ReflectionsPage({ data, setData, call }) {
  const [selected, setSelected] = useState(todayKey())
  const [saving, setSaving] = useState('saved')
  const reflection = data.reflections.find((item) => item.reflection_date === selected) || { reflection_date: selected, went_well: '', improvement: '', mood: '', tomorrow_focus: '' }
  const saveTimer = useRef(null)

  function update(field, value) {
    const nextReflection = { ...reflection, [field]: value, reflection_date: selected, updated_at: new Date().toISOString() }
    setData({ ...data, reflections: [...data.reflections.filter((item) => item.reflection_date !== selected), nextReflection] })
    setSaving('saving')
    clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(async () => {
      try { await call('save-reflection', { reflection: nextReflection }); setSaving('saved') } catch { setSaving('error') }
    }, 700)
  }

  const fields = [
    ['went_well', 'What went well today?'],
    ['improvement', 'What could I have done better?'],
    ['mood', 'How am I feeling today?'],
    ['tomorrow_focus', 'What do I want to focus on tomorrow?'],
  ]
  return (
    <div className="page reflection-page">
      <div className="page-heading"><div><p className="eyebrow">Journal</p><h1>Reflections</h1></div><span className={`reflection-save ${saving}`}>{saving === 'saving' ? 'Saving...' : saving === 'error' ? 'Error' : 'Saved'}</span></div>
      <div className="reflection-layout">
        <aside className="reflection-history card"><div className="card-heading"><h2>History</h2></div>{[...data.reflections].sort((a,b) => b.reflection_date.localeCompare(a.reflection_date)).map((item) => <button key={item.reflection_date} className={selected === item.reflection_date ? 'active' : ''} onClick={() => setSelected(item.reflection_date)}><b>{formatDate(item.reflection_date, { month: 'short', day: 'numeric' })}</b><span>{item.mood || 'Reflection'}</span></button>)}<button className="today-button" onClick={() => setSelected(todayKey())}>Today</button></aside>
        <section className="reflection-editor card">
          <div className="reflection-date"><input type="date" value={selected} max={todayKey()} onChange={(e) => e.target.value && setSelected(e.target.value)} /></div>
          {fields.map(([field,label]) => <label className="reflection-field" key={field}><span>{label}</span><textarea value={reflection[field] || ''} onChange={(e) => update(field, e.target.value)} placeholder="Write freely..." /></label>)}
        </section>
      </div>
    </div>
  )
}

export function SettingsPage({ data, setData, call, lock }) {
  const [pin, setPin] = useState('')
  const [confirm, setConfirm] = useState('')
  const [message, setMessage] = useState('')
  const settings = data.settings || { reminder_enabled: false, reminder_time: '20:00', theme: 'warm' }

  async function updateSetting(field, value) {
    const next = { ...settings, [field]: value }
    setData({ ...data, settings: next })
    try { await call('save-settings', { settings: next }) } catch {}
  }

  async function notifications(enabled) {
    if (enabled) {
      if (!('Notification' in window)) { setMessage('Notifications are not supported by this browser.'); return }
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') { setMessage('Notification permission was denied.'); return }
    }
    await updateSetting('reminder_enabled', enabled)
  }

  async function changePin() {
    setMessage('')
    if (!/^\d{4,8}$/.test(pin)) { setMessage('PIN must contain 4 to 8 digits.'); return }
    if (pin !== confirm) { setMessage('PINs do not match.'); return }
    const current = window.prompt('Enter your current PIN')
    if (!current) return
    try {
      if (isSupabaseConfigured) {
        await call('change-pin', { currentPin: current, nextPin: pin })
      } else {
        const local = JSON.parse(localStorage.getItem('my-habit-local-v1') || '{}')
        const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(current))
        const hash = Array.from(new Uint8Array(bytes)).map((b) => b.toString(16).padStart(2, '0')).join('')
        if (hash !== local.pinHash) throw new Error('Current PIN is incorrect.')
        const nextBytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pin))
        local.pinHash = Array.from(new Uint8Array(nextBytes)).map((b) => b.toString(16).padStart(2, '0')).join('')
        localStorage.setItem('my-habit-local-v1', JSON.stringify(local))
      }
      setPin('')
      setConfirm('')
      setMessage('PIN updated.')
    } catch (error) {
      setMessage(error.message || 'Could not change PIN.')
    }
  }

  useEffect(() => {
    if (!settings.reminder_enabled || !('Notification' in window) || Notification.permission !== 'granted') return
    const interval = window.setInterval(() => {
      const now = new Date()
      const [hours, minutes] = settings.reminder_time.split(':').map(Number)
      if (now.getHours() === hours && now.getMinutes() === minutes) {
        const key = `${todayKey()}-${settings.reminder_time}`
        if (sessionStorage.getItem('last-reminder') === key) return
        const incomplete = data.habits.some((habit) => !habit.is_archived && isScheduled(habit, todayKey()) && !data.logs.some((log) => log.habit_id === habit.id && log.log_date === todayKey() && log.status === 'completed'))
        if (incomplete) new Notification('My Habit', { body: 'You have habits waiting for you today.' })
        sessionStorage.setItem('last-reminder', key)
      }
    }, 30000)
    return () => clearInterval(interval)
  }, [settings, data])

  return (
    <div className="page settings-page">
      <div className="page-heading"><div><p className="eyebrow">Preferences</p><h1>Settings</h1></div></div>
      <div className="settings-grid">
        <section className="card settings-card"><h2>Security</h2><button className="settings-row" onClick={lock}><span><LockKeyhole size={18} /><b>Lock application</b></span><ChevronRight size={17} /></button><div className="pin-change"><h3>Change PIN</h3><div className="pin-change-fields"><input type="password" inputMode="numeric" placeholder="New PIN" maxLength={8} value={pin} onChange={(e) => setPin(e.target.value)} /><input type="password" inputMode="numeric" placeholder="Confirm PIN" maxLength={8} value={confirm} onChange={(e) => setConfirm(e.target.value)} /><button className="secondary-button" onClick={changePin}>Update</button></div>{message && <p className="form-error">{message}</p>}</div></section>
        <section className="card settings-card"><h2>Notifications</h2><label className="settings-row"><span><Bell size={18} /><b>Daily reminder</b></span><input type="checkbox" checked={Boolean(settings.reminder_enabled)} onChange={(e) => notifications(e.target.checked)} /></label><label className="settings-row"><span><b>Reminder time</b></span><input type="time" value={settings.reminder_time} onChange={(e) => updateSetting('reminder_time', e.target.value)} /></label><p className="settings-note">Works while the app is open or running in the browser. Closed-browser notifications are not guaranteed.</p></section>
        <section className="card settings-card"><h2>Appearance</h2><label className="settings-row"><span>{settings.theme === 'dark' ? <Moon size={18} /> : <Sun size={18} />}<b>Theme</b></span><select value={settings.theme} onChange={(e) => updateSetting('theme', e.target.value)}><option value="warm">Warm</option><option value="sage">Sage</option><option value="dark">Dark</option></select></label></section>
        <section className="card settings-card"><h2>About</h2><div className="about-row"><span>Application version</span><b>1.0.0</b></div></section>
      </div>
    </div>
  )
}
