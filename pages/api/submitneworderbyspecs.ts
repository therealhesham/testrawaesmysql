import type { NextApiRequest, NextApiResponse } from "next";
import prisma from "../../lib/prisma";
import { jwtDecode } from "jwt-decode";
import {
  evaluateBookingGenderQuota,
  parseConfirmGenderQuotaWarning,
  REQUIRES_GENDER_QUOTA_CONFIRMATION,
} from "../../lib/bookingGenderQuota";
import { sendOrderNotifications, sendAccountingReviewNotification } from "../../lib/notificationsHelper";

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== "POST") {
    return res.status(405).json({ message: "Method Not Allowed" });
  }

  const {
    clientID,
    ClientName,
    PhoneNumber,
    Nationalitycopy,
    Religion,
    PaymentMethod,
    Total,
    Paid,
    Remaining,
    age,
    ExperienceYears,
    notes,
    orderDocument,
    contract,
    HomemaidId, // This is the homemaid ID from the form (mapped from selectedHomemaidId)
    selectedHomemaidId, // Fallback for direct form submission
    isNamedWorker,
    workerFeeCategory,
  } = req.body;

  console.log('Submitting specs order data:', req.body);
  console.log('Age received (for search only):', age);
  console.log('Age type:', typeof age);

  try {
    // Use the correct homemaid ID (either HomemaidId or selectedHomemaidId)
    const homemaidId = HomemaidId || selectedHomemaidId;
    
    // Check if homemaid is already booked (only if a homemaid is selected)
    if (homemaidId) {
      const existingOrder = await prisma.neworder.findFirst({
        where: { 
          HomemaidId: homemaidId,
          bookingstatus: { not: "cancelled" } // Don't consider cancelled orders
        },
      });

      if (existingOrder) {
        return res.status(400).json({
          message: "العاملة محجوزة بالفعل",
        });
      }

      const confirmGenderQuota = parseConfirmGenderQuotaWarning(req.body);
      const quotaEval = await evaluateBookingGenderQuota(prisma, Number(homemaidId));
      if (!quotaEval.ok && quotaEval.hardBlock) {
        return res.status(400).json({ message: quotaEval.message });
      }
      if (!quotaEval.ok && !quotaEval.hardBlock && !confirmGenderQuota) {
        return res.status(200).json({
          [REQUIRES_GENDER_QUOTA_CONFIRMATION]: true,
          message: quotaEval.message,
        });
      }
    }

    if (PaymentMethod !== 'cash' && PaymentMethod !== 'كاش') {
      if (!orderDocument) {
        return res.status(400).json({ message: "ملف سند لأمر إجباري لطرق الدفع غير الكاش" });
      }
    }

    // Get user info from token for logging
    const cookieHeader = req.headers.cookie;
    let cookies: { [key: string]: string } = {};
    if (cookieHeader) {
      cookieHeader.split(";").forEach((cookie) => {
        const [key, value] = cookie.trim().split("=");
        cookies[key] = decodeURIComponent(value);
      });
    }

    let userId = null;
    let username = null;
    try {
      const token = jwtDecode(cookies.authToken) as any;
      userId = token.id;
      username = token.username;
    } catch (error) {
      console.log('No valid token found, proceeding without user info');
    }

    const installmentsCount = PaymentMethod === 'cash' || PaymentMethod === 'كاش' ? 1
      : PaymentMethod === 'two-installments' || PaymentMethod === 'دفعتين' ? 2
      : PaymentMethod === 'three-installments' || PaymentMethod === 'ثلاث دفعات' || PaymentMethod === 'ثلاثة دفعات' ? 3
      : null;

    // Create the order (age is only used for search, not stored)
    const orderData: any = {
      ClientName,
      PhoneNumber,
      Nationalitycopy,
      Religion,
      PaymentMethod,
      Installments: installmentsCount,
      typeOfContract: "recruitment",
      Total: Total ? Number(Total) : 0,
      paid: Paid ? Number(Paid) : 0,
      // age is only used for search, not stored in order
      ExperienceYears: ExperienceYears ? ExperienceYears.toString() : "",
      notes: notes || "", // Using the new notes field from schema
      orderDocument: orderDocument || "",
      contract: contract || "",
      bookingstatus: "pending_external_office",
      clientID: clientID ? Number(clientID) : null,
      isNamedWorker: Boolean(isNamedWorker),
      workerFeeCategory:
        typeof workerFeeCategory === 'string' && workerFeeCategory.trim()
          ? workerFeeCategory.trim()
          : null,
    };

    // Add homemaid connection if one is selected
    if (homemaidId) {
      orderData.HomemaidId = homemaidId;
      orderData.HomemaidIdCopy = homemaidId;
    }

    // Reactivate if medically unfit
    if (homemaidId) {
      const targetMaid = await prisma.homemaid.findUnique({
        where: { id: Number(homemaidId) }
      });
      if (targetMaid && (targetMaid.bookingstatus === 'غير لائقة طبيا' || targetMaid.bookingstatus === 'غير لائقة طبياً')) {
        await prisma.homemaid.update({
          where: { id: Number(homemaidId) },
          data: {
            bookingstatus: '',
            isApproved: true,
          }
        });
        
        let userName = 'system';
        try {
          const cookieHeader = req.headers.cookie;
          let cookies: { [key: string]: string } = {};
          if (cookieHeader) {
            cookieHeader.split(";").forEach((cookie) => {
              const [key, value] = cookie.trim().split("=");
              cookies[key] = decodeURIComponent(value);
            });
          }
          const decoded = cookies.authToken ? jwtDecode(cookies.authToken) as any : null;
          userName = decoded?.username || userName;
        } catch (_) {}

        await prisma.logs.create({
          data: {
            Status: 'إعادة تنشيط تلقائي',
            Details: `تمت إعادة تنشيط العاملة تلقائياً عند ربطها بالطلب الجديد بعد فشل فحصها الطبي السابق`,
            userId: userName,
            homemaidId: Number(homemaidId),
          }
        });
      }
    }

    const result = await prisma.neworder.create({
      data: orderData,
      include: {
        client: true,
        HomeMaid: true,
      },
    });

    // Save officeFeeSnapshot on the order so the agreement at creation time is preserved
    if (homemaidId) {
      try {
        const maidRow = await prisma.homemaid.findUnique({
          where: { id: Number(homemaidId) },
          select: { officeName: true, office: { select: { id: true, office: true } } },
        });
        const resolvedOfficeId = maidRow?.office?.id || null;
        const resolvedOfficeName = maidRow?.office?.office || maidRow?.officeName || '';
        const officeRows: any[] = resolvedOfficeId
          ? await (prisma as any).$queryRawUnsafe(
              'SELECT feeSettings FROM offices WHERE id = ? LIMIT 1',
              resolvedOfficeId
            )
          : resolvedOfficeName
            ? await (prisma as any).$queryRawUnsafe(
                'SELECT feeSettings FROM offices WHERE office = ? LIMIT 1',
                resolvedOfficeName
              )
            : [];
        const rawFee = officeRows?.[0]?.feeSettings;
        if (rawFee != null) {
          const snapshotStr = typeof rawFee === 'string' ? rawFee : JSON.stringify(rawFee);
          await (prisma as any).$executeRawUnsafe(
            'UPDATE neworder SET officeFeeSnapshot = ? WHERE id = ?',
            snapshotStr,
            result.id
          );
        }
      } catch (snapErr) {
        console.warn('officeFeeSnapshot warning (specs):', snapErr);
      }
    }


     await prisma.arrivallist.create({
      data: {
        // OrderId:id,
        // SponsorName,
        // HomemaidName,
        // PassportNumber,


        Order: { connect: { id:result.id } },
      },
    });


    try{
    // Log the action if user is authenticated
    if (userId) {
      await prisma.logs.create({
        data: {
          Status: "إنشاء طلب جديد حسب المواصفات",
          Details: `تم إنشاء طلب رقم ${result.id} للعميل ${ClientName}`,
          userId: username,
          homemaidId: homemaidId ? Number(homemaidId) : null,
          },
        });
      await prisma.systemUserLogs.create({
        data: {
          userId: Number(userId),
          actionType: "create",
          beneficiary: ClientName || "order",
          BeneficiaryId: result.id,
          pageRoute: "/admin/order-form",
          action: `تسجيل طلب جديد حسب المواصفات رقم ${result.id}`,
          details: `تم إنشاء طلب رقم ${result.id} للعميل ${ClientName || ""}`,
        },
      });
    }
    } catch (error: any) {
      console.error("Error creating log:", error);
    }
  
    // إرسال الإشعارات
    try {
      sendOrderNotifications(
        result.id,
        ClientName || "عميل خارجي",
        homemaidId || "",
        (res.socket as any)?.server?.io
      ).catch((e: any) => console.error("Error in background notifications", e));

      if (Number(Total) > 0) {
        sendAccountingReviewNotification(
          result.id,
          (res.socket as any)?.server?.io
        ).catch((e: any) => console.error("Error in accounting review notification", e));
      }
    } catch (notifError) {
      console.error("Error importing/sending notifications", notifError);
    }

    res.status(200).json({
      success: true,
      message: "تم إضافة الطلب بنجاح",
      orderId: result.id,
    });
  } catch (error: any) {
    console.error("Error creating order:", error);
    res.status(500).json({
      success: false,
      message: "حدث خطأ أثناء إضافة الطلب",
      error: error.message,
    });
  }
}