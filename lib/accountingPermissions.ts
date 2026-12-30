import type { NextApiRequest } from 'next';
import { jwtDecode } from 'jwt-decode';
import prisma from 'lib/prisma';

export type AccountingPermissionAction =
  | 'عرض'
  | 'إضافة'
  | 'تغذية العهدة'
  | 'تعديل'
  | 'حذف'
  | 'عرض صفحة المراجعة'
  | 'إدارة بطاقات المصروفات'
  | 'إدارة قائمة أنواع المصروفات';

export interface AccountingPermissionResult {
  allowed: boolean;
  status: number;
  error?: string;
  userId?: number;
  username?: string;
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

export async function checkAccountingPermission(
  req: NextApiRequest,
  action: AccountingPermissionAction
): Promise<AccountingPermissionResult> {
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

    const accPerms = rolePermissions?.['إدارة المحاسبة'] || {};
    const hasAction =
      accPerms?.[action] === true ||
      (action === 'عرض صفحة المراجعة' && accPerms?.['عرض صفحة المراجعة '] === true);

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
