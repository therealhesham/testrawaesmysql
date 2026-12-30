import prisma from 'lib/prisma';
import {
  normalizeOfficeFeeSettings,
  calculateMilestoneUsdAmount,
  convertUsdToSar,
  resolveCategoryTotalFee,
  WORKER_FEE_CATEGORIES,
  WorkerFeeCategoryKey,
} from 'lib/officeFeeSettings';
import { recalculateOfficeBalances } from 'lib/foreignOfficesBalance';
import { notifyAccountingReviewers } from 'lib/daftraJournalHelper';

function toRiyadhDateStr(d: Date | string): string {
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Riyadh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(dt);
}

/**
 * Checks if a completed stage on an order triggers any external office fee milestone(s).
 * Applies to female workers (`female_named` / `female_unnamed`).
 * Automatically inserts a `credit` record into `foreignOfficeFinancial` (appearing immediately
 * in `/admin/foreign_offices_financial` and pending Daftra posting in `/admin/accounting-review`).
 * Duplicate-safe per (orderId, milestoneId).
 */
export async function triggerOfficeFeeAccrualForStage(
  orderId: number,
  stageField: string,
  userId?: number | null
): Promise<{ createdCount: number; createdIds: number[] }> {
  const createdIds: number[] = [];
  if (!orderId || !stageField) return { createdCount: 0, createdIds };

  try {
    const order: any = await prisma.neworder.findUnique({
      where: { id: Number(orderId) },
      include: {
        client: { select: { id: true, fullname: true } },
        HomeMaid: {
          select: {
            id: true,
            Name: true,
            Passportnumber: true,
            gender: true,
            Religion: true,
            officeName: true,
            office: { select: { id: true, office: true } },
          },
        },
        visa: { select: { gender: true } },
        arrivals: {
          select: {
            InternalmusanedContract: true,
            DateOfApplication: true,
          },
          take: 1,
        },
      },
    });

    if (!order || !order.HomeMaid) return { createdCount: 0, createdIds };

    // Resolve gender (supports both female and male cycles)
    const rawGender = String(order.HomeMaid.gender || order.visa?.gender || '').trim().toLowerCase();
    const isMale =
      rawGender === 'male' ||
      rawGender === 'm' ||
      rawGender.includes('ذكر') ||
      rawGender.includes('رجالي');

    // Resolve office
    let officeId: number | null = order.HomeMaid.office?.id || null;
    let officeName: string = order.HomeMaid.office?.office || order.HomeMaid.officeName || '';
    if (!officeId && officeName) {
      const foundOffice = await prisma.offices.findFirst({
        where: { office: officeName },
        select: { id: true, office: true },
      });
      if (foundOffice) {
        officeId = foundOffice.id;
        officeName = foundOffice.office || officeName;
      }
    }
    if (!officeId) return { createdCount: 0, createdIds };

    // Read isNamedWorker / workerFeeCategory / officeFeeSnapshot via raw query so it works even before prisma generate refresh
    let isNamedWorker = false;
    let workerFeeCategory: string | null = null;
    let orderSnapshotRaw: any = null;
    try {
      const orderMetaRows: any[] = await (prisma as any).$queryRawUnsafe(
        'SELECT isNamedWorker, workerFeeCategory, officeFeeSnapshot FROM neworder WHERE id = ? LIMIT 1',
        Number(orderId)
      );
      if (orderMetaRows?.[0]) {
        isNamedWorker = Boolean(orderMetaRows[0].isNamedWorker);
        workerFeeCategory = orderMetaRows[0].workerFeeCategory || null;
        orderSnapshotRaw = orderMetaRows[0].officeFeeSnapshot ?? null;
      }
    } catch {}

    const isMaleCategory = (cat: string | null | undefined) =>
      cat === 'male_named' || cat === 'male_unnamed' || cat === 'male_agency';

    const effectiveCategory: WorkerFeeCategoryKey = isMale
      ? isMaleCategory(workerFeeCategory)
        ? (workerFeeCategory as WorkerFeeCategoryKey)
        : isNamedWorker
          ? 'male_named'
          : 'male_agency'
      : workerFeeCategory === 'female_named' || workerFeeCategory === 'female_unnamed'
        ? workerFeeCategory
        : isNamedWorker
          ? 'female_named'
          : 'female_unnamed';

    const isDebitToOffice = isMaleCategory(effectiveCategory); // Male fees are owed TO US (debit); female fees are owed TO OFFICE (credit)

    // Strictly match the agreement active on contractDate (arrivallist.DateOfApplication).
    // Never fall back to order creation date (createdAt).
    const rawContractDate = order.arrivals?.[0]?.DateOfApplication;
    if (!rawContractDate) {
      console.warn(`Skipping office fee accrual for order #${orderId}: missing contractDate (DateOfApplication)`);
      return { createdCount: 0, createdIds };
    }

    const contractDt = new Date(rawContractDate);
    if (isNaN(contractDt.getTime())) {
      return { createdCount: 0, createdIds };
    }
    const contractDateYmd = toRiyadhDateStr(contractDt);

    let rawSettings: any = null;
    try {
      // Compare strictly by calendar date (YYYY-MM-DD) so same-day agreements match regardless of time-of-day
      const histMatch: any[] = await (prisma as any).$queryRawUnsafe(
        `SELECT feeSettings FROM OfficeFeeAgreementHistory
         WHERE officeId = ?
           AND DATE(effectiveFrom) <= ?
           AND (effectiveTo IS NULL OR DATE(effectiveTo) > ?)
         ORDER BY effectiveFrom DESC, id DESC
         LIMIT 1`,
        officeId,
        contractDateYmd,
        contractDateYmd
      );
      if (histMatch?.[0]?.feeSettings != null) {
        rawSettings = histMatch[0].feeSettings;
      }
    } catch (histErr) {
      console.warn('Agreement history lookup warning:', histErr);
    }

    if (!rawSettings) {
      console.warn(`No office fee agreement found for officeId=${officeId} on contractDate=${contractDateYmd}`);
      return { createdCount: 0, createdIds };
    }
    if (!rawSettings) return { createdCount: 0, createdIds };

    const parsedSettings =
      typeof rawSettings === 'string' ? JSON.parse(rawSettings) : rawSettings;
    const feeSettings = normalizeOfficeFeeSettings(parsedSettings);
    const catSetting = feeSettings.categories[effectiveCategory];
    const workerReligion = order.HomeMaid.Religion || order.Religion || null;
    const { totalFee: resolvedTotalFee, religionLabel } = resolveCategoryTotalFee(
      catSetting,
      workerReligion,
      isDebitToOffice ? 'male' : 'female'
    );
    if (!catSetting || !catSetting.enabled || resolvedTotalFee <= 0) {
      return { createdCount: 0, createdIds };
    }

    const matchingMilestones = catSetting.milestones.filter(
      (m) => m.stageField === stageField && Number(m.percentage) > 0
    );
    if (matchingMilestones.length === 0) return { createdCount: 0, createdIds };

    const baseCategoryLabel =
      WORKER_FEE_CATEGORIES.find((c) => c.key === effectiveCategory)?.label || effectiveCategory;
    const categoryLabel = religionLabel
      ? `${baseCategoryLabel} - ${religionLabel}`
      : baseCategoryLabel;
    const clientName = order.client?.fullname || order.ClientName || '';
    const contractNumber = order.arrivals?.[0]?.InternalmusanedContract?.trim() || `#${orderId}`;
    const contractDate = order.arrivals?.[0]?.DateOfApplication
      ? new Date(order.arrivals[0].DateOfApplication)
      : order.createdAt
        ? new Date(order.createdAt)
        : new Date();
    const maidName = order.HomeMaid.Name || '';
    const maidPassport = order.HomeMaid.Passportnumber || '';

    for (const ms of matchingMilestones) {
      // Duplicate protection per (orderId, milestoneId OR stageField) so a stage never duplicates across agreement changes
      const existingRows: any[] = await (prisma as any).$queryRawUnsafe(
        'SELECT id FROM foreignOfficeFinancial WHERE orderId = ? AND (milestoneId = ? OR stageField = ?) LIMIT 1',
        Number(orderId),
        String(ms.id),
        String(stageField)
      );
      if (existingRows?.length > 0) continue;

      const usdAmount = calculateMilestoneUsdAmount(resolvedTotalFee, ms.percentage);
      if (usdAmount <= 0) continue;
      const sarAmount = convertUsdToSar(usdAmount);

      const description = `رسوم مكتب خارجي (${categoryLabel}) - ${ms.percentage}% عند ${ms.stageLabel}`;
      const debitAmount = isDebitToOffice ? usdAmount : 0;
      const creditAmount = isDebitToOffice ? 0 : usdAmount;

      await (prisma as any).$executeRawUnsafe(
        `INSERT INTO foreignOfficeFinancial
          (date, clientName, contractNumber, maidName, maidPassport, contractDate, payment, description, credit, debit, balance, officeId, orderId, milestoneId, stageField, isJournalPosted, createdAt, updatedAt)
         VALUES
          (NOW(3), ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 0, NOW(3), NOW(3))`,
        clientName || null,
        contractNumber || null,
        maidName || null,
        maidPassport || null,
        contractDate,
        `${ms.percentage}% - ${ms.stageLabel}`,
        description,
        creditAmount,
        debitAmount,
        officeId,
        Number(orderId),
        String(ms.id),
        String(stageField)
      );

      const lastInserted: any[] = await (prisma as any).$queryRawUnsafe(
        'SELECT LAST_INSERT_ID() AS id'
      );
      const insertedId = Number(lastInserted?.[0]?.id || 0);
      if (insertedId > 0) createdIds.push(insertedId);

      // Log to AccountSystemLogs
      try {
        await (prisma as any).accountSystemLogs.create({
          data: {
            action: `إثبات استحقاق رسوم مكتب خارجي تلقائياً - ${officeName} (${ms.percentage}% عند ${ms.stageLabel})`,
            actionType: 'foreign_office_fee_accrual',
            actionStatus: 'success',
            actionAmount: sarAmount,
            actionClientId: order.client?.id || null,
            actionUserId: userId ? Number(userId) : null,
            actionNotes: `طلب #${orderId} - عقد ${contractNumber} - العاملة: ${maidName} - الفئة: ${categoryLabel} - المبلغ: $${usdAmount} (${sarAmount} ر.س)`,
          },
        });
      } catch (logErr) {
        console.warn('AccountSystemLogs warning in officeFeeAccrual:', logErr);
      }

      // Notify accountants & admins (in-app notification + email) for Daftra review & posting
      try {
        const directionLabel = isDebitToOffice ? 'مستحق لنا على المكتب (مدين)' : 'مستحق للمكتب الخارجي (دائن)';
        const plainMsg = `تم تسجيل استحقاق رسوم مكتب خارجي جديدة (${categoryLabel} — ${directionLabel}) بقيمة $${usdAmount} (${sarAmount.toLocaleString('en-US', { maximumFractionDigits: 2 })} ر.س) للطلب #${orderId} (${contractNumber}) — ${officeName} عند ${ms.stageLabel} (${ms.percentage}%)، وهي بانتظار المراجعة والترحيل إلى دفترة.`;
        const messageHtml = `
          <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-right: 4px solid #1A4D4F; border-radius: 8px; padding: 14px 16px; line-height: 1.9; font-size: 14px; color: #1e293b;">
            <div style="margin-bottom: 6px;">
              تم تسجيل استحقاق <strong>رسوم مكتب خارجي جديدة (${directionLabel})</strong> تلقائياً للطلب <strong dir="ltr" style="color: #1A4D4F;">#${orderId}</strong> (<strong dir="ltr">${contractNumber}</strong>)
            </div>
            <div style="margin-bottom: 6px;">
              المبلغ: <strong dir="ltr" style="color: #1A4D4F;">$${usdAmount.toLocaleString('en-US', { maximumFractionDigits: 2 })}</strong> (<strong>${sarAmount.toLocaleString('en-US', { maximumFractionDigits: 2 })} ر.س</strong>) — <strong>${ms.percentage}% عند ${ms.stageLabel}</strong>
            </div>
            <div style="border-top: 1px dashed #cbd5e1; margin: 10px 0;"></div>
            <div>
              يرجى مراجعة القيد وترحيله إلى دفترة من تبويب <strong>رسوم المكاتب الخارجية</strong> في صفحة المراجعة المحاسبية.
            </div>
          </div>
        `;
        await notifyAccountingReviewers({
          title: isDebitToOffice
            ? 'قيد وكالة رجالية / رسوم لنا على مكتب خارجي بانتظار الترحيل'
            : 'قيد رسوم مكتب خارجي جديد بانتظار الترحيل',
          subject: `تنبيه محاسبي: رسوم مكتب خارجي (${categoryLabel}) للطلب #${orderId} (عقد ${contractNumber})`,
          message: plainMsg,
          messageHtml,
          accentColor: '#1A4D4F',
          rows: [
            { label: 'رقم السجل', value: `#${insertedId}` },
            { label: 'رقم الطلب / العقد', value: `#${orderId} • ${contractNumber}` },
            { label: 'العميل', value: clientName || 'غير محدد' },
            { label: 'العامل / العاملة', value: maidName || 'غير محدد' },
            { label: 'المكتب الخارجي', value: officeName || 'غير محدد' },
            { label: 'الفئة', value: categoryLabel },
            { label: 'طبيعة القيد', value: directionLabel },
            { label: 'الدفعة / المرحلة', value: `${ms.percentage}% عند ${ms.stageLabel}` },
            { label: 'تاريخ العقد', value: contractDateYmd },
            { label: 'المبلغ ($)', value: `$${usdAmount.toLocaleString('en-US', { maximumFractionDigits: 2 })}` },
            { label: 'المبلغ (ر.س)', value: `${sarAmount.toLocaleString('en-US', { maximumFractionDigits: 2 })} ر.س` },
          ],
        });
      } catch (notifErr) {
        console.warn('notifyAccountingReviewers warning in officeFeeAccrual:', notifErr);
      }
    }

    if (createdIds.length > 0) {
      try {
        await recalculateOfficeBalances(officeId);
      } catch (balErr) {
        console.warn('recalculateOfficeBalances warning:', balErr);
      }
    }

    return { createdCount: createdIds.length, createdIds };
  } catch (error) {
    console.error('Error in triggerOfficeFeeAccrualForStage:', error);
    return { createdCount: 0, createdIds };
  }
}

/**
 * Reconciles existing external office fee records when an order's contractDate (DateOfApplication) changes.
 * - Unposted records (isJournalPosted = 0): automatically updated in place to match the agreement active on newDate (zero duplicates).
 * - Posted records (isJournalPosted = 1): left untouched and flagged for manual accounting review.
 * - Always notifies accountants & admins via notifyAccountingReviewers and logs to AccountSystemLogs.
 */
export async function reconcileOfficeFeesOnContractDateChange(params: {
  orderId: number;
  oldDate: Date | string | null;
  newDate: Date | string;
  changedBy?: string;
  userId?: number | null;
}): Promise<{ updatedCount: number; postedCount: number }> {
  const { orderId, oldDate, newDate, changedBy = 'النظام', userId } = params;
  if (!orderId || !newDate) return { updatedCount: 0, postedCount: 0 };

  try {
    const existingFees: any[] = await (prisma as any).$queryRawUnsafe(
      `SELECT id, officeId, credit, debit, stageField, milestoneId, description, isJournalPosted, daftraJournalId, contractNumber, clientName
       FROM foreignOfficeFinancial
       WHERE orderId = ?
       ORDER BY id ASC`,
      Number(orderId)
    );

    if (!existingFees || existingFees.length === 0) {
      return { updatedCount: 0, postedCount: 0 };
    }

    const newDt = new Date(newDate);
    if (isNaN(newDt.getTime())) return { updatedCount: 0, postedCount: 0 };

    const oldDateStr = oldDate ? toRiyadhDateStr(oldDate) : 'فارغ';
    const newDateStr = toRiyadhDateStr(newDt);

    const order: any = await prisma.neworder.findUnique({
      where: { id: Number(orderId) },
      include: {
        client: { select: { id: true, fullname: true } },
        HomeMaid: {
          select: {
            Name: true,
            Religion: true,
            officeName: true,
            office: { select: { id: true, office: true } },
          },
        },
        arrivals: { select: { InternalmusanedContract: true }, take: 1 },
      },
    });

    const contractNumber =
      order?.arrivals?.[0]?.InternalmusanedContract?.trim() ||
      existingFees[0]?.contractNumber ||
      `#${orderId}`;
    const clientName =
      order?.client?.fullname || order?.ClientName || existingFees[0]?.clientName || 'غير محدد';
    const officeId = Number(existingFees[0].officeId);
    const officeName = order?.HomeMaid?.office?.office || order?.HomeMaid?.officeName || '';

    // Determine category (all 5 female & male categories)
    let isNamedWorker = false;
    let workerFeeCategory: string | null = null;
    try {
      const metaRows: any[] = await (prisma as any).$queryRawUnsafe(
        'SELECT isNamedWorker, workerFeeCategory FROM neworder WHERE id = ? LIMIT 1',
        Number(orderId)
      );
      if (metaRows?.[0]) {
        isNamedWorker = Boolean(metaRows[0].isNamedWorker);
        workerFeeCategory = metaRows[0].workerFeeCategory || null;
      }
    } catch {}

    const validCategories = ['female_named', 'female_unnamed', 'male_named', 'male_unnamed', 'male_agency'];
    const effectiveCategory =
      workerFeeCategory && validCategories.includes(workerFeeCategory)
        ? workerFeeCategory
        : isNamedWorker
          ? 'female_named'
          : 'female_unnamed';
    const isDebitFee =
      effectiveCategory === 'male_named' ||
      effectiveCategory === 'male_unnamed' ||
      effectiveCategory === 'male_agency';
    const categoryLabel =
      WORKER_FEE_CATEGORIES.find((c) => c.key === effectiveCategory)?.label || effectiveCategory;

    // Fetch agreement active on the NEW contractDate (by calendar day YYYY-MM-DD)
    const newDateYmd = toRiyadhDateStr(newDt);
    let newAgreementSettings: any = null;
    try {
      const histMatch: any[] = await (prisma as any).$queryRawUnsafe(
        `SELECT feeSettings FROM OfficeFeeAgreementHistory
         WHERE officeId = ?
           AND DATE(effectiveFrom) <= ?
           AND (effectiveTo IS NULL OR DATE(effectiveTo) > ?)
         ORDER BY effectiveFrom DESC, id DESC
         LIMIT 1`,
        officeId,
        newDateYmd,
        newDateYmd
      );
      if (histMatch?.[0]?.feeSettings != null) {
        const raw = histMatch[0].feeSettings;
        newAgreementSettings = normalizeOfficeFeeSettings(
          typeof raw === 'string' ? JSON.parse(raw) : raw
        );
      }
    } catch (histErr) {
      console.warn('Reconcile history lookup warning:', histErr);
    }

    const catSetting = newAgreementSettings?.categories?.[effectiveCategory];
    const workerReligionReconcile = order?.HomeMaid?.Religion || order?.Religion || null;
    const { totalFee: resolvedReconcileFee, religionLabel: reconcileReligionLabel } =
      resolveCategoryTotalFee(
        catSetting,
        workerReligionReconcile,
        isDebitFee ? 'male' : 'female'
      );
    const effectiveCategoryDisplay = reconcileReligionLabel
      ? `${categoryLabel} - ${reconcileReligionLabel}`
      : categoryLabel;
    const updatedSummaries: string[] = [];
    const postedSummaries: string[] = [];
    let updatedCount = 0;
    let postedCount = 0;

    const dateChangeNote = `(تم تعديل تاريخ العقد من ${oldDateStr} إلى ${newDateStr}${changedBy ? ` بواسطة ${changedBy}` : ''})`;
    const stripOldDateNote = (desc: string) =>
      String(desc || '')
        .replace(/\n?\(تم تعديل تاريخ العقد[^)]*\)/g, '')
        .trim();

    for (const fee of existingFees) {
      const oldIsDebit = Number(fee.debit || 0) > 0 && Number(fee.credit || 0) === 0;
      const oldUsd = oldIsDebit ? Number(fee.debit || 0) : Number(fee.credit || 0);
      if (fee.isJournalPosted) {
        postedCount += 1;
        postedSummaries.push(
          `قيد مرحّل مسبقاً (#${fee.daftraJournalId || fee.id}) بمبلغ $${oldUsd} (${convertUsdToSar(oldUsd)} ر.س) - يحتاج مراجعة يدوية`
        );
        continue;
      }

      if (catSetting && catSetting.enabled && resolvedReconcileFee > 0 && fee.stageField) {
        const matchedMs = catSetting.milestones.find(
          (m: any) => m.stageField === fee.stageField && Number(m.percentage) > 0
        );
        if (matchedMs) {
          const newUsd = calculateMilestoneUsdAmount(resolvedReconcileFee, matchedMs.percentage);
          const baseDesc = `رسوم مكتب خارجي (${effectiveCategoryDisplay}) - ${matchedMs.percentage}% عند ${matchedMs.stageLabel}`;
          const newDesc = `${baseDesc}\n${dateChangeNote}`;
          const updateDebit = isDebitFee ? newUsd : 0;
          const updateCredit = isDebitFee ? 0 : newUsd;
          await (prisma as any).$executeRawUnsafe(
            `UPDATE foreignOfficeFinancial
             SET credit = ?, debit = ?, description = ?, payment = ?, milestoneId = ?, contractDate = ?, updatedAt = NOW(3)
             WHERE id = ?`,
            updateCredit,
            updateDebit,
            newDesc,
            `${matchedMs.percentage}% - ${matchedMs.stageLabel}`,
            String(matchedMs.id),
            newDt,
            Number(fee.id)
          );
          updatedCount += 1;
          updatedSummaries.push(
            `قيد حلّ موعد استحقاقه ولم يتم ترحيله بعد، وتم تعديل المبلغ بناءً على الاتفاقية الجديدة (${matchedMs.stageLabel}: من $${oldUsd} إلى $${newUsd} (${convertUsdToSar(newUsd)} ر.س))`
          );
          continue;
        }
      }

      // If no matching milestone in the new agreement, update contractDate reference only and note for review
      const updatedDesc = `${stripOldDateNote(fee.description)}\n${dateChangeNote}`.trim();
      await (prisma as any).$executeRawUnsafe(
        'UPDATE foreignOfficeFinancial SET contractDate = ?, description = ?, updatedAt = NOW(3) WHERE id = ?',
        newDt,
        updatedDesc,
        Number(fee.id)
      );
      updatedSummaries.push(
        `حركة #${fee.id} (${fee.stageField || 'غير محدد'}) بمبلغ $${oldUsd} - لا يوجد استحقاق مقابل في الاتفاقية الجديدة، يرجى المراجعة`
      );
    }

    if (updatedCount > 0) {
      try {
        await recalculateOfficeBalances(officeId);
      } catch (balErr) {
        console.warn('recalculateOfficeBalances warning in reconcile:', balErr);
      }
    }

    const summaryMsg = `تم تغيير تاريخ العقد للطلب #${orderId} (${contractNumber}) من ${oldDateStr} إلى ${newDateStr} بواسطة ${changedBy}. تم تحديث ${updatedCount} دفعة غير مرحّلة${postedCount > 0 ? ` وتوجد ${postedCount} دفعة مرحّلة مسبقاً تحتاج مراجعة` : ''}.`;

    // Log to AccountSystemLogs
    try {
      await (prisma as any).accountSystemLogs.create({
        data: {
          action: `تغيير تاريخ عقد وإعادة تسوية رسوم مكتب خارجي - عقد ${contractNumber}`,
          actionType: 'foreign_office_fee_reconcile',
          actionStatus: 'warning',
          actionAmount: 0,
          actionClientId: order?.client?.id || null,
          actionUserId: userId ? Number(userId) : null,
          actionNotes: [summaryMsg, ...updatedSummaries, ...postedSummaries].join(' | '),
        },
      });
    } catch (logErr) {
      console.warn('AccountSystemLogs warning in reconcile:', logErr);
    }

    // Notify accountants & admins
    const messageHtml = `
      <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-right: 4px solid #1A4D4F; border-radius: 8px; padding: 14px 16px; line-height: 1.9; font-size: 14px; color: #1e293b;">
        <div style="margin-bottom: 6px;">
          تم تغيير تاريخ العقد للطلب <strong dir="ltr" style="color: #1A4D4F;">#${orderId}</strong> (<strong dir="ltr">${contractNumber}</strong>)
        </div>
        <div style="margin-bottom: 6px;">
          من <strong dir="ltr">${oldDateStr}</strong> إلى <strong dir="ltr" style="color: #1A4D4F;">${newDateStr}</strong> — بواسطة <strong>${changedBy}</strong>
        </div>
        <div style="border-top: 1px dashed #cbd5e1; margin: 10px 0;"></div>
        <div>
          • تم تحديث <strong>${updatedCount}</strong> ${updatedCount === 1 ? 'دفعة غير مرحّلة' : 'دفعات غير مرحّلة'} تلقائياً بناءً على الاتفاقية الجديدة.${
            postedCount > 0
              ? `<br />• توجد <strong style="color: #b45309;">${postedCount}</strong> ${postedCount === 1 ? 'دفعة مرحّلة مسبقاً تحتاج مراجعة يدوية' : 'دفعات مرحّلة مسبقاً تحتاج مراجعة يدوية'}.`
              : ''
          }
        </div>
      </div>
    `;
    try {
      await notifyAccountingReviewers({
        title: 'تنبيه: تغيير تاريخ عقد وتأثيره على رسوم المكتب الخارجي',
        subject: `تنبيه محاسبي: تغيير تاريخ العقد #${contractNumber} (طلب #${orderId})`,
        message: summaryMsg,
        messageHtml,
        accentColor: '#1A4D4F',
        rows: [
          { label: 'رقم الطلب / العقد', value: `#${orderId} • ${contractNumber}` },
          { label: 'العميل', value: clientName },
          { label: 'المكتب الخارجي', value: officeName || 'غير محدد' },
          { label: 'تاريخ العقد السابق', value: oldDateStr },
          { label: 'تاريخ العقد الجديد', value: newDateStr },
          { label: 'الموظف المعدّل', value: changedBy },
          ...(updatedSummaries.length > 0
            ? [{ label: 'قيود غير مرحلة', value: updatedSummaries.join(' — ') }]
            : []),
          ...(postedSummaries.length > 0
            ? [{ label: 'قيود مرحّلة تحتاج مراجعة', value: postedSummaries.join(' — ') }]
            : []),
        ],
      });
    } catch (notifErr) {
      console.warn('notifyAccountingReviewers warning in reconcile:', notifErr);
    }

    return { updatedCount, postedCount };
  } catch (error) {
    console.error('Error in reconcileOfficeFeesOnContractDateChange:', error);
    return { updatedCount: 0, postedCount: 0 };
  }
}

/**
 * Handles reverting/undoing a stage (e.g., cancelling visa issuance) on an order.
 * - Unposted fee records (isJournalPosted = 0) for that (orderId, stageField) are deleted and balances recalculated.
 * - Posted fee records (isJournalPosted = 1) are left untouched for manual accounting reversal.
 * - Accountants & admins always receive an in-app notification + email.
 */
export async function handleOfficeFeeStageReverted(params: {
  orderId: number;
  stageField: string;
  changedBy: string;
  userId?: number | null;
}): Promise<{ deletedCount: number; postedCount: number }> {
  const { orderId, stageField, changedBy, userId } = params;
  if (!orderId || !stageField) return { deletedCount: 0, postedCount: 0 };

  try {
    const existingFees: any[] = await (prisma as any).$queryRawUnsafe(
      `SELECT id, officeId, credit, debit, stageField, description, isJournalPosted, daftraJournalId, contractNumber, clientName
       FROM foreignOfficeFinancial
       WHERE orderId = ? AND stageField = ?
       ORDER BY id ASC`,
      Number(orderId),
      String(stageField)
    );

    if (!existingFees || existingFees.length === 0) {
      return { deletedCount: 0, postedCount: 0 };
    }

    const order: any = await prisma.neworder.findUnique({
      where: { id: Number(orderId) },
      include: {
        client: { select: { id: true, fullname: true } },
        HomeMaid: {
          select: {
            Name: true,
            Religion: true,
            officeName: true,
            office: { select: { id: true, office: true } },
          },
        },
        arrivals: { select: { InternalmusanedContract: true }, take: 1 },
      },
    });

    const contractNumber =
      order?.arrivals?.[0]?.InternalmusanedContract?.trim() ||
      existingFees[0]?.contractNumber ||
      `#${orderId}`;
    const clientName =
      order?.client?.fullname || order?.ClientName || existingFees[0]?.clientName || 'غير محدد';
    const officeId = Number(existingFees[0].officeId);
    const officeName = order?.HomeMaid?.office?.office || order?.HomeMaid?.officeName || '';

    const deletedSummaries: string[] = [];
    const postedSummaries: string[] = [];
    let deletedCount = 0;
    let postedCount = 0;

    for (const fee of existingFees) {
      const isDebitFee = Number(fee.debit || 0) > 0 && Number(fee.credit || 0) === 0;
      const usdAmount = isDebitFee ? Number(fee.debit || 0) : Number(fee.credit || 0);
      const sarAmount = convertUsdToSar(usdAmount);
      const dirLabel = isDebitFee ? 'مستحق لنا (مدين)' : 'مستحق للمكتب (دائن)';

      if (fee.isJournalPosted) {
        postedCount += 1;
        postedSummaries.push(
          `قيد مرحّل مسبقاً (#${fee.daftraJournalId || fee.id}) بمبلغ $${usdAmount} (${sarAmount} ر.س) — ${dirLabel} — يحتاج عكس/مراجعة يدوية بدفترة`
        );
        continue;
      }

      await (prisma as any).$executeRawUnsafe(
        'DELETE FROM foreignOfficeFinancial WHERE id = ? AND isJournalPosted = 0',
        Number(fee.id)
      );
      deletedCount += 1;
      deletedSummaries.push(
        `تم حذف القيد غير المرحّل (#${fee.id}) بمبلغ $${usdAmount} (${sarAmount} ر.س) — ${dirLabel}`
      );
    }

    if (deletedCount > 0) {
      try {
        await recalculateOfficeBalances(officeId);
      } catch (balErr) {
        console.warn('recalculateOfficeBalances warning in stage revert:', balErr);
      }
    }

    const summaryMsg = `تم التراجع عن مرحلة (${stageField}) للطلب #${orderId} (${contractNumber}) بواسطة ${changedBy}. تم حذف ${deletedCount} قيد غير مرحّل${postedCount > 0 ? ` ويوجد ${postedCount} قيد مرحّل مسبقاً يحتاج مراجعة يدوية بدفترة` : ''}.`;

    try {
      await (prisma as any).accountSystemLogs.create({
        data: {
          action: `التراجع عن مرحلة (${stageField}) وتحديث رسوم مكتب خارجي - عقد ${contractNumber}`,
          actionType: 'foreign_office_fee_stage_revert',
          actionStatus: postedCount > 0 ? 'warning' : 'success',
          actionAmount: 0,
          actionClientId: order?.client?.id || null,
          actionUserId: userId ? Number(userId) : null,
          actionNotes: [summaryMsg, ...deletedSummaries, ...postedSummaries].join(' | '),
        },
      });
    } catch (logErr) {
      console.warn('AccountSystemLogs warning in stage revert:', logErr);
    }

    const messageHtml = `
      <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-right: 4px solid #1A4D4F; border-radius: 8px; padding: 14px 16px; line-height: 1.9; font-size: 14px; color: #1e293b;">
        <div style="margin-bottom: 6px;">
          تم <strong>التراجع عن مرحلة</strong> للطلب <strong dir="ltr" style="color: #1A4D4F;">#${orderId}</strong> (<strong dir="ltr">${contractNumber}</strong>) — بواسطة <strong>${changedBy}</strong>
        </div>
        <div style="border-top: 1px dashed #cbd5e1; margin: 10px 0;"></div>
        <div>
          • تم حذف <strong>${deletedCount}</strong> ${deletedCount === 1 ? 'قيد غير مرحّل' : 'قيود غير مرحّلة'} تلقائياً من كشف حساب المكتب الخارجي.${
            postedCount > 0
              ? `<br />• يوجد <strong style="color: #b45309;">${postedCount}</strong> ${postedCount === 1 ? 'قيد مرحّل مسبقاً يحتاج عكس/مراجعة يدوية بدفترة' : 'قيود مرحّلة مسبقاً تحتاج عكس/مراجعة يدوية بدفترة'}.`
              : ''
          }
        </div>
      </div>
    `;

    try {
      await notifyAccountingReviewers({
        title:
          postedCount > 0
            ? 'تنبيه عاجل: تراجع عن مرحلة تحتوي على قيد مرحّل بدفترة'
            : 'تنبيه: تراجع عن مرحلة وحذف قيد رسوم مكتب خارجي غير مرحّل',
        subject: `تنبيه محاسبي: التراجع عن مرحلة للطلب #${orderId} (عقد ${contractNumber})`,
        message: summaryMsg,
        messageHtml,
        accentColor: '#1A4D4F',
        rows: [
          { label: 'رقم الطلب / العقد', value: `#${orderId} • ${contractNumber}` },
          { label: 'العميل', value: clientName },
          { label: 'المكتب الخارجي', value: officeName || 'غير محدد' },
          { label: 'المرحلة الملغاة', value: String(stageField) },
          { label: 'الموظف', value: changedBy },
          ...(deletedSummaries.length > 0
            ? [{ label: 'قيود غير مرحلة محذوفة', value: deletedSummaries.join(' — ') }]
            : []),
          ...(postedSummaries.length > 0
            ? [{ label: 'قيود مرحّلة تحتاج مراجعة', value: postedSummaries.join(' — ') }]
            : []),
        ],
      });
    } catch (notifErr) {
      console.warn('notifyAccountingReviewers warning in stage revert:', notifErr);
    }

    return { deletedCount, postedCount };
  } catch (error) {
    console.error('Error in handleOfficeFeeStageReverted:', error);
    return { deletedCount: 0, postedCount: 0 };
  }
}

export interface OfficeFeeRefundResult {
  created: boolean;
  reason:
    | 'created'
    | 'already_exists'
    | 'outside_warranty'
    | 'no_kingdom_entry_date'
    | 'no_original_accrual'
    | 'no_order_or_office'
    | 'error';
  message: string;
  refundId?: number;
  amountUsd?: number;
  amountSar?: number;
  daysSinceEntry?: number;
  direction?: 'debit' | 'credit';
}

const DEPORTATION_REFUND_MILESTONE_ID = 'deportation_refund';
const WARRANTY_DAYS_LIMIT = 90;

function diffDaysRiyadh(fromDate: Date | string, toDate: Date | string): number | null {
  const fromStr = toRiyadhDateStr(fromDate);
  const toStr = toRiyadhDateStr(toDate);
  if (!fromStr || !toStr) return null;
  const fromUtc = Date.parse(`${fromStr}T00:00:00Z`);
  const toUtc = Date.parse(`${toStr}T00:00:00Z`);
  if (Number.isNaN(fromUtc) || Number.isNaN(toUtc)) return null;
  return Math.floor((toUtc - fromUtc) / (1000 * 60 * 60 * 24));
}

/**
 * ينشئ قيد مرتجع عكسي لرسوم المكتب الخارجي عند ترحيل العاملة خلال فترة الضمان (90 يوماً):
 * - في ترحيل السكن: يُقاس على تاريخ إشعار المكتب الخارجي (officeNotificationDate).
 * - في ترحيل الهاربات: يُقاس على تاريخ بلاغ الهروب (escapeDate).
 * يعكس إجمالي الاستحقاق الفعلي المسجّل للطلب في foreignOfficeFinancial فقط
 * (العاملات القديمات بدون استحقاق مسجّل لا يُنشأ لهن قيد ويُرجع تنبيه لطيف).
 */
export async function triggerOfficeFeeRefundForDeportation(input: {
  homeMaidId?: number | null;
  orderId?: number | null;
  referenceDate: Date | string;
  source: 'housing_deportation' | 'escape_deportation';
  attachmentUrl?: string | null;
  userId?: number | null;
  changedByName?: string | null;
}): Promise<OfficeFeeRefundResult> {
  try {
    let order: any = null;
    if (input.orderId) {
      order = await prisma.neworder.findUnique({
        where: { id: Number(input.orderId) },
        include: {
          client: { select: { id: true, fullname: true } },
          HomeMaid: {
            select: {
              id: true,
              Name: true,
              Passportnumber: true,
              officeName: true,
              office: { select: { id: true, office: true } },
            },
          },
          arrivals: {
            select: {
              InternalmusanedContract: true,
              DateOfApplication: true,
              KingdomentryDate: true,
            },
            orderBy: { id: 'desc' },
            take: 1,
          },
        },
      });
    } else if (input.homeMaidId) {
      order = await prisma.neworder.findFirst({
        where: {
          HomemaidId: Number(input.homeMaidId),
          bookingstatus: { notIn: ['cancelled', 'rejected'] },
        },
        orderBy: { id: 'desc' },
        include: {
          client: { select: { id: true, fullname: true } },
          HomeMaid: {
            select: {
              id: true,
              Name: true,
              Passportnumber: true,
              officeName: true,
              office: { select: { id: true, office: true } },
            },
          },
          arrivals: {
            select: {
              InternalmusanedContract: true,
              DateOfApplication: true,
              KingdomentryDate: true,
            },
            orderBy: { id: 'desc' },
            take: 1,
          },
        },
      });
    }

    if (!order || !order.HomeMaid) {
      return {
        created: false,
        reason: 'no_order_or_office',
        message: 'لا يوجد طلب استقدام مرتبط بهذه العاملة لاحتساب مرتجع المكتب الخارجي.',
      };
    }

    const orderId = Number(order.id);
    const arrival = order.arrivals?.[0] || null;
    const kingdomEntryDate = arrival?.KingdomentryDate || null;

    if (!kingdomEntryDate) {
      return {
        created: false,
        reason: 'no_kingdom_entry_date',
        message: 'لا يوجد تاريخ دخول للمملكة مسجّل لهذا الطلب، تعذّر التحقق من فترة الضمان (90 يوماً).',
      };
    }

    const daysSinceEntry = diffDaysRiyadh(kingdomEntryDate, input.referenceDate);
    if (daysSinceEntry === null) {
      return {
        created: false,
        reason: 'no_kingdom_entry_date',
        message: 'تاريخ الإشعار أو تاريخ دخول المملكة غير صالح للتحقق من الضمان.',
      };
    }

    const refLabel =
      input.source === 'escape_deportation' ? 'تاريخ بلاغ الهروب' : 'تاريخ إشعار المكتب الخارجي';

    if (daysSinceEntry > WARRANTY_DAYS_LIMIT) {
      return {
        created: false,
        reason: 'outside_warranty',
        daysSinceEntry,
        message: `تنبيه: حسب ${refLabel} (${toRiyadhDateStr(input.referenceDate)})، مضى ${daysSinceEntry} يوماً على دخول المملكة وتُعتبر العاملة خارج فترة الضمان (${WARRANTY_DAYS_LIMIT} يوماً) — لم يتم إنشاء قيد مرتجع للمكتب الخارجي.`,
      };
    }

    // حماية ضد التكرار: لا يُنشأ قيد مرتجع مرتين لنفس الطلب
    const existingRefund: any[] = await (prisma as any).$queryRawUnsafe(
      'SELECT id, credit, debit FROM foreignOfficeFinancial WHERE orderId = ? AND milestoneId = ? LIMIT 1',
      orderId,
      DEPORTATION_REFUND_MILESTONE_ID
    );
    if (existingRefund?.length > 0) {
      const existingAmt = Math.max(
        Number(existingRefund[0].debit || 0),
        Number(existingRefund[0].credit || 0)
      );
      return {
        created: false,
        reason: 'already_exists',
        refundId: Number(existingRefund[0].id),
        amountUsd: existingAmt,
        amountSar: convertUsdToSar(existingAmt),
        daysSinceEntry,
        message: 'قيد مرتجع المكتب الخارجي لهذا الطلب مسجّل مسبقاً في النظام.',
      };
    }

    // جمع إجمالي استحقاقات المكتب الخارجي المسجّلة فعلياً لهذا الطلب
    const sumRows: any[] = await (prisma as any).$queryRawUnsafe(
      `SELECT
         COALESCE(SUM(credit), 0) AS totalCredit,
         COALESCE(SUM(debit), 0) AS totalDebit,
         MAX(officeId) AS officeId
       FROM foreignOfficeFinancial
       WHERE orderId = ? AND (milestoneId IS NULL OR milestoneId <> ?)`,
      orderId,
      DEPORTATION_REFUND_MILESTONE_ID
    );

    const totalCredit = Number(sumRows?.[0]?.totalCredit || 0);
    const totalDebit = Number(sumRows?.[0]?.totalDebit || 0);
    const netUsd = Number(Math.abs(totalCredit - totalDebit).toFixed(2));

    if (netUsd <= 0) {
      return {
        created: false,
        reason: 'no_original_accrual',
        daysSinceEntry,
        message:
          'تنبيه لطيف: العاملة ضمن فترة الضمان، ولكن لم يتم إنشاء قيد مرتجع للمكتب الخارجي لعدم وجود رسوم مكتب مسجّلة مسبقاً لهذا الطلب (عاملة سابقة قبل نظام الرسوم).',
      };
    }

    let officeId: number | null = sumRows?.[0]?.officeId
      ? Number(sumRows[0].officeId)
      : order.HomeMaid.office?.id || null;
    let officeName: string = order.HomeMaid.office?.office || order.HomeMaid.officeName || '';
    if (!officeId && officeName) {
      const fo = await prisma.offices.findFirst({
        where: { office: officeName },
        select: { id: true, office: true },
      });
      if (fo) {
        officeId = fo.id;
        officeName = fo.office || officeName;
      }
    }
    if (!officeId) {
      return {
        created: false,
        reason: 'no_order_or_office',
        message: 'تعذّر تحديد المكتب الخارجي للطلب لإنشاء قيد المرتجع.',
      };
    }

    // عكس القيد الأصلي تماماً:
    // إذا كان الأصل دائن للمكتب (credit > debit) -> المرتجع مدين على المكتب (debit)
    // إذا كان الأصل مدين على المكتب (debit > credit) -> المرتجع دائن للمكتب (credit)
    const isReversalDebit = totalCredit >= totalDebit;
    const debitAmount = isReversalDebit ? netUsd : 0;
    const creditAmount = isReversalDebit ? 0 : netUsd;
    const sarAmount = convertUsdToSar(netUsd);

    const clientName = order.client?.fullname || order.ClientName || '';
    const contractNumber = arrival?.InternalmusanedContract || `ORD-${orderId}`;
    const contractDate = arrival?.DateOfApplication
      ? new Date(arrival.DateOfApplication)
      : order.createdAt
        ? new Date(order.createdAt)
        : new Date();
    const maidName = order.HomeMaid.Name || '';
    const maidPassport = order.HomeMaid.Passportnumber || '';
    const refDateStr = toRiyadhDateStr(input.referenceDate);
    const entryDateStr = toRiyadhDateStr(kingdomEntryDate);

    const sourceAr =
      input.source === 'escape_deportation' ? 'ترحيل هاربة خلال الضمان' : 'ترحيل خلال الضمان';
    const description = `مرتجع رسوم مكتب خارجي (${sourceAr}) - ${refLabel}: ${refDateStr} (${daysSinceEntry} يوم من دخول المملكة ${entryDateStr})`;

    await (prisma as any).$executeRawUnsafe(
      `INSERT INTO foreignOfficeFinancial
        (date, clientName, contractNumber, maidName, maidPassport, contractDate, payment, description, credit, debit, balance, invoice, officeId, orderId, milestoneId, stageField, isJournalPosted, createdAt, updatedAt)
       VALUES
        (NOW(3), ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, 0, NOW(3), NOW(3))`,
      clientName || null,
      contractNumber || null,
      maidName || null,
      maidPassport || null,
      contractDate,
      `مرتجع ترحيل (ضمان 90 يوم)`,
      description,
      creditAmount,
      debitAmount,
      input.attachmentUrl || null,
      officeId,
      orderId,
      DEPORTATION_REFUND_MILESTONE_ID,
      input.source
    );

    const lastInserted: any[] = await (prisma as any).$queryRawUnsafe(
      'SELECT LAST_INSERT_ID() AS id'
    );
    const insertedId = Number(lastInserted?.[0]?.id || 0);

    await recalculateOfficeBalances(officeId);

    try {
      await (prisma as any).accountSystemLogs.create({
        data: {
          action: `إثبات مرتجع رسوم مكتب خارجي تلقائياً (${sourceAr}) - ${officeName}`,
          actionType: 'foreign_office_fee_refund',
          actionStatus: 'success',
          actionAmount: sarAmount,
          actionClientId: order.client?.id || null,
          actionUserId: input.userId ? Number(input.userId) : null,
          actionNotes: `طلب #${orderId} - عقد ${contractNumber} - العاملة: ${maidName} - ${refLabel}: ${refDateStr} (${daysSinceEntry} يوم) - المبلغ العكسي: $${netUsd} (${sarAmount} ر.س)`,
        },
      });
    } catch (logErr) {
      console.warn('AccountSystemLogs warning in officeFeeRefund:', logErr);
    }

    try {
      const directionLabel = isReversalDebit
        ? 'مرتجع لنا على المكتب (مدين — عكس دائن الاستقدام)'
        : 'مرتجع للمكتب (دائن — عكس مدين الوكالة)';
      const plainMsg = `تم تسجيل قيد مرتجع رسوم مكتب خارجي تلقائياً (${sourceAr}) بقيمة $${netUsd} (${sarAmount.toLocaleString('en-US', { maximumFractionDigits: 2 })} ر.س) للطلب #${orderId} (${contractNumber}) — ${officeName} (${daysSinceEntry} يوم من دخول المملكة)، وهو بانتظار المراجعة والترحيل العكسي إلى دفترة.`;
      const messageHtml = `
        <div style="background-color: #fff7ed; border: 1px solid #fed7aa; border-right: 4px solid #c2410c; border-radius: 8px; padding: 14px 16px; line-height: 1.9; font-size: 14px; color: #1e293b;">
          <div style="margin-bottom: 6px;">
            تم تسجيل <strong>قيد مرتجع رسوم مكتب خارجي (${sourceAr})</strong> تلقائياً للطلب <strong dir="ltr" style="color: #c2410c;">#${orderId}</strong> (<strong dir="ltr">${contractNumber}</strong>)
          </div>
          <div style="margin-bottom: 6px;">
            المبلغ العكسي: <strong dir="ltr" style="color: #c2410c;">$${netUsd.toLocaleString('en-US', { maximumFractionDigits: 2 })}</strong> (<strong>${sarAmount.toLocaleString('en-US', { maximumFractionDigits: 2 })} ر.س</strong>) — ${directionLabel}
          </div>
          <div style="border-top: 1px dashed #fdba74; margin: 10px 0;"></div>
          <div>
            يرجى مراجعة القيد العكسي وترحيله إلى دفترة من تبويب <strong>رسوم المكاتب الخارجية</strong> في صفحة المراجعة المحاسبية.
          </div>
        </div>
      `;
      await notifyAccountingReviewers({
        title: `قيد مرتجع مكتب خارجي (${sourceAr}) بانتظار الترحيل لدفترة`,
        subject: `مرتجع مكتب خارجي: ${officeName} - طلب #${orderId} (عقد ${contractNumber})`,
        message: plainMsg,
        messageHtml,
        accentColor: '#c2410c',
        rows: [
          { label: 'رقم الطلب / العقد', value: `#${orderId} • ${contractNumber}` },
          { label: 'العميل', value: clientName || 'غير محدد' },
          { label: 'العاملة', value: maidName || 'غير محدد' },
          { label: 'المكتب الخارجي', value: officeName || 'غير محدد' },
          { label: 'تاريخ دخول المملكة', value: entryDateStr },
          { label: refLabel, value: `${refDateStr} (${daysSinceEntry} يوم)` },
          {
            label: 'المبلغ العكسي',
            value: `$${netUsd.toLocaleString('en-US', { maximumFractionDigits: 2 })} (${sarAmount.toLocaleString('en-US', { maximumFractionDigits: 2 })} ر.س)`,
          },
          ...(input.changedByName ? [{ label: 'الموظف', value: input.changedByName }] : []),
        ],
      });
    } catch (notifErr) {
      console.warn('notifyAccountingReviewers warning in officeFeeRefund:', notifErr);
    }

    return {
      created: true,
      reason: 'created',
      refundId: insertedId,
      amountUsd: netUsd,
      amountSar: sarAmount,
      daysSinceEntry,
      direction: isReversalDebit ? 'debit' : 'credit',
      message: `تم إنشاء قيد مرتجع المكتب الخارجي تلقائياً بقيمة $${netUsd} (${sarAmount.toLocaleString('en-US', { maximumFractionDigits: 2 })} ر.س) وإرساله للمراجعة المحاسبية.`,
    };
  } catch (error: any) {
    console.error('Error in triggerOfficeFeeRefundForDeportation:', error);
    return {
      created: false,
      reason: 'error',
      message: error?.message || 'تعذّر إنشاء قيد مرتجع المكتب الخارجي',
    };
  }
}
