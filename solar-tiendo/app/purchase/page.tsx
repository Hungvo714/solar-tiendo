'use client'
import { useEffect, useMemo, useState } from 'react'
import BrandLogo from '@/components/BrandLogo'
import MaterialsExcel from '@/components/MaterialsExcel'
import { supabase } from '@/lib/supabase'
import { getItemsForProject, getSubItems, getProgress } from '@/lib/queries'
import { fmtVN, diffDays } from '@/lib/schedule'
import { todayVN, fmtQty } from '@/lib/qty'
import { purchaseInfo, PStep, PLead, TEMPLATES, STATE_COLOR, PurchaseInfo } from '@/lib/purchase'

const C = { bg: '#0a0f1e', card: '#0d1b3e', head: '#1a2d5a', tx: '#e8eaf0', sub: '#8899bb', bd: '#ffffff12', acc: '#34d399' }
const inp: React.CSSProperties = { background: '#0a0f1e', border: '1px solid #ffffff20', borderRadius: 6, padding: '5px 8px',
  color: C.tx, fontFamily: 'inherit', fontSize: 11, outline: 'none', colorScheme: 'dark' as any }
const btn = (bg: string, fg: string, bd?: string): React.CSSProperties => ({ background: bg, color: fg,
  border: `1px solid ${bd ?? bg}`, borderRadius: 6, padding: '5px 10px', fontSize: 11, cursor: 'pointer', fontFamily: 'inherit' })

export default function PurchasePage() {
  const [pid, setPid] = useState('')
  const [project, setProject] = useState<any>(null)
  const [items, setItems] = useState<any[]>([])
  const [gantt, setGantt] = useState<Record<string, any>>({})
  const [leads, setLeads] = useState<Record<string, PLead>>({})
  const [steps, setSteps] = useState<PStep[]>([])
  const [subs, setSubs] = useState<Record<string, any[]>>({})
  const [logs, setLogs] = useState<any[]>([])
  const [names, setNames] = useState<Record<string, string>>({})
  const [canEdit, setCanEdit] = useState(false)
  const [canThiCong, setCanThiCong] = useState(false)
  const [canAdmin, setCanAdmin] = useState(false)
  const [progress, setProgress] = useState<Record<string, any>>({})
  const [showSync, setShowSync] = useState(false)
  const [syncBusy, setSyncBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [filter, setFilter] = useState<'todo' | 'all' | 'done'>('todo')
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
      if (tc) {
        const pr = await getProgress(p)
        setProgress(Object.fromEntries((pr as any[]).map(x => [x.step_id, x])))
      }
      await loadAll(p)
      setLoading(false)
    })()
  }, [])

  async function loadAll(p = pid) {
    const all = await getItemsForProject(p)
    const mats = (all as any[]).filter(i => i.group_type === 'A')
    const ids = mats.map(i => i.id)
    const [{ data: gd }, { data: li }, { data: st }, si, { data: lg }] = await Promise.all([
      supabase.from('gantt_dates').select('item_id, plan_start, plan_end, actual_end').eq('project_id', p),
      supabase.from('purchase_items').select('*').eq('project_id', p),
      supabase.from('purchase_steps').select('*').eq('project_id', p).order('sort'),
      getSubItems(p, ids),
      supabase.from('purchase_log').select('*').eq('project_id', p).order('at', { ascending: false }).limit(400),
    ])
    setItems(mats)
    setGantt(Object.fromEntries((gd ?? []).map((g: any) => [g.item_id, g])))
    setLeads(Object.fromEntries((li ?? []).map((l: any) => [l.item_id, l])))
    setSteps((st ?? []) as PStep[])
    setSubs(si)
    setLogs(lg ?? [])
    const uids = Array.from(new Set((lg ?? []).map((l: any) => l.user_id).filter(Boolean)))
    if (uids.length) {
      const { data: pf } = await supabase.from('profiles').select('id, full_name, email').in('id', uids)
      setNames(Object.fromEntries((pf ?? []).map((x: any) => [x.id, x.full_name || x.email])))
    }
  }

  const stepsOf = (itemId: string) => steps.filter(s => s.item_id === itemId).sort((a, b) => Number(a.sort) - Number(b.sort))
  const infos = useMemo(() => Object.fromEntries(items.map(it =>
    [it.id, purchaseInfo(stepsOf(it.id), leads[it.id], gantt[it.id], today)])) as Record<string, PurchaseInfo>,
    [items, steps, leads, gantt])

  // ---------- đồng bộ (admin) ----------
  const compare = items.map(it => {
    const st = (it.steps ?? []) as any[]
    const f = infos[it.id]
    const tcOrder = !!progress[st[0]?.id]?.is_done, tcDeliv = !!progress[st[1]?.id]?.is_done
    return { it, tcOrder, tcDeliv, buyOrder: f.orderDone, buyDeliv: f.deliveryDone, hasSteps: stepsOf(it.id).length > 0,
             diff: tcOrder !== f.orderDone || tcDeliv !== f.deliveryDone }
  })
  async function toggleSync(on: boolean) {
    const nDiff = compare.filter(c => c.diff).length, nNo = compare.filter(c => !c.hasSteps).length
    const msg = on
      ? `BẬT đồng bộ mua hàng cho dự án này?\n\n• ${nDiff} vật tư đang KHÁC giữa thi công và mua hàng — bên thi công sẽ lấy theo mua hàng.\n• ${nNo} vật tư chưa có quy trình mua hàng → "Đặt hàng / Giao hàng" bên thi công sẽ thành CHƯA làm.\n\nBên thi công sẽ không tự tick được 2 bước này nữa.`
      : 'TẮT đồng bộ? Bên thi công sẽ tự tick lại 2 bước Đặt hàng / Giao hàng như trước (giữ nguyên trạng thái hiện tại).'
    if (!confirm(msg)) return
    setSyncBusy(true)
    const { error } = await supabase.rpc('set_purchase_sync', { pid, p_on: on })
    setSyncBusy(false)
    if (error) return alert('Lỗi: ' + error.message)
    setProject((p: any) => ({ ...p, purchase_sync: on }))
    const pr = await getProgress(pid)
    setProgress(Object.fromEntries((pr as any[]).map(x => [x.step_id, x])))
    loadAll()
  }

  // ---------- thao tác ----------
  async function applyTpl(itemId: string, tpl: string) {
    if (stepsOf(itemId).length && !confirm('Áp dụng quy trình mẫu sẽ XOÁ các bước hiện tại (kể cả bước đã tick) của vật tư này. Tiếp tục?')) return
    const { error } = await supabase.rpc('purchase_apply_template', { pid, p_item: itemId, p_tpl: tpl })
    if (error) return alert('Lỗi: ' + error.message)
    loadAll()
  }
  async function saveLead(itemId: string, make: string, ship: string) {
    const m = make === '' ? null : Math.max(0, parseInt(make) || 0)
    const s = ship === '' ? null : Math.max(0, parseInt(ship) || 0)
    const { error } = await supabase.rpc('set_purchase_lead', { pid, p_item: itemId, p_make: m, p_ship: s })
    if (error) return alert('Lỗi: ' + error.message)
    loadAll()
  }
  async function patchStep(id: string, patch: Partial<PStep>) {
    const { error } = await supabase.from('purchase_steps').update(patch).eq('id', id)
    if (error) return alert('Lỗi: ' + error.message)
    loadAll()
  }
  async function addStep(itemId: string, name: string) {
    if (!name.trim()) return
    const list = stepsOf(itemId)
    const sort = list.length ? Number(list[list.length - 1].sort) + 1 : 1
    const { error } = await supabase.from('purchase_steps').insert({ project_id: pid, item_id: itemId, name: name.trim(), sort })
    if (error) return alert('Lỗi: ' + error.message)
    loadAll()
  }
  async function delStep(s: PStep) {
    if (!confirm(`Xoá bước "${s.name}"?`)) return
    const { error } = await supabase.from('purchase_steps').delete().eq('id', s.id)
    if (error) return alert(error.message)
    loadAll()
  }
  async function moveStep(itemId: string, idx: number, dir: -1 | 1) {
    const list = stepsOf(itemId); const j = idx + dir
    if (j < 0 || j >= list.length) return
    await Promise.all([
      supabase.from('purchase_steps').update({ sort: Number(list[j].sort) }).eq('id', list[idx].id),
      supabase.from('purchase_steps').update({ sort: Number(list[idx].sort) }).eq('id', list[j].id),
    ])
    loadAll()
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

  if (loading) return <div style={{ minHeight: '100vh', background: C.bg, color: C.sub, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>Đang tải...</div>

  // ---------- bảng việc cần làm ----------
  const week = (from: number, to: number) => items.filter(it => {
    const f = infos[it.id]; if (f.orderDone || !f.orderDeadline || f.lateOrderDays > 0) return false
    const d = diffDays(today, f.orderDeadline); return d >= from && d <= to
  })
  const groups = [
    { k: 'late', t: '🔴 Đang trễ', c: '#FF8888', list: items.filter(it => infos[it.id].state === 'late') },
    { k: 'w1', t: '📅 Cần đặt trong 7 ngày', c: '#fbbf24', list: week(0, 6) },
    { k: 'w2', t: '🗓 Cần đặt 8–14 ngày tới', c: '#60a5fa', list: week(7, 13) },
    { k: 'wait', t: '🚚 Đã đặt · chờ giao', c: '#c084fc', list: items.filter(it => infos[it.id].orderDone && !infos[it.id].deliveryDone) },
    { k: 'nolead', t: '⏱ Chưa nhập thời gian', c: '#8899bb', list: items.filter(it => infos[it.id].lead == null && !infos[it.id].deliveryDone) },
  ]
  const shown = items.filter(it => {
    const f = infos[it.id]
    if (filter === 'done') return f.deliveryDone
    if (filter === 'todo') return !f.deliveryDone
    return true
  })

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

      <main style={{ padding: 12, maxWidth: 960, margin: '0 auto' }}>
        {canAdmin && (
          <div style={{ background: C.card, border: `1px solid ${project?.purchase_sync ? C.acc + '66' : '#fbbf2455'}`, borderRadius: 10, padding: '10px 12px', marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12, fontWeight: 700 }}>🔄 Đồng bộ với tiến độ thi công</span>
              <span style={{ fontSize: 11, color: project?.purchase_sync ? C.acc : '#fbbf24', fontWeight: 700 }}>{project?.purchase_sync ? 'ĐANG BẬT' : 'ĐANG TẮT'}</span>
              <span style={{ fontSize: 10, color: C.sub }}>· {compare.filter(c => c.diff).length} vật tư đang khác nhau</span>
              <div style={{ flex: 1 }} />
              <button onClick={() => setShowSync(!showSync)} style={btn('#1a2d5a', '#60a5fa', '#ffffff20')}>{showSync ? 'Ẩn so sánh' : '🔍 So sánh trước khi bật'}</button>
              <button disabled={syncBusy} onClick={() => toggleSync(!project?.purchase_sync)}
                style={btn(project?.purchase_sync ? '#7f1d1d' : '#0e7c6b', '#fff')}>{syncBusy ? '⏳' : project?.purchase_sync ? 'Tắt đồng bộ' : 'Bật đồng bộ'}</button>
            </div>
            <div style={{ fontSize: 10, color: C.sub, marginTop: 4 }}>
              Khi bật: bước <b>Đặt hàng</b> và <b>Giao hàng</b> của vật tư bên thi công tự cập nhật theo Mốc đặt hàng / Giao hàng của mua hàng (bên thi công không tick được); bước <b>Kiểm tra & nhập hàng</b> vẫn do thi công tick. Chỉ admin thấy khung này.
            </div>
            {showSync && (
              <div style={{ marginTop: 8, overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 10.5, minWidth: 520 }}>
                  <thead><tr style={{ background: C.head, color: C.sub }}>
                    <th style={{ textAlign: 'left', padding: 5 }}>Vật tư</th>
                    <th style={{ padding: 5 }}>Thi công: Đặt hàng</th><th style={{ padding: 5 }}>Mua hàng: Mốc đặt hàng</th>
                    <th style={{ padding: 5 }}>Thi công: Giao hàng</th><th style={{ padding: 5 }}>Mua hàng: Giao hàng</th>
                  </tr></thead>
                  <tbody>{compare.map(c => {
                    const cell = (v: boolean, other: boolean) => <td style={{ textAlign: 'center', padding: 4, color: v !== other ? '#FF8888' : v ? '#4ade80' : C.sub, fontWeight: v !== other ? 700 : 400 }}>{v ? '✓' : '—'}</td>
                    return <tr key={c.it.id} style={{ borderTop: `1px solid ${C.bd}`, background: c.diff ? '#FF888810' : 'transparent' }}>
                      <td style={{ padding: 4 }}>{c.it.name}{!c.hasSteps && <span style={{ color: '#fbbf24' }}> · chưa có quy trình</span>}</td>
                      {cell(c.tcOrder, c.buyOrder)}{cell(c.buyOrder, c.tcOrder)}{cell(c.tcDeliv, c.buyDeliv)}{cell(c.buyDeliv, c.tcDeliv)}
                    </tr>
                  })}</tbody>
                </table>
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
                <div key={it.id} onClick={() => { setFilter('all'); setOpen(o => ({ ...o, [it.id]: true }));
                    setTimeout(() => document.getElementById('pi-' + it.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50) }}
                  style={{ fontSize: 10.5, color: C.tx, marginTop: 3, cursor: 'pointer', lineHeight: 1.35 }}>
                  • {it.name} <span style={{ color: C.sub }}>
                    {g.k === 'late' ? `— ${infos[it.id].label}` : g.k === 'w1' || g.k === 'w2' ? `— hạn ${fmtVN(infos[it.id].orderDeadline)}` :
                     g.k === 'wait' ? `— cần ${fmtVN(infos[it.id].need)}` : ''}</span>
                </div>
              ))}
              {g.list.length > 5 && <div style={{ fontSize: 10, color: C.sub, marginTop: 2 }}>… và {g.list.length - 5} mục khác</div>}
            </div>
          ))}
        </div>

        {/* Thanh công cụ */}
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
          {([['todo', 'Chưa giao'], ['all', 'Tất cả'], ['done', 'Đã giao']] as const).map(([k, l]) => (
            <button key={k} onClick={() => setFilter(k)} style={btn(filter === k ? '#F5A623' : '#1a2d5a', filter === k ? '#0d1b3e' : C.sub, filter === k ? '#F5A623' : '#ffffff20')}>{l}</button>
          ))}
          <div style={{ flex: 1 }} />
          <MaterialsExcel projectId={pid} projectName={project?.name ?? ''} matItems={items} subItems={subs}
            canEdit={canEdit} onApplied={() => loadAll()} />
        </div>

        {shown.length === 0 && <div style={{ textAlign: 'center', color: C.sub, padding: 30 }}>Không có vật tư nào</div>}
        {shown.map(it => (
          <ItemCard key={it.id} it={it} info={infos[it.id]} steps={stepsOf(it.id)} lead={leads[it.id]} subs={subs[it.id] ?? []}
            logs={logs.filter(l => l.item_id === it.id)} names={names} canEdit={canEdit}
            open={!!open[it.id]} toggle={() => setOpen(o => ({ ...o, [it.id]: !o[it.id] }))}
            onTpl={tpl => applyTpl(it.id, tpl)} onLead={(m, s) => saveLead(it.id, m, s)}
            onPatch={patchStep} onAdd={n => addStep(it.id, n)} onDel={delStep} onMove={(i, d) => moveStep(it.id, i, d)}
            onSaveSub={s => saveSub(it.id, s)} onDelSub={delSub} />
        ))}
      </main>
    </div>
  )
}

function ItemCard({ it, info, steps, lead, subs, logs, names, canEdit, open, toggle, onTpl, onLead, onPatch, onAdd, onDel, onMove, onSaveSub, onDelSub }: {
  it: any; info: PurchaseInfo; steps: PStep[]; lead?: PLead; subs: any[]; logs: any[]; names: Record<string, string>
  canEdit: boolean; open: boolean; toggle: () => void
  onTpl: (t: string) => void; onLead: (m: string, s: string) => void
  onPatch: (id: string, p: Partial<PStep>) => void; onAdd: (n: string) => void; onDel: (s: PStep) => void
  onMove: (i: number, d: -1 | 1) => void; onSaveSub: (s: any) => void; onDelSub: (id: string) => void
}) {
  const [make, setMake] = useState(lead?.make_days != null ? String(lead.make_days) : '')
  const [ship, setShip] = useState(lead?.ship_days != null ? String(lead.ship_days) : '')
  const [newStep, setNewStep] = useState('')
  const [editName, setEditName] = useState<string | null>(null)
  const [nameVal, setNameVal] = useState('')
  const [subEdit, setSubEdit] = useState<any | null>(null)
  const [showLog, setShowLog] = useState(false)
  useEffect(() => {
    setMake(lead?.make_days != null ? String(lead.make_days) : '')
    setShip(lead?.ship_days != null ? String(lead.ship_days) : '')
  }, [lead?.make_days, lead?.ship_days])
  const col = STATE_COLOR[info.state]
  const doneN = steps.filter(s => s.is_done).length

  return (
    <div id={'pi-' + it.id} style={{ background: C.card, border: `1px solid ${open ? col + '88' : C.bd}`, borderRadius: 10, marginBottom: 8, overflow: 'hidden' }}>
      <div onClick={toggle} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', cursor: 'pointer' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 12.5, fontWeight: 600 }}>{it.name}</div>
          <div style={{ fontSize: 10, color: C.sub, marginTop: 2, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <span>Giao tới dự án: <b style={{ color: '#fbbf24' }}>{fmtVN(info.need)}</b></span>
            <span>Hạn đặt hàng: <b style={{ color: '#60a5fa' }}>{fmtVN(info.orderDeadline)}</b></span>
            {info.lead != null && <span>Gia công + VC: {info.lead} ngày</span>}
            {steps.length > 0 && <span>Bước: {doneN}/{steps.length}</span>}
            {info.received && <span style={{ color: '#4ade80' }}>✓ Thi công đã nhập hàng</span>}
          </div>
        </div>
        <span style={{ fontSize: 10, padding: '3px 8px', borderRadius: 10, background: col + '22', color: col, border: `1px solid ${col}55`, whiteSpace: 'nowrap' }}>{info.label}</span>
        <span style={{ fontSize: 9, color: C.sub }}>{open ? '▲' : '▼'}</span>
      </div>

      {open && (
        <div style={{ borderTop: `1px solid ${C.bd}`, padding: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* Thời gian */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 11, padding: '8px 10px', borderRadius: 8, background: '#ffffff06' }}>
            <span style={{ color: C.sub }}>⏱ Gia công</span>
            <input type="number" min={0} value={make} disabled={!canEdit} onChange={e => setMake(e.target.value)} style={{ ...inp, width: 60 }} />
            <span style={{ color: C.sub }}>ngày · Vận chuyển</span>
            <input type="number" min={0} value={ship} disabled={!canEdit} onChange={e => setShip(e.target.value)} style={{ ...inp, width: 60 }} />
            <span style={{ color: C.sub }}>ngày</span>
            {canEdit && (make !== (lead?.make_days != null ? String(lead.make_days) : '') || ship !== (lead?.ship_days != null ? String(lead.ship_days) : '')) &&
              <button onClick={() => onLead(make, ship)} style={btn('#0e7c6b', '#fff')}>💾 Lưu</button>}
            <span style={{ color: C.sub, marginLeft: 'auto' }}>
              Dự kiến giao: <b style={{ color: info.lateDeliveryDays > 0 ? '#FF8888' : '#4ade80' }}>{fmtVN(info.expected)}</b>
            </span>
          </div>

          {/* Quy trình */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#c0d0ef' }}>📋 Quy trình mua hàng</span>
              {canEdit && <>
                <span style={{ fontSize: 10, color: C.sub, marginLeft: 6 }}>Mẫu:</span>
                {TEMPLATES.map(t => <button key={t.key} title={t.desc} onClick={() => onTpl(t.key)} style={btn('#1a2d5a', '#60a5fa', '#ffffff20')}>{t.label}</button>)}
              </>}
            </div>
            {steps.length === 0 && <div style={{ fontSize: 10.5, color: C.sub, fontStyle: 'italic' }}>Chưa có quy trình — chọn một mẫu ở trên rồi chỉnh sửa theo vật tư.</div>}
            {steps.map((s, i) => (
              <div key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 8px', borderRadius: 7, marginBottom: 3,
                background: s.is_done ? '#1a3a1a' : '#ffffff06', flexWrap: 'wrap' }}>
                <div onClick={() => canEdit && onPatch(s.id, { is_done: !s.is_done })}
                  style={{ width: 16, height: 16, borderRadius: 4, border: `1.5px solid ${s.is_done ? '#4ade80' : C.sub}`, cursor: canEdit ? 'pointer' : 'default',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, color: '#4ade80', flexShrink: 0 }}>{s.is_done && '✓'}</div>
                {editName === s.id ? (
                  <input autoFocus value={nameVal} onChange={e => setNameVal(e.target.value)} style={{ ...inp, flex: 1, minWidth: 140 }}
                    onBlur={() => { if (nameVal.trim() && nameVal !== s.name) onPatch(s.id, { name: nameVal.trim() }); setEditName(null) }}
                    onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
                ) : (
                  <span onDoubleClick={() => { if (canEdit) { setEditName(s.id); setNameVal(s.name) } }} title={canEdit ? 'Bấm đúp để đổi tên' : undefined}
                    style={{ flex: 1, minWidth: 140, fontSize: 11.5, color: s.is_done ? C.sub : '#c8d8f0', textDecoration: s.is_done ? 'line-through' : 'none' }}>
                    {s.name}
                    {s.kind === 'order' && <span style={{ marginLeft: 6, fontSize: 9, padding: '1px 6px', borderRadius: 8, background: '#60a5fa22', color: '#60a5fa' }}>Mốc đặt hàng</span>}
                    {s.kind === 'delivery' && <span style={{ marginLeft: 6, fontSize: 9, padding: '1px 6px', borderRadius: 8, background: '#c084fc22', color: '#c084fc' }}>Giao hàng</span>}
                  </span>
                )}
                {s.is_done && <input type="date" value={s.done_date ?? ''} disabled={!canEdit}
                  onChange={e => e.target.value && onPatch(s.id, { done_date: e.target.value })} style={{ ...inp, width: 130 }} />}
                <input defaultValue={s.note ?? ''} placeholder="Ghi chú…" disabled={!canEdit} key={s.id + (s.note ?? '')}
                  onBlur={e => { const v = e.target.value.trim(); if (v !== (s.note ?? '')) onPatch(s.id, { note: v || null }) }}
                  style={{ ...inp, flex: 1, minWidth: 120 }} />
                {canEdit && <>
                  <button onClick={() => onMove(i, -1)} disabled={i === 0} style={btn('transparent', C.sub, '#ffffff15')}>↑</button>
                  <button onClick={() => onMove(i, 1)} disabled={i === steps.length - 1} style={btn('transparent', C.sub, '#ffffff15')}>↓</button>
                  <button onClick={() => { setEditName(s.id); setNameVal(s.name) }} style={btn('transparent', C.sub, '#ffffff15')}>✏️</button>
                  {!s.kind && <button onClick={() => onDel(s)} style={btn('transparent', '#FF8888', '#ff444430')}>🗑</button>}
                </>}
              </div>
            ))}
            {canEdit && steps.length > 0 && (
              <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                <input value={newStep} onChange={e => setNewStep(e.target.value)} placeholder="Thêm bước…" style={{ ...inp, flex: 1 }}
                  onKeyDown={e => { if (e.key === 'Enter') { onAdd(newStep); setNewStep('') } }} />
                <button onClick={() => { onAdd(newStep); setNewStep('') }} style={btn('#1a2d5a', '#60a5fa', '#4472C4')}>+ Thêm</button>
              </div>
            )}
          </div>

          {/* Danh sách vật tư */}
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

          {/* Lịch sử */}
          <div>
            <span onClick={() => setShowLog(!showLog)} style={{ fontSize: 10.5, color: C.sub, cursor: 'pointer' }}>
              🕘 Lịch sử thay đổi ({logs.length}) {showLog ? '▲' : '▼'}
            </span>
            {showLog && logs.slice(0, 30).map(l => (
              <div key={l.id} style={{ fontSize: 10, color: C.sub, marginTop: 3 }}>
                {new Date(l.at).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                {' · '}<b style={{ color: '#c8d8f0' }}>{names[l.user_id] ?? 'Hệ thống'}</b>{' · '}{l.action}
                {l.detail && <span> — {describe(l)}</span>}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function describe(l: any) {
  const d = l.detail ?? {}
  if (d.make_to !== undefined) return `gia công ${d.make_from ?? '—'} → ${d.make_to ?? '—'} ngày, vận chuyển ${d.ship_from ?? '—'} → ${d.ship_to ?? '—'} ngày`
  if (d.from !== undefined) return `"${d.from}" → "${d.to}"`
  if (d.tpl) return d.tpl
  if (d.name) return `"${d.name}"${d.date ? ` (${fmtVN(d.date)})` : ''}`
  return ''
}
