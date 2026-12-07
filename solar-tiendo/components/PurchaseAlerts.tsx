'use client'
// Cảnh báo MUA HÀNG cho bên THI CÔNG (khi dự án bật đồng bộ): vật tư trễ đặt hàng / hàng tới trễ
// và các hạng mục thi công có thể bị ảnh hưởng. Đọc từ tiến độ thi công đã đồng bộ (không đọc dữ liệu mua hàng).
import { useMemo } from 'react'
import { purchaseInfo, stateFromProgress, PurchaseInfo } from '@/lib/purchase'
import { fmtVN } from '@/lib/schedule'

export type PurchaseAlert = { item: any; info: PurchaseInfo; affected: { item: any; start: string | null }[] }

export function usePurchaseAlerts(enabled: boolean, items: any[], progressMap: Record<string, any>,
  ganttMap: Record<string, any>, deps: any[]) {
  return useMemo(() => {
    if (!enabled || !items.length) return [] as PurchaseAlert[]
    const byId: Record<string, any> = {}
    for (const it of items) byId[it.id] = it
    const out: PurchaseAlert[] = []
    for (const it of items) {
      if ((it.group_type ?? 'B') !== 'A') continue
      const g = ganttMap[it.id]
      const info = purchaseInfo(stateFromProgress(it, progressMap, g), g)
      if (info.state !== 'late') continue
      const affected = deps.filter(d => d.depends_on_item_id === it.id && byId[d.item_id])
        .map(d => ({ item: byId[d.item_id], start: ganttMap[d.item_id]?.plan_start ?? null }))
        .sort((a, b) => (a.start ?? '9').localeCompare(b.start ?? '9'))
      out.push({ item: it, info, affected })
    }
    const sev = (x: PurchaseAlert) => Math.max(x.info.lateArriveDays, x.info.lateOrderDays)
    return out.sort((a, b) => sev(b) - sev(a))
  }, [enabled, items, progressMap, ganttMap, deps])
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
          <span style={{ color: sub }}> · cần hàng {fmtVN(a.info.need)}{a.info.eta ? ` · hàng tới dự kiến ${fmtVN(a.info.eta)}` : ''}</span>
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
