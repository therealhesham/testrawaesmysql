import '../../lib/loggers';

import type { NextApiRequest, NextApiResponse } from "next";
import prisma from "lib/prisma";
import { sortByDisplayOrderAsc } from "lib/workerDisplayOrder";
import { jwtDecode } from "jwt-decode";
import eventBus from "lib/eventBus";

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  const { SponsorName, PassportNumber, Name, OrderId, age, page, perPage, contractType, sortBy, sortOrder, isReservedFilter, Country, office, phone, maritalstatus, isApprovedFilter, professionGender, professionId, genderMode, religionFilter, passportFilter, contractCategory, orderStage } = req.query;
  const isAll = String(perPage || '').toLowerCase() === 'all';
  const pageSize = isAll ? 50000 : (parseInt(perPage as string, 10) || 10);
  const pageNumber = isAll ? 1 : (parseInt(page as string, 10) || 1);

  // Build the filter object dynamically based on query parameters
  const filters: any = {};
  
  // Add contractType filter if provided
  if (contractType) {
    filters.contractType = contractType as string;
  }

  if (isApprovedFilter === 'approved') {
    filters.isApproved = true;
  } else if (isApprovedFilter === 'not_approved') {
    const existingAnd = Array.isArray(filters.AND) ? filters.AND : [];
    filters.AND = [
      ...existingAnd,
      { OR: [{ isApproved: false }, { isApproved: null }] },
    ];
  }

  if (OrderId) {
    filters.id = {
      equals: Number(OrderId),
    };
  }
  const searchTerm = ((Name || SponsorName) as string || '').trim();
  if (searchTerm) {
    const lowerSearch = searchTerm.toLowerCase();
    const numericId = /^\d+$/.test(searchTerm) ? parseInt(searchTerm, 10) : null;
    if (!PassportNumber) {
      const orClauses: any[] = [
        { Name: { startsWith: lowerSearch } },
        { Name: { contains: ` ${lowerSearch}` } },
        { Passportnumber: { contains: searchTerm } },
      ];
      if (numericId !== null) {
        orClauses.push({ id: numericId });
      }
      if (isReservedFilter === 'reserved') {
        const orderOr: any[] = [
          { ClientName: { contains: searchTerm } },
          { client: { fullname: { contains: searchTerm } } },
          { arrivals: { some: { InternalmusanedContract: { contains: searchTerm } } } },
        ];
        if (numericId !== null) {
          orderOr.push({ id: numericId });
        }
        orClauses.push({
          NewOrder: {
            some: {
              bookingstatus: { notIn: ['cancelled', 'rejected'] },
              OR: orderOr,
            },
          },
        });
      }
      filters.OR = orClauses;
    } else {
      filters.OR = [
        { Name: { startsWith: lowerSearch } },
        { Name: { contains: ` ${lowerSearch}` } },
      ];
    }
  }
  if (PassportNumber) {
    filters.Passportnumber = {
      contains: PassportNumber as string,
    };
  }
  if (phone) {
    filters.phone = {
      contains: phone as string,
    };
  }
  if (maritalstatus) {
    filters.maritalstatus = {
      contains: maritalstatus as string,
    };
  }
  if (Country) {
    const existingAnd = Array.isArray(filters.AND) ? filters.AND : [];
    filters.AND = [
      ...existingAnd,
      {
        OR: [
          { office: { Country: { contains: Country as string } } },
          { Nationalitycopy: { contains: Country as string } },
        ],
      },
    ];
  }
  if (office) {
    const existingAnd = Array.isArray(filters.AND) ? filters.AND : [];
    filters.AND = [
      ...existingAnd,
      {
        OR: [
          { office: { office: { contains: office as string } } },
          { officeName: { contains: office as string } },
        ],
      },
    ];
  }
  if (age) {
  const ageNum = parseInt(age as string, 10);
  if (!isNaN(ageNum)) {
    const today = new Date();

    // أقصى تاريخ ميلاد (الأكبر سنًا)
    const maxBirthDate = new Date(
      today.getFullYear() - ageNum,
      today.getMonth(),
      today.getDate()
    );

    // أقل تاريخ ميلاد (الأصغر سنًا)
    const minBirthDate = new Date(
      today.getFullYear() - ageNum - 1,
      today.getMonth(),
      today.getDate() + 1
    );

    filters.dateofbirth = {
      gte: minBirthDate.toISOString(),
      lte: maxBirthDate.toISOString(),
    };
  }
}

  // Filter by reservation status (aligned with home.tsx order tabs):
  // محجوزة = has at least one order that is NOT cancelled/rejected
  // متاحة = no orders, or all orders are cancelled/rejected
  if (isReservedFilter === 'reserved') {
    filters.NewOrder = {
      some: {
        bookingstatus: { notIn: ['cancelled', 'rejected'] }
      }
    };
  } else if (isReservedFilter === 'available') {
    filters.NOT = {
      NewOrder: {
        some: {
          bookingstatus: { notIn: ['cancelled', 'rejected'] }
        }
      }
    };
  }

  // فلتر من إحصائيات fulllist: جنس المهنة (جدول professions) أو professionId
  const MALE_PROFESSION_GENDERS = ['male', 'Male', 'MALE', 'm', 'M', 'ذكر', 'رجالي'];
  const FEMALE_PROFESSION_GENDERS = ['female', 'Female', 'FEMALE', 'f', 'F', 'أنثى', 'انثى', 'نسائي'];
  const ALL_KNOWN_BIN_GENDERS = [...MALE_PROFESSION_GENDERS, ...FEMALE_PROFESSION_GENDERS];

  // Page-level gender partition: 'female' (default legacy + explicit female) or 'male' (explicit male or male profession)
  const genderModeVal = typeof genderMode === 'string' ? genderMode.toLowerCase() : '';
  if (genderModeVal === 'male') {
    const existingAnd = Array.isArray(filters.AND) ? filters.AND : [];
    filters.AND = [
      ...existingAnd,
      {
        OR: [
          { gender: { in: MALE_PROFESSION_GENDERS } },
          {
            AND: [
              { OR: [{ gender: null }, { gender: '' }] },
              { profession: { gender: { in: MALE_PROFESSION_GENDERS } } },
            ],
          },
        ],
      },
    ];
  } else if (genderModeVal === 'female') {
    const existingAnd = Array.isArray(filters.AND) ? filters.AND : [];
    filters.AND = [
      ...existingAnd,
      {
        OR: [
          { gender: { in: FEMALE_PROFESSION_GENDERS } },
          {
            AND: [
              { OR: [{ gender: null }, { gender: '' }] },
              {
                OR: [
                  { professionId: null },
                  { profession: { gender: null } },
                  { profession: { gender: '' } },
                  { profession: { gender: { notIn: MALE_PROFESSION_GENDERS } } },
                ],
              },
            ],
          },
        ],
      },
    ];
  }

  const professionGenderVal = typeof professionGender === 'string' ? professionGender : '';
  if (professionGenderVal === 'male') {
    filters.gender = { in: MALE_PROFESSION_GENDERS };
  } else if (professionGenderVal === 'female') {
    filters.gender = { in: FEMALE_PROFESSION_GENDERS };
  } else if (professionGenderVal === 'other') {
    const existingAnd = Array.isArray(filters.AND) ? filters.AND : [];
    filters.AND = [
      ...existingAnd,
      {
        OR: [
          { gender: null },
          { gender: { notIn: ALL_KNOWN_BIN_GENDERS } },
        ],
      },
    ];
  }

  const professionIdVal = typeof professionId === 'string' ? professionId : '';
  if (professionIdVal === 'none' || professionIdVal === 'null') {
    filters.professionId = null;
  } else if (professionIdVal && /^\d+$/.test(professionIdVal)) {
    filters.professionId = parseInt(professionIdVal, 10);
  }

  // Passport expiry review filter: expired or expiring within 6 months (180 days — Musaned rule)
  // Excludes workers who already have an active order/contract (isReserved)
  const sixMonthsFromNow = new Date();
  sixMonthsFromNow.setDate(sixMonthsFromNow.getDate() + 180);
  const passportReviewCondition = {
    AND: [
      { PassportEnd: { not: null } },
      { PassportEnd: { lte: sixMonthsFromNow } },
      {
        NOT: {
          NewOrder: {
            some: {
              bookingstatus: { notIn: ['cancelled', 'rejected'] },
            },
          },
        },
      },
    ],
  };

  if (passportFilter === 'needs_review') {
    const existingAnd = Array.isArray(filters.AND) ? filters.AND : [];
    filters.AND = [...existingAnd, passportReviewCondition];
  }

  // Religion filter: muslim vs non_muslim
  const relVal = typeof religionFilter === 'string' ? religionFilter.toLowerCase() : '';
  if (relVal === 'muslim') {
    const existingAnd = Array.isArray(filters.AND) ? filters.AND : [];
    filters.AND = [
      ...existingAnd,
      {
        AND: [
          {
            OR: [
              { Religion: { contains: 'مسلم' } },
              { Religion: { contains: 'إسلام' } },
              { Religion: { contains: 'اسلام' } },
              { Religion: { contains: 'muslim' } },
              { Religion: { contains: 'Muslim' } },
              { Religion: { contains: 'islam' } },
              { Religion: { contains: 'Islam' } },
            ],
          },
          {
            NOT: {
              OR: [
                { Religion: { contains: 'غير مسلم' } },
                { Religion: { contains: 'غير مسل' } },
                { Religion: { contains: 'non-muslim' } },
                { Religion: { contains: 'Non-Muslim' } },
                { Religion: { contains: 'non muslim' } },
                { Religion: { contains: 'Non Muslim' } },
              ],
            },
          },
        ],
      },
    ];
  } else if (relVal === 'non_muslim') {
    const existingAnd = Array.isArray(filters.AND) ? filters.AND : [];
    filters.AND = [
      ...existingAnd,
      {
        AND: [
          { Religion: { not: null } },
          { Religion: { not: '' } },
          {
            OR: [
              { Religion: { contains: 'غير مسلم' } },
              { Religion: { contains: 'غير مسل' } },
              { Religion: { contains: 'non-muslim' } },
              { Religion: { contains: 'Non-Muslim' } },
              { Religion: { contains: 'non muslim' } },
              { Religion: { contains: 'Non Muslim' } },
              { Religion: { contains: 'مسيح' } },
              { Religion: { contains: 'Christian' } },
              { Religion: { contains: 'christian' } },
              {
                NOT: {
                  OR: [
                    { Religion: { contains: 'مسلم' } },
                    { Religion: { contains: 'إسلام' } },
                    { Religion: { contains: 'اسلام' } },
                    { Religion: { contains: 'muslim' } },
                    { Religion: { contains: 'Muslim' } },
                    { Religion: { contains: 'islam' } },
                    { Religion: { contains: 'Islam' } },
                  ],
                },
              },
            ],
          },
        ],
      },
    ];
  }

  // Reserved-tab specific filters: contractCategory (workerFeeCategory) & orderStage (bookingstatus)
  const contractCatVal = typeof contractCategory === 'string' ? contractCategory.trim() : '';
  const orderStageVal = typeof orderStage === 'string' ? orderStage.trim() : '';
  if (contractCatVal || orderStageVal) {
    const activeOrderFilter: any = {
      bookingstatus: { notIn: ['cancelled', 'rejected'] },
    };
    if (contractCatVal === 'unspecified') {
      activeOrderFilter.OR = [{ workerFeeCategory: null }, { workerFeeCategory: '' }];
    } else if (contractCatVal) {
      activeOrderFilter.workerFeeCategory = contractCatVal;
    }
    if (orderStageVal === 'active_in_progress') {
      activeOrderFilter.bookingstatus = {
        notIn: ['cancelled', 'rejected', 'delivered', 'received', 'completed'],
      };
    } else if (orderStageVal === 'delivered_completed') {
      activeOrderFilter.bookingstatus = {
        in: ['delivered', 'received', 'completed'],
      };
    } else if (orderStageVal) {
      activeOrderFilter.bookingstatus = orderStageVal;
    }
    const existingAnd = Array.isArray(filters.AND) ? filters.AND : [];
    filters.AND = [...existingAnd, { NewOrder: { some: activeOrderFilter } }];
  }

  // Build orderBy object based on sortBy and sortOrder (default displayOrder ASC matches External Website)
  let orderBy: any = [{ displayOrder: "asc" }, { id: "desc" }]; // Default sorting
  
  if (sortBy && sortOrder) {
    const sortField = sortBy as string;
    const sortDirection = (sortOrder as string).toLowerCase() === 'asc' ? 'asc' : 'desc';
    
    // Handle nested fields (Country and office)
    if (sortField === 'Country' || sortField === 'office') {
      orderBy = {
        office: {
          [sortField]: sortDirection
        }
      };
    } else if (sortField === 'displayOrder') {
      // في الواجهة، الفرز الافتراضي يُرسل sortBy='displayOrder' مع sortOrder='desc' كـ «ترتيب العرض الافتراضي»
      // لذلك نطابق الترتيب التصاعدي (1, 2, 3...) للموقع الخارجي
      orderBy = [{ displayOrder: "asc" }, { id: "desc" }];
    } else if (sortField !== 'isReserved') {
      orderBy = { [sortField]: sortDirection };
    }
  }

  try {
    // Count total records for pagination (with contractType filter)
    const countFilters = { ...filters };
    delete countFilters.contractType;

    // Status tab counts for the active contractType + genderMode (mutually exclusive & sum = all):
    // 1. available (متوفرة للحجز) = NOT reserved AND isApproved = true
    // 2. notApproved (بانتظار الاعتماد) = NOT reserved AND (isApproved = false OR null)
    // 3. reserved (المحجوزات) = reserved (regardless of approval)
    const statusBaseFilters: any = { ...filters };
    delete statusBaseFilters.NewOrder;
    delete statusBaseFilters.NOT;
    delete statusBaseFilters.isApproved;
    if (Array.isArray(statusBaseFilters.AND)) {
      statusBaseFilters.AND = statusBaseFilters.AND.filter(
        (clause: any) =>
          !(
            Array.isArray(clause?.OR) &&
            clause.OR.some((x: any) => Object.prototype.hasOwnProperty.call(x, 'isApproved'))
          )
      );
      if (statusBaseFilters.AND.length === 0) delete statusBaseFilters.AND;
    }

    const notReservedCondition = {
      NewOrder: { some: { bookingstatus: { notIn: ['cancelled', 'rejected'] } } },
    };

    const homemaidSelect: any = {
      id: true,
      Name: true,
      gender: true,
      Religion: true,
      Salary: true,
      phone: true,
      maritalstatus: true,
      dateofbirth: true,
      Passportnumber: true,
      PassportStart: true,
      PassportEnd: true,
      displayOrder: true,
      isApproved: true,
      Picture: true,
      createdAt: true,
      office: {
        select: {
          office: true,
          Country: true,
        },
      },
      profession: {
        select: {
          name: true,
          gender: true,
        },
      },
      ...(isReservedFilter === 'available'
        ? {}
        : {
            NewOrder: {
              where: {
                bookingstatus: { notIn: ['cancelled', 'rejected'] },
              },
              select: {
                id: true,
                bookingstatus: true,
                ClientName: true,
                workerFeeCategory: true,
                client: { select: { fullname: true } },
                ...(isReservedFilter === 'reserved'
                  ? {
                      arrivals: {
                        select: { InternalmusanedContract: true },
                        take: 1,
                      },
                    }
                  : {}),
              },
              orderBy: { id: 'desc' as const },
              take: 1,
            },
          }),
    };

    // نضمن دائماً الترتيب الهرمي الثلاثي التصاعدي (1, 2, 3...) المطابق للموقع الخارجي عند الفرز الافتراضي
    const useGuaranteedTierOrdering =
      (!sortBy || sortBy === 'displayOrder') &&
      (!isReservedFilter || isReservedFilter === 'all' || isReservedFilter === 'available');

    const filtersBaseAnd = Array.isArray(filters.AND) ? filters.AND : [];

    const [
      totalRecords,
      recruitmentCount,
      rentalCount,
      allStatusCount,
      reservedStatusCount,
      rawTier1OrderedIds,
      notApprovedUnreservedStatusCount,
      passportReviewStatusCount,
      homemaidsOrTierBuckets,
    ] = await Promise.all([
      prisma.homemaid.count({ where: filters }),
      prisma.homemaid.count({ where: { ...countFilters, contractType: 'recruitment' } }),
      prisma.homemaid.count({ where: { ...countFilters, contractType: 'rental' } }),
      prisma.homemaid.count({ where: statusBaseFilters }),
      prisma.homemaid.count({
        where: {
          ...statusBaseFilters,
          ...notReservedCondition,
        },
      }),
      prisma.homemaid.findMany({
        where: {
          ...statusBaseFilters,
          NOT: notReservedCondition,
          isApproved: true,
        },
        select: { id: true, displayOrder: true },
      }),
      prisma.homemaid.count({
        where: {
          ...statusBaseFilters,
          NOT: notReservedCondition,
          AND: [
            ...(Array.isArray(statusBaseFilters.AND) ? statusBaseFilters.AND : []),
            { OR: [{ isApproved: false }, { isApproved: null }] },
          ],
        },
      }),
      prisma.homemaid.count({
        where: {
          ...statusBaseFilters,
          AND: [
            ...(Array.isArray(statusBaseFilters.AND) ? statusBaseFilters.AND : []),
            passportReviewCondition,
          ],
        },
      }),
      useGuaranteedTierOrdering
        ? isReservedFilter === 'available'
          ? Promise.all([
              prisma.homemaid.findMany({
                where: filters,
                select: { id: true, displayOrder: true },
              }),
              Promise.resolve([] as Array<{ id: number; displayOrder: number | null }>),
              Promise.resolve([] as Array<{ id: number; displayOrder: number | null }>),
            ])
          : Promise.all([
              // Tier 1: متوفرة للحجز + معتمدة
              prisma.homemaid.findMany({
                where: {
                  ...filters,
                  AND: [...filtersBaseAnd, { NOT: notReservedCondition }, { isApproved: true }],
                },
                select: { id: true, displayOrder: true },
              }),
              // Tier 2: غير محجوزة + بانتظار الاعتماد
              prisma.homemaid.findMany({
                where: {
                  ...filters,
                  AND: [
                    ...filtersBaseAnd,
                    { NOT: notReservedCondition },
                    { OR: [{ isApproved: false }, { isApproved: null }] },
                  ],
                },
                select: { id: true, displayOrder: true },
              }),
              // Tier 3: محجوزة
              prisma.homemaid.findMany({
                where: {
                  ...filters,
                  AND: [...filtersBaseAnd, notReservedCondition],
                },
                select: { id: true, displayOrder: true },
              }),
            ])
        : prisma.homemaid.findMany({
            select: homemaidSelect,
            where: filters,
            orderBy: orderBy,
            ...(isAll ? {} : { skip: (pageNumber - 1) * pageSize, take: pageSize }),
          }),
    ]);

    const tier1OrderedIds = sortByDisplayOrderAsc(rawTier1OrderedIds);

    let homemaids: any[] = [];
    if (useGuaranteedTierOrdering) {
      const [rawT1, rawT2, rawT3] = homemaidsOrTierBuckets as [
        Array<{ id: number; displayOrder: number | null }>,
        Array<{ id: number; displayOrder: number | null }>,
        Array<{ id: number; displayOrder: number | null }>
      ];
      const allOrderedIds = [
        ...sortByDisplayOrderAsc(rawT1),
        ...sortByDisplayOrderAsc(rawT2),
        ...sortByDisplayOrderAsc(rawT3),
      ].map((r) => r.id);
      const pageIds = isAll
        ? allOrderedIds
        : allOrderedIds.slice((pageNumber - 1) * pageSize, pageNumber * pageSize);

      if (pageIds.length > 0) {
        const fetched = await prisma.homemaid.findMany({
          where: { id: { in: pageIds } },
          select: homemaidSelect,
        });
        const byId = new Map<number, any>(fetched.map((row: any) => [row.id, row]));
        homemaids = pageIds.map((id) => byId.get(id)).filter(Boolean);
      }
    } else {
      homemaids = homemaidsOrTierBuckets as any[];
    }

    const totalPages = isAll ? 1 : Math.max(1, Math.ceil(totalRecords / pageSize));
    const availableStatusCount = tier1OrderedIds.length;
    const notApprovedStatusCount = notApprovedUnreservedStatusCount;

    // Exact global Tier-1 rank (1..A) — identical across "الكل" and "متوفرة للحجز"
    const tier1RankMap = new Map<number, number>();
    tier1OrderedIds.forEach((row, idx) => {
      tier1RankMap.set(row.id, idx + 1);
    });

    // نفس دالة homemaidinfo لاستخراج رابط الصورة من أي صيغة (object, array, string)
    const extractImageUrl = (value: any): string | null => {
      if (!value) return null;
      if (typeof value === "string") return value;
      if (Array.isArray(value)) {
        const first = value?.[0];
        if (typeof first === "string") return first;
        if (first && typeof first === "object" && typeof first.url === "string") return first.url;
        return null;
      }
      if (typeof value === "object" && typeof (value as any).url === "string") return (value as any).url;
      return null;
    };

    const BOOKING_STATUS_AR: Record<string, string> = {
      new_order: 'طلب جديد',
      pending_office_link: 'بانتظار الربط مع إدارة المكاتب',
      office_linked: 'تم الربط مع إدارة المكاتب',
      office_link_approved: 'تمت موافقة ربط المكتب',
      pending_external_office: 'بانتظار موافقة المكتب الخارجي',
      external_office_approved: 'موافقة المكتب الخارجي',
      pending_medical_check: 'بانتظار الفحص الطبي',
      medical_check_passed: 'اجتاز الفحص الطبي',
      pending_foreign_labor: 'بانتظار وزارة العمل الأجنبية',
      foreign_labor_approved: 'موافقة وزارة العمل الأجنبية',
      pending_agency_payment: 'بانتظار دفع الوكالة',
      agency_paid: 'تم دفع الوكالة',
      pending_embassy: 'بانتظار السفارة السعودية',
      embassy_approved: 'موافقة السفارة السعودية',
      pending_visa: 'بانتظار إصدار التأشيرة',
      visa_issued: 'تم إصدار التأشيرة',
      pending_travel_permit: 'بانتظار تصريح السفر',
      travel_permit_issued: 'تم إصدار تصريح السفر',
      ticket_uploaded: 'تم رفع التذكرة',
      delivered: 'تم الاستلام',
      received: 'تم الاستلام',
      completed: 'مكتمل',
      in_progress: 'تحت الإجراء',
    };

    // Map the data to match the frontend's expected field names
    const formattedData = homemaids.map((homemaid: any) => {
      const pictureUrl = extractImageUrl(homemaid.Picture);

      // Check reservation status (محجوزة = has order not cancelled/rejected, متاحة = no orders or all cancelled)
      let isReserved = false;
      let activeOrder: {
        id: number;
        contractNumber: string;
        clientName: string;
        bookingstatus: string;
        stageLabel: string;
        workerFeeCategory: string | null;
      } | null = null;

      if (homemaid.NewOrder && homemaid.NewOrder.length > 0) {
        const activeOrd: any = homemaid.NewOrder.find((order: any) => {
          const status = order.bookingstatus?.toLowerCase?.() || '';
          return status !== 'cancelled' && status !== 'rejected';
        });
        if (activeOrd) {
          isReserved = true;
          const rawStatus = String(activeOrd.bookingstatus || '').toLowerCase();
          activeOrder = {
            id: activeOrd.id,
            contractNumber: activeOrd.arrivals?.[0]?.InternalmusanedContract?.trim() || '',
            clientName: activeOrd.client?.fullname || activeOrd.ClientName || 'غير محدد',
            bookingstatus: activeOrd.bookingstatus || '',
            stageLabel: BOOKING_STATUS_AR[rawStatus] || activeOrd.bookingstatus || 'تحت الإجراء',
            workerFeeCategory: activeOrd.workerFeeCategory || null,
          };
        }
      }
      
      return {
        id: homemaid.id,
        Name: homemaid.Name || "",
        gender: homemaid.gender || null,
        Religion: homemaid.Religion || "",
        Salary: homemaid.Salary || "",
        homemaidId: homemaid.id, // Added to match frontend navigation
        phone: homemaid.phone || "",
        maritalstatus: homemaid.maritalstatus || "",
        dateofbirth: homemaid.dateofbirth || "",
        Passportnumber: homemaid.Passportnumber || "",
        PassportStart: homemaid.PassportStart || "",
        PassportEnd: homemaid.PassportEnd || "",
        displayOrder: homemaid.displayOrder || 0,
        displayRank: tier1RankMap.get(homemaid.id) ?? null,
        isApproved: homemaid.isApproved || false,
        isReserved,
        activeOrder,
        Picture: pictureUrl,
        createdAt: homemaid.createdAt,
        office: homemaid.office
          ? {
              office: homemaid.office.office || "",
              Country: homemaid.office.Country || "",
            }
          : { office: "", Country: "" },
        profession: homemaid.profession
          ? {
              name: homemaid.profession.name || "",
              gender: homemaid.profession.gender || null,
            }
          : null,
      };
    });

try {
  const cookieHeader = req.headers.cookie;
  let cookies: { [key: string]: string } = {};
  if (cookieHeader) {
    cookieHeader.split(";").forEach((cookie) => {
      const [key, value] = cookie.trim().split("=");
      cookies[key] = decodeURIComponent(value);
    });
  }
  const referer = req.headers.referer || '/admin/fulllist'
  const token = jwtDecode(cookies.authToken);
  eventBus.emit('ACTION', {
    type: "عرض قائمة العاملات ",
    beneficiary: "homemaid",
    pageRoute: referer,
    actionType: "view",
    userId: Number((token as any).id),
  });
} catch (error) {
  console.error("Error emitting event:", error);
}



    // Send the filtered, paginated, and formatted data as the response
    res.status(200).json({
      data: formattedData,
      totalPages,
      totalCount: totalRecords,
      recruitment: recruitmentCount,
      rental: rentalCount,
      statusCounts: {
        all: allStatusCount,
        available: availableStatusCount,
        reserved: reservedStatusCount,
        notApproved: notApprovedStatusCount,
        passportReview: passportReviewStatusCount,
      },
    });
  } catch (error) {
    console.error("Error fetching data:", error);
    res.status(500).json({ error: "Error fetching data" });
  }
}