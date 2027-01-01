import { useEffect, useMemo, useRef, useState } from 'react'
import {
  BarChart3, CalendarDays, Check, ChevronLeft, ChevronRight, Circle, Clock3,
  Edit3, Flame, Grid2X2, Home, LockKeyhole, MoreHorizontal, Moon, Plus,
  Settings, Sun, Trash2, TrendingUp, X,
} from 'lucide-react'
import {
  BarChart, Bar, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import { supabase, isSupabaseConfigured } from './lib/supabase'
import { addDays, formatDate, fromDateKey, isScheduled, monthKey, todayKey, weekdayIndex } from './lib/date'
import { habitStreak, overallStreak, reconciliation } from './lib/habits'
import { MiniCalendar, WeeklySummary, EmptyState, CalendarPage, AnalyticsPage, ReflectionsPage, SettingsPage } from './pages'

const STORAGE = 'my-habit-local-v1'
const SESSION = 'my-habit-session'
const quotes = [
  'Small steps, taken daily, become remarkable journeys.',
  'Consistency is the quiet force behind lasting change.',
  'Make it easy to begin, and easier to continue.',
  'Your future is built by what you do today.',
]

const demoData = {
  habits: [],
  logs: [],
  reflections: [],
  settings: { reminder_enabled: false, reminder_time: '20:00', theme: 'warm' },
}

function readLocal() {
  try { return JSON.parse(localStorage.getItem(STORAGE)) || structuredClone(demoData) } catch { return structuredClone(demoData) }
}

function writeLocal(data) {
  localStorage.setItem(STORAGE, JSON.stringify(data))
}

async function hashPin(pin) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pin))
  return Array.from(new Uint8Array(bytes)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

export default function App() {
  const [authed, setAuthed] = useState(false)
  const [booting, setBooting] = useState(true)
  const [data, setData] = useState(demoData)
  const [page, setPage] = useState('Dashboard')
  const [saveState, setSaveState] = useState('saved')
  const [token, setToken] = useState('')

  useEffect(() => {
    const saved = sessionStorage.getItem(SESSION)
    if (!isSupabaseConfigured) {
      const local = readLocal()
      setData({ ...local, logs: reconciliation(local.habits, local.logs) })
      setAuthed(Boolean(local.pinHash) ? Boolean(saved) : true)
      setBooting(false)
      return
    }
    if (saved) {
      setToken(saved)
      setAuthed(true)
    }
    setBooting(false)
  }, [])

  useEffect(() => {
    if (!authed) return
    if (isSupabaseConfigured) loadSupabase()
    else {
      const reconciled = { ...data, logs: reconciliation(data.habits, data.logs) }
      writeLocal(reconciled)
      setData(reconciled)
    }
  }, [authed])

  async function loadSupabase() {
    setSaveState('saving')
    try {
      const { data: result, error } = await supabase.functions.invoke('tracker', {
        body: { action: 'fetch', token },
      })
      if (error) throw await functionError(error)
      if (result.error) throw new Error(result.error)
      setData({ habits: result.habits, logs: reconciliation(result.habits, result.logs), reflections: result.reflections, settings: result.settings || demoData.settings })
      setSaveState('saved')
    } catch (error) {
      if (error.message === 'Session expired.') {
        sessionStorage.removeItem(SESSION)
        setToken('')
        setAuthed(false)
      }
      setSaveState('error')
    }
  }

  async function functionError(error) {
    const response = error?.context
    if (response instanceof Response) {
      try {
        const body = await response.clone().json()
        if (typeof body?.error === 'string') return new Error(body.error)
      } catch {}
    }
    return error
  }

  async function call(action, body = {}) {
    if (!isSupabaseConfigured) return { ok: true }
    setSaveState('saving')
    try {
      const { data: result, error } = await supabase.functions.invoke('tracker', { body: { action, token, ...body } })
      if (error) throw await functionError(error)
      if (result?.error) throw new Error(result.error)
      if (action === 'change-pin') {
        sessionStorage.removeItem(SESSION)
        setToken('')
        setAuthed(false)
      }
      setSaveState('saved')
      return result
    } catch (error) {
      setSaveState('error')
      throw error
    }
  }

  function markSaved(next) {
    setSaveState('saving')
    setData(next)
    writeLocal(next)
    setTimeout(() => setSaveState('saved'), 250)
  }

  async function onUnlock(nextToken) {
    setToken(nextToken || '')
    setAuthed(true)
  }

  function lock() {
    if (isSupabaseConfigured && token) call('lock').catch(() => {})
    sessionStorage.removeItem(SESSION)
    setToken('')
    setAuthed(false)
  }

  if (booting) return <div className="boot">Loading My Habit...</div>
  if (!authed) return <PinScreen onUnlock={onUnlock} onRemember={(value) => isSupabaseConfigured ? sessionStorage.setItem(SESSION, value) : sessionStorage.setItem(SESSION, 'demo')} />

  return (
    <div className={`app-shell theme-${data.settings?.theme || 'warm'}`}>
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark"><Check size={18} /></div><span>My Habit</span></div>
        <nav>
          {[
            ['Dashboard', Home], ['Habits', Grid2X2], ['Calendar', CalendarDays],
            ['Analytics', BarChart3], ['Reflections', Edit3], ['Settings', Settings],
          ].map(([label, Icon]) => (
            <button key={label} className={page === label ? 'nav-item active' : 'nav-item'} onClick={() => setPage(label)}>
              <Icon size={18} /><span>{label}</span>
            </button>
          ))}
        </nav>
        <button className="lock-button" onClick={lock}><LockKeyhole size={17} /> Lock</button>
      </aside>

      <main className="main-content">
        <header className="mobile-header">
          <div className="brand"><div className="brand-mark"><Check size={16} /></div><span>My Habit</span></div>
          <button className="icon-button" onClick={lock}><LockKeyhole size={18} /></button>
        </header>
        <div className="save-state"><span className={`save-dot ${saveState}`} />{saveState === 'saving' ? 'Saving...' : saveState === 'error' ? 'Sync error' : 'Saved'}</div>

        {page === 'Dashboard' && <Dashboard data={data} setData={markSaved} call={call} />}
        {page === 'Habits' && <HabitsPage data={data} setData={markSaved} call={call} />}
        {page === 'Calendar' && <CalendarPage data={data} setData={markSaved} call={call} />}
        {page === 'Analytics' && <AnalyticsPage data={data} />}
        {page === 'Reflections' && <ReflectionsPage data={data} setData={markSaved} call={call} />}
        {page === 'Settings' && <SettingsPage data={data} setData={markSaved} call={call} lock={lock} />}
      </main>

      <nav className="bottom-nav">
        {[
          ['Dashboard', Home], ['Habits', Grid2X2], ['Calendar', CalendarDays],
          ['Analytics', BarChart3], ['Reflections', Edit3], ['Settings', Settings],
        ].map(([label, Icon]) => (
          <button key={label} className={page === label ? 'active' : ''} onClick={() => setPage(label)}>
            <Icon size={19} /><span>{label}</span>
          </button>
        ))}
      </nav>
    </div>
  )
}

function PinScreen({ onUnlock, onRemember }) {
  const [configured, setConfigured] = useState(null)
  const [pin, setPin] = useState('')
  const [confirm, setConfirm] = useState('')
  const [setupSecret, setSetupSecret] = useState('')
  const [remember, setRemember] = useState(true)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!isSupabaseConfigured) {
      const local = readLocal()
      setConfigured(Boolean(local.pinHash))
    } else {
      supabase.functions.invoke('tracker', { body: { action: 'pin-status' } })
        .then(({ data }) => setConfigured(Boolean(data?.configured)))
        .catch(() => setError('Could not reach Supabase.'))
    }
  }, [])

  async function submit(event) {
    event.preventDefault()
    setLoading(true); setError('')
    try {
      if (!configured) {
        if (!/^\d{4,8}$/.test(pin)) throw new Error('Use 4 to 8 digits.')
        if (pin !== confirm) throw new Error('PINs do not match.')
        if (isSupabaseConfigured) {
          const { data, error } = await supabase.functions.invoke('tracker', { body: { action: 'setup-pin', pin, setupSecret } })
          if (error || data?.error) throw new Error(data?.error || 'Could not set PIN.')
          setSetupSecret('')
        } else {
          const local = readLocal()
          local.pinHash = await hashPin(pin)
          writeLocal(local)
        }
        setConfigured(true)
      } else {
        if (isSupabaseConfigured) {
          const { data, error } = await supabase.functions.invoke('tracker', { body: { action: 'verify-pin', pin } })
          if (error || data?.error) throw new Error(data?.error || 'Invalid PIN.')
          if (remember) onRemember(data.token)
          onUnlock(data.token)
        } else {
          const local = readLocal()
          if (await hashPin(pin) !== local.pinHash) throw new Error('Invalid PIN.')
          if (remember) onRemember('demo')
          onUnlock('')
        }
      }
    } catch (err) { setError(err.message) }
    finally { setLoading(false) }
  }

  if (configured === null) return <div className="boot">Checking access...</div>
  return (
    <div className="pin-page">
      <form className="pin-card" onSubmit={submit}>
        <div className="brand pin-brand"><div className="brand-mark"><Check size={18} /></div><span>My Habit</span></div>
        <h1>{configured ? 'Welcome back' : 'Create your PIN'}</h1>
        <p>{configured ? 'Enter your private PIN to continue.' : 'Choose a 4–8 digit PIN for this device.'}</p>
        <label className="pin-label">PIN
          <input className="pin-input" type="password" inputMode="numeric" pattern="[0-9]*" maxLength={8} value={pin} onChange={(e) => setPin(e.target.value)} autoFocus />
        </label>
        {!configured && <label className="pin-label">Confirm PIN
          <input className="pin-input" type="password" inputMode="numeric" pattern="[0-9]*" maxLength={8} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </label>}
        {!configured && isSupabaseConfigured && <label className="pin-label">One-time setup secret
          <input className="pin-input setup-secret-input" type="password" autoComplete="off" maxLength={512} value={setupSecret} onChange={(e) => setSetupSecret(e.target.value)} />
        </label>}
        {configured && <label className="check-row"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember this device</label>}
        {error && <div className="form-error">{error}</div>}
        <button className="primary-button" disabled={loading}>{loading ? 'Please wait...' : configured ? 'Unlock' : 'Create PIN'}</button>
      </form>
    </div>
  )
}

function Dashboard({ data, setData, call }) {
  const today = todayKey()
  const active = data.habits.filter((habit) => !habit.is_archived)
  const scheduled = active.filter((habit) => isScheduled(habit, today))
  const todayLogs = scheduled.map((habit) => ({
    habit,
    log: data.logs.find((log) => log.habit_id === habit.id && log.log_date === today),
  }))
  const completed = todayLogs.filter(({ log }) => log?.status === 'completed').length
  const missed = todayLogs.filter(({ log }) => log?.status === 'missed').length
  const pending = todayLogs.length - completed - missed
  const percent = todayLogs.length ? Math.round((completed / todayLogs.length) * 100) : 0
  const streaks = overallStreak(data.habits, data.logs)

  async function toggle(habit) {
    const existing = data.logs.find((log) => log.habit_id === habit.id && log.log_date === today)
    const status = existing?.status === 'completed' ? 'pending' : 'completed'
    const log = { id: existing?.id || `local-${habit.id}-${today}`, habit_id: habit.id, log_date: today, status, completed_at: status === 'completed' ? new Date().toISOString() : null, created_at: existing?.created_at || new Date().toISOString(), updated_at: new Date().toISOString() }
    const next = { ...data, logs: [...data.logs.filter((item) => !(item.habit_id === habit.id && item.log_date === today)), log] }
    setData(next)
    try { await call('save-log', { log }) } catch { /* call surfaces sync state */ }
  }

  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  const dateLabel = formatDate(today, { weekday: 'long', month: 'long', day: 'numeric' })

  return (
    <div className="page">
      <div className="page-heading"><div><p className="eyebrow">{greeting}</p><h1>Today&apos;s habits</h1><p className="muted">{dateLabel}</p></div></div>
      <div className="quote"><span>“</span>{quotes[new Date().getDate() % quotes.length]}</div>

      <section className="stats-grid">
        <StatCard label="Today" value={`${percent}%`} detail={`${completed} of ${todayLogs.length} completed`} accent />
        <StatCard label="Completed" value={completed} detail="habits done" />
        <StatCard label="Pending" value={pending} detail="still to do" />
        <StatCard label="Current streak" value={streaks.current} detail="all habits" icon={<Flame size={17} />} />
      </section>

      <div className="dashboard-grid">
        <section className="card checklist-card">
          <div className="card-heading"><div><p className="eyebrow">Daily checklist</p><h2>Today</h2></div><span className="count-pill">{completed}/{todayLogs.length}</span></div>
          {todayLogs.length ? todayLogs.map(({ habit, log }) => (
            <button key={habit.id} className={`habit-row ${log?.status === 'completed' ? 'completed' : ''}`} onClick={() => toggle(habit)}>
              <span className="habit-check">{log?.status === 'completed' ? <Check size={16} /> : null}</span>
              <span className="habit-row-copy"><strong>{habit.name}</strong><small>{log?.status === 'missed' ? 'Missed' : log?.status === 'completed' ? 'Completed' : 'Pending'}</small></span>
              <MoreHorizontal size={18} />
            </button>
          )) : <EmptyState title="A clear day" text="No habits are scheduled today." />}
          {todayLogs.length > 0 && completed === todayLogs.length && <div className="complete-banner"><Check size={18} /> All done for today</div>}
        </section>
        <aside className="right-stack">
          <MiniCalendar data={data} />
          <section className="card progress-card">
            <div className="card-heading"><div><p className="eyebrow">Progress</p><h2>This week</h2></div></div>
            <WeeklySummary data={data} />
          </section>
        </aside>
      </div>
    </div>
  )
}

function StatCard({ label, value, detail, accent, icon }) {
  return <div className={`stat-card ${accent ? 'stat-accent' : ''}`}><div className="stat-label">{label}{icon}</div><strong>{value}</strong><span>{detail}</span></div>
}

function HabitsPage({ data, setData, call }) {
  const [tab, setTab] = useState('active')
  const [editing, setEditing] = useState(null)
  const [showForm, setShowForm] = useState(false)
  const habits = data.habits.filter((habit) => tab === 'archived' ? habit.is_archived : !habit.is_archived)

  async function saveHabit(habit) {
    const nextHabit = { ...habit, id: habit.id || `local-${crypto.randomUUID()}`, created_at: habit.created_at || new Date().toISOString(), updated_at: new Date().toISOString(), is_archived: Boolean(habit.is_archived) }
    const next = { ...data, habits: habit.id ? data.habits.map((item) => item.id === habit.id ? nextHabit : item) : [...data.habits, nextHabit] }
    setData(next); setShowForm(false); setEditing(null)
    try {
      const result = await call('save-habit', { habit: nextHabit })
      if (result?.habit && result.habit.id !== nextHabit.id) {
        const resolved = {
          ...next,
          habits: next.habits.map((item) => item.id === nextHabit.id ? result.habit : item),
          logs: next.logs.map((log) => log.habit_id === nextHabit.id ? { ...log, habit_id: result.habit.id } : log),
        }
        setData(resolved)
      }
    } catch {}
  }
  async function archive(habit, isArchived) {
    const next = { ...data, habits: data.habits.map((item) => item.id === habit.id ? { ...item, is_archived: isArchived } : item) }
    setData(next)
    try { await call('save-habit', { habit: { ...habit, is_archived: isArchived } }) } catch {}
  }
  async function remove(habit) {
    if (!window.confirm(`Delete "${habit.name}" and its history?`)) return
    setData({ ...data, habits: data.habits.filter((item) => item.id !== habit.id), logs: data.logs.filter((log) => log.habit_id !== habit.id) })
    try { await call('delete-habit', { id: habit.id }) } catch {}
  }

  return (
    <div className="page">
      <div className="page-heading"><div><p className="eyebrow">Manage</p><h1>Habits</h1></div><button className="primary-button compact" onClick={() => { setEditing(null); setShowForm(true) }}><Plus size={17} /> Add habit</button></div>
      <div className="tabs"><button className={tab === 'active' ? 'active' : ''} onClick={() => setTab('active')}>Active</button><button className={tab === 'archived' ? 'active' : ''} onClick={() => setTab('archived')}>Archived</button></div>
      <div className="habits-list">
        {habits.map((habit) => (
          <article className="habit-card" key={habit.id}>
            <div className="habit-card-main"><div className="habit-icon"><Circle size={16} /></div><div><h3>{habit.name}</h3>{habit.description && <p>{habit.description}</p>}<small>{scheduleLabel(habit.schedule_days)}</small></div></div>
            <div className="habit-actions">
              <button className="icon-button" title="Edit" onClick={() => { setEditing(habit); setShowForm(true) }}><Edit3 size={17} /></button>
              <button className="icon-button" title={habit.is_archived ? 'Reactivate' : 'Archive'} onClick={() => archive(habit, !habit.is_archived)}><Clock3 size={17} /></button>
              <button className="icon-button danger" title="Delete" onClick={() => remove(habit)}><Trash2 size={17} /></button>
            </div>
          </article>
        ))}
      </div>
      {!habits.length && <EmptyState title={tab === 'active' ? 'No active habits yet' : 'No archived habits'} text={tab === 'active' ? 'Create a habit to begin.' : 'Archived habits will appear here.'} />}
      {showForm && <HabitForm habit={editing} onClose={() => setShowForm(false)} onSave={saveHabit} />}
    </div>
  )
}

function scheduleLabel(days) {
  if (!days || days.length === 7) return 'Every day'
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].filter((_, i) => days.includes(i)).join(', ')
}

function HabitForm({ habit, onClose, onSave }) {
  const [name, setName] = useState(habit?.name || '')
  const [description, setDescription] = useState(habit?.description || '')
  const [days, setDays] = useState(habit?.schedule_days || [0,1,2,3,4,5,6])
  function submit(event) {
    event.preventDefault()
    if (!name.trim() || !days.length) return
    onSave({ ...habit, name: name.trim(), description: description.trim(), schedule_days: days })
  }
  return (
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <form className="modal" onSubmit={submit}>
        <div className="card-heading"><div><p className="eyebrow">{habit ? 'Edit habit' : 'New habit'}</p><h2>{habit ? 'Update details' : 'Create a habit'}</h2></div><button type="button" className="icon-button" onClick={onClose}><X size={18} /></button></div>
        <label className="field">Name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder="e.g. Morning walk" /></label>
        <label className="field">Description <span>(optional)</span><textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="A short reminder..." /></label>
        <div className="field"><span>Schedule</span><div className="weekday-picker">{['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map((day, index) => <button type="button" key={day} className={days.includes(index) ? 'active' : ''} onClick={() => setDays(days.includes(index) ? days.filter((d) => d !== index) : [...days, index].sort())}>{day}</button>)}</div></div>
        <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button" disabled={!name.trim() || !days.length}>{habit ? 'Save changes' : 'Create habit'}</button></div>
      </form>
    </div>
  )
}
