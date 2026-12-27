import '../../lib/loggers';

import type { NextApiRequest, NextApiResponse } from 'next';
import prisma from 'lib/prisma';
import eventBus from 'lib/eventBus';
import { jwtDecode } from 'jwt-decode';

function extractAuthToken(req: NextApiRequest): any {
  try {
    let raw = (req.cookies as any)?.authToken || '';
    if (!raw && req.headers.cookie) {
      for (const part of req.headers.cookie.split(';')) {
        const idx = part.indexOf('=');
        if (idx > 0 && part.slice(0, idx).trim() === 'authToken') {
          raw = decodeURIComponent(part.slice(idx + 1).trim());
          break;
        }
      }
    }
    return raw ? jwtDecode(raw) : null;
  } catch {
    return null;
  }
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  // GET /api/confirmrequest?id=123 — جلب بيانات طلب الموقع لتعبئة واجهة إنشاء الطلب تلقائياً
  if (req.method === 'GET') {
    const orderId = Number(req.query.id);
    if (!orderId || Number.isNaN(orderId)) {
      return res.status(400).json({ error: 'Order ID is required' });
    }
    try {
      const order = await prisma.neworder.findUnique({
        where: { id: orderId },
        include: {
          client: true,
          HomeMaid: {
            include: {
              office: true,
              profession: true,
            },
          },
          visa: true,
        },
      });
      if (!order) {
        return res.status(404).json({ error: 'Order not found' });
      }
      return res.status(200).json({ order });
    } catch (error) {
      console.error('Error fetching website order for accept:', error);
      return res.status(500).json({ error: 'Failed to load order' });
    }
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const body = req.body || {};
    const orderId = Number(body.id || body.acceptOrderId);
    if (!orderId || Number.isNaN(orderId)) {
      return res.status(400).json({ error: 'Order ID is required.' });
    }

    const token = extractAuthToken(req);

    const existingOrder = await prisma.neworder.findUnique({
      where: { id: orderId },
      include: {
        client: true,
        HomeMaid: { include: { office: true, profession: true } },
      },
    });
    if (!existingOrder) {
      return res.status(404).json({ error: 'الطلب غير موجود' });
    }

    const resolvedHomemaidId = body.HomemaidId
      ? Number(body.HomemaidId)
      : existingOrder.HomemaidId
        ? Number(existingOrder.HomemaidId)
        : null;

    const resolvedClientId = body.clientID
      ? Number(body.clientID)
      : existingOrder.clientID
        ? Number(existingOrder.clientID)
        : null;

    const resolvedClientName =
      body.ClientName || body.SponsorName || existingOrder.ClientName || existingOrder.client?.fullname || '';
    const resolvedClientPhone =
      body.PhoneNumber || body.clientphonenumber || existingOrder.PhoneNumber || existingOrder.client?.phonenumber || '';

    // تحديد الجنس واستنتاج فئة العقد كاحتياط إذا لم تُرسل
    let targetMaid = existingOrder.HomeMaid;
    if (resolvedHomemaidId && (!targetMaid || targetMaid.id !== resolvedHomemaidId)) {
      targetMaid = await prisma.homemaid.findUnique({
        where: { id: resolvedHomemaidId },
        include: { office: true, profession: true },
      });
    }

    const rawGender = String(targetMaid?.gender || targetMaid?.profession?.gender || '')
      .trim()
      .toLowerCase();
    const isMaleWorker =
      rawGender === 'male' || rawGender === 'm' || rawGender.includes('ذكر') || rawGender.includes('رجالي');

    const resolvedIsNamed = Boolean(body.isNamedWorker);
    let resolvedFeeCategory =
      typeof body.workerFeeCategory === 'string' && body.workerFeeCategory.trim()
        ? body.workerFeeCategory.trim()
        : null;
    if (!resolvedFeeCategory) {
      resolvedFeeCategory = isMaleWorker
        ? 'male_unnamed'
        : resolvedIsNamed
          ? 'female_named'
          : 'female_unnamed';
    }

    const paymentMethod = body.PaymentMethod ?? existingOrder.PaymentMethod ?? 'cash';
    const isCash = paymentMethod === 'cash' || paymentMethod === 'كاش';
    const installmentsCount =
      paymentMethod === 'cash' || paymentMethod === 'كاش'
        ? 1
        : paymentMethod === 'two-installments' || paymentMethod === 'دفعتين'
          ? 2
          : paymentMethod === 'three-installments' ||
              paymentMethod === 'ثلاث دفعات' ||
              paymentMethod === 'ثلاثة دفعات'
            ? 3
            : existingOrder.Installments ?? null;

    const updateData: any = {
      bookingstatus: 'pending_external_office',
      isNamedWorker: resolvedIsNamed,
      workerFeeCategory: resolvedFeeCategory,
    };

    if (resolvedClientId) updateData.client = { connect: { id: resolvedClientId } };
    if (resolvedHomemaidId) {
      updateData.HomeMaid = { connect: { id: resolvedHomemaidId } };
      updateData.HomemaidIdCopy = resolvedHomemaidId;
    }
    if (body.visaId) {
      updateData.visa = { connect: { id: Number(body.visaId) } };
    }
    if (resolvedClientName) updateData.ClientName = resolvedClientName;
    if (resolvedClientPhone) {
      updateData.PhoneNumber = resolvedClientPhone;
      updateData.clientphonenumber = resolvedClientPhone;
    }
    if (body.Name || targetMaid?.Name) updateData.Name = body.Name || targetMaid?.Name;
    if (body.Nationality || body.Nationalitycopy || targetMaid?.office?.Country) {
      updateData.Nationality = body.Nationality || body.Nationalitycopy || targetMaid?.office?.Country;
    }
    if (body.Religion || targetMaid?.Religion) updateData.Religion = body.Religion || targetMaid?.Religion;
    if (body.Passportnumber || body.PassportNumber || targetMaid?.Passportnumber) {
      updateData.Passportnumber = body.Passportnumber || body.PassportNumber || targetMaid?.Passportnumber;
    }
    if (body.typeOfContract) updateData.typeOfContract = body.typeOfContract;
    if (body.PaymentMethod !== undefined) {
      updateData.PaymentMethod = paymentMethod;
      updateData.Installments = installmentsCount;
    }
    if (body.Total !== undefined && body.Total !== '') updateData.Total = Number(body.Total);
    if (body.Paid !== undefined && body.Paid !== '') updateData.paid = Number(body.Paid);
    if (body.AmountWithoutTax !== undefined && body.AmountWithoutTax !== '') {
      updateData.AmountWithoutTax = Number(body.AmountWithoutTax);
    }
    if (body.TaxAmount !== undefined && body.TaxAmount !== '') {
      updateData.TaxAmount = Number(body.TaxAmount);
    }
    if (!isCash && body.InsuranceAmount !== undefined && body.InsuranceAmount !== '') {
      updateData.InsuranceAmount = Number(body.InsuranceAmount);
    }
    if (!isCash && body.PromissoryNoteAmount !== undefined && body.PromissoryNoteAmount !== '') {
      updateData.PromissoryNoteAmount = Number(body.PromissoryNoteAmount);
    }
    if (body.orderDocument !== undefined) updateData.orderDocument = body.orderDocument || null;
    if (!isCash && body.transferReceipt !== undefined) updateData.transferReceipt = body.transferReceipt || null;
    if (body.contract !== undefined) updateData.contract = body.contract || null;
    if (body.ExperienceYears !== undefined) updateData.ExperienceYears = String(body.ExperienceYears);
    if (body.age !== undefined) updateData.ages = String(body.age);
    if (body.notes !== undefined) updateData.notes = String(body.notes);

    const waiter = await prisma.neworder.update({
      where: { id: orderId },
      data: updateData,
      include: { client: true },
    });

    // حفظ نسخة مجمدة من اتفاقية المكتب المالي وقت اعتماد الطلب
    if (resolvedHomemaidId && targetMaid) {
      try {
        let targetOfficeId = targetMaid.office?.id ? Number(targetMaid.office.id) : null;
        if (!targetOfficeId && targetMaid.officeName) {
          const fo = await prisma.offices.findFirst({
            where: { office: targetMaid.officeName },
            select: { id: true },
          });
          if (fo) targetOfficeId = fo.id;
        }
        if (targetOfficeId) {
          const feeRows: any[] = await (prisma as any).$queryRawUnsafe(
            'SELECT feeSettings FROM offices WHERE id = ? LIMIT 1',
            targetOfficeId
          );
          const rawFee = feeRows?.[0]?.feeSettings;
          if (rawFee != null) {
            const snapshotStr = typeof rawFee === 'string' ? rawFee : JSON.stringify(rawFee);
            await (prisma as any).$executeRawUnsafe(
              'UPDATE neworder SET officeFeeSnapshot = ? WHERE id = ?',
              snapshotStr,
              orderId
            );
          }
        }
      } catch (snapErr) {
        console.warn('confirmrequest officeFeeSnapshot warning:', snapErr);
      }
    }

    // إنشاء سجل arrivallist إذا لم يكن موجوداً مسبقاً
    const existingArrival = await prisma.arrivallist.findFirst({
      where: { OrderId: orderId },
      select: { id: true },
    });
    if (!existingArrival) {
      await prisma.arrivallist.create({
        data: {
          SponsorName: resolvedClientName || undefined,
          HomemaidName: body.HomemaidName || targetMaid?.Name || undefined,
          PassportNumber:
            body.Passportnumber || body.PassportNumber || targetMaid?.Passportnumber || undefined,
          Order: { connect: { id: orderId } },
        },
      });
    }

    // إنشاء كشف حساب العميل والقيود المالية إذا تم إدخال مبالغ ولم يكن له كشف حساب مسبق
    const totalNum = Number(body.Total) || 0;
    const paidNum = Number(body.Paid) || 0;
    if (resolvedClientId && (totalNum > 0 || paidNum > 0)) {
      const existingStatement = await prisma.clientAccountStatement.findFirst({
        where: { orderId },
        select: { id: true },
      });
      if (!existingStatement) {
        const officeName = targetMaid?.officeName || targetMaid?.office?.office || '';
        const statement = await prisma.clientAccountStatement.create({
          data: {
            clientId: resolvedClientId,
            orderId,
            contractNumber: `ORD-${orderId}`,
            officeName,
            totalRevenue: paidNum,
            totalExpenses: 0,
            netAmount: paidNum,
            contractStatus: waiter.bookingstatus,
            notes: 'تم اضافتها تلقائيا عند قبول واعتماد طلب الموقع',
          },
        });

        await prisma.clientAccountEntry.create({
          data: {
            statementId: statement.id,
            date: new Date(),
            description: 'فاتورة التعاقد',
            debit: totalNum,
            credit: 0,
            balance: totalNum,
            entryType: 'invoice',
          },
        });

        if (paidNum > 0) {
          const isFullPayment = paidNum === totalNum;
          await prisma.clientAccountEntry.create({
            data: {
              statementId: statement.id,
              date: new Date(),
              description: isFullPayment ? 'سداد كامل' : 'دفعة أولى',
              debit: 0,
              credit: paidNum,
              balance: paidNum,
              entryType: 'payment',
            },
          });
        }
      }
    }

    const tokenId = Number((token as any)?.id);
    if (tokenId && !Number.isNaN(tokenId)) {
      await prisma.systemUserLogs.create({
        data: {
          userId: tokenId,
          actionType: 'create',
          beneficiary: resolvedClientName || targetMaid?.Name || 'order',
          BeneficiaryId: waiter.id,
          pageRoute: '/admin/neworders',
          action: `قبول واعتماد الطلب رقم ${waiter.id}`,
          details: `تم قبول واعتماد طلب الموقع للعميل (${resolvedClientName || 'غير محدد'}) — الفئة: ${resolvedFeeCategory}`,
        },
      });
      if (resolvedHomemaidId) {
        await prisma.logs.create({
          data: {
            Details: `قبول واعتماد طلب الموقع رقم ${waiter.id}`,
            homemaidId: resolvedHomemaidId,
            userId: (token as any)?.username || 'system',
            Status: 'قبول طلب موقع',
          },
        });
      }
    }

    return res.status(200).json(waiter);
  } catch (error: any) {
    console.error('Error confirming website request:', error);
    return res.status(500).json({ message: error?.message || 'Internal Server Error' });
  }
}
