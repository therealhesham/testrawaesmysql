import type { NextApiRequest, NextApiResponse } from 'next';
import prisma from 'lib/prisma';
import { convertUsdToSar } from 'lib/officeFeeSettings';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ message: 'Method Not Allowed' });
  }

  try {
    const rows: any[] = await (prisma as any).$queryRawUnsafe(
      `SELECT
        f.id,
        f.date,
        f.clientName,
        f.contractNumber,
        f.maidName,
        f.maidPassport,
        f.contractDate,
        f.payment,
        f.description,
        f.credit,
        f.debit,
        f.invoice,
        f.officeId,
        f.orderId,
        f.milestoneId,
        f.stageField,
        f.isJournalPosted,
        f.daftraJournalId,
        f.journalPostedAt,
        f.createdAt,
        o.office AS officeName,
        o.Country AS officeCountry
      FROM foreignOfficeFinancial f
      LEFT JOIN offices o ON o.id = f.officeId
      WHERE (f.credit > 0 OR f.debit > 0) AND f.orderId IS NOT NULL
      ORDER BY f.createdAt DESC, f.id DESC`
    );

    const formatted = rows.map((r) => {
      const creditUsd = Number(r.credit || 0);
      const debitUsd = Number(r.debit || 0);
      const isDebitToOffice = debitUsd > 0 && creditUsd === 0;
      const amountUsd = isDebitToOffice ? debitUsd : creditUsd;
      const amountSar = convertUsdToSar(amountUsd);
      return {
        id: Number(r.id),
        date: r.date,
        createdAt: r.createdAt,
        clientName: r.clientName || '',
        contractNumber: r.contractNumber || '',
        maidName: r.maidName || '',
        maidPassport: r.maidPassport || '',
        contractDate: r.contractDate || null,
        payment: r.payment || '',
        description: r.description || '',
        direction: isDebitToOffice ? 'debit' : 'credit',
        isRefund: String(r.milestoneId || '') === 'deportation_refund',
        invoice: r.invoice || null,
        amountUsd,
        amountSar,
        officeId: Number(r.officeId),
        officeName: r.officeName || '',
        officeCountry: r.officeCountry || '',
        orderId: r.orderId ? Number(r.orderId) : null,
        milestoneId: r.milestoneId || null,
        stageField: r.stageField || null,
        isJournalPosted: Boolean(r.isJournalPosted),
        daftraJournalId: r.daftraJournalId || null,
        journalPostedAt: r.journalPostedAt || null,
      };
    });

    return res.status(200).json(formatted);
  } catch (error: any) {
    console.error('Error fetching foreign office fees for accounting:', error);
    return res.status(500).json({ message: 'Internal Server Error' });
  }
}
