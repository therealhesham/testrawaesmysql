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
    const records: any[] = await (prisma as any).employeeCash.findMany({
      where: {
        isTemporary: false,
        receivedAmount: { gt: 0 },
      },
      include: {
        employee: {
          select: {
            id: true,
            name: true,
          },
        },
      },
      orderBy: [{ transactionDate: 'desc' }, { id: 'desc' }],
    });

    let expenseCards: { name: string; cardNumber: string }[] = [];
    try {
      expenseCards = await (prisma as any).$queryRaw`
        SELECT name, cardNumber FROM ExpenseCard WHERE isActive = 1
      `;
    } catch {
      // ignore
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

    const formatted = records.map((r: any) => {
      const d = new Date(r.transactionDate);
      const journalId = String(r.daftraJournalId || '').trim();
      const expCard = String(r.expenseCard || '').trim();
      return {
        id: r.id,
        date: d.toLocaleDateString('en-GB'),
        isoDate: toIsoDateOnly(d),
        month: d.toLocaleDateString('ar-SA', { month: 'long' }),
        mainAccount: r.mainAccount || '',
        daftraAccountId: r.daftraAccountId || '',
        daftraJournalId: journalId,
        expenseCard: expCard,
        expenseCardNumber: expCard ? cardNumberByLabel[expCard] || '' : '',
        amount: Number(r.receivedAmount || 0),
        description: r.description || '',
        attachment: r.attachment || '',
        employeeId: r.employeeId || null,
        employeeName: r.employee?.name || r.client || 'غير محدد',
        isJournalPosted: Boolean(journalId),
      };
    });

    return res.status(200).json(formatted);
  } catch (error) {
    console.error('Error fetching custody feeds for accounting:', error);
    return res.status(500).json({ message: 'Internal Server Error' });
  }
}
