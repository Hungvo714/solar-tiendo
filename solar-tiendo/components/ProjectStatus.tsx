'use client'
import type { ProjectStatus } from '@/lib/status'

const fmt = (d?: string | null) => { if (!d) return '—'; const [y, m, dd] = d.split('-'); return `${dd}/${m}/${y}` }
const fmtS = (d?: string | null) => { if (!d) return '—'; const [, m, dd] = d.split('-'); return `${dd}/${m}` }

export function statusText(s: ProjectStatus) {
  if (s.state === 'done') return { icon: '✅', text: s.delayDays > 0 ? `Đã hoàn thành (trễ ${s.delayDays} ngày)` : 'Đã hoàn thành', color: '#4ade80' }
  if (s.state === 'late') return { icon: '🔴', text: `Trễ tiến độ ${s.delayDays} ngày`, color: '#FF8888' }
  if (s.state === 'on')   return { icon: '🟢', text: 'Đúng tiến độ', color: '#4ade80' }
  return null
}

// Ô "TRẠNG THÁI DỰ ÁN" trong lưới thông tin dự án
export function StatusField({ status, light }: { status: ProjectStatus; light?: boolean }) {
  const t = statusText(status); if (!t) return null
  return (
    <div>
      <div style={{ fontSize: 9, color: light ? '#666' : '#8899bb', marginBottom: 2 }}>TRẠNG THÁI DỰ ÁN</div>
      <div style={{ fontSize: 11, fontWeight: 700, color: light ? (status.state === 'late' ? '#c62828' : '#2e7d32') : t.color }}>
        {t.icon} {t.text}
      </div>
      {status.state === 'late' && status.forecastEnd && (
        <div style={{ fontSize: 10, color: light ? '#666' : '#8899bb', marginTop: 1 }}>Dự kiến hoàn thành: {fmt(status.forecastEnd)}</div>
      )}
      {status.state === 'on' && status.lateItems > 0 && (
        <div style={{ fontSize: 10, color: light ? '#666' : '#fbbf24', marginTop: 1 }}>{status.summary}</div>
      )}
    </div>
  )
}

// Bảng "Hạng mục trễ" — hiện khi có ≥ 1 hạng mục dự kiến xong sau HT kế hoạch
export function LateItems({ status, light }: { status: ProjectStatus; light?: boolean }) {
  if (!status.late || status.late.length === 0) return null
  const bd = light ? '#ddd' : '#ffffff10'
  const txt = light ? '#222' : '#c8d8f0', sub = light ? '#666' : '#8899bb', red = light ? '#c62828' : '#FF8888'
  const cols = '26px 2fr 46px 56px 64px 52px 1.4fr'
  return (
    <div style={{ marginBottom: 14, pageBreakInside: 'avoid' as any }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: light ? '#e65100' : '#fbbf24', marginBottom: 6 }}>
        ⏰ Hạng mục trễ ({status.late.length})
      </div>
      <div style={{ borderRadius: 8, border: `1px solid ${bd}`, overflowX: 'auto', WebkitOverflowScrolling: 'touch' as any }}>
        <div style={{ minWidth: 540 }}>
          <div style={{ display: 'grid', gridTemplateColumns: cols, gap: 4, padding: '6px 10px',
            background: light ? '#f0f0f0' : '#1a2d5a', fontSize: 9, fontWeight: 600, color: sub }}>
            <span>#</span><span>Hạng mục</span><span style={{ textAlign: 'center' }}>Đã làm</span>
            <span style={{ textAlign: 'center' }}>HT KH</span><span style={{ textAlign: 'center' }}>Dự kiến xong</span>
            <span style={{ textAlign: 'center' }}>Trễ</span><span>Lý do</span>
          </div>
          {status.late.map((r, i) => (
            <div key={r.item.id} style={{ display: 'grid', gridTemplateColumns: cols, gap: 4, padding: '6px 10px',
              alignItems: 'start', borderTop: `1px solid ${bd}`, background: i % 2 === 0 ? (light ? '#fafafa' : '#ffffff06') : 'transparent' }}>
              <span style={{ fontSize: 10, fontWeight: 700, color: sub }}>{r.item.no ?? r.item.stt}</span>
              <span style={{ fontSize: 11, color: txt, lineHeight: 1.4 }}>{r.item.name}</span>
              <span style={{ fontSize: 10, fontFamily: 'monospace', textAlign: 'center', color: txt }}>{Math.round(r.pct * 100)}%</span>
              <span style={{ fontSize: 10, textAlign: 'center', color: light ? '#1565c0' : '#60a5fa' }}>{fmtS(r.planEnd)}</span>
              <span style={{ fontSize: 10, textAlign: 'center', color: red }}>{fmtS(r.forecastEnd)}</span>
              <span style={{ fontSize: 10, textAlign: 'center', fontWeight: 700, color: red }}>{r.days} ngày</span>
              <span style={{ fontSize: 10, color: sub, lineHeight: 1.4 }}>{r.reason}</span>
            </div>
          ))}
        </div>
      </div>
      <div style={{ fontSize: 9, color: sub, marginTop: 4 }}>
        Dự kiến xong tính theo % đã làm và năng suất kế hoạch; số ngày trễ so với ngày hoàn thành kế hoạch của từng hạng mục.
      </div>
    </div>
  )
}

const LV: Record<string, { l: string; c: string }> = {
  ok:       { l: '✅ Kịp',        c: '#4ade80' },
  push:     { l: '⚠️ Cần tăng tốc', c: '#fbbf24' },
  hard:     { l: '⚠️ Khó',        c: '#fb923c' },
  no:       { l: '❌ Không kịp',  c: '#FF8888' },
  material: { l: '❌ Vật tư trễ',  c: '#FF8888' },
}

// Bảng "Kế hoạch bắt kịp tiến độ" — chỉ hiện khi dự án trễ
export function RecoveryPlan({ status, light }: { status: ProjectStatus; light?: boolean }) {
  if (status.state !== 'late' || status.recovery.length === 0) return null
  const bd = light ? '#ddd' : '#ffffff10'
  const txt = light ? '#222' : '#c8d8f0', sub = light ? '#666' : '#8899bb'
  const cols = '26px 2fr 46px 64px 64px 1.6fr'
  return (
    <div style={{ marginBottom: 14, pageBreakInside: 'avoid' as any }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: light ? '#c62828' : '#FF8888', marginBottom: 4 }}>
        🛠 Kế hoạch bắt kịp tiến độ
      </div>
      <div style={{ fontSize: 11, marginBottom: 8, padding: '6px 10px', borderRadius: 6,
        background: status.feasible ? (light ? '#e8f5e9' : '#4ade8014') : (light ? '#ffebee' : '#FF888814'),
        color: status.feasible ? (light ? '#2e7d32' : '#4ade80') : (light ? '#c62828' : '#FF8888'), fontWeight: 600 }}>
        {status.feasible ? '✅ ' : '❌ '}{status.summary}
      </div>
      <div style={{ borderRadius: 8, border: `1px solid ${bd}`, overflowX: 'auto', WebkitOverflowScrolling: 'touch' as any }}>
        <div style={{ minWidth: 520 }}>
          <div style={{ display: 'grid', gridTemplateColumns: cols, gap: 4, padding: '6px 10px',
            background: light ? '#f0f0f0' : '#1a2d5a', fontSize: 9, fontWeight: 600, color: sub }}>
            <span>#</span><span>Hạng mục</span><span style={{ textAlign: 'center' }}>Đã làm</span>
            <span style={{ textAlign: 'center' }}>Dự kiến xong</span>
            <span style={{ textAlign: 'center' }}>Phải xong trước</span><span>Khả năng</span>
          </div>
          {status.recovery.map((r, i) => {
            const lv = LV[r.level]
            return (
              <div key={r.item.id} style={{ display: 'grid', gridTemplateColumns: cols, gap: 4, padding: '6px 10px',
                alignItems: 'start', borderTop: `1px solid ${bd}`, background: i % 2 === 0 ? (light ? '#fafafa' : '#ffffff06') : 'transparent' }}>
                <span style={{ fontSize: 10, fontWeight: 700, color: sub }}>{r.item.no ?? r.item.stt}</span>
                <span style={{ fontSize: 11, color: txt, lineHeight: 1.4 }}>
                  {r.item.name}
                  {(r.item.group_type ?? 'B') !== 'A' && <span style={{ fontSize: 9, color: sub }}> · còn {r.remaining} ngày làm</span>}
                </span>
                <span style={{ fontSize: 10, fontFamily: 'monospace', textAlign: 'center', color: txt }}>{Math.round(r.pct * 100)}%</span>
                <span style={{ fontSize: 10, textAlign: 'center', color: light ? '#c62828' : '#FF8888' }}>{fmtS(r.forecastEnd)}</span>
                <span style={{ fontSize: 10, textAlign: 'center', fontWeight: 700, color: light ? '#1565c0' : '#60a5fa' }}>{fmtS(r.deadline)}</span>
                <span style={{ fontSize: 10, color: light ? '#333' : lv.c, lineHeight: 1.4 }}>
                  <b>{lv.l}</b><br /><span style={{ color: sub }}>{r.note}</span>
                </span>
              </div>
            )
          })}
        </div>
      </div>
      <div style={{ fontSize: 9, color: sub, marginTop: 4 }}>
        Hạn chót tính ngược từ ngày hoàn thành kế hoạch {fmt(status.planEnd)} theo điều kiện liên quan giữa các hạng mục;
        khả năng đánh giá theo số ngày còn lại so với số ngày có thể làm.
      </div>
    </div>
  )
}
