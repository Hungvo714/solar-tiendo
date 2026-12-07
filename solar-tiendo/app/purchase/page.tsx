'use client'
export default function PurchasePage() {
  return (
    <div style={{ minHeight:'100vh', background:'#0a0f1e', color:'#8899bb', display:'flex', flexDirection:'column',
      alignItems:'center', justifyContent:'center', gap:10, fontFamily:'system-ui,sans-serif' }}>
      <div style={{ fontSize:40 }}>🛒</div>
      <div style={{ color:'#e8eaf0', fontWeight:700 }}>Phân hệ Mua hàng</div>
      <div style={{ fontSize:12 }}>Đang xây dựng — sẽ có trong bản cập nhật tới.</div>
      <a href="/projects" style={{ color:'#60a5fa', fontSize:12 }}>← Về danh sách dự án</a>
    </div>
  )
}
