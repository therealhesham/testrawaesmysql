import type { NextApiRequest, NextApiResponse } from 'next';
import { checkAccountingPermission } from 'lib/accountingPermissions';
import { logAccountingActionFromRequest } from 'lib/accountingLogger';
import {
  CUSTODY_LOW_ALERTED_KEY,
  CUSTODY_MIN_BALANCE_KEY,
  checkAndNotifyCustodyLowBalance,
  getCustodyMonitorStatus,
  setSystemSetting,
} from 'lib/custodyBalanceMonitor';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method === 'GET') {
    const perm = await checkAccountingPermission(req, 'تعديل');
    const viewPerm = perm.allowed ? perm : await checkAccountingPermission(req, 'عرض');
    if (!viewPerm.allowed) {
      return res.status(viewPerm.status).json({ error: viewPerm.error });
    }

    try {
      const status = await getCustodyMonitorStatus();
      return res.status(200).json(status);
    } catch (error) {
      console.error('Error fetching custody settings:', error);
      return res.status(500).json({ error: 'فشل في جلب إعدادات العهدة' });
    }
  }

  if (req.method === 'PUT' || req.method === 'POST') {
    const perm = await checkAccountingPermission(req, 'تعديل');
    if (!perm.allowed) {
      return res.status(perm.status).json({ error: perm.error });
    }

    const rawValue = req.body?.minBalance;
    const isCleared = rawValue === '' || rawValue === null || rawValue === undefined;
    const numericMin = isCleared ? null : Number(rawValue);

    if (numericMin !== null && (Number.isNaN(numericMin) || numericMin < 0)) {
      return res.status(400).json({ error: 'الحد الأدنى للرصيد يجب أن يكون رقماً موجباً أو صفراً' });
    }

    try {
      await setSystemSetting(
        CUSTODY_MIN_BALANCE_KEY,
        numericMin === null ? '' : String(numericMin)
      );
      await setSystemSetting(CUSTODY_LOW_ALERTED_KEY, '0');

      const monitorResult = await checkAndNotifyCustodyLowBalance();

      await logAccountingActionFromRequest(req, {
        action:
          numericMin === null
            ? 'إيقاف مراقب الحد الأدنى لرصيد العهدة'
            : `تحديث الحد الأدنى لرصيد العهدة إلى ${numericMin} ر.س`,
        actionType: 'update_custody_threshold',
        actionStatus: 'success',
        actionAmount: numericMin ?? undefined,
        actionNotes:
          numericMin === null
            ? 'تم تعطيل مراقبة الحد الأدنى لرصيد العهدة'
            : `الحد الأدنى الجديد: ${numericMin} ر.س - الرصيد الحالي: ${monitorResult.currentBalance} ر.س`,
      });

      return res.status(200).json({
        message: 'تم حفظ إعدادات مراقب رصيد العهدة بنجاح',
        minBalance: numericMin,
        currentBalance: monitorResult.currentBalance,
        triggered: monitorResult.triggered,
        notifiedCount: monitorResult.notifiedCount || 0,
      });
    } catch (error) {
      console.error('Error saving custody settings:', error);
      return res.status(500).json({ error: 'فشل في حفظ إعدادات العهدة' });
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
