// TRẠNG THÁI DỰ ÁN — đúng tiến độ / trễ bao nhiêu ngày (theo ngày COD dự kiến)
//
// 1) Dự báo (đi xuôi theo chuỗi điều kiện liên quan):
//    - Mục đã xong: giữ ngày HT thực tế (không có → HT kế hoạch, tối đa hôm nay)
//    - Thi công chưa xong: số ngày còn lại = số ngày KH × (1 − %); không được bắt đầu trước hôm nay
//        + đang làm: xong = max(HT KH, hôm nay + ngày còn lại − 1)
//        + chưa làm: BD = max(BD KH, hôm nay, ngày mục chờ cho phép) → HT = BD + số ngày KH − 1
//    - Vật tư chưa có hàng: đã đặt → có hàng = max(ngày có hàng KH, hôm nay);
//                           chưa đặt → đặt = max(BD KH, hôm nay), có hàng = đặt + số ngày đặt hàng
//    COD dự kiến = ngày HT muộn nhất của mục COD và các mục phải xong trước COD.
//    Số ngày trễ = COD dự kiến − COD kế hoạch.
// 2) Phân tích bắt kịp (đi ngược từ COD kế hoạch): hạn chót HT của từng mục.
//    Mục nào dự kiến xong sau hạn chót → liệt kê; so số ngày còn lại với số ngày có thể làm
//    (từ hôm nay / từ khi các mục trước xong đúng hạn chót) để đánh giá khả năng rút ngắn.
import { addDays, diffDays, Dep } from './schedule'
import { itemPct, isItemNA } from './calc'
import { orderInfo } from './order'
import { todayVN } from './qty'

export type RecoveryRow = {
  item: any
  pct: number
  forecastEnd: string           // dự kiến xong (nếu không tăng tốc)
  deadline: string              // phải xong trước (hạn chót)
  remaining: number             // số ngày làm còn lại theo năng suất KH
  window: number                // số ngày có thể làm tới hạn chót
  ratio: number                 // remaining / window (cần tăng tốc bao nhiêu lần)
  level: 'ok' | 'push' | 'hard' | 'no' | 'material'
  note: string
}

export type LateRow = {
  item: any; pct: number; planStart: string; planEnd: string; forecastEnd: string
  days: number                  // số ngày trễ so với HT kế hoạch
  reason: string
}

export type ProjectStatus = {
  state: 'none' | 'done' | 'on' | 'late'
  planEnd: string | null
  forecastEnd: string | null
  delayDays: number
  lateItems: number             // số mục đang trễ so với KH
  late: LateRow[]               // danh sách hạng mục trễ (dự kiến xong sau HT kế hoạch)
  recovery: RecoveryRow[]
  feasible: boolean | null
  summary: string
}

const maxD = (...a: (string | null | undefined)[]) => a.filter(Boolean).sort().pop() as string | undefined

export function computeProjectStatus(items: any[], progressMap: Record<string, any>,
  ganttMap: Record<string, any>, deps: Dep[], qtyForecast: Record<string, string> = {}, today = todayVN()): ProjectStatus {

  const byId: Record<string, any> = {}
  for (const it of items) byId[it.id] = it
  const offsetOf = (pre: any, d: Dep) =>
    ((pre?.group_type ?? 'B') === 'A' || d.same_day ? 0 : 1) + Math.max(0, d.lag_days ?? 0)
  const preds: Record<string, Dep[]> = {}, succs: Record<string, Dep[]> = {}
  for (const d of deps) {
    if (!byId[d.item_id] || !byId[d.depends_on_item_id]) continue
    ;(preds[d.item_id] ??= []).push(d); (succs[d.depends_on_item_id] ??= []).push(d)
  }

  // ---- thông tin cơ bản từng mục
  type Info = { done: boolean; skip: boolean; pct: number; ps?: string; pe?: string; dur: number; rem: number; isA: boolean; ordered: boolean; byQty: boolean }
  const info: Record<string, Info> = {}
  for (const it of items) {
    const g = ganttMap[it.id] ?? {}
    const pct = itemPct(it, progressMap)
    const na = isItemNA(it, progressMap)
    const isA = (it.group_type ?? 'B') === 'A'
    const ps = g.plan_start ?? undefined, pe = g.plan_end ?? undefined
    const dur = ps && pe ? Math.max(1, diffDays(ps, pe) + 1) : 0
    const done = pct >= 1 || !!g.actual_end
    const ordered = isA ? !!orderInfo(it, progressMap, ganttMap, today)?.ordered : false
    // Đang làm + có nhập khối lượng → số ngày còn lại theo năng suất THỰC TẾ 7 ngày (giống bảng Khối lượng)
    const qf = !done && !isA && (pct > 0 || g.actual_start) ? qtyForecast[it.id] : undefined
    const rem = done ? 0 : isA ? (ordered ? 0 : dur)
      : qf ? Math.max(1, diffDays(today, qf) + 1)
      : Math.max(1, Math.ceil(dur * (1 - pct) - 1e-9))
    info[it.id] = { done, skip: na || !ps || !pe, pct, ps, pe, dur, rem, isA, ordered, byQty: !!qf }
  }

  // ---- COD kế hoạch
  const cod = items.find(it => it.stt === 55)
  let planEnd: string | null = cod ? (ganttMap[cod.id]?.plan_end ?? null) : null
  if (!planEnd) for (const it of items) { const pe = info[it.id].pe; if (pe && (!planEnd || pe > planEnd)) planEnd = pe }
  if (!planEnd) return { state: 'none', planEnd: null, forecastEnd: null, delayDays: 0, lateItems: 0, late: [], recovery: [], feasible: null, summary: '' }

  const inScope = (id: string) => !info[id].skip && info[id].pe! <= planEnd!

  // ---- 1) dự báo đi xuôi (lặp tới khi ổn định)
  // k = hệ số tăng tốc thi công (1 = năng suất kế hoạch; >1 = tăng ca/nhân công, được làm sớm hơn KH)
  const runForward = (k: number) => {
    const fs: Record<string, string> = {}, fe: Record<string, string> = {}
    const step = (id: string) => {
      const it = byId[id], f = info[id], g = ganttMap[id] ?? {}
      if (f.skip) return
      if (f.done) {
        fs[id] = g.actual_start ?? f.ps!
        fe[id] = g.actual_end ?? (f.pe! <= today ? f.pe! : today)
        return
      }
      let depMin: string | undefined
      for (const d of preds[id] ?? []) {
        const pe = fe[d.depends_on_item_id]; if (!pe) continue
        const e = addDays(pe, offsetOf(byId[d.depends_on_item_id], d))
        if (!depMin || e > depMin) depMin = e
      }
      if (f.isA) {
        if (f.ordered) {
          // Đã đặt: hàng tới dự kiến = ngày tick Giao hàng + vận chuyển (mua hàng); không sớm hơn KH, không trước hôm nay
          fs[id] = g.actual_start ?? f.ps!
          fe[id] = maxD(f.pe, today, g.purchase_eta)!
        } else {
          // Chưa đặt: đặt từ max(ngày đặt KH, hôm nay), giữ nguyên khoảng đặt hàng → có hàng của kế hoạch
          const o = maxD(f.ps, today)!; fs[id] = o; fe[id] = addDays(o, diffDays(f.ps!, f.pe!))
        }
        return
      }
      const started = f.pct > 0 || !!g.actual_start
      if (started) {
        const s = maxD(today, depMin)!
        fs[id] = g.actual_start ?? f.ps!
        const e = addDays(s, Math.ceil(f.rem / k) - 1)
        fe[id] = k > 1 || f.byQty ? e : maxD(f.pe, e)!
      } else {
        const s = k > 1 ? maxD(today, depMin)! : maxD(f.ps, today, depMin)!
        fs[id] = s; fe[id] = addDays(s, Math.ceil(f.dur / k) - 1)
      }
    }
    for (let pass = 0; pass < 60; pass++) {
      const before = JSON.stringify(fe)
      for (const it of items) step(it.id)
      if (JSON.stringify(fe) === before) break
    }
    return fe
  }
  const fe = runForward(1)
  const endOf = (m: Record<string, string>) => {
    let e = planEnd!
    for (const it of items) if (inScope(it.id) && m[it.id] && m[it.id] > e) e = m[it.id]
    return e
  }

  // Các mục phải xong trước / cùng COD (HT KH ≤ COD KH) quyết định ngày hoàn thành dự kiến
  const forecastEnd = endOf(fe)
  const delayDays = Math.max(0, diffDays(planEnd, forecastEnd))
  const allDone = items.every(it => info[it.id].skip || info[it.id].done)
  // Hạng mục trễ: chưa xong và dự kiến xong sau HT kế hoạch
  const late: LateRow[] = []
  for (const it of items) {
    const f = info[it.id], g = ganttMap[it.id] ?? {}
    if (f.skip || f.done || !fe[it.id] || fe[it.id] <= f.pe!) continue
    const started = f.pct > 0 || !!g.actual_start
    let reason: string
    if (f.isA) reason = !f.ordered ? `Chưa đặt hàng (KH đặt ${fmtS(f.ps!)})` : g.purchase_eta ? `Đang giao · hàng tới dự kiến ${fmtS(g.purchase_eta)}` : 'Đã đặt hàng, chưa giao'
    else if (started) reason = f.pe! < today ? 'Quá hạn hoàn thành' : f.byQty ? 'Đang làm chậm (theo năng suất thực tế 7 ngày)' : 'Đang làm chậm so với kế hoạch'
    else if (f.ps! < today) reason = `Chưa bắt đầu (KH bắt đầu ${fmtS(f.ps!)})`
    else reason = 'Bị dời do hạng mục trước chậm'
    late.push({ item: it, pct: f.pct, planStart: f.ps!, planEnd: f.pe!, forecastEnd: fe[it.id], days: diffDays(f.pe!, fe[it.id]), reason })
  }
  late.sort((a, b) => b.days - a.days || a.planEnd.localeCompare(b.planEnd))
  const lateItems = late.length

  if (allDone) {
    const codEnd = cod ? (ganttMap[cod.id]?.actual_end ?? null) : null
    return { state: 'done', planEnd, forecastEnd: codEnd ?? forecastEnd, delayDays: codEnd ? Math.max(0, diffDays(planEnd, codEnd)) : 0,
             lateItems: 0, late: [], recovery: [], feasible: null, summary: 'Dự án đã hoàn thành' }
  }
  if (delayDays === 0) {
    return { state: 'on', planEnd, forecastEnd: planEnd, delayDays: 0, lateItems, late, recovery: [], feasible: true,
             summary: lateItems ? `${lateItems} hạng mục chậm so với kế hoạch nhưng chưa ảnh hưởng ngày hoàn thành` : '' }
  }

  // ---- 2) hạn chót đi ngược từ COD kế hoạch
  const lf: Record<string, string> = {}
  for (const it of items) if (inScope(it.id) && !info[it.id].done) lf[it.id] = planEnd
  const lsOf = (id: string) => info[id].isA ? lf[id] : addDays(lf[id], -(Math.max(1, info[id].rem) - 1))
  for (let pass = 0; pass < 60; pass++) {
    let changed = false
    for (const d of deps) {
      const x = d.item_id, y = d.depends_on_item_id
      if (!lf[x] || !lf[y]) continue
      const need = addDays(lsOf(x), -offsetOf(byId[y], d))
      if (need < lf[y]) { lf[y] = need; changed = true }
    }
    if (!changed) break
  }

  const rows: RecoveryRow[] = []
  for (const it of items) {
    const id = it.id, f = info[id]
    if (!lf[id] || !fe[id] || fe[id] <= lf[id]) continue
    let start = today
    for (const d of preds[id] ?? []) {
      const y = d.depends_on_item_id; if (info[y]?.done || !fe[y]) continue
      const ye = lf[y] && fe[y] > lf[y] ? lf[y] : fe[y]
      const e = addDays(ye, offsetOf(byId[y], d)); if (e > start) start = e
    }
    if (f.isA) {
      const od = diffDays(f.ps!, f.pe!)
      const lastOrder = addDays(lf[id], -od)
      const canOrder = !f.ordered && lastOrder >= today
      rows.push({ item: it, pct: f.pct, forecastEnd: fe[id], deadline: lf[id], remaining: 0, window: 0, ratio: 0,
        level: canOrder ? 'ok' : 'material',
        note: canOrder ? `Đặt hàng chậm nhất ${fmt(lastOrder)} để có hàng đúng hạn`
            : f.ordered ? 'Vật tư không rút ngắn được — làm việc với NCC để giao sớm'
            : 'Đặt hàng ngay vẫn không kịp — làm việc với NCC để giao sớm' })
      continue
    }
    const window = diffDays(start, lf[id]) + 1
    const ratio = window > 0 ? f.rem / window : Infinity
    const level: RecoveryRow['level'] = window <= 0 ? 'no' : ratio <= 1 ? 'ok' : ratio <= 1.5 ? 'push' : ratio <= 2 ? 'hard' : 'no'
    const note = level === 'ok' ? 'Kịp nếu các hạng mục trước xong đúng hạn chót'
      : level === 'push' ? `Cần tăng tốc ×${ratio.toFixed(1)} (tăng ca / thêm nhân công)`
      : level === 'hard' ? `Cần tăng tốc ×${ratio.toFixed(1)} — khó, phải tăng cường mạnh`
      : window <= 0 ? 'Đã quá hạn chót — phải bù ở các hạng mục sau' : `Cần tăng tốc ×${ratio.toFixed(1)} — không khả thi`
    rows.push({ item: it, pct: f.pct, forecastEnd: fe[id], deadline: lf[id], remaining: f.rem, window, ratio, level, note })
  }
  rows.sort((a, b) => a.deadline.localeCompare(b.deadline) || (a.item.sort_order ?? 0) - (b.item.sort_order ?? 0))

  // Khả năng bắt kịp: tìm hệ số tăng tốc nhỏ nhất (×1.1 … ×1.5) cho các hạng mục thi công còn lại
  // để COD dự kiến không trễ. Có → hạn chót lấy theo lịch đã tăng tốc đó.
  let kmin: number | null = null, feK: Record<string, string> | null = null
  for (const k of [1.1, 1.2, 1.3, 1.4, 1.5]) {
    const m = runForward(k)
    if (endOf(m) <= planEnd) { kmin = k; feK = m; break }
  }
  const feasible = kmin != null
  if (feasible && feK) {
    for (const r of rows) {
      const id = r.item.id
      if (feK[id] && feK[id] > r.deadline) r.deadline = feK[id]
      const f = info[id], started = f.pct > 0 || !!ganttMap[id]?.actual_start
      const work = started ? f.rem : f.dur
      if (r.forecastEnd <= r.deadline || f.isA || Math.ceil(work / kmin!) === work) {
        if (r.forecastEnd <= r.deadline || !f.isA) {
          r.level = 'ok'
          r.note = f.isA ? 'Vật tư về đúng dự kiến là kịp' : 'Kịp nếu các hạng mục trước xong đúng hạn'
        }
        continue
      }
      r.level = 'push'; r.ratio = kmin!
      r.note = `Cần tăng tốc ×${kmin!.toFixed(1)} (tăng ca / thêm nhân công) để xong trước hạn`
    }
  }
  const bestEnd = endOf(runForward(1.5))
  const bestDelay = Math.max(0, diffDays(planEnd, bestEnd))
  const summary = feasible
    ? `Có thể bắt kịp tiến độ hoàn thành ${fmt(planEnd)} nếu các hạng mục dưới đây xong đúng hạn (tăng tốc khoảng ×${kmin!.toFixed(1)})`
    : `Khó bắt kịp tiến độ — dù tăng tốc tối đa ×1.5 vẫn trễ khoảng ${bestDelay} ngày (dự kiến ${fmt(bestEnd)}); nếu giữ tốc độ hiện tại: ${fmt(forecastEnd)}`
  return { state: 'late', planEnd, forecastEnd, delayDays, lateItems, late, recovery: rows, feasible, summary }
}

function fmtS(d: string) { const [, m, dd] = d.split('-'); return `${dd}/${m}` }
function fmt(d: string) { const [y, m, dd] = d.split('-'); return `${dd}/${m}/${y}` }
