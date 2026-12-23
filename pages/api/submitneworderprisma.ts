import '../../lib/loggers';
import { Prisma } from "@prisma/client";
import type { NextApiRequest, NextApiResponse } from "next";
import prisma from "./globalprisma";
import eventBus from "lib/eventBus";
import { jwtDecode } from "jwt-decode";
import cookie from "cookie";
import {
  evaluateBookingGenderQuota,
  parseConfirmGenderQuotaWarning,
  REQUIRES_GENDER_QUOTA_CONFIRMATION,
} from "../../lib/bookingGenderQuota";
import { sendOrderNotifications, sendAccountingReviewNotification } from "lib/notificationsHelper";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ message: "Method Not Allowed" });
  }

  const {
    ClientName,
    PhoneNumber,
    HomemaidId,
    address,
    nationalId,
    age,
    clientphonenumber,
    PaymentMethod,
    Name,
    typeOfContract,
    Passportnumber,
    maritalstatus,
    email,
    orderDocument,
    contract,
    Nationality,
    Religion,
    city,
    externalOfficeStatus,
    ExperienceYears,
    Paid,
    Total,
    clientID,
    visaId,
    AmountWithoutTax,
    TaxAmount,
    InsuranceAmount,
    PromissoryNoteAmount,
    transferReceipt,
    isNamedWorker,
    workerFeeCategory
  } = req.body;

  try {
    // ✅ حذف الطلبات الملغاة أو المرفوضة المرتبطة بالعاملة
    const cancelledOrRejectedOrders = await prisma.neworder.findMany({
      where: { 
        HomeMaid: { id: HomemaidId },
        bookingstatus: {
          in: ['cancelled', 'rejected']
        }
      },
      include: {
        arrivals: true
      }
    });

    // حذف arrivallist المرتبطة بهذه الطلبات ثم حذف الطلبات نفسها
    if (cancelledOrRejectedOrders.length > 0) {
      await prisma.$transaction(async (tx) => {
        for (const order of cancelledOrRejectedOrders) {
          // حذف arrivallist المرتبطة بالطلب
          if (order.arrivals && order.arrivals.length > 0) {
            await tx.arrivallist.deleteMany({
              where: { OrderId: order.id }
            });
          }
          // حذف الطلب
          await tx.neworder.delete({
            where: { id: order.id }
          });
        }
      });
    }

    // ✅ تحقق من الحجز المسبق (استثناء الطلبات الملغاة أو المرفوضة)
    const existingOrder = await prisma.neworder.findFirst({
      where: { 
        HomeMaid: { id: HomemaidId },
        bookingstatus: {
          notIn: ['cancelled', 'rejected']
        }
      },
    });

    if (existingOrder) {
      return res.status(400).json({ message: "العاملة محجوزة بالفعل" });
    }

    const confirmGenderQuota = parseConfirmGenderQuotaWarning(req.body);
    const quotaEval = await evaluateBookingGenderQuota(prisma, Number(HomemaidId));
    if (!quotaEval.ok && quotaEval.hardBlock) {
      return res.status(400).json({ message: quotaEval.message });
    }
    if (!quotaEval.ok && !quotaEval.hardBlock && !confirmGenderQuota) {
      return res.status(200).json({
        [REQUIRES_GENDER_QUOTA_CONFIRMATION]: true,
        message: quotaEval.message,
      });
    }

    const totalNum = Number(Total);
    const paidNumInput = Number(Paid);
    const withoutTaxNum = AmountWithoutTax !== undefined && AmountWithoutTax !== null && AmountWithoutTax !== '' ? Number(AmountWithoutTax) : null;
    const taxNum = TaxAmount !== undefined && TaxAmount !== null && TaxAmount !== '' ? Number(TaxAmount) : null;

    if (isNaN(totalNum) || totalNum <= 0) {
      return res.status(400).json({ message: "المبلغ الكامل يجب أن يكون رقمًا إيجابيًا" });
    }
    if (withoutTaxNum !== null && (isNaN(withoutTaxNum) || withoutTaxNum < 0)) {
      return res.status(400).json({ message: "المبلغ بدون ضريبة يجب أن يكون رقمًا غير سالب" });
    }
    if (taxNum !== null && (isNaN(taxNum) || taxNum < 0)) {
      return res.status(400).json({ message: "قيمة الضريبة المضافة يجب أن تكون رقمًا غير سالب" });
    }
    if (withoutTaxNum !== null && withoutTaxNum > 0 && totalNum < withoutTaxNum) {
      return res.status(400).json({ message: "المبلغ الكامل لا يمكن أن يكون أقل من المبلغ بدون ضريبة" });
    }
    if (isNaN(paidNumInput) || paidNumInput < 0 || paidNumInput > totalNum) {
      return res.status(400).json({ message: "المبلغ المدفوع يجب أن يكون بين 0 والمبلغ الكامل" });
    }

    if (PaymentMethod !== 'cash' && PaymentMethod !== 'كاش') {
      if (paidNumInput <= 0) {
        return res.status(400).json({ message: "في حالة التقسيط، يجب أن يكون المبلغ المدفوع أكبر من صفر" });
      }
      if (paidNumInput >= totalNum) {
        return res.status(400).json({ message: "في حالة التقسيط، يجب أن يكون المبلغ المدفوع أقل من المبلغ الكامل" });
      }
      if (InsuranceAmount === undefined || InsuranceAmount === null || InsuranceAmount === '') {
        return res.status(400).json({ message: "مبلغ التأمين إجباري لطرق الدفع غير الكاش" });
      }
      const insNum = Number(InsuranceAmount);
      if (isNaN(insNum) || insNum < 0 || insNum > totalNum) {
        return res.status(400).json({ message: "مبلغ التأمين يجب أن يكون بين 0 والمبلغ الكامل للعقد" });
      }
      if (PromissoryNoteAmount !== undefined && PromissoryNoteAmount !== null && PromissoryNoteAmount !== '') {
        const pnaNum = Number(PromissoryNoteAmount);
        if (isNaN(pnaNum) || pnaNum < 0 || pnaNum > totalNum) {
          return res.status(400).json({ message: "قيمة سند لأمر يجب أن تكون بين 0 والمبلغ الكامل للعقد" });
        }
      }
      if (!orderDocument) {
        return res.status(400).json({ message: "ملف سند لأمر إجباري لطرق الدفع غير الكاش" });
      }
      if (!transferReceipt) {
        return res.status(400).json({ message: "مرفق إيصال الحوالة إجباري لطرق الدفع غير الكاش" });
      }
    } else if (paidNumInput !== totalNum) {
      return res.status(400).json({ message: "في حالة الدفع دفعة واحدة، يجب أن يكون المبلغ المدفوع مساويًا للمبلغ الكامل ولا يوجد مبلغ متبقي" });
    }

    // ✅ التحقق من وجود التأشيرة وأنها متاحة
    if (!visaId) {
      return res.status(400).json({ message: "يجب اختيار تأشيرة للطلب" });
    }

    const selectedVisa = await prisma.visa.findUnique({
      where: { id: Number(visaId) },
      include: {
        orders: {
          where: {
            bookingstatus: {
              notIn: ['cancelled', 'rejected', 'delivered']
            }
          }
        }
      }
    });

    if (!selectedVisa) {
      return res.status(400).json({ message: "التأشيرة المحددة غير موجودة" });
    }

    // التحقق من أن التأشيرة تابعة للعميل
    if (selectedVisa.clientID !== Number(clientID)) {
      return res.status(400).json({ message: "التأشيرة المحددة غير تابعة للعميل" });
    }

    // التحقق من أن التأشيرة غير مرتبطة بطلب آخر نشط
    if (selectedVisa.orders && selectedVisa.orders.length > 0) {
      return res.status(400).json({ message: "التأشيرة مرتبطة بطلب آخر بالفعل" });
    }

    // التحقق من أن جنسية التأشيرة تطابق جنسية العاملة
    if (selectedVisa.nationality !== Nationality) {
      return res.status(400).json({ 
        message: `التأشيرة المحددة لا تطابق جنسية العاملة. التأشيرة: ${selectedVisa.nationality}، العاملة: ${Nationality}` 
      });
    }
    // ✅ التحقق مما إذا كانت العاملة غير لائقة طبياً وإعادة تنشيطها تلقائياً
    if (HomemaidId) {
      const targetMaid = await prisma.homemaid.findUnique({
        where: { id: Number(HomemaidId) }
      });
      if (targetMaid && (targetMaid.bookingstatus === 'غير لائقة طبيا' || targetMaid.bookingstatus === 'غير لائقة طبياً')) {
        await prisma.homemaid.update({
          where: { id: Number(HomemaidId) },
          data: {
            bookingstatus: '',
            isApproved: true,
          }
        });
        // فك تشفير التوكن لتسجيل اسم الموظف
        let userName = 'system';
        try {
          const cookieHeader = req.headers?.cookie || "";
          const cookies = cookieHeader ? cookie.parse(cookieHeader) : {};
          const decoded = cookies.authToken ? jwtDecode(cookies.authToken) as any : null;
          userName = decoded?.username || userName;
        } catch (_) {}

        await prisma.logs.create({
          data: {
            Status: 'إعادة تنشيط تلقائي',
            Details: `تمت إعادة تنشيط العاملة تلقائياً عند ربطها بالطلب الجديد بعد فشل فحصها الطبي السابق`,
            userId: userName,
            homemaidId: Number(HomemaidId),
          }
        });
      }
    }

    const installmentsCount = PaymentMethod === 'cash' || PaymentMethod === 'كاش' ? 1
      : PaymentMethod === 'two-installments' || PaymentMethod === 'دفعتين' ? 2
      : PaymentMethod === 'three-installments' || PaymentMethod === 'ثلاث دفعات' || PaymentMethod === 'ثلاثة دفعات' ? 3
      : null;

    const result = await prisma.neworder.create({
      include: { client: true },
      data: {
        HomemaidIdCopy: HomemaidId,
        ExperienceYears: ExperienceYears + "",
        Nationality,
        bookingstatus: "pending_external_office",
        Passportnumber,
        PaymentMethod,
        Installments: installmentsCount,
        typeOfContract,
        Name,
        ClientName,
        clientphonenumber,
        Religion,
        PhoneNumber,
        orderDocument: orderDocument || null,
        transferReceipt: (PaymentMethod !== 'cash' && PaymentMethod !== 'كاش') ? (transferReceipt || null) : null,
        contract: contract || null,
        ages: age + "",
        paid: Paid == null ? undefined : Number(Paid),
        Total: Total == null ? undefined : Number(Total),
        AmountWithoutTax: AmountWithoutTax == null ? undefined : Number(AmountWithoutTax),
        TaxAmount: TaxAmount == null ? undefined : Number(TaxAmount),
        InsuranceAmount: (PaymentMethod !== 'cash' && PaymentMethod !== 'كاش' && InsuranceAmount !== undefined && InsuranceAmount !== '') ? Number(InsuranceAmount) : null,
        PromissoryNoteAmount: (PaymentMethod !== 'cash' && PaymentMethod !== 'كاش' && PromissoryNoteAmount !== undefined && PromissoryNoteAmount !== '') ? Number(PromissoryNoteAmount) : null,
        isNamedWorker: Boolean(isNamedWorker),
        workerFeeCategory: typeof workerFeeCategory === 'string' && workerFeeCategory.trim() ? workerFeeCategory.trim() : null,
        visa: {
          connect: {
            id: Number(visaId)
          }
        },
        client: {
          connect: {
            id:Number(clientID),
            
          },
        },
        HomeMaid: { connect: { id: HomemaidId } },
      } as any,
    });

    // Save a frozen snapshot of the office's current feeSettings on the new order
    if (HomemaidId) {
      try {
        const hm = await prisma.homemaid.findUnique({
          where: { id: Number(HomemaidId) },
          select: { officeName: true, office: { select: { id: true } } },
        });
        let targetOfficeId = hm?.office?.id ? Number(hm.office.id) : null;
        if (!targetOfficeId && hm?.officeName) {
          const fo = await prisma.offices.findFirst({
            where: { office: hm.officeName },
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
              result.id
            );
          }
        }
      } catch (snapErr) {
        console.warn('officeFeeSnapshot warning:', snapErr);
      }
    }

    // ✅ تحضير البيانات للخلفية قبل setImmediate
    let token: any = null;
    try {
      const cookieHeader = req.headers?.cookie || "";
      const cookies = cookieHeader ? cookie.parse(cookieHeader) : {};
      token = cookies.authToken ? jwtDecode(cookies.authToken) as any : null;
    } catch (parseError) {
      // إذا فشل تحليل الكوكيز، نتابع بدون token
      console.error("Error parsing cookies/token:", parseError);
    }

    // ✅ أرسل الاستجابة للمستخدم بسرعة
    res.status(200).json(result);

    // ✅ تنفيذ باقي العمليات في الخلفية (بدون تعطيل الرد)
    setImmediate(async () => {
      try {

        // جلب بيانات العاملة لمعلومات المكتب
        const homemaid = await prisma.homemaid.findUnique({
          where: { id: HomemaidId },
          include: { office: true },
        });

        const officeName = homemaid?.officeName || homemaid?.office?.office || '';

        // ✅ تنفيذ العمليات المتعددة بالتوازي لتحسين الأداء
        const [arrivallist, statement] = await Promise.all([
          prisma.arrivallist.create({
            data: {
              SponsorName: ClientName,
              PassportNumber: Passportnumber,
              Order: { connect: { id: result.id } },
            },
          }),
          prisma.clientAccountStatement.create({
            data: {
              clientId: Number(result.client?.id),
              orderId: Number(result.id),
              contractNumber: `ORD-${result.id}`,
              officeName,
              totalRevenue: Number(Paid),
              totalExpenses: 0,
              netAmount: Number(Paid),
              contractStatus: result.bookingstatus,
              notes: 'تم اضافتها تلقائيا خلال عملية اضافة الطلب',
            },
          }),
        ]);

        // ✅ 1. إنشاء قيد فاتورة التعاقد (مدين)
        await prisma.clientAccountEntry.create({
          data: {
            statementId: statement.id,
            date: new Date(),
            description: 'فاتورة التعاقد',
            debit: Number(Total) || 0,
            credit: 0,
            balance: Number(Total) || 0,
            entryType: 'invoice',
          },
        });

        // ✅ 2. إنشاء قيد السداد (دائن) في حال وجود مبلغ مدفوع
        const paidNum = Number(Paid) || 0;
        if (paidNum > 0) {
          const isFullPayment = paidNum === (Number(Total) || 0);
          const paymentDescription = isFullPayment ? 'سداد كامل' : 'دفعة أولى';
          await prisma.clientAccountEntry.create({
            data: {
              statementId: statement.id,
              date: new Date(),
              description: paymentDescription,
              debit: 0,
              credit: paidNum,
              balance: paidNum,
              entryType: 'payment',
            },
          });
        }

        // ✅ تسجيل الحدث في EventBus
        if (token) {
          eventBus.emit('ACTION', {
            type: 'تسجيل طلب جديد رقم ' + result.id,
            actionType: 'create',
            BeneficiaryId: result.id,
            beneficiary: result.ClientName || 'order',
            pageRoute: '/admin/order-form',
            details: `تم إنشاء طلب جديد رقم ${result.id}${result.ClientName ? ` للعميل (${result.ClientName})` : ''}`,
            userId: Number(token.id),
          });

          // ✅ حفظ سجل في logs
          await prisma.logs.create({
            data: {
              Details: 'تسجيل طلب جديد رقم ' + result.id,
              homemaidId: result.HomemaidId,
              userId: token.username,
              Status: "طلب جديد",
            },
          });
        }
        
        // إرسال الإشعارات بناءً على الصلاحيات
        await sendOrderNotifications(
          result.id,
          result.ClientName || 'عميل',
          result.HomemaidId || '',
          (res.socket as any)?.server?.io
        );

        // إرسال إشعار للمحاسبين لترحيل القيد المالي
        await sendAccountingReviewNotification(
          result.id,
          (res.socket as any)?.server?.io
        );

      } catch (err) {
        console.error("Error in background processing:", err);
      }
    });

  } catch (error: unknown) {
    console.error("Error in creating new order:", error);

    // ✅ التحقق من أن الاستجابة لم يتم إرسالها بعد
    if (res.headersSent) {
      console.error("Response already sent, cannot send error response");
      return;
    }

    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") {
        console.log(error);
        return res.status(400).json({
          message: "البيانات التي تحاول إدخالها قد تكون مسجلة بالفعل",
          details: error.meta,
        });
      } else if (error.code === "P2003") {
        return res.status(400).json({
          message: "خطأ في الربط ببيانات أخرى. يرجى التحقق من البيانات المرتبطة.",
          details: error.meta,
        });
      }
      return res.status(500).json({
        message: "خطأ في الاتصال بقاعدة البيانات",
        details: (error as Error).message,
      });
    }

    if (error instanceof Prisma.PrismaClientValidationError) {
      return res.status(400).json({
        message: "عدم تطابق في البيانات المدخلة",
        details: (error as Error).message,
      });
    }

    res.status(500).json({
      message: "حدث خطأ غير متوقع.",
      details: (error as Error).message,
    });
  }
}
