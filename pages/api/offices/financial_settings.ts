import type { NextApiRequest, NextApiResponse } from 'next';
import { jwtDecode } from 'jwt-decode';
import prisma from '../../../lib/prisma';
import {
  normalizeOfficeFeeSettings,
  resolveOfficeStages,
  validateOfficeFeeSettings,
} from '../../../lib/officeFeeSettings';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method === 'GET') {
    const officeId = req.query.officeId ? Number(req.query.officeId) : null;
    const officeName = typeof req.query.officeName === 'string' ? req.query.officeName.trim() : '';

    if ((!officeId || isNaN(officeId)) && !officeName) {
      return res.status(400).json({ error: 'officeId or officeName is required' });
    }

    try {
      const office = officeId && !isNaN(officeId)
        ? await prisma.offices.findUnique({
            where: { id: officeId },
            include: { customTimeline: true },
          })
        : await prisma.offices.findFirst({
            where: { office: officeName },
            include: { customTimeline: true },
          });

      if (!office) {
        return res.status(404).json({ error: 'المكتب غير موجود' });
      }

      // Read feeSettings directly via raw query so it works even before prisma generate refresh
      let rawFeeSettings: any = (office as any).feeSettings ?? null;
      if (rawFeeSettings == null) {
        try {
          const rawRows: any[] = await (prisma as any).$queryRawUnsafe(
            'SELECT feeSettings FROM offices WHERE id = ? LIMIT 1',
            office.id
          );
          if (rawRows?.[0]?.feeSettings != null) {
            rawFeeSettings =
              typeof rawRows[0].feeSettings === 'string'
                ? JSON.parse(rawRows[0].feeSettings)
                : rawRows[0].feeSettings;
          }
        } catch (rawErr) {
          console.warn('Raw feeSettings read warning:', rawErr);
        }
      }

      const feeSettings = normalizeOfficeFeeSettings(rawFeeSettings);
      const stages = resolveOfficeStages(
        office.customTimeline?.isActive ? office.customTimeline.stages : null
      );

      let history: any[] = [];
      try {
        const histRows: any[] = await (prisma as any).$queryRawUnsafe(
          'SELECT id, officeId, feeSettings, effectiveFrom, effectiveTo, changedBy, createdAt FROM OfficeFeeAgreementHistory WHERE officeId = ? ORDER BY effectiveFrom DESC, id DESC',
          office.id
        );

        // Fetch orders belonging to this office strictly by arrivallist.DateOfApplication (تاريخ العقد)
        // Orders without a contract date (DateOfApplication) are NOT matched to any agreement period
        let officeOrders: any[] = [];
        try {
          officeOrders = await (prisma as any).$queryRawUnsafe(
            `SELECT
              o.id,
              o.ClientName,
              o.workerFeeCategory,
              h.Name AS maidName,
              c.fullname AS clientFullname,
              a.InternalmusanedContract AS contractNumber,
              a.DateOfApplication AS contractDate
            FROM neworder o
            INNER JOIN homemaid h ON h.id = o.HomemaidId
            INNER JOIN arrivallist a ON a.OrderId = o.id AND a.DateOfApplication IS NOT NULL
            LEFT JOIN Client c ON c.id = o.clientID
            WHERE h.officeName = ?
            ORDER BY a.DateOfApplication DESC, o.id DESC`,
            office.office || ''
          );
        } catch (ordErr) {
          console.warn('Office orders lookup warning:', ordErr);
        }

        const toYmd = (d: any) => {
          const dt = new Date(d);
          if (isNaN(dt.getTime())) return '';
          return new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Riyadh',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
          }).format(dt);
        };

        history = histRows.map((h) => {
          const fromYmd = String(h.effectiveFrom instanceof Date ? h.effectiveFrom.toISOString() : h.effectiveFrom).slice(0, 10);
          const toYmdVal = h.effectiveTo
            ? String(h.effectiveTo instanceof Date ? h.effectiveTo.toISOString() : h.effectiveTo).slice(0, 10)
            : null;
          const isActiveHist = !h.effectiveTo;
          const matchedOrders = officeOrders
            .filter((o) => {
              if (!o.contractDate) return false;
              const oYmd = toYmd(o.contractDate);
              if (!oYmd) return false;
              return oYmd >= fromYmd && (isActiveHist || (toYmdVal !== null && oYmd < toYmdVal));
            })
            .map((o) => ({
              id: Number(o.id),
              contractNumber: o.contractNumber || '',
              clientName: o.clientFullname || o.ClientName || 'غير محدد',
              maidName: o.maidName || 'غير محدد',
              workerFeeCategory: o.workerFeeCategory || null,
              createdAt: o.contractDate,
              hasContractDate: true,
            }));

          return {
            id: Number(h.id),
            officeId: Number(h.officeId),
            feeSettings: normalizeOfficeFeeSettings(
              typeof h.feeSettings === 'string' ? JSON.parse(h.feeSettings) : h.feeSettings
            ),
            effectiveFrom: h.effectiveFrom,
            effectiveTo: h.effectiveTo || null,
            changedBy: h.changedBy || 'غير محدد',
            createdAt: h.createdAt,
            ordersCount: matchedOrders.length,
            orders: matchedOrders,
          };
        });
      } catch (histErr) {
        console.warn('OfficeFeeAgreementHistory read warning:', histErr);
      }

      return res.status(200).json({
        officeId: office.id,
        officeName: office.office,
        commission: office.commission != null ? Number(office.commission) : 0,
        feeSettings,
        stages,
        history,
      });
    } catch (error: any) {
      console.error('Error fetching office financial settings:', error);
      return res.status(500).json({ error: 'حدث خطأ أثناء جلب الإعدادات المالية' });
    }
  }

  if (req.method === 'POST' || req.method === 'PUT') {
    const { officeId, commission, feeSettings } = req.body || {};

    if (!officeId || isNaN(Number(officeId))) {
      return res.status(400).json({ error: 'officeId is required' });
    }

    try {
      const dataToUpdate: any = {};

      if (commission !== undefined) {
        const commNum = commission === '' || commission === null ? 0 : Number(commission);
        if (isNaN(commNum) || commNum < 0) {
          return res.status(400).json({ error: 'قيمة العمولة غير صالحة' });
        }
        dataToUpdate.commission = commNum;
      }

      if (feeSettings !== undefined) {
        const normalized = normalizeOfficeFeeSettings(feeSettings);
        const validationError = validateOfficeFeeSettings(normalized);
        if (validationError) {
          return res.status(400).json({ error: validationError });
        }
        dataToUpdate.feeSettings = normalized;
      }

      const updatedOffice = await prisma.offices.update({
        where: { id: Number(officeId) },
        data: dataToUpdate,
      });

      // Ensure feeSettings JSON column is persisted even if generated Prisma client is stale
      let history: any[] = [];
      if (dataToUpdate.feeSettings !== undefined) {
        const jsonStr = JSON.stringify(dataToUpdate.feeSettings);
        await (prisma as any).$executeRawUnsafe(
          'UPDATE offices SET feeSettings = ? WHERE id = ?',
          jsonStr,
          Number(officeId)
        );

        // Identify editor name from Authorization Bearer token or cookies (exact same pattern as /api/auth/me)
        let changedBy = 'النظام';
        try {
          let rawToken = '';
          const authHeader = req.headers.authorization;
          if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
            rawToken = authHeader.substring(7).trim();
          }
          if (!rawToken && req.headers.cookie) {
            const parsedCookies: Record<string, string> = {};
            req.headers.cookie.split(';').forEach((part) => {
              const idx = part.indexOf('=');
              if (idx > -1) {
                const k = part.slice(0, idx).trim();
                const v = part.slice(idx + 1).trim();
                parsedCookies[k] = decodeURIComponent(v);
              }
            });
            rawToken = parsedCookies.authToken || parsedCookies.token || '';
          }
          if (rawToken) {
            const decoded: any = jwtDecode(rawToken);
            const uid = Number(decoded?.id || decoded?.userId);
            if (!isNaN(uid) && uid > 0) {
              const u = await prisma.user.findUnique({
                where: { id: uid },
                select: { username: true },
              });
              if (u?.username) changedBy = u.username;
            }
            if (changedBy === 'النظام') {
              const directName = decoded?.username || decoded?.name || decoded?.fullName || '';
              if (directName) changedBy = String(directName).trim();
            }
          }
        } catch (authErr) {
          console.warn('Could not resolve editor name:', authErr);
        }

        // Archive previous active agreement and insert new active version
        try {
          await (prisma as any).$executeRawUnsafe(
            'UPDATE OfficeFeeAgreementHistory SET effectiveTo = NOW(3) WHERE officeId = ? AND effectiveTo IS NULL',
            Number(officeId)
          );
          await (prisma as any).$executeRawUnsafe(
            'INSERT INTO OfficeFeeAgreementHistory (officeId, feeSettings, effectiveFrom, effectiveTo, changedBy, createdAt) VALUES (?, ?, NOW(3), NULL, ?, NOW(3))',
            Number(officeId),
            jsonStr,
            changedBy
          );
          const histRows: any[] = await (prisma as any).$queryRawUnsafe(
            'SELECT id, officeId, feeSettings, effectiveFrom, effectiveTo, changedBy, createdAt FROM OfficeFeeAgreementHistory WHERE officeId = ? ORDER BY effectiveFrom DESC, id DESC',
            Number(officeId)
          );
          history = histRows.map((h) => ({
            id: Number(h.id),
            officeId: Number(h.officeId),
            feeSettings: normalizeOfficeFeeSettings(
              typeof h.feeSettings === 'string' ? JSON.parse(h.feeSettings) : h.feeSettings
            ),
            effectiveFrom: h.effectiveFrom,
            effectiveTo: h.effectiveTo || null,
            changedBy: h.changedBy || 'غير محدد',
            createdAt: h.createdAt,
          }));
        } catch (histSaveErr) {
          console.warn('OfficeFeeAgreementHistory save warning:', histSaveErr);
        }
      }

      return res.status(200).json({
        message: 'تم تحديث الإعدادات المالية بنجاح',
        office: updatedOffice,
        feeSettings: dataToUpdate.feeSettings !== undefined
          ? normalizeOfficeFeeSettings(dataToUpdate.feeSettings)
          : normalizeOfficeFeeSettings((updatedOffice as any).feeSettings),
        ...(history.length > 0 ? { history } : {}),
      });
    } catch (error: any) {
      console.error('Error updating financial settings:', error);
      return res.status(500).json({ error: 'حدث خطأ داخلي في السيرفر' });
    }
  }

  res.setHeader('Allow', ['GET', 'POST', 'PUT']);
  return res.status(405).end(`Method ${req.method} Not Allowed`);
}
