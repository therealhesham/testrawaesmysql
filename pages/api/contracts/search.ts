import type { NextApiRequest, NextApiResponse } from 'next';
import prisma from '../globalprisma';

export interface ContractSearchItem {
  id: number;
  contractNumber: string;
  musanedContract: string;
  clientName: string;
  workerName: string;
  bookingstatus: string;
}

function buildArabicVariations(term: string): string[] {
  const variations = [term];
  const noSpaceAbd = term.replace(/عبد\s+/g, 'عبد');
  if (!variations.includes(noSpaceAbd)) variations.push(noSpaceAbd);
  const spaceAbd = term.replace(/عبد(?![\s]|$)/g, 'عبد ');
  if (!variations.includes(spaceAbd)) variations.push(spaceAbd);
  const noSpaceAbu = term.replace(/(ابو|أبو)\s+/g, '$1');
  if (!variations.includes(noSpaceAbu)) variations.push(noSpaceAbu);
  const spaceAbu = term.replace(/(ابو|أبو)(?![\s]|$)/g, '$1 ');
  if (!variations.includes(spaceAbu)) variations.push(spaceAbu);
  return variations;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', ['GET']);
    return res.status(405).end(`Method ${req.method} Not Allowed`);
  }

  try {
    const q = String(req.query.q || '').trim();

    const whereClause: any = {
      bookingstatus: {
        notIn: ['cancelled', 'rejected', 'ملغي', 'ملغى', 'مرفوض'],
      },
    };

    if (q) {
      const isNumeric = /^\d+$/.test(q);
      const variations = buildArabicVariations(q);

      whereClause.OR = [
        ...(isNumeric ? [{ id: Number(q) }] : []),
        {
          arrivals: {
            some: {
              OR: [
                { InternalmusanedContract: { contains: q } },
                { externalmusanedContract: { contains: q } },
              ],
            },
          },
        },
        ...variations.flatMap((v) => [
          { ClientName: { contains: v } },
          { client: { fullname: { contains: v } } },
          { HomeMaid: { Name: { contains: v } } },
        ]),
      ];
    }

    const orders = await prisma.neworder.findMany({
      where: whereClause,
      select: {
        id: true,
        ClientName: true,
        bookingstatus: true,
        client: {
          select: {
            fullname: true,
          },
        },
        HomeMaid: {
          select: {
            Name: true,
          },
        },
        arrivals: {
          select: {
            InternalmusanedContract: true,
          },
          take: 1,
        },
      },
      orderBy: {
        id: 'desc',
      },
      take: 25,
    });

    const contracts: ContractSearchItem[] = orders.map((order: any) => {
      const musaned = String(order.arrivals?.[0]?.InternalmusanedContract || '').trim();
      return {
        id: order.id,
        contractNumber: musaned || String(order.id),
        musanedContract: musaned,
        clientName: order.client?.fullname || order.ClientName || 'غير محدد',
        workerName: order.HomeMaid?.Name || 'غير محدد',
        bookingstatus: order.bookingstatus || '',
      };
    });

    return res.status(200).json({ contracts });
  } catch (error) {
    console.error('Error searching contracts:', error);
    return res.status(500).json({ error: 'فشل في البحث عن العقود' });
  }
}
