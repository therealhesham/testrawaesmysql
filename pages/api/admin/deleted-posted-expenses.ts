import type { NextApiRequest, NextApiResponse } from 'next';
import prisma from 'lib/prisma';
import { checkAccountingPermission } from 'lib/accountingPermissions';
import { deleteDaftraJournal } from 'lib/daftraJournalHelper';
import { logAccountingActionFromRequest } from 'lib/accountingLogger';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const perm = await checkAccountingPermission(req, 'عرض صفحة المراجعة');
  if (!perm.allowed) {
    return res.status(perm.status).json({ error: perm.error });
  }

  if (req.method === 'GET') {
    try {
      const rows = await prisma.$queryRawUnsafe<any[]>(
        `SELECT * FROM DeletedPostedExpense WHERE status = 'pending' ORDER BY createdAt DESC, id DESC`
      );
      const formatted = rows.map((r) => ({
        id: Number(r.id),
        originalExpenseId: Number(r.originalExpenseId),
        daftraJournalId: String(r.daftraJournalId),
        expenseType: String(r.expenseType || 'مصروف'),
        contractNumber: r.contractNumber || '',
        expenseCard: r.expenseCard || '',
        amount: Number(r.amount || 0),
        description: r.description || '',
        deletedBy: r.deletedBy || 'مستخدم',
        status: String(r.status),
        createdAt: new Date(r.createdAt).toISOString(),
      }));
      return res.status(200).json(formatted);
    } catch (error) {
      console.error('Error fetching deleted posted expenses:', error);
      return res.status(500).json({ error: 'فشل في جلب المصروفات المحذوفة' });
    }
  }

  if (req.method === 'POST') {
    const id = Number(req.body?.id);
    const action = String(req.body?.action || '');
    if (!id || Number.isNaN(id)) {
      return res.status(400).json({ error: 'معرف التنبيه مطلوب' });
    }

    try {
      const rows = await prisma.$queryRawUnsafe<any[]>(
        `SELECT * FROM DeletedPostedExpense WHERE id = ? LIMIT 1`,
        id
      );
      if (rows.length === 0) {
        return res.status(404).json({ error: 'السجل غير موجود' });
      }
      const item = rows[0];
      if (item.status !== 'pending') {
        return res.status(400).json({ error: 'تمت معالجة هذا التنبيه مسبقاً' });
      }

      const now = new Date();
      if (action === 'delete_from_daftra') {
        const delRes = await deleteDaftraJournal(String(item.daftraJournalId));
        if (!delRes.deleted) {
          return res.status(400).json({
            error: `تعذر حذف القيد #${item.daftraJournalId} من دفترة: ${delRes.message}`,
          });
        }
        await prisma.$executeRawUnsafe(
          `UPDATE DeletedPostedExpense SET status = 'deleted_from_daftra', resolvedBy = ?, resolvedAt = ? WHERE id = ?`,
          perm.username || null,
          now,
          id
        );
        await logAccountingActionFromRequest(req, {
          action: `حذف قيد مصروف محذوف من دفترة - #${item.daftraJournalId}`,
          actionType: 'delete_daftra_journal',
          actionStatus: 'success',
          actionAmount: Number(item.amount || 0),
          actionNotes: `تم حذف القيد #${item.daftraJournalId} من دفترة بعد حذف المصروف #${item.originalExpenseId} (${item.expenseType}) من وصل`,
        });
        return res.status(200).json({
          message: `تم حذف القيد #${item.daftraJournalId} من دفترة بنجاح`,
        });
      }

      if (action === 'keep') {
        await prisma.$executeRawUnsafe(
          `UPDATE DeletedPostedExpense SET status = 'kept_in_daftra', resolvedBy = ?, resolvedAt = ? WHERE id = ?`,
          perm.username || null,
          now,
          id
        );
        await logAccountingActionFromRequest(req, {
          action: `إغلاق تنبيه مصروف محذوف مع إبقاء القيد بدفترة - #${item.daftraJournalId}`,
          actionType: 'dismiss_deleted_expense_alert',
          actionStatus: 'success',
          actionAmount: Number(item.amount || 0),
          actionNotes: `تم إغلاق التنبيه وإبقاء القيد #${item.daftraJournalId} في دفترة للمصروف المحذوف #${item.originalExpenseId}`,
        });
        return res.status(200).json({
          message: 'تم إغلاق التنبيه وإبقاء القيد في دفترة',
        });
      }

      return res.status(400).json({ error: 'إجراء غير معروف' });
    } catch (error) {
      console.error('Error processing deleted posted expense:', error);
      return res.status(500).json({ error: 'فشل في تنفيذ الإجراء' });
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
