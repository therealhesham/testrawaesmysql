import type { NextApiRequest, NextApiResponse } from 'next';
import prisma from 'lib/prisma';
import { jwtDecode } from 'jwt-decode';
import { sendInstallmentPaymentAccountingNotification } from 'lib/notificationsHelper';

const NON_CASH_METHODS = [
  'two-installments',
  'three-installments',
  'custom',
  'دفعتين',
  'دفعتان',
  'ثلاثة دفعات',
  'ثلاث دفعات',
  'مخصص',
  'قسط',
  'أقساط',
];

function getArabicOrdinal(num: number): string {
  const map: Record<number, string> = {
    1: 'الأولى',
    2: 'الثانية',
    3: 'الثالثة',
    4: 'الرابعة',
    5: 'الخامسة',
    6: 'السادسة',
    7: 'السابعة',
    8: 'الثامنة',
    9: 'التاسعة',
    10: 'العاشرة',
  };
  return map[num] || `رقم ${num}`;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const { id } = req.query;
  const orderId = Number(id);
  if (!orderId || isNaN(orderId)) {
    return res.status(400).json({ message: 'معرف الطلب غير صالح' });
  }

  try {
    const order = await prisma.neworder.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        ClientName: true,
        clientID: true,
        Total: true,
        paid: true,
        bookingstatus: true,
        PaymentMethod: true,
        Installments: true,
        arrivals: { select: { InternalmusanedContract: true } },
      },
    });

    if (!order) {
      return res.status(404).json({ message: 'الطلب غير موجود' });
    }

    const total = Number(order.Total || 0);
    const paid = Number(order.paid || 0);
    const remaining = Math.max(0, Number((total - paid).toFixed(2)));
    const pm = String(order.PaymentMethod || '').trim().toLowerCase();
    const isInstallment =
      NON_CASH_METHODS.includes(pm) || (order.Installments != null && Number(order.Installments) > 1);

    const existingPayments: any[] = await (prisma as any).$queryRawUnsafe(
      'SELECT id, orderId, installmentNumber, amount, notes, transferReceipt, paidBy, isJournalPosted, daftraJournalId, journalPostedAt, createdAt FROM OrderInstallmentPayment WHERE orderId = ? ORDER BY installmentNumber ASC, id ASC',
      orderId
    );

    // If initial down payment was paid at contract creation (paid > 0), count it as payment #1
    const hasInitialPayment = paid > 0 && existingPayments.length === 0
      ? true
      : paid > existingPayments.reduce((s, p) => s + Number(p.amount || 0), 0);
    const paidInstallmentsCount = existingPayments.length + (hasInitialPayment ? 1 : 0);
    const nextInstallmentNumber = paidInstallmentsCount + 1;
    const isCustom = pm === 'custom' || pm === 'مخصص';
    const maxInstallments = order.Installments ? Number(order.Installments) : null;
    const canPayMore =
      isInstallment &&
      remaining > 0 &&
      (isCustom || maxInstallments === null || paidInstallmentsCount < maxInstallments || remaining > 0);

    if (req.method === 'GET') {
      const contractNumber = order.arrivals?.[0]?.InternalmusanedContract?.trim() || '';
      return res.status(200).json({
        orderId,
        contractNumber,
        isInstallment,
        PaymentMethod: order.PaymentMethod,
        Installments: order.Installments,
        total,
        paid,
        remaining,
        paidInstallmentsCount,
        nextInstallmentNumber,
        nextInstallmentLabel: `سداد الدفعة ${getArabicOrdinal(nextInstallmentNumber)}`,
        canPayMore,
        payments: existingPayments,
      });
    }

    if (req.method === 'POST') {
      let paidBy = '';
      let userId: number | null = null;
      try {
        // استخراج التوكن بأمان من req.cookies أو Cookie header أو Authorization Bearer
        let authToken: string | undefined = req.cookies?.authToken;
        if (!authToken && req.headers?.cookie) {
          for (const part of req.headers.cookie.split(';')) {
            const idx = part.indexOf('=');
            if (idx > -1) {
              const k = part.slice(0, idx).trim();
              if (k === 'authToken') {
                authToken = decodeURIComponent(part.slice(idx + 1).trim());
                break;
              }
            }
          }
        }
        if (!authToken && req.headers?.authorization?.startsWith('Bearer ')) {
          authToken = req.headers.authorization.slice(7).trim();
        }

        if (!authToken) {
          return res.status(401).json({ message: 'يجب تسجيل الدخول لتسجيل سداد الدفعة' });
        }

        const decoded = jwtDecode(authToken) as any;
        paidBy = decoded?.username || decoded?.name || '';
        if (decoded?.id) userId = Number(decoded.id);
        if (!paidBy && userId && !isNaN(userId)) {
          const dbUser = await prisma.user.findUnique({
            where: { id: userId },
            select: { username: true },
          });
          if (dbUser?.username) paidBy = dbUser.username;
        }
        if (!paidBy && !userId) {
          return res.status(401).json({ message: 'جلسة الدخول غير صالحة' });
        }
        if (!paidBy) paidBy = 'موظف';
      } catch (authErr) {
        console.error('Installment payment auth error:', authErr);
        return res.status(401).json({ message: 'جلسة الدخول غير صالحة' });
      }

      if (String(order.bookingstatus || '').toLowerCase() === 'cancelled') {
        return res.status(400).json({ message: 'لا يمكن تسجيل سداد على عقد ملغي' });
      }
      if (!isInstallment) {
        return res.status(400).json({ message: 'هذا الطلب بنظام الدفع الكامل وليس بنظام الدفعات' });
      }
      if (remaining <= 0) {
        return res.status(400).json({ message: 'تم سداد كامل مبلغ العقد ولا يوجد مبلغ متبقي' });
      }

      const { amount, transferReceipt, notes } = req.body || {};
      const amountNum = Number(amount);

      if (isNaN(amountNum) || amountNum <= 0) {
        return res.status(400).json({ message: 'يجب إدخال مبلغ سداد أكبر من صفر' });
      }
      if (amountNum > remaining + 0.01) {
        return res.status(400).json({ message: `المبلغ المدخل يتجاوز المبلغ المتبقي (${remaining} ر.س)` });
      }
      if (!transferReceipt || typeof transferReceipt !== 'string' || !transferReceipt.trim()) {
        return res.status(400).json({ message: 'مرفق إيصال الحوالة إجباري' });
      }

      const contractNo = order.arrivals?.[0]?.InternalmusanedContract?.trim() || `#${orderId}`;

      const txResult = await prisma.$transaction(async (tx) => {
        const freshOrder = await tx.neworder.findUnique({
          where: { id: orderId },
          select: { Total: true, paid: true, bookingstatus: true },
        });
        if (!freshOrder) {
          throw new Error('ORDER_NOT_FOUND');
        }
        if (String(freshOrder.bookingstatus || '').toLowerCase() === 'cancelled') {
          throw new Error('ORDER_CANCELLED');
        }

        const freshTotal = Number(freshOrder.Total || 0);
        const freshPaid = Number(freshOrder.paid || 0);
        const freshRemaining = Math.max(0, Number((freshTotal - freshPaid).toFixed(2)));
        if (freshRemaining <= 0) {
          throw new Error('NO_REMAINING');
        }
        if (amountNum > freshRemaining + 0.01) {
          throw new Error(`OVERPAY:${freshRemaining}`);
        }

        const freshPayments: any[] = await (tx as any).$queryRawUnsafe(
          'SELECT id, amount FROM OrderInstallmentPayment WHERE orderId = ?',
          orderId
        );
        const freshHasInitial =
          freshPaid > 0 && freshPayments.length === 0
            ? true
            : freshPaid > freshPayments.reduce((s, p) => s + Number(p.amount || 0), 0);
        const freshCount = freshPayments.length + (freshHasInitial ? 1 : 0);
        const finalInstallmentNumber = freshCount + 1;
        const finalNotes =
          (typeof notes === 'string' && notes.trim()) ||
          `سداد الدفعة ${getArabicOrdinal(finalInstallmentNumber)} لعقد ${contractNo}`;

        await (tx as any).$executeRawUnsafe(
          'INSERT INTO OrderInstallmentPayment (orderId, installmentNumber, amount, notes, transferReceipt, paidBy, isJournalPosted, createdAt) VALUES (?, ?, ?, ?, ?, ?, 0, NOW(3))',
          orderId,
          finalInstallmentNumber,
          Number(amountNum.toFixed(2)),
          finalNotes,
          transferReceipt.trim(),
          paidBy
        );

        const updatedPaid = Number((freshPaid + amountNum).toFixed(2));
        await tx.neworder.update({
          where: { id: orderId },
          data: { paid: updatedPaid },
        });

        return {
          installmentNumber: finalInstallmentNumber,
          finalNotes,
          newPaid: updatedPaid,
          newRemaining: Math.max(0, Number((freshTotal - updatedPaid).toFixed(2))),
        };
      });

      const { installmentNumber: savedInstallmentNumber, finalNotes, newPaid, newRemaining } = txResult;

      // Sync with ClientAccountStatement if exists
      try {
        const statement = await prisma.clientAccountStatement.findFirst({
          where: { orderId },
        });
        if (statement) {
          await prisma.clientAccountEntry.create({
            data: {
              statementId: statement.id,
              date: new Date(),
              description: finalNotes,
              debit: 0,
              credit: Number(amountNum.toFixed(2)),
              balance: Number(amountNum.toFixed(2)),
              entryType: 'payment',
            },
          });
          await prisma.clientAccountStatement.update({
            where: { id: statement.id },
            data: {
              totalRevenue: Number((Number(statement.totalRevenue || 0) + amountNum).toFixed(2)),
              netAmount: Number((Number(statement.netAmount || 0) + amountNum).toFixed(2)),
            },
          });
        }
      } catch (stmtErr) {
        console.warn('Statement sync warning:', stmtErr);
      }

      // Log action in order logs
      try {
        await prisma.logs.create({
          data: {
            Status: `تم تسجيل ${`سداد الدفعة ${getArabicOrdinal(savedInstallmentNumber)}`} بمبلغ ${amountNum.toFixed(2)} ر.س - ${finalNotes}`,
            homemaidId: orderId,
            userId: paidBy,
            reason: finalNotes,
          },
        });
      } catch (logErr) {
        console.warn('Order log warning:', logErr);
      }

      // إرسال إشعار وإيميل للمحاسبين لترحيل القيد الخامس لدفترة
      try {
        await sendInstallmentPaymentAccountingNotification({
          orderId,
          installmentNumber: savedInstallmentNumber,
          amount: Number(amountNum.toFixed(2)),
          notes: finalNotes,
          io: (res.socket as any)?.server?.io,
        });
      } catch (notifErr) {
        console.warn('Installment payment accounting notification warning:', notifErr);
      }

      return res.status(200).json({
        message: `تم تسجيل سداد الدفعة ${getArabicOrdinal(savedInstallmentNumber)} بنجاح وإرسال القيد الخامس للمراجعة والترحيل`,
        installmentNumber: savedInstallmentNumber,
        amount: Number(amountNum.toFixed(2)),
        newPaid,
        newRemaining,
      });
    }

    return res.status(405).json({ message: 'Method Not Allowed' });
  } catch (error: any) {
    if (error?.message === 'ORDER_CANCELLED') {
      return res.status(400).json({ message: 'لا يمكن تسجيل سداد على عقد ملغي' });
    }
    if (error?.message === 'NO_REMAINING') {
      return res.status(400).json({ message: 'تم سداد كامل مبلغ العقد ولا يوجد مبلغ متبقي' });
    }
    if (typeof error?.message === 'string' && error.message.startsWith('OVERPAY:')) {
      const rem = error.message.split(':')[1] || '0';
      return res.status(400).json({ message: `المبلغ المدخل يتجاوز المبلغ المتبقي (${rem} ر.س)` });
    }
    console.error('Installment payment API error:', error);
    return res.status(500).json({ message: 'حدث خطأ في الخادم', error: error?.message });
  }
}
