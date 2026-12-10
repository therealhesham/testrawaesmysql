import type { NextApiRequest, NextApiResponse } from 'next';
import prisma from 'lib/prisma';
import { checkAccountingPermission } from 'lib/accountingPermissions';

function toIsoDateOnly(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', ['GET']);
    return res.status(405).json({ message: 'Method Not Allowed' });
  }

  const perm = await checkAccountingPermission(req, 'عرض صفحة المراجعة');
  if (!perm.allowed) {
    return res.status(perm.status).json({ error: perm.error });
  }

  try {
    const records: any[] = await (prisma as any).employeeCashDetail.findMany({
      where: {
        credit: { gt: 0 },
      },
      include: {
        employee: {
          select: {
            id: true,
            name: true,
          },
        },
      },
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
    });

    const contractNums = Array.from(
      new Set(
        records
          .map((r: any) => String(r.contractNumber || '').trim())
          .filter(Boolean)
      )
    );

    const contractClientMap: Record<string, string> = {};
    if (contractNums.length > 0) {
      const numericIds = contractNums.filter((c) => /^\d+$/.test(c)).map(Number);
      const matchedOrders: any[] = await (prisma as any).neworder.findMany({
        where: {
          OR: [
            ...(numericIds.length > 0 ? [{ id: { in: numericIds } }] : []),
            { arrivals: { some: { InternalmusanedContract: { in: contractNums } } } },
          ],
        },
        select: {
          id: true,
          ClientName: true,
          client: { select: { fullname: true } },
          arrivals: { select: { InternalmusanedContract: true }, take: 1 },
        },
      });

      matchedOrders.forEach((o: any) => {
        const cName = o.client?.fullname || o.ClientName || '';
        const musaned = String(o.arrivals?.[0]?.InternalmusanedContract || '').trim();
        if (cName) {
          contractClientMap[String(o.id)] = cName;
          if (musaned) contractClientMap[musaned] = cName;
        }
      });
    }

    let expenseCards: { name: string; cardNumber: string }[] = [];
    try {
      expenseCards = await (prisma as any).$queryRaw`
        SELECT name, cardNumber FROM ExpenseCard WHERE isActive = 1
      `;
    } catch {
      // ExpenseCard table may not exist yet in some environments
    }

    const cardNumberByLabel: Record<string, string> = {};
    expenseCards.forEach((c: any) => {
      const name = String(c.name || '').trim();
      const digits = String(c.cardNumber || '').replace(/\D/g, '');
      if (name && digits) {
        cardNumberByLabel[name] = digits;
        if (digits.length >= 4) {
          cardNumberByLabel[`${name} - ${digits.slice(-4)}`] = digits;
        }
      }
    });

    const prevJournalMap: Record<number, string> = {};
    try {
      const prevRows = await (prisma as any).$queryRawUnsafe(
        `SELECT id, previousDaftraJournalId FROM EmployeeCashDetail WHERE previousDaftraJournalId IS NOT NULL AND previousDaftraJournalId <> ''`
      );
      for (const pr of prevRows || []) {
        if (pr.previousDaftraJournalId) {
          prevJournalMap[Number(pr.id)] = String(pr.previousDaftraJournalId).trim();
        }
      }
    } catch {
      // column may not exist yet
    }

    const formatted = records.map((r: any) => {
      const d = new Date(r.date);
      const journalId = String(r.daftraJournalId || '').trim();
      const cn = String(r.contractNumber || '').trim();
      const expCard = String(r.expenseCard || '').trim();
      return {
        id: r.id,
        date: d.toLocaleDateString('en-GB'),
        isoDate: toIsoDateOnly(d),
        month: r.month || d.toLocaleDateString('ar-SA', { month: 'long' }),
        expenseType: r.expenseType || r.subAccount || 'مصروف',
        mainAccount: r.mainAccount || '',
        daftraAccountId: r.daftraAccountId || '',
        contractNumber: cn,
        contractClientName: cn ? contractClientMap[cn] || '' : '',
        daftraCostCenterId: r.daftraCostCenterId || '',
        daftraJournalId: journalId,
        previousDaftraJournalId: prevJournalMap[Number(r.id)] || '',
        expenseCard: expCard,
        expenseCardNumber: expCard ? cardNumberByLabel[expCard] || '' : '',
        amount: Number(r.credit || 0),
        description: r.description || '',
        attachment: r.attachment || '',
        employeeId: r.employeeId || null,
        employeeName: r.employee?.name || r.client || 'غير محدد',
        isJournalPosted: Boolean(journalId),
      };
    });

    return res.status(200).json(formatted);
  } catch (error) {
    console.error('Error fetching expenses for accounting:', error);
    return res.status(500).json({ message: 'Internal Server Error' });
  }
}
