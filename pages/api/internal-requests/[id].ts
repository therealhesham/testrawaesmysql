import type { NextApiRequest, NextApiResponse } from 'next';
import prisma from 'lib/prisma';
import { logAccountingActionFromRequest } from 'lib/accountingLogger';
import {
  checkInternalRequestPermission,
  matchAndFulfillCustodyRequest,
  notifyRequestRequester,
} from 'lib/internalRequests';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const requestId = Number(req.query.id);
  if (!requestId || Number.isNaN(requestId)) {
    return res.status(400).json({ error: 'معرف الطلب غير صالح' });
  }

  if (req.method === 'PATCH') {
    const perm = await checkInternalRequestPermission(req, 'اعتماد/تنفيذ');
    if (!perm.allowed) {
      return res.status(perm.status).json({ error: perm.error });
    }

    try {
      const existingRows = await prisma.$queryRawUnsafe<any[]>(
        'SELECT * FROM InternalRequest WHERE id = ? LIMIT 1',
        requestId
      );
      if (existingRows.length === 0) {
        return res.status(404).json({ error: 'الطلب غير موجود' });
      }
      const existing = existingRows[0];
      const { action, rejectionReason, employeeCashId } = req.body || {};

      if (action === 'review' || action === 'accept') {
        if (existing.status === 'تم التنفيذ' || existing.status === 'مرفوض') {
          return res.status(400).json({ error: 'لا يمكن تغيير حالة طلب منتهي' });
        }
        const now = new Date();
        await prisma.$executeRawUnsafe(
          `UPDATE InternalRequest
           SET status = 'قيد التنفيذ', reviewedBy = ?, reviewedAt = ?, updatedAt = ?
           WHERE id = ?`,
          perm.username || null,
          now,
          now,
          requestId
        );
        const updatedRows = await prisma.$queryRawUnsafe<any[]>(
          'SELECT * FROM InternalRequest WHERE id = ? LIMIT 1',
          requestId
        );
        if (updatedRows[0]) {
          await notifyRequestRequester({
            request: {
              ...updatedRows[0],
              requestedAmount: Number(updatedRows[0].requestedAmount || 0),
              fulfilledAmount:
                updatedRows[0].fulfilledAmount != null
                  ? Number(updatedRows[0].fulfilledAmount)
                  : null,
              currentBalanceAtRequest: null,
              minBalanceThreshold: null,
              reviewedAt: updatedRows[0].reviewedAt
                ? new Date(updatedRows[0].reviewedAt).toISOString()
                : null,
              fulfilledAt: null,
              createdAt: new Date(updatedRows[0].createdAt).toISOString(),
              updatedAt: new Date(updatedRows[0].updatedAt).toISOString(),
            },
            event: 'accepted',
            actorName: perm.username,
          });
        }
        await logAccountingActionFromRequest(req, {
          action: `قبول طلب داخلي - ${existing.requestNumber}`,
          actionType: 'accept_internal_request',
          actionStatus: 'success',
          actionAmount: Number(existing.requestedAmount || 0),
          actionNotes: `تم قبول الطلب (${existing.requestNumber}) وتحويله إلى قيد التنفيذ`,
        });
        return res.status(200).json({ message: 'تم قبول الطلب وتحويله إلى قيد التنفيذ' });
      }

      if (action === 'reject') {
        if (existing.status === 'تم التنفيذ') {
          return res.status(400).json({ error: 'لا يمكن رفض طلب تم تنفيذه بالفعل' });
        }
        const reason = typeof rejectionReason === 'string' ? rejectionReason.trim() : '';
        if (!reason) {
          return res.status(400).json({ error: 'يجب إدخال سبب الرفض' });
        }
        const now = new Date();
        await prisma.$executeRawUnsafe(
          `UPDATE InternalRequest
           SET status = 'مرفوض', rejectionReason = ?, reviewedBy = ?, reviewedAt = ?, updatedAt = ?
           WHERE id = ?`,
          reason,
          perm.username || null,
          now,
          now,
          requestId
        );
        const updatedRows = await prisma.$queryRawUnsafe<any[]>(
          'SELECT * FROM InternalRequest WHERE id = ? LIMIT 1',
          requestId
        );
        if (updatedRows[0]) {
          await notifyRequestRequester({
            request: {
              ...updatedRows[0],
              requestedAmount: Number(updatedRows[0].requestedAmount || 0),
              fulfilledAmount: null,
              currentBalanceAtRequest: null,
              minBalanceThreshold: null,
              reviewedAt: updatedRows[0].reviewedAt
                ? new Date(updatedRows[0].reviewedAt).toISOString()
                : null,
              fulfilledAt: null,
              createdAt: new Date(updatedRows[0].createdAt).toISOString(),
              updatedAt: new Date(updatedRows[0].updatedAt).toISOString(),
            },
            event: 'rejected',
            actorName: perm.username,
          });
        }
        await logAccountingActionFromRequest(req, {
          action: `رفض طلب داخلي - ${existing.requestNumber}`,
          actionType: 'reject_internal_request',
          actionStatus: 'success',
          actionAmount: Number(existing.requestedAmount || 0),
          actionNotes: `تم رفض الطلب (${existing.requestNumber}) - السبب: ${reason}`,
        });
        return res.status(200).json({ message: 'تم رفض الطلب بنجاح' });
      }

      if (action === 'fulfill') {
        const cashId = Number(employeeCashId);
        if (!cashId || Number.isNaN(cashId)) {
          return res.status(400).json({
            error: 'لا يمكن إتمام تنفيذ الطلب إلا بربطه بحركة تغذية فعلية في صفحة العهدة',
          });
        }
        const cashRecord = await prisma.employeeCash.findUnique({
          where: { id: cashId },
        });
        if (!cashRecord || Number(cashRecord.receivedAmount || 0) <= 0) {
          return res.status(404).json({ error: 'حركة تغذية العهدة المحددة غير موجودة' });
        }

        const result = await matchAndFulfillCustodyRequest({
          employeeCashId: cashRecord.id,
          feedAmount: Number(cashRecord.receivedAmount || 0),
          reviewedBy: perm.username || undefined,
          targetRequestId: requestId,
        });

        if (!result.matched) {
          return res.status(400).json({
            error: result.reason || 'تعذر ربط حركة التغذية بهذا الطلب',
          });
        }

        await logAccountingActionFromRequest(req, {
          action: `تنفيذ طلب داخلي - ${existing.requestNumber}`,
          actionType: 'fulfill_internal_request',
          actionStatus: 'success',
          actionAmount: Number(cashRecord.receivedAmount || 0),
          actionNotes: `تم ربط الطلب (${existing.requestNumber}) بحركة تغذية العهدة #${cashRecord.id}`,
        });

        return res.status(200).json({
          message: 'تم ربط الطلب وتنفيذه بنجاح',
          request: result.request,
        });
      }

      return res.status(400).json({ error: 'إجراء غير معروف' });
    } catch (error) {
      console.error('Error updating internal request:', error);
      return res.status(500).json({ error: 'فشل في تحديث حالة الطلب' });
    }
  }

  if (req.method === 'DELETE') {
    const perm = await checkInternalRequestPermission(req, 'حذف');
    if (!perm.allowed) {
      return res.status(perm.status).json({ error: perm.error });
    }

    try {
      const existingRows = await prisma.$queryRawUnsafe<any[]>(
        'SELECT id, requestNumber, requestedAmount FROM InternalRequest WHERE id = ? LIMIT 1',
        requestId
      );
      if (existingRows.length === 0) {
        return res.status(404).json({ error: 'الطلب غير موجود' });
      }
      await prisma.$executeRawUnsafe('DELETE FROM InternalRequest WHERE id = ?', requestId);
      await logAccountingActionFromRequest(req, {
        action: `حذف طلب داخلي - ${existingRows[0].requestNumber}`,
        actionType: 'delete_internal_request',
        actionStatus: 'success',
        actionAmount: Number(existingRows[0].requestedAmount || 0),
        actionNotes: `تم حذف الطلب الداخلي (${existingRows[0].requestNumber})`,
      });
      return res.status(200).json({ message: 'تم حذف الطلب بنجاح' });
    } catch (error) {
      console.error('Error deleting internal request:', error);
      return res.status(500).json({ error: 'فشل في حذف الطلب' });
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
