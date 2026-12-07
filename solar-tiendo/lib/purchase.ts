// PHÂN HỆ MUA HÀNG — tính hạn & cảnh báo cho từng vật tư
//   Ngày giao hàng (cần có tại dự án) = HT kế hoạch của hạng mục vật tư, do bên THI CÔNG nhập
//   Hạn đặt hàng = ngày giao − (gia công + vận chuyển), thời gian do bên MUA HÀNG nhập
//   Dự kiến giao = (đã đặt: ngày đặt thực tế; chưa đặt và đã quá hạn: hôm nay) + gia công + vận chuyển
import { addDays, diffDays } from './schedule'
import { todayVN } from './qty'

export type PStep = { id: string; project_id: string; item_id: string; name: string; sort: number
  kind: 'order' | 'delivery' | null; is_done: boolean; done_date: string | null; note: string | null }
export type PLead = { make_days: number | null; ship_days: number | null }

export type PurchaseInfo = {
  need: string | null              // ngày giao hàng tới dự án (KH thi công)
  lead: number | null              // gia công + vận chuyển
  orderDeadline: string | null     // hạn đặt hàng
  orderDone: boolean; orderDate: string | null
  deliveryDone: boolean; deliveryDate: string | null
  received: boolean                // thi công đã kiểm tra & nhập hàng (có ngày nhập thực tế)
  expected: string | null          // dự kiến giao
  lateOrderDays: number            // >0: trễ đặt hàng
  lateDeliveryDays: number         // >0: dự kiến / đã giao trễ so với ngày cần
  state: 'done' | 'late' | 'warn' | 'ok' | 'nodate'
  label: string
}

export const TEMPLATES = [
  { key: 'full',   label: 'Đầy đủ',  desc: 'Danh sách → Báo giá → Ký HĐ → Tạm ứng (mốc đặt hàng) → Thanh toán → Giao hàng' },
  { key: 'retail', label: 'Mua lẻ',  desc: 'Báo giá → Thanh toán (mốc đặt hàng) → Giao hàng' },
  { key: 'credit', label: 'Công nợ', desc: 'Báo giá → Ký HĐ (mốc đặt hàng) → Giao hàng → Thanh toán công nợ' },
]

export function purchaseInfo(steps: PStep[], lead: PLead | undefined, gantt: any, today = todayVN()): PurchaseInfo {
  const need = gantt?.plan_end ?? null
  const L = lead && (lead.make_days != null || lead.ship_days != null)
    ? (lead.make_days ?? 0) + (lead.ship_days ?? 0) : null
  const o = steps.find(s => s.kind === 'order'), d = steps.find(s => s.kind === 'delivery')
  const orderDone = !!o?.is_done, deliveryDone = !!d?.is_done
  const orderDate = orderDone ? (o?.done_date ?? null) : null
  const deliveryDate = deliveryDone ? (d?.done_date ?? null) : null
  const orderDeadline = need && L != null ? addDays(need, -L) : null
  const received = !!gantt?.actual_end

  let expected: string | null = null
  if (deliveryDone) expected = deliveryDate
  else if (L != null) {
    if (orderDone && orderDate) expected = addDays(orderDate, L)
    else if (orderDeadline) expected = orderDeadline < today ? addDays(today, L) : need
  }
  if (!deliveryDone && expected && need && expected < today && today > need) expected = today

  const lateOrderDays = !orderDone && orderDeadline && today > orderDeadline ? diffDays(orderDeadline, today) : 0
  let lateDeliveryDays = 0
  if (need) {
    if (deliveryDone && deliveryDate) lateDeliveryDays = Math.max(0, diffDays(need, deliveryDate))
    else if (expected) lateDeliveryDays = Math.max(0, diffDays(need, expected))
    else if (today > need) lateDeliveryDays = diffDays(need, today)
  }

  let state: PurchaseInfo['state'] = 'ok', label = ''
  if (!need) { state = 'nodate'; label = 'Thi công chưa có ngày giao hàng' }
  else if (deliveryDone) {
    state = 'done'; label = lateDeliveryDays > 0 ? `Đã giao (trễ ${lateDeliveryDays} ngày)` : 'Đã giao'
  } else if (lateOrderDays > 0) { state = 'late'; label = `Trễ đặt hàng ${lateOrderDays} ngày` }
  else if (lateDeliveryDays > 0) { state = 'late'; label = orderDone ? `Dự kiến giao trễ ${lateDeliveryDays} ngày` : `Trễ giao hàng ${lateDeliveryDays} ngày` }
  else if (L == null) { state = 'warn'; label = 'Chưa nhập thời gian gia công / vận chuyển' }
  else if (!orderDone && orderDeadline) {
    const left = diffDays(today, orderDeadline)
    state = left <= 7 ? 'warn' : 'ok'
    label = left === 0 ? 'Hạn đặt hàng hôm nay' : `Còn ${left} ngày tới hạn đặt hàng`
  } else if (orderDone) {
    const left = diffDays(today, need)
    state = left <= 3 ? 'warn' : 'ok'
    label = left >= 0 ? `Đã đặt · còn ${left} ngày tới hạn giao` : 'Đã đặt'
  }
  return { need, lead: L, orderDeadline, orderDone, orderDate, deliveryDone, deliveryDate, received,
           expected, lateOrderDays, lateDeliveryDays, state, label }
}

export const STATE_COLOR: Record<PurchaseInfo['state'], string> = {
  done: '#4ade80', late: '#FF8888', warn: '#fbbf24', ok: '#60a5fa', nodate: '#8899bb',
}
