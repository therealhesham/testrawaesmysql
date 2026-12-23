import type { NextApiRequest, NextApiResponse } from 'next';
import prisma from '../globalprisma';

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== 'POST') {
    return res.status(405).json({ message: 'Method Not Allowed' });
  }

  const { orderId, journalStage, installmentPaymentId, foreignOfficeFeeId, expenseId, expenseType, daftraJournalNumber, notes, userId, clientId, clientName, contractNumber } = req.body;

  if (!orderId && !expenseId && !installmentPaymentId && !foreignOfficeFeeId) {
    return res.status(400).json({ message: 'معرف الطلب أو المصروف أو الدفعة أو رسوم المكتب مطلوب' });
  }

  try {
    const journalNum = (daftraJournalNumber || '').trim() || 'مرحل يدوياً';

    if (foreignOfficeFeeId) {
      const feeRows: any[] = await (prisma as any).$queryRawUnsafe(
        'SELECT id, orderId, credit, debit, description, clientName, contractNumber FROM foreignOfficeFinancial WHERE id = ? LIMIT 1',
        Number(foreignOfficeFeeId)
      );
      if (!feeRows?.[0]) {
        return res.status(404).json({ message: 'سجل رسوم المكتب غير موجود' });
      }
      await (prisma as any).$executeRawUnsafe(
        'UPDATE foreignOfficeFinancial SET isJournalPosted = 1, daftraJournalId = ?, journalPostedAt = NOW(3) WHERE id = ?',
        journalNum,
        Number(foreignOfficeFeeId)
      );

      try {
        const parsedUserId = userId ? Number(userId) : null;
        let validUserId: number | null = null;
        if (parsedUserId) {
          const u = await prisma.user.findUnique({ where: { id: parsedUserId }, select: { id: true } });
          if (u) validUserId = u.id;
        }
        const fRow = feeRows[0];
        const creditUsd = Number(fRow.credit || 0);
        const debitUsd = Number(fRow.debit || 0);
        const isDebitFee = debitUsd > 0 && creditUsd === 0;
        const amountUsd = isDebitFee ? debitUsd : creditUsd;
        const directionLabel = isDebitFee ? 'مستحق لنا (مدين)' : 'مستحق للمكتب (دائن)';
        await (prisma as any).accountSystemLogs.create({
          data: {
            action: `تعيين قيد رسوم مكتب خارجي مرحل يدوياً (#${fRow.id})${fRow.contractNumber ? ` - عقد ${fRow.contractNumber}` : ''}`,
            actionType: 'daftra_manual_entry',
            actionStatus: 'success',
            actionAmount: amountUsd * 3.75,
            actionUserId: validUserId,
            actionNotes: `تم نقل قيد رسوم المكتب الخارجي (${directionLabel}) لقائمة القيود المرحلة يدوياً (رقم القيد بدفترة: ${journalNum})${notes ? ` - ملاحظات: ${notes}` : ''}`
          }
        });
      } catch {}

      return res.status(200).json({
        message: 'تم تعيين قيد رسوم المكتب الخارجي كمرحل يدوياً بنجاح',
      });
    }

    if (installmentPaymentId) {
      const payRows: any[] = await (prisma as any).$queryRawUnsafe(
        'SELECT id, orderId, installmentNumber, amount FROM OrderInstallmentPayment WHERE id = ? LIMIT 1',
        Number(installmentPaymentId)
      );
      if (!payRows?.[0]) {
        return res.status(404).json({ message: 'الدفعة غير موجودة' });
      }
      await (prisma as any).$executeRawUnsafe(
        'UPDATE OrderInstallmentPayment SET isJournalPosted = 1, daftraJournalId = ?, journalPostedAt = NOW(3) WHERE id = ?',
        journalNum,
        Number(installmentPaymentId)
      );

      try {
        const parsedUserId = userId ? Number(userId) : null;
        let validUserId: number | null = null;
        if (parsedUserId) {
          const u = await prisma.user.findUnique({ where: { id: parsedUserId }, select: { id: true } });
          if (u) validUserId = u.id;
        }
        const payRow = payRows[0];
        await (prisma as any).accountSystemLogs.create({
          data: {
            action: `تعيين قيد دفعة عقد مرحل يدوياً - الدفعة #${payRow.installmentNumber} للطلب #${payRow.orderId}${contractNumber ? ` (${contractNumber})` : ''}`,
            actionType: 'daftra_manual_entry',
            actionStatus: 'success',
            actionAmount: payRow.amount ? Number(payRow.amount) : 0,
            actionUserId: validUserId,
            actionNotes: `تم نقل قيد الدفعة لقائمة القيود المرحلة يدوياً (رقم القيد بدفترة: ${journalNum})${clientName ? ` - العميل: ${clientName}` : ''}${notes ? ` - ملاحظات: ${notes}` : ''}`
          }
        });
      } catch {}

      return res.status(200).json({
        message: 'تم تعيين قيد الدفعة كمرحل يدوياً بنجاح',
      });
    }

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
    let updatedOrder = existingOrder;
    const manualStageCols: Record<string, { flag: string; idCol: string; atCol: string }> = {
      secondary: { flag: 'isSecondJournalPosted', idCol: 'secondDaftraJournalId', atCol: 'secondJournalPostedAt' },
      third: { flag: 'isThirdJournalPosted', idCol: 'thirdDaftraJournalId', atCol: 'thirdJournalPostedAt' },
      fourth: { flag: 'isFourthJournalPosted', idCol: 'fourthDaftraJournalId', atCol: 'fourthJournalPostedAt' },
    };
    if (journalStage && manualStageCols[journalStage]) {
      const cols = manualStageCols[journalStage];
      await (prisma as any).$executeRawUnsafe(
        `UPDATE neworder SET ${cols.flag} = 1, ${cols.idCol} = ?, ${cols.atCol} = NOW(3) WHERE id = ?`,
        journalNum,
        Number(orderId)
      );
    } else {
      updatedOrder = await (prisma as any).neworder.update({
        where: { id: Number(orderId) },
        data: {
          isJournalPosted: true,
          daftraJournalId: journalNum,
          journalPostedAt: new Date()
        }
      });
    }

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
