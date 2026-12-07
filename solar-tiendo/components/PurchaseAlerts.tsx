'use client'
// Cảnh báo MUA HÀNG cho bên THI CÔNG (chỉ khi dự án bật đồng bộ): vật tư mua hàng đang trễ
// và các hạng mục thi công có thể bị ảnh hưởng. Không chỉnh kế hoạch — chỉ để 2 bên cùng đốc thúc.
import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { purchaseInfo, PurchaseInfo } from '@/lib/purchase'
import { fmtVN } from '@/lib/schedule'

export type PurchaseAlert = { item: any; info: PurchaseInfo; affected: { item: any; start: string | null }[] }

export function usePurchaseAlerts(projectId: string, enabled: boolean, items: any[], ganttMap: Record<string, any>, deps: any[]) {
  const [alerts, setAlerts] = useState<PurchaseAlert[]>([])
  useEffect(() => {
    if (!projectId || !enabled || !items.length) { setAlerts([]); return }
    supabase.rpc('purchase_summary', { pid: projectId }).then(({ data }) => {
      const byItem: Record<string, any> = {}
      for (const r of (data ?? []) as any[]) byItem[r.item_id] = r
      const byId: Record<string, any> = {}
      for (const it of items) byId[it.id] = it
      const out: PurchaseAlert[] = []
      for (const it of items) {
        if ((it.group_type ?? 'B') !== 'A') continue
        const r = byItem[it.id]; if (!r) continue
        const g = ganttMap[it.id]
        if (g?.actual_end) continue                                 // thi công đã nhập hàng
        const steps: any[] = [
          { kind: 'order', is_done: r.order_done, done_date: r.order_date },
          { kind: 'delivery', is_done: r.delivery_done, done_date: r.delivery_date },
        ]
        const lead = r.lead_days ?? it.order_days ?? null
        const info = purchaseInfo(steps as any, lead != null ? { make_days: lead, ship_days: 0 } : undefined, g)
        if (info.state !== 'late' || info.deliveryDone) continue
        const affected = deps.filter(d => d.depends_on_item_id === it.id && byId[d.item_id])
          .map(d => ({ item: byId[d.item_id], start: ganttMap[d.item_id]?.plan_start ?? null }))
          .sort((a, b) => (a.start ?? '9').localeCompare(b.start ?? '9'))
        out.push({ item: it, info, affected })
      }
      out.sort((a, b) => Math.max(b.info.lateOrderDays, b.info.lateDeliveryDays) - Math.max(a.info.lateOrderDays, a.info.lateDeliveryDays))
      setAlerts(out)
    })
  }, [projectId, enabled, items, ganttMap, deps])
  return alerts
}

export default function PurchaseAlerts({ alerts, light }: { alerts: PurchaseAlert[]; light?: boolean }) {
  if (!alerts.length) return null
  const red = light ? '#c62828' : '#FF8888', sub = light ? '#666' : '#8899bb', tx = light ? '#222' : '#c8d8f0'
  return (
    <div style={{ marginBottom: 14, padding: '10px 12px', borderRadius: 10, border: `1px solid ${red}55`, background: light ? '#fff5f5' : '#FF888810' }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: red, marginBottom: 6 }}>🛒 Mua hàng đang trễ ({alerts.length})</div>
      {alerts.map(a => (
        <div key={a.item.id} style={{ fontSize: 11, color: tx, marginBottom: 5, lineHeight: 1.45 }}>
          <b>{a.item.name}</b> — <span style={{ color: red, fontWeight: 700 }}>{a.info.label}</span>
          <span style={{ color: sub }}> · cần giao {fmtVN(a.info.need)}{a.info.expected && a.info.expected !== a.info.need ? ` · dự kiến ${fmtVN(a.info.expected)}` : ''}</span>
          {a.affected.length > 0 && (
            <div style={{ fontSize: 10, color: sub }}>
              ⚠️ Có thể ảnh hưởng: {a.affected.map(x => `${x.item.name}${x.start ? ` (BĐ ${fmtVN(x.start)})` : ''}`).join(', ')}
            </div>
          )}
        </div>
      ))}
      <div style={{ fontSize: 9, color: sub }}>Kế hoạch thi công không tự dời — theo dõi để cùng bộ phận Mua hàng đốc thúc.</div>
    </div>
  )
}
