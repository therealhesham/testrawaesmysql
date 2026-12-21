import type { NextApiRequest, NextApiResponse } from 'next';
import prisma from 'lib/prisma';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ message: 'Method Not Allowed' });
  }

  try {
    const rows: any[] = await (prisma as any).$queryRawUnsafe(
      `SELECT 
        p.id,
        p.orderId,
        p.installmentNumber,
        p.amount,
        p.notes,
        p.transferReceipt,
        p.paidBy,
        p.isJournalPosted,
        p.daftraJournalId,
        p.journalPostedAt,
        p.createdAt,
        o.ClientName,
        o.clientID,
        o.Total,
        o.paid,
        c.fullname AS clientFullname,
        h.Name AS workerName,
        h.officeName,
        (SELECT a.InternalmusanedContract FROM arrivallist a WHERE a.OrderId = o.id LIMIT 1) AS contractNumber
      FROM OrderInstallmentPayment p
      INNER JOIN neworder o ON o.id = p.orderId
      LEFT JOIN Client c ON c.id = o.clientID
      LEFT JOIN homemaid h ON h.id = o.HomemaidId
      ORDER BY p.createdAt DESC, p.id DESC`
    );

    const formatted = rows.map((r) => ({
      id: Number(r.id),
      orderId: Number(r.orderId),
      installmentNumber: Number(r.installmentNumber),
      amount: Number(r.amount || 0),
      notes: r.notes || '',
      transferReceipt: r.transferReceipt || null,
      paidBy: r.paidBy || '',
      isJournalPosted: Boolean(r.isJournalPosted),
      daftraJournalId: r.daftraJournalId || null,
      journalPostedAt: r.journalPostedAt || null,
      createdAt: r.createdAt,
      ClientName: r.clientFullname || r.ClientName || 'غير محدد',
      clientId: r.clientID ? Number(r.clientID) : null,
      workerName: r.workerName || '',
      officeName: r.officeName || '',
      contractNumber: r.contractNumber || '',
    }));

    return res.status(200).json(formatted);
  } catch (error: any) {
    console.error('Error fetching installment payments for accounting:', error);
    return res.status(500).json({ message: 'Internal Server Error' });
  }
}
