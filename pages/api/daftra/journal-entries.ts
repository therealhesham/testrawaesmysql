import type { NextApiRequest, NextApiResponse } from 'next';
import axios from 'axios';
import prisma from '../globalprisma';
import { deleteDaftraJournal } from 'lib/daftraJournalHelper';
import { checkAccountingPermission } from 'lib/accountingPermissions';

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== 'POST') {
    return res.status(405).json({ message: 'Method Not Allowed' });
  }

  const perm = await checkAccountingPermission(req, 'عرض صفحة المراجعة');
  if (!perm.allowed) {
    return res.status(perm.status).json({ error: perm.error });
  }

  const subdomain = process.env.DAFTRA_SUBDOMAIN || req.body?.subdomain;
  const apiKey = process.env.DAFTRA_API_KEY || req.body?.apiKey;
  const { 
    orderId, 
    journalStage,
    installmentPaymentId,
    foreignOfficeFeeId,
    expenseId,
    feedId,
    expenseType,
    expenseCard,
    lines, 
    notes,
    date,
    clientName,
    contractNumber,
    clientId,
    userId,
    costCenterName,
    clientAccountName,
    revenueAccountName,
    taxAccountName,
    totalAmount,
    revenueAmount,
    taxAmount,
    deletePreviousDaftraJournal,
    previousDaftraJournalId
  } = req.body;

  if (!subdomain || !apiKey || !Array.isArray(lines) || lines.length === 0) {
    console.error('Missing required parameters:', { hasSubdomain: !!subdomain, hasApiKey: !!apiKey, hasLines: !!lines, body: req.body });
    return res.status(400).json({ message: 'Missing required parameters' });
  }

  if (lines.some((l: any) => !l.account_id || Number(l.account_id) <= 0)) {
    return res.status(400).json({ message: 'يرجى تحديد جميع الحسابات المطلوبة في القيد' });
  }

  const serverTotalDebit = lines.reduce((sum: number, l: any) => sum + (Number(l.debit) || 0), 0);
  const serverTotalCredit = lines.reduce((sum: number, l: any) => sum + (Number(l.credit) || 0), 0);
  if (serverTotalDebit <= 0 || Math.abs(serverTotalDebit - serverTotalCredit) > 0.05) {
    return res.status(400).json({ message: 'القيد المحاسبي غير متزن أو قيمته غير صالحة' });
  }

  let expenseAttachmentUrl: string | null = req.body?.attachmentUrl || null;

  if (foreignOfficeFeeId) {
    try {
      const feeRows: any[] = await (prisma as any).$queryRawUnsafe(
        'SELECT id, isJournalPosted, daftraJournalId FROM foreignOfficeFinancial WHERE id = ? LIMIT 1',
        Number(foreignOfficeFeeId)
      );
      if (feeRows?.[0]?.isJournalPosted) {
        return res.status(400).json({
          message: `تم ترحيل قيد رسوم المكتب الخارجي مسبقاً إلى دفترة برقم قيد #${feeRows[0].daftraJournalId || ''}`
        });
      }
    } catch (checkErr) {
      console.warn('Foreign office fee duplicate check warning:', checkErr);
    }
  }

  if (installmentPaymentId) {
    try {
      const payRows: any[] = await (prisma as any).$queryRawUnsafe(
        'SELECT id, isJournalPosted, daftraJournalId, transferReceipt FROM OrderInstallmentPayment WHERE id = ? LIMIT 1',
        Number(installmentPaymentId)
      );
      if (payRows?.[0]?.isJournalPosted) {
        return res.status(400).json({
          message: `تم ترحيل قيد هذه الدفعة مسبقاً إلى دفترة برقم قيد #${payRows[0].daftraJournalId || ''}`
        });
      }
      if (!expenseAttachmentUrl && payRows?.[0]?.transferReceipt) {
        expenseAttachmentUrl = String(payRows[0].transferReceipt).trim();
      }
    } catch (checkErr) {
      console.warn('Installment payment duplicate check warning:', checkErr);
    }
  }

  // Prevent duplicate journal posting if order is already posted
  if (orderId && !installmentPaymentId) {
    try {
      const existingOrder: any = await (prisma as any).neworder.findUnique({
        where: { id: Number(orderId) },
        select: {
          id: true,
          isJournalPosted: true,
          daftraJournalId: true,
          journalPostedAt: true,
        }
      });
      const stageMap: Record<string, { flag: string; idCol: string; label: string }> = {
        secondary: { flag: 'isSecondJournalPosted', idCol: 'secondDaftraJournalId', label: 'الثاني' },
        third: { flag: 'isThirdJournalPosted', idCol: 'thirdDaftraJournalId', label: 'الثالث' },
        fourth: { flag: 'isFourthJournalPosted', idCol: 'fourthDaftraJournalId', label: 'الرابع' },
      };

      if (journalStage && stageMap[journalStage]) {
        const cfg = stageMap[journalStage];
        const secRows: any[] = await (prisma as any).$queryRawUnsafe(
          `SELECT ${cfg.flag} AS isPosted, ${cfg.idCol} AS jId FROM neworder WHERE id = ? LIMIT 1`,
          Number(orderId)
        );
        if (secRows?.[0]?.isPosted) {
          return res.status(400).json({
            message: `تم ترحيل القيد ${cfg.label} مسبقاً إلى دفترة برقم قيد #${secRows[0].jId || ''}`
          });
        }
      } else if (existingOrder?.isJournalPosted) {
        return res.status(400).json({
          message: `تم ترحيل هذا القيد مسبقاً إلى دفترة برقم قيد #${existingOrder.daftraJournalId || ''}`
        });
      }
    } catch (checkErr) {
      console.warn('Order duplicate check warning:', checkErr);
    }
  }

  if (expenseId) {
    try {
      const existingExpense: any = await (prisma as any).employeeCashDetail.findUnique({
        where: { id: Number(expenseId) },
        select: { id: true, daftraJournalId: true, attachment: true }
      });
      if (existingExpense?.daftraJournalId && String(existingExpense.daftraJournalId).trim() !== '') {
        return res.status(400).json({
          message: `تم ترحيل هذا المصروف مسبقاً إلى دفترة برقم قيد #${existingExpense.daftraJournalId}`
        });
      }
      if (!expenseAttachmentUrl && existingExpense?.attachment && existingExpense.attachment !== 'عرض') {
        expenseAttachmentUrl = String(existingExpense.attachment).trim();
      }
    } catch (checkErr) {
      console.warn('Expense duplicate check warning:', checkErr);
    }
  }

  if (feedId) {
    try {
      const existingFeed: any = await (prisma as any).employeeCash.findUnique({
        where: { id: Number(feedId) },
        select: { id: true, daftraJournalId: true, attachment: true }
      });
      if (existingFeed?.daftraJournalId && String(existingFeed.daftraJournalId).trim() !== '') {
        return res.status(400).json({
          message: `تم ترحيل تغذية العهدة هذه مسبقاً إلى دفترة برقم قيد #${existingFeed.daftraJournalId}`
        });
      }
      if (!expenseAttachmentUrl && existingFeed?.attachment && existingFeed.attachment !== 'عرض') {
        expenseAttachmentUrl = String(existingFeed.attachment).trim();
      }
    } catch (checkErr) {
      console.warn('Feed duplicate check warning:', checkErr);
    }
  }

  const primaryCostCenterId = lines.find((l: any) => l.cost_center_id)?.cost_center_id;

  const baseDescription = notes || `قيد مالي للعقد رقم ${contractNumber || orderId}`;
  const rawAttachments: string[] = Array.isArray(req.body?.attachmentUrls)
    ? req.body.attachmentUrls.filter((u: any) => typeof u === 'string' && u.trim() !== '')
    : expenseAttachmentUrl
    ? [expenseAttachmentUrl]
    : [];

  const normalizeAttUrl = (u: string) =>
    /^https?:\/\//i.test(u)
      ? u
      : req.headers.host
      ? `${req.headers['x-forwarded-proto'] || 'https'}://${req.headers.host}${u.startsWith('/') ? '' : '/'}${u}`
      : u;

  const fullAttachmentUrls = rawAttachments.map(normalizeAttUrl);
  const fullAttachmentUrl = fullAttachmentUrls[0] || null;
  const attachmentText =
    fullAttachmentUrls.length > 0 ? `\n\nالمرفقات:\n${fullAttachmentUrls.join('\n')}` : '';

  const payload: any = {
    "Journal": {
      "date": date || new Date().toISOString().split('T')[0], // YYYY-MM-DD
      "description": `${baseDescription}${attachmentText}`,
      "currency_code": "SAR"
    },
    "JournalTransaction": lines.map((line: any) => {
      const item: any = {
        "journal_account_id": Number(line.account_id),
        "currency_debit": Number(line.debit) || 0,
        "currency_credit": Number(line.credit) || 0,
        "description": line.notes || ""
      };
      if (line.cost_center_id) {
        const ccId = Number(line.cost_center_id);
        item["cost_center_id"] = ccId;
        item["cost_center"] = ccId;
        item["cost_center_ids"] = String(ccId);
        item["cost_centers"] = [ccId];
      }
      return item;
    })
  };

  if (primaryCostCenterId) {
    const ccId = Number(primaryCostCenterId);
    payload.Journal["cost_center_id"] = ccId;
    payload.Journal["cost_center"] = ccId;
  }

  console.log('Sending payload to Daftra (API2 with all CC formats):', JSON.stringify(payload, null, 2));

  try {
    if (deletePreviousDaftraJournal && previousDaftraJournalId) {
      const delRes = await deleteDaftraJournal(String(previousDaftraJournalId));
      console.log('Previous Daftra journal delete result:', delRes);
      if (!delRes.deleted) {
        return res.status(400).json({
          message: `تعذر حذف القيد القديم (#${previousDaftraJournalId}) من دفترة: ${delRes.message}`,
        });
      }
    }

    const response = await axios.post(
      `https://${subdomain}.daftra.com/api2/journals`,
      payload,
      {
        headers: {
          'Accept': 'application/json',
          'Content-Type': 'application/json',
          'APIKEY': apiKey,
        },
      }
    );

    console.log('Daftra Response:', JSON.stringify(response.data, null, 2));
    const daftraJournalId = response.data?.data?.Journal?.id || response.data?.Journal?.id || response.data?.id;

    // Daftra API2 only accepts application/json (rejects multipart/form-data with "Invalid content type").
    // The attachment URL is included in Journal.description; also try attaching a JSON note on the journal.
    const attachmentSync: { attempted: boolean; uploaded: boolean; linkedInDescription: boolean } = {
      attempted: Boolean(daftraJournalId && fullAttachmentUrl),
      uploaded: false,
      linkedInDescription: Boolean(fullAttachmentUrl),
    };

    if (daftraJournalId && fullAttachmentUrl) {
      try {
        const noteRes = await axios.post(
          `https://${subdomain}.daftra.com/api2/notes`,
          {
            Note: {
              item_type: 'Journal',
              item_id: Number(daftraJournalId),
              description: `رابط مرفق المصروف: ${fullAttachmentUrl}`,
            },
          },
          {
            headers: {
              Accept: 'application/json',
              'Content-Type': 'application/json',
              APIKEY: apiKey,
            },
            timeout: 10000,
          }
        );
        if (noteRes.status >= 200 && noteRes.status < 300) {
          attachmentSync.uploaded = true;
        }
      } catch (noteErr: any) {
        console.warn('Daftra JSON note attachment info:', noteErr?.response?.data || noteErr?.message);
      }
    }

    // Update order status and synced financial amounts in database as posted
    let expenseAttachmentUrl: string | null = req.body?.attachmentUrl || null;

  if (foreignOfficeFeeId) {
      try {
        await (prisma as any).$executeRawUnsafe(
          'UPDATE foreignOfficeFinancial SET isJournalPosted = 1, daftraJournalId = ?, journalPostedAt = NOW(3) WHERE id = ?',
          String(daftraJournalId || ''),
          Number(foreignOfficeFeeId)
        );
      } catch (feeUpdateErr) {
        console.error('Failed to update foreignOfficeFinancial daftraJournalId:', feeUpdateErr);
      }
    } else if (installmentPaymentId) {
      try {
        await (prisma as any).$executeRawUnsafe(
          'UPDATE OrderInstallmentPayment SET isJournalPosted = 1, daftraJournalId = ?, journalPostedAt = NOW(3) WHERE id = ?',
          String(daftraJournalId || ''),
          Number(installmentPaymentId)
        );
      } catch (payUpdateErr) {
        console.error('Failed to update OrderInstallmentPayment daftraJournalId:', payUpdateErr);
      }
    } else if (orderId) {
      try {
        const updateColsMap: Record<string, { flag: string; idCol: string; atCol: string }> = {
          secondary: { flag: 'isSecondJournalPosted', idCol: 'secondDaftraJournalId', atCol: 'secondJournalPostedAt' },
          third: { flag: 'isThirdJournalPosted', idCol: 'thirdDaftraJournalId', atCol: 'thirdJournalPostedAt' },
          fourth: { flag: 'isFourthJournalPosted', idCol: 'fourthDaftraJournalId', atCol: 'fourthJournalPostedAt' },
        };
        if (journalStage && updateColsMap[journalStage]) {
          const cols = updateColsMap[journalStage];
          await (prisma as any).$executeRawUnsafe(
            `UPDATE neworder SET ${cols.flag} = 1, ${cols.idCol} = ?, ${cols.atCol} = NOW(3) WHERE id = ?`,
            String(daftraJournalId || ''),
            Number(orderId)
          );
        } else {
          const updateData: any = {
            isJournalPosted: true,
            daftraJournalId: String(daftraJournalId || ''),
            journalPostedAt: new Date()
          };

          const revLine = lines.find((l: any) => l.type === 'revenue') || lines[1];
          const taxLine = lines.find((l: any) => l.type === 'tax') || lines[2];
          const clientLine = lines.find((l: any) => l.type === 'client') || lines[0];

          const finalTotal = totalAmount != null && !isNaN(Number(totalAmount)) 
            ? Number(totalAmount) 
            : (Number(clientLine?.debit) || 0);

          const finalRevenue = revenueAmount != null && !isNaN(Number(revenueAmount)) 
            ? Number(revenueAmount) 
            : (Number(revLine?.credit) || 0);

          const finalTax = taxAmount != null && !isNaN(Number(taxAmount)) 
            ? Number(taxAmount) 
            : (Number(taxLine?.credit) || 0);

          if (finalTotal > 0) {
            updateData.Total = parseFloat(finalTotal.toFixed(2));
          }
          if (finalRevenue > 0) {
            updateData.AmountWithoutTax = parseFloat(finalRevenue.toFixed(2));
          }
          if (finalTax >= 0) {
            updateData.TaxAmount = parseFloat(finalTax.toFixed(2));
          }

          await (prisma as any).neworder.update({
            where: { id: Number(orderId) },
            data: updateData
          });
        }
      } catch (orderUpdateErr) {
        console.error('Failed to update neworder isJournalPosted and amounts:', orderUpdateErr);
      }
    }

    if (expenseId) {
      try {
        await (prisma as any).employeeCashDetail.update({
          where: { id: Number(expenseId) },
          data: {
            daftraJournalId: String(daftraJournalId || ''),
            ...(primaryCostCenterId ? { daftraCostCenterId: String(primaryCostCenterId) } : {})
          }
        });
        await (prisma as any).$executeRawUnsafe(
          'UPDATE EmployeeCashDetail SET previousDaftraJournalId = NULL WHERE id = ?',
          Number(expenseId)
        );
      } catch (expUpdateErr) {
        console.error('Failed to update EmployeeCashDetail daftraJournalId:', expUpdateErr);
      }
    }
    
    if (feedId) {
      try {
        await (prisma as any).employeeCash.update({
          where: { id: Number(feedId) },
          data: {
            daftraJournalId: String(daftraJournalId || ''),
          }
        });
      } catch (feedUpdateErr) {
        console.error('Failed to update EmployeeCash daftraJournalId:', feedUpdateErr);
      }
    }

    // Log to AccountSystemLogs in database
    try {
      const displayContract = contractNumber || orderId || '';
      const displayClient = clientName || 'غير محدد';

      let validClientId: number | null = null;
      if (clientId) {
        try {
          const existingClient = await prisma.client.findUnique({ where: { id: Number(clientId) }, select: { id: true } });
          if (existingClient) validClientId = existingClient.id;
        } catch (e) {
          console.warn('Client ID lookup warning:', e);
        }
      }

      let validUserId: number | null = null;
      if (userId) {
        try {
          const existingUser = await prisma.user.findUnique({ where: { id: Number(userId) }, select: { id: true } });
          if (existingUser) validUserId = existingUser.id;
        } catch (e) {
          console.warn('User ID lookup warning:', e);
        }
      }
      
      await prisma.accountSystemLogs.create({
        data: {
          action: foreignOfficeFeeId
            ? `ترحيل قيد رسوم مكتب خارجي لدفترة (#${foreignOfficeFeeId})${displayContract ? ` - عقد #${displayContract}` : ''}`
            : feedId
            ? `ترحيل قيد تغذية عهدة لدفترة (#${feedId})`
            : expenseId
            ? `ترحيل قيد مصروف عهدة لدفترة - ${expenseType || 'مصروف'} (#${expenseId})${displayContract ? ` - عقد #${displayContract}` : ''}`
            : `ترحيل قيد يومية لدفترة - عقد رقم #${displayContract} للعميل ${displayClient}`,
          actionType: 'daftra_journal_entry',
          actionStatus: 'success',
          actionAmount: totalAmount ? Number(totalAmount) : (lines[0]?.debit ? Number(lines[0].debit) : null),
          actionClientId: validClientId,
          actionUserId: validUserId,
          actionNotes: foreignOfficeFeeId
            ? `تم ترحيل قيد رسوم مكتب خارجي إلى دفترة ERP بنجاح${daftraJournalId ? ` (رقم القيد بدفترة: #${daftraJournalId})` : ''} - المبلغ: ${totalAmount || lines[0]?.debit || 0} ر.س - البيان: ${notes || payload.Journal.description} - مركز التكلفة: ${costCenterName || 'غير محدد'}`
            : feedId
            ? `تم ترحيل قيد تغذية عهدة إلى دفترة ERP بنجاح${daftraJournalId ? ` (رقم القيد بدفترة: #${daftraJournalId})` : ''} - المبلغ: ${totalAmount || lines[0]?.debit || 0} ر.س - البطاقة: ${expenseCard || 'غير محدد'} - البيان: ${notes || payload.Journal.description}`
            : expenseId
            ? `تم ترحيل قيد مصروف عهدة إلى دفترة ERP بنجاح${daftraJournalId ? ` (رقم القيد بدفترة: #${daftraJournalId})` : ''} - المبلغ: ${totalAmount || lines[0]?.debit || 0} ر.س - البطاقة: ${expenseCard || 'غير محدد'} - البيان: ${notes || payload.Journal.description}`
            : `تم ترحيل قيد يومية معتمد إلى دفترة ERP بنجاح${daftraJournalId ? ` (رقم القيد بدفترة: #${daftraJournalId})` : ''} - الإجمالي: ${totalAmount || lines[0]?.debit || 0} ر.س (الإيراد: ${revenueAmount || lines[1]?.credit || 0} ر.س، الضريبة: ${taxAmount || lines[2]?.credit || 0} ر.س) - البيان: ${notes || payload.Journal.description} - مركز التكلفة: ${costCenterName || 'غير محدد'} - حساب العميل: ${clientAccountName || 'غير محدد'} - حساب الإيراد: ${revenueAccountName || 'غير محدد'}${taxAccountName ? ` - حساب الضريبة: ${taxAccountName}` : ''}`
        }
      });
    } catch (logErr) {
      console.error('Failed to create AccountSystemLog for journal entry:', logErr);
    }

    res.status(200).json({ ...response.data, attachmentSync });
  } catch (error: any) {
    console.error('Error posting journal entry to Daftra:', error?.response?.data || error.message);
    res.status(error?.response?.status || 500).json(error?.response?.data || { message: 'Internal Server Error' });
  }
}
