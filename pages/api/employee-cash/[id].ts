import { NextApiRequest, NextApiResponse } from 'next';
import { PrismaClient } from '@prisma/client';
import eventBus from 'lib/eventBus';
import { jwtDecode } from 'jwt-decode';
import { logAccountingActionFromRequest } from 'lib/accountingLogger';
import { checkAccountingPermission } from 'lib/accountingPermissions';
import { checkAndNotifyCustodyLowBalance } from 'lib/custodyBalanceMonitor';
import { deleteDaftraJournal, notifyAccountingReviewers } from 'lib/daftraJournalHelper';
import { revertRequestsForDeletedCash, syncRequestsForUpdatedCash } from 'lib/internalRequests';

const prisma = new PrismaClient();

async function handlePostedExpenseEdited(params: {
  detailRecord: any;
  newAmount: number;
  newDesc: string;
  deleteOldDaftraJournal: boolean;
  actorName?: string;
}) {
  const { detailRecord, newAmount, newDesc, deleteOldDaftraJournal, actorName } = params;
  const oldJournalId = String(detailRecord.daftraJournalId || '').trim();
  if (!oldJournalId) return null;

  let daftraDeleteResult: { deleted: boolean; message: string } | null = null;
  if (deleteOldDaftraJournal) {
    daftraDeleteResult = await deleteDaftraJournal(oldJournalId);
  }

  if (!daftraDeleteResult?.deleted) {
    await prisma.$executeRawUnsafe(
      'UPDATE EmployeeCashDetail SET previousDaftraJournalId = ? WHERE id = ?',
      oldJournalId,
      detailRecord.id
    );
  } else {
    await prisma.$executeRawUnsafe(
      'UPDATE EmployeeCashDetail SET previousDaftraJournalId = NULL WHERE id = ?',
      detailRecord.id
    );
  }

  const oldAmount = Number(detailRecord.credit || detailRecord.debit || 0);
  const actorLabel = actorName || 'مستخدم';
  const msg = `تم تعديل مصروف مرحّل سابقاً (#${detailRecord.id} - قيد دفترة #${oldJournalId}) بواسطة ${actorLabel}، وأُعيد إلى قائمة بانتظار الترحيل.`;

  await notifyAccountingReviewers({
    title: 'تعديل مصروف مرحّل لدفترة',
    subject: `تنبيه: تعديل مصروف #${detailRecord.id} (قيد دفترة #${oldJournalId})`,
    message: msg,
    accentColor: '#B45309',
    rows: [
      { label: 'رقم المصروف', value: `#${detailRecord.id}` },
      { label: 'رقم القيد السابق بدفترة', value: `#${oldJournalId}` },
      { label: 'نوع المصروف', value: detailRecord.expenseType || '—' },
      { label: 'المبلغ السابق', value: `${oldAmount.toFixed(2)} ر.س` },
      { label: 'المبلغ الجديد', value: `${newAmount.toFixed(2)} ر.س` },
      { label: 'البيان الجديد', value: newDesc || '—' },
      { label: 'تم التعديل بواسطة', value: actorLabel },
      {
        label: 'حالة القيد في دفترة',
        value: daftraDeleteResult
          ? daftraDeleteResult.deleted
            ? `تم حذف القيد #${oldJournalId} من دفترة تلقائياً`
            : `تعذر الحذف التلقائي (${daftraDeleteResult.message})`
          : `ما زال القيد #${oldJournalId} موجوداً في دفترة (يرجى مراجعته أو حذفه)`,
      },
    ],
  });

  return daftraDeleteResult;
}

async function handlePostedExpenseDeleted(params: {
  detailRecord: any;
  overrideJournalId?: string;
  deleteJournalFromDaftra: boolean;
  actorName?: string;
}) {
  const { detailRecord, overrideJournalId, deleteJournalFromDaftra, actorName } = params;
  const oldJournalId = String(overrideJournalId || detailRecord.daftraJournalId || '').trim();
  if (!oldJournalId) return null;

  let daftraDeleteResult: { deleted: boolean; message: string } | null = null;
  if (deleteJournalFromDaftra) {
    daftraDeleteResult = await deleteDaftraJournal(oldJournalId);
  }

  const oldAmount = Number(detailRecord.credit || detailRecord.debit || 0);
  const actorLabel = actorName || 'مستخدم';

  if (!daftraDeleteResult?.deleted) {
    try {
      await prisma.$executeRawUnsafe(
        `INSERT INTO DeletedPostedExpense
          (originalExpenseId, daftraJournalId, expenseType, contractNumber, expenseCard, amount, description, deletedBy, status, createdAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
        Number(detailRecord.id),
        oldJournalId,
        String(detailRecord.expenseType || detailRecord.subAccount || 'مصروف'),
        detailRecord.contractNumber ? String(detailRecord.contractNumber) : null,
        detailRecord.expenseCard ? String(detailRecord.expenseCard) : null,
        Number(oldAmount.toFixed(2)),
        detailRecord.description ? String(detailRecord.description) : null,
        actorLabel,
        new Date()
      );
    } catch (insertErr) {
      console.error('Failed to record DeletedPostedExpense:', insertErr);
    }
  }
  const msg = `تم حذف مصروف مرحّل سابقاً (#${detailRecord.id} - قيد دفترة #${oldJournalId}) من صفحة العهدة بواسطة ${actorLabel}.`;

  await notifyAccountingReviewers({
    title: 'حذف مصروف مرحّل لدفترة',
    subject: `تنبيه: حذف مصروف #${detailRecord.id} (قيد دفترة #${oldJournalId})`,
    message: msg,
    accentColor: '#B91C1C',
    rows: [
      { label: 'رقم المصروف المحذوف', value: `#${detailRecord.id}` },
      { label: 'رقم القيد بدفترة', value: `#${oldJournalId}` },
      { label: 'نوع المصروف', value: detailRecord.expenseType || '—' },
      { label: 'المبلغ', value: `${oldAmount.toFixed(2)} ر.س` },
      { label: 'البيان', value: detailRecord.description || '—' },
      { label: 'تم الحذف بواسطة', value: actorLabel },
      {
        label: 'حالة القيد في دفترة',
        value: daftraDeleteResult
          ? daftraDeleteResult.deleted
            ? `تم حذف القيد #${oldJournalId} من دفترة بنجاح`
            : `تعذر الحذف التلقائي (${daftraDeleteResult.message})`
          : `ما زال القيد #${oldJournalId} موجوداً في دفترة (يرجى حذفه يدوياً إذا لزم)`,
      },
    ],
  });

  return daftraDeleteResult;
}

const getUserIdFromCookie = (req: NextApiRequest): number | null => {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return null;
  try {
    const cookies: { [key: string]: string } = {};
    cookieHeader.split(";").forEach((cookie) => {
      const [key, value] = cookie.trim().split("=");
      cookies[key] = decodeURIComponent(value);
    });
    if (cookies.authToken) {
      const token = jwtDecode(cookies.authToken) as any;
      return Number(token.id) || null;
    }
  } catch {
    // Ignore token decode errors
  }
  return null;
};

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const { id } = req.query;

  if (req.method === 'GET') {
    const perm = await checkAccountingPermission(req, 'عرض');
    if (!perm.allowed) {
      return res.status(perm.status).json({ error: perm.error });
    }
    try {
      const {
        client,
        movementType,
        fromDate,
        toDate
      } = req.query;

      // Build where clause for filtering employee cash records
      const where: any = {};
      if (id !== 'all') {
        where.employeeId = Number(id);
      }

      if (client && client !== 'all') {
        where.client = client;
      }

      if (fromDate || toDate) {
        where.date = {};
        if (fromDate) {
          where.date.gte = new Date(fromDate as string);
        }
        if (toDate) {
          where.date.lte = new Date(toDate as string);
        }
      }

      // Get employee info from Employee table
      let employeeInfo = null;
      if (id !== 'all') {
        employeeInfo = await prisma.employee.findUnique({
          where: {
            id: Number(id)
          },
          select: {
            id: true,
            name: true,
            position: true,
            department: true
          }
        });
      }

      // Get employee cash detail records
      const cashDetails = await prisma.employeeCashDetail.findMany({
        where,
        orderBy: {
          date: 'desc'
        }
      });

      // Get employee cash records (for settlements)
      const cashWhere: any = { isTemporary: false };
      if (id !== 'all') {
        cashWhere.employeeId = Number(id);
      }
      
      const cashRecords = await prisma.employeeCash.findMany({
        where: cashWhere,
        orderBy: {
          transactionDate: 'desc'
        }
      });

      // Calculate totals from both tables
      const totalDebitFromDetails = cashDetails.reduce((sum, record) => sum + Number(record.debit), 0);
      const totalCreditFromDetails = cashDetails.reduce((sum, record) => sum + Number(record.credit), 0);
      
      const totalReceivedFromCash = cashRecords.reduce((sum, record) => sum + Number(record.receivedAmount), 0);
      const totalExpensesFromCash = cashRecords.reduce((sum, record) => sum + Number(record.expenseAmount), 0);
      
      // Combined totals
      const totalDebit = totalDebitFromDetails + totalReceivedFromCash;
      const totalCredit = totalCreditFromDetails + totalExpensesFromCash;
      const totalBalance = totalDebit - totalCredit;

      // Transform cash details data
      const detailTransactions = cashDetails.map((record) => ({
        id: record.id,
        sortDate: new Date(record.date).getTime(),
        date: record.date.toLocaleDateString('en-GB'),
        month: record.month || record.date.toLocaleDateString('ar-SA', { month: 'long' }),
        mainAccount: record.mainAccount,
        subAccount: record.subAccount,
        client: record.client || employeeInfo?.name,
        debit: Number(record.debit),
        credit: Number(record.credit),
        balance: Number(record.balance),
        description: record.description,
        attachment: record.attachment || 'عرض',
        createdAt: new Date(record.createdAt).getTime(),
        type: 'detail' as const
      }));

      // Transform cash records data
      const cashTransactions = cashRecords.map((record) => ({
        id: record.id,
        sortDate: new Date(record.transactionDate).getTime(),
        date: record.transactionDate.toLocaleDateString('en-GB'),
        month: record.transactionDate.toLocaleDateString('ar-SA', { month: 'long' }),
        mainAccount: 'عهدة نقدية',
        subAccount: 'عهدة الموظف',
        client: employeeInfo?.name || 'الموظف',
        debit: Number(record.receivedAmount),
        credit: Number(record.expenseAmount),
        balance: Number(record.remainingBalance),
        description: record.description || 'عملية عهدة',
        attachment: record.attachment || 'عرض',
        createdAt: new Date(record.createdAt).getTime(),
        type: 'cash' as const
      }));

      const allTransactionsRaw = [...detailTransactions, ...cashTransactions].sort(
        (a, b) => a.sortDate - b.sortDate || a.createdAt - b.createdAt
      );

      // Calculate running balance globally first
      let currentBalance = 0;
      const allTransactionsWithBalance = allTransactionsRaw.map((t) => {
        currentBalance = currentBalance + t.debit - t.credit;
        return {
          id: t.id,
          date: t.date,
          month: t.month,
          mainAccount: t.mainAccount,
          subAccount: t.subAccount,
          client: t.client,
          debit: t.debit,
          credit: t.credit,
          balance: currentBalance,
          description: t.description,
          attachment: t.attachment,
          type: t.type,
          sortTimestamp: t.createdAt
        };
      });

      // Filter by feedStart and feedEnd if provided
      const { feedStart, feedEnd } = req.query;
      let filteredTransactions = allTransactionsWithBalance;
      
      if (feedStart) {
        const startTimestamp = Number(feedStart);
        const endTimestamp = feedEnd === 'latest' ? Infinity : Number(feedEnd);
        
        filteredTransactions = allTransactionsWithBalance.filter(t => 
          t.sortTimestamp >= startTimestamp && t.sortTimestamp < endTimestamp
        );
      }

      const allTransactions = filteredTransactions;

      const employeeDetail = {
        id: id === 'all' ? 'all' : Number(id),
        name: id === 'all' ? 'جميع الموظفين' : (employeeInfo?.name || `الموظف ${id}`),
        position: employeeInfo?.position,
        department: employeeInfo?.department,
        totalDebit,
        totalCredit,
        totalBalance,
        transactions: allTransactions,
        settlements: {
          totalDetailsDebit: totalDebitFromDetails,
          totalDetailsCredit: totalCreditFromDetails,
          totalCashReceived: totalReceivedFromCash,
          totalCashExpenses: totalExpensesFromCash
        }
      };

      res.status(200).json(employeeDetail);

    } catch (error) {
      console.error('Error fetching employee detail:', error);
      res.status(500).json({ error: 'Failed to fetch employee detail' });
    } finally {
      await prisma.$disconnect();
    }
  } else if (req.method === 'POST') {
    const perm = await checkAccountingPermission(req, 'إضافة');
    if (!perm.allowed) {
      return res.status(perm.status).json({ error: perm.error });
    }
    try {
      const {
        transactionDate,
        client,
        mainAccount,
        subAccount,
        contractNumber,
        debit,
        credit,
        attachment,
        description
      } = req.body;

      // Basic validation
      if (!transactionDate) {
        return res.status(400).json({ error: 'التاريخ مطلوب' });
      }

      const trimmedContract = String(contractNumber || '').trim();
      if (trimmedContract) {
        const isNumericContract = /^\d+$/.test(trimmedContract);
        const matchedOrder = await prisma.neworder.findFirst({
          where: {
            bookingstatus: { notIn: ['cancelled', 'rejected', 'ملغي', 'ملغى', 'مرفوض'] },
            OR: [
              ...(isNumericContract ? [{ id: Number(trimmedContract) }] : []),
              { arrivals: { some: { InternalmusanedContract: trimmedContract } } },
            ],
          },
          select: { id: true },
        });
        if (!matchedOrder) {
          return res.status(400).json({ error: 'رقم العقد غير موجود في النظام، يرجى اختيار عقد صحيح' });
        }
      }

      const debitAmount = Number(debit || 0);
      const creditAmount = Number(credit || 0);
      const balance = debitAmount - creditAmount;

      const newRecord = await prisma.employeeCashDetail.create({
        data: {
          employeeId: Number(id),
          date: new Date(transactionDate),
          month: new Date(transactionDate).toLocaleDateString('ar-SA', { month: 'long' }),
          mainAccount: mainAccount || '',
          subAccount: subAccount || '',
          client: client || '',
          debit: debitAmount,
          credit: creditAmount,
          balance: balance,
          description: typeof description === 'string' ? description : '',
          attachment: typeof attachment === 'string' ? attachment : ''
        },
        include: {
          employee: {
            select: {
              id: true,
              name: true,
              position: true,
              department: true
            }
          }
        }
      });

      const empName = newRecord.employee?.name || `موظف #${id}`;
      await logAccountingActionFromRequest(req, {
        action: `إضافة حركة تفاصيل عهدة - الموظف: ${empName}`,
        actionType: 'add_employee_cash_detail',
        actionStatus: 'success',
        actionAmount: debitAmount || creditAmount,
        actionNotes: `إضافة حركة عهدة جديدة للموظف (${empName}) - العميل: ${client || '—'} - البيان: "${description || ''}" - مدين: ${debitAmount}، دائن: ${creditAmount}`,
      });

      const userId = getUserIdFromCookie(req);
      if (userId) {
        eventBus.emit('ACTION', {
          type: `إضافة حركة عهدة للموظف ${empName}`,
          actionType: 'create',
          pageRoute: '/admin/employee_cash',
          userId: userId,
        });
      }

      res.status(201).json({
        message: 'تم إضافة السجل بنجاح',
        record: newRecord
      });

    } catch (error) {
      console.error('Error creating employee cash detail:', error);
      res.status(500).json({ error: 'Failed to create employee cash detail' });
    } finally {
      await prisma.$disconnect();
    }
  } else if (req.method === 'PUT') {
    const perm = await checkAccountingPermission(req, 'تعديل');
    if (!perm.allowed) {
      return res.status(perm.status).json({ error: perm.error });
    }
    try {
      const {
        transactionDate,
        employeeId,
        client,
        mainAccount,
        subAccount,
        expenseType,
        contractNumber,
        expenseCard,
        daftraAccountId,
        daftraCostCenterId,
        debit,
        credit,
        attachment,
        description,
        type,
        deleteOldDaftraJournal
      } = req.body;

      // Basic validation
      if (!transactionDate) {
        return res.status(400).json({ error: 'التاريخ مطلوب' });
      }

      const trimmedContract = String(contractNumber || '').trim();
      if (trimmedContract) {
        const isNumericContract = /^\d+$/.test(trimmedContract);
        const matchedOrder = await prisma.neworder.findFirst({
          where: {
            bookingstatus: { notIn: ['cancelled', 'rejected', 'ملغي', 'ملغى', 'مرفوض'] },
            OR: [
              ...(isNumericContract ? [{ id: Number(trimmedContract) }] : []),
              { arrivals: { some: { InternalmusanedContract: trimmedContract } } },
            ],
          },
          select: { id: true },
        });
        if (!matchedOrder) {
          return res.status(400).json({ error: 'رقم العقد غير موجود في النظام، يرجى اختيار عقد صحيح' });
        }
      }

      const debitAmount = Number(debit || 0);
      const creditAmount = Number(credit || 0);
      const balance = debitAmount - creditAmount;
      const transactionId = Number(id);
      const targetType = type || (req.query.type as string);
      const userId = getUserIdFromCookie(req);

      // If explicitly marked as 'cash' record
      if (targetType === 'cash') {
        const resolvedClientName = String(client || perm.username || '').trim();
        const hasEmployeeId = Boolean(employeeId) && !Number.isNaN(Number(employeeId));
        if (debitAmount > 0 && !hasEmployeeId && !resolvedClientName) {
          return res.status(400).json({ error: 'يرجى تحديد الموظف القائم بتغذية العهدة' });
        }
        const cashRecord = await prisma.employeeCash.findUnique({
          where: { id: transactionId },
          include: {
            employee: { select: { id: true, name: true } }
          }
        });

        if (!cashRecord) {
          return res.status(404).json({ error: 'سجل العهدة النقدية غير موجود' });
        }

        const oldDesc = cashRecord.description || '';
        const newDesc = typeof description === 'string' ? description : oldDesc;

        const updatedRecord = await prisma.employeeCash.update({
          where: { id: transactionId },
          data: {
            transactionDate: new Date(transactionDate),
            ...(employeeId !== undefined ? { employeeId: employeeId ? Number(employeeId) : null } : {}),
            receivedAmount: debitAmount,
            expenseAmount: creditAmount,
            remainingBalance: balance,
            ...(mainAccount !== undefined ? { mainAccount: mainAccount || '' } : {}),
            ...(expenseType !== undefined ? { expenseType: expenseType || '' } : {}),
            ...(contractNumber !== undefined ? { contractNumber: contractNumber || '' } : {}),
            ...(expenseCard !== undefined ? { expenseCard: expenseCard || '' } : {}),
            ...(daftraAccountId !== undefined ? { daftraAccountId: daftraAccountId ? String(daftraAccountId) : '' } : {}),
            ...(daftraCostCenterId !== undefined ? { daftraCostCenterId: daftraCostCenterId ? String(daftraCostCenterId) : '' } : {}),
            description: newDesc,
            attachment: typeof attachment === 'string' ? attachment : (cashRecord.attachment || '')
          } as any,
          include: {
            employee: { select: { id: true, name: true } }
          }
        });

        if (resolvedClientName) {
          await prisma.$executeRawUnsafe(
            'UPDATE EmployeeCash SET client = ? WHERE id = ?',
            resolvedClientName,
            transactionId
          );
        }

        const empName = updatedRecord.employee?.name || cashRecord.employee?.name || resolvedClientName || 'الموظف';
        const revertedReqs = await syncRequestsForUpdatedCash({
          employeeCashId: transactionId,
          newFeedAmount: debitAmount,
          actorName: perm.username,
        }).catch((e) => {
          console.error('Error syncing linked requests on cash update:', e);
          return [];
        });

        for (const revReq of revertedReqs) {
          await logAccountingActionFromRequest(req, {
            action: `إعادة طلب داخلي لقيد التنفيذ بعد تعديل التغذية - ${revReq.requestNumber}`,
            actionType: 'revert_internal_request',
            actionStatus: 'success',
            actionAmount: debitAmount,
            actionNotes: `تم تعديل مبلغ حركة التغذية #${transactionId} إلى ${debitAmount} وأُعيد الطلب (${revReq.requestNumber}) إلى قيد التنفيذ`,
          });
        }
        await logAccountingActionFromRequest(req, {
          action: `تعديل سجل عهدة موظف - الموظف: ${empName}`,
          actionType: 'update_employee_cash',
          actionStatus: 'success',
          actionAmount: debitAmount || creditAmount,
          actionNotes: `تعديل عهدة نقدية #${transactionId} للموظف (${empName}) - البيان السابق: "${oldDesc}" -> البيان الجديد: "${newDesc}" - المبلغ المستلم (مدين): ${debitAmount}، المصروف (دائن): ${creditAmount}`,
        });

        if (userId) {
          eventBus.emit('ACTION', {
            type: `تعديل سجل عهدة نقدية #${transactionId} - ${empName}`,
            actionType: 'update',
            pageRoute: '/admin/employee_cash',
            userId: userId,
          });
        }

        await checkAndNotifyCustodyLowBalance().catch((e) =>
          console.error('Custody monitor error:', e)
        );

        return res.status(200).json({
          message: 'تم تحديث السجل بنجاح',
          record: updatedRecord
        });
      }

      // If explicitly marked as 'detail' record
      if (targetType === 'detail') {
        const detailRecord = await prisma.employeeCashDetail.findUnique({
          where: { id: transactionId },
          include: {
            employee: { select: { id: true, name: true } }
          }
        });

        if (!detailRecord) {
          return res.status(404).json({ error: 'سجل تفاصيل العهدة غير موجود' });
        }

        const oldDesc = detailRecord.description || '';
        const newDesc = typeof description === 'string' ? description : oldDesc;
        const wasPostedToDaftra = Boolean(
          detailRecord.daftraJournalId && String(detailRecord.daftraJournalId).trim() !== ''
        );

        const updatedRecord = await prisma.employeeCashDetail.update({
          where: { id: transactionId },
          data: {
            date: new Date(transactionDate),
            month: new Date(transactionDate).toLocaleDateString('ar-SA', { month: 'long' }),
            ...(employeeId !== undefined ? { employeeId: employeeId ? Number(employeeId) : null } : {}),
            mainAccount: mainAccount || '',
            subAccount: subAccount || expenseType || '',
            ...(expenseType !== undefined ? { expenseType: expenseType || '' } : {}),
            ...(contractNumber !== undefined ? { contractNumber: contractNumber || '' } : {}),
            ...(expenseCard !== undefined ? { expenseCard: expenseCard || '' } : {}),
            ...(daftraAccountId !== undefined ? { daftraAccountId: daftraAccountId ? String(daftraAccountId) : '' } : {}),
            ...(daftraCostCenterId !== undefined ? { daftraCostCenterId: daftraCostCenterId ? String(daftraCostCenterId) : '' } : {}),
            ...(wasPostedToDaftra ? { daftraJournalId: '' } : {}),
            client: client || '',
            debit: debitAmount,
            credit: creditAmount,
            balance: balance,
            description: newDesc,
            attachment: typeof attachment === 'string' ? attachment : ''
          } as any,
          include: {
            employee: { select: { id: true, name: true } }
          }
        });

        let daftraDeleteResult: { deleted: boolean; message: string } | null = null;
        if (wasPostedToDaftra) {
          daftraDeleteResult = await handlePostedExpenseEdited({
            detailRecord,
            newAmount: creditAmount || debitAmount,
            newDesc,
            deleteOldDaftraJournal: deleteOldDaftraJournal === true,
            actorName: perm.username,
          });
        }

        const empName = updatedRecord.employee?.name || detailRecord.employee?.name || 'الموظف';
        await logAccountingActionFromRequest(req, {
          action: `تعديل حركة تفاصيل عهدة - الموظف: ${empName}`,
          actionType: 'update_employee_cash_detail',
          actionStatus: 'success',
          actionAmount: debitAmount || creditAmount,
          actionNotes: `تعديل حركة عهدة #${transactionId} للموظف (${empName}) - العميل: ${client || '—'} - البيان السابق: "${oldDesc}" -> البيان الجديد: "${newDesc}" - مدين: ${debitAmount}، دائن: ${creditAmount}`,
        });

        if (userId) {
          eventBus.emit('ACTION', {
            type: `تعديل حركة تفاصيل عهدة #${transactionId} - ${empName}`,
            actionType: 'update',
            pageRoute: '/admin/employee_cash',
            userId: userId,
          });
        }

        await checkAndNotifyCustodyLowBalance().catch((e) =>
          console.error('Custody monitor error:', e)
        );

        return res.status(200).json({
          message: 'تم تحديث السجل بنجاح',
          record: updatedRecord
        });
      }

      // Fallback if targetType wasn't specified: try detailRecord first, then cashRecord
      const detailRecord = await prisma.employeeCashDetail.findUnique({
        where: { id: transactionId },
        include: { employee: { select: { id: true, name: true } } }
      });

      if (detailRecord) {
        const oldDesc = detailRecord.description || '';
        const newDesc = typeof description === 'string' ? description : oldDesc;

        const updatedRecord = await prisma.employeeCashDetail.update({
          where: { id: transactionId },
          data: {
            date: new Date(transactionDate),
            month: new Date(transactionDate).toLocaleDateString('ar-SA', { month: 'long' }),
            mainAccount: mainAccount || '',
            subAccount: subAccount || '',
            client: client || '',
            debit: debitAmount,
            credit: creditAmount,
            balance: balance,
            description: newDesc,
            attachment: typeof attachment === 'string' ? attachment : ''
          },
          include: { employee: { select: { id: true, name: true } } }
        });

        const empName = updatedRecord.employee?.name || detailRecord.employee?.name || 'الموظف';
        await logAccountingActionFromRequest(req, {
          action: `تعديل حركة تفاصيل عهدة - الموظف: ${empName}`,
          actionType: 'update_employee_cash_detail',
          actionStatus: 'success',
          actionAmount: debitAmount || creditAmount,
          actionNotes: `تعديل حركة عهدة #${transactionId} للموظف (${empName}) - العميل: ${client || '—'} - البيان السابق: "${oldDesc}" -> البيان الجديد: "${newDesc}" - مدين: ${debitAmount}، دائن: ${creditAmount}`,
        });

        await checkAndNotifyCustodyLowBalance().catch((e) =>
          console.error('Custody monitor error:', e)
        );

        return res.status(200).json({
          message: 'تم تحديث السجل بنجاح',
          record: updatedRecord
        });
      }

      const cashRecord = await prisma.employeeCash.findUnique({
        where: { id: transactionId },
        include: { employee: { select: { id: true, name: true } } }
      });

      if (cashRecord) {
        const resolvedClientName = String(client || perm.username || '').trim();
        const oldDesc = cashRecord.description || '';
        const newDesc = typeof description === 'string' ? description : oldDesc;

        const updatedRecord = await prisma.employeeCash.update({
          where: { id: transactionId },
          data: {
            transactionDate: new Date(transactionDate),
            receivedAmount: debitAmount,
            expenseAmount: creditAmount,
            remainingBalance: balance,
            description: newDesc,
            attachment: typeof attachment === 'string' ? attachment : (cashRecord.attachment || '')
          },
          include: { employee: { select: { id: true, name: true } } }
        });

        if (resolvedClientName) {
          await prisma.$executeRawUnsafe(
            'UPDATE EmployeeCash SET client = ? WHERE id = ?',
            resolvedClientName,
            transactionId
          );
        }

        const empName = updatedRecord.employee?.name || cashRecord.employee?.name || resolvedClientName || 'الموظف';
        const revertedReqs = await syncRequestsForUpdatedCash({
          employeeCashId: transactionId,
          newFeedAmount: debitAmount,
          actorName: perm.username,
        }).catch((e) => {
          console.error('Error syncing linked requests on cash update:', e);
          return [];
        });

        for (const revReq of revertedReqs) {
          await logAccountingActionFromRequest(req, {
            action: `إعادة طلب داخلي لقيد التنفيذ بعد تعديل التغذية - ${revReq.requestNumber}`,
            actionType: 'revert_internal_request',
            actionStatus: 'success',
            actionAmount: debitAmount,
            actionNotes: `تم تعديل مبلغ حركة التغذية #${transactionId} إلى ${debitAmount} وأُعيد الطلب (${revReq.requestNumber}) إلى قيد التنفيذ`,
          });
        }
        await logAccountingActionFromRequest(req, {
          action: `تعديل سجل عهدة موظف - الموظف: ${empName}`,
          actionType: 'update_employee_cash',
          actionStatus: 'success',
          actionAmount: debitAmount || creditAmount,
          actionNotes: `تعديل عهدة نقدية #${transactionId} للموظف (${empName}) - البيان السابق: "${oldDesc}" -> البيان الجديد: "${newDesc}" - المبلغ المستلم: ${debitAmount}، المصروف: ${creditAmount}`,
        });

        await checkAndNotifyCustodyLowBalance().catch((e) =>
          console.error('Custody monitor error:', e)
        );

        return res.status(200).json({
          message: 'تم تحديث السجل بنجاح',
          record: updatedRecord
        });
      }

      return res.status(404).json({ error: 'السجل المراد تعديله غير موجود' });

    } catch (error) {
      console.error('Error updating employee cash detail:', error);
      if (error instanceof Error && error.message.includes('Record to update not found')) {
        return res.status(404).json({ error: 'السجل المراد تعديله غير موجود' });
      }
      res.status(500).json({ error: 'فشل في تحديث السجل' });
    } finally {
      await prisma.$disconnect();
    }
  } else if (req.method === 'DELETE') {
    const perm = await checkAccountingPermission(req, 'حذف');
    if (!perm.allowed) {
      return res.status(perm.status).json({ error: perm.error });
    }
    try {
      const transactionId = Number(id);
      const targetType = (req.query.type as string) || (req.body?.type as string);
      const userId = getUserIdFromCookie(req);

      // If explicitly marked as 'cash'
      if (targetType === 'cash') {
        const cashRecord = await prisma.employeeCash.findUnique({
          where: { id: transactionId },
          include: { employee: { select: { id: true, name: true } } }
        });

        if (!cashRecord) {
          return res.status(404).json({ error: 'سجل العهدة النقدية غير موجود' });
        }

        const empName = cashRecord.employee?.name || 'الموظف';
        const amount = Number(cashRecord.receivedAmount) || Number(cashRecord.expenseAmount) || 0;
        const desc = cashRecord.description || '';

        await prisma.employeeCash.delete({
          where: { id: transactionId }
        });

        const revertedReqs = await revertRequestsForDeletedCash({
          employeeCashId: transactionId,
          deletedAmount: amount,
          actorName: perm.username,
        }).catch((e) => {
          console.error('Error reverting linked requests:', e);
          return [];
        });

        for (const revReq of revertedReqs) {
          await logAccountingActionFromRequest(req, {
            action: `إعادة طلب داخلي لقيد التنفيذ بعد حذف التغذية - ${revReq.requestNumber}`,
            actionType: 'revert_internal_request',
            actionStatus: 'success',
            actionAmount: amount,
            actionNotes: `تم حذف حركة تغذية العهدة #${transactionId} وأُعيد الطلب (${revReq.requestNumber}) إلى قيد التنفيذ`,
          });
        }

        await logAccountingActionFromRequest(req, {
          action: `حذف سجل عهدة موظف - الموظف: ${empName}`,
          actionType: 'delete_employee_cash',
          actionStatus: 'success',
          actionAmount: amount,
          actionNotes: `حذف سجل عهدة نقدية #${transactionId} للموظف (${empName}) - البيان: "${desc}" - المستلم: ${cashRecord.receivedAmount}، المصروف: ${cashRecord.expenseAmount}`,
        });

        if (userId) {
          eventBus.emit('ACTION', {
            type: `حذف سجل عهدة نقدية #${transactionId} - ${empName}`,
            actionType: 'delete',
            pageRoute: '/admin/employee_cash',
            userId: userId,
          });
        }

        await checkAndNotifyCustodyLowBalance().catch((e) =>
          console.error('Custody monitor error:', e)
        );

        return res.status(200).json({ message: 'تم حذف السجل بنجاح' });
      }

      // If explicitly marked as 'detail'
      if (targetType === 'detail') {
        const detailRecord = await prisma.employeeCashDetail.findUnique({
          where: { id: transactionId },
          include: { employee: { select: { id: true, name: true } } }
        });

        if (!detailRecord) {
          return res.status(404).json({ error: 'سجل تفاصيل العهدة غير موجود' });
        }

        const empName = detailRecord.employee?.name || 'الموظف';
        const amount = Number(detailRecord.debit) || Number(detailRecord.credit) || 0;
        const desc = detailRecord.description || '';

        const prevRows = await prisma.$queryRawUnsafe<Array<{ previousDaftraJournalId: string | null }>>(
          'SELECT previousDaftraJournalId FROM EmployeeCashDetail WHERE id = ? LIMIT 1',
          transactionId
        ).catch(() => []);
        const effectiveJournalId = String(
          detailRecord.daftraJournalId || prevRows?.[0]?.previousDaftraJournalId || ''
        ).trim();

        await prisma.employeeCashDetail.delete({
          where: { id: transactionId }
        });

        const deleteFromDaftra =
          req.query.deleteDaftraJournal === 'true' || req.body?.deleteDaftraJournal === true;
        if (effectiveJournalId !== '') {
          await handlePostedExpenseDeleted({
            detailRecord,
            overrideJournalId: effectiveJournalId,
            deleteJournalFromDaftra: deleteFromDaftra,
            actorName: perm.username,
          });
        }

        await logAccountingActionFromRequest(req, {
          action: `حذف حركة تفاصيل عهدة - الموظف: ${empName}`,
          actionType: 'delete_employee_cash_detail',
          actionStatus: 'success',
          actionAmount: amount,
          actionNotes: `حذف حركة تفاصيل عهدة #${transactionId} للموظف (${empName}) - العميل: ${detailRecord.client || '—'} - البيان: "${desc}" - مدين: ${detailRecord.debit}، دائن: ${detailRecord.credit}`,
        });

        if (userId) {
          eventBus.emit('ACTION', {
            type: `حذف حركة تفاصيل عهدة #${transactionId} - ${empName}`,
            actionType: 'delete',
            pageRoute: '/admin/employee_cash',
            userId: userId,
          });
        }

        await checkAndNotifyCustodyLowBalance().catch((e) =>
          console.error('Custody monitor error:', e)
        );

        return res.status(200).json({ message: 'تم حذف السجل بنجاح' });
      }

      // Fallback if targetType is not provided: check detailRecord first, then cashRecord
      const detailRecord = await prisma.employeeCashDetail.findUnique({
        where: { id: transactionId },
        include: { employee: { select: { id: true, name: true } } }
      });

      if (detailRecord) {
        const empName = detailRecord.employee?.name || 'الموظف';
        const amount = Number(detailRecord.debit) || Number(detailRecord.credit) || 0;
        const desc = detailRecord.description || '';

        const prevRows = await prisma.$queryRawUnsafe<Array<{ previousDaftraJournalId: string | null }>>(
          'SELECT previousDaftraJournalId FROM EmployeeCashDetail WHERE id = ? LIMIT 1',
          transactionId
        ).catch(() => []);
        const effectiveJournalId = String(
          detailRecord.daftraJournalId || prevRows?.[0]?.previousDaftraJournalId || ''
        ).trim();

        await prisma.employeeCashDetail.delete({
          where: { id: transactionId }
        });

        const deleteFromDaftra =
          req.query.deleteDaftraJournal === 'true' || req.body?.deleteDaftraJournal === true;
        if (effectiveJournalId !== '') {
          await handlePostedExpenseDeleted({
            detailRecord,
            overrideJournalId: effectiveJournalId,
            deleteJournalFromDaftra: deleteFromDaftra,
            actorName: perm.username,
          });
        }

        await logAccountingActionFromRequest(req, {
          action: `حذف حركة تفاصيل عهدة - الموظف: ${empName}`,
          actionType: 'delete_employee_cash_detail',
          actionStatus: 'success',
          actionAmount: amount,
          actionNotes: `حذف حركة تفاصيل عهدة #${transactionId} للموظف (${empName}) - العميل: ${detailRecord.client || '—'} - البيان: "${desc}" - مدين: ${detailRecord.debit}، دائن: ${detailRecord.credit}`,
        });

        if (userId) {
          eventBus.emit('ACTION', {
            type: `حذف حركة تفاصيل عهدة #${transactionId} - ${empName}`,
            actionType: 'delete',
            pageRoute: '/admin/employee_cash',
            userId: userId,
          });
        }

        await checkAndNotifyCustodyLowBalance().catch((e) =>
          console.error('Custody monitor error:', e)
        );

        return res.status(200).json({ message: 'تم حذف السجل بنجاح' });
      }

      const cashRecord = await prisma.employeeCash.findUnique({
        where: { id: transactionId },
        include: { employee: { select: { id: true, name: true } } }
      });

      if (cashRecord) {
        const empName = cashRecord.employee?.name || 'الموظف';
        const amount = Number(cashRecord.receivedAmount) || Number(cashRecord.expenseAmount) || 0;
        const desc = cashRecord.description || '';

        await prisma.employeeCash.delete({
          where: { id: transactionId }
        });

        const revertedReqs = await revertRequestsForDeletedCash({
          employeeCashId: transactionId,
          deletedAmount: amount,
          actorName: perm.username,
        }).catch((e) => {
          console.error('Error reverting linked requests:', e);
          return [];
        });

        for (const revReq of revertedReqs) {
          await logAccountingActionFromRequest(req, {
            action: `إعادة طلب داخلي لقيد التنفيذ بعد حذف التغذية - ${revReq.requestNumber}`,
            actionType: 'revert_internal_request',
            actionStatus: 'success',
            actionAmount: amount,
            actionNotes: `تم حذف حركة تغذية العهدة #${transactionId} وأُعيد الطلب (${revReq.requestNumber}) إلى قيد التنفيذ`,
          });
        }

        await logAccountingActionFromRequest(req, {
          action: `حذف سجل عهدة موظف - الموظف: ${empName}`,
          actionType: 'delete_employee_cash',
          actionStatus: 'success',
          actionAmount: amount,
          actionNotes: `حذف سجل عهدة نقدية #${transactionId} للموظف (${empName}) - البيان: "${desc}" - المستلم: ${cashRecord.receivedAmount}، المصروف: ${cashRecord.expenseAmount}`,
        });

        if (userId) {
          eventBus.emit('ACTION', {
            type: `حذف سجل عهدة نقدية #${transactionId} - ${empName}`,
            actionType: 'delete',
            pageRoute: '/admin/employee_cash',
            userId: userId,
          });
        }

        await checkAndNotifyCustodyLowBalance().catch((e) =>
          console.error('Custody monitor error:', e)
        );

        return res.status(200).json({ message: 'تم حذف السجل بنجاح' });
      }

      return res.status(404).json({ error: 'السجل المراد حذفه غير موجود' });

    } catch (error) {
      console.error('Error deleting employee cash detail:', error);
      if (error instanceof Error && error.message.includes('Record to delete not found')) {
        return res.status(404).json({ error: 'السجل المراد حذفه غير موجود' });
      }
      res.status(500).json({ error: 'فشل في حذف السجل' });
    } finally {
      await prisma.$disconnect();
    }
  } else {
    res.setHeader('Allow', ['GET', 'POST', 'PUT', 'DELETE']);
    res.status(405).end(`Method ${req.method} Not Allowed`);
  }
}
