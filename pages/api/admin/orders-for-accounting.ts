import type { NextApiRequest, NextApiResponse } from 'next';
import prisma from 'lib/prisma';

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== 'GET') {
    return res.status(405).json({ message: 'Method Not Allowed' });
  }

  try {
    const nonCashMethods = [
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

    // Fetch orders that have a Total amount (includes cash orders & female installment orders)
    const orders: any[] = await (prisma as any).neworder.findMany({
      where: {
        Total: {
          not: null,
          gt: 0,
        },
        AmountWithoutTax: {
          not: null,
        },
        TaxAmount: {
          not: null,
        },
        bookingstatus: {
          notIn: ['cancelled', 'rejected', 'ملغي', 'ملغى', 'مرفوض'],
        },
      },
      select: {
        id: true,
        Name: true,
        ClientName: true,
        Total: true,
        paid: true,
        AmountWithoutTax: true,
        TaxAmount: true,
        PaymentMethod: true,
        Installments: true,
        contract: true,
        orderDocument: true,
        bookingstatus: true,
        isJournalPosted: true,
        daftraJournalId: true,
        journalPostedAt: true,
        createdAt: true,
        arrivals: {
          select: {
            InternalmusanedContract: true,
            ExternalDateLinking: true,
          },
        },
        client: {
          select: {
            id: true,
            fullname: true,
          },
        },
        HomeMaid: {
          select: {
            Name: true,
            officeName: true,
            gender: true,
          },
        },
        visa: {
          select: {
            gender: true,
          },
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
    });

    const isOrderMale = (order: any) => {
      const rawGender = String(order.HomeMaid?.gender || order.visa?.gender || '').trim().toLowerCase();
      return (
        rawGender === 'male' ||
        rawGender === 'm' ||
        rawGender.includes('ذكر') ||
        rawGender.includes('رجالي')
      );
    };

    const isOrderInstallment = (order: any) => {
      const pm = String(order.PaymentMethod || '').trim().toLowerCase();
      return nonCashMethods.includes(pm) || (order.Installments != null && Number(order.Installments) > 1);
    };

    // Allow cash orders (male & female) + female installment orders
    const filteredOrders = orders.filter((order: any) => {
      const male = isOrderMale(order);
      const installment = isOrderInstallment(order);
      if (male && installment) return false;
      return true;
    });

    // Fetch installment & multi-journal tracking fields via raw SQL so it works even before prisma generate
    const orderIds = filteredOrders.map((o: any) => Number(o.id)).filter((id: number) => !isNaN(id));
    const extraFieldsMap = new Map<number, any>();
    if (orderIds.length > 0) {
      try {
        const rows: any[] = await (prisma as any).$queryRawUnsafe(
          `SELECT id, InsuranceAmount, PromissoryNoteAmount, transferReceipt, isSecondJournalPosted, secondDaftraJournalId, secondJournalPostedAt, isThirdJournalPosted, thirdDaftraJournalId, thirdJournalPostedAt, isFourthJournalPosted, fourthDaftraJournalId, fourthJournalPostedAt FROM neworder WHERE id IN (${orderIds.join(',')})`
        );
        for (const r of rows) {
          extraFieldsMap.set(Number(r.id), {
            InsuranceAmount: r.InsuranceAmount != null ? Number(r.InsuranceAmount) : 0,
            PromissoryNoteAmount: r.PromissoryNoteAmount != null ? Number(r.PromissoryNoteAmount) : null,
            transferReceipt: r.transferReceipt || null,
            isSecondJournalPosted: Boolean(r.isSecondJournalPosted),
            secondDaftraJournalId: r.secondDaftraJournalId || null,
            secondJournalPostedAt: r.secondJournalPostedAt || null,
            isThirdJournalPosted: Boolean(r.isThirdJournalPosted),
            thirdDaftraJournalId: r.thirdDaftraJournalId || null,
            thirdJournalPostedAt: r.thirdJournalPostedAt || null,
            isFourthJournalPosted: Boolean(r.isFourthJournalPosted),
            fourthDaftraJournalId: r.fourthDaftraJournalId || null,
            fourthJournalPostedAt: r.fourthJournalPostedAt || null,
          });
        }
      } catch (rawErr) {
        console.warn('extraFieldsMap fetch warning:', rawErr);
      }
    }

    const formattedOrders = filteredOrders.map((order: any) => {
      const isMaleOrder = isOrderMale(order);
      const isInstallmentFemaleOrder = !isMaleOrder && isOrderInstallment(order);
      const extra = extraFieldsMap.get(Number(order.id)) || {
        InsuranceAmount: 0,
        PromissoryNoteAmount: 0,
        transferReceipt: null,
        isSecondJournalPosted: false,
        secondDaftraJournalId: null,
        secondJournalPostedAt: null,
        isThirdJournalPosted: false,
        thirdDaftraJournalId: null,
        thirdJournalPostedAt: null,
        isFourthJournalPosted: false,
        fourthDaftraJournalId: null,
        fourthJournalPostedAt: null,
      };
      return {
        ...order,
        ...extra,
        PromissoryNoteAmount:
          extra.PromissoryNoteAmount != null
            ? extra.PromissoryNoteAmount
            : isInstallmentFemaleOrder
            ? 100
            : 0,
        ClientName: order.client?.fullname || order.ClientName || 'غير محدد',
        officeName: order.HomeMaid?.officeName || '',
        workerName: order.HomeMaid?.Name || order.Name || '',
        gender: order.HomeMaid?.gender || order.visa?.gender || null,
        isMaleOrder,
        isInstallmentFemaleOrder,
      };
    });

    res.status(200).json(formattedOrders);
  } catch (error: any) {
    console.error('Error fetching orders:', error);
    res.status(500).json({ message: 'Internal Server Error' });
  }
}
