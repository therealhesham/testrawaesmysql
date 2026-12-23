import type { NextApiRequest, NextApiResponse } from "next";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method === "GET") {
    const { q } = req.query;

    if (!q || (q as string).length < 1) {
      return res.status(200).json({ suggestions: [] });
    }

    try {
      const query = (q as string).toLowerCase();
      
      // البحث في أسماء العاملات
      const homemaids = await prisma.homemaid.findMany({
        where: {
          AND: [
            { Name: { contains: query } },
            {
              // الخادمة متاحة فقط لو كل طلباتها إما null أو ملغية/مرفوضة (يعني ما فيش طلبات نشطة)
              NewOrder: {
                every: {
                  OR: [
                    { HomemaidId: null },
                    { bookingstatus: { in: ["cancelled", "rejected"] } }
                  ]
                }
              }
            }
          ]
        },
        select: {
          phone: true,
          id: true,
          Passportnumber: true,
          Name: true,
          gender: true,
          officeName: true,
          office: {
            select: {
              id: true,
              office: true,
              Country: true,
            },
          },
          Religion: true,
          bookingstatus: true,
        },
        take: 10,
      });

      const suggestions = homemaids.map(homemaid => ({
        id: homemaid.id,
        Name: homemaid.Name,
        Passportnumber: homemaid.Passportnumber,
        gender: homemaid.gender || null,
        officeName: homemaid.officeName || homemaid.office?.office || '',
        office: homemaid.office || null,
        Country: homemaid.office?.Country || '',
        religion: homemaid.Religion || '',
        bookingstatus: homemaid.bookingstatus || '',
      }));

      res.status(200).json({ suggestions });
    } catch (error) {
      console.error("Error fetching homemaid suggestions:", error);
      res.status(500).json({ error: "Error fetching homemaid suggestions" });
    } finally {
      await prisma.$disconnect();
    }
  } else {
    res.setHeader("Allow", ["GET"]);
    res.status(405).end(`Method ${req.method} Not Allowed`);
  }
}
