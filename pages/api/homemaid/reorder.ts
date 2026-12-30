import type { NextApiRequest, NextApiResponse } from 'next';
import prisma from 'lib/prisma';
import {
  buildWorkerScopeWhere,
  isWorkerReservedFromOrders,
  normalizeWorkerDisplayOrder,
  sortByDisplayOrderAsc,
} from 'lib/workerDisplayOrder';

/**
 * Unified 1-based ranking API:
 * - Tier 1 (Available & Approved / متوفرة للحجز) ALWAYS occupies ranks 1..A
 *   in BOTH "الكل" and "متوفرة للحجز" — identical rank everywhere!
 * - Tier 2 (Unapproved / بانتظار الاعتماد) follows Tier 1 (A+1..A+U).
 * - Tier 3 (Reserved / المحجوزات) follows Tier 2 (A+U+1..N).
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ message: 'Method Not Allowed' });
  }

  try {
    const { mode, id, targetRank, orderedIds, genderMode, contractType } = req.body as {
      mode: 'move_to_rank' | 'drag_reorder' | 'normalize';
      id?: number;
      targetRank?: number;
      orderedIds?: number[];
      genderMode?: 'female' | 'male';
      contractType?: 'recruitment' | 'rental';
    };

    const gMode: 'female' | 'male' = genderMode === 'male' ? 'male' : 'female';
    const cType: 'recruitment' | 'rental' = contractType === 'rental' ? 'rental' : 'recruitment';

    if (mode === 'normalize') {
      const result = await normalizeWorkerDisplayOrder(gMode, cType);
      return res.status(200).json({ success: true, ...result });
    }

    const where = buildWorkerScopeWhere(gMode, cType);
    const rawAllInScope = await prisma.homemaid.findMany({
      where,
      select: {
        id: true,
        displayOrder: true,
        isApproved: true,
        NewOrder: { select: { bookingstatus: true } },
      },
    });
    const allInScope = sortByDisplayOrderAsc(rawAllInScope);

    const tier1 = allInScope.filter((r) => !isWorkerReservedFromOrders(r.NewOrder) && Boolean(r.isApproved));
    const tier2 = allInScope.filter((r) => !isWorkerReservedFromOrders(r.NewOrder) && !r.isApproved);
    const tier3 = allInScope.filter((r) => isWorkerReservedFromOrders(r.NewOrder));

    if (mode === 'move_to_rank') {
      const workerId = Number(id);
      const desiredRank = Math.max(1, Math.floor(Number(targetRank) || 1));
      const currentIdx = tier1.findIndex((r) => r.id === workerId);
      if (currentIdx === -1) {
        return res.status(400).json({
          message: 'يمكن تعديل الترتيب فقط للعمالة المتوفرة للحجز (المعتمدة وغير المحجوزة)',
        });
      }

      const clampedIdx = Math.min(Math.max(0, desiredRank - 1), tier1.length - 1);
      if (currentIdx !== clampedIdx) {
        const [moved] = tier1.splice(currentIdx, 1);
        tier1.splice(clampedIdx, 0, moved);
      }

      const combined = [...tier1, ...tier2, ...tier3];
      const total = combined.length;
      const updates: Array<{ id: number; displayOrder: number }> = [];
      for (let i = 0; i < total; i++) {
        const nextOrder = i + 1;
        if (combined[i].displayOrder !== nextOrder) {
          updates.push({ id: combined[i].id, displayOrder: nextOrder });
        }
      }
      if (updates.length > 0) {
        await prisma.$transaction(
          updates.map((u) =>
            prisma.homemaid.update({ where: { id: u.id }, data: { displayOrder: u.displayOrder } })
          )
        );
      }

      return res.status(200).json({
        success: true,
        newRank: clampedIdx + 1,
        message: `تم نقل السجل إلى الترتيب رقم ${clampedIdx + 1}`,
      });
    }

    if (mode === 'drag_reorder') {
      const incoming = (Array.isArray(orderedIds) ? orderedIds : [])
        .map((x) => Number(x))
        .filter((n) => Number.isFinite(n) && n > 0);
      const tier1Set = new Set(tier1.map((r) => r.id));
      const draggedTier1Ids = incoming.filter((wid) => tier1Set.has(wid));

      if (draggedTier1Ids.length >= 2) {
        // Replace the subset of Tier-1 IDs in their exact new relative order
        const draggedSet = new Set(draggedTier1Ids);
        const byId = new Map(tier1.map((r) => [r.id, r]));
        let ptr = 0;
        const nextTier1 = tier1.map((r) => {
          if (draggedSet.has(r.id)) {
            const replacement = byId.get(draggedTier1Ids[ptr++])!;
            return replacement;
          }
          return r;
        });

        const combined = [...nextTier1, ...tier2, ...tier3];
        const total = combined.length;
        const updates: Array<{ id: number; displayOrder: number }> = [];
        for (let i = 0; i < total; i++) {
          const nextOrder = i + 1;
          if (combined[i].displayOrder !== nextOrder) {
            updates.push({ id: combined[i].id, displayOrder: nextOrder });
          }
        }
        if (updates.length > 0) {
          await prisma.$transaction(
            updates.map((u) =>
              prisma.homemaid.update({ where: { id: u.id }, data: { displayOrder: u.displayOrder } })
            )
          );
        }
      }

      return res.status(200).json({ success: true, message: 'تم حفظ الترتيب الجديد بنجاح' });
    }

    return res.status(400).json({ message: 'وضع الترتيب غير معروف' });
  } catch (error: any) {
    console.error('Reorder homemaids error:', error);
    return res.status(500).json({ message: error?.message || 'حدث خطأ أثناء تحديث الترتيب' });
  }
}
