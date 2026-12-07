import { supabase } from './supabase'

// Phân hệ THI CÔNG: tài khoản chỉ thuộc phân hệ Mua hàng → chuyển sang trang Mua hàng.
// (Dữ liệu tiến độ vốn đã bị chặn ở cơ sở dữ liệu; đây chỉ để điều hướng cho đúng.)
export async function guardThiCong(pid: string): Promise<boolean> {
  const { data: ok } = await supabase.rpc('is_project_member', { pid })
  if (ok) return true
  const { data: buy } = await supabase.rpc('is_purchase_member', { pid })
  window.location.href = buy ? `/purchase?project=${pid}` : '/projects'
  return false
}
