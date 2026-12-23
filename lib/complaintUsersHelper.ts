import prisma from 'lib/prisma';

export interface SafeComplaintUser {
  id: number;
  username: string;
  pictureurl: string | null;
  phonenumber?: string | null;
  role?: { name: string } | null;
  isDeleted?: boolean;
}

/**
 * Resolves `createdBy` and `assignedTo` users for a list of complaints without
 * using Prisma's non-nullable `include: { createdBy }`, which crashes if the
 * creator was deleted from the `User` table.
 * For deleted users, attempts to recover their name from `systemUserLogs`
 * (e.g. "حذف مستخدم #123529 - عفاف الجهني").
 */
export async function attachComplaintUsers<
  T extends { createdById: number; assignedToId?: number | null }
>(
  complaints: T[]
): Promise<Array<T & { createdBy: SafeComplaintUser; assignedTo: SafeComplaintUser | null }>> {
  if (!complaints || complaints.length === 0) return [];

  const userIds = Array.from(
    new Set(
      complaints
        .flatMap((c) => [c.createdById, c.assignedToId])
        .filter((id): id is number => typeof id === 'number' && Number.isFinite(id))
    )
  );

  const existingUsers =
    userIds.length > 0
      ? await prisma.user.findMany({
          where: { id: { in: userIds } },
          select: {
            id: true,
            username: true,
            pictureurl: true,
            phonenumber: true,
            role: { select: { name: true } },
          },
        })
      : [];

  const userMap = new Map<number, SafeComplaintUser>();
  for (const u of existingUsers) {
    userMap.set(u.id, {
      id: u.id,
      username: u.username,
      pictureurl: u.pictureurl ?? null,
      phonenumber: u.phonenumber ?? null,
      role: u.role ? { name: u.role.name } : null,
      isDeleted: false,
    });
  }

  // Recover names for any missing (deleted) users from systemUserLogs
  const missingIds = userIds.filter((id) => !userMap.has(id));
  const deletedNameMap = new Map<number, string>();

  if (missingIds.length > 0) {
    try {
      for (const missingId of missingIds) {
        const logRows: any[] = await (prisma as any).$queryRawUnsafe(
          `SELECT action, details
           FROM systemUserLogs
           WHERE action LIKE ? OR details LIKE ?
           ORDER BY id DESC
           LIMIT 1`,
          `%#${missingId}%`,
          `%#${missingId}%`
        );
        const text = String(logRows?.[0]?.action || logRows?.[0]?.details || '');
        // Matches patterns like: "حذف مستخدم #123529 - عفاف الجهني"
        const match = text.match(new RegExp(`#${missingId}\\s*[-–—:]\\s*(.+)$`));
        if (match && match[1]?.trim()) {
          deletedNameMap.set(missingId, match[1].trim());
        }
      }
    } catch (err) {
      console.warn('Could not recover deleted user names from systemUserLogs:', err);
    }
  }

  const buildFallbackUser = (id: number): SafeComplaintUser => {
    const recovered = deletedNameMap.get(id);
    return {
      id,
      username: recovered ? `${recovered} (محذوف)` : `مستخدم محذوف (#${id})`,
      pictureurl: null,
      phonenumber: null,
      role: { name: 'مستخدم محذوف' },
      isDeleted: true,
    };
  };

  return complaints.map((c) => ({
    ...c,
    createdBy: userMap.get(c.createdById) || buildFallbackUser(c.createdById),
    assignedTo:
      c.assignedToId != null
        ? userMap.get(c.assignedToId) || buildFallbackUser(c.assignedToId)
        : null,
  }));
}
