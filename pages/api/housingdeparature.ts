import type { NextApiRequest, NextApiResponse } from "next";
import { Prisma } from "@prisma/client";
import prisma from "./globalprisma";
import { jwtDecode } from "jwt-decode";
import { getPageTitleArabic } from "lib/pageTitleHelper";
import { parseFlightDateTime, processDueScheduledDepartures } from "lib/housingDepartureHelper";
import { triggerOfficeFeeRefundForDeportation } from "lib/officeFeeAccrual";

// Helper function to get user info from cookies
const getUserFromCookies = (req: NextApiRequest) => {
  try {
    let tokenStr = req.cookies?.authToken;
    if (!tokenStr && req.headers.cookie) {
      const match = req.headers.cookie.match(/(?:^|;\s*)authToken=([^;]+)/);
      if (match) tokenStr = decodeURIComponent(match[1]);
    }
    if (!tokenStr && req.headers.authorization?.startsWith('Bearer ')) {
      tokenStr = req.headers.authorization.substring(7);
    }
    
    if (tokenStr) {
      const token = jwtDecode(tokenStr) as any;
      return { userId: Number(token.id) || null, username: token.username || 'غير محدد' };
    }
  } catch (error) {
    console.error('Error decoding token:', error);
  }
  
  return { userId: null, username: 'غير محدد' };
};

async function getValidLogUsername(req: NextApiRequest): Promise<string | null> {
  const userInfo = getUserFromCookies(req);
  if (!userInfo.userId && (!userInfo.username || userInfo.username === 'غير محدد' || userInfo.username === 'النظام')) {
    return null;
  }
  try {
    const user = await prisma.user.findFirst({
      where: {
        OR: [
          ...(userInfo.userId ? [{ id: userInfo.userId }] : []),
          ...(userInfo.username && userInfo.username !== 'غير محدد' && userInfo.username !== 'النظام' ? [{ username: userInfo.username }] : []),
        ],
      },
      select: { username: true },
    });
    return user?.username || (userInfo.username !== 'غير محدد' && userInfo.username !== 'النظام' ? userInfo.username : null);
  } catch {
    return userInfo.username !== 'غير محدد' && userInfo.username !== 'النظام' ? userInfo.username : null;
  }
}

// دالة مساعدة لحفظ التعديلات في systemUserLogs
async function logToSystemLogs(
  userId: number,
  actionType: string,
  action: string,
  beneficiary: string,
  beneficiaryId: number,
  pageRoute: string
) {
  try {
    // الحصول على عنوان الصفحة بالعربي
    const pageTitle = getPageTitleArabic(pageRoute);
    
    // إضافة عنوان الصفحة إلى action إذا كان موجوداً
    let actionText = action || '';
    if (pageTitle && actionText) {
      actionText = `${pageTitle} - ${actionText}`;
    } else if (pageTitle) {
      actionText = pageTitle;
    }
    try{
    await prisma.logs.create({
      data: {
Details:actionText,
reason:"مغادرة السكن",
Status:"مغادرة السكن",
      } 
    });

    }catch(error){
      console.error('❌ خطأ في حفظ السجل في logs:', error);
    }
    await prisma.systemUserLogs.create({
      data: {
        userId,
        actionType,
        action: actionText,
        beneficiary,
        BeneficiaryId: beneficiaryId,
        pageRoute,
        details: pageTitle || null,
      } as any,
    });
    console.log('✅ تم حفظ السجل في systemUserLogs:', actionText);
  } catch (error) {
    console.error('❌ خطأ في حفظ السجل في systemUserLogs:', error);
  }
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method === "GET") {
    // تسجيل عملية العرض في systemlogs
    const deparatureReasonFilter =
      typeof req.query.deparatureReason === 'string' ? req.query.deparatureReason.trim() : '';

    const userInfo = getUserFromCookies(req);
    if (userInfo.userId) {
      await logToSystemLogs(
        userInfo.userId,
        'view',
        deparatureReasonFilter
          ? `عرض عاملات غادرن السكن (سبب المغادرة: ${deparatureReasonFilter})`
          : 'عرض قائمة العاملات المغادرات',
        '',
        0,
        deparatureReasonFilter
          ? '/admin/housing_departed_transfer_sponsorship'
          : '/admin/housedarrivals'
      );
    }

    try {
      // Auto-execute any scheduled departures whose flight departure time has arrived
      await processDueScheduledDepartures();

      const { 
        page = 1, 
        pageSize: queryPageSize = 10,
        sortKey, 
        sortDirection, 
        contractType,
        Name,
        Passportnumber,
        id,
        location,
        houseentrydate,
        reason,
        section = 'temporary', // 'temporary' | 'permanent' | 'all'
        departureCategory = 'temp_all',
        nationality,
        fromDate,
        toDate,
        foreignOffice,
        followUpStatus, // 'all' | 'overdue' | 'active'
      } = req.query;
      const pageSize = Math.max(1, parseInt(queryPageSize as string, 10) || 10);
      const pageNumber = Math.max(1, parseInt(page as string, 10) || 1);

      // Global search string
      const searchString = (Name as string) || (Passportnumber as string) || "";

      const orderFilters: any = searchString || id || contractType || foreignOffice || nationality
        ? {
            ...(searchString && {
              OR: [
                { Name: { contains: searchString } },
                { Passportnumber: { contains: searchString } },
                { phone: { contains: searchString } },
                { NewOrder: { some: { ClientName: { contains: searchString } } } },
                { NewOrder: { some: { nationalId: { contains: searchString } } } },
                { NewOrder: { some: { client: { fullname: { contains: searchString } } } } },
                { NewOrder: { some: { client: { nationalId: { contains: searchString } } } } },
                { transferSponsorShips: { NewClient: { fullname: { contains: searchString } } } },
                { transferSponsorShips: { NewClient: { nationalId: { contains: searchString } } } },
                { transferSponsorShips: { OldClient: { fullname: { contains: searchString } } } },
                { transferSponsorShips: { OldClient: { nationalId: { contains: searchString } } } },
              ]
            }),
            ...(id && { id: { equals: Number(id) } }),
            ...(contractType && {
              NewOrder: {
                some: { typeOfContract: contractType as string },
              },
            }),
            ...(foreignOffice && {
              officeId: { equals: Number(foreignOffice) },
            }),
            ...(nationality && {
              OR: [
                { Nationalitycopy: { contains: String(nationality).trim() } },
                { office: { Country: { contains: String(nationality).trim() } } },
              ],
            }),
          }
        : undefined;

      // Build robust AND conditions array
      const andConditions: any[] = [
        { deparatureHousingDate: { not: null } },
        {
          OR: [
            orderFilters
              ? { homeMaid_id: { not: null }, Order: orderFilters }
              : { homeMaid_id: { not: null } },
            {
              externalHomedmaidId: { not: null },
              ...((contractType || searchString || nationality) && {
                externalHomedmaid: {
                  ...(contractType && { type: contractType as string }),
                  ...(nationality && { nationality: { contains: String(nationality).trim() } }),
                  ...(searchString && {
                    OR: [
                      { name: { contains: searchString } },
                      { passportNumber: { contains: searchString } },
                      { phone: { contains: searchString } },
                      { Client: { fullname: { contains: searchString } } },
                      { Client: { nationalId: { contains: searchString } } },
                    ],
                  }),
                },
              }),
            },
            ...(searchString ? [
              { transferSponsorshipData: { path: '$.newSponsorId', string_contains: searchString } },
              { transferSponsorshipData: { path: '$.newSponsorNationalId', string_contains: searchString } },
              { transferSponsorshipData: { path: '$.oldSponsorId', string_contains: searchString } },
            ] : []),
          ],
        },
      ];

      if (deparatureReasonFilter) {
        andConditions.push({ deparatureReason: deparatureReasonFilter });
      }
      if (location) {
        andConditions.push({ location_id: { equals: Number(location) } });
      }
      if (houseentrydate) {
        andConditions.push({ houseentrydate: { equals: new Date(houseentrydate as string) } });
      }
      if (reason) {
        andConditions.push({ deparatureReason: { contains: reason as string } });
      }
      if (fromDate || toDate) {
        const dateRangeFilter: any = {};
        if (fromDate) {
          const s = new Date(fromDate as string);
          s.setHours(0, 0, 0, 0);
          dateRangeFilter.gte = s;
        }
        if (toDate) {
          const e = new Date(toDate as string);
          e.setHours(23, 59, 59, 999);
          dateRangeFilter.lte = e;
        }
        andConditions.push({ deparatureHousingDate: dateRangeFilter });
      }

      const filters: any = {
        AND: andConditions,
      };

      // Helper classification predicates
      const isCompletedTransfer = (w: any) => {
        const reason = (w.deparatureReason || '');
        return reason.includes('تم نقل الكفالة');
      };

      const isEscapedWorker = (w: any) => {
        const reason = (w.deparatureReason || '');
        const bookingStatus = (w.Order?.bookingstatus || '');
        const hasEscapeData = Boolean(w.escapeData);
        const hasOrderEscapes = Array.isArray(w.Order?.workerEscapes) && w.Order.workerEscapes.length > 0;
        const hasNewOrderEscapes = Array.isArray(w.Order?.NewOrder?.[0]?.workerEscapes) && w.Order.NewOrder[0].workerEscapes.length > 0;
        const tsd = w.transferSponsorshipData;
        const isFailedDueToEscape = Boolean(tsd?.isFailedTrial && String(tsd?.failReason || '').includes('هروب'));
        const isStatusEscaped = tsd?.status === 'escaped' || tsd?.status === 'cancelled';
        return hasEscapeData ||
               reason.includes('هروب') ||
               bookingStatus.includes('هروب') ||
               hasOrderEscapes ||
               hasNewOrderEscapes ||
               isFailedDueToEscape ||
               isStatusEscaped;
      };

      const isTrialWorker = (w: any) => {
        return Boolean(w.transferSponsorshipData) &&
               !isCompletedTransfer(w) &&
               !isEscapedWorker(w) &&
               !w.transferSponsorshipData?.isFailedTrial;
      };

      const isMedicalWorker = (w: any) => {
        return Boolean(w.medicalDepartureData) &&
               !w.deportationData &&
               !isCompletedTransfer(w) &&
               !isEscapedWorker(w);
      };

      const isTemporaryWorker = (w: any) => isTrialWorker(w) || isMedicalWorker(w);
      const isExternalWorker = (w: any) => Boolean(w.externalHomedmaidId || w.externalHomedmaid);

      // Helper to check if a temporary worker is overdue/late
      const isOverdueTemporaryWorker = (w: any) => {
        const today = new Date();
        today.setHours(0, 0, 0, 0);

        if (isTrialWorker(w)) {
          const tsd = w.transferSponsorshipData;
          if (tsd) {
            const startDateStr = tsd.trialStartDate || w.deparatureHousingDate;
            const days = parseInt(tsd.trialPeriodDays, 10) || 0;
            const endDateStr = tsd.trialEndDate;
            if (startDateStr) {
              const startDay = new Date(startDateStr);
              startDay.setHours(0, 0, 0, 0);
              let endDay: Date;
              if (days > 0) {
                endDay = new Date(startDay);
                endDay.setDate(endDay.getDate() + days);
              } else if (endDateStr) {
                endDay = new Date(endDateStr);
                endDay.setHours(0, 0, 0, 0);
              } else {
                endDay = new Date(startDay);
              }
              return endDay.getTime() < today.getTime();
            }
          }
        }

        if (isMedicalWorker(w)) {
          const med = w.medicalDepartureData;
          if (med?.expectedReturnDate) {
            const returnDay = new Date(med.expectedReturnDate);
            returnDay.setHours(0, 0, 0, 0);
            return returnDay.getTime() < today.getTime();
          }
        }

        return false;
      };

      // Helper function to rank worker priority: 1: Trial Transfer, 2: Medical / Hospital, 3: Completed Transfer, 4: Deportation / Archive
      const getWorkerPriority = (w: any) => {
        if (isTrialWorker(w)) return 1;
        if (isMedicalWorker(w)) return 2;
        if (isCompletedTransfer(w)) return 3;
        return 4;
      };

      // Fetch all departed workers matching base search/location/contract filters
      const allDepartedWorkers = await prisma.housedworker.findMany({
        where: filters,
        include: {
          location: true,
          Order: {
            include: {
              office: true,
              workerEscapes: {
                select: {
                  id: true,
                  escapeType: true,
                  escapeDate: true,
                  status: true,
                  notes: true,
                  createdAt: true,
                },
              },
              transferSponsorShips: {
                include: {
                  NewClient: {
                    select: { id: true, fullname: true, phonenumber: true, nationalId: true, city: true },
                  },
                  OldClient: {
                    select: { id: true, fullname: true, phonenumber: true, nationalId: true, city: true },
                  },
                },
              },
              NewOrder: {
                orderBy: { createdAt: "desc" },
                take: 1,
                select: {
                  id: true,
                  clientID: true,
                  arrivals: { select: { id: true, KingdomentryDate: true, KingdomentryTime: true, GuaranteeDurationEnd: true, InternalmusanedContract: true, externalmusanedContract: true } },
                  workerEscapes: {
                    select: {
                      id: true,
                      escapeType: true,
                      escapeDate: true,
                      status: true,
                      notes: true,
                      createdAt: true,
                    },
                  },
                  typeOfContract: true,
                  ClientName: true,
                  PhoneNumber: true,
                  clientphonenumber: true,
                  nationalId: true,
                  createdAt: true,
                  client: { select: { id: true, fullname: true, nationalId: true, phonenumber: true, city: true } },
                },
              },
            },
          },
          externalHomedmaid: {
            include: {
              Client: { select: { id: true, fullname: true, nationalId: true, phonenumber: true, city: true } },
            },
          },
          HousedWorkerNotes: true,
        },
      });

      // Self-healing: if worker has recorded escape but housedworker was not updated
      for (const w of allDepartedWorkers) {
        if (isEscapedWorker(w) && !(w.deparatureReason || '').includes('هروب')) {
          const latestEscape = (w.Order as any)?.workerEscapes?.[0] || (w.Order as any)?.NewOrder?.[0]?.workerEscapes?.[0];
          const escapeType = latestEscape?.escapeType;
          const escapeReason = escapeType === 'trial_transfer' || w.transferSponsorshipData
            ? 'الهروب أثناء التجربة'
            : escapeType === 'housing'
            ? 'الهروب من السكن'
            : escapeType === 'airport'
            ? 'هروب من المطار'
            : 'الهروب من العميل';

          w.deparatureReason = escapeReason;
          w.isActive = false;
          if (!w.escapeData && latestEscape) {
            w.escapeData = {
              escapeDate: latestEscape.escapeDate,
              notes: latestEscape.notes || null,
              recordedAt: latestEscape.createdAt || new Date().toISOString(),
            };
          }
          if (w.transferSponsorshipData && !(w.transferSponsorshipData as any).isFailedTrial) {
            w.transferSponsorshipData = {
              ...(typeof w.transferSponsorshipData === 'object' ? (w.transferSponsorshipData as any) : {}),
              isFailedTrial: true,
              failReason: escapeReason,
              status: 'escaped',
            };
          }

          // Persist to database in background so it stays permanently clean
          prisma.housedworker.update({
            where: { id: w.id },
            data: {
              deparatureReason: escapeReason,
              isActive: false,
              escapeData: w.escapeData as any,
              transferSponsorshipData: w.transferSponsorshipData as any,
            },
          }).catch(err => console.error('Error auto-syncing escaped housedworker:', err));
        }
      }

      // Filter by category
      let filteredWorkers = allDepartedWorkers;

      if (departureCategory === 'temp_all' || (section === 'temporary' && departureCategory === 'all')) {
        filteredWorkers = allDepartedWorkers.filter(isTemporaryWorker);
      } else if (departureCategory === 'trial_transfer') {
        filteredWorkers = allDepartedWorkers.filter(isTrialWorker);
      } else if (departureCategory === 'medical') {
        filteredWorkers = allDepartedWorkers.filter(isMedicalWorker);
      } else if (departureCategory === 'perm_all' || (section === 'permanent' && departureCategory === 'all')) {
        filteredWorkers = allDepartedWorkers.filter((w) => !isTemporaryWorker(w));
      } else if (departureCategory === 'completed_transfer') {
        filteredWorkers = allDepartedWorkers.filter(isCompletedTransfer);
      } else if (departureCategory === 'deportation') {
        filteredWorkers = allDepartedWorkers.filter(
          (w) => !isTemporaryWorker(w) && !isCompletedTransfer(w) && !isExternalWorker(w)
        );
      } else if (departureCategory === 'external') {
        filteredWorkers = allDepartedWorkers.filter(isExternalWorker);
      }

      // Filter by followUpStatus (temporary section specific)
      if (followUpStatus === 'overdue') {
        filteredWorkers = filteredWorkers.filter(isOverdueTemporaryWorker);
      } else if (followUpStatus === 'active') {
        filteredWorkers = filteredWorkers.filter((w) => !isOverdueTemporaryWorker(w));
      }

      // Sorting
      if (!sortKey || sortKey === 'id' || sortKey === 'default') {
        filteredWorkers.sort((a: any, b: any) => {
          if (section !== 'permanent') {
            const priorityA = getWorkerPriority(a);
            const priorityB = getWorkerPriority(b);
            if (priorityA !== priorityB) {
              return priorityA - priorityB;
            }
          }
          const dateA = a.deparatureHousingDate ? new Date(a.deparatureHousingDate).getTime() : 0;
          const dateB = b.deparatureHousingDate ? new Date(b.deparatureHousingDate).getTime() : 0;
          if (dateB !== dateA) {
            return dateB - dateA;
          }
          return b.id - a.id;
        });
      } else {
        filteredWorkers.sort((a: any, b: any) => {
          let valA: any = '';
          let valB: any = '';
          if (sortKey === 'Name') {
            valA = a.Order?.Name || a.externalHomedmaid?.name || '';
            valB = b.Order?.Name || b.externalHomedmaid?.name || '';
          } else if (sortKey === 'phone') {
            valA = a.Order?.phone || a.externalHomedmaid?.phone || '';
            valB = b.Order?.phone || b.externalHomedmaid?.phone || '';
          } else if (sortKey === 'Details') {
            valA = a.Details || '';
            valB = b.Details || '';
          } else if (sortKey === 'Nationalitycopy') {
            valA = a.Order?.Nationalitycopy || a.externalHomedmaid?.nationality || '';
            valB = b.Order?.Nationalitycopy || b.externalHomedmaid?.nationality || '';
          }
          const cmp = String(valA).localeCompare(String(valB), 'ar');
          return sortDirection === 'asc' ? cmp : -cmp;
        });
      }

      const totalCount = filteredWorkers.length;
      const paginatedHousing = filteredWorkers.slice((pageNumber - 1) * pageSize, pageNumber * pageSize);

      // Counts calculation across all departed records
      const allCount = allDepartedWorkers.length;
      const trialTransferCount = allDepartedWorkers.filter(isTrialWorker).length;
      const medicalCount = allDepartedWorkers.filter(isMedicalWorker).length;
      const tempTotal = trialTransferCount + medicalCount;
      const completedTransferCount = allDepartedWorkers.filter(isCompletedTransfer).length;
      const externalCount = allDepartedWorkers.filter(isExternalWorker).length;
      const permTotal = Math.max(0, allCount - tempTotal);
      const deportationCount = Math.max(0, permTotal - completedTransferCount - externalCount);

      const sanitizedHousing = paginatedHousing.map((item: any) => {
        const { deliveryDate, ...rest } = item;
        return rest;
      });

      res.status(200).json({ 
        housing: sanitizedHousing,
        totalCount,
        totalPages: Math.ceil(totalCount / pageSize),
        counts: {
          all: allCount,
          tempTotal,
          permTotal,
          trial_transfer: trialTransferCount,
          medical: medicalCount,
          completed_transfer: completedTransferCount,
          deportation: deportationCount,
          external: externalCount,
        },
      });
    } catch (error) {
      console.error("Error fetching departed workers:", error);
      res.status(500).json({ error: "Error fetching departed workers" });
    } finally {
      await prisma.$disconnect();
    }
  } else if (req.method === "PUT") {
    console.log(req.body);
    try {
      const {
        homeMaid,
        deparatureType,
        deparatureHousingDate,
        deparatureReason,
        medicalDepartureData,
        deportationData,
        transferSponsorshipData,
      } = req.body;

      const workerIdNum = Number(homeMaid);

      // Get worker data before update
      let workerBeforeUpdate = await prisma.housedworker.findUnique({
        where: { id: workerIdNum },
        include: {
          Order: {
            select: { id: true, Name: true }
          },
          externalHomedmaid: {
            select: { id: true, name: true }
          }
        }
      });

      if (!workerBeforeUpdate) {
        workerBeforeUpdate = await prisma.housedworker.findFirst({
          where: {
            OR: [
              { homeMaid_id: workerIdNum },
              { externalHomedmaidId: workerIdNum },
            ],
          },
          orderBy: { id: 'desc' },
          include: {
            Order: {
              select: { id: true, Name: true }
            },
            externalHomedmaid: {
              select: { id: true, name: true }
            }
          }
        });
      }

      if (!workerBeforeUpdate) {
        return res.status(404).json({ error: "العاملة غير موجودة بالسكن" });
      }

      // 🌟 مسار إتمام نقل الكفالة ونقلها من المغادرة المؤقتة إلى الدائمة
      if (req.body.action === 'complete_transfer_sponsorship' || deparatureType === 'complete_transfer') {
        const completionDate = req.body.completionDate ? new Date(req.body.completionDate).toISOString() : new Date().toISOString();
        const completionNotes = req.body.notes ? String(req.body.notes).trim() : '';

        const existingTsd = (workerBeforeUpdate.transferSponsorshipData as any) || {};
        const updatedTsd = {
          ...existingTsd,
          isCompleted: true,
          completedAt: completionDate,
          completionNotes: completionNotes || undefined,
        };

        await prisma.housedworker.update({
          where: { id: workerBeforeUpdate.id },
          data: {
            deparatureReason: 'تم نقل الكفالة',
            transferSponsorshipData: updatedTsd as any,
          } as any,
        });

        const actualHomeMaidId = workerBeforeUpdate.homeMaid_id;
        if (actualHomeMaidId) {
          // Update homemaid status
          try {
            await prisma.homemaid.update({
              where: { id: actualHomeMaidId },
              data: {
                bookingstatus: 'تم نقل الكفالة',
                isApproved: false,
              },
            });
          } catch (maidErr) {
            console.error('Error updating homemaid on transfer completion:', maidErr);
          }

          // Update transferSponsorShips
          try {
            await prisma.transferSponsorShips.updateMany({
              where: { HomeMaidId: actualHomeMaidId },
              data: {
                transferStage: 'تم نقل الكفالة',
                TransferingDate: completionDate,
              },
            });
          } catch (tsErr) {
            console.error('Error updating transferSponsorShips on completion:', tsErr);
          }
        }

        const userInfo = getUserFromCookies(req);
        const workerName = workerBeforeUpdate.externalHomedmaid?.name || workerBeforeUpdate.Order?.Name || 'عاملة';

        // Add note
        try {
          const noteText = `[إتمام نقل الكفالة بنجاح]\nتم تأكيد نجاح فترة التجربة ونقل كفالة العاملة رسمياً للكفيل الجديد بتاريخ ${completionDate.split('T')[0]}.${completionNotes ? `\nالملاحظات: ${completionNotes}` : ''}`;
          await prisma.housedWorkerNotes.create({
            data: {
              notes: noteText,
              housedWorkerId: workerIdNum,
              employee: userInfo.username || 'غير محدد',
            },
          });
        } catch (noteErr) {
          console.error('Error adding note for transfer completion:', noteErr);
        }

        // Notification
        try {
          await prisma.notifications.create({
            data: {
              title: `إتمام نقل كفالة العاملة: ${workerName}`,
              message: `تم إتمام نقل كفالة العاملة (${workerName}) بنجاح وانتقالها رسمياً للكفيل الجديد.`,
              isRead: false,
            },
          });
        } catch (notifErr) {
          console.error('Error creating notification for transfer completion:', notifErr);
        }

        // Logs
        try {
          const logUsername = await getValidLogUsername(req);
          await prisma.logs.create({
            data: {
              homemaidId: actualHomeMaidId ? Number(actualHomeMaidId) : undefined,
              Details: `إتمام نقل كفالة العاملة (${workerName}) بنجاح بتاريخ ${completionDate.split('T')[0]}`,
              reason: "نقل الكفالة",
              Status: "تم نقل الكفالة",
              userId: logUsername,
            }
          });
        } catch (logErr) {
          console.error('Error creating log:', logErr);
        }

        if (userInfo.userId) {
          await logToSystemLogs(
            userInfo.userId,
            'update',
            `إتمام نقل كفالة عاملة #${workerIdNum} - ${workerName}`,
            workerName,
            workerIdNum,
            '/admin/housing-departures'
          );
        }

        return res.status(200).json({ message: "تم إتمام نقل الكفالة بنجاح ونقل العاملة إلى قسم المغادرات الدائمة" });
      }

      // Determine final departure reason and housing departure date
      let finalReason = deparatureReason || 'مغادرة السكن';
      let finalHousingDate = deparatureHousingDate ? new Date(deparatureHousingDate).toISOString() : new Date().toISOString();

      // 🏢 مسار مغادرة العاملة الخارجية المخصصة
      if (deparatureType === 'external_departure' || req.body.externalDepartureData) {
        const extData = req.body.externalDepartureData || {};
        const departurePhoto = extData.departurePhoto || (req.body as any).departurePhoto;
        const notes = extData.notes || (req.body as any).notes;

        if (!departurePhoto || !String(departurePhoto).trim()) {
          return res.status(400).json({ error: "صورة المغادرة مطلوبة بشكل إجباري للعاملة الخارجية" });
        }
        if (!notes || !String(notes).trim()) {
          return res.status(400).json({ error: "ملاحظات المغادرة مطلوبة بشكل إجباري للعاملة الخارجية" });
        }

        finalReason = deparatureReason || extData.departureReason || 'مغادرة عاملة خارجية';

        const updateData = await prisma.housedworker.update({
          where: { id: workerIdNum },
          data: {
            isActive: false,
            deparatureReason: finalReason,
            deparatureHousingDate: finalHousingDate,
            deportationData: {
              departurePhoto: String(departurePhoto).trim(),
              notes: String(notes).trim(),
              departureType: 'external_departure',
              deparatureHousingDate: finalHousingDate,
            } as any,
            checkIns: {
              updateMany: {
                where: { isActive: true },
                data: { isActive: false },
              },
            },
          } as any,
        });

        // إذا كانت مرتبطة بسجل homemaid يتم تحديث حالتها
        if (workerBeforeUpdate.homeMaid_id) {
          try {
            await prisma.homemaid.update({
              where: { id: workerBeforeUpdate.homeMaid_id },
              data: {
                bookingstatus: 'غادرت السكن',
                isApproved: false,
              },
            });
          } catch (maidErr) {
            console.error('Error updating homemaid on external departure:', maidErr);
          }
        }

        // إضافة ملاحظة في سجل الملاحظات
        const userInfo = getUserFromCookies(req);
        try {
          const noteText = `[مغادرة عاملة خارجية]\n${String(notes).trim()}\n[صورة المغادرة]: ${String(departurePhoto).trim()}`;
          await prisma.housedWorkerNotes.create({
            data: {
              notes: noteText,
              housedWorkerId: workerIdNum,
              employee: userInfo.username || 'غير محدد',
            },
          });
        } catch (noteErr) {
          console.error('Error creating note for external departure:', noteErr);
        }

        const workerName = workerBeforeUpdate.externalHomedmaid?.name || workerBeforeUpdate.Order?.Name || 'عاملة خارجية';

        // إضافة إشعار
        try {
          await prisma.notifications.create({
            data: {
              title: `مغادرة عاملة خارجية: ${workerName}`,
              message: `تم تسجيل مغادرة العاملة الخارجية (${workerName}) من السكن بنجاح.<br/>تاريخ المغادرة: ${finalHousingDate.split('T')[0]}<br/>الملاحظات: ${String(notes).trim()}`,
              isRead: false,
            },
          });
        } catch (notifErr) {
          console.error('Error creating notification for external departure:', notifErr);
        }

        // تسجيل في Logs و SystemUserLogs
        try {
          const logUsername = await getValidLogUsername(req);
          await prisma.logs.create({
            data: {
              homemaidId: workerBeforeUpdate.homeMaid_id ? Number(workerBeforeUpdate.homeMaid_id) : undefined,
              Details: `تسجيل مغادرة عاملة خارجية (${workerName}) بتاريخ ${finalHousingDate.split('T')[0]} - الملاحظات: ${String(notes).trim()}`,
              reason: "مغادرة السكن",
              Status: "مغادرة السكن",
              userId: logUsername,
            }
          });
        } catch (logErr) {
          console.error('Error creating log:', logErr);
        }

        if (userInfo.userId) {
          await logToSystemLogs(
            userInfo.userId,
            'update',
            `تسجيل مغادرة عاملة خارجية #${workerIdNum} - ${workerName} - ${finalReason}`,
            workerName,
            workerIdNum,
            '/admin/housedarrivals'
          );
        }

        return res.status(200).json({ message: "تم تسجيل مغادرة العاملة الخارجية بنجاح" });
      }

      if (deparatureType === 'medical') {
        finalReason = deparatureReason || (medicalDepartureData?.diagnosis ? `مغادرة مرضية: ${medicalDepartureData.diagnosis}` : 'مغادرة مرضية');
      } else if (deparatureType === 'deportation') {
        finalReason = deparatureReason || (deportationData?.externalReason ? `ترحيل: ${deportationData.externalReason}` : 'ترحيل العاملة');
        if (deportationData?.externaldeparatureDate) {
          finalHousingDate = new Date(deportationData.externaldeparatureDate).toISOString();
        }
      } else if (deparatureType === 'trial_transfer') {
        finalReason = deparatureReason || 'مغادرة لتجربة نقل خدمات';
      } else if (deparatureType === 'final_transfer') {
        finalReason = deparatureReason || 'مغادرة نقل خدمات';
      } else if (deparatureType === 'escape') {
        finalReason = deparatureReason || 'الهروب من السكن';
      }

      // التحقق الإلزامي: عند إرفاق تذكرة الترحيل يجب إدخال تاريخ إشعار المكتب الخارجي ومرفق إثبات الإشعار
      if (deparatureType === 'deportation' && deportationData) {
        const ddCheck = deportationData as any;
        if (ddCheck?.externalTicketFile) {
          if (!ddCheck.officeNotificationDate || !String(ddCheck.officeNotificationDate).trim()) {
            return res.status(400).json({
              error: 'يرجى تحديد تاريخ إشعار المكتب الخارجي (إلزامي عند إرفاق تذكرة الترحيل)',
            });
          }
          if (!ddCheck.officeNotificationFile || !String(ddCheck.officeNotificationFile).trim()) {
            return res.status(400).json({
              error: 'يرجى إرفاق ملف إثبات إشعار المكتب الخارجي (إلزامي عند إرفاق تذكرة الترحيل)',
            });
          }
        }
      }

      // Check if scheduled deportation is in the future
      if (deparatureType === 'deportation' && deportationData) {
        const dd = deportationData as any;
        const scheduledFlightDateTime = parseFlightDateTime(
          dd?.externaldeparatureDate,
          dd?.externaldeparatureTime
        );
        const isFutureDeportation = Boolean(
          scheduledFlightDateTime && scheduledFlightDateTime.getTime() > Date.now()
        );

        if (isFutureDeportation) {
          // Worker remains active in housing until flight departure time
          const updateData = await prisma.housedworker.update({
            where: { id: workerIdNum },
            data: {
              isActive: true,
              actionTaken: 'ترحيل',
              deparatureReason: finalReason,
              deparatureHousingDate: null,
              transferSponsorshipData: transferSponsorshipData || null,
              medicalDepartureData: medicalDepartureData || null,
              deportationData: deportationData || null,
            } as any,
          });

          const actualHomeMaidId = updateData.homeMaid_id;

          // Save flight data in arrivallist for tracking & airport delivery
          if (actualHomeMaidId) {
            try {
              const validExtDepDate = dd.externaldeparatureDate ? new Date(dd.externaldeparatureDate) : new Date();
              const validExtArrDate = dd.externalArrivalCityDate ? new Date(dd.externalArrivalCityDate) : null;

              const order = await prisma.neworder.findFirst({
                where: { HomemaidId: actualHomeMaidId },
                orderBy: { id: 'desc' },
                include: { arrivals: true },
              });

              if (order) {
                if (order.arrivals && order.arrivals.length > 0) {
                  await prisma.arrivallist.update({
                    where: { id: order.arrivals[0].id },
                    data: {
                      externaldeparatureCity: dd.externaldeparatureCity || null,
                      externaldeparatureDate: validExtDepDate,
                      externaldeparatureTime: dd.externaldeparatureTime || null,
                      externalArrivalCity: dd.externalArrivalCity || null,
                      externalArrivalCityDate: validExtArrDate,
                      externalArrivalCityTime: dd.externalArrivalCityTime || null,
                      externalTicketFile: dd.externalTicketFile || null,
                      externalReason: dd.externalReason || 'ترحيل العاملة',
                      deliveryOfficer: dd.deliveryOfficer || null,
                      Notes: dd.notes || null,
                    },
                  });
                } else {
                  await prisma.arrivallist.create({
                    data: {
                      OrderId: order.id,
                      HomemaIdnumber: actualHomeMaidId,
                      externaldeparatureCity: dd.externaldeparatureCity || null,
                      externaldeparatureDate: validExtDepDate,
                      externaldeparatureTime: dd.externaldeparatureTime || null,
                      externalArrivalCity: dd.externalArrivalCity || null,
                      externalArrivalCityDate: validExtArrDate,
                      externalArrivalCityTime: dd.externalArrivalCityTime || null,
                      externalTicketFile: dd.externalTicketFile || null,
                      externalReason: dd.externalReason || 'ترحيل العاملة',
                      deliveryOfficer: dd.deliveryOfficer || null,
                      Notes: dd.notes || null,
                    },
                  });
                }
              }
            } catch (deportErr) {
              console.error('Error linking scheduled deportation with arrivallist:', deportErr);
            }
          }

          // Log scheduled departure
          try {
            const logUsername = await getValidLogUsername(req);
            const timeFormatted = dd.externaldeparatureTime ? ` الساعة ${dd.externaldeparatureTime}` : '';
            const dateFormatted = dd.externaldeparatureDate ? ` بتاريخ ${dd.externaldeparatureDate}` : '';
            await prisma.logs.create({
              data: {
                homemaidId: actualHomeMaidId ? Number(actualHomeMaidId) : undefined,
                Details: `جدولة مغادرة وترحيل العاملة - موعد الرحلة:${dateFormatted}${timeFormatted}`,
                reason: 'جدولة مغادرة السكن',
                Status: 'مجدولة للمغادرة',
                userId: logUsername,
              },
            });
          } catch (logErr) {
            console.log(logErr);
          }

          const userInfo = getUserFromCookies(req);
          if (userInfo.userId && workerBeforeUpdate) {
            const wb = workerBeforeUpdate as any;
            const workerName = wb.Order?.Name || wb.externalHomedmaid?.name || 'غير محدد';
            const workerId = wb.Order?.id ?? wb.externalHomedmaid?.id ?? wb.id ?? 0;
            await logToSystemLogs(
              userInfo.userId,
              'update',
              `جدولة مغادرة وترحيل عاملة #${workerId} - ${workerName} (موعد الرحلة: ${dd.externaldeparatureDate || ''} ${dd.externaldeparatureTime || ''})`,
              workerName,
              workerId,
              '/admin/housedarrivals'
            );
          }

          // إنشاء قيد المرتجع العكسي للمكتب الخارجي فوراً عند وجود تذكرة + إشعار المكتب خلال فترة الضمان (90 يوماً)
          let officeRefundResult: any = null;
          if (actualHomeMaidId && dd.externalTicketFile && dd.officeNotificationDate) {
            officeRefundResult = await triggerOfficeFeeRefundForDeportation({
              homeMaidId: Number(actualHomeMaidId),
              referenceDate: dd.officeNotificationDate,
              source: 'housing_deportation',
              attachmentUrl: dd.officeNotificationFile || dd.externalTicketFile || null,
              userId: userInfo.userId,
              changedByName: userInfo.username,
            });
          }

          return res.status(200).json({
            message: `تم جدولة مغادرة العاملة بنجاح (موعد الرحلة: ${dd.externaldeparatureTime || ''})، وستغادر السكن تلقائياً عند حلول موعد الرحلة.`,
            scheduled: true,
            officeRefundResult,
          });
        }
      }

      // ربط بيانات العاملة الخارجية والكفيل المتنازل في حال المغادرة لتجربة نقل كفالة
      let oldClientIdResolved: number | null = null;
      let bridgedHomeMaidId: number | null = workerBeforeUpdate.homeMaid_id;
      const isExtDeparture = Boolean(
        req.body.isExternalWorker ||
        workerBeforeUpdate.externalHomedmaidId ||
        workerBeforeUpdate.isExternal
      );

      if (deparatureType === 'trial_transfer' && isExtDeparture) {
        finalReason = deparatureReason || 'تجربة نقل كفالة';
        const extWorkerData = req.body.externalWorkerData || {};
        const curSponsorData = req.body.currentSponsorData || {};

        // 1) إيجاد أو إنشاء الكفيل الحالي (المتنازل) في جدول Client
        if (curSponsorData.nationalId) {
          const found = await prisma.client.findFirst({
            where: { nationalId: String(curSponsorData.nationalId).trim() },
          });
          if (found) oldClientIdResolved = found.id;
        }
        if (!oldClientIdResolved && curSponsorData.phonenumber) {
          const found = await prisma.client.findFirst({
            where: { phonenumber: String(curSponsorData.phonenumber).trim() },
          });
          if (found) oldClientIdResolved = found.id;
        }

        if (!oldClientIdResolved && (curSponsorData.fullname || curSponsorData.nationalId || curSponsorData.phonenumber)) {
          try {
            const newOldClient = await prisma.client.create({
              data: {
                fullname: curSponsorData.fullname || 'كفيل حالي (متنازل)',
                nationalId: curSponsorData.nationalId || null,
                phonenumber: curSponsorData.phonenumber || null,
                city: curSponsorData.city || 'المدينة المنورة',
                Source: 'كفيل متنازل (عاملة خارجية)',
              },
            });
            oldClientIdResolved = newOldClient.id;
          } catch (createClientErr) {
            console.error('Error creating old client for external worker:', createClientErr);
          }
        }

        // 2) تحديث بيانات العاملة الخارجية في جدول externalHomedmaid وربطها بالكفيل المتنازل
        if (workerBeforeUpdate.externalHomedmaidId) {
          try {
            await prisma.externalHomedmaid.update({
              where: { id: workerBeforeUpdate.externalHomedmaidId },
              data: {
                name: extWorkerData.name || undefined,
                passportNumber: extWorkerData.passportNumber || undefined,
                nationality: extWorkerData.nationality || undefined,
                phone: extWorkerData.phone || undefined,
                clientId: oldClientIdResolved || undefined,
              },
            });
          } catch (extUpErr) {
            console.error('Error updating externalHomedmaid:', extUpErr);
          }
        }

        // 3) إنشاء أو إيجاد سجل في homemaid لربط علاقة نقل الكفالة Prisma (isExternal: true)
        if (!bridgedHomeMaidId) {
          let linkedMaid = null;
          if (extWorkerData.passportNumber) {
            linkedMaid = await prisma.homemaid.findFirst({
              where: { Passportnumber: String(extWorkerData.passportNumber).trim() },
            });
          }
          if (!linkedMaid && extWorkerData.name) {
            linkedMaid = await prisma.homemaid.findFirst({
              where: { Name: String(extWorkerData.name).trim(), isExternal: true },
            });
          }

          if (linkedMaid) {
            bridgedHomeMaidId = linkedMaid.id;
            try {
              await prisma.homemaid.update({
                where: { id: linkedMaid.id },
                data: {
                  bookingstatus: 'في المرحلة التجريبية',
                  isExternal: true,
                  Nationalitycopy: extWorkerData.nationality || linkedMaid.Nationalitycopy,
                  Passportnumber: extWorkerData.passportNumber || linkedMaid.Passportnumber,
                  phone: extWorkerData.phone || linkedMaid.phone,
                  job: extWorkerData.profession || linkedMaid.job,
                },
              });
            } catch (maidUpErr) {
              console.error('Error updating linked homemaid:', maidUpErr);
            }
          } else {
            try {
              const createdMaid = await prisma.homemaid.create({
                data: {
                  Name: extWorkerData.name || 'عاملة خارجية',
                  Passportnumber: extWorkerData.passportNumber || null,
                  Nationalitycopy: extWorkerData.nationality || null,
                  phone: extWorkerData.phone || null,
                  job: extWorkerData.profession || 'عاملة منزلية',
                  isExternal: true,
                  bookingstatus: 'في المرحلة التجريبية',
                  Picture: extWorkerData.image ? { url: extWorkerData.image } : undefined,
                  FullPicture: extWorkerData.image ? { url: extWorkerData.image } : undefined,
                },
              });
              bridgedHomeMaidId = createdMaid.id;
            } catch (createMaidErr) {
              console.error('Error creating homemaid for external worker:', createMaidErr);
            }
          }
        }
      }

      // Immediate Departure Execution (for past/current flights, medical, or direct transfers)
      const updateData = await prisma.housedworker.update({
        where: { id: workerIdNum },
        data: {
          isActive: false,
          homeMaid_id: bridgedHomeMaidId || undefined,
          deparatureReason: finalReason,
          deparatureHousingDate: finalHousingDate,
          transferSponsorshipData: transferSponsorshipData || null,
          medicalDepartureData: medicalDepartureData || null,
          deportationData: deportationData || null,
          escapeData: deparatureType === 'escape' ? req.body.escapeData || null : null,
          checkIns: {
            updateMany: {
              where: { isActive: true },
              data: { isActive: false },
            },
          },
        } as any,
      });

      const actualHomeMaidId = updateData.homeMaid_id || bridgedHomeMaidId;

      // 🩺 مسار المغادرة المرضية
      if (deparatureType === 'medical' && actualHomeMaidId) {
        try {
          await prisma.homemaid.update({
            where: { id: actualHomeMaidId },
            data: {
              bookingstatus: 'مغادرة مرضية',
            },
          });
        } catch (maidErr) {
          console.error('Error updating homemaid status for medical departure:', maidErr);
        }
      }

      // 🏃‍♂️ مسار الهروب من السكن (تسجيل في سجلات الهروب دون تغيير إقامة العاملة)
      if (deparatureType === 'escape' && actualHomeMaidId) {
        try {
          const escData = req.body.escapeData || {};
          const escDate = finalHousingDate ? new Date(finalHousingDate) : new Date();

          const targetMaidId = Number(actualHomeMaidId);
          const arr = await prisma.arrivallist.findFirst({
            where: {
              OR: [
                { HomemaIdnumber: targetMaidId },
                { Order: { HomemaidId: targetMaidId } },
                { Order: { HomemaidIdCopy: targetMaidId } },
              ],
              KingdomentryDate: { not: null },
            },
            orderBy: { id: 'desc' },
            select: {
              KingdomentryDate: true,
              OrderId: true,
              SponsorIdnumber: true,
              Order: {
                select: { id: true, clientID: true },
              },
            },
          });

          let arrivalDate = arr?.KingdomentryDate ? new Date(arr.KingdomentryDate) : null;
          let resolvedOrderId = arr?.OrderId || arr?.Order?.id || null;
          let resolvedClientId = arr?.SponsorIdnumber || arr?.Order?.clientID || null;

          if (!arrivalDate) {
            const ticket = await prisma.tickets_details.findFirst({
              where: {
                OR: [
                  { order: { HomemaidId: targetMaidId } },
                  { order: { HomemaidIdCopy: targetMaidId } },
                ],
                arrival_date: { not: null },
              },
              orderBy: { id: 'desc' },
              select: {
                arrival_date: true,
                order_id: true,
                order: { select: { id: true, clientID: true } },
              },
            });
            if (ticket?.arrival_date) {
              arrivalDate = new Date(ticket.arrival_date);
              resolvedOrderId = resolvedOrderId || ticket.order_id || ticket.order?.id || null;
              resolvedClientId = resolvedClientId || ticket.order?.clientID || null;
            }
          }

          let daysSinceArrival: number | null = null;
          let isWithinWarranty = false;
          if (arrivalDate) {
            const startDay = new Date(arrivalDate.getFullYear(), arrivalDate.getMonth(), arrivalDate.getDate()).getTime();
            const escapeDay = new Date(escDate.getFullYear(), escDate.getMonth(), escDate.getDate()).getTime();
            daysSinceArrival = Math.max(0, Math.round((escapeDay - startDay) / (1000 * 60 * 60 * 24)));
            isWithinWarranty = daysSinceArrival <= 90;
          }

          const userInfo = getUserFromCookies(req);
          await (prisma as any).workerEscape.create({
            data: {
              escapeType: 'housing',
              homeMaidId: targetMaidId,
              orderId: resolvedOrderId,
              clientId: resolvedClientId,
              housedWorkerId: workerIdNum,
              escapeDate: escDate,
              escapeTime: escData.escapeTime || null,
              arrivalDate,
              daysSinceArrival,
              isWithinWarranty,
              visaFeeRequired: false,
              visaFeeAmount: 0,
              visaFeeStatus: 'none',
              notes: escData.notes || 'هروب العاملة من السكن',
              createdById: userInfo.userId || null,
            },
          });

          // تحديث حالة العاملة في جدول homemaid
          try {
            await prisma.homemaid.update({
              where: { id: targetMaidId },
              data: { bookingstatus: 'هروب من السكن' },
            });
          } catch (maidStatusErr) {
            console.error('Error updating homemaid booking status to escape:', maidStatusErr);
          }
        } catch (escErr) {
          console.error('Error creating worker escape record from housing departure:', escErr);
        }
      }

      // ✈️ مسار ترحيل العاملة (المغادرة الخارجية)
      let immediateOfficeRefundResult: any = null;
      if (deparatureType === 'deportation' && deportationData && actualHomeMaidId) {
        try {
          const dd = deportationData as any;
          const validExtDepDate = dd.externaldeparatureDate ? new Date(dd.externaldeparatureDate) : new Date();
          const validExtArrDate = dd.externalArrivalCityDate ? new Date(dd.externalArrivalCityDate) : null;

          // 1. إيجاد أو إنشاء سجل المغادرة الخارجية في arrivallist
          const order = await prisma.neworder.findFirst({
            where: { HomemaidId: actualHomeMaidId },
            orderBy: { id: 'desc' },
            include: { arrivals: true },
          });

          if (order) {
            if (order.arrivals && order.arrivals.length > 0) {
              await prisma.arrivallist.update({
                where: { id: order.arrivals[0].id },
                data: {
                  externaldeparatureCity: dd.externaldeparatureCity || null,
                  externaldeparatureDate: validExtDepDate,
                  externaldeparatureTime: dd.externaldeparatureTime || null,
                  externalArrivalCity: dd.externalArrivalCity || null,
                  externalArrivalCityDate: validExtArrDate,
                  externalArrivalCityTime: dd.externalArrivalCityTime || null,
                  externalTicketFile: dd.externalTicketFile || null,
                  externalReason: dd.externalReason || 'ترحيل العاملة',
                  deliveryOfficer: dd.deliveryOfficer || null,
                  Notes: dd.notes || null,
                },
              });
            } else {
              await prisma.arrivallist.create({
                data: {
                  OrderId: order.id,
                  HomemaIdnumber: actualHomeMaidId,
                  externaldeparatureCity: dd.externaldeparatureCity || null,
                  externaldeparatureDate: validExtDepDate,
                  externaldeparatureTime: dd.externaldeparatureTime || null,
                  externalArrivalCity: dd.externalArrivalCity || null,
                  externalArrivalCityDate: validExtArrDate,
                  externalArrivalCityTime: dd.externalArrivalCityTime || null,
                  externalTicketFile: dd.externalTicketFile || null,
                  externalReason: dd.externalReason || 'ترحيل العاملة',
                  deliveryOfficer: dd.deliveryOfficer || null,
                  Notes: dd.notes || null,
                },
              });
            }
          }

          // 2. تحديث حالة العاملة في جدول homemaid إلى "مرحلة" وغير معتمدة
          await prisma.homemaid.update({
            where: { id: actualHomeMaidId },
            data: {
              isApproved: false,
              bookingstatus: 'مغادرة خارجية',
            },
          });

          // 3. إخفاء طلباتها
          await prisma.neworder.updateMany({
            where: { HomemaidId: actualHomeMaidId },
            data: { isHidden: true },
          });

          // 4. إنشاء قيد المرتجع العكسي للمكتب الخارجي فوراً إذا وُجدت التذكرة وتاريخ الإشعار خلال فترة الضمان (90 يوماً)
          if (dd.externalTicketFile && dd.officeNotificationDate) {
            const refundUserInfo = getUserFromCookies(req);
            immediateOfficeRefundResult = await triggerOfficeFeeRefundForDeportation({
              homeMaidId: Number(actualHomeMaidId),
              referenceDate: dd.officeNotificationDate,
              source: 'housing_deportation',
              attachmentUrl: dd.officeNotificationFile || dd.externalTicketFile || null,
              userId: refundUserInfo.userId,
              changedByName: refundUserInfo.username,
            });
          }
        } catch (deportErr) {
          console.error('Error linking deportation with arrivallist / homemaid:', deportErr);
        }
      }

      // 🔄 مسار تجربة نقل الخدمات / نقل الكفالة
      if (
        (deparatureType === 'trial_transfer' || req.body.deparatureReason === 'نقل الكفالة' || req.body.deparatureReason === 'تجربة نقل كفالة') &&
        transferSponsorshipData &&
        actualHomeMaidId
      ) {
        try {
          const tsd = transferSponsorshipData as any;

          // 1) جلب العميل القديم (الكفيل الحالي)
          const workerWithRelations = await prisma.housedworker.findUnique({
            where: { id: workerIdNum },
            include: {
              Order: {
                include: {
                  NewOrder: {
                    orderBy: { createdAt: 'desc' },
                    take: 1,
                    select: { clientID: true },
                  },
                },
              },
              externalHomedmaid: { select: { clientId: true } },
            },
          });

          let oldClientId: number | null = oldClientIdResolved || null;
          if (!oldClientId) {
            if (workerWithRelations?.externalHomedmaid?.clientId) {
              oldClientId = workerWithRelations.externalHomedmaid.clientId;
            } else if (workerWithRelations?.Order?.NewOrder?.[0]?.clientID) {
              oldClientId = workerWithRelations.Order.NewOrder[0].clientID;
            }
          }

          // 2) إيجاد أو إنشاء الكفيل الجديد في جدول Client
          let newClient: { id: number } | null = null;

          if (tsd.newSponsorId) {
            newClient = await prisma.client.findFirst({
              where: { nationalId: String(tsd.newSponsorId) },
              select: { id: true },
            });
          }

          if (!newClient && tsd.newSponsorPhone) {
            newClient = await prisma.client.findFirst({
              where: { phonenumber: String(tsd.newSponsorPhone) },
              select: { id: true },
            });
          }

          const clientDataToSave: any = {
            fullname: tsd.newSponsorName || null,
            phonenumber: tsd.newSponsorPhone || null,
            nationalId: tsd.newSponsorId || null,
            alternativePhone: tsd.newSponsorAltPhone || null,
            city: tsd.newSponsorCity || null,
            dateofbirth: tsd.newSponsorDateOfBirth ? new Date(tsd.newSponsorDateOfBirth) : null,
            Source: 'تجربة نقل كفالة',
          };

          if (!newClient) {
            try {
              const created = await prisma.client.create({
                data: clientDataToSave,
              });
              newClient = { id: created.id };
            } catch (createErr) {
              console.error('Client.create failed, retrying lookup:', createErr);
              if (tsd.newSponsorPhone) {
                newClient = await prisma.client.findFirst({
                  where: { phonenumber: String(tsd.newSponsorPhone) },
                  select: { id: true },
                });
              }
            }
          } else {
            // تحديث بيانات العميل الموجود
            try {
              await prisma.client.update({
                where: { id: newClient.id },
                data: {
                  fullname: tsd.newSponsorName || undefined,
                  nationalId: tsd.newSponsorId || undefined,
                  alternativePhone: tsd.newSponsorAltPhone || undefined,
                  city: tsd.newSponsorCity || undefined,
                  dateofbirth: tsd.newSponsorDateOfBirth ? new Date(tsd.newSponsorDateOfBirth) : undefined,
                } as any,
              });
            } catch (updateClientErr) {
              console.warn('Could not update existing client data:', updateClientErr);
            }
          }

          // 3) إنشاء أو تحديث معاملة في transferSponsorShips
          if (newClient && oldClientId) {
            const trialPeriodDescription = tsd.trialPeriodDays ? `${tsd.trialPeriodDays} يوم` : 'فترة تجربة';

            // جلب تاريخ دخول المملكة الفعلي من طلب الاستقدام (arrivallist.KingdomentryDate) بدلاً من تاريخ مغادرة السكن
            const existingTransfer = await prisma.transferSponsorShips.findFirst({
              where: { HomeMaidId: Number(actualHomeMaidId) },
            });
            const latestArrival = await prisma.arrivallist.findFirst({
              where: {
                Order: { HomemaidId: Number(actualHomeMaidId) },
                KingdomentryDate: { not: null },
              },
              orderBy: { id: 'desc' },
              select: { KingdomentryDate: true },
            });
            const resolvedKingdomEntryDate =
              latestArrival?.KingdomentryDate ||
              existingTransfer?.EntryDate ||
              (req.body.deparatureHousingDate ? new Date(req.body.deparatureHousingDate) : new Date());

            const transferPayload: any = {
              HomeMaidId: Number(actualHomeMaidId),
              NewClientId: newClient.id,
              OldClientId: oldClientId,
              Cost: tsd.totalCost ? Number(tsd.totalCost) : null,
              Paid: tsd.paidAmount ? Number(tsd.paidAmount) : null,
              dailyCost: tsd.dailyCost ? Number(tsd.dailyCost) : null,
              remainingCost: tsd.remainingAmount !== undefined && tsd.remainingAmount !== null && tsd.remainingAmount !== ''
                ? Number(tsd.remainingAmount) 
                : (tsd.totalCost ? Math.max(0, Number(tsd.totalCost) - Number(tsd.paidAmount || 0)) : null),
              ExperimentDuration: trialPeriodDescription,
              ExperimentStart: tsd.trialStartDate ? new Date(tsd.trialStartDate) : null,
              ExperimentEnd: tsd.trialEndDate ? new Date(tsd.trialEndDate) : null,
              EntryDate: resolvedKingdomEntryDate,
              NationalID: (workerWithRelations?.externalHomedmaid as any)?.nationalId || (workerWithRelations?.Order as any)?.NationalId || null,
              Notes: tsd.notes || null,
              file: null,
              salaryCertificateFile: tsd.salaryCertificateFile || null,
              nationalAddressFile: tsd.nationalAddressFile || null,
              paymentReceiptFile: tsd.paymentReceiptFile || null,
              promissoryNoteFile: tsd.promissoryNoteFile || null,
              transferStage: 'في المرحلة التجريبية',
              TransferingDate: req.body.deparatureHousingDate || null,
            };

            try {
              if (existingTransfer) {
                await prisma.transferSponsorShips.update({
                  where: { id: existingTransfer.id },
                  data: transferPayload,
                });
              } else {
                await prisma.transferSponsorShips.create({
                  data: transferPayload,
                });
              }
            } catch (transferErr) {
              console.error('❌ خطأ في إنشاء/تحديث معاملة transferSponsorShips:', transferErr);
            }
          }

          // 4) تحديث حالة العاملة في جدول homemaid
          try {
            await prisma.homemaid.update({
              where: { id: Number(actualHomeMaidId) },
              data: {
                bookingstatus: 'في المرحلة التجريبية',
              },
            });
          } catch (maidErr) {
            console.error('Error updating homemaid booking status:', maidErr);
          }
        } catch (transferFlowErr) {
          console.error('خطأ في معالجة بيانات نقل الكفالة:', transferFlowErr);
        }
      }

      // 📝 إضافة سجل Logs
      try {
        const logUsername = await getValidLogUsername(req);

        // Helper لتنسيق التاريخ بصيغة عربية نظيفة YYYY/MM/DD بدون أي ISO
        const formatCleanDate = (dateVal: string | null | undefined) => {
          if (!dateVal) return new Date().toISOString().split('T')[0].replace(/-/g, '/');
          try {
            const d = new Date(dateVal);
            if (isNaN(d.getTime())) return String(dateVal).split('T')[0].replace(/-/g, '/');
            const y = d.getFullYear();
            const m = String(d.getMonth() + 1).padStart(2, '0');
            const day = String(d.getDate()).padStart(2, '0');
            return `${y}/${m}/${day}`;
          } catch {
            return String(dateVal).split('T')[0].replace(/-/g, '/');
          }
        };

        const cleanDepartureDate = formatCleanDate(finalHousingDate);
        let logStatus = "مغادرة السكن";
        let logReason = finalReason || "مغادرة السكن";
        let actionText = `تسجيل مغادرة من السكن بتاريخ ${cleanDepartureDate} - السبب: ${finalReason}`;

        if (deparatureType === 'escape') {
          const escData = req.body.escapeData || {};
          const escDateFormatted = formatCleanDate(escData.escapeDate || finalHousingDate);
          const escTime = escData.escapeTime ? ` الساعة ${escData.escapeTime}` : '';
          const escNotes = escData.notes && String(escData.notes).trim() ? ` - تفاصيل الواقعة: ${String(escData.notes).trim()}` : '';

          logStatus = "هروب من السكن";
          logReason = "الهروب من السكن";
          actionText = `تسجيل واقعة هروب عن طريق السكن (وليس عبر بلاغات الهروب) بتاريخ ${escDateFormatted}${escTime}${escNotes} - تم تفريغ السكن وإدراج العاملة في سجل بلاغات الهروب الموحد`;
        } else if (deparatureType === 'trial_transfer') {
          const tsd = (transferSponsorshipData as any) || {};
          const sponsorInfo = tsd.newSponsorName ? ` للكفيل الجديد (${tsd.newSponsorName})` : '';
          const periodInfo = tsd.trialPeriodDays ? ` لمدة ${tsd.trialPeriodDays} يوم` : '';
          logStatus = "تجربة نقل كفالة";
          logReason = "مغادرة لتجربة نقل خدمات";
          actionText = `تسجيل مغادرة من السكن لتجربة نقل خدمات${sponsorInfo}${periodInfo} بتاريخ ${cleanDepartureDate}`;
        } else if (deparatureType === 'deportation') {
          const dd = (deportationData as any) || {};
          const flightDate = formatCleanDate(dd.externaldeparatureDate || finalHousingDate);
          const flightTime = dd.externaldeparatureTime ? ` الساعة ${dd.externaldeparatureTime}` : '';
          const destInfo = dd.externalArrivalCity ? ` إلى ${dd.externalArrivalCity}` : '';
          const reasonInfo = dd.externalReason ? ` - سبب الترحيل: ${dd.externalReason}` : (finalReason ? ` - السبب: ${finalReason}` : '');
          logStatus = "ترحيل من السكن";
          logReason = "ترحيل العاملة";
          actionText = `تسجيل مغادرة وترحيل العاملة من السكن${destInfo} بتاريخ ${flightDate}${flightTime}${reasonInfo}`;
        } else if (deparatureType === 'medical') {
          const md = (medicalDepartureData as any) || {};
          const diag = md?.diagnosis ? ` - التشخيص الطبي: ${md.diagnosis}` : '';
          logStatus = "مغادرة مرضية";
          logReason = "مغادرة مرضية";
          actionText = `تسجيل مغادرة مرضية للعاملة من السكن بتاريخ ${cleanDepartureDate}${diag}`;
        }

        await prisma.logs.create({
          data: {
            homemaidId: actualHomeMaidId ? Number(actualHomeMaidId) : undefined,
            Details: actionText,
            reason: logReason,
            Status: logStatus,
            userId: logUsername,
          } 
        });
      } catch (logErr) {
        console.log(logErr);
      }

      // 📝 تسجيل العملية في systemlogs
      const userInfo = getUserFromCookies(req);
      if (userInfo.userId && workerBeforeUpdate) {
        const wb = workerBeforeUpdate as any;
        const workerName = wb.Order?.Name || wb.externalHomedmaid?.name || 'غير محدد';
        const workerId = wb.Order?.id ?? wb.externalHomedmaid?.id ?? wb.id ?? 0;
        await logToSystemLogs(
          userInfo.userId,
          'update',
          `تسجيل مغادرة عاملة #${workerId} - ${workerName} - ${finalReason}`,
          workerName,
          workerId,
          '/admin/housedarrivals'
        );
      }

      return res.status(200).json({
        message: "تم تسجيل المغادرة بنجاح",
        ...(immediateOfficeRefundResult ? { officeRefundResult: immediateOfficeRefundResult } : {}),
      });
    } catch (error) {
      console.error("Error updating data:", error);
      return res.status(500).json({ error: "Error updating data" });
    } finally {
      await prisma.$disconnect();
    }
  } else {
    res.status(405).json({ error: "Method not allowed" });
  }
}
