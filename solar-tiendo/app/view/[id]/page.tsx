'use client'
import BrandLogo from '@/components/BrandLogo'
import { useState, useEffect } from 'react'
import { supabase } from '@/lib/supabase'
import { itemPct, zonePct, totalPct, fp, statusOf, elapsedDays, getProjectDates } from '@/lib/calc'
import type { Item, Progress, Zone, GanttDate, Project } from '@/lib/supabase'
import { getZones, numberItems } from '@/lib/queries'
import { computeProjectStatus } from '@/lib/status'
import { StatusField, LateItems, RecoveryPlan } from '@/components/ProjectStatus'
import { qtyItemForecast } from '@/components/Qty'

export default function PublicViewPage() {
  const [project,     setProject]     = useState<Project | null>(null)
  const [zones,       setZones]       = useState<Zone[]>([])
  const [items,       setItems]       = useState<Item[]>([])
  const [progressMap, setProgressMap] = useState<Record<string, Progress>>({})
  const [ganttMap,    setGanttMap]    = useState<Record<string, GanttDate>>({})
  const [loading,     setLoading]     = useState(true)
  const [notFound,    setNotFound]    = useState(false)
  const [netError,    setNetError]    = useState(false)
  const [deps,        setDeps]        = useState<any[]>([])
  const [qtyLogs,     setQtyLogs]     = useState<any[]>([])
  const [subById,     setSubById]     = useState<Record<string, any>>({})

  useEffect(() => {
    const parts = window.location.pathname.split('/')
    const token = decodeURIComponent(parts[parts.length - 1] || '')
    if (!token || token === 'view') { setNotFound(true); setLoading(false); return }
    async function load() {
      // Chỉ lấy đúng 1 dự án theo mã chia sẻ (hàm get_shared_project phía máy chủ).
      // Mạng điện thoại chập chờn → thử lại tối đa 3 lần; lỗi mạng KHÁC với "không tìm thấy".
      let shared: any = null, z: any[] = [], failed = true
      for (let i = 0; i < 3; i++) {
        try {
          const [res, zz] = await Promise.all([
            supabase.rpc('get_shared_project', { p_token: token }),
            getZones().catch(() => []),
          ])
          if (!res.error) { shared = res.data; z = zz as any[]; failed = false; break }
        } catch {}
        await new Promise(r => setTimeout(r, 800 * (i + 1)))
      }
      if (failed) { setNetError(true); setLoading(false); return }
      // Hạng mục đã áp cấu hình của dự án (ẩn mục không dùng, có mục thêm riêng)
      const it = numberItems(((shared as any)?.items ?? []) as any[])
      const proj = (shared as any)?.project
      if (!proj) { setNotFound(true); setLoading(false); return }
      const pr = ((shared as any).progress ?? []) as any[]
      const gd = ((shared as any).gantt ?? []) as any[]
      setProject(proj); setZones(z); setItems(it as Item[])
      const pm: Record<string, Progress> = {}
      for (const p of pr) pm[(p as Progress).step_id] = p as Progress
      setProgressMap(pm)
      const gm: Record<string, GanttDate> = {}
      for (const g of gd) gm[(g as GanttDate).item_id] = g as GanttDate
      setGanttMap(gm)
      // Điều kiện liên quan (chỉ giữ giữa các mục đang hiển thị)
      const ids = new Set((it as any[]).map(x => x.id))
      setDeps((((shared as any).deps ?? []) as any[]).filter(d => ids.has(d.item_id) && ids.has(d.depends_on_item_id)))
      setQtyLogs((((shared as any).qty_logs ?? []) as any[]).map(l => ({ ...l, qty: Number(l.qty) })))
      const sb: Record<string, any> = {}
      for (const x of ((shared as any).sub_items ?? []) as any[]) sb[x.id] = x
      setSubById(sb)
      setLoading(false)
    }
    load()
  }, [])

  if (loading) return (
    <div style={{ display:'flex', alignItems:'center', justifyContent:'center',
      height:'100vh', background:'#0a0f1e', color:'#8899bb', flexDirection:'column', gap:12 }}>
      <div style={{ fontSize:40 }}>☀️</div><div>Đang tải...</div>
    </div>
  )

  if (netError) return (
    <div style={{ display:'flex', alignItems:'center', justifyContent:'center', textAlign:'center', padding:20,
      height:'100vh', background:'#0a0f1e', color:'#8899bb', flexDirection:'column', gap:12 }}>
      <div style={{ fontSize:40 }}>📶</div>
      <div style={{ fontSize:16, fontWeight:600, color:'#e8eaf0' }}>Lỗi kết nối</div>
      <div style={{ fontSize:12 }}>Không tải được dữ liệu, có thể do mạng yếu. Kiểm tra mạng rồi thử lại.</div>
      <button onClick={() => window.location.reload()} style={{ marginTop:6, padding:'10px 20px', borderRadius:10, border:'none',
        background:'#F5A623', color:'#0d1b3e', fontWeight:700, fontSize:13, cursor:'pointer' }}>🔄 Thử lại</button>
    </div>
  )

  if (notFound) return (
    <div style={{ display:'flex', alignItems:'center', justifyContent:'center',
      height:'100vh', background:'#0a0f1e', color:'#8899bb', flexDirection:'column', gap:12 }}>
      <div style={{ fontSize:40 }}>❌</div>
      <div style={{ fontSize:16, fontWeight:600, color:'#e8eaf0' }}>Không tìm thấy dự án</div>
      <div style={{ fontSize:12 }}>Link không đúng hoặc đã được đổi. Liên hệ nhà thầu để nhận link mới.</div>
    </div>
  )

  const tp    = totalPct(items, progressMap)
  const { elapsedDays: el, totalDays: total, startDate, endDate } = getProjectDates(items as any[], ganttMap)
  const today = new Date().toLocaleDateString('vi-VN',{day:'2-digit',month:'2-digit',year:'numeric'})
  const fmtD  = (d?: string|null) => d ? new Date(d).toLocaleDateString('vi-VN',{day:'2-digit',month:'2-digit'}) : '—'

  // Next week items
  const now = new Date()
  const daysToNextMon = now.getDay() === 0 ? 1 : 8 - now.getDay()
  const nextMon = new Date(now); nextMon.setDate(now.getDate() + daysToNextMon); nextMon.setHours(0,0,0,0)
  const nextSun = new Date(nextMon); nextSun.setDate(nextMon.getDate() + 6); nextSun.setHours(23,59,59,999)
  const nextMonStr = nextMon.toLocaleDateString('vi-VN',{day:'2-digit',month:'2-digit'})
  const nextSunStr = nextSun.toLocaleDateString('vi-VN',{day:'2-digit',month:'2-digit'})

  const doingItems = items.filter(it => { const p = itemPct(it, progressMap); return p > 0 && p < 1 })
  const now2 = new Date(); now2.setHours(0,0,0,0)
  const nextItems  = items.filter((it:any) => {
    const g = ganttMap[it.id]
    const pct = itemPct(it, progressMap)
    if (pct >= 1) return false

    if (it.group_type === 'A') {
      // Vật tư: chỉ hiện khi HT KH trong tuần tới hoặc đã trễ
      const endDate = g?.plan_end
      if (!endDate) return false
      const e = new Date(endDate); e.setHours(0,0,0,0)
      if (e < now2) return true // Trễ chưa xong
      return e >= nextMon && e <= nextSun
    } else {
      // Thi công B/C: hiện khi thời gian giao với tuần tới
      const s = g?.actual_start || g?.plan_start
      const e = g?.actual_end   || g?.plan_end
      if (!s) return false
      const sd = new Date(s); sd.setHours(0,0,0,0)
      const ed = e ? new Date(e) : sd; ed.setHours(0,0,0,0)
      return sd <= nextSun && ed >= nextMon
    }
  })

  const circ = 2*Math.PI*26, dash = circ*tp
  const pStatus = computeProjectStatus(items as any[], progressMap, ganttMap, deps,
    qtyItemForecast(items as any[], qtyLogs, ganttMap, subById))

  return (
    <div style={{ minHeight:'100vh', background:'#0a0f1e', color:'#e8eaf0',
      fontFamily:'system-ui,sans-serif', fontSize:13 }}>

      {/* HEADER */}
      <header style={{ background:'linear-gradient(135deg,#0d1b3e,#1a2d5a)',
        padding:'12px 16px', display:'flex', alignItems:'center',
        justifyContent:'space-between', borderBottom:'1px solid #ffffff12',
        position:'sticky', top:0, zIndex:50 }}>
        <div style={{ display:'flex', alignItems:'center', gap:8, minWidth:0, flex:1 }}>
          <BrandLogo size={38} />
          <div style={{ minWidth:0 }}>
            <div style={{ fontSize:13, fontWeight:700, color:'#fff',
              overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{project?.name}</div>
            <div style={{ fontSize:10, color:'#8899bb' }}>{project?.contractor}</div>
          </div>
        </div>
        <div style={{ display:'flex', alignItems:'center', gap:8, flexShrink:0, marginLeft:8 }}>
          <svg width="52" height="52" style={{ transform:'rotate(-90deg)' }}>
            <circle cx="26" cy="26" r="24" fill="none" stroke="#ffffff15" strokeWidth="5"/>
            <circle cx="26" cy="26" r="24" fill="none" stroke="#F5A623" strokeWidth="5"
              strokeDasharray={`${circ*tp} ${circ}`} strokeLinecap="round"/>
            <text x="26" y="26" fill="#e8eaf0" fontFamily="monospace" fontSize="11" fontWeight="700"
              textAnchor="middle" dominantBaseline="central"
              style={{ transform:'rotate(90deg)', transformBox:'fill-box' }}>
              {Math.round(tp*100)}%
            </text>
          </svg>
        </div>
      </header>

      {/* Badge */}
      <div style={{ background:'#185FA510', borderBottom:'1px solid #185FA530',
        padding:'5px 16px', display:'flex', justifyContent:'space-between',
        fontSize:10, color:'#60a5fa' }}>
        <span>🔒 Chế độ xem — Chủ đầu tư</span>
        <span style={{ color:'#8899bb' }}>📅 {today}</span>
      </div>

      <main style={{ padding:12, maxWidth:800, margin:'0 auto' }}>

        {/* Tổng tiến độ */}
        <div style={{ background:'linear-gradient(135deg,#0d1b3e,#1a2d5a)',
          border:'1px solid #F5A623', borderRadius:12, padding:'14px 16px',
          marginBottom:12, display:'flex', alignItems:'center',
          justifyContent:'space-between', gap:12, flexWrap:'wrap' }}>
          {/* Trái: % tiến độ */}
          <div style={{ flex:1, minWidth:140 }}>
            <div style={{ fontSize:10, color:'#8899bb', marginBottom:4 }}>TỔNG TIẾN ĐỘ DỰ ÁN</div>
            <div style={{ fontFamily:'monospace', fontSize:36, fontWeight:700,
              color:'#F5A623', lineHeight:1 }}>{fp(tp)}</div>
            <div style={{ fontSize:10, marginTop:6,
              color: el > total ? '#FF8888' : '#8899bb' }}>
              Ngày {el}/{total} · {el > total
                ? `🔴 Trễ tiến độ ${el - total} ngày`
                : el === total
                  ? '⏰ Hôm nay là ngày cuối'
                  : `Còn ${total - el} ngày`}
            </div>
            <div style={{ marginTop:8, height:6, background:'#ffffff15',
              borderRadius:3, overflow:'hidden' }}>
              <div style={{ height:'100%', width:`${tp*100}%`,
                background:'linear-gradient(90deg,#F5A623,#ff8c00)', borderRadius:3 }}/>
            </div>
          </div>
          {/* Phải: Thông tin dự án + vòng tròn % */}
          <div style={{ display:'flex', gap:16, alignItems:'center',
            borderLeft:'1px solid #ffffff15', paddingLeft:16 }}>
            {/* Vòng tròn tiến độ */}
            {(() => {
              const circ = 2*Math.PI*36, dash = circ*tp
              return (
                <svg width="84" height="84" style={{ transform:'rotate(-90deg)', flexShrink:0 }}>
                  <circle cx="42" cy="42" r="36" fill="none" stroke="#ffffff15" strokeWidth="7"/>
                  <circle cx="42" cy="42" r="36" fill="none" stroke="#F5A623" strokeWidth="7"
                    strokeDasharray={`${dash} ${circ}`} strokeLinecap="round"/>
                  <text x="42" y="42" fill="#F5A623" fontFamily="monospace"
                    fontSize="13" fontWeight="700"
                    textAnchor="middle" dominantBaseline="central"
                    style={{ transform:'rotate(90deg)', transformBox:'fill-box' }}>
                    {Math.round(tp*100)}%
                  </text>
                </svg>
              )
            })()}
            {/* Thông tin - 2 cột */}
            <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'6px 16px' }}>
              <div>
                <div style={{ fontSize:9, color:'#8899bb', marginBottom:2 }}>DỰ ÁN</div>
                <div style={{ fontSize:11, fontWeight:600, color:'#e8eaf0',
                  wordBreak:'break-word' as any }}>{project?.name}</div>
              </div>
              {(project as any)?.location && (
                <div>
                  <div style={{ fontSize:9, color:'#8899bb', marginBottom:2 }}>NHÀ MÁY</div>
                  <div style={{ fontSize:11, color:'#c8d8f0',
                    wordBreak:'break-word' as any }}>{(project as any).location}</div>
                </div>
              )}
              <div>
                <div style={{ fontSize:9, color:'#8899bb', marginBottom:2 }}>CHỦ ĐẦU TƯ</div>
                <div style={{ fontSize:11, color:'#c8d8f0',
                  wordBreak:'break-word' as any }}>{project?.client}</div>
              </div>
              <div>
                <div style={{ fontSize:9, color:'#8899bb', marginBottom:2 }}>NHÀ THẦU</div>
                <div style={{ fontSize:11, color:'#c8d8f0',
                  wordBreak:'break-word' as any }}>{project?.contractor}</div>
              </div>
              <div>
                <div style={{ fontSize:9, color:'#8899bb', marginBottom:2 }}>CẬP NHẬT</div>
                <div style={{ fontSize:11, color:'#60a5fa' }}>{today}</div>
              </div>
              {startDate && (
                <div>
                  <div style={{ fontSize:9, color:'#8899bb', marginBottom:2 }}>NGÀY BẮT ĐẦU</div>
                  <div style={{ fontSize:11, color:'#c8d8f0' }}>
                    {new Date(startDate).toLocaleDateString('vi-VN',{day:'2-digit',month:'2-digit',year:'numeric'})}
                  </div>
                </div>
              )}
              {endDate && (
                <div>
                  <div style={{ fontSize:9, color:'#8899bb', marginBottom:2 }}>NGÀY HOÀN THÀNH</div>
                  <div style={{ fontSize:11, color:'#c8d8f0' }}>
                    {new Date(endDate).toLocaleDateString('vi-VN',{day:'2-digit',month:'2-digit',year:'numeric'})}
                  </div>
                </div>
              )}
              <StatusField status={pStatus} />
            </div>
          </div>
        </div>

        <LateItems status={pStatus} />
        <RecoveryPlan status={pStatus} />

        {/* KPI 4 khu vực */}
        <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8, marginBottom:12 }}>
          {zones.map(z => {
            const pct = zonePct(z.id, items, progressMap)
            const st  = statusOf(pct)
            const c2  = 2*Math.PI*18, d2 = c2*pct
            return (
              <div key={z.id} style={{ background:'#0d1b3e', border:`1px solid ${z.color}`,
                borderRadius:10, padding:'10px 12px', position:'relative' }}>
                <div style={{ position:'absolute', top:0, left:0, right:0, height:3, background:z.color, borderRadius:'10px 10px 0 0' }}/>
                <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:4 }}>
                  <div style={{ fontSize:11, fontWeight:600, color:z.color }}>{z.label}</div>
                  <svg width="36" height="36" style={{ transform:'rotate(-90deg)', flexShrink:0 }}>
                    <circle cx="18" cy="18" r="16" fill="none" stroke="#ffffff18" strokeWidth="4"/>
                    <circle cx="18" cy="18" r="16" fill="none" stroke={z.color} strokeWidth="4"
                      strokeDasharray={`${d2} ${c2}`} strokeLinecap="round"/>
                    <text x="18" y="18" fill="#e8eaf0" fontSize="8" fontWeight="600"
                      textAnchor="middle" dominantBaseline="central"
                      style={{ transform:'rotate(90deg)', transformBox:'fill-box' }}>
                      {Math.round(pct*100)}%
                    </text>
                  </svg>
                </div>
                <div style={{ fontFamily:'monospace', fontSize:16, fontWeight:700, color:z.color }}>{fp(pct)}</div>
                <div style={{ fontSize:10, color: pct>=1?'#4ade80':pct>0?'#fbbf24':'#8899bb' }}>{st.l}</div>
              </div>
            )
          })}
        </div>

        {/* Bảng tiến độ - cuộn ngang */}
        <div style={{ fontSize:12, fontWeight:700, color:'#c0d0ef', marginBottom:8 }}>
          📋 Tiến độ từng hạng mục
        </div>

        {[
          { key:'A', label:'A. HẠNG MỤC VẬT TƯ',          color:'#E65100' },
          { key:'B', label:'B. HẠNG MỤC THI CÔNG',          color:'#1565C0' },
          { key:'C', label:'C. HẠNG MỤC ĐẤU NỐI VẬN HÀNH', color:'#2E7D32' },
        ].map(group => {
          const groupItems = items.filter((it:any) => it.group_type === group.key)
          if (groupItems.length === 0) return null
          return (
            <div key={group.key} style={{ marginBottom:10 }}>
              {/* Group header */}
              <div style={{ padding:'6px 10px', background:`${group.color}22`,
                border:`1px solid ${group.color}44`, borderRadius:'6px 6px 0 0',
                fontSize:10, fontWeight:700, color:group.color }}>
                {group.label}
              </div>
              {/* Table */}
              <div style={{ borderRadius:'0 0 8px 8px', border:'1px solid #ffffff10',
                borderTop:'none', overflowX:'auto', WebkitOverflowScrolling:'touch' as any }}>
                <div style={{ minWidth:520 }}>
                  {/* Header */}
                  <div style={{ display:'grid', gridTemplateColumns:'28px 2fr 65px 55px 55px 55px 80px',
                    padding:'7px 10px', background:'#1a2d5a',
                    fontSize:9, fontWeight:600, color:'#8899bb', gap:4 }}>
                    <span>#</span><span>Hạng mục</span><span>Khu vực</span>
                    <span style={{ textAlign:'center' }}>%</span>
                    <span style={{ textAlign:'center' }}>BD KH</span>
                    <span style={{ textAlign:'center' }}>HT KH</span>
                    <span style={{ textAlign:'center' }}>Trạng thái</span>
                  </div>
                  {/* Rows */}
                  {groupItems.map((it:any, idx:number) => {
                    const pct = itemPct(it, progressMap)
                    const z   = zones.find(zn => zn.id === it.zone_id)
                    const g   = ganttMap[it.id]
                    const allNA = ((it as any).steps ?? []).length > 0 && 
                      ((it as any).steps ?? []).every((s: any) => !!progressMap[s.id]?.is_na)
                    const st  = statusOf(pct, allNA)
                    return (
                      <div key={it.id} style={{ display:'grid',
                        gridTemplateColumns:'28px 2fr 65px 55px 55px 55px 80px',
                        padding:'6px 10px', gap:4, alignItems:'start',
                        background: idx%2===0 ? (z ? z.light+'18':'#ffffff08') : 'transparent',
                        borderTop:'1px solid #ffffff08' }}>
                        <span style={{ fontSize:10, fontWeight:700, color:'#8899bb' }}>{it.no ?? it.stt}</span>
                        <span style={{ fontSize:11, color:'#c8d8f0',
                          wordBreak:'break-word' as any, lineHeight:1.4 }}>{it.name}</span>
                        <span style={{ fontSize:9, color:z?.color,
                          overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{z?.label}</span>
                        <span style={{ fontSize:10, fontFamily:'monospace', textAlign:'center', fontWeight:700,
                          color: pct>=1?'#4ade80':pct>0?'#fbbf24':'#8899bb' }}>{fp(pct)}</span>
                        <span style={{ fontSize:9, color:'#8899bb', textAlign:'center' }}>{it.group_type === 'A' ? '—' : fmtD(g?.plan_start)}</span>
                        <span style={{ fontSize:9, color:'#60a5fa', textAlign:'center' }}>{fmtD(g?.plan_end)}</span>
                        <span style={{ fontSize:9, textAlign:'center',
                          color: pct>=1?'#4ade80':pct>0?'#fbbf24':'#8899bb' }}>{st.l}</span>
                      </div>
                    )
                  })}
                  {/* Tổng nhóm */}
                  <div style={{ display:'grid', gridTemplateColumns:'28px 2fr 65px 55px 55px 55px 80px',
                    padding:'6px 10px', gap:4, alignItems:'center',
                    background:`${group.color}22`, borderTop:`1px solid ${group.color}44` }}>
                    <span/><span style={{ fontSize:10, fontWeight:700, color:group.color }}>Tổng nhóm</span>
                    <span/>
                    <span style={{ fontSize:11, fontFamily:'monospace', textAlign:'center',
                      fontWeight:700, color:group.color }}>
                      {fp(groupItems.reduce((s:number,it:any)=>s+itemPct(it,progressMap)*it.weight,0)/
                         groupItems.reduce((s:number,it:any)=>s+it.weight,0))}
                    </span>
                    <span/><span/><span/>
                  </div>
                </div>
              </div>
            </div>
          )
        })}

                {/* Đang thực hiện */}
        {doingItems.length > 0 && (
          <div style={{ marginTop:14 }}>
            <div style={{ fontSize:12, fontWeight:700, color:'#c0d0ef', marginBottom:8,
              display:'flex', alignItems:'center', gap:6 }}>
              <span style={{ background:'#fbbf24', width:8, height:8, borderRadius:'50%', display:'inline-block' }}/>
              🔄 Đang thực hiện ({doingItems.length})
            </div>
            <div style={{ borderRadius:8, border:'1px solid #ffffff10',
              overflowX:'auto', WebkitOverflowScrolling:'touch' as any }}>
              <div style={{ minWidth:380 }}>
                <div style={{ display:'grid', gridTemplateColumns:'32px 1fr 60px 1fr 52px',
                  padding:'6px 10px', background:'#1a2d5a',
                  fontSize:9, fontWeight:600, color:'#8899bb', gap:4 }}>
                  <span>#</span><span>Hạng mục</span><span>Khu vực</span>
                  <span>Tiến độ</span><span style={{ textAlign:'center' }}>HT KH</span>
                </div>
                {doingItems.map((it, idx) => {
                  const pct = itemPct(it, progressMap)
                  const z   = zones.find(zn => zn.id === it.zone_id)
                  const g   = ganttMap[it.id]
                  return (
                    <div key={it.id} style={{ display:'grid',
                      gridTemplateColumns:'32px 1fr 60px 1fr 52px',
                      padding:'6px 10px', gap:4, alignItems:'center',
                      background: idx%2===0 ? '#fbbf2412' : 'transparent',
                      borderTop:'1px solid #ffffff08' }}>
                      <span style={{ fontSize:10, color:'#8899bb' }}>{it.no ?? it.stt}</span>
                      <span style={{ fontSize:11, color:'#c8d8f0',
                        overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{it.name}</span>
                      <span style={{ fontSize:9, color:z?.color }}>{z?.label}</span>
                      <div style={{ display:'flex', alignItems:'center', gap:4 }}>
                        <div style={{ flex:1, height:4, background:'#ffffff15', borderRadius:2, overflow:'hidden' }}>
                          <div style={{ height:'100%', width:`${pct*100}%`, background:'#fbbf24', borderRadius:2 }}/>
                        </div>
                        <span style={{ fontSize:9, color:'#fbbf24', flexShrink:0, fontFamily:'monospace' }}>{fp(pct)}</span>
                      </div>
                      <span style={{ fontSize:9, color:'#60a5fa', textAlign:'center' }}>{fmtD(g?.plan_end)}</span>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        )}

        {/* Tuần tới */}
        <div style={{ marginTop:14 }}>
          <div style={{ fontSize:12, fontWeight:700, color:'#c0d0ef', marginBottom:8,
            display:'flex', alignItems:'center', gap:6 }}>
            <span style={{ background:'#60a5fa', width:8, height:8, borderRadius:'50%', display:'inline-block' }}/>
            📋 Công việc tuần tới ({nextMonStr} - {nextSunStr})
          </div>
          {nextItems.length > 0 ? (
            <div style={{ borderRadius:8, border:'1px solid #ffffff10',
              overflowX:'auto', WebkitOverflowScrolling:'touch' as any }}>
              <div style={{ minWidth:340 }}>
                <div style={{ display:'grid', gridTemplateColumns:'32px 1fr 60px 52px 52px',
                  padding:'6px 10px', background:'#1a2d5a',
                  fontSize:9, fontWeight:600, color:'#8899bb', gap:4 }}>
                  <span>#</span><span>Hạng mục</span><span>Khu vực</span>
                  <span style={{ textAlign:'center' }}>BD KH</span>
                  <span style={{ textAlign:'center' }}>HT KH</span>
                </div>
                {nextItems.map((it, idx) => {
                  const z = zones.find(zn => zn.id === it.zone_id)
                  const g = ganttMap[it.id]
                  return (
                    <div key={it.id} style={{ display:'grid',
                      gridTemplateColumns:'32px 1fr 60px 52px 52px',
                      padding:'6px 10px', gap:4, alignItems:'center',
                      background: idx%2===0 ? '#60a5fa10' : 'transparent',
                      borderTop:'1px solid #ffffff08' }}>
                      <span style={{ fontSize:10, color:'#8899bb' }}>{it.no ?? it.stt}</span>
                      <span style={{ fontSize:11, color:'#c8d8f0',
                        overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{it.name}</span>
                      <span style={{ fontSize:9, color:z?.color }}>{z?.label}</span>
                      <span style={{ fontSize:9, color:'#8899bb', textAlign:'center' }}>{it.group_type === 'A' ? '—' : fmtD(g?.plan_start)}</span>
                      <span style={{ fontSize:9, color:'#60a5fa', textAlign:'center' }}>{fmtD(g?.plan_end)}</span>
                    </div>
                  )
                })}
              </div>
            </div>
          ) : (
            <div style={{ padding:'10px 14px', borderRadius:8, fontSize:11,
              background:'#ffffff08', color:'#8899bb', border:'1px solid #ffffff10' }}>
              ✅ Không có công việc nào trong tuần tới
            </div>
          )}
        </div>

        <div style={{ textAlign:'center', marginTop:20, fontSize:10, color:'#ffffff25' }}>
          HTE Managed Services · Solar Tiến Độ · Chỉ xem
        </div>
      </main>
    </div>
  )
}
