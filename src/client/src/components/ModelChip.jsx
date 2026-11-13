import { useEffect, useRef, useState } from 'react'
import Button from './ui/Button'
import { Badge } from './ui/Badge'
import { Input } from './ui/Input'
import { api } from '../lib/api'
import { useMission } from '../stores/mission'
import { useToast } from '../lib/toast'

// Plan 130: which model the open session runs on, and switching it.
//
// Everything shown here is the SERVER's answer (S20): `session.model` comes
// from the agent's own store via the session read, and the list from
// GET /api/mission/projects/:id/models. The chip never infers a model from the
// terminal footer, and a switch is the same service call an orchestrator makes,
// so the page and the MCP refuse the same things for the same reasons.

const shortId = (id) => (id ? String(id).split('/').pop() : '')

export default function ModelChip({ session }) {
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [list, setList] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [query, setQuery] = useState('')
  const [choice, setChoice] = useState(null)
  const [busy, setBusy] = useState(false)
  const [refusal, setRefusal] = useState('')
  const box = useRef(null)
  const m = session?.model || null

  // Close on an outside click — and drop a half-made choice with it, so a
  // confirm never outlives the popover it belonged to.
  useEffect(() => {
    if (!open) return undefined
    const onDown = (e) => { if (box.current && !box.current.contains(e.target)) { setOpen(false); setChoice(null); setRefusal('') } }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  useEffect(() => {
    if (!open || list || !session?.projectId) return
    let gone = false
    api(`/api/mission/projects/${encodeURIComponent(session.projectId)}/models`)
      .then((r) => { if (!gone) setList(r.models || []) }, (e) => { if (!gone) setLoadError(e?.error || 'Could not read the models for this agent.') })
    return () => { gone = true }
  }, [open, list, session?.projectId])

  if (!session) return null
  const current = m?.pinned || m?.lastUsed?.id || ''
  const named = list?.find((x) => x.id === current)
  const label = named?.name || m?.name || shortId(current) || 'model'
  const mismatch = m?.confirmed === false
  const title = m
    ? [
        current ? `Model: ${current}` : 'Model: the agent default',
        m.pinned ? `Pinned ${m.pinnedAt ? new Date(m.pinnedAt).toLocaleString() : ''}` : 'Not pinned',
        m.lastUsed ? `Last reply on ${m.lastUsed.id}` : (m.lastUsedReason || ''),
        m.confirmed === true ? 'Confirmed by the last reply' : m.confirmed === false ? 'The last reply used a DIFFERENT model' : 'Not confirmed yet (no reply since the switch)',
      ].filter(Boolean).join('\n')
    : 'Model unknown for this session'

  const q = query.trim().toLowerCase()
  const shown = (list || []).filter((x) => !q || x.id.toLowerCase().includes(q) || String(x.name).toLowerCase().includes(q))

  const doSwitch = async () => {
    if (!choice) return
    setBusy(true)
    setRefusal('')
    try {
      const r = await api(`/api/mission/sessions/${encodeURIComponent(session.id)}/model`, { method: 'POST', body: { model: choice.id } })
      useMission.setState((s) => (s.openSession?.id === session.id ? { openSession: { ...s.openSession, model: r.model || r.session?.model || s.openSession.model } } : {}))
      toast.success(r.applied === 'switched' ? `Switched to ${choice.name}. The conversation continues.` : `Pinned ${choice.name} — it applies when this session next launches.`)
      setOpen(false)
      setChoice(null)
    } catch (e) {
      setRefusal(e?.error || e?.message || 'The switch did not happen.')
    } finally {
      setBusy(false)
    }
  }

  return <span ref={box} className="msn-model relative shrink-0">
    <Button variant="ghost" size="bare" title={title} onClick={() => setOpen((v) => !v)}
      className="msn-model-chip max-w-[14rem] gap-1 px-2 py-0.5 text-[11px] text-ink-dim">
      {mismatch && <span className="msn-model-mismatch h-1.5 w-1.5 shrink-0 rounded-full bg-warning" />}
      <span className="truncate">{label}</span>
      {(named ? named.free : m?.free) && <span className="text-ink-faint">· free</span>}
    </Button>
    {open && <div className="msn-model-picker absolute right-0 top-full z-30 mt-1 w-80 rounded-lg border border-line bg-panel p-2 shadow-card">
      <div className="mb-1.5 flex items-center justify-between px-1 text-[11px] text-ink-faint">
        <span>Model for this session</span>
        {m?.confirmed === null && m?.pinned && <span className="msn-model-unconfirmed">not confirmed yet</span>}
      </div>
      <Input size="sm" autoFocus placeholder="Search models" value={query} onChange={(e) => setQuery(e.target.value)} className="msn-model-search mb-1.5" />
      <div className="msn-model-list max-h-64 overflow-y-auto">
        {loadError && <p className="msn-model-error px-1 py-2 text-xs text-danger">{loadError}</p>}
        {!list && !loadError && <p className="px-1 py-2 text-xs text-ink-faint">Reading the agent's models…</p>}
        {list && !shown.length && <p className="px-1 py-2 text-xs text-ink-faint">No model matches "{query}".</p>}
        {shown.map((x) => {
          const isCurrent = x.id === current
          const picked = choice?.id === x.id
          return <Button key={x.id} variant="none" size="bare" block disabled={!x.usable || isCurrent} title={x.usable ? x.id : x.why}
            onClick={() => { setChoice(x); setRefusal('') }}
            className={`msn-model-option flex items-center justify-between gap-2 rounded px-1.5 py-1 text-left text-xs ${picked ? 'bg-accent-soft text-accent-text' : 'text-ink hover:bg-raised'} ${!x.usable ? 'opacity-50' : ''}`}>
            <span className="min-w-0 truncate">{x.name}{isCurrent && <span className="ml-1 text-ink-faint">(current)</span>}</span>
            <span className="flex shrink-0 items-center gap-1">
              {x.free && <Badge tone="success">free</Badge>}
              {x.context && <span className="text-[10px] text-ink-faint">{Math.round(x.context / 1000)}k</span>}
              {!x.usable && <span className="text-[10px] text-ink-faint">no tools</span>}
            </span>
          </Button>
        })}
      </div>
      {choice && <div className="msn-model-confirm mt-2 border-t border-line-faint pt-2">
        <p className="mb-1.5 text-xs text-ink-dim">Switch this session to <b>{choice.name}</b>? The conversation continues.</p>
        {refusal && <p className="msn-model-refusal mb-1.5 text-xs text-danger">{refusal}</p>}
        <div className="flex justify-end gap-1.5">
          <Button variant="ghost" size="sm" onClick={() => { setChoice(null); setRefusal('') }} className="msn-model-cancel">Cancel</Button>
          <Button variant="primary" size="sm" loading={busy} onClick={doSwitch} className="msn-model-switch">Switch</Button>
        </div>
      </div>}
    </div>}
  </span>
}
