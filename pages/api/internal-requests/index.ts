import type { NextApiRequest, NextApiResponse } from 'next';
import prisma from 'lib/prisma';
import { checkAccountingPermission } from 'lib/accountingPermissions';
import { logAccountingActionFromRequest } from 'lib/accountingLogger';
import { getCustodyMonitorStatus } from 'lib/custodyBalanceMonitor';
import {
  checkInternalRequestPermission,
  createManualInternalRequest,
  listInternalRequests,
  listOpenCustodyFeedRequests,
  notifyRequestApprovers,
} from 'lib/internalRequests';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method === 'GET') {
    if (req.query.openCustodyOnly === 'true') {
      const reqPerm = await checkInternalRequestPermission(req, 'عرض');
      const accPerm = reqPerm.allowed
        ? reqPerm
        : await checkAccountingPermission(req, 'تغذية العهدة');
      const accViewPerm = accPerm.allowed
        ? accPerm
        : await checkAccountingPermission(req, 'عرض');
      if (!accViewPerm.allowed) {
        return res.status(accViewPerm.status).json({ error: accViewPerm.error });
      }
      try {
        const requests = await listOpenCustodyFeedRequests();
        return res.status(200).json({ requests });
      } catch (error) {
        console.error('Error fetching open custody requests:', error);
        return res.status(500).json({ error: 'فشل في جلب طلبات التغذية المفتوحة' });
      }
    }

    const perm = await checkInternalRequestPermission(req, 'عرض');
    if (!perm.allowed) {
      return res.status(perm.status).json({ error: perm.error });
    }

    try {
      const [allRequests, filteredRequests, custodyStatus] = await Promise.all([
        listInternalRequests(),
        listInternalRequests({
          status: typeof req.query.status === 'string' ? req.query.status : 'all',
          requestType: typeof req.query.requestType === 'string' ? req.query.requestType : 'all',
          search: typeof req.query.search === 'string' ? req.query.search : '',
        }),
        getCustodyMonitorStatus(),
      ]);

      const summary = {
        total: allRequests.length,
        newCount: allRequests.filter((r) => r.status === 'جديد').length,
        underReviewCount: allRequests.filter(
          (r) => r.status === 'قيد التنفيذ' || r.status === 'تحت المراجعة'
        ).length,
        fulfilledCount: allRequests.filter((r) => r.status === 'تم التنفيذ').length,
        rejectedCount: allRequests.filter((r) => r.status === 'مرفوض').length,
      };

      return res.status(200).json({
        requests: filteredRequests,
        summary,
        custodyStatus,
      });
    } catch (error) {
      console.error('Error fetching internal requests:', error);
      return res.status(500).json({ error: 'فشل في جلب الطلبات الداخلية' });
    }
  }

  if (req.method === 'POST') {
    const perm = await checkInternalRequestPermission(req, 'إنشاء');
    if (!perm.allowed) {
      return res.status(perm.status).json({ error: perm.error });
    }

    try {
      const { requestType = 'custody_feed', title, expenseCard, requestedAmount, notes } = req.body || {};
      const amountNum = Number(requestedAmount);
      if (!requestedAmount || Number.isNaN(amountNum) || amountNum <= 0) {
        return res.status(400).json({ error: 'المبلغ المطلوب يجب أن يكون أكبر من صفر' });
      }

      const custodyStatus = await getCustodyMonitorStatus();
      const autoTitle =
        requestType === 'custody_feed'
          ? `طلب تغذية عهدة (${amountNum.toLocaleString('en-US', {
              minimumFractionDigits: 0,
              maximumFractionDigits: 2,
            })} ر.س)`
          : String(requestType);
      const resolvedTitle =
        typeof title === 'string' && title.trim() ? title.trim() : autoTitle;

      const created = await createManualInternalRequest({
        requestType: String(requestType || 'custody_feed'),
        title: resolvedTitle,
        expenseCard: typeof expenseCard === 'string' ? expenseCard.trim() : null,
        requestedAmount: amountNum,
        notes: typeof notes === 'string' ? notes : '',
        requestedBy: perm.username || 'مستخدم',
        currentBalanceAtRequest: custodyStatus.currentBalance,
        minBalanceThreshold: custodyStatus.minBalance,
      });

      await notifyRequestApprovers(created, perm.username);

      await logAccountingActionFromRequest(req, {
        action: `إنشاء طلب داخلي - ${created.requestNumber} (${created.title})`,
        actionType: 'create_internal_request',
        actionStatus: 'success',
        actionAmount: amountNum,
        actionNotes: `نوع الطلب: ${created.requestType === 'custody_feed' ? 'تغذية عهدة' : created.requestType} - البطاقة: ${created.expenseCard || 'غير محدد'}${created.notes ? ` - البيان: ${created.notes}` : ''}`,
      });

      return res.status(201).json({
        message: 'تم إنشاء الطلب بنجاح',
        request: created,
      });
    } catch (error) {
      console.error('Error creating internal request:', error);
      return res.status(500).json({ error: 'فشل في إنشاء الطلب الداخلي' });
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
