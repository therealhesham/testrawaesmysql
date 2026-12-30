import prisma from 'lib/prisma';

const MALE_GENDERS = ['male', 'Male', 'MALE', 'm', 'M', 'ذكر', 'رجالي'];
const FEMALE_GENDERS = ['female', 'Female', 'FEMALE', 'f', 'F', 'أنثى', 'انثى', 'نسائي'];

export function buildWorkerScopeWhere(genderMode?: string, contractType?: string) {
  const where: any = {};
  if (contractType === 'recruitment' || contractType === 'rental') {
    where.contractType = contractType;
  }
  if (genderMode === 'male') {
    where.OR = [
      { gender: { in: MALE_GENDERS } },
      {
        AND: [
          { OR: [{ gender: null }, { gender: '' }] },
          { profession: { gender: { in: MALE_GENDERS } } },
        ],
      },
    ];
  } else if (genderMode === 'female') {
    where.OR = [
      { gender: { in: FEMALE_GENDERS } },
      {
        AND: [
          { OR: [{ gender: null }, { gender: '' }] },
          {
            OR: [
              { professionId: null },
              { profession: { gender: null } },
              { profession: { gender: '' } },
              { profession: { gender: { notIn: MALE_GENDERS } } },
            ],
          },
        ],
      },
    ];
  }
  return where;
}

export function isWorkerReservedFromOrders(orders?: Array<{ bookingstatus?: string | null }> | null): boolean {
  if (!orders || orders.length === 0) return false;
  return orders.some((o) => {
    const st = String(o.bookingstatus || '').toLowerCase();
    return st !== 'cancelled' && st !== 'rejected';
  });
}

/**
 * ترتيب تصاعدي مطابق للموقع الخارجي:
 * القيم الموجبة (1, 2, 3...) أولاً بالترتيب التصاعدي، وأي قيمة 0 أو فارغة بعدها مرتّبة بالأحدث (id desc).
 */
export function sortByDisplayOrderAsc<T extends { id: number; displayOrder?: number | null }>(
  rows: T[]
): T[] {
  return [...rows].sort((a, b) => {
    const ao = Number(a.displayOrder || 0);
    const bo = Number(b.displayOrder || 0);
    const aPos = ao > 0;
    const bPos = bo > 0;
    if (aPos && bPos && ao !== bo) return ao - bo;
    if (aPos && !bPos) return -1;
    if (!aPos && bPos) return 1;
    return b.id - a.id;
  });
}

/**
 * Normalizes `displayOrder` for all workers in `(genderMode, contractType)` into 3 strict tiers (ASC 1..N):
 *   Tier 1: Available & Approved (متوفرة للحجز) -> displayOrder 1..A (matches External Website ORDER BY displayOrder ASC)
 *   Tier 2: Available & Unapproved (بانتظار الاعتماد) -> displayOrder A+1..A+U
 *   Tier 3: Reserved (المحجوزات) -> displayOrder A+U+1..N
 *
 * If `newlyApprovedIds` is provided, those workers are placed at the NEXT FREE SLOT
 * at the end of Tier 1 (right after existing approved available workers) and Tier 2/3 shift cleanly.
 */
export async function normalizeWorkerDisplayOrder(
  genderMode: 'female' | 'male',
  contractType: 'recruitment' | 'rental',
  newlyApprovedIds: number[] = []
): Promise<{ tier1Count: number; totalCount: number }> {
  const where = buildWorkerScopeWhere(genderMode, contractType);
  const rawRows = await prisma.homemaid.findMany({
    where,
    select: {
      id: true,
      displayOrder: true,
      isApproved: true,
      NewOrder: { select: { bookingstatus: true } },
    },
  });
  const rows = sortByDisplayOrderAsc(rawRows);

  const newlyApprovedSet = new Set(newlyApprovedIds.map((n) => Number(n)));

  const tier1Existing: typeof rows = [];
  const tier1NewlyApproved: typeof rows = [];
  const tier2Unapproved: typeof rows = [];
  const tier3Reserved: typeof rows = [];

  for (const r of rows) {
    const reserved = isWorkerReservedFromOrders(r.NewOrder);
    if (reserved) {
      tier3Reserved.push(r);
    } else if (r.isApproved) {
      if (newlyApprovedSet.has(r.id)) {
        tier1NewlyApproved.push(r);
      } else {
        tier1Existing.push(r);
      }
    } else {
      tier2Unapproved.push(r);
    }
  }

  const ordered = [
    ...tier1Existing,
    ...tier1NewlyApproved,
    ...tier2Unapproved,
    ...tier3Reserved,
  ];

  const total = ordered.length;
  const updates: Array<{ id: number; displayOrder: number }> = [];
  for (let i = 0; i < total; i++) {
    const nextOrder = i + 1; // ASC: index 0 has displayOrder = 1 (matches External Website)
    if (ordered[i].displayOrder !== nextOrder) {
      updates.push({ id: ordered[i].id, displayOrder: nextOrder });
    }
  }

  if (updates.length > 0) {
    await prisma.$transaction(
      updates.map((u) =>
        prisma.homemaid.update({
          where: { id: u.id },
          data: { displayOrder: u.displayOrder },
        })
      )
    );
  }

  return {
    tier1Count: tier1Existing.length + tier1NewlyApproved.length,
    totalCount: total,
  };
}
