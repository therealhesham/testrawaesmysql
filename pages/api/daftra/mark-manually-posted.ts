import type { NextApiRequest, NextApiResponse } from 'next';
import prisma from '../globalprisma';

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== 'POST') {
    return res.status(405).json({ message: 'Method Not Allowed' });
  }

  const { orderId, expenseId, expenseType, daftraJournalNumber, notes, userId, clientId, clientName, contractNumber } = req.body;

  if (!orderId && !expenseId) {
    return res.status(400).json({ message: 'معرف الطلب أو المصروف مطلوب' });
  }

  try {
    const journalNum = (daftraJournalNumber || '').trim() || 'مرحل يدوياً';

    if (expenseId) {
      const existingExpense: any = await (prisma as any).employeeCashDetail.findUnique({
        where: { id: Number(expenseId) },
        select: { id: true, credit: true, expenseType: true, contractNumber: true, description: true }
      });
      if (!existingExpense) {
        return res.status(404).json({ message: 'المصروف غير موجود' });
      }
      const updatedExpense = await (prisma as any).employeeCashDetail.update({
        where: { id: Number(expenseId) },
        data: { daftraJournalId: journalNum }
      });

      try {
        const parsedUserId = userId ? Number(userId) : null;
        let validUserId: number | null = null;
        if (parsedUserId) {
          const u = await prisma.user.findUnique({ where: { id: parsedUserId }, select: { id: true } });
          if (u) validUserId = u.id;
        }
        await (prisma as any).accountSystemLogs.create({
          data: {
            action: `تعيين مصروف عهدة مرحل يدوياً - ${expenseType || existingExpense.expenseType || 'مصروف'} (#${expenseId})`,
            actionType: 'daftra_manual_entry',
            actionStatus: 'success',
            actionAmount: existingExpense.credit ? Number(existingExpense.credit) : 0,
            actionUserId: validUserId,
            actionNotes: `تم نقل مصروف العهدة لقائمة القيود المرحلة يدوياً (رقم القيد بدفترة: ${journalNum})${notes ? ` - ملاحظات: ${notes}` : ''}`
          }
        });
      } catch {}

      return res.status(200).json({
        message: 'تم نقل مصروف العهدة إلى قائمة القيود المرحلة بنجاح',
        expense: updatedExpense
      });
    }

    const existingOrder: any = await (prisma as any).neworder.findUnique({
      where: { id: Number(orderId) },
      select: {
        id: true,
        ClientName: true,
        clientID: true,
        Total: true,
        isJournalPosted: true,
        daftraJournalId: true,
        arrivals: {
          select: {
            InternalmusanedContract: true
          }
        }
      }
    });

    if (!existingOrder) {
      return res.status(404).json({ message: 'الطلب غير موجود' });
    }

    // Update order status as posted
    const updatedOrder = await (prisma as any).neworder.update({
      where: { id: Number(orderId) },
      data: {
        isJournalPosted: true,
        daftraJournalId: journalNum,
        journalPostedAt: new Date()
      }
    });

    // Log action to accountSystemLogs
    try {
      const contract = contractNumber || existingOrder.arrivals?.[0]?.InternalmusanedContract || '';
      const client = clientName || existingOrder.ClientName || 'عميل';
      const parsedUserId = userId ? Number(userId) : null;

      let validUserId: number | null = null;
      if (parsedUserId) {
        try {
          const u = await prisma.user.findUnique({ where: { id: parsedUserId }, select: { id: true } });
          if (u) validUserId = u.id;
        } catch (e) {}
      }

      let validClientId: number | null = null;
      const targetClientId = clientId ? Number(clientId) : (existingOrder.clientID ? Number(existingOrder.clientID) : null);
      if (targetClientId) {
        try {
          const c = await prisma.client.findUnique({ where: { id: targetClientId }, select: { id: true } });
          if (c) validClientId = c.id;
        } catch (e) {}
      }

      await (prisma as any).accountSystemLogs.create({
        data: {
          action: `تعيين قيد مرحل يدوياً - عقد #${contract || orderId} للعميل ${client}`,
          actionType: 'daftra_manual_entry',
          actionStatus: 'success',
          actionAmount: existingOrder.Total ? Number(existingOrder.Total) : 0,
          actionClientId: validClientId,
          actionUserId: validUserId,
          actionNotes: notes 
            ? `تم تعيين القيد كمرحل مسبقاً (يدوياً): ${notes} (رقم القيد: ${journalNum})`
            : `تم تعيين قيد العقد ${contract || orderId} للعميل ${client} كمرحل مسبقاً برقم قيد (${journalNum})`,
        }
      });
    } catch (logErr) {
      console.warn('Warning creating accounting action log:', logErr);
    }

    return res.status(200).json({
      success: true,
      message: 'تم تعيين القيد كمرحل مسبقاً بنجاح ونقله إلى قائمة القيود المرحلة',
      order: updatedOrder
    });
  } catch (error: any) {
    console.error('Error marking order as manually posted:', error);
    return res.status(500).json({
      message: 'فشل في تحديث حالة القيد',
      error: error.message
    });
  }
}
