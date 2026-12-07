'use client'
import { useEffect, useMemo, useState } from 'react'
import BrandLogo from '@/components/BrandLogo'
import MaterialsExcel from '@/components/MaterialsExcel'
import { supabase } from '@/lib/supabase'
import { getItemsForProject, getSubItems, getProgress } from '@/lib/queries'
import { fmtVN, addDays, diffDays } from '@/lib/schedule'
import { todayVN, fmtQty } from '@/lib/qty'
import { purchaseInfo, PState, Kind, KINDS, KIND_STEP_NAME, STATE_COLOR, PurchaseInfo } from '@/lib/purchase'

const C = { bg: '#0a0f1e', card: '#0d1b3e', head: '#1a2d5a', tx: '#e8eaf0', sub: '#8899bb', bd: '#ffffff12', acc: '#34d399' }
const inp: React.CSSProperties = { background: '#0a0f1e', border: '1px solid #ffffff20', borderRadius: 6, padding: '5px 8px',
  color: C.tx, fontFamily: 'inherit', fontSize: 11, outline: 'none', colorScheme: 'dark' as any }
const btn = (bg: string, fg: string, bd?: string): React.CSSProperties => ({ background: bg, color: fg,
  border: `1px solid ${bd ?? bg}`, borderRadius: 6, padding: '5px 10px', fontSize: 11, cursor: 'pointer', fontFamily: 'inherit' })
const fmtS = (d?: string | null) => { if (!d) return '—'; const [, m, dd] = d.split('-'); return `${dd}/${m}` }

export default function PurchasePage() {
  const [pid, setPid] = useState('')
  const [project, setProject] = useState<any>(null)
  const [items, setItems] = useState<any[]>([])
  const [gantt, setGantt] = useState<Record<string, any>>({})
  const [rows, setRows] = useState<any[]>([])
  const [subs, setSubs] = useState<Record<string, any[]>>({})
  const [logs, setLogs] = useState<any[]>([])
  const [names, setNames] = useState<Record<string, string>>({})
  const [canEdit, setCanEdit] = useState(false)
  const [canThiCong, setCanThiCong] = useState(false)
  const [canAdmin, setCanAdmin] = useState(false)
  const [progress, setProgress] = useState<Record<string, any>>({})
  const [showSync, setShowSync] = useState(false)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [filter, setFilter] = useState<'todo' | 'all' | 'done'>('todo')
  const [ship, setShip] = useState<{ itemId: string; days: string } | null>(null)
  const today = todayVN()

  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get('project') || ''
    if (!p) { window.location.href = '/projects'; return }
    setPid(p)
    ;(async () => {
      const { data: ok } = await supabase.rpc('is_purchase_member', { pid: p })
      if (!ok) { window.location.href = '/projects'; return }
      const [{ data: ed }, { data: tc }, { data: proj }, { data: pa }, { data: sup }] = await Promise.all([
        supabase.rpc('is_purchase_editor', { pid: p }),
        supabase.rpc('is_project_member', { pid: p }),
        supabase.from('projects').select('*').eq('id', p).single(),
        supabase.rpc('is_project_admin', { pid: p }),
        supabase.rpc('is_super_admin'),
      ])
      setCanEdit(!!ed); setCanThiCong(!!tc); setProject(proj); setCanAdmin(!!pa || !!sup)
      await loadAll(p, !!tc)
      setLoading(false)
    })()
  }, [])

  async function loadAll(p = pid, tc = canThiCong) {
    const all = await getItemsForProject(p)
    const mats = (all as any[]).filter(i => i.group_type === 'A')
    const [{ data: gd }, { data: st }, si, { data: lg }] = await Promise.all([
      supabase.from('gantt_dates').select('item_id, plan_start, plan_end, actual_end, purchase_eta').eq('project_id', p),
      supabase.from('purchase_steps').select('*').eq('project_id', p),
      getSubItems(p, mats.map(i => i.id)),
      supabase.from('purchase_log').select('*').eq('project_id', p).order('at', { ascending: false }).limit(500),
    ])
    setItems(mats)
    setGantt(Object.fromEntries((gd ?? []).map((g: any) => [g.item_id, g])))
    setRows(st ?? []); setSubs(si); setLogs(lg ?? [])
    if (tc) {
      const pr = await getProgress(p)
      setProgress(Object.fromEntries((pr as any[]).map(x => [x.step_id, x])))
    }
    const uids = Array.from(new Set((lg ?? []).map((l: any) => l.user_id).filter(Boolean)))
    if (uids.length) {
      const { data: pf } = await supabase.from('profiles').select('id, full_name, email').in('id', uids)
      setNames(Object.fromEntries((pf ?? []).map((x: any) => [x.id, x.full_name || x.email])))
    }
  }

  const stateOf = (itemId: string): PState => {
    const o: PState = {}
    for (const r of rows) if (r.item_id === itemId) o[r.kind as Kind] = { done: r.is_done, date: r.done_date, transport: r.transport_days }
    return o
  }
  const infos = useMemo(() => Object.fromEntries(items.map(it =>
    [it.id, purchaseInfo(stateOf(it.id), gantt[it.id], today)])) as Record<string, PurchaseInfo>, [items, rows, gantt])

  async function setStep(itemId: string, kind: Kind, done: boolean, transport?: number) {
    setBusy(true)
    const { error } = await supabase.rpc('purchase_set', { pid, p_item: itemId, p_kind: kind, p_done: done, p_transport: transport ?? null })
    setBusy(false)
    if (error) return alert('Lỗi: ' + error.message)
    loadAll()
  }
  function clickStep(it: any, kind: Kind) {
    if (!canEdit || busy) return
    const cur = stateOf(it.id)[kind]
    if (cur?.done) {
      if (kind === 'delivery') { setShip({ itemId: it.id, days: String(cur.transport ?? '') }); return }
      if (!confirm(`Bỏ tick "${KIND_STEP_NAME[kind]}" của ${it.name}?`)) return
      setStep(it.id, kind, false); return
    }
    if (kind === 'delivery') { setShip({ itemId: it.id, days: '' }); return }
    setStep(it.id, kind, true)
  }

  async function saveSub(itemId: string, sub: any) {
    const payload = { name: sub.name, unit: sub.unit || null, quantity: sub.quantity === '' ? null : Number(sub.quantity), note: sub.note || null }
    if (!payload.name?.trim()) return alert('Nhập tên vật tư')
    const { error } = sub.id
      ? await supabase.from('sub_items').update(payload).eq('id', sub.id).eq('project_id', pid)
      : await supabase.from('sub_items').insert({ ...payload, item_id: itemId, project_id: pid, sort_order: 99 })
    if (error) return alert('Lỗi: ' + error.message)
    loadAll()
  }
  async function delSub(subId: string) {
    if (!confirm('Xoá vật tư này khỏi danh sách?')) return
    const { error } = await supabase.from('sub_items').delete().eq('id', subId).eq('project_id', pid)
    if (error) return alert(error.code === '23503' ? 'Không xoá được: vật tư này đã có khối lượng thi công nhập hằng ngày.' : 'Lỗi: ' + error.message)
    loadAll()
  }

  // ---------- đồng bộ (admin) ----------
  const compare = items.map(it => {
    const ps = stateOf(it.id)
    const cells = KINDS.map(k => {
      const st = (it.steps ?? []).find((s: any) => s.name === KIND_STEP_NAME[k.kind])
      return { tc: !!progress[st?.id]?.is_done, buy: !!ps[k.kind]?.done }
    })
    return { it, cells, diff: cells.some(c => c.tc !== c.buy) }
  })
  async function toggleSync(on: boolean) {
    const nDiff = compare.filter(c => c.diff).length
    const msg = on
      ? `BẬT đồng bộ mua hàng cho dự án này?\n\n• ${nDiff} vật tư đang KHÁC giữa thi công và mua hàng — bên thi công sẽ lấy theo mua hàng.\n• 5 bước đầu của vật tư bên thi công sẽ do Mua hàng cập nhật; thi công chỉ tick "Kiểm tra & nhập hàng".\n• Hàng tới trễ sẽ được tính vào trạng thái dự án (kể cả link CĐT).`
      : 'TẮT đồng bộ? Bên thi công tự tick lại 5 bước đầu như trước (giữ nguyên trạng thái hiện tại).'
    if (!confirm(msg)) return
    setBusy(true)
    const { error } = await supabase.rpc('set_purchase_sync', { pid, p_on: on })
    setBusy(false)
    if (error) return alert('Lỗi: ' + error.message)
    setProject((p: any) => ({ ...p, purchase_sync: on }))
    loadAll()
  }

  if (loading) return <div style={{ minHeight: '100vh', background: C.bg, color: C.sub, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>Đang tải...</div>

  const groups = [
    { k: 'late', t: '🔴 Đang trễ', c: '#FF8888', list: items.filter(it => infos[it.id].state === 'late') },
    { k: 'week', t: '📅 Cần đặt trong 7 ngày', c: '#fbbf24', list: items.filter(it => { const f = infos[it.id]
        return !f.ordered && !f.received && !!f.orderPlan && f.lateOrderDays === 0 && diffDays(today, f.orderPlan) <= 6 }) },
    { k: 'wait', t: '📦 Đã đặt · chưa giao', c: '#60a5fa', list: items.filter(it => { const f = infos[it.id]; return f.ordered && !f.delivered && !f.received }) },
    { k: 'ship', t: '🚚 Đang giao', c: '#c084fc', list: items.filter(it => { const f = infos[it.id]; return f.delivered && !f.received }) },
    { k: 'debt', t: '💳 Còn công nợ', c: '#fb923c', list: items.filter(it => infos[it.id].pay === 'debt') },
  ]
  const shown = items.filter(it => filter === 'all' ? true : filter === 'done' ? infos[it.id].received : !infos[it.id].received)
  const shipItem = ship ? items.find(i => i.id === ship.itemId) : null
  const shipInfo = ship ? infos[ship.itemId] : null
  const shipDone = ship ? !!stateOf(ship.itemId).delivery?.done : false
  const shipFrom = ship && shipDone ? (stateOf(ship.itemId).delivery?.date ?? today) : today
  const shipEta = ship && ship.days !== '' ? addDays(shipFrom, Math.max(0, parseInt(ship.days) || 0)) : null
  const shipLate = !!(shipEta && shipInfo?.need && shipEta > shipInfo.need)

  return (
    <div style={{ minHeight: '100vh', background: C.bg, color: C.tx, fontFamily: 'system-ui,sans-serif', fontSize: 13 }}>
      <header style={{ background: 'linear-gradient(135deg,#0d3b33,#1a2d5a)', padding: '12px 16px', display: 'flex',
        alignItems: 'center', gap: 10, position: 'sticky', top: 0, zIndex: 50, borderBottom: `1px solid ${C.bd}` }}>
        <BrandLogo size={36} onClick={() => window.location.href = '/projects'} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: 13, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>🛒 Mua hàng · {project?.name}</div>
          <div style={{ fontSize: 10, color: C.sub }}>
            Đồng bộ với tiến độ thi công: {project?.purchase_sync ? <b style={{ color: C.acc }}>ĐANG BẬT</b> : <b style={{ color: '#fbbf24' }}>TẮT</b>}
            {!canEdit && ' · chỉ xem'}
          </div>
        </div>
        {canThiCong && <button onClick={() => window.location.href = `/dashboard?project=${pid}`} style={btn('#1a2d5a', '#60a5fa', '#4472C4')}>🏗 Thi công</button>}
        <button onClick={() => window.location.href = '/projects'} style={btn('transparent', C.sub, '#ffffff20')}>← Dự án</button>
      </header>

      <main style={{ padding: 12, maxWidth: 1000, margin: '0 auto' }}>
        {canAdmin && (
          <div style={{ background: C.card, border: `1px solid ${project?.purchase_sync ? C.acc + '66' : '#fbbf2455'}`, borderRadius: 10, padding: '10px 12px', marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12, fontWeight: 700 }}>🔄 Đồng bộ với tiến độ thi công</span>
              <span style={{ fontSize: 11, color: project?.purchase_sync ? C.acc : '#fbbf24', fontWeight: 700 }}>{project?.purchase_sync ? 'ĐANG BẬT' : 'ĐANG TẮT'}</span>
              <span style={{ fontSize: 10, color: C.sub }}>· {compare.filter(c => c.diff).length} vật tư đang khác nhau</span>
              <div style={{ flex: 1 }} />
              <button onClick={() => setShowSync(!showSync)} style={btn('#1a2d5a', '#60a5fa', '#ffffff20')}>{showSync ? 'Ẩn so sánh' : '🔍 So sánh trước khi bật'}</button>
              <button disabled={busy} onClick={() => toggleSync(!project?.purchase_sync)}
                style={btn(project?.purchase_sync ? '#7f1d1d' : '#0e7c6b', '#fff')}>{project?.purchase_sync ? 'Tắt đồng bộ' : 'Bật đồng bộ'}</button>
            </div>
            <div style={{ fontSize: 10, color: C.sub, marginTop: 4 }}>
              Khi bật: 5 bước đầu của vật tư bên thi công tự cập nhật theo Mua hàng (thi công không tick được); bước <b>Kiểm tra & nhập hàng</b> vẫn do thi công tick. Chỉ admin thấy khung này.
            </div>
            {showSync && (
              <div style={{ marginTop: 8, overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 10.5, minWidth: 620 }}>
                  <thead><tr style={{ background: C.head, color: C.sub }}>
                    <th style={{ textAlign: 'left', padding: 5 }}>Vật tư</th>
                    {KINDS.map(k => <th key={k.kind} style={{ padding: 5 }}>{k.short}<div style={{ fontWeight: 400, fontSize: 9 }}>TC / MH</div></th>)}
                  </tr></thead>
                  <tbody>{compare.map(c => (
                    <tr key={c.it.id} style={{ borderTop: `1px solid ${C.bd}`, background: c.diff ? '#FF888810' : 'transparent' }}>
                      <td style={{ padding: 4 }}>{c.it.name}</td>
                      {c.cells.map((x, i) => (
                        <td key={i} style={{ textAlign: 'center', padding: 4, color: x.tc !== x.buy ? '#FF8888' : x.tc ? '#4ade80' : C.sub, fontWeight: x.tc !== x.buy ? 700 : 400 }}>
                          {x.tc ? '✓' : '—'} / {x.buy ? '✓' : '—'}
                        </td>
                      ))}
                    </tr>
                  ))}</tbody>
                </table>
                <div style={{ fontSize: 9.5, color: C.sub, marginTop: 4 }}>TC = bên thi công đang tick · MH = bên mua hàng. Ô đỏ = khác nhau; khi bật đồng bộ, thi công sẽ lấy theo MH.</div>
              </div>
            )}
          </div>
        )}

        {/* Việc cần làm */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: 8, marginBottom: 12 }}>
          {groups.map(g => (
            <div key={g.k} style={{ background: C.card, border: `1px solid ${g.c}55`, borderRadius: 10, padding: '8px 10px' }}>
              <div style={{ fontSize: 10, color: g.c, fontWeight: 700 }}>{g.t} ({g.list.length})</div>
              {g.list.slice(0, 5).map(it => (
                <div key={it.id} onClick={() => { setFilter('all'); setOpen(o => ({ ...o, [it.id]: true }))
                    setTimeout(() => document.getElementById('pi-' + it.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50) }}
                  style={{ fontSize: 10.5, color: C.tx, marginTop: 3, cursor: 'pointer', lineHeight: 1.35 }}>
                  • {it.name} <span style={{ color: C.sub }}>
                    {g.k === 'late' ? `— ${infos[it.id].label}` : g.k === 'week' ? `— hạn ${fmtS(infos[it.id].orderPlan)}` :
                     g.k === 'ship' ? `— tới ${fmtS(infos[it.id].eta)}` : g.k === 'wait' ? `— cần ${fmtS(infos[it.id].need)}` : ''}</span>
                </div>
              ))}
              {g.list.length > 5 && <div style={{ fontSize: 10, color: C.sub, marginTop: 2 }}>… và {g.list.length - 5} mục khác</div>}
            </div>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
          {([['todo', 'Chưa nhập hàng'], ['all', 'Tất cả'], ['done', 'Đã nhập hàng']] as const).map(([k, l]) => (
            <button key={k} onClick={() => setFilter(k)} style={btn(filter === k ? '#F5A623' : '#1a2d5a', filter === k ? '#0d1b3e' : C.sub, filter === k ? '#F5A623' : '#ffffff20')}>{l}</button>
          ))}
          <div style={{ flex: 1 }} />
          <MaterialsExcel projectId={pid} projectName={project?.name ?? ''} matItems={items} subItems={subs} canEdit={canEdit} onApplied={() => loadAll()} />
        </div>

        {shown.length === 0 && <div style={{ textAlign: 'center', color: C.sub, padding: 30 }}>Không có vật tư nào</div>}
        {shown.map(it => {
          const f = infos[it.id], ps = stateOf(it.id), col = STATE_COLOR[f.state], isOpen = !!open[it.id]
          return (
            <div key={it.id} id={'pi-' + it.id} style={{ background: C.card, border: `1px solid ${isOpen ? col + '88' : C.bd}`, borderRadius: 10, marginBottom: 8 }}>
              <div style={{ padding: '10px 12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span onClick={() => setOpen(o => ({ ...o, [it.id]: !o[it.id] }))} style={{ fontSize: 12.5, fontWeight: 600, cursor: 'pointer', flex: 1, minWidth: 160 }}>
                    {it.name} <span style={{ fontSize: 9, color: C.sub }}>{isOpen ? '▲' : '▼'}</span>
                  </span>
                  {f.pay === 'debt' && <span style={{ fontSize: 9.5, padding: '2px 7px', borderRadius: 9, background: '#fb923c22', color: '#fb923c' }}>Còn công nợ</span>}
                  {f.pay === 'paid' && <span style={{ fontSize: 9.5, padding: '2px 7px', borderRadius: 9, background: '#4ade8018', color: '#4ade80' }}>Đã thanh toán</span>}
                  <span style={{ fontSize: 10, padding: '3px 8px', borderRadius: 10, background: col + '22', color: col, border: `1px solid ${col}55`, whiteSpace: 'nowrap' }}>{f.label}</span>
                </div>
                <div style={{ fontSize: 10, color: C.sub, marginTop: 3, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <span>Đặt hàng KH: <b style={{ color: '#60a5fa' }}>{fmtVN(f.orderPlan)}</b></span>
                  <span>Cần hàng tại dự án: <b style={{ color: '#fbbf24' }}>{fmtVN(f.need)}</b></span>
                  {f.eta && <span>Hàng tới dự kiến: <b style={{ color: f.lateArriveDays ? '#FF8888' : '#4ade80' }}>{fmtVN(f.eta)}</b> ({f.transport ?? 0} ngày vận chuyển)</span>}
                  {f.received && <span style={{ color: '#4ade80' }}>✓ Thi công đã nhập hàng</span>}
                </div>
                <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                  {KINDS.map((k, i) => {
                    const st = ps[k.kind], done = !!st?.done
                    const late = (k.kind === 'order' && f.lateOrderDays > 0) || (k.kind === 'delivery' && f.lateArriveDays > 0)
                    return (
                      <div key={k.kind} onClick={() => clickStep(it, k.kind)} title={done ? `Tick ngày ${fmtVN(st?.date)}` : undefined}
                        style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '5px 9px', borderRadius: 7,
                          cursor: canEdit ? 'pointer' : 'default', fontSize: 11,
                          background: done ? '#1a3a1a' : '#ffffff08', border: `1px solid ${late ? '#FF888888' : done ? '#4ade8055' : '#ffffff18'}` }}>
                        <span style={{ width: 15, height: 15, borderRadius: 4, border: `1.5px solid ${done ? '#4ade80' : C.sub}`, display: 'inline-flex',
                          alignItems: 'center', justifyContent: 'center', fontSize: 10, color: '#4ade80' }}>{done && '✓'}</span>
                        <span style={{ color: done ? '#c8d8f0' : C.sub }}>{i + 1}. {k.label}</span>
                        {done && <span style={{ fontSize: 9, color: C.sub }}>{fmtS(st?.date)}{k.kind === 'delivery' ? ` · 🚚 ${st?.transport ?? 0} ngày` : ''}</span>}
                      </div>
                    )
                  })}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '5px 9px', borderRadius: 7, fontSize: 11,
                    background: f.received ? '#1a3a1a' : 'transparent', border: '1px dashed #ffffff20', color: C.sub }}
                    title="Bên thi công tick">
                    {f.received ? '✓' : '○'} 6. Kiểm tra & nhập hàng <span style={{ fontSize: 9 }}>(thi công)</span>
                  </div>
                </div>
              </div>
              {isOpen && <ItemDetail subs={subs[it.id] ?? []} logs={logs.filter(l => l.item_id === it.id)} names={names}
                canEdit={canEdit} onSaveSub={s => saveSub(it.id, s)} onDelSub={delSub} />}
            </div>
          )
        })}
      </main>

      {ship && shipItem && shipInfo && (
        <div onClick={() => setShip(null)} style={{ position: 'fixed', inset: 0, background: '#000a', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div onClick={e => e.stopPropagation()} style={{ background: C.card, border: '1px solid #ffffff20', borderRadius: 12, padding: 16, width: '100%', maxWidth: 380 }}>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>🚚 Giao hàng — {shipItem.name}</div>
            <div style={{ fontSize: 11, color: C.sub, marginBottom: 10 }}>
              {shipDone ? `Đã tick giao ngày ${fmtVN(shipFrom)} — sửa thời gian vận chuyển:` : `Tick giao hàng hôm nay (${fmtVN(today)}). Thời gian vận chuyển tới dự án:`}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input autoFocus type="number" min={0} value={ship.days} onChange={e => setShip({ ...ship, days: e.target.value })} style={{ ...inp, width: 80, fontSize: 13 }} />
              <span style={{ fontSize: 12 }}>ngày</span>
            </div>
            {shipEta && (
              <div style={{ fontSize: 12, marginTop: 10, padding: '8px 10px', borderRadius: 8,
                background: shipLate ? '#FF888818' : '#4ade8014', color: shipLate ? '#FF8888' : '#4ade80' }}>
                Hàng tới dự kiến: <b>{fmtVN(shipEta)}</b> · cần hàng {fmtVN(shipInfo.need)}
                <div style={{ fontSize: 11, marginTop: 2 }}>
                  {shipLate ? `⚠️ Trễ ${diffDays(shipInfo.need!, shipEta)} ngày — sẽ cảnh báo lên tiến độ tổng. Rút ngắn thời gian vận chuyển để kịp.` : '✅ Kịp tiến độ'}
                </div>
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
              {shipDone && (
                <button onClick={() => { if (confirm('Bỏ tick Giao hàng?')) { setStep(ship.itemId, 'delivery', false); setShip(null) } }}
                  style={btn('transparent', '#FF8888', '#ff444440')}>Bỏ tick</button>
              )}
              <div style={{ flex: 1 }} />
              <button onClick={() => setShip(null)} style={btn('transparent', C.sub, '#ffffff20')}>Huỷ</button>
              <button disabled={ship.days === '' || busy}
                onClick={() => { setStep(ship.itemId, 'delivery', true, Math.max(0, parseInt(ship.days) || 0)); setShip(null) }}
                style={btn(ship.days === '' ? '#334' : '#0e7c6b', '#fff')}>✓ Xác nhận</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function ItemDetail({ subs, logs, names, canEdit, onSaveSub, onDelSub }: {
  subs: any[]; logs: any[]; names: Record<string, string>; canEdit: boolean
  onSaveSub: (s: any) => void; onDelSub: (id: string) => void
}) {
  const [subEdit, setSubEdit] = useState<any | null>(null)
  const [showLog, setShowLog] = useState(false)
  return (
    <div style={{ borderTop: `1px solid ${C.bd}`, padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 6 }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: '#c0d0ef', flex: 1 }}>📦 Danh sách vật tư ({subs.length})</span>
          {canEdit && <button onClick={() => setSubEdit({ name: '', quantity: '', unit: '', note: '' })} style={btn('#1a2d5a', '#60a5fa', '#4472C4')}>+ Thêm vật tư</button>}
        </div>
        {subs.length === 0 && !subEdit && <div style={{ fontSize: 10.5, color: C.sub, fontStyle: 'italic' }}>Chưa có vật tư</div>}
        {subs.map(sb => subEdit?.id === sb.id ? null : (
          <div key={sb.id} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '5px 8px', borderRadius: 6, background: '#ffffff05', marginBottom: 2, fontSize: 11 }}>
            <span style={{ flex: 1 }}>{sb.name}</span>
            <span style={{ fontFamily: 'monospace', color: '#fbbf24' }}>{sb.quantity != null ? fmtQty(Number(sb.quantity)) : '—'} {sb.unit ?? ''}</span>
            {sb.note && <span style={{ color: C.sub, fontSize: 10 }}>{sb.note}</span>}
            {canEdit && <>
              <button onClick={() => setSubEdit({ ...sb, quantity: sb.quantity ?? '' })} style={btn('transparent', C.sub, '#ffffff15')}>✏️</button>
              <button onClick={() => onDelSub(sb.id)} style={btn('transparent', '#FF8888', '#ff444430')}>🗑</button>
            </>}
          </div>
        ))}
        {subEdit && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', padding: 8, borderRadius: 7, background: '#ffffff08', marginTop: 4 }}>
            <input value={subEdit.name} onChange={e => setSubEdit({ ...subEdit, name: e.target.value })} placeholder="Tên vật tư" style={{ ...inp, flex: 2, minWidth: 160 }} />
            <input type="number" value={subEdit.quantity} onChange={e => setSubEdit({ ...subEdit, quantity: e.target.value })} placeholder="Số lượng" style={{ ...inp, width: 90 }} />
            <input value={subEdit.unit ?? ''} onChange={e => setSubEdit({ ...subEdit, unit: e.target.value })} placeholder="Đơn vị" style={{ ...inp, width: 70 }} />
            <input value={subEdit.note ?? ''} onChange={e => setSubEdit({ ...subEdit, note: e.target.value })} placeholder="Ghi chú" style={{ ...inp, flex: 1, minWidth: 100 }} />
            <button onClick={() => { onSaveSub(subEdit); setSubEdit(null) }} style={btn('#0e7c6b', '#fff')}>💾 Lưu</button>
            <button onClick={() => setSubEdit(null)} style={btn('transparent', C.sub, '#ffffff20')}>Huỷ</button>
          </div>
        )}
      </div>
      <div>
        <span onClick={() => setShowLog(!showLog)} style={{ fontSize: 10.5, color: C.sub, cursor: 'pointer' }}>
          🕘 Lịch sử thay đổi ({logs.length}) {showLog ? '▲' : '▼'}
        </span>
        {showLog && logs.slice(0, 40).map(l => (
          <div key={l.id} style={{ fontSize: 10, color: C.sub, marginTop: 3 }}>
            {new Date(l.at).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
            {' · '}<b style={{ color: '#c8d8f0' }}>{names[l.user_id] ?? 'Hệ thống'}</b>{' · '}{l.action}
            {l.detail?.transport != null && <span> — vận chuyển {l.detail.transport_from != null && l.detail.transport_from !== l.detail.transport ? `${l.detail.transport_from} → ` : ''}{l.detail.transport} ngày</span>}
          </div>
        ))}
      </div>
    </div>
  )
}
