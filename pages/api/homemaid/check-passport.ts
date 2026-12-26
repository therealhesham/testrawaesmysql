import type { NextApiRequest, NextApiResponse } from 'next';
import prisma from 'lib/prisma';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const raw = String(req.query.passport || '').trim();
  const cleaned = raw.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (!cleaned || cleaned.length < 4) {
    return res.status(200).json({ exists: false });
  }

  try {
    const existing = await prisma.homemaid.findFirst({
      where: {
        OR: [
          { Passportnumber: cleaned },
          { Passportnumber: raw },
        ],
      },
      select: {
        id: true,
        Name: true,
        Passportnumber: true,
        officeName: true,
      },
    });

    if (!existing) {
      return res.status(200).json({ exists: false });
    }

    return res.status(200).json({
      exists: true,
      worker: {
        id: existing.id,
        name: existing.Name || 'غير محدد',
        passport: existing.Passportnumber || cleaned,
        officeName: existing.officeName || '',
      },
    });
  } catch (err) {
    console.error('check-passport error:', err);
    return res.status(500).json({ exists: false, error: 'Failed to check passport' });
  }
}
