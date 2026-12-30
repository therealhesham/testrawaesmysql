import type { NextApiRequest } from 'next';
import { jwtDecode } from 'jwt-decode';
import nodemailer from 'nodemailer';
import path from 'path';
import fs from 'fs';
import prisma from 'lib/prisma';

export type InternalRequestAction = 'عرض' | 'إنشاء' | 'اعتماد/تنفيذ' | 'حذف';

export interface InternalRequestRow {
  id: number;
  requestNumber: string;
  requestType: string;
  source: 'auto' | 'manual';
  status: 'جديد' | 'قيد التنفيذ' | 'تحت المراجعة' | 'تم التنفيذ' | 'مرفوض';
  title: string;
  expenseCard: string | null;
  requestedAmount: number;
  fulfilledAmount: number | null;
  currentBalanceAtRequest: number | null;
  minBalanceThreshold: number | null;
  notes: string | null;
  rejectionReason: string | null;
  requestedBy: string | null;
  reviewedBy: string | null;
  employeeCashId: number | null;
  reviewedAt: string | null;
  fulfilledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

function extractAuthToken(req: NextApiRequest): string {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.substring(7).trim();
  }
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return '';

  const cookies: Record<string, string> = {};
  cookieHeader.split(';').forEach((cookie) => {
    const idx = cookie.indexOf('=');
    if (idx > -1) {
      const key = cookie.slice(0, idx).trim();
      const val = cookie.slice(idx + 1).trim();
      try {
        cookies[key] = decodeURIComponent(val);
      } catch {
        cookies[key] = val;
      }
    }
  });

  return cookies.authToken || cookies.token || '';
}

export async function checkInternalRequestPermission(
  req: NextApiRequest,
  action: InternalRequestAction
): Promise<{ allowed: boolean; status: number; error?: string; userId?: number; username?: string }> {
  const rawToken = extractAuthToken(req);
  if (!rawToken) {
    return { allowed: false, status: 401, error: 'غير مصرح: يرجى تسجيل الدخول' };
  }

  try {
    const decoded = jwtDecode(rawToken) as any;
    const currentTime = Math.floor(Date.now() / 1000);
    if (decoded?.exp && decoded.exp < currentTime) {
      return { allowed: false, status: 401, error: 'انتهت صلاحية الجلسة' };
    }

    const userId = Number(decoded?.id);
    if (!userId || Number.isNaN(userId)) {
      return { allowed: false, status: 401, error: 'رمز مصادقة غير صالح' };
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { role: true },
    });

    if (!user) {
      return { allowed: false, status: 401, error: 'المستخدم غير موجود' };
    }

    let rolePermissions = user.role?.permissions as any;
    if (typeof rolePermissions === 'string') {
      try {
        rolePermissions = JSON.parse(rolePermissions);
      } catch {
        rolePermissions = {};
      }
    }

    const reqPerms = rolePermissions?.['الطلبات الداخلية'] || {};
    const hasAction = reqPerms?.[action] === true;
    const username = user.username || decoded?.username || '';

    if (!hasAction) {
      return {
        allowed: false,
        status: 403,
        error: 'ليس لديك صلاحية تنفيذ هذا الإجراء',
        userId: user.id,
        username,
      };
    }

    return { allowed: true, status: 200, userId: user.id, username };
  } catch {
    return { allowed: false, status: 401, error: 'رمز مصادقة غير صالح' };
  }
}

function normalizeRow(row: any): InternalRequestRow {
  return {
    id: Number(row.id),
    requestNumber: String(row.requestNumber),
    requestType: String(row.requestType),
    source: row.source === 'auto' ? 'auto' : 'manual',
    status: row.status,
    title: String(row.title),
    expenseCard: row.expenseCard ?? null,
    requestedAmount: Number(row.requestedAmount || 0),
    fulfilledAmount: row.fulfilledAmount != null ? Number(row.fulfilledAmount) : null,
    currentBalanceAtRequest:
      row.currentBalanceAtRequest != null ? Number(row.currentBalanceAtRequest) : null,
    minBalanceThreshold:
      row.minBalanceThreshold != null ? Number(row.minBalanceThreshold) : null,
    notes: row.notes ?? null,
    rejectionReason: row.rejectionReason ?? null,
    requestedBy: row.requestedBy ?? null,
    reviewedBy: row.reviewedBy ?? null,
    employeeCashId: row.employeeCashId != null ? Number(row.employeeCashId) : null,
    reviewedAt: row.reviewedAt ? new Date(row.reviewedAt).toISOString() : null,
    fulfilledAt: row.fulfilledAt ? new Date(row.fulfilledAt).toISOString() : null,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

export async function listInternalRequests(filters?: {
  status?: string;
  requestType?: string;
  search?: string;
}): Promise<InternalRequestRow[]> {
  const conditions: string[] = [];
  const params: any[] = [];

  if (filters?.status && filters.status !== 'all') {
    conditions.push('status = ?');
    params.push(filters.status);
  }
  if (filters?.requestType && filters.requestType !== 'all') {
    conditions.push('requestType = ?');
    params.push(filters.requestType);
  }
  if (filters?.search && filters.search.trim()) {
    const q = `%${filters.search.trim()}%`;
    conditions.push(
      '(requestNumber LIKE ? OR title LIKE ? OR notes LIKE ? OR requestedBy LIKE ? OR reviewedBy LIKE ?)'
    );
    params.push(q, q, q, q, q);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = await prisma.$queryRawUnsafe<any[]>(
    `SELECT * FROM InternalRequest ${whereSql} ORDER BY createdAt DESC, id DESC`,
    ...params
  );

  return rows.map(normalizeRow);
}

export async function listOpenCustodyFeedRequests(): Promise<InternalRequestRow[]> {
  const rows = await prisma.$queryRawUnsafe<any[]>(
    `SELECT * FROM InternalRequest WHERE requestType = 'custody_feed' AND status IN ('جديد', 'قيد التنفيذ', 'تحت المراجعة') ORDER BY createdAt ASC, id ASC`
  );
  return rows.map(normalizeRow);
}

export async function createManualInternalRequest(input: {
  requestType?: string;
  title: string;
  expenseCard?: string | null;
  requestedAmount: number;
  notes?: string;
  requestedBy: string;
  currentBalanceAtRequest?: number | null;
  minBalanceThreshold?: number | null;
}): Promise<InternalRequestRow> {
  const tempNumber = `REQ-TMP-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const now = new Date();
  await prisma.$executeRawUnsafe(
    `INSERT INTO InternalRequest (requestNumber, requestType, source, status, title, expenseCard, requestedAmount, currentBalanceAtRequest, minBalanceThreshold, notes, requestedBy, createdAt, updatedAt)
     VALUES (?, ?, 'manual', 'جديد', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    tempNumber,
    input.requestType || 'custody_feed',
    input.title,
    input.expenseCard?.trim() || null,
    Number(input.requestedAmount.toFixed(2)),
    input.currentBalanceAtRequest ?? null,
    input.minBalanceThreshold ?? null,
    input.notes?.trim() || null,
    input.requestedBy || null,
    now,
    now
  );

  const inserted = await prisma.$queryRawUnsafe<any[]>(
    'SELECT * FROM InternalRequest WHERE requestNumber = ? LIMIT 1',
    tempNumber
  );
  const row = inserted[0];
  const finalNumber = `REQ-${row.id}`;
  await prisma.$executeRawUnsafe(
    'UPDATE InternalRequest SET requestNumber = ? WHERE id = ?',
    finalNumber,
    row.id
  );
  row.requestNumber = finalNumber;
  return normalizeRow(row);
}

/**
 * Automatically creates an internal custody feed request when custody balance drops
 * to or below the configured minimum threshold.
 * Required amount = minBalance - currentBalance.
 */
export async function createAutoCustodyFeedRequest(input: {
  currentBalance: number;
  minBalance: number;
}): Promise<InternalRequestRow> {
  const rawDiff = input.minBalance - input.currentBalance;
  const requiredAmount =
    rawDiff <= 0 ? 0 : Math.ceil((rawDiff - 1e-9) * 100) / 100;

  const title = `طلب تغذية عهدة تلقائي (الوصول للحد الأدنى ${input.minBalance.toFixed(2)} ر.س)`;
  const notes = `تم إنشاء الطلب تلقائياً بواسطة مراقب رصيد العهدة بعد انخفاض الرصيد إلى ${input.currentBalance.toFixed(
    2
  )} ر.س (الحد الأدنى المحدد: ${input.minBalance.toFixed(2)} ر.س). المبلغ المطلوب للوصول للحد الأدنى: ${requiredAmount.toFixed(2)} ر.س.`;

  const existingOpen = await prisma.$queryRawUnsafe<any[]>(
    `SELECT * FROM InternalRequest WHERE requestType = 'custody_feed' AND source = 'auto' AND status IN ('جديد', 'قيد التنفيذ', 'تحت المراجعة') ORDER BY id DESC LIMIT 1`
  );

  if (existingOpen.length > 0) {
    const existing = existingOpen[0];
    await prisma.$executeRawUnsafe(
      `UPDATE InternalRequest
       SET title = ?, requestedAmount = ?, currentBalanceAtRequest = ?, minBalanceThreshold = ?, notes = ?, updatedAt = ?
       WHERE id = ?`,
      title,
      requiredAmount,
      Number(input.currentBalance.toFixed(2)),
      Number(input.minBalance.toFixed(2)),
      notes,
      new Date(),
      existing.id
    );
    const updated = await prisma.$queryRawUnsafe<any[]>(
      'SELECT * FROM InternalRequest WHERE id = ? LIMIT 1',
      existing.id
    );
    return normalizeRow(updated[0]);
  }

  const tempNumber = `REQ-AUTO-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

  const now = new Date();
  await prisma.$executeRawUnsafe(
    `INSERT INTO InternalRequest (requestNumber, requestType, source, status, title, requestedAmount, currentBalanceAtRequest, minBalanceThreshold, notes, requestedBy, createdAt, updatedAt)
     VALUES (?, 'custody_feed', 'auto', 'جديد', ?, ?, ?, ?, ?, 'النظام (مراقب الرصيد)', ?, ?)`,
    tempNumber,
    title,
    requiredAmount,
    Number(input.currentBalance.toFixed(2)),
    Number(input.minBalance.toFixed(2)),
    notes,
    now,
    now
  );

  const inserted = await prisma.$queryRawUnsafe<any[]>(
    'SELECT * FROM InternalRequest WHERE requestNumber = ? LIMIT 1',
    tempNumber
  );
  const row = inserted[0];
  const finalNumber = `REQ-${row.id}`;
  await prisma.$executeRawUnsafe(
    'UPDATE InternalRequest SET requestNumber = ? WHERE id = ?',
    finalNumber,
    row.id
  );
  row.requestNumber = finalNumber;
  return normalizeRow(row);
}

/**
 * Links an actual custody feed transaction (EmployeeCash) to an open custody_feed request.
 * - For `auto` requests: feedAmount must be >= requestedAmount.
 * - For `manual` requests: feedAmount must equal requestedAmount.
 */
export async function matchAndFulfillCustodyRequest(input: {
  employeeCashId: number;
  feedAmount: number;
  reviewedBy?: string;
  targetRequestId?: number | null;
}): Promise<{ matched: boolean; request?: InternalRequestRow; reason?: string }> {
  const feedAmt = Number(input.feedAmount || 0);
  if (feedAmt <= 0) {
    return { matched: false, reason: 'مبلغ التغذية غير صالح' };
  }

  if (input.targetRequestId) {
    const rows = await prisma.$queryRawUnsafe<any[]>(
      `SELECT * FROM InternalRequest WHERE id = ? AND requestType = 'custody_feed' AND status IN ('جديد', 'قيد التنفيذ', 'تحت المراجعة') LIMIT 1`,
      Number(input.targetRequestId)
    );
    if (rows.length === 0) {
      return { matched: false, reason: 'الطلب غير موجود أو تم إغلاقه مسبقاً' };
    }
    const reqRow = normalizeRow(rows[0]);
    const isEligible =
      reqRow.source === 'auto'
        ? feedAmt + 0.001 >= reqRow.requestedAmount
        : Math.abs(feedAmt - reqRow.requestedAmount) < 0.01;

    if (!isEligible) {
      return {
        matched: false,
        reason:
          reqRow.source === 'auto'
            ? `المبلغ المغذى (${feedAmt.toFixed(2)}) أقل من الحد المطلوب للطلب التلقائي (${reqRow.requestedAmount.toFixed(2)})`
            : `الطلب اليدوي يتطلب تغذية نفس المبلغ المطلوب (${reqRow.requestedAmount.toFixed(2)})`,
      };
    }

    const now = new Date();
    await prisma.$executeRawUnsafe(
      `UPDATE InternalRequest
       SET status = 'تم التنفيذ', fulfilledAmount = ?, employeeCashId = ?, reviewedBy = COALESCE(reviewedBy, ?), reviewedAt = COALESCE(reviewedAt, ?), fulfilledAt = ?, updatedAt = ?
       WHERE id = ?`,
      Number(feedAmt.toFixed(2)),
      input.employeeCashId,
      input.reviewedBy || null,
      now,
      now,
      now,
      reqRow.id
    );

    const updated = await prisma.$queryRawUnsafe<any[]>(
      'SELECT * FROM InternalRequest WHERE id = ? LIMIT 1',
      reqRow.id
    );
    const fulfilledRow = normalizeRow(updated[0]);
    await notifyRequestRequester({
      request: fulfilledRow,
      event: 'fulfilled',
      actorName: input.reviewedBy,
    });
    return { matched: true, request: fulfilledRow };
  }

  // Auto-match open requests when recording a feed in employee_cash
  const openRequests = await listOpenCustodyFeedRequests();
  // Prefer exact manual match first, then auto match where feedAmt >= requestedAmount
  const matchedReq =
    openRequests.find(
      (r) => r.source === 'manual' && Math.abs(feedAmt - r.requestedAmount) < 0.01
    ) ||
    openRequests.find((r) => r.source === 'auto' && feedAmt + 0.001 >= r.requestedAmount);

  if (!matchedReq) {
    return { matched: false };
  }

  const now = new Date();
  await prisma.$executeRawUnsafe(
    `UPDATE InternalRequest
     SET status = 'تم التنفيذ', fulfilledAmount = ?, employeeCashId = ?, reviewedBy = COALESCE(reviewedBy, ?), reviewedAt = COALESCE(reviewedAt, ?), fulfilledAt = ?, updatedAt = ?
     WHERE id = ?`,
    Number(feedAmt.toFixed(2)),
    input.employeeCashId,
    input.reviewedBy || null,
    now,
    now,
    now,
    matchedReq.id
  );

  const updated = await prisma.$queryRawUnsafe<any[]>(
    'SELECT * FROM InternalRequest WHERE id = ? LIMIT 1',
    matchedReq.id
  );
  const fulfilledRow = normalizeRow(updated[0]);
  await notifyRequestRequester({
    request: fulfilledRow,
    event: 'fulfilled',
    actorName: input.reviewedBy,
  });
  return { matched: true, request: fulfilledRow };
}

function createEmailTransporter() {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER) return null;
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 587,
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });
}

async function sendInternalRequestEmail(params: {
  to: string;
  subject: string;
  heading: string;
  accentColor: string;
  summaryText: string;
  rows: Array<{ label: string; value: string }>;
}) {
  const transporter = createEmailTransporter();
  if (!transporter || !params.to) return;

  const logoPath = path.join(process.cwd(), 'public', 'coloredlogo.png');
  const hasLogo = fs.existsSync(logoPath);

  const tableRowsHtml = params.rows
    .map(
      (r, idx) => `
      <tr>
        <td style="padding: 10px; border: 1px solid #ddd; background-color: ${
          idx % 2 === 0 ? '#fff' : '#fafafa'
        }; font-weight: bold; width: 35%;">${r.label}</td>
        <td style="padding: 10px; border: 1px solid #ddd; background-color: ${
          idx % 2 === 0 ? '#fff' : '#fafafa'
        };">${r.value}</td>
      </tr>`
    )
    .join('');

  try {
    await transporter.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to: params.to,
      subject: params.subject,
      text: params.summaryText,
      ...(hasLogo
        ? {
            attachments: [
              {
                filename: 'coloredlogo.png',
                path: logoPath,
                cid: 'rawaeslogo',
              },
            ],
          }
        : {}),
      html: `<div dir="rtl" style="font-family: Arial, sans-serif; padding: 20px; background-color: #f9f9f9; border-radius: 10px; max-width: 600px; margin: 0 auto; color: #333; border: 1px solid #ddd;">
               ${
                 hasLogo
                   ? '<div style="text-align: center; margin-bottom: 20px;"><img src="cid:rawaeslogo" alt="روائع" style="max-height: 80px;" /></div>'
                   : ''
               }
               <h2 style="color: ${params.accentColor}; text-align: center; border-bottom: 2px solid ${params.accentColor}; padding-bottom: 10px;">${params.heading}</h2>
               <p style="font-size: 15px; margin-bottom: 18px;">${params.summaryText}</p>
               <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
                 ${tableRowsHtml}
               </table>
             </div>`,
    });
  } catch (err: any) {
    console.error(`Failed to send internal request email to ${params.to}:`, err?.message || err);
  }
}

export async function notifyRequestApprovers(request: InternalRequestRow, actorName?: string) {
  try {
    const users = await prisma.user.findMany({ include: { role: true } });
    const eligible = users.filter((u) => {
      let perms = u.role?.permissions as any;
      if (typeof perms === 'string') {
        try {
          perms = JSON.parse(perms);
        } catch {
          perms = {};
        }
      }
      return perms?.['الطلبات الداخلية']?.['اعتماد/تنفيذ'] === true && Boolean(u.username);
    });

    const amountStr = `${request.requestedAmount.toLocaleString('en-US', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    })} ر.س`;
    const msg = `تم إنشاء ${request.requestNumber} (${request.title}) بواسطة ${
      actorName || request.requestedBy || 'مستخدم'
    }.`;

    for (const u of eligible) {
      const uname = u.username?.toLowerCase().trim();
      if (!uname) continue;
      await prisma.notifications
        .create({
          data: {
            title: 'طلب داخلي جديد',
            type: 'internal_request',
            message: msg.slice(0, 250),
            userId: uname,
            isRead: false,
          },
        })
        .catch((e) => console.error('Notif create error:', e));

      if (u.email) {
        await sendInternalRequestEmail({
          to: u.email,
          subject: `طلب داخلي جديد - ${request.requestNumber}`,
          heading: `طلب داخلي جديد (${request.requestNumber})`,
          accentColor: '#0F766E',
          summaryText: msg,
          rows: [
            { label: 'رقم الطلب', value: request.requestNumber },
            { label: 'المبلغ المطلوب', value: amountStr },
            { label: 'البطاقة', value: request.expenseCard || 'غير محدد' },
            { label: 'مقدّم الطلب', value: actorName || request.requestedBy || 'غير محدد' },
            { label: 'البيان', value: request.notes || '—' },
          ],
        });
      }
    }
  } catch (err) {
    console.error('Error notifying request approvers:', err);
  }
}

export async function notifyRequestRequester(params: {
  request: InternalRequestRow;
  event: 'accepted' | 'rejected' | 'fulfilled';
  actorName?: string;
}) {
  const { request, event, actorName } = params;
  const requesterName = request.requestedBy?.trim();
  if (!requesterName || requesterName === 'النظام (مراقب الرصيد)') return;

  try {
    const users = await prisma.user.findMany({
      select: { id: true, username: true, email: true },
    });
    const requester = users.find(
      (u) => u.username?.toLowerCase().trim() === requesterName.toLowerCase()
    );
    if (!requester || !requester.username) return;

    const normalizedUsername = requester.username.toLowerCase().trim();
    const amountVal =
      event === 'fulfilled' && request.fulfilledAmount != null
        ? request.fulfilledAmount
        : request.requestedAmount;
    const amountStr = `${amountVal.toLocaleString('en-US', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    })} ر.س`;

    let title = '';
    let message = '';
    let accentColor = '#0F766E';
    const extraRows: Array<{ label: string; value: string }> = [
      { label: 'رقم الطلب', value: request.requestNumber },
      { label: 'المبلغ', value: amountStr },
    ];

    if (event === 'accepted') {
      title = `قبول الطلب ${request.requestNumber}`;
      message = `تم قبول طلبك ${request.requestNumber} (${amountStr}) وتحويله إلى قيد التنفيذ بواسطة ${
        actorName || 'المحاسبة'
      }.`;
      accentColor = '#B45309';
      extraRows.push({ label: 'الحالة الجديدة', value: 'قيد التنفيذ' });
    } else if (event === 'rejected') {
      title = `رفض الطلب ${request.requestNumber}`;
      message = `تم رفض طلبك ${request.requestNumber} (${amountStr}). السبب: ${
        request.rejectionReason || 'غير محدد'
      }`;
      accentColor = '#B91C1C';
      extraRows.push({ label: 'الحالة', value: 'مرفوض' });
      extraRows.push({ label: 'سبب الرفض', value: request.rejectionReason || 'غير محدد' });
    } else {
      title = `تنفيذ الطلب ${request.requestNumber}`;
      message = `تم تنفيذ طلبك ${request.requestNumber} وتغذية العهدة بمبلغ ${amountStr}${
        request.employeeCashId ? ` (حركة #${request.employeeCashId})` : ''
      }.`;
      accentColor = '#047857';
      extraRows.push({ label: 'الحالة', value: 'تم التنفيذ' });
      if (request.employeeCashId) {
        extraRows.push({ label: 'رقم حركة العهدة', value: `#${request.employeeCashId}` });
      }
    }

    if (actorName) {
      extraRows.push({ label: 'تم بواسطة', value: actorName });
    }

    await prisma.notifications
      .create({
        data: {
          title: title.slice(0, 55),
          type: 'internal_request_status',
          message: message.slice(0, 250),
          userId: normalizedUsername,
          isRead: false,
        },
      })
      .catch((e) => console.error('Requester notif error:', e));

    if (requester.email) {
      await sendInternalRequestEmail({
        to: requester.email,
        subject: title,
        heading: title,
        accentColor,
        summaryText: message,
        rows: extraRows,
      });
    }
  } catch (err) {
    console.error('Error notifying requester:', err);
  }
}

export async function revertRequestsForDeletedCash(params: {
  employeeCashId: number;
  deletedAmount: number;
  actorName?: string;
}): Promise<InternalRequestRow[]> {
  const { employeeCashId, deletedAmount, actorName } = params;
  const linkedRows = await prisma.$queryRawUnsafe<any[]>(
    'SELECT * FROM InternalRequest WHERE employeeCashId = ?',
    employeeCashId
  );
  if (linkedRows.length === 0) return [];

  const now = new Date();
  const dateStr = `${now.toLocaleDateString('en-GB')} ${now.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  })}`;
  const actorLabel = actorName || 'مستخدم';
  const amountStr = `${Number(deletedAmount || 0).toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })} ر.س`;

  const allUsers = await prisma.user.findMany({
    select: { id: true, username: true, email: true },
  });

  const reverted: InternalRequestRow[] = [];

  for (const raw of linkedRows) {
    const reqRow = normalizeRow(raw);
    const auditLine = `[إلغاء تنفيذ - ${dateStr}]: تم حذف حركة تغذية العهدة #${employeeCashId} (بمبلغ ${amountStr}) بواسطة ${actorLabel}، وأُعيد الطلب إلى قيد التنفيذ.`;
    const updatedNotes = reqRow.notes ? `${reqRow.notes}\n${auditLine}` : auditLine;

    await prisma.$executeRawUnsafe(
      `UPDATE InternalRequest
       SET status = 'قيد التنفيذ', fulfilledAmount = NULL, employeeCashId = NULL, fulfilledAt = NULL, notes = ?, updatedAt = ?
       WHERE id = ?`,
      updatedNotes,
      now,
      reqRow.id
    );

    const refreshed = await prisma.$queryRawUnsafe<any[]>(
      'SELECT * FROM InternalRequest WHERE id = ? LIMIT 1',
      reqRow.id
    );
    if (refreshed[0]) {
      reverted.push(normalizeRow(refreshed[0]));
    }

    const targets = new Set<string>();
    if (reqRow.requestedBy && reqRow.requestedBy !== 'النظام (مراقب الرصيد)') {
      targets.add(reqRow.requestedBy.trim().toLowerCase());
    }
    if (reqRow.reviewedBy) {
      targets.add(reqRow.reviewedBy.trim().toLowerCase());
    }

    const title = `إعادة الطلب ${reqRow.requestNumber} لقيد التنفيذ`;
    const msg = `تم حذف حركة تغذية العهدة #${employeeCashId} (${amountStr}) بواسطة ${actorLabel}، وأُعيد الطلب ${reqRow.requestNumber} إلى حالة قيد التنفيذ.`;

    for (const targetUsername of Array.from(targets)) {
      const userObj = allUsers.find(
        (u) => u.username?.toLowerCase().trim() === targetUsername
      );
      if (!userObj || !userObj.username) continue;

      const uname = userObj.username.toLowerCase().trim();
      await prisma.notifications
        .create({
          data: {
            title: title.slice(0, 55),
            type: 'internal_request_status',
            message: msg.slice(0, 250),
            userId: uname,
            isRead: false,
          },
        })
        .catch((e) => console.error('Revert notif error:', e));

      if (userObj.email) {
        await sendInternalRequestEmail({
          to: userObj.email,
          subject: title,
          heading: title,
          accentColor: '#B45309',
          summaryText: msg,
          rows: [
            { label: 'رقم الطلب', value: reqRow.requestNumber },
            { label: 'حركة التغذية المحذوفة', value: `#${employeeCashId}` },
            { label: 'المبلغ', value: amountStr },
            { label: 'تم الحذف بواسطة', value: actorLabel },
            { label: 'الحالة الحالية', value: 'قيد التنفيذ' },
          ],
        });
      }
    }
  }

  return reverted;
}

export async function syncRequestsForUpdatedCash(params: {
  employeeCashId: number;
  newFeedAmount: number;
  actorName?: string;
}): Promise<InternalRequestRow[]> {
  const { employeeCashId, newFeedAmount, actorName } = params;
  const linkedRows = await prisma.$queryRawUnsafe<any[]>(
    'SELECT * FROM InternalRequest WHERE employeeCashId = ?',
    employeeCashId
  );
  if (linkedRows.length === 0) return [];

  const now = new Date();
  const dateStr = `${now.toLocaleDateString('en-GB')} ${now.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  })}`;
  const actorLabel = actorName || 'مستخدم';
  const newAmt = Number(newFeedAmount || 0);
  const newAmtStr = `${newAmt.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })} ر.س`;

  const allUsers = await prisma.user.findMany({
    select: { id: true, username: true, email: true },
  });

  const reverted: InternalRequestRow[] = [];

  for (const raw of linkedRows) {
    const reqRow = normalizeRow(raw);
    const stillSatisfies =
      newAmt > 0 &&
      (reqRow.source === 'auto'
        ? newAmt + 0.001 >= reqRow.requestedAmount
        : Math.abs(newAmt - reqRow.requestedAmount) < 0.01);

    if (stillSatisfies) {
      await prisma.$executeRawUnsafe(
        'UPDATE InternalRequest SET fulfilledAmount = ?, updatedAt = ? WHERE id = ?',
        Number(newAmt.toFixed(2)),
        now,
        reqRow.id
      );
      continue;
    }

    const reqAmtStr = `${reqRow.requestedAmount.toLocaleString('en-US', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    })} ر.س`;
    const auditLine = `[إعادة فتح بعد التعديل - ${dateStr}]: تم تعديل مبلغ حركة التغذية #${employeeCashId} إلى ${newAmtStr} (المطلوب: ${reqAmtStr}) بواسطة ${actorLabel}، وأُعيد الطلب إلى قيد التنفيذ.`;
    const updatedNotes = reqRow.notes ? `${reqRow.notes}\n${auditLine}` : auditLine;

    await prisma.$executeRawUnsafe(
      `UPDATE InternalRequest
       SET status = 'قيد التنفيذ', fulfilledAmount = NULL, employeeCashId = NULL, fulfilledAt = NULL, notes = ?, updatedAt = ?
       WHERE id = ?`,
      updatedNotes,
      now,
      reqRow.id
    );

    const refreshed = await prisma.$queryRawUnsafe<any[]>(
      'SELECT * FROM InternalRequest WHERE id = ? LIMIT 1',
      reqRow.id
    );
    if (refreshed[0]) {
      reverted.push(normalizeRow(refreshed[0]));
    }

    const targets = new Set<string>();
    if (reqRow.requestedBy && reqRow.requestedBy !== 'النظام (مراقب الرصيد)') {
      targets.add(reqRow.requestedBy.trim().toLowerCase());
    }
    if (reqRow.reviewedBy) {
      targets.add(reqRow.reviewedBy.trim().toLowerCase());
    }

    const title = `إعادة الطلب ${reqRow.requestNumber} لقيد التنفيذ`;
    const msg = `تم تعديل مبلغ حركة التغذية #${employeeCashId} إلى ${newAmtStr} (لا يطابق المطلوب ${reqAmtStr})، وأُعيد الطلب ${reqRow.requestNumber} إلى قيد التنفيذ.`;

    for (const targetUsername of Array.from(targets)) {
      const userObj = allUsers.find(
        (u) => u.username?.toLowerCase().trim() === targetUsername
      );
      if (!userObj || !userObj.username) continue;

      const uname = userObj.username.toLowerCase().trim();
      await prisma.notifications
        .create({
          data: {
            title: title.slice(0, 55),
            type: 'internal_request_status',
            message: msg.slice(0, 250),
            userId: uname,
            isRead: false,
          },
        })
        .catch((e) => console.error('Update revert notif error:', e));

      if (userObj.email) {
        await sendInternalRequestEmail({
          to: userObj.email,
          subject: title,
          heading: title,
          accentColor: '#B45309',
          summaryText: msg,
          rows: [
            { label: 'رقم الطلب', value: reqRow.requestNumber },
            { label: 'حركة التغذية المعدلة', value: `#${employeeCashId}` },
            { label: 'المبلغ المطلوب', value: reqAmtStr },
            { label: 'المبلغ بعد التعديل', value: newAmtStr },
            { label: 'تم التعديل بواسطة', value: actorLabel },
            { label: 'الحالة الحالية', value: 'قيد التنفيذ' },
          ],
        });
      }
    }
  }

  return reverted;
}
