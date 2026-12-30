import type { NextApiRequest, NextApiResponse } from 'next';
import prisma from 'lib/prisma';
import { jwtDecode } from 'jwt-decode';
import {
  buildWorkerScopeWhere,
  isWorkerReservedFromOrders,
  normalizeWorkerDisplayOrder,
  sortByDisplayOrderAsc,
} from 'lib/workerDisplayOrder';

function getAuthToken(req: NextApiRequest): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const t = authHeader.slice(7).trim();
    if (t) return t;
  }
  const cookieHeader = req.headers.cookie;
  if (cookieHeader) {
    const cookies: Record<string, string> = {};
    cookieHeader.split(';').forEach((part) => {
      const idx = part.indexOf('=');
      if (idx > 0) {
        const k = part.slice(0, idx).trim();
        const v = part.slice(idx + 1).trim();
        try {
          cookies[k] = decodeURIComponent(v);
        } catch {
          cookies[k] = v;
        }
      }
    });
    return cookies.authToken || cookies.token || null;
  }
  return null;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ message: 'Method Not Allowed' });
  }

  try {
    const rawToken = getAuthToken(req);
    if (!rawToken) {
      return res.status(401).json({ message: 'غير مصرح بالوصول' });
    }

    let userId: number | null = null;
    try {
      const decoded = jwtDecode(rawToken) as any;
      userId = decoded?.id ? Number(decoded.id) : null;
    } catch {
      return res.status(401).json({ message: 'جلسة غير صالحة' });
    }

    const { action, ids, field, value, genderMode, contractType } = req.body as {
      action?: 'approve' | 'unapprove' | 'delete' | 'bulk_update' | 'push_to_top';
      ids?: Array<number | string>;
      field?: string;
      value?: any;
      genderMode?: 'female' | 'male';
      contractType?: 'recruitment' | 'rental';
    };

    if (!action || !['approve', 'unapprove', 'delete', 'bulk_update', 'push_to_top'].includes(action)) {
      return res.status(400).json({ message: 'إجراء غير صالح' });
    }

    const cleanIds = Array.from(
      new Set((Array.isArray(ids) ? ids : []).map((x) => Number(x)).filter((n) => Number.isFinite(n) && n > 0))
    );

    if (cleanIds.length === 0) {
      return res.status(400).json({ message: 'يرجى تحديد سجل واحد على الأقل' });
    }

    if (action === 'approve' || action === 'unapprove') {
      const isApproved = action === 'approve';
      const updated = await prisma.homemaid.updateMany({
        where: { id: { in: cleanIds } },
        data: { isApproved },
      });

      // Keep Tier-1 (available+approved) displayOrder compacted and move newly approved to next free slot
      try {
        await Promise.all([
          normalizeWorkerDisplayOrder('female', 'recruitment', isApproved ? cleanIds : []),
          normalizeWorkerDisplayOrder('female', 'rental', isApproved ? cleanIds : []),
          normalizeWorkerDisplayOrder('male', 'recruitment', isApproved ? cleanIds : []),
          normalizeWorkerDisplayOrder('male', 'rental', isApproved ? cleanIds : []),
        ]);
      } catch (normErr) {
        console.warn('normalizeWorkerDisplayOrder warning:', normErr);
      }

      if (userId) {
        try {
          await prisma.systemUserLogs.create({
            data: {
              userId,
              actionType: 'update',
              beneficiary: 'homemaid',
              pageRoute: '/admin/fulllist',
              action: isApproved
                ? `اعتماد جماعي لعدد ${updated.count} من العمالة`
                : `إلغاء اعتماد جماعي لعدد ${updated.count} من العمالة`,
              details: `المعرفات: ${cleanIds.join(', ')}`,
            } as any,
          });
        } catch {}
      }

      return res.status(200).json({
        success: true,
        affected: updated.count,
        message: isApproved
          ? `تم اعتماد ${updated.count} سجل بنجاح`
          : `تم إلغاء اعتماد ${updated.count} سجل بنجاح`,
      });
    }

    if (action === 'push_to_top') {
      const scopeGender: 'female' | 'male' = genderMode === 'male' ? 'male' : 'female';
      const scopeContract: 'recruitment' | 'rental' = contractType === 'rental' ? 'rental' : 'recruitment';
      const scopeWhere = buildWorkerScopeWhere(scopeGender, scopeContract);

      const rawRows = await prisma.homemaid.findMany({
        where: scopeWhere,
        select: {
          id: true,
          displayOrder: true,
          isApproved: true,
          NewOrder: { select: { bookingstatus: true } },
        },
      });
      const rows = sortByDisplayOrderAsc(rawRows);

      const selectedSet = new Set(cleanIds);
      const tier1Selected: typeof rows = [];
      const tier1Rest: typeof rows = [];
      const tier2Unapproved: typeof rows = [];
      const tier3Reserved: typeof rows = [];

      for (const r of rows) {
        if (isWorkerReservedFromOrders(r.NewOrder)) {
          tier3Reserved.push(r);
        } else if (r.isApproved) {
          if (selectedSet.has(r.id)) tier1Selected.push(r);
          else tier1Rest.push(r);
        } else {
          tier2Unapproved.push(r);
        }
      }

      if (tier1Selected.length === 0) {
        return res.status(400).json({
          message: 'يمكن رفع السجلات المتوفرة للحجز (المعتمدة وغير المحجوزة) فقط إلى المقدمة',
        });
      }

      const ordered = [...tier1Selected, ...tier1Rest, ...tier2Unapproved, ...tier3Reserved];
      const total = ordered.length;
      const updates: Array<{ id: number; displayOrder: number }> = [];
      for (let i = 0; i < total; i++) {
        const nextOrder = i + 1;
        if (ordered[i].displayOrder !== nextOrder) {
          updates.push({ id: ordered[i].id, displayOrder: nextOrder });
        }
      }

      if (updates.length > 0) {
        await prisma.$transaction(
          updates.map((u) =>
            prisma.homemaid.update({
              where: { id: u.id },
              data: { displayOrder: u.displayOrder },
            })
          )
        );
      }

      if (userId) {
        try {
          await prisma.systemUserLogs.create({
            data: {
              userId,
              actionType: 'update',
              beneficiary: 'homemaid',
              pageRoute: '/admin/fulllist',
              action: `رفع ${tier1Selected.length} سجل إلى مقدمة ترتيب العرض`,
              details: `المعرفات: ${tier1Selected.map((r) => r.id).join(', ')}`,
            } as any,
          });
        } catch {}
      }

      const skippedCount = cleanIds.length - tier1Selected.length;
      return res.status(200).json({
        success: true,
        affected: tier1Selected.length,
        message:
          skippedCount > 0
            ? `تم رفع ${tier1Selected.length} سجل إلى المقدمة (تجاهل ${skippedCount} غير متوفر للحجز)`
            : `تم رفع ${tier1Selected.length} سجل إلى مقدمة القائمة بنجاح`,
      });
    }

    if (action === 'bulk_update') {
      const allowedFields = [
        'gender',
        'professionId',
        'contractType',
        'officeName',
        'isApproved',
        'Religion',
        'Salary',
      ];
      if (!field || !allowedFields.includes(field)) {
        return res.status(400).json({ message: 'الحقل المختار غير مدعوم للتعديل الجماعي' });
      }

      const updateData: Record<string, any> = {};
      let humanDesc = '';

      if (field === 'gender') {
        const g = String(value || '').trim().toLowerCase();
        if (g !== 'male' && g !== 'female') {
          return res.status(400).json({ message: 'قيمة الجنس يجب أن تكون ذكر أو أنثى' });
        }
        updateData.gender = g;
        humanDesc = `الجنس إلى "${g === 'male' ? 'ذكر' : 'أنثى'}"`;
      } else if (field === 'professionId') {
        const pId = Number(value);
        if (!Number.isFinite(pId) || pId <= 0) {
          return res.status(400).json({ message: 'يرجى اختيار مهنة صالحة' });
        }
        const prof = await prisma.professions.findUnique({ where: { id: pId }, select: { id: true, name: true } });
        if (!prof) {
          return res.status(404).json({ message: 'المهنة غير موجودة' });
        }
        updateData.professionId = prof.id;
        humanDesc = `المهنة إلى "${prof.name}"`;
      } else if (field === 'contractType') {
        const ct = String(value || '').trim();
        if (ct !== 'recruitment' && ct !== 'rental') {
          return res.status(400).json({ message: 'نوع العقد يجب أن يكون استقدام أو تأجير' });
        }
        updateData.contractType = ct;
        humanDesc = `نوع العقد إلى "${ct === 'recruitment' ? 'استقدام' : 'تأجير'}"`;
      } else if (field === 'officeName') {
        const offName = String(value || '').trim();
        if (!offName) {
          return res.status(400).json({ message: 'يرجى اختيار المكتب الخارجي' });
        }
        const office = await prisma.offices.findFirst({ where: { office: offName }, select: { office: true } });
        if (!office) {
          return res.status(404).json({ message: 'المكتب الخارجي غير موجود' });
        }
        updateData.officeName = office.office;
        humanDesc = `المكتب الخارجي إلى "${office.office}"`;
      } else if (field === 'isApproved') {
        const approved = value === true || value === 'true' || value === 1 || value === '1';
        updateData.isApproved = approved;
        humanDesc = `حالة الاعتماد إلى "${approved ? 'تم الاعتماد' : 'بانتظار الاعتماد'}"`;
      } else if (field === 'Religion') {
        const rel = String(value || '').trim();
        if (!rel) {
          return res.status(400).json({ message: 'يرجى تحديد الديانة' });
        }
        updateData.Religion = rel;
        humanDesc = `الديانة إلى "${rel}"`;
      } else if (field === 'Salary') {
        const cleaned = String(value ?? '').replace(/[^0-9.]/g, '').trim();
        const num = Number(cleaned);
        if (!cleaned || !Number.isFinite(num) || num <= 0) {
          return res.status(400).json({ message: 'يرجى إدخال راتب شهري صالح أكبر من صفر' });
        }
        updateData.Salary = String(num);
        humanDesc = `الراتب الشهري إلى "${num} ر.س"`;
      }

      const updated = await prisma.homemaid.updateMany({
        where: { id: { in: cleanIds } },
        data: updateData,
      });

      if (field === 'isApproved' || field === 'gender' || field === 'contractType') {
        try {
          const newlyApproved = field === 'isApproved' && updateData.isApproved === true ? cleanIds : [];
          await Promise.all([
            normalizeWorkerDisplayOrder('female', 'recruitment', newlyApproved),
            normalizeWorkerDisplayOrder('female', 'rental', newlyApproved),
            normalizeWorkerDisplayOrder('male', 'recruitment', newlyApproved),
            normalizeWorkerDisplayOrder('male', 'rental', newlyApproved),
          ]);
        } catch (normErr) {
          console.warn('normalizeWorkerDisplayOrder warning (bulk_update):', normErr);
        }
      }

      if (userId) {
        try {
          await prisma.systemUserLogs.create({
            data: {
              userId,
              actionType: 'update',
              beneficiary: 'homemaid',
              pageRoute: '/admin/fulllist',
              action: `تعديل حقل موحد (${humanDesc}) لعدد ${updated.count} سجل`,
              details: `المعرفات: ${cleanIds.join(', ')}`,
            } as any,
          });
        } catch {}
      }

      return res.status(200).json({
        success: true,
        affected: updated.count,
        message: `تم تحديث ${humanDesc} لعدد ${updated.count} سجل بنجاح`,
      });
    }

    // Delete action — enforce delete permission & protect workers with active orders
    if (!userId) {
      return res.status(403).json({ message: 'غير مصرح بالحذف' });
    }
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { role: true },
    });
    const perms = (user?.role?.permissions as any) || {};
    const isOwner =
      String(user?.role?.name || '').toLowerCase() === 'owner' ||
      String(user?.role?.name || '') === 'مالك' ||
      Boolean(user?.admin);
    const canDelete = isOwner || Boolean(perms?.['إدارة العاملات']?.['حذف']);
    if (!canDelete) {
      return res.status(403).json({ message: 'لا تملك صلاحية الحذف' });
    }

    // Find which selected workers have active orders so we don't delete them
    const workers = await prisma.homemaid.findMany({
      where: { id: { in: cleanIds } },
      select: {
        id: true,
        NewOrder: {
          select: { bookingstatus: true },
        },
      },
    });

    const deletableIds: number[] = [];
    const skippedIds: number[] = [];
    for (const w of workers) {
      const hasActiveOrder = w.NewOrder.some((o) => {
        const st = String(o.bookingstatus || '').toLowerCase();
        return st !== 'cancelled' && st !== 'rejected';
      });
      if (hasActiveOrder) {
        skippedIds.push(w.id);
      } else {
        deletableIds.push(w.id);
      }
    }

    let deletedCount = 0;
    if (deletableIds.length > 0) {
      const del = await prisma.homemaid.deleteMany({
        where: { id: { in: deletableIds } },
      });
      deletedCount = del.count;

      try {
        await prisma.systemUserLogs.create({
          data: {
            userId,
            actionType: 'delete',
            beneficiary: 'homemaid',
            pageRoute: '/admin/fulllist',
            action: `حذف جماعي لعدد ${deletedCount} من العمالة`,
            details: `المحذوفة: ${deletableIds.join(', ')}${skippedIds.length ? ` | المستثناة لوجود طلب نشط: ${skippedIds.join(', ')}` : ''}`,
          } as any,
        });
      } catch {}
    }

    return res.status(200).json({
      success: true,
      affected: deletedCount,
      skipped: skippedIds.length,
      message:
        skippedIds.length > 0
          ? `تم حذف ${deletedCount} سجل، وتم استثناء ${skippedIds.length} سجل لارتباطها بطلبات نشطة`
          : `تم حذف ${deletedCount} سجل بنجاح`,
    });
  } catch (error: any) {
    console.error('Bulk homemaid action error:', error);
    return res.status(500).json({ message: error?.message || 'حدث خطأ أثناء تنفيذ الإجراء الجماعي' });
  }
}
