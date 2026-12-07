// PHÂN HỆ MUA HÀNG — 5 bước chuẩn (bước 6 "Kiểm tra & nhập hàng" do thi công tick)
//   Ngày đặt hàng KH  = BĐ kế hoạch của hạng mục vật tư (thi công nhập)
//   Ngày cần hàng     = HT kế hoạch của hạng mục vật tư (thi công nhập)
//   Hàng tới dự kiến  = ngày tick "Giao hàng" + thời gian vận chuyển (mua hàng chọn)
import { addDays, diffDays } from './schedule'
import { todayVN } from './qty'

export type Kind = 'list' | 'order' | 'advance' | 'payment' | 'delivery'
export const KINDS: { kind: Kind; label: string; short: string }[] = [
  { kind: 'list',     label: 'Lập danh sách', short: 'Danh sách' },
  { kind: 'order',    label: 'Đặt hàng',      short: 'Đặt hàng' },
  { kind: 'advance',  label: 'Tạm ứng',       short: 'Tạm ứng' },
  { kind: 'payment',  label: 'Thanh toán',    short: 'Thanh toán' },
  { kind: 'delivery', label: 'Giao hàng',     short: 'Giao hàng' },
]
export const KIND_STEP_NAME: Record<Kind, string> = {
  list: 'Lập danh sách', order: 'Đặt hàng', advance: 'Tạm ứng', payment: 'Thanh toán', delivery: 'Giao hàng',
}
export type PState = Partial<Record<Kind, { done: boolean; date: string | null; transport?: number | null }>>

export type PurchaseInfo = {
  orderPlan: string | null; need: string | null
  ordered: boolean; orderDate: string | null
  delivered: boolean; deliveryDate: string | null; transport: number | null
  received: boolean; eta: string | null
  lateOrderDays: number            // đặt hàng trễ (đang trễ hoặc đã đặt muộn hơn KH)
  lateArriveDays: number           // hàng tới dự kiến trễ so với ngày cần
  pay: 'paid' | 'debt' | 'none'    // đã thanh toán / còn công nợ (tạm ứng + đã giao, chưa thanh toán)
  state: 'done' | 'late' | 'warn' | 'ok' | 'nodate'
  label: string
}

export function purchaseInfo(ps: PState, gantt: any, today = todayVN()): PurchaseInfo {
  const orderPlan = gantt?.plan_start ?? null, need = gantt?.plan_end ?? null
  const ordered = !!ps.order?.done, delivered = !!ps.delivery?.done
  const orderDate = ordered ? ps.order?.date ?? null : null
  const deliveryDate = delivered ? ps.delivery?.date ?? null : null
  const transport = delivered ? (ps.delivery?.transport ?? null) : null
  const received = !!gantt?.actual_end
  const eta = delivered && deliveryDate ? addDays(deliveryDate, transport ?? 0) : null

  let lateOrderDays = 0
  if (orderPlan) {
    if (ordered && orderDate) lateOrderDays = Math.max(0, diffDays(orderPlan, orderDate))
    else if (!ordered && today > orderPlan) lateOrderDays = diffDays(orderPlan, today)
  }
  let lateArriveDays = 0
  if (need && !received) {
    if (eta) lateArriveDays = Math.max(0, diffDays(need, eta))
    else if (today > need) lateArriveDays = diffDays(need, today)
  }
  const pay: PurchaseInfo['pay'] = ps.payment?.done ? 'paid' : ps.advance?.done && delivered ? 'debt' : 'none'

  let state: PurchaseInfo['state'] = 'ok', label = ''
  if (received) { state = 'done'; label = 'Đã nhập hàng tại dự án' }
  else if (!need) { state = 'nodate'; label = 'Thi công chưa có ngày cần hàng' }
  else if (lateArriveDays > 0) { state = 'late'; label = delivered ? `Hàng tới dự kiến trễ ${lateArriveDays} ngày` : `Trễ giao hàng ${lateArriveDays} ngày` }
  else if (!ordered && lateOrderDays > 0) { state = 'late'; label = `Trễ đặt hàng ${lateOrderDays} ngày` }
  else if (delivered) { state = 'ok'; label = `Đang giao · tới ${fmt(eta)}` }
  else if (!ordered && orderPlan) {
    const left = diffDays(today, orderPlan)
    state = left <= 7 ? 'warn' : 'ok'
    label = left === 0 ? 'Hạn đặt hàng hôm nay' : `Còn ${left} ngày tới hạn đặt hàng`
  } else if (ordered) {
    const left = diffDays(today, need)
    state = left <= 3 ? 'warn' : 'ok'
    label = `Đã đặt · còn ${left} ngày tới ngày cần hàng`
  }
  return { orderPlan, need, ordered, orderDate, delivered, deliveryDate, transport, received, eta,
           lateOrderDays, lateArriveDays, pay, state, label }
}

// Trạng thái mua hàng đọc từ TIẾN ĐỘ THI CÔNG (5 bước đã đồng bộ) — dùng cho bên thi công
export function stateFromProgress(item: any, progressMap: Record<string, any>, gantt: any): PState {
  const out: PState = {}
  for (const k of KINDS) {
    const st = (item.steps ?? []).find((s: any) => s.name === KIND_STEP_NAME[k.kind])
    const p = st ? progressMap[st.id] : null
    out[k.kind] = { done: !!p?.is_done, date: p?.done_at ? String(p.done_at).slice(0, 10) : null }
  }
  if (out.delivery?.done && gantt?.purchase_eta && out.delivery.date)
    out.delivery.transport = diffDays(out.delivery.date, gantt.purchase_eta)
  return out
}

export const STATE_COLOR: Record<PurchaseInfo['state'], string> = {
  done: '#4ade80', late: '#FF8888', warn: '#fbbf24', ok: '#60a5fa', nodate: '#8899bb',
}
function fmt(d: string | null) { if (!d) return '—'; const [, m, dd] = d.split('-'); return `${dd}/${m}` }
