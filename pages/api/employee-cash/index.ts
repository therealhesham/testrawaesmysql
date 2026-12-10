import { NextApiRequest, NextApiResponse } from 'next';
import { PrismaClient } from '@prisma/client';
import { logAccountingActionFromRequest } from 'lib/accountingLogger';
import { checkAccountingPermission } from 'lib/accountingPermissions';
import { checkAndNotifyCustodyLowBalance } from 'lib/custodyBalanceMonitor';
import { matchAndFulfillCustodyRequest } from 'lib/internalRequests';
import {
  sendCustodyFeedNotification,
  sendExpenseAccountingReviewNotification,
} from 'lib/notificationsHelper';

const prisma = new PrismaClient();

function toIsoDateOnly(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method === 'GET') {
    const perm = await checkAccountingPermission(req, 'عرض');
    if (!perm.allowed) {
      return res.status(perm.status).json({ error: perm.error });
    }
    try {
      const {
        employee,
        fromDate,
        toDate,
        movementType,
        expenseType,
        expenseCard,
        contractNumber,
        limit = 10000
      } = req.query;

      const takeLimit = Math.min(Math.max(Number(limit) || 10000, 1), 50000);

      const cashWhere: any = {
        isTemporary: false
      };
      const detailWhere: any = {};

      if (employee && employee !== 'all') {
        cashWhere.employeeId = Number(employee);
        detailWhere.employeeId = Number(employee);
      }

      const [employeeCashRecords, detailRecords, employees] = await Promise.all([
        prisma.employeeCash.findMany({
          where: cashWhere,
          include: {
            employee: {
              select: {
                id: true,
                name: true,
                position: true,
                department: true
              }
            }
          },
          orderBy: { transactionDate: 'asc' },
          take: takeLimit
        }),
        prisma.employeeCashDetail.findMany({
          where: detailWhere,
          include: {
            employee: {
              select: {
                id: true,
                name: true,
                position: true,
                department: true
              }
            }
          },
          orderBy: { date: 'asc' },
          take: takeLimit
        }),
        prisma.employee.findMany({
          select: {
            id: true,
            name: true,
            position: true,
            department: true
          },
          where: { isActive: true },
          orderBy: { name: 'asc' }
        })
      ]);

      const cashIds = employeeCashRecords.map((r: any) => r.id).filter(Boolean);
      const cashClientMap = new Map<number, string>();
      if (cashIds.length > 0) {
        try {
          const rows = await prisma.$queryRawUnsafe<Array<{ id: number; client: string | null }>>(
            `SELECT id, client FROM EmployeeCash WHERE id IN (${cashIds.map(() => '?').join(',')})`,
            ...cashIds
          );
          for (const row of rows) {
            if (row.client) cashClientMap.set(Number(row.id), row.client);
          }
        } catch {
          // ignore if column not available
        }
      }

      const cashTransactions = employeeCashRecords.map((record: any) => {
        const d = new Date(record.transactionDate);
        const debit = Number(record.receivedAmount || 0);
        const credit = Number(record.expenseAmount || 0);
        const fallbackClient = record.client || cashClientMap.get(record.id) || '';
        return {
          id: record.id,
          recordType: 'cash' as const,
          sortTime: d.getTime(),
          createdAtTime: new Date(record.createdAt).getTime(),
          isoDate: toIsoDateOnly(d),
          date: d.toLocaleDateString('en-GB'),
          month: d.toLocaleDateString('ar-SA', { month: 'long' }),
          employeeId: record.employeeId || null,
          employeeName: record.employee?.name || fallbackClient || 'غير محدد',
          movementType: debit > 0 ? ('feed' as const) : ('expense' as const),
          expenseType: record.expenseType || (debit > 0 ? 'تغذية عهدة' : 'مصروف'),
          contractNumber: record.contractNumber || '',
          mainAccount: record.mainAccount || 'عهدة نقدية',
          subAccount: '',
          expenseCard: record.expenseCard || '',
          daftraAccountId: record.daftraAccountId || '',
          daftraCostCenterId: record.daftraCostCenterId || '',
          daftraJournalId: record.daftraJournalId || '',
          client: record.employee?.name || fallbackClient || '',
          debit,
          credit,
          description: record.description || '',
          attachment: record.attachment || ''
        };
      });

      const detailTransactions = detailRecords.map((record: any) => {
        const d = new Date(record.date);
        const debit = Number(record.debit || 0);
        const credit = Number(record.credit || 0);
        return {
          id: record.id,
          recordType: 'detail' as const,
          sortTime: d.getTime(),
          createdAtTime: new Date(record.createdAt).getTime(),
          isoDate: toIsoDateOnly(d),
          date: d.toLocaleDateString('en-GB'),
          month: record.month || d.toLocaleDateString('ar-SA', { month: 'long' }),
          employeeId: record.employeeId || null,
          employeeName: record.employee?.name || record.client || 'غير محدد',
          movementType: debit > 0 ? ('feed' as const) : ('expense' as const),
          expenseType: record.expenseType || record.subAccount || (debit > 0 ? 'تغذية عهدة' : 'مصروف'),
          contractNumber: record.contractNumber || '',
          mainAccount: record.mainAccount || '',
          subAccount: record.subAccount || '',
          expenseCard: record.expenseCard || '',
          daftraAccountId: record.daftraAccountId || '',
          daftraCostCenterId: record.daftraCostCenterId || '',
          daftraJournalId: record.daftraJournalId || '',
          client: record.client || '',
          debit,
          credit,
          description: record.description || '',
          attachment: record.attachment || ''
        };
      });

      // Sort chronologically from oldest to newest (من الأقدم للأحدث)
      const allSorted = [...cashTransactions, ...detailTransactions].sort(
        (a, b) => a.sortTime - b.sortTime || a.createdAtTime - b.createdAtTime || a.id - b.id
      );

      // Compute true running balance across all records
      let runningBalance = 0;
      const allWithBalance = allSorted.map((tx) => {
        runningBalance = runningBalance + tx.debit - tx.credit;
        return {
          ...tx,
          balance: runningBalance
        };
      });

      // Calculate opening balance before fromDate (if provided)
      const fromStartMs = fromDate ? new Date(`${fromDate}T00:00:00`).getTime() : null;
      const toEndMs = toDate ? new Date(`${toDate}T23:59:59.999`).getTime() : null;

      let openingBalance = 0;
      if (fromStartMs !== null) {
        openingBalance = allWithBalance
          .filter((tx) => tx.sortTime < fromStartMs)
          .reduce((sum, tx) => sum + tx.debit - tx.credit, 0);
      }

      // Apply range & attribute filters
      const filteredTransactions = allWithBalance.filter((tx) => {
        if (fromStartMs !== null && tx.sortTime < fromStartMs) return false;
        if (toEndMs !== null && tx.sortTime > toEndMs) return false;
        if (movementType && movementType !== 'all' && tx.movementType !== movementType) return false;
        if (expenseType && expenseType !== 'all' && tx.expenseType !== expenseType) return false;
        if (expenseCard && expenseCard !== 'all' && tx.expenseCard !== expenseCard) return false;
        if (contractNumber && String(contractNumber).trim() !== '') {
          const q = String(contractNumber).trim().toLowerCase();
          if (!tx.contractNumber.toLowerCase().includes(q)) return false;
        }
        return true;
      });

      const totalFeed = filteredTransactions.reduce((sum, tx) => sum + tx.debit, 0);
      const totalExpenses = filteredTransactions.reduce((sum, tx) => sum + tx.credit, 0);
      const netChange = totalFeed - totalExpenses;
      const closingBalance = openingBalance + netChange;

      res.status(200).json({
        transactions: filteredTransactions,
        summary: {
          totalEmployees: employees.length,
          totalCount: filteredTransactions.length,
          openingBalance,
          totalReceived: totalFeed,
          totalExpenses,
          totalRemaining: closingBalance,
          netChange
        },
        filters: {
          employees
        }
      });
    } catch (error) {
      console.error('Error fetching expense custody ledger:', error);
      res.status(500).json({ error: 'Failed to fetch expense custody ledger' });
    } finally {
      await prisma.$disconnect();
    }
  } else if (req.method === 'POST') {
    const isFeedPost = req.body?.movementType === 'feed' && !req.body?.isTemporary;
    const perm = await checkAccountingPermission(req, isFeedPost ? 'تغذية العهدة' : 'إضافة');
    if (!perm.allowed) {
      return res.status(perm.status).json({ error: perm.error });
    }
    try {
      const {
        id,
        employeeId,
        movementType, // 'feed' | 'expense'
        amount,
        receivedAmount,
        expenseAmount,
        expenseType,
        contractNumber,
        mainAccount,
        subAccount,
        expenseCard,
        daftraAccountId,
        daftraCostCenterId,
        client,
        description,
        attachment,
        transactionDate,
        cashNumber,
        internalRequestId,
        isTemporary = false
      } = req.body;

      // Support temporary record update if id is passed
      if (id) {
        const existingRecord = await prisma.employeeCash.findUnique({
          where: { id: Number(id) }
        });
        if (!existingRecord || !existingRecord.isTemporary) {
          return res.status(400).json({ error: 'السجل المؤقت غير موجود' });
        }

        const received = Number(receivedAmount ?? (movementType === 'feed' ? amount : 0) ?? 0);
        const expense = Number(expenseAmount ?? (movementType === 'expense' ? amount : 0) ?? 0);
        const remaining = received - expense;

        const updatedRecord = await prisma.employeeCash.update({
          where: { id: Number(id) },
          data: {
            employeeId: employeeId ? Number(employeeId) : null,
            cashNumber: cashNumber || '',
            receivedAmount: received,
            expenseAmount: expense,
            remainingBalance: remaining,
            mainAccount: mainAccount || '',
            expenseType: expenseType || '',
            contractNumber: contractNumber || '',
            expenseCard: expenseCard || '',
            daftraAccountId: daftraAccountId ? String(daftraAccountId) : '',
            daftraCostCenterId: daftraCostCenterId ? String(daftraCostCenterId) : '',
            description: description || '',
            attachment: attachment || '',
            transactionDate: transactionDate ? new Date(transactionDate) : new Date(),
            isTemporary
          } as any,
          include: {
            employee: { select: { id: true, name: true, position: true, department: true } }
          }
        });

        return res.status(201).json({
          message: 'تم تحديث سجل العهدة بنجاح',
          employeeCashRecord: updatedRecord
        });
      }

      const opAmount = Number(amount ?? (movementType === 'feed' ? receivedAmount : expenseAmount) ?? 0);
      const isFeed = movementType === 'feed' || (Number(receivedAmount || 0) > 0 && Number(expenseAmount || 0) === 0);

      if (!transactionDate) {
        return res.status(400).json({ error: 'التاريخ مطلوب' });
      }
      if (!isTemporary && opAmount <= 0) {
        return res.status(400).json({ error: 'مبلغ العملية مطلوب ويجب أن يكون أكبر من صفر' });
      }

      const trimmedContract = String(contractNumber || '').trim();
      if (!isTemporary && trimmedContract) {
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

      if (isFeed || isTemporary) {
        const resolvedClient = String(client || perm.username || '').trim();
        const hasEmployeeId = Boolean(employeeId) && !Number.isNaN(Number(employeeId));
        if (isFeed && !isTemporary && !hasEmployeeId && !resolvedClient) {
          return res.status(400).json({ error: 'يرجى تحديد الموظف القائم بتغذية العهدة' });
        }
        if (isFeed && !isTemporary && (!attachment || !String(attachment).trim())) {
          return res.status(400).json({ error: 'يرجى إرفاق إيصال التغذية' });
        }
        const received = isFeed ? opAmount : Number(receivedAmount || 0);
        const expense = isFeed ? 0 : Number(expenseAmount || 0);

        if (isFeed && !isTemporary && internalRequestId) {
          const reqRows = await prisma.$queryRawUnsafe<any[]>(
            `SELECT id, source, requestedAmount, status FROM InternalRequest WHERE id = ? AND requestType = 'custody_feed' LIMIT 1`,
            Number(internalRequestId)
          );
          if (reqRows.length === 0) {
            return res.status(404).json({ error: 'طلب التغذية المحدد غير موجود' });
          }
          const targetReq = reqRows[0];
          if (targetReq.status !== 'جديد' && targetReq.status !== 'قيد التنفيذ' && targetReq.status !== 'تحت المراجعة') {
            return res.status(400).json({ error: 'طلب التغذية المحدد مغلق بالفعل' });
          }
          const reqAmt = Number(targetReq.requestedAmount || 0);
          if (targetReq.source === 'auto' && received + 0.001 < reqAmt) {
            return res.status(400).json({
              error: `الطلب التلقائي يتطلب تغذية مبلغ ${reqAmt.toFixed(2)} ر.س أو أكثر للوصول للحد الأدنى`,
            });
          }
          if (targetReq.source === 'manual' && Math.abs(received - reqAmt) >= 0.01) {
            return res.status(400).json({
              error: `الطلب اليدوي يتطلب تغذية نفس المبلغ المطلوب تماماً (${reqAmt.toFixed(2)} ر.س)`,
            });
          }
        }

        let employeeCashRecord = await prisma.employeeCash.create({
          data: {
            employeeId: employeeId ? Number(employeeId) : null,
            cashNumber: cashNumber || '',
            receivedAmount: received,
            expenseAmount: expense,
            remainingBalance: received - expense,
            mainAccount: mainAccount || 'عهدة نقدية',
            expenseType: expenseType || 'تغذية عهدة',
            contractNumber: contractNumber || '',
            expenseCard: expenseCard || '',
            daftraAccountId: daftraAccountId ? String(daftraAccountId) : '',
            daftraCostCenterId: daftraCostCenterId ? String(daftraCostCenterId) : '',
            description: description || '',
            attachment: attachment || '',
            transactionDate: new Date(transactionDate),
            isTemporary
          } as any,
          include: {
            employee: { select: { id: true, name: true, position: true, department: true } }
          }
        });

        if (!cashNumber || !String(cashNumber).trim()) {
          employeeCashRecord = await prisma.employeeCash.update({
            where: { id: employeeCashRecord.id },
            data: { cashNumber: employeeCashRecord.id.toString() },
            include: {
              employee: { select: { id: true, name: true, position: true, department: true } }
            }
          });
        }

        const resolvedClientName = String(client || perm.username || '').trim();
        if (resolvedClientName) {
          await prisma.$executeRawUnsafe(
            'UPDATE EmployeeCash SET client = ? WHERE id = ?',
            resolvedClientName,
            employeeCashRecord.id
          );
        }

        let fulfilledRequest = null;
        if (!isTemporary) {
          if (isFeed && received > 0) {
            try {
              const fulfillRes = await matchAndFulfillCustodyRequest({
                employeeCashId: employeeCashRecord.id,
                feedAmount: received,
                reviewedBy: perm.username,
                targetRequestId: internalRequestId ? Number(internalRequestId) : null,
              });
              if (fulfillRes.matched && fulfillRes.request) {
                fulfilledRequest = fulfillRes.request;
                await logAccountingActionFromRequest(req, {
                  action: `تنفيذ طلب داخلي تلقائياً - ${fulfillRes.request.requestNumber}`,
                  actionType: 'fulfill_internal_request',
                  actionStatus: 'success',
                  actionAmount: received,
                  actionNotes: `تم تنفيذ الطلب (${fulfillRes.request.requestNumber}) تلقائياً بتغذية العهدة #${employeeCashRecord.id}`,
                });
              }
            } catch (reqErr) {
              console.error('Error matching internal custody request:', reqErr);
            }
          }

          const actorLabel = employeeCashRecord.employee?.name || resolvedClientName;
          await logAccountingActionFromRequest(req, {
            action: `إضافة تغذية عهدة مصروفات${actorLabel ? ` - ${actorLabel}` : ''}`,
            actionType: 'add_employee_cash',
            actionStatus: 'success',
            actionAmount: received,
            actionNotes: `تغذية عهدة بمبلغ ${received} - البطاقة: ${expenseCard || '—'} - الحساب: ${mainAccount || '—'}${description ? ` - البيان: ${description}` : ''}`
          });
          await checkAndNotifyCustodyLowBalance().catch((e) =>
            console.error('Custody monitor error:', e)
          );
          if (isFeed) {
            await sendCustodyFeedNotification(
              employeeCashRecord.id,
              fulfilledRequest?.requestNumber
            ).catch((e) => console.error('Custody feed notification error:', e));
          }
        }

        return res.status(201).json({
          message: 'تم تسجيل تغذية العهدة بنجاح',
          record: employeeCashRecord,
          fulfilledRequest,
        });
      } else {
        // Expense movement -> store in EmployeeCashDetail
        const txDate = new Date(transactionDate);
        const newDetail = await prisma.employeeCashDetail.create({
          data: {
            employeeId: employeeId ? Number(employeeId) : null,
            date: txDate,
            month: txDate.toLocaleDateString('ar-SA', { month: 'long' }),
            mainAccount: mainAccount || '',
            subAccount: subAccount || expenseType || '',
            expenseType: expenseType || '',
            contractNumber: contractNumber || '',
            expenseCard: expenseCard || '',
            daftraAccountId: daftraAccountId ? String(daftraAccountId) : '',
            daftraCostCenterId: daftraCostCenterId ? String(daftraCostCenterId) : '',
            client: client || '',
            debit: 0,
            credit: opAmount,
            balance: -opAmount,
            description: description || '',
            attachment: attachment || ''
          } as any,
          include: {
            employee: { select: { id: true, name: true, position: true, department: true } }
          }
        });

        await logAccountingActionFromRequest(req, {
          action: `إضافة مصروف عهدة (${expenseType || 'مصروف'})`,
          actionType: 'add_employee_cash_detail',
          actionStatus: 'success',
          actionAmount: opAmount,
          actionNotes: `مصروف بمبلغ ${opAmount} - نوع المصروف: ${expenseType || '—'} - رقم العقد: ${contractNumber || '—'} - الحساب: ${mainAccount || '—'} - البطاقة: ${expenseCard || '—'}${description ? ` - البيان: ${description}` : ''}`
        });

        await checkAndNotifyCustodyLowBalance().catch((e) =>
          console.error('Custody monitor error:', e)
        );

        await sendExpenseAccountingReviewNotification(newDetail.id).catch((e) =>
          console.error('Expense accounting review notification error:', e)
        );

        return res.status(201).json({
          message: 'تم تسجيل المصروف بنجاح',
          record: newDetail
        });
      }
    } catch (error) {
      console.error('Error creating expense custody record:', error);
      res.status(500).json({ error: 'حدث خطأ أثناء حفظ العملية' });
    } finally {
      await prisma.$disconnect();
    }
  } else if (req.method === 'DELETE') {
    const perm = await checkAccountingPermission(req, 'حذف');
    if (!perm.allowed) {
      return res.status(perm.status).json({ error: perm.error });
    }
    try {
      const { id } = req.query;
      if (!id) {
        return res.status(400).json({ error: 'معرف السجل مطلوب' });
      }
      const existingRecord = await prisma.employeeCash.findUnique({
        where: { id: Number(id) }
      });
      if (!existingRecord) {
        return res.status(404).json({ error: 'السجل غير موجود' });
      }
      if (!existingRecord.isTemporary) {
        return res.status(400).json({ error: 'يمكن حذف السجلات المؤقتة فقط من هذا المسار' });
      }
      await prisma.employeeCash.delete({ where: { id: Number(id) } });
      res.status(200).json({ message: 'تم حذف السجل المؤقت بنجاح' });
    } catch (error) {
      console.error('Error deleting temporary employee cash record:', error);
      res.status(500).json({ error: 'Failed to delete temporary employee cash record' });
    } finally {
      await prisma.$disconnect();
    }
  } else {
    res.setHeader('Allow', ['GET', 'POST', 'DELETE']);
    res.status(405).end(`Method ${req.method} Not Allowed`);
  }
}
