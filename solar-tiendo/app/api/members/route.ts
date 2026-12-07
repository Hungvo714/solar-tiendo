import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { sendEmail, escapeHtml } from '@/lib/email'

// Thêm / mời thành viên dự án — Admin chính hoặc Admin dự án
//   action = 'add'     { projectId, email, role, purchaseRole }
//        → đã có tài khoản: thêm vào dự án + email báo
//        → chưa có: tạo lời mời (link đặt mật khẩu), duyệt sẵn, thêm vào dự án + email mời
//   action = 'resend'  { projectId, userId }     gửi lại lời mời (người chưa đăng nhập lần nào)
//   action = 'pending' { projectId }             danh sách thành viên chưa kích hoạt
export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store'
const ROLES = ['admin', 'editor', 'viewer', 'none']
const PROLES = ['editor', 'viewer', 'none']
const err = (msg: string, status = 400) => NextResponse.json({ error: msg }, { status })
const LBL: Record<string, string> = { admin: 'Admin dự án', editor: 'Sửa', viewer: 'Chỉ xem', none: 'Không' }

export async function POST(req: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !serviceKey) return err('Máy chủ chưa cấu hình SUPABASE_SERVICE_ROLE_KEY', 500)
  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input: any, init?: any) => fetch(input, { ...init, cache: 'no-store' }) },
  })
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) return err('Chưa đăng nhập', 401)
  const { data: caller } = await admin.auth.getUser(token)
  if (!caller?.user) return err('Phiên đăng nhập không hợp lệ', 401)

  let body: any
  try { body = await req.json() } catch { return err('Dữ liệu không hợp lệ') }
  const projectId = String(body.projectId ?? '')
  if (!projectId) return err('Thiếu dự án')

  // Quyền: admin chính hoặc admin của dự án này
  const [{ data: sa }, { data: pm }] = await Promise.all([
    admin.from('app_admins').select('user_id').eq('user_id', caller.user.id).maybeSingle(),
    admin.from('project_members').select('role').eq('project_id', projectId).eq('user_id', caller.user.id).maybeSingle(),
  ])
  if (!sa && pm?.role !== 'admin') return err('Chỉ admin dự án mới thêm được thành viên', 403)

  const { data: proj } = await admin.from('projects').select('name').eq('id', projectId).single()
  const { data: me } = await admin.from('profiles').select('full_name, email').eq('id', caller.user.id).maybeSingle()
  const inviter = me?.full_name || me?.email || caller.user.email || 'Admin'
  const origin = new URL(req.url).origin
  const action = String(body.action ?? '')

  if (action === 'pending') {
    const { data: mem } = await admin.from('project_members').select('user_id').eq('project_id', projectId)
    const out: string[] = []
    for (const m of mem ?? []) {
      const { data } = await admin.auth.admin.getUserById(m.user_id)
      if (data?.user && !data.user.last_sign_in_at) out.push(m.user_id)
    }
    return NextResponse.json({ pending: out })
  }

  if (action === 'add') {
    const email = String(body.email ?? '').trim().toLowerCase()
    const role = String(body.role ?? 'editor')
    const purchaseRole = role === 'admin' ? 'none' : String(body.purchaseRole ?? 'none')
    if (!/^\S+@\S+\.\S+$/.test(email)) return err('Email không hợp lệ')
    if (!ROLES.includes(role) || !PROLES.includes(purchaseRole)) return err('Quyền không hợp lệ')
    if (role === 'none' && purchaseRole === 'none') return err('Chọn ít nhất một quyền (Thi công hoặc Mua hàng)')

    const { data: existing } = await admin.from('profiles').select('id, full_name').ilike('email', email).maybeSingle()
    const perms = role === 'admin' ? 'Admin dự án (toàn quyền)' : `Thi công: ${LBL[role]} · Mua hàng: ${LBL[purchaseRole]}`

    if (existing) {
      const { error: e } = await admin.from('project_members')
        .upsert({ project_id: projectId, user_id: existing.id, role, purchase_role: purchaseRole }, { onConflict: 'project_id,user_id' })
      if (e) return err(e.message, 500)
      const link = `${origin}/projects`
      const emailed = await trySend(email, `Bạn được thêm vào dự án ${proj?.name ?? ''}`,
        mail(`Bạn được thêm vào dự án`, proj?.name, inviter, perms, link, 'Mở dự án'))
      return NextResponse.json({ status: 'added', emailed, mailError: emailed ? null : lastMailError })
    }

    // Chưa có tài khoản → tạo lời mời
    const { data: gl, error: gErr } = await admin.auth.admin.generateLink({
      type: 'invite', email, options: { redirectTo: `${origin}/reset-password` },
    })
    if (gErr || !gl?.user) return err('Không tạo được lời mời: ' + (gErr?.message ?? ''), 500)
    const uid = gl.user.id
    await admin.from('profiles').upsert({ id: uid, email, status: 'approved' })
    const { error: mErr } = await admin.from('project_members')
      .upsert({ project_id: projectId, user_id: uid, role, purchase_role: purchaseRole }, { onConflict: 'project_id,user_id' })
    if (mErr) return err(mErr.message, 500)
    const link = gl.properties.action_link
    const emailed = await trySend(email, `Lời mời tham gia dự án ${proj?.name ?? ''} — Solar Tiến Độ`,
      mail('Bạn được mời tham gia dự án', proj?.name, inviter, perms, link, 'Nhận lời mời & đặt mật khẩu'))
    return NextResponse.json({ status: 'invited', emailed, link, mailError: emailed ? null : lastMailError })
  }

  if (action === 'resend') {
    const userId = String(body.userId ?? '')
    const { data: u } = await admin.auth.admin.getUserById(userId)
    if (!u?.user?.email) return err('Không tìm thấy tài khoản')
    const { data: mrow } = await admin.from('project_members').select('role, purchase_role').eq('project_id', projectId).eq('user_id', userId).maybeSingle()
    if (!mrow) return err('Người này không thuộc dự án')
    let gl: any = null
    const a = await admin.auth.admin.generateLink({ type: 'invite', email: u.user.email, options: { redirectTo: `${origin}/reset-password` } })
    if (!a.error) gl = a.data
    else {
      const b = await admin.auth.admin.generateLink({ type: 'recovery', email: u.user.email, options: { redirectTo: `${origin}/reset-password` } })
      if (b.error) return err('Không tạo được lời mời: ' + b.error.message, 500)
      gl = b.data
    }
    const perms = mrow.role === 'admin' ? 'Admin dự án (toàn quyền)' : `Thi công: ${LBL[mrow.role]} · Mua hàng: ${LBL[mrow.purchase_role]}`
    const link = gl.properties.action_link
    const emailed = await trySend(u.user.email, `Lời mời tham gia dự án ${proj?.name ?? ''} — Solar Tiến Độ`,
      mail('Bạn được mời tham gia dự án', proj?.name, inviter, perms, link, 'Nhận lời mời & đặt mật khẩu'))
    return NextResponse.json({ status: 'invited', emailed, link, mailError: emailed ? null : lastMailError })
  }

  return err('Thao tác không hợp lệ')
}

// Trả về true nếu gửi được, ngược lại trả về chuỗi lý do (để hiện cho admin)
let lastMailError = ''
async function trySend(to: string, subject: string, html: string) {
  try { await sendEmail(subject, html, undefined, [to]); return true }
  catch (e: any) { lastMailError = String(e?.message ?? e).slice(0, 300); console.error('[members] gửi email lỗi:', e); return false }
}

function mail(title: string, project: string | undefined, inviter: string, perms: string, link: string, cta: string) {
  return `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:20px;color:#1a1a1a">
  <h2 style="color:#0d1b3e;margin:0 0 12px">☀️ ${escapeHtml(title)}</h2>
  <p><b>${escapeHtml(inviter)}</b> đã thêm bạn vào dự án:</p>
  <p style="font-size:16px;font-weight:bold;color:#0d1b3e">${escapeHtml(project ?? '')}</p>
  <p>Quyền của bạn: <b>${escapeHtml(perms)}</b></p>
  <p style="margin:24px 0"><a href="${link}" style="background:#F5A623;color:#0d1b3e;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold">${escapeHtml(cta)}</a></p>
  <p style="font-size:12px;color:#666">Nếu nút không bấm được, mở link sau:<br><span style="word-break:break-all">${link}</span></p>
  <p style="font-size:12px;color:#666">Solar Tiến Độ · tiendo.sunel.vn</p></div>`
}
