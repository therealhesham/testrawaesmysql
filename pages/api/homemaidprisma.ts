import '../../lib/loggers';

import type { NextApiRequest, NextApiResponse } from "next";
import prisma from "lib/prisma";
import { jwtDecode } from "jwt-decode";
import eventBus from "lib/eventBus";

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  const { SponsorName, PassportNumber, Name, OrderId, age, page, perPage, contractType, sortBy, sortOrder, isReservedFilter, Country, office, phone, maritalstatus, isApprovedFilter, professionGender, professionId, genderMode } = req.query;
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
    filters.isApproved = false;
  }

  if (OrderId) {
    filters.id = {
      equals: Number(OrderId),
    };
  }
  const searchTerm = (Name || SponsorName) as string;
  if (searchTerm) {
    if (!PassportNumber) {
      filters.OR = [
        { Name: { contains: searchTerm.toLowerCase() } },
        { Passportnumber: { contains: searchTerm } }
      ];
    } else {
      filters.Name = {
        contains: searchTerm.toLowerCase(),
      };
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
  if (Country || office) {
    filters.office = {
      ...(Country && { Country: { contains: Country as string } }),
      ...(office && { office: { contains: office as string } })
    };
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
        NOT: {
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

  // Build orderBy object based on sortBy and sortOrder
  let orderBy: any = { displayOrder: "desc" }; // Default sorting
  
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
    } else if (sortField !== 'isReserved') {
      // isReserved is a computed field mapped from NewOrder grouping, not a sortable Prisma column.
      // We skip sorting at the DB level for this column.
      orderBy = { [sortField]: sortDirection };
    }
  }

  try {
    // Count total records for pagination (with contractType filter)
    const countFilters = { ...filters };
    delete countFilters.contractType;

    // Status tab counts for the active contractType + genderMode (ignoring isReserved/isApproved quick tabs)
    const statusBaseFilters: any = { ...filters };
    delete statusBaseFilters.NewOrder;
    delete statusBaseFilters.NOT;
    delete statusBaseFilters.isApproved;
    if (genderModeVal === 'female') {
      // keep genderMode filter inside AND
    }

    const [
      totalRecords,
      recruitmentCount,
      rentalCount,
      allStatusCount,
      reservedStatusCount,
      notApprovedStatusCount,
      homemaids,
    ] = await Promise.all([
      prisma.homemaid.count({ where: filters }),
      prisma.homemaid.count({ where: { ...countFilters, contractType: 'recruitment' } }),
      prisma.homemaid.count({ where: { ...countFilters, contractType: 'rental' } }),
      prisma.homemaid.count({ where: statusBaseFilters }),
      prisma.homemaid.count({
        where: {
          ...statusBaseFilters,
          NewOrder: { some: { bookingstatus: { notIn: ['cancelled', 'rejected'] } } },
        },
      }),
      prisma.homemaid.count({
        where: {
          ...statusBaseFilters,
          OR: [{ isApproved: false }, { isApproved: null }],
        },
      }),
      prisma.homemaid.findMany({
        include: {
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
          NewOrder: {
            select: {
              bookingstatus: true,
            },
          },
        },
        where: filters,
        orderBy: orderBy,
        ...(isAll ? {} : { skip: (pageNumber - 1) * pageSize, take: pageSize }),
      }),
    ]);

    const totalPages = isAll ? 1 : Math.max(1, Math.ceil(totalRecords / pageSize));
    const availableStatusCount = Math.max(0, allStatusCount - reservedStatusCount);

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

    // Map the data to match the frontend's expected field names
    const formattedData = homemaids.map((homemaid) => {
      const pictureUrl = extractImageUrl(homemaid.Picture);

      // Check reservation status (محجوزة = has order not cancelled/rejected, متاحة = no orders or all cancelled)
      let isReserved = false;
      if (homemaid.NewOrder && homemaid.NewOrder.length > 0) {
        isReserved = homemaid.NewOrder.some((order: any) => {
          const status = order.bookingstatus?.toLowerCase?.() || '';
          return status !== 'cancelled' && status !== 'rejected';
        });
      }
      
      return {
        id: homemaid.id,
        Name: homemaid.Name || "",
        gender: homemaid.gender || null,
        homemaidId: homemaid.id, // Added to match frontend navigation
        phone: homemaid.phone || "",
        maritalstatus: homemaid.maritalstatus || "",
        dateofbirth: homemaid.dateofbirth || "",
        Passportnumber: homemaid.Passportnumber || "",
        PassportStart: homemaid.PassportStart || "",
        PassportEnd: homemaid.PassportEnd || "",
        displayOrder: homemaid.displayOrder || 0,
        isApproved: homemaid.isApproved || false,
        isReserved,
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
      },
    });
  } catch (error) {
    console.error("Error fetching data:", error);
    res.status(500).json({ error: "Error fetching data" });
  }
}