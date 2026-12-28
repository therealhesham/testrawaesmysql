import React, { useEffect, useState, useCallback, useRef, useMemo } from 'react'; // أضف useCallback
import { useRouter } from 'next/router';
import { useUrlPage } from 'lib/useUrlPagination';
import { DocumentDownloadIcon, TableIcon } from '@heroicons/react/outline';
import { Search, ChevronDown, X, Columns, Hash, Phone, CreditCard, Book, FileText, Filter, Check, Calendar } from 'lucide-react';
import Layout from 'example/containers/Layout';
import Style from "styles/Home.module.css";
import { jwtDecode } from 'jwt-decode';
import prisma from 'pages/api/globalprisma';
import jsPDF from 'jspdf';
import 'jspdf-autotable';
import ExcelJS from 'exceljs';
import Head from 'next/head';
import ContractElapsedBadge, {
  formatElapsedSinceContractDate,
  getElapsedCalendarDaysSinceContract,
} from 'components/ContractElapsedBadge';
import { gregorianToHijri, toGregorianYmd } from 'lib/hijriDate';
import {
  ORDER_STEPPER_VISUAL_STEP_LABELS,
  ORDER_STEPPER_VISUAL_STEP_BOOKING_STATUSES,
} from 'components/OrderStepper';

/** خيارات «حالة الطلب» — نفس عناوين خطوات الـ stepper في تتبع الطلب (بدون «في انتظار …») */
const STATUS_FILTER_AR_OPTIONS = [
  'مازال الطلب، بانتظار الربط مع إدارة المكاتب',
  'تم الربط مع إدارة المكاتب، بانتظار موافقة المكتب الخارجي',
  'تمت موافقة المكتب الخارجي، بانتظار الفحص الطبي',
  'تم الفحص الطبي، وفي انتظار موافقة مكتب العمل',
  'تمت موافقة مكتب العمل، بانتظار دفع الوكالة',
  'تم دفع الوكالة، بانتظار موافقة السفارة',
  'موافقة السفارة، بانتظار إصدار التأشيرة',
  'تم إصدار التأشيرة، بانتظار تصريح السفر',
  'تم إصدار تصريح السفر، بانتظار تحديد الوجهات',
  'تم تحديد الوجهات، بانتظار وصول واستلام العاملة',
  'تم وصول العاملة، بانتظار التسليم للعميل',
];

function bookingStatusQueryFromStepLabel(
  label: string
): Record<string, string> {
  switch (label) {
    case 'مازال الطلب، بانتظار الربط مع إدارة المكاتب': return { bookingstatus: 'pending_external_office', isLinked: 'false' };
    case 'تم الربط مع إدارة المكاتب، بانتظار موافقة المكتب الخارجي': return { bookingstatus: 'pending_external_office', isLinked: 'true' };
    case 'تمت موافقة المكتب الخارجي، بانتظار الفحص الطبي': return { bookingstatusIn: 'external_office_approved,pending_medical_check' };
    case 'تم الفحص الطبي، وفي انتظار موافقة مكتب العمل': return { bookingstatusIn: 'medical_check_passed,pending_foreign_labor' };
    case 'تمت موافقة مكتب العمل، بانتظار دفع الوكالة': return { bookingstatusIn: 'foreign_labor_approved,pending_agency_payment' };
    case 'تم دفع الوكالة، بانتظار موافقة السفارة': return { bookingstatusIn: 'agency_paid,pending_embassy' };
    case 'موافقة السفارة، بانتظار إصدار التأشيرة': return { bookingstatusIn: 'embassy_approved,pending_visa' };
    case 'تم إصدار التأشيرة، بانتظار تصريح السفر': return { bookingstatusIn: 'visa_issued,pending_travel_permit' };
    case 'تم إصدار تصريح السفر، بانتظار تحديد الوجهات': return { bookingstatus: 'travel_permit_issued' };
    case 'تم تحديد الوجهات، بانتظار وصول واستلام العاملة': return { bookingstatusIn: 'destinations_set,pending_receipt' };
    case 'تم وصول العاملة، بانتظار التسليم للعميل': return { bookingstatus: 'received' };
    default: return {};
  }
}

/** تاريخ العقد (من أول سجل وصول) بصيغة YYYY-MM-DD للعرض والعداد */
function contractDateIsoFromBooking(booking: any): string | null {
  const raw = booking?.arrivals?.[0]?.DateOfApplication ?? booking?.arrivals?.DateOfApplication;
  if (raw == null || raw === '') return null;
  const d = typeof raw === 'string' ? new Date(raw) : raw instanceof Date ? raw : new Date(String(raw));
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().split('T')[0];
}

export interface OrderFinancialStatusInfo {
  code: 'paid_full_single' | 'paid_full_two' | 'two_installments_with_sanad' | 'two_installments_no_sanad' | 'unpaid' | 'no_statement';
  label: string;
  badgeBg: string;
  badgeText: string;
  badgeBorder: string;
  tooltip: string;
  icon: string;
  total: number;
  paid: number;
  remaining: number;
  hasSanad: boolean;
  sanadUrl: string | null;
}

function extractStatement(order: any) {
  if (!order) return null;
  const raw = order.clientAccountStatement;
  if (!raw) return null;
  if (Array.isArray(raw)) {
    return raw.length > 0 ? raw[0] : null;
  }
  if (typeof raw === 'object') {
    return raw;
  }
  return null;
}

function extractEntries(statement: any): any[] {
  if (!statement) return [];
  const raw = statement.entries;
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    } catch {}
  }
  return [];
}

export function getOrderFinancialStatus(order: any): OrderFinancialStatusInfo {
  const statement = extractStatement(order);

  if (!statement) {
    const rawTotal = Number(order?.Total || 0);
    const rawPaid = Number(order?.paid || 0);
    const sanadUrl = order?.orderDocument || null;
    const hasSanad = Boolean(sanadUrl && sanadUrl.trim() !== '' && sanadUrl !== 'عرض' && sanadUrl !== 'غير متوفر');
    return {
      code: 'no_statement',
      label: 'لا يوجد سجل مالي',
      badgeBg: 'bg-white',
      badgeText: 'text-gray-800',
      badgeBorder: 'border-gray-200',
      tooltip: 'لم يتم إنشاء كشف حساب أو سجل مالي لهذا الطلب بعد في النظام.',
      icon: '📋',
      total: rawTotal,
      paid: rawPaid,
      remaining: Math.max(0, rawTotal - rawPaid),
      hasSanad,
      sanadUrl,
    };
  }

  const entries = extractEntries(statement);

  let totalDebit = 0;
  let totalCredit = 0;
  let remainingBalance = 0;

  if (entries.length > 0) {
    totalDebit = entries.reduce((sum: number, entry: any) => sum + Number(entry.debit || 0), 0);
    totalCredit = entries.reduce((sum: number, entry: any) => sum + Number(entry.credit || 0), 0);
    remainingBalance = totalDebit - totalCredit;
  } else {
    totalDebit = Number(statement.totalRevenue ?? order?.Total ?? 0);
    totalCredit = Number(statement.totalExpenses ?? order?.paid ?? 0);
    remainingBalance = Number(statement.netAmount ?? (totalDebit - totalCredit));
  }

  const sanadUrl = order?.orderDocument || statement?.attachment || null;
  const hasSanad = Boolean(sanadUrl && sanadUrl.trim() !== '' && sanadUrl !== 'عرض' && sanadUrl !== 'غير متوفر');

  const isThreeInstallments =
    order?.Installments === 3 ||
    order?.PaymentMethod === 'three-installments' ||
    order?.PaymentMethod === 'ثلاث دفعات' ||
    order?.PaymentMethod === 'ثلاثة دفعات';

  const isTwoInstallments =
    !isThreeInstallments && (
      order?.Installments === 2 ||
      order?.PaymentMethod === 'two-installments' ||
      order?.PaymentMethod === 'دفعتين' ||
      (entries.length > 0 && entries.some((e: any) => String(e?.description || '').includes('دفعة أولى') || String(e?.description || '').includes('دفعة ثانية')))
    );

  // Case A: Fully Paid (Remaining <= 0)
  if (remainingBalance <= 0 && (totalCredit > 0 || totalDebit === 0)) {
    if (isThreeInstallments) {
      return {
        code: 'paid_full_two',
        label: 'مسدد بالكامل (اكتملت 3 دفعات)',
        badgeBg: 'bg-white',
        badgeText: 'text-gray-800',
        badgeBorder: 'border-gray-200',
        tooltip: 'كان الطلب مجدولاً على 3 دفعات، وتم سداد كامل المستحقات واكتمال الدفعات بنجاح.',
        icon: '🔵',
        total: totalDebit,
        paid: totalCredit,
        remaining: 0,
        hasSanad,
        sanadUrl,
      };
    } else if (isTwoInstallments) {
      return {
        code: 'paid_full_two',
        label: 'مسدد بالكامل (اكتملت الدفعتين)',
        badgeBg: 'bg-white',
        badgeText: 'text-gray-800',
        badgeBorder: 'border-gray-200',
        tooltip: 'كان الطلب مجدولاً على دفعتين، وتم سداد كامل المستحقات واكتمال الدفعتين بنجاح.',
        icon: '🔵',
        total: totalDebit,
        paid: totalCredit,
        remaining: 0,
        hasSanad,
        sanadUrl,
      };
    } else {
      return {
        code: 'paid_full_single',
        label: 'مسدد بالكامل (دفعة واحدة)',
        badgeBg: 'bg-white',
        badgeText: 'text-gray-800',
        badgeBorder: 'border-gray-200',
        tooltip: 'تم سداد كامل قيمة العقد دفعة واحدة بنجاح، ولا توجد أي مستحقات متبقية على العميل.',
        icon: '🟢',
        total: totalDebit,
        paid: totalCredit,
        remaining: 0,
        hasSanad,
        sanadUrl,
      };
    }
  }

  // Case B: No payment made yet (Unpaid / pending)
  if (totalCredit <= 0) {
    return {
      code: 'unpaid',
      label: 'معلق (لم يُسدد أي مبلغ)',
      badgeBg: 'bg-white',
      badgeText: 'text-gray-800',
      badgeBorder: 'border-gray-200',
      tooltip: 'يوجد سجل محاسبي مسجل للطلب ولكن لم يتم استلام أو سداد أي دفعة حتى الآن (المبلغ معلق بالكامل).',
      icon: '🔴',
      total: totalDebit,
      paid: 0,
      remaining: remainingBalance,
      hasSanad,
      sanadUrl,
    };
  }

  // Determine remaining installments count text
  let remainingInstallmentsText = 'متبقي دفعة';
  let installmentsTooltipDetail = '';
  if (isThreeInstallments) {
    const paidPaymentsCount = entries.filter((e: any) => 
      e?.entryType === 'payment' || 
      (Number(e?.credit) > 0 && e?.entryType !== 'invoice') ||
      String(e?.description || '').includes('دفعة') ||
      String(e?.description || '').includes('سداد')
    ).length;

    const hasSecondPayment = entries.some((e: any) => 
      String(e?.description || '').includes('دفعة ثانية') || 
      String(e?.description || '').includes('دفعة 2')
    ) || paidPaymentsCount >= 2;

    if (hasSecondPayment) {
      remainingInstallmentsText = 'متبقي دفعة';
      installmentsTooltipDetail = 'العقد بنظام 3 دفعات، تم سداد دفعتين ومتبقي الدفعة الثالثة والأخيرة';
    } else {
      remainingInstallmentsText = 'متبقي دفعتين';
      installmentsTooltipDetail = 'العقد بنظام 3 دفعات، تم سداد الدفعة الأولى ومتبقي دفعتين (الثانية والثالثة)';
    }
  } else if (isTwoInstallments) {
    remainingInstallmentsText = 'متبقي دفعة';
    installmentsTooltipDetail = 'العقد بنظام دفعتين، تم سداد الدفعة الأولى ومتبقي الدفعة الثانية';
  } else if (order?.Installments && order.Installments > 1) {
    const paidCount = Math.max(1, entries.filter((e: any) => e?.entryType === 'payment' || Number(e?.credit) > 0).length);
    const remCount = Math.max(1, order.Installments - paidCount);
    remainingInstallmentsText = remCount === 1 ? 'متبقي دفعة' : remCount === 2 ? 'متبقي دفعتين' : `متبقي ${remCount} دفعات`;
    installmentsTooltipDetail = `العقد بنظام ${order.Installments} أقساط، متبقي ${remCount} دفعات`;
  }

  // Case C: Partial Payment (Remaining > 0)
  const systemName = isThreeInstallments ? '3 دفعات' : isTwoInstallments ? 'دفعتين' : 'أقساط';
  if (hasSanad) {
    return {
      code: 'two_installments_with_sanad',
      label: `${systemName} — ${remainingInstallmentsText} (سند لأمر موثق)`,
      badgeBg: 'bg-white',
      badgeText: 'text-gray-800',
      badgeBorder: 'border-gray-200',
      tooltip: `${installmentsTooltipDetail || (isThreeInstallments ? 'العقد بنظام 3 دفعات' : 'العقد بنظام أقساط')} مع وجود سند لأمر موثق ومرفوع نظامياً.`,
      icon: '🟠',
      total: totalDebit,
      paid: totalCredit,
      remaining: remainingBalance,
      hasSanad: true,
      sanadUrl,
    };
  } else {
    return {
      code: 'two_installments_no_sanad',
      label: `${systemName} — ${remainingInstallmentsText} (بدون سند لأمر ⚠️)`,
      badgeBg: 'bg-white',
      badgeText: 'text-gray-800',
      badgeBorder: 'border-gray-200',
      tooltip: `تنبيه هام: ${installmentsTooltipDetail || (isThreeInstallments ? 'العقد بنظام 3 دفعات' : 'العقد بنظام أقساط')} ولكن ملف سند لأمر غير مرفوع في النظام! يتطلب اتخاذ إجراء.`,
      icon: '🟣',
      total: totalDebit,
      paid: totalCredit,
      remaining: remainingBalance,
      hasSanad: false,
      sanadUrl: null,
    };
  }
}

export const FINANCIAL_STATUS_FILTER_OPTIONS: {
  code: string;
  label: string;
  shortLabel: string;
  icon: string;
  badgeBg: string;
  badgeText: string;
  badgeBorder: string;
  description: string;
}[] = [
  {
    code: 'all',
    label: 'جميع الحالات المالية (عرض الكل)',
    shortLabel: 'الكل',
    icon: '✨',
    badgeBg: 'bg-white',
    badgeText: 'text-gray-700',
    badgeBorder: 'border-gray-200',
    description: 'عرض كافة السجلات دون أي تصفية',
  },
  {
    code: 'paid_full_single',
    label: 'مسدد بالكامل (دفعة واحدة)',
    shortLabel: 'مسدد (دفعة واحدة)',
    icon: '🟢',
    badgeBg: 'bg-white',
    badgeText: 'text-gray-800',
    badgeBorder: 'border-gray-200',
    description: 'تم سداد كامل العقد دفعة واحدة (متبقي: 0)',
  },
  {
    code: 'paid_full_two',
    label: 'مسدد بالكامل (اكتملت الدفعتين)',
    shortLabel: 'مسدد (اكتملت الدفعتين)',
    icon: '🔵',
    badgeBg: 'bg-white',
    badgeText: 'text-gray-800',
    badgeBorder: 'border-gray-200',
    description: 'نظام دفعتين وتم سداد الدفعتين بالكامل',
  },
  {
    code: 'two_installments_with_sanad',
    label: 'دفعتين — متبقي دفعة (مع سند لأمر)',
    shortLabel: 'متبقي دفعة (مع سند)',
    icon: '🟠',
    badgeBg: 'bg-white',
    badgeText: 'text-gray-800',
    badgeBorder: 'border-gray-200',
    description: 'متبقي دفعة ثانية مع وجود سند لأمر موثق',
  },
  {
    code: 'two_installments_no_sanad',
    label: 'دفعتين — متبقي دفعة (بدون سند لأمر ⚠️)',
    shortLabel: 'متبقي دفعة (بدون سند ⚠️)',
    icon: '🟣',
    badgeBg: 'bg-white',
    badgeText: 'text-gray-800',
    badgeBorder: 'border-gray-200',
    description: 'متبقي دفعة ثانية وملف السند غير مرفوع',
  },
  {
    code: 'unpaid',
    label: 'معلق (لم يُسدد أي مبلغ)',
    shortLabel: 'معلق (غير مسدد)',
    icon: '🔴',
    badgeBg: 'bg-white',
    badgeText: 'text-gray-800',
    badgeBorder: 'border-gray-200',
    description: 'يوجد سجل مالي مسجل ولكن لم يدفع أي مبلغ',
  },
  {
    code: 'no_statement',
    label: 'لا يوجد سجل مالي',
    shortLabel: 'بدون سجل مالي',
    icon: '📋',
    badgeBg: 'bg-white',
    badgeText: 'text-gray-800',
    badgeBorder: 'border-gray-200',
    description: 'لم يتم إنشاء كشف حساب أو سجل مالي بعد',
  },
];

const ORDER_TABLE_COLUMNS_STORAGE = 'currentorderstest_table_columns_v2';

type OrderTableColKey =
  | 'orderId'
  | 'clientName'
  | 'maidName'
  | 'musanedContract'
  | 'externalOffice'
  | 'financialStatus'
  | 'status';

const ORDER_TABLE_COLUMNS: { key: OrderTableColKey; label: string; locked?: boolean }[] = [
  { key: 'orderId', label: 'رقم الطلب', locked: true },
  { key: 'clientName', label: 'بيانات العميل' },
  { key: 'maidName', label: 'بيانات العاملة' },
  { key: 'musanedContract', label: 'بيانات العقد' },
  { key: 'externalOffice', label: 'اسم المكتب الخارجي' },
  { key: 'financialStatus', label: 'حالة السجل المالي' },
  { key: 'status', label: 'حالة الطلب' },
];

const defaultOrderColumnVisibility = (): Record<OrderTableColKey, boolean> =>
  Object.fromEntries(ORDER_TABLE_COLUMNS.map((c) => [c.key, true])) as Record<OrderTableColKey, boolean>;

function mergeStoredColumnVisibility(raw: unknown): Record<OrderTableColKey, boolean> {
  const base = defaultOrderColumnVisibility();
  if (!raw || typeof raw !== 'object') return base;
  const o = raw as Record<string, boolean>;
  for (const col of ORDER_TABLE_COLUMNS) {
    if (typeof o[col.key] === 'boolean') base[col.key] = o[col.key];
    if (col.locked) base[col.key] = true;
  }
  return base;
}

interface DashboardProps {
  hasPermission: boolean;
  redirectTo?: string;
  recruitmentData: any[]; // Recruitment orders data for initial page
  rentalData: any[]; // Rental orders data for initial page
  initialCounts: {
    totalCount: number; // Total count for the default contract type (recruitment)
    totalPages: number; // Total pages for the default contract type (recruitment)
    recruitment: number; // Total recruitment count
    rental: number; // Total rental count
  };
  initialOffices: any[];
  initialNationalities: any[];
  lastUpdated: string;
}

export default function Dashboard({
  hasPermission: initialHasPermission,
  redirectTo,
  recruitmentData,
  rentalData,
  initialCounts,
  initialOffices,
  initialNationalities,
  lastUpdated
}: DashboardProps) {
  const router = useRouter();
  const [hasPermission, setHasPermission] = useState(initialHasPermission);

  const [userName, setUserName] = useState('');
  // Initial data based on the default contract type ("recruitment")
  const [data, setData] = useState(recruitmentData || []);

  const { page: currentPage, setPage: setCurrentPage, isUrlReady } = useUrlPage(1);
  const hasInitialFetchedRef = useRef(false);
  const [totalCount, setTotalCount] = useState(initialCounts?.recruitment || 0); // Start with recruitment total
  const [totalPages, setTotalPages] = useState(Math.ceil((initialCounts?.recruitment || 0) / 10)); // Calculate initial total pages based on recruitment count

  const [contractType, setContractType] = useState('recruitment');
  const [recruitmentCount, setRecruitmentCount] = useState(initialCounts?.recruitment || 0);
  const [rentalCount, setRentalCount] = useState(initialCounts?.rental || 0);
  const [searchTerm, setSearchTerm] = useState('');
  const [nationality, setNationality] = useState('');
  const [office, setOffice] = useState('');
  const [status, setStatus] = useState('');
  const [dateFilterType, setDateFilterType] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [offices, setOffices] = useState(initialOffices || []);
  const [nationalities, setNationalities] = useState(initialNationalities || []);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isPermissionModalOpen, setIsPermissionModalOpen] = useState(!hasPermission);
  const [isLoading, setIsLoading] = useState(false);
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [activePopup, setActivePopup] = useState<string | null>(null);
  const [clients, setClients] = useState<any[]>([]);
  const [selectedClient, setSelectedClient] = useState<any>(null);
  const [clientSuggestions, setClientSuggestions] = useState<any[]>([]);
  const [showClientSuggestions, setShowClientSuggestions] = useState(false);
  const [clientSearchTerm, setClientSearchTerm] = useState('');
  const [orderColumnVisibility, setOrderColumnVisibility] =
    useState<Record<OrderTableColKey, boolean>>(defaultOrderColumnVisibility);
  const [orderColumnsMenuOpen, setOrderColumnsMenuOpen] = useState(false);
  const orderColumnsMenuRef = useRef<HTMLDivElement>(null);
  const skipNextOrderColumnSave = useRef(true);

  // حالة فلترة السجل المالي
  const [financialStatusFilter, setFinancialStatusFilter] = useState<string>('all');
  const [financialFilterMenuOpen, setFinancialFilterMenuOpen] = useState<boolean>(false);
  const financialFilterMenuRef = useRef<HTMLDivElement>(null);

  // حالة فلترة الجنس (مطابقة لواجهة الترحيل)
  const [genderFilter, setGenderFilter] = useState<'all' | 'female' | 'male'>('all');
  const [genderFilterMenuOpen, setGenderFilterMenuOpen] = useState<boolean>(false);
  const genderFilterMenuRef = useRef<HTMLDivElement>(null);

  // حالة فلترة نوع العقد (الفئات الخمس)
  const [contractCategoryFilter, setContractCategoryFilter] = useState<string>('all');
  const [contractCategoryMenuOpen, setContractCategoryMenuOpen] = useState<boolean>(false);
  const contractCategoryMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (financialFilterMenuRef.current && !financialFilterMenuRef.current.contains(event.target as Node)) {
        setFinancialFilterMenuOpen(false);
      }
      if (genderFilterMenuRef.current && !genderFilterMenuRef.current.contains(event.target as Node)) {
        setGenderFilterMenuOpen(false);
      }
      if (contractCategoryMenuRef.current && !contractCategoryMenuRef.current.contains(event.target as Node)) {
        setContractCategoryMenuOpen(false);
      }
    };
    if (financialFilterMenuOpen || genderFilterMenuOpen || contractCategoryMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [financialFilterMenuOpen, genderFilterMenuOpen, contractCategoryMenuOpen]);

  const getContractTypeMeta = (
    booking: any
  ): {
    key: string;
    label: string;
    dotColor: string;
    textColor: string;
  } => {
    const cat = String(booking?.workerFeeCategory || '').trim();

    if (cat === 'female_named') {
      return { key: 'female_named', label: 'معين', dotColor: '#BE185D', textColor: '#9D174D' };
    }
    if (cat === 'female_unnamed') {
      return { key: 'female_unnamed', label: 'غير معين', dotColor: '#FB7185', textColor: '#BE123C' };
    }
    if (cat === 'male_agency') {
      return { key: 'male_agency', label: 'وكالة رجالية', dotColor: '#1E40AF', textColor: '#1E3A8A' };
    }
    if (cat === 'male_named') {
      return { key: 'male_named', label: 'معين', dotColor: '#0284C7', textColor: '#075985' };
    }
    if (cat === 'male_unnamed') {
      return { key: 'male_unnamed', label: 'غير معين', dotColor: '#60A5FA', textColor: '#1D4ED8' };
    }
    // Old orders without a saved contract fee category — do not guess!
    return { key: 'unspecified', label: 'غير محدد', dotColor: '#9CA3AF', textColor: '#6B7280' };
  };

  const renderGenderIcon = (isMale: boolean) =>
    isMale ? (
      <svg
        className="w-4 h-4 text-blue-600 shrink-0"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2.4}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-label="رجالي"
      >
        <title>رجالي</title>
        <circle cx="10" cy="14" r="5" />
        <path d="M19 5l-5.4 5.4" />
        <path d="M15 5h4v4" />
      </svg>
    ) : (
      <svg
        className="w-4 h-4 text-rose-600 shrink-0"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2.4}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-label="نسائي"
      >
        <title>نسائي</title>
        <circle cx="12" cy="9" r="5" />
        <path d="M12 14v7" />
        <path d="M9 18h6" />
      </svg>
    );

  // البيانات المعروضة في الجدول (يتم جلبها وتصفيتها من الخادم لجميع الصفحات)
  const filteredData = useMemo(() => {
    return data;
  }, [data]);

  // إحصائيات الحالات المالية لكافة السجلات والصفحات
  const [financialStatusCounts, setFinancialStatusCounts] = useState<Record<string, number>>({
    all: 0,
    paid_full_single: 0,
    paid_full_two: 0,
    two_installments_with_sanad: 0,
    two_installments_no_sanad: 0,
    unpaid: 0,
    no_statement: 0,
  });

  // دالة ترجمة حالة الطلب من الإنجليزية إلى العربية
  const translateBookingStatus = (status: string, booking?: any) => {
    const statusTranslations: Record<string, string> = {
      'pending': 'قيد الانتظار، بانتظار الربط',
      'office_link_approved': 'تم الربط مع إدارة المكاتب، بانتظار موافقة المكتب الخارجي',
      'pending_office_link': 'في انتظار الربط مع المكاتب',
      'external_office_approved': 'تمت موافقة المكتب الخارجي، بانتظار الفحص الطبي',
      'pending_external_office': 'في انتظار موافقة المكتب الخارجي',
      'pending_medical_check': 'تمت موافقة المكتب الخارجي، بانتظار الفحص الطبي',
      'medical_check_passed': 'تم الفحص الطبي، وفي انتظار موافقة مكتب العمل',
      'pending_foreign_labor': 'تم الفحص الطبي، وفي انتظار موافقة مكتب العمل',
      'foreign_labor_approved': 'تمت موافقة مكتب العمل، بانتظار دفع الوكالة',
      'pending_agency_payment': 'تمت موافقة مكتب العمل، بانتظار دفع الوكالة',
      'agency_paid': 'تم دفع الوكالة، بانتظار موافقة السفارة',
      'pending_embassy': 'تم دفع الوكالة، بانتظار موافقة السفارة',
      'embassy_approved': 'موافقة السفارة، بانتظار إصدار التأشيرة',
      'pending_visa': 'موافقة السفارة، بانتظار إصدار التأشيرة',
      'visa_issued': 'تم إصدار التأشيرة، بانتظار تصريح السفر',
      'pending_travel_permit': 'تم إصدار التأشيرة، بانتظار تصريح السفر',
      'travel_permit_issued': 'تم إصدار تصريح السفر، بانتظار تحديد الوجهات',
      'destinations_set': 'تم تحديد الوجهات، بانتظار وصول واستلام العاملة',
      'pending_receipt': 'تم تحديد الوجهات، بانتظار وصول واستلام العاملة',
      'received': 'تم وصول العاملة، بانتظار التسليم للعميل',
      'cancelled': 'ملغي',
      'rejected': 'مرفوض',
      'delivered': 'تم التسليم للعميل',
      'new_order': 'طلب جديد، بانتظار الربط',
      'new_orders': 'طلبات جديدة'
    };

    let translated = statusTranslations[status] || status;

    if (status === 'pending_external_office') {
      if (!booking?.arrivals?.[0]?.ExternalDateLinking) {
        translated = 'مازال الطلب، بانتظار الربط مع إدارة المكاتب';
      } else {
        translated = 'تم الربط مع إدارة المكاتب، بانتظار موافقة المكتب الخارجي';
      }
    }

    return translated;
  };

  const handleDateFilterChange = (type: string) => {
    setDateFilterType(type);
    const now = new Date();
    
    if (type === 'all') {
      setDateFrom('');
      setDateTo('');
    } else if (type === 'today') {
      const today = now.toISOString().split('T')[0];
      setDateFrom(today);
      setDateTo(today);
    } else if (type === 'week') {
      const day = now.getDay();
      const diff = day === 6 ? 0 : day + 1; // Assuming Saturday is start of week
      const startOfWeek = new Date(now);
      startOfWeek.setDate(now.getDate() - diff);
      setDateFrom(startOfWeek.toISOString().split('T')[0]);
      setDateTo(now.toISOString().split('T')[0]);
    } else if (type === 'month') {
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
      const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      setDateFrom(startOfMonth.toISOString().split('T')[0]);
      setDateTo(endOfMonth.toISOString().split('T')[0]);
    } else if (type === 'year') {
      const startOfYear = new Date(now.getFullYear(), 0, 1);
      const endOfYear = new Date(now.getFullYear(), 11, 31);
      setDateFrom(startOfYear.toISOString().split('T')[0]);
      setDateTo(endOfYear.toISOString().split('T')[0]);
    } else if (type === 'custom') {
      setDateFrom('');
      setDateTo('');
    }
  };

  const pageSize = 10;

  // Fetch data with filters
  const fetchData = useCallback(async (page = 1) => {
    if (!hasPermission) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    try {
      const queryParams = new URLSearchParams({
        page: page.toString(),
        typeOfContract: contractType,
        ...(searchTerm && { searchTerm }),
        ...(nationality && { Nationalitycopy: nationality }),
        ...(office && { officeName: office }),
        ...(status && bookingStatusQueryFromStepLabel(status)),
        ...(dateFrom && { dateFrom }),
        ...(dateTo && { dateTo }),
        ...(financialStatusFilter && financialStatusFilter !== 'all' && { financialStatus: financialStatusFilter }),
        ...(genderFilter !== 'all' && { gender: genderFilter }),
        ...(contractCategoryFilter !== 'all' && { workerFeeCategory: contractCategoryFilter }),
      });

      const res = await fetch(`/api/currentordersprisma?${queryParams.toString()}`);
      if (!res.ok) {
        throw new Error(`HTTP error! status: ${res.status}`);
      }

      const { homemaids, totalCount, totalPages, recruitment, rental, financialStatusCounts: apiFinancialCounts } = await res.json();
      setData(Array.isArray(homemaids) ? homemaids : []);
      setTotalCount(totalCount || 0);
      setRecruitmentCount(recruitment || 0);
      setRentalCount(rental || 0);
      setTotalPages(totalPages || 1);
      if (apiFinancialCounts) {
        setFinancialStatusCounts(apiFinancialCounts);
      }
      setCurrentPage(page);
    } catch (error) {
      console.error('Error fetching bookings:', error);
      setData([]);
      setTotalCount(0);
      setTotalPages(1);
    } finally {
      setIsLoading(false);
    }
  }, [hasPermission, contractType, searchTerm, nationality, office, status, dateFrom, dateTo, financialStatusFilter, genderFilter, contractCategoryFilter]); // Dependencies for useCallback
useEffect(() => {
  const authToken = localStorage.getItem('token');
  const decoder = authToken ? jwtDecode(authToken) as any : null;
  setUserName(decoder?.username || '');
}, [userName]);
  // Auto search functions for clients
  const searchClients = (searchTerm: string) => {
    if (!searchTerm.trim()) {
      setClientSuggestions([]);
      setShowClientSuggestions(false);
      return;
    }
    
    // Search in the existing clients data
    const filteredClients = clients.filter((client: any) => 
      client.fullname?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      client.phonenumber?.includes(searchTerm)
    );
    
    setClientSuggestions(filteredClients.slice(0, 10)); // Limit to 10 results
    setShowClientSuggestions(true);
  };

  // Handle client search input change
  const handleClientSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setClientSearchTerm(value);
    
    if (value.trim()) {
      searchClients(value);
    } else {
      setClientSuggestions([]);
      setShowClientSuggestions(false);
    }
  };

  // Handle client suggestion click
  const handleClientSuggestionClick = (client: any) => {
    setSelectedClient(client);
    setClientSearchTerm(client.fullname);
    setShowClientSuggestions(false);
  };

  // Handle input blur for suggestions
  const handleClientInputBlur = () => {
    setTimeout(() => {
      setShowClientSuggestions(false);
    }, 200);
  };

  // Fetch clients on mount
  useEffect(() => {
    const fetchClients = async () => {
      try {
        const response = await fetch('/api/autocomplete/clients');
        const data = await response.json();
        if (data.data) {
          setClients(data.data);
        }
      } catch (error) {
        console.error('Error fetching clients:', error);
      }
    };
    fetchClients();
  }, []);

  // Close search results when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (!target.closest('.client-search-container')) {
        setShowClientSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(ORDER_TABLE_COLUMNS_STORAGE);
      if (raw) setOrderColumnVisibility(mergeStoredColumnVisibility(JSON.parse(raw)));
    } catch {
      /* ignore */
    }
    skipNextOrderColumnSave.current = true;
  }, []);

  useEffect(() => {
    if (skipNextOrderColumnSave.current) {
      skipNextOrderColumnSave.current = false;
      return;
    }
    try {
      localStorage.setItem(ORDER_TABLE_COLUMNS_STORAGE, JSON.stringify(orderColumnVisibility));
    } catch {
      /* ignore */
    }
  }, [orderColumnVisibility]);

  useEffect(() => {
    if (!orderColumnsMenuOpen) return;
    const close = (e: MouseEvent) => {
      const t = e.target as Node | null;
      if (!t || !orderColumnsMenuRef.current) return;
      if (!orderColumnsMenuRef.current.contains(t)) setOrderColumnsMenuOpen(false);
    };
    // مرحلة الفقاعة: يُنفَّذ بعد النقر داخل القائمة (مع stopPropagation على القائمة) فلا تُغلق بالخطأ
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [orderColumnsMenuOpen]);

  useEffect(() => {
    const checkAuthAndPermissions = async () => {
      if (typeof window !== 'undefined') {
        setIsCheckingAuth(true);
        
        const authToken = localStorage.getItem('token');
        const decoder = authToken ? jwtDecode(authToken) : null;

        if (!decoder) {
          setHasPermission(false);
          setIsPermissionModalOpen(true);
          setIsCheckingAuth(false);
          router.push("/admin/login"); // Redirect to login if no token or invalid
          return;
        }

        try {
          const response = await fetch('/api/verify-permissions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({}),
          });

          if (!response.ok) {
            console.error("Permission API error:", response.status, response.statusText);
            setHasPermission(false);
            setIsPermissionModalOpen(true);
            setIsCheckingAuth(false);
            return;
          }

          const result = await response.json();

          if (result.hasPermission) {
            setHasPermission(true);
            setIsPermissionModalOpen(false);
          } else {
            setHasPermission(false);
            setIsPermissionModalOpen(true);
          }
        } catch (error) {
          console.error('Authentication error:', error);
          setHasPermission(false);
          setIsPermissionModalOpen(true);
        } finally {
          setIsCheckingAuth(false);
        }
      }
    };

    checkAuthAndPermissions();
  }, []); // Run only once on mount

  // Effect to refetch data when contract type or filters change
  useEffect(() => {
    if (hasPermission && !isCheckingAuth && isUrlReady) {
      if (!hasInitialFetchedRef.current) {
        hasInitialFetchedRef.current = true;
        fetchData(currentPage);
      } else {
        setCurrentPage(1);
        fetchData(1);
      }
    }
  }, [contractType, searchTerm, nationality, office, status, dateFrom, dateTo, financialStatusFilter, genderFilter, contractCategoryFilter, hasPermission, isCheckingAuth, isUrlReady, fetchData]);

const exportedData = async ()=>{

  const query = new URLSearchParams({
    page: "1",
    perPage: "50000",
    ...(searchTerm && { searchTerm }),
    ...(nationality && { Nationalitycopy: nationality }),
    ...(office && { officeName: office }),
    ...(contractType && {typeOfContract:contractType}),
    ...(status && bookingStatusQueryFromStepLabel(status)),
    ...(dateFrom && { dateFrom }),
    ...(dateTo && { dateTo }),
    ...(financialStatusFilter && financialStatusFilter !== 'all' && { financialStatus: financialStatusFilter }),
    ...(genderFilter !== 'all' && { gender: genderFilter }),
    ...(contractCategoryFilter !== 'all' && { workerFeeCategory: contractCategoryFilter }),
  }).toString();
  const res = await fetch(`/api/currentordersprisma?${query}`);
  if (!res.ok) throw new Error("Failed to fetch data");
  const data = await res.json();
  // return contr data.data;
  if(contractType === 'recruitment'){
    return data.homemaids;
  } else if(contractType === 'rental') {
    return data.homemaids;
  } else {
    return data.homemaids;
  }
}
  // Export to PDF
  const exportToPDF = async () => {
    let dataToExport = await exportedData();
    const doc = new jsPDF({ orientation: "landscape" });
    const pageWidth = doc.internal.pageSize.width;
    const pageHeight = doc.internal.pageSize.height;
  // 🔷 تحميل شعار مرة واحدة (لكن نستخدمه في كل صفحة)
  const logo = await fetch('https://recruitmentrawaes.sgp1.cdn.digitaloceanspaces.com/coloredlogo.png');
  const logoBuffer = await logo.arrayBuffer();
  const logoBytes = new Uint8Array(logoBuffer);
  const logoBase64 = Buffer.from(logoBytes).toString('base64');
  
    try {
      doc.addImage(logoBase64, 'PNG', pageWidth - 40, 10, 25, 25);
      const response = await fetch('/fonts/Amiri-Regular.ttf');
      if (!response.ok) throw new Error('Failed to fetch font');
      const fontBuffer = await response.arrayBuffer();
      const fontBytes = new Uint8Array(fontBuffer);
      const fontBase64 = Buffer.from(fontBytes).toString('base64');

      doc.addFileToVFS('Amiri-Regular.ttf', fontBase64);
      doc.addFont('Amiri-Regular.ttf', 'Amiri', 'normal');
      doc.setFont('Amiri', 'normal');
    } catch (error) {
      console.error('Error loading Amiri font:', error);
      return;
    }

    doc.setLanguage('ar');
    doc.setFontSize(16);
    doc.text("طلبات تحت الإجراء", 400, 10, { align: 'right', maxWidth: 700 });

    // دالة لتقصير النص إلى كلمتين فقط
    const truncateToTwoWords = (text: string): string => {
      if (!text || text === 'غير متوفر') return text;
      const words = text.trim().split(/\s+/);
      if (words.length <= 2) return text;
      return words.slice(0, 2).join(' ');
    };

    const tableColumn = [
      'حالة الطلب',
      'حالة السجل المالي',
      'اسم المكتب الخارجي',
      'رقم عقد مساند',
      'مضى منذ تاريخ العقد',
      'رقم جواز السفر',
      'الجنسية',
      'اسم العاملة',
      'رقم العاملة',
      'هوية العميل',
      'جوال العميل',
      'اسم العميل',
      'رقم الطلب',
    ];
    const tableRows = Array.isArray(dataToExport)
      ? dataToExport.map((row) => {
          const elapsed = formatElapsedSinceContractDate(contractDateIsoFromBooking(row));
          const elapsedCell = elapsed ? `مضى ${elapsed}` : '—';
          const finStatus = getOrderFinancialStatus(row);
          return [
            truncateToTwoWords(translateBookingStatus(row.bookingstatus, row) || 'غير متوفر'),
            truncateToTwoWords(finStatus.label),
            truncateToTwoWords(row.HomeMaid?.office?.office || 'غير متوفر'),
            truncateToTwoWords(row.arrivals?.[0]?.InternalmusanedContract || row.arrivals?.InternalmusanedContract || 'غير متوفر'),
            elapsedCell,
            truncateToTwoWords(row.HomeMaid?.Passportnumber || 'غير متوفر'),
            truncateToTwoWords(row.HomeMaid?.office?.Country || 'غير متوفر'),
            truncateToTwoWords(row.HomeMaid?.Name || 'غير متوفر'),
            truncateToTwoWords(String(row.HomeMaid?.id || 'غير متوفر')),
            truncateToTwoWords(row.client?.nationalId || 'غير متوفر'),
            truncateToTwoWords(row.client?.phonenumber || 'غير متوفر'),
            truncateToTwoWords(row.client?.fullname || 'غير متوفر'),
            truncateToTwoWords(String(row.id || 'غير متوفر')),
          ];
        })
      : [];

    doc.autoTable({
      head: [tableColumn],
      body: tableRows,
      styles: {
        font: 'Amiri',
        halign: 'right',
        fontSize: 10,
        cellPadding: 2,
        textColor: [0, 0, 0],
      },
      headStyles: {
        fillColor: [26, 77, 79],
        textColor: [255, 255, 255],
        overflow:'hidden',
        halign: 'right',
      },
      columnStyles: Object.fromEntries(
        Array.from({ length: 13 }, (_, i) => [i, { cellWidth: 'auto' as const, overflow: 'hidden' as const }])
      ),
      margin: { top: 40, right: 10, left: 10 },
      didDrawPage: (data: any) => {
      const pageHeight = doc.internal.pageSize.height;
      const pageWidth = doc.internal.pageSize.width;

      // 🔷 إضافة اللوجو أعلى الصفحة (في كل صفحة)
      doc.addImage(logoBase64, 'PNG', pageWidth - 40, 10, 25, 25);

      // 🔹 كتابة العنوان في أول صفحة فقط (اختياري)
      if (doc.getCurrentPageInfo().pageNumber === 1) {
        doc.setFontSize(12);
        doc.setFont('Amiri', 'normal');
        doc.text('طلبات تحت الإجراء', pageWidth / 2, 20, { align: 'right' });
      }

      // 🔸 الفوتر
      doc.setFontSize(10);
      doc.setFont('Amiri', 'normal');

      doc.text(userName, 10, pageHeight - 10, { align: 'left' });

      const pageNumber = `صفحة ${doc.getCurrentPageInfo().pageNumber}`;
      doc.text(pageNumber, pageWidth / 2, pageHeight - 10, { align: 'center' });

      const dateText =
        "التاريخ: " +
        new Date().toLocaleDateString('ar-EG', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        }) +
        "  الساعة: " +
        new Date().toLocaleTimeString('ar-EG', {
          hour: '2-digit',
          minute: '2-digit',
        });
      doc.text(dateText, pageWidth - 10, pageHeight - 10, { align: 'right' });
    },
      didParseCell: (data: any) => {
        data.cell.styles.halign = 'right';
      },
    });
 

    doc.save('current_orders.pdf');
  };

  // Export to Excel
  const exportToExcel = async () => {
    let dataToExport = await exportedData();
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('طلبات تحت الإجراء', { properties: { defaultColWidth: 20 } });

    worksheet.getRow(1).font = { name: 'Amiri', size: 12 };
    worksheet.getRow(1).alignment = { horizontal: 'right' };
    worksheet.columns = [
      { header: 'رقم الطلب', key: 'id', width: 10 },
      { header: 'اسم العميل', key: 'clientName', width: 20 },
      { header: 'جوال العميل', key: 'clientPhone', width: 15 },
      { header: 'هوية العميل', key: 'clientNationalId', width: 15 },
      { header: 'رقم العاملة', key: 'maidId', width: 15 },
      { header: 'اسم العاملة', key: 'maidName', width: 20 },
      { header: 'الجنسية', key: 'nationality', width: 15 },
      { header: 'رقم جواز السفر', key: 'passport', width: 15 },
      { header: 'رقم عقد مساند', key: 'contract', width: 20 },
      { header: 'مضى منذ تاريخ العقد', key: 'elapsedSinceContract', width: 28 },
      { header: 'اسم المكتب الخارجي', key: 'office', width: 15 },
      { header: 'حالة السجل المالي', key: 'financialStatus', width: 25 },
      { header: 'حالة الطلب', key: 'status', width: 15 }
    ];

    Array.isArray(dataToExport) &&
      dataToExport.forEach((row) => {
        const elapsed = formatElapsedSinceContractDate(contractDateIsoFromBooking(row));
        const finStatus = getOrderFinancialStatus(row);
        worksheet
          .addRow({
            id: row.id || 'غير متوفر',
            clientName: row.client?.fullname || 'غير متوفر',
            clientPhone: row.client?.phonenumber || 'غير متوفر',
            clientNationalId: row.client?.nationalId || 'غير متوفر',
            maidId: row.HomeMaid?.id || 'غير متوفر',
            maidName: row.HomeMaid?.Name || 'غير متوفر',
            nationality: row.HomeMaid?.office?.Country || 'غير متوفر',
            passport: row.HomeMaid?.Passportnumber || 'غير متوفر',
            contract: row.arrivals?.[0]?.InternalmusanedContract || row.arrivals?.InternalmusanedContract || 'غير متوفر',
            elapsedSinceContract: elapsed ? `مضى ${elapsed}` : '—',
            office: row.HomeMaid?.office?.office || 'غير متوفر',
            financialStatus: finStatus.label,
            status: translateBookingStatus(row.bookingstatus, row) || 'غير متوفر',
          })
          .alignment = { horizontal: 'right' };
      });

    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'current_orders.xlsx';
    a.click();
    window.URL.revokeObjectURL(url);
  };

  const handlePageChange = (page: number) => {
    if (page >= 1 && page <= totalPages) {
      setCurrentPage(page);
      fetchData(page);
    }
  };

  const handleResetFilters = () => {
    setSearchTerm('');
    setNationality('');
    setOffice('');
    setStatus('');
    setDateFilterType('all');
    setDateFrom('');
    setDateTo('');
    setFinancialStatusFilter('all');
    setGenderFilter('all');
    setContractCategoryFilter('all');
    setCurrentPage(1); // Reset to first page
    // fetchData(1); // Fetch data with reset filters for page 1
  };

  const handleOpenModal = () => {
    setIsModalOpen(true);
    setActivePopup(null);
    setSelectedClient(null);
    setClientSearchTerm('');
    setClientSuggestions([]);
    setShowClientSuggestions(false);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    setActivePopup(null);
    setSelectedClient(null);
    setClientSearchTerm('');
    setClientSuggestions([]);
    setShowClientSuggestions(false);
    // Optionally refetch data if a new rental order might affect the list
    fetchData(currentPage);
  };

  const openPopup = (popupId: string) => setActivePopup(popupId);
  const closePopup = () => {
    setActivePopup(null);
  };

  const handlePermissionModalClose = () => {
    setIsPermissionModalOpen(false);
    const authToken = localStorage.getItem('token'); // Check localStorage for token
    if (!authToken) {
      router.push("/admin/login");
    } else {
      router.push("/admin/home"); // Or a dashboard where they have access
    }
  };

  const renderPagination = () => {
    const pages = [];
    const maxButtons = 5;
    let startPage = Math.max(1, currentPage - Math.floor(maxButtons / 2));
    let endPage = Math.min(totalPages, startPage + maxButtons - 1);

    if (endPage - startPage + 1 < maxButtons) {
      startPage = Math.max(1, endPage - maxButtons + 1);
    }

    for (let i = startPage; i <= endPage; i++) {
      pages.push(
        <a
          key={i}
          href="#"
          onClick={(e) => {
            e.preventDefault();
            handlePageChange(i);
          }}
          className={`px-2.5 py-1 border rounded text-md ${
            i === currentPage
              ? 'border-teal-900 bg-teal-900 text-white'
              : 'border-gray-300 bg-gray-50 text-gray-800'
          }`}
        >
          {i}
        </a>
      );
    }

    return pages;
  };

  const handleOrderClick = (id: any) => {
    router.push(`/admin/track_order/${id}`);
  };

  const visibleOrderTableColumns = ORDER_TABLE_COLUMNS.filter((c) => orderColumnVisibility[c.key]);
  const visibleOrderColumnCount = Math.max(visibleOrderTableColumns.length, 1);

  const toggleOrderTableColumn = (key: OrderTableColKey) => {
    const def = ORDER_TABLE_COLUMNS.find((c) => c.key === key);
    if (def?.locked) return;
    setOrderColumnVisibility((prev) => {
      if (!prev[key]) return { ...prev, [key]: true };
      const next = { ...prev, [key]: false };
      const visible = ORDER_TABLE_COLUMNS.filter((c) => next[c.key]).length;
      if (visible < 1) return prev;
      return next;
    });
  };

  const resetOrderTableColumns = () => {
    setOrderColumnVisibility(defaultOrderColumnVisibility());
    skipNextOrderColumnSave.current = false;
  };

  // Show loading screen while checking authentication
  if (isCheckingAuth) {
    return (
      <Layout>
        <section className={`flex flex-row mx-auto min-h-screen ${Style["tajawal-regular"]}`} dir="rtl">
          <div className="flex-1 flex items-center justify-center">
            <div className="text-center">
              <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-teal-900 mx-auto mb-4"></div>
              <p className="text-teal-900 text-lg">جاري التحقق من الصلاحيات...</p>
            </div>
          </div>
        </section>
      </Layout>
    );
  }
  return (
    <Layout>
<Head>
  <title>طلبات تحت الإجراء</title>
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
</Head>
      <section id="dashboard" className={`flex flex-row mx-auto min-h-screen ${Style["tajawal-regular"]}`} dir="rtl">
        <div className="flex-1 flex flex-col w-full">
          <main className="p-6 md:p-8">
            <h1 className="text-3xl md:text-4xl font-normal text-black mb-6 text-right">
              طلبات تحت الإجراء
            </h1>
            <div className="bg-white border border-gray-300 rounded-lg p-6 shadow-sm">
              <div className="flex justify-between items-start border-b border-gray-300 mb-6 flex-col sm:flex-row gap-4">
                <div className="flex gap-10">
                  <a
                    // href="#"
                    onClick={(e) => {
                      e.preventDefault();
                      setContractType('recruitment');
                      setCurrentPage(1); // Reset page when changing contract type
                    }}
                    className={`text-md text-gray-500 pb-4 relative flex items-center gap-1 cursor-pointer ${
                      contractType === 'recruitment' ? 'border-b-2 border-black font-bold' : ''
                    }`}
                  >
                    طلبات الاستقدام <span className="text-md align-super">{recruitmentCount}</span>
                  </a>
                  <a
                    onClick={(e) => {
                      e.preventDefault();
                      setContractType('rental');
                      setCurrentPage(1); // Reset page when changing contract type
                    }}
                    className={`text-md text-gray-500 pb-4 relative flex items-center gap-1 cursor-pointer ${
                      contractType === 'rental' ? 'border-b-2 border-black font-bold' : ''
                    }`}
                  >
                    طلبات التأجير <span className="text-md align-super">{rentalCount}</span>
                  </a>
                </div>
                <div className="flex gap-2">
                  {contractType === 'rental' && (
                    <button
                      onClick={handleOpenModal}
                      className="flex items-center gap-1 px-2.5 py-1 rounded bg-teal-900 text-white text-md font-tajawal"
                    >
                      إضافة طلب تأجير
                    </button>
                  )}
                  <button
                    onClick={exportToPDF}
                    className="flex items-center gap-1 px-2.5 py-1 rounded bg-teal-900 text-white text-md font-tajawal"
                  >
                    <DocumentDownloadIcon className="w-4 h-4" />
                    PDF
                  </button>
                  <button
                    onClick={exportToExcel}
                    className="flex items-center gap-1 px-2.5 py-1 rounded bg-teal-900 text-white text-md font-tajawal"
                  >
                    <TableIcon className="w-4 h-4" />
                    Excel
                  </button>
                </div>
              </div>
              <div className="mb-6 flex flex-col gap-3">
                <div className="flex w-full flex-wrap items-center gap-3">
                  <div className="relative shrink-0 w-[220px] h-[38px]">
                    <input
                      type="text"
                      placeholder="بحث"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="w-full h-full bg-gray-50 border border-gray-300 rounded text-sm text-gray-700 text-right pr-2.5 pl-8 outline-none focus:outline-none focus:ring-0 focus:border-teal-700 transition-colors"
                    />
                    <Search className="w-4 h-4 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                  
                  <div className="relative shrink-0 w-[135px] h-[38px]">
                    <select
                      value={status}
                      onChange={(e) => setStatus(e.target.value)}
                      className="w-full h-full bg-gray-50 border border-gray-300 rounded text-sm text-gray-600 cursor-pointer outline-none text-right bg-[position:left_0.5rem_center] !pr-2.5 !pl-7"
                    >
                      <option value="">حالة الطلب</option>
                      {STATUS_FILTER_AR_OPTIONS.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="relative shrink-0 w-[135px] h-[38px]">
                    <select
                      value={nationality}
                      onChange={(e) => setNationality(e.target.value)}
                      className="w-full h-full bg-gray-50 border border-gray-300 rounded text-sm text-gray-600 cursor-pointer outline-none text-right bg-[position:left_0.5rem_center] !pr-2.5 !pl-7"
                    >
                      <option value="">كل الجنسيات</option>
                      {nationalities.map((nat) => (
                        <option key={nat?.Country} value={nat?.Country}>
                          {nat?.Country}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="relative shrink-0 w-[135px] h-[38px]">
                    <select
                      value={office}
                      onChange={(e) => setOffice(e.target.value)}
                      className="w-full h-full bg-gray-50 border border-gray-300 rounded text-sm text-gray-600 cursor-pointer outline-none text-right bg-[position:left_0.5rem_center] !pr-2.5 !pl-7"
                    >
                      <option value="">كل المكاتب</option>
                      {offices.map((off: any) => (
                        <option key={off.id} value={off.office}>
                          {off.office}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="relative shrink-0 w-[185px] h-[38px]">
                    <select
                      value={dateFilterType}
                      onChange={(e) => handleDateFilterChange(e.target.value)}
                      className="w-full h-full bg-gray-50 border border-gray-300 rounded text-sm text-gray-600 cursor-pointer outline-none text-right bg-[position:left_0.5rem_center] !pr-2.5 !pl-7"
                    >
                      <option value="all">تاريخ العقد: جميع الأوقات</option>
                      <option value="today">تاريخ العقد: اليوم</option>
                      <option value="week">تاريخ العقد: هذا الأسبوع</option>
                      <option value="month">تاريخ العقد: هذا الشهر</option>
                      <option value="year">تاريخ العقد: هذه السنة</option>
                      <option value="custom">تاريخ العقد: مخصص</option>
                    </select>
                  </div>

                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="shrink-0 h-[38px] bg-teal-900 text-white border-none rounded px-4 text-sm font-tajawal cursor-pointer hover:bg-teal-950 transition-colors flex items-center justify-center"
                  >
                    إعادة ضبط
                  </button>

                  <div
                    className="relative shrink-0 mr-auto"
                    ref={orderColumnsMenuRef}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setOrderColumnsMenuOpen((o) => !o);
                      }}
                      className="flex items-center gap-1.5 h-[38px] bg-white border border-gray-300 text-teal-900 rounded px-3 text-sm font-tajawal hover:bg-gray-50 cursor-pointer"
                      aria-expanded={orderColumnsMenuOpen}
                      aria-haspopup="true"
                    >
                      <Columns className="w-4 h-4 shrink-0" aria-hidden />
                      أعمدة الجدول
                      <ChevronDown className={`w-4 h-4 shrink-0 transition-transform ${orderColumnsMenuOpen ? 'rotate-180' : ''}`} aria-hidden />
                    </button>
                    {orderColumnsMenuOpen && (
                      <div
                        className="absolute left-0 top-full z-[100] mt-1 min-w-[260px] max-h-[70vh] overflow-y-auto rounded-md border border-gray-200 bg-white py-2 shadow-lg"
                        dir="rtl"
                        role="menu"
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="px-3 pb-2 border-b border-gray-100 flex justify-between items-center gap-2">
                          <span className="text-sm font-medium text-gray-800">إظهار الأعمدة</span>
                          <button
                            type="button"
                            className="text-xs text-teal-800 hover:underline shrink-0"
                            onClick={(e) => {
                              e.stopPropagation();
                              resetOrderTableColumns();
                            }}
                          >
                            إظهار الكل
                          </button>
                        </div>
                        <ul className="py-1">
                          {ORDER_TABLE_COLUMNS.map((col) => (
                            <li key={col.key} className="px-3 py-1.5 hover:bg-gray-50">
                              <label
                                className="flex items-center gap-2 cursor-pointer text-sm text-gray-800"
                                onMouseDown={(e) => e.stopPropagation()}
                                onClick={(e) => e.stopPropagation()}
                              >
                                <input
                                  type="checkbox"
                                  className="rounded border-gray-300 text-teal-900 focus:ring-teal-800"
                                  checked={orderColumnVisibility[col.key]}
                                  disabled={!!col.locked}
                                  onChange={(e) => {
                                    e.stopPropagation();
                                    toggleOrderTableColumn(col.key);
                                  }}
                                />
                                <span className="flex-1 text-right">{col.label}</span>
                                {col.locked && (
                                  <span className="text-[10px] text-gray-400 shrink-0">ثابت</span>
                                )}
                              </label>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>

                {dateFilterType === 'custom' && (
                  <div className="flex w-full flex-wrap items-center gap-4 p-3 bg-gray-50 border border-gray-200 rounded-md shadow-sm">
                    <span className="text-gray-700 text-sm font-bold">تحديد فترة العقد المخصصة:</span>
                    <div className="flex items-center gap-2">
                      <span className="text-gray-600 text-sm">من تاريخ</span>
                      <input
                        type="date"
                        value={dateFrom}
                        onChange={(e) => setDateFrom(e.target.value)}
                        className="bg-white border border-gray-300 rounded px-3 py-1 text-sm text-gray-600 focus:outline-none focus:border-teal-600"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-gray-600 text-sm">إلى تاريخ</span>
                      <input
                        type="date"
                        value={dateTo}
                        onChange={(e) => setDateTo(e.target.value)}
                        className="bg-white border border-gray-300 rounded px-3 py-1 text-sm text-gray-600 focus:outline-none focus:border-teal-600"
                      />
                    </div>
                  </div>
                )}
              </div>
              <div className="overflow-x-auto min-h-[580px] pb-40" dir="rtl">
                {isLoading ? (
                  <div className="flex justify-center items-center py-8">
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-teal-900"></div>
                    <span className="mr-2 text-teal-900">جاري التحميل...</span>
                  </div>
                ) : (
                  <table className="w-full border-collapse min-w-[1000px] text-right">
                    <thead>
                      <tr className="bg-teal-900 ">
                        {visibleOrderTableColumns.map((col) => {
                          if (col.key === 'financialStatus') {
                            const isFilterActive = financialStatusFilter !== 'all';
                            const activeOption = FINANCIAL_STATUS_FILTER_OPTIONS.find((o) => o.code === financialStatusFilter);
                            return (
                              <th
                                key={col.key}
                                className="text-white text-md font-normal p-4 text-right whitespace-nowrap"
                              >
                                <div className="inline-flex items-center gap-2 relative" ref={financialFilterMenuRef}>
                                  <span className="font-semibold text-white">{col.label}</span>
                                  
                                  {/* زر أيقونة الفلتر بجانب النص مباشرة */}
                                  <div className="relative inline-flex items-center">
                                    <button
                                      type="button"
                                      onMouseDown={(e) => {
                                        e.stopPropagation();
                                      }}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        e.preventDefault();
                                        setFinancialFilterMenuOpen((prev) => !prev);
                                      }}
                                      className={`relative p-1.5 rounded-md transition-all duration-200 border cursor-pointer select-none shadow-sm inline-flex items-center justify-center ${
                                        isFilterActive
                                          ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-md ring-2 ring-amber-300/40 hover:bg-amber-300'
                                          : 'bg-teal-800/90 text-teal-100 border-teal-700/80 hover:bg-teal-700 hover:text-white hover:border-teal-500'
                                      }`}
                                      title={isFilterActive ? `مفلتر: ${activeOption?.label || ''}` : 'تصفية حسب حالة السجل المالي'}
                                    >
                                      <Filter className={`w-3.5 h-3.5 ${isFilterActive ? 'text-slate-950 fill-slate-950' : 'text-teal-200'}`} />
                                      {isFilterActive && (
                                        <span className="absolute -top-1 -right-1 w-2 h-2 bg-rose-500 rounded-full border border-teal-900" />
                                      )}
                                    </button>

                                    {/* القائمة المنسدلة للفلترة */}
                                    {financialFilterMenuOpen && (
                                      <div
                                        className="absolute right-0 top-full mt-2 z-[200] min-w-[320px] w-max max-w-sm rounded-xl border border-gray-200 bg-white p-2.5 shadow-2xl text-right font-tajawal animate-in fade-in zoom-in-95 duration-150"
                                        dir="rtl"
                                        onMouseDown={(e) => e.stopPropagation()}
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        <div className="flex items-center justify-between pb-2 mb-2 border-b border-gray-100 px-1">
                                          <div className="flex items-center gap-1.5 text-xs font-bold text-gray-800">
                                            <Filter className="w-3.5 h-3.5 text-teal-800" />
                                            <span>تصفية حالة السجل المالي</span>
                                          </div>
                                          {isFilterActive && (
                                            <button
                                              type="button"
                                              onMouseDown={(e) => e.stopPropagation()}
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                e.preventDefault();
                                                setFinancialStatusFilter('all');
    setGenderFilter('all');
    setContractCategoryFilter('all');
                                                setFinancialFilterMenuOpen(false);
                                              }}
                                              className="text-[11px] text-rose-600 hover:text-rose-700 hover:underline flex items-center gap-0.5 cursor-pointer font-medium"
                                            >
                                              <X className="w-3 h-3" />
                                              إلغاء الفلترة
                                            </button>
                                          )}
                                        </div>

                                        <div className="space-y-1">
                                          {FINANCIAL_STATUS_FILTER_OPTIONS.map((opt) => {
                                            const isSelected = financialStatusFilter === opt.code;
                                            const count = financialStatusCounts[opt.code] || 0;
                                            return (
                                              <button
                                                key={opt.code}
                                                type="button"
                                                onMouseDown={(e) => e.stopPropagation()}
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  e.preventDefault();
                                                  setFinancialStatusFilter(opt.code);
                                                  setFinancialFilterMenuOpen(false);
                                                }}
                                                className={`w-full flex items-center justify-between gap-2 p-2 rounded-lg text-right text-xs transition-all duration-150 cursor-pointer ${
                                                  isSelected
                                                    ? 'bg-teal-50 border border-teal-300 text-teal-950 font-semibold shadow-sm ring-1 ring-teal-200'
                                                    : 'hover:bg-gray-50 text-gray-700 border border-transparent'
                                                }`}
                                              >
                                                <div className="flex items-center gap-2 flex-1 min-w-0">
                                                  <span className="text-sm leading-none shrink-0">{opt.icon}</span>
                                                  <div className="flex flex-col min-w-0 text-right">
                                                    <span className={`text-xs whitespace-nowrap ${isSelected ? 'font-bold text-teal-900' : 'text-gray-800'}`}>
                                                      {opt.label}
                                                    </span>
                                                    <span className="text-[10px] text-gray-400 font-normal whitespace-nowrap">
                                                      {opt.description}
                                                    </span>
                                                  </div>
                                                </div>
                                                <div className="flex items-center gap-1.5 shrink-0">
                                                  <span
                                                    className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                                      count > 0
                                                        ? isSelected
                                                          ? 'bg-teal-600 text-white'
                                                          : 'bg-gray-100 text-gray-700'
                                                        : 'bg-gray-50 text-gray-400'
                                                    }`}
                                                  >
                                                    {count}
                                                  </span>
                                                  {isSelected && <Check className="w-3.5 h-3.5 text-teal-700 shrink-0" />}
                                                </div>
                                              </button>
                                            );
                                          })}
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </th>
                            );
                          }

                          if (col.key === 'maidName') {
                            const isGenderFiltered = genderFilter !== 'all';
                            return (
                              <th
                                key={col.key}
                                className="text-white text-md font-normal p-4 text-right whitespace-nowrap"
                              >
                                <div className="inline-flex items-center gap-2 relative" ref={genderFilterMenuRef}>
                                  <span className="font-semibold text-white">{col.label}</span>
                                  <div className="relative inline-flex items-center">
                                    <button
                                      type="button"
                                      onMouseDown={(e) => e.stopPropagation()}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        e.preventDefault();
                                        setGenderFilterMenuOpen((prev) => !prev);
                                      }}
                                      className={`relative p-1.5 rounded-md transition-all duration-200 border cursor-pointer select-none shadow-sm inline-flex items-center justify-center ${
                                        isGenderFiltered
                                          ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-md ring-2 ring-amber-300/40 hover:bg-amber-300'
                                          : 'bg-teal-800/90 text-teal-100 border-teal-700/80 hover:bg-teal-700 hover:text-white hover:border-teal-500'
                                      }`}
                                      title="تصفية حسب الجنس"
                                    >
                                      <Filter className={`w-3.5 h-3.5 ${isGenderFiltered ? 'text-slate-950 fill-slate-950' : 'text-teal-200'}`} />
                                      {isGenderFiltered && (
                                        <span className="absolute -top-1 -right-1 w-2 h-2 bg-rose-500 rounded-full border border-teal-900" />
                                      )}
                                    </button>

                                    {genderFilterMenuOpen && (
                                      <div
                                        className="absolute right-0 top-full mt-2 z-[200] w-36 rounded-xl border border-gray-200 bg-white py-1.5 shadow-2xl text-right"
                                        dir="rtl"
                                        onMouseDown={(e) => e.stopPropagation()}
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        {[
                                          { id: 'all' as const, label: 'الكل', icon: null },
                                          { id: 'female' as const, label: 'نسائي', icon: renderGenderIcon(false) },
                                          { id: 'male' as const, label: 'رجالي', icon: renderGenderIcon(true) },
                                        ].map((opt) => (
                                          <button
                                            key={opt.id}
                                            type="button"
                                            onClick={() => {
                                              setGenderFilter(opt.id);
                                              setGenderFilterMenuOpen(false);
                                            }}
                                            className={`w-full text-right px-3 py-2 text-xs font-bold flex items-center justify-between hover:bg-teal-50 transition cursor-pointer ${
                                              genderFilter === opt.id ? 'text-teal-800 bg-teal-50/80' : 'text-gray-700'
                                            }`}
                                          >
                                            <span className="inline-flex items-center gap-2">
                                              <span>{opt.label}</span>
                                              {opt.icon}
                                            </span>
                                            {genderFilter === opt.id && (
                                              <svg className="w-3.5 h-3.5 text-teal-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                                              </svg>
                                            )}
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </th>
                            );
                          }
                          if (col.key === 'musanedContract') {
                            const isCatFiltered = contractCategoryFilter !== 'all';
                            return (
                              <th
                                key={col.key}
                                className="text-white text-md font-normal p-4 text-right whitespace-nowrap"
                              >
                                <div className="inline-flex items-center gap-2 relative" ref={contractCategoryMenuRef}>
                                  <span className="font-semibold text-white">{col.label}</span>
                                  <div className="relative inline-flex items-center">
                                    <button
                                      type="button"
                                      onMouseDown={(e) => e.stopPropagation()}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        e.preventDefault();
                                        setContractCategoryMenuOpen((prev) => !prev);
                                      }}
                                      className={`relative p-1.5 rounded-md transition-all duration-200 border cursor-pointer select-none shadow-sm inline-flex items-center justify-center ${
                                        isCatFiltered
                                          ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-md ring-2 ring-amber-300/40 hover:bg-amber-300'
                                          : 'bg-teal-800/90 text-teal-100 border-teal-700/80 hover:bg-teal-700 hover:text-white hover:border-teal-500'
                                      }`}
                                      title="تصفية حسب نوع العقد"
                                    >
                                      <Filter className={`w-3.5 h-3.5 ${isCatFiltered ? 'text-slate-950 fill-slate-950' : 'text-teal-200'}`} />
                                      {isCatFiltered && (
                                        <span className="absolute -top-1 -right-1 w-2 h-2 bg-rose-500 rounded-full border border-teal-900" />
                                      )}
                                    </button>

                                    {contractCategoryMenuOpen && (
                                      <div
                                        className="absolute right-0 top-full mt-2 z-[200] w-44 rounded-xl border border-gray-200 bg-white py-1.5 shadow-2xl text-right"
                                        dir="rtl"
                                        onMouseDown={(e) => e.stopPropagation()}
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        {[
                                          { id: 'all', label: 'الكل', isMale: null as boolean | null },
                                          { id: 'female_named', label: 'معين', isMale: false },
                                          { id: 'female_unnamed', label: 'غير معين', isMale: false },
                                          { id: 'male_named', label: 'معين', isMale: true },
                                          { id: 'male_unnamed', label: 'غير معين', isMale: true },
                                          { id: 'male_agency', label: 'وكالة رجالية', isMale: true },
                                          { id: 'unspecified', label: 'غير محدد (قديم)', isMale: null as boolean | null },
                                        ].map((opt) => (
                                          <button
                                            key={opt.id}
                                            type="button"
                                            onClick={() => {
                                              setContractCategoryFilter(opt.id);
                                              setContractCategoryMenuOpen(false);
                                            }}
                                            className={`w-full text-right px-3 py-2 text-xs font-bold flex items-center justify-between hover:bg-teal-50 transition cursor-pointer ${
                                              contractCategoryFilter === opt.id ? 'text-teal-800 bg-teal-50/80' : 'text-gray-700'
                                            }`}
                                          >
                                            <span className="inline-flex items-center gap-1.5">
                                              {opt.isMale !== null && renderGenderIcon(opt.isMale)}
                                              <span>{opt.label}</span>
                                            </span>
                                            {contractCategoryFilter === opt.id && (
                                              <svg className="w-3.5 h-3.5 text-teal-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                                              </svg>
                                            )}
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </th>
                            );
                          }
                          return (
                            <th
                              key={col.key}
                              className="text-white text-md font-normal p-4 text-right whitespace-nowrap"
                            >
                              {col.label}
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody>
                      {filteredData.length > 0 ? (
                        filteredData.map((booking, rowIndex) => {
                          const contractIso = contractDateIsoFromBooking(booking);
                          const isBottomRows = filteredData.length >= 4 && rowIndex >= filteredData.length - 2;
                          return (
                            <tr key={booking.id} className="bg-gray-50 border-b border-gray-300 last:border-b-0 hover:bg-gray-100/70 transition-colors">
                              {visibleOrderTableColumns.map((col) => {
                                switch (col.key) {
                                  case 'orderId':
                                    return (
                                      <td
                                        key={col.key}
                                        className="p-4 text-md text-gray-800 text-right cursor-pointer"
                                        onClick={() => handleOrderClick(booking.id)}
                                      >
                                        #{booking.id}
                                      </td>
                                    );
                                  case 'clientName':
                                    return (
                                      <td key={col.key} className="p-4 text-md text-gray-800 text-right">
                                        <div className="font-medium text-md text-gray-800 flex flex-nowrap gap-2 items-center whitespace-nowrap">
                                          <span className="cursor-pointer hover:text-teal-700 transition-colors hover:underline" onClick={() => booking.client?.id && router.push(`/admin/clientdetails?id=${booking.client.id}`)}>
                                            {booking.client?.fullname || 'غير متوفر'}
                                          </span>
                                          <span className="text-gray-300 font-normal">|</span>
                                          <span className="flex items-center gap-1 tabular-nums" title="الهوية الوطنية">
                                            <CreditCard className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                                            {booking.client?.nationalId || 'غير متوفر'}
                                          </span>
                                        </div>
                                        <div className="text-sm text-gray-500 mt-1 flex flex-nowrap gap-2 items-center whitespace-nowrap">
                                          <span className="flex items-center gap-1 tabular-nums" title="رقم الجوال"><Phone className="w-3.5 h-3.5 text-gray-400 shrink-0" />{booking.client?.phonenumber || 'غير متوفر'}</span>
                                          <span className="text-gray-300">|</span>
                                          <span className="flex items-center gap-1" title="تاريخ ميلاد العميل">
                                            <Calendar className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                                            {booking.client?.dateofbirth ? (() => {
                                              const gYmd = toGregorianYmd(booking.client.dateofbirth);
                                              const h = gregorianToHijri(gYmd);
                                              const hStr = h ? `${h.year}/${String(h.month).padStart(2, '0')}/${String(h.day).padStart(2, '0')} هـ` : '';
                                              return (
                                                <span className="flex items-center gap-1">
                                                  {hStr && <span className="text-gray-600 font-medium">{hStr}</span>}
                                                  <span dir="ltr" className="text-xs text-gray-400">({gYmd.replace(/-/g, '/')} م)</span>
                                                </span>
                                              );
                                            })() : 'غير متوفر'}
                                          </span>
                                        </div>
                                      </td>
                                    );
                                  case 'maidName':
                                    return (
                                      <td key={col.key} className="p-4 text-md text-gray-800 text-right">
                                        <div className="font-medium whitespace-nowrap flex items-center gap-1.5">
                                          <span className="cursor-pointer hover:text-teal-700 transition-colors hover:underline" onClick={() => booking.HomeMaid?.id && router.push(`/admin/homemaidinfo?id=${booking.HomeMaid.id}`)}>
                                            {booking.HomeMaid?.Name || 'غير متوفر'}
                                          </span>
                                          {renderGenderIcon(Boolean(booking?.isMaleOrder))}
                                        </div>
                                        <div className="text-sm text-gray-500 mt-1 flex flex-nowrap gap-2 items-center whitespace-nowrap">
                                          <span>{booking.HomeMaid?.office?.Country || 'غير متوفر'}</span>
                                          <span className="text-gray-300">|</span>
                                          <span className="flex items-center gap-1" title="رقم جواز السفر"><Book className="w-3.5 h-3.5 text-gray-400" />{booking.HomeMaid?.Passportnumber || 'غير متوفر'}</span>
                                        </div>
                                      </td>
                                    );
                                  case 'musanedContract': {
                                    const contractTypeMeta = getContractTypeMeta(booking);
                                    const contractDateDisplay = contractIso
                                      ? new Intl.DateTimeFormat('en-CA', {
                                          timeZone: 'Asia/Riyadh',
                                          year: 'numeric',
                                          month: '2-digit',
                                          day: '2-digit',
                                        })
                                          .format(new Date(contractIso))
                                          .replace(/-/g, '/')
                                      : null;
                                    const elapsedText = contractIso ? formatElapsedSinceContractDate(contractIso) : null;
                                    const elapsedDays = contractIso ? getElapsedCalendarDaysSinceContract(contractIso) : null;
                                    const isLongDelay = elapsedDays !== null && elapsedDays > 70;
                                    return (
                                      <td key={col.key} className="p-4 text-md text-gray-800 text-right">
                                        <div className="inline-grid grid-cols-[auto_auto_auto] items-center gap-x-2 gap-y-1 whitespace-nowrap">
                                          <span className="font-semibold text-gray-900 tabular-nums text-[15px]">
                                            {booking.arrivals[0]?.InternalmusanedContract || 'غير متوفر'}
                                          </span>
                                          <span className="text-gray-300 text-sm text-center">|</span>
                                          <span
                                            className="inline-flex items-center gap-1.5 text-sm font-semibold leading-snug"
                                            style={{ color: contractTypeMeta.textColor }}
                                          >
                                            <span
                                              className="w-2 h-2 rounded-full shrink-0"
                                              style={{ backgroundColor: contractTypeMeta.dotColor }}
                                            />
                                            <span>{contractTypeMeta.label}</span>
                                          </span>

                                          {contractDateDisplay ? (
                                            <>
                                              <span dir="ltr" className="tabular-nums text-sm text-gray-600 font-medium text-right">
                                                {contractDateDisplay}
                                              </span>
                                              <span className="text-gray-300 text-sm text-center">|</span>
                                              <span
                                                className={`text-sm whitespace-nowrap ${
                                                  isLongDelay ? 'text-red-900 font-semibold' : 'text-gray-700 font-medium'
                                                }`}
                                                title="المدة المنقضية منذ تاريخ العقد (بالأيام)"
                                              >
                                                {elapsedText ? `مضى ${elapsedText}` : '—'}
                                              </span>
                                            </>
                                          ) : (
                                            <span className="col-span-3 text-gray-400 text-sm">—</span>
                                          )}
                                        </div>
                                      </td>
                                    );
                                  }
                                  case 'externalOffice':
                                    return (
                                      <td key={col.key} className="p-4 text-md text-gray-800 text-right">
                                        {booking.HomeMaid?.office?.office || 'غير متوفر'}
                                      </td>
                                    );
                                  case 'financialStatus':
                                    const finStatus = getOrderFinancialStatus(booking);
                                    return (
                                      <td key={col.key} className="p-4 text-md text-gray-800 text-right relative">
                                        <div className="relative inline-block group text-right">
                                          {/* شارة الحالة المالية */}
                                          <div
                                            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border cursor-help shadow-xs transition-all duration-150 hover:shadow ${finStatus.badgeBg} ${finStatus.badgeText} ${finStatus.badgeBorder}`}
                                          >
                                            <span className="text-sm leading-none">{finStatus.icon}</span>
                                            <span className="whitespace-nowrap">{finStatus.label}</span>
                                          </div>

                                          {/* سطر فرعي للمتبقي والسند إن وجد */}
                                          {finStatus.remaining > 0 && finStatus.code !== 'no_statement' && (
                                            <div className="text-xs text-gray-500 mt-1 flex items-center gap-1.5 whitespace-nowrap">
                                              <span>متبقي:</span>
                                              <span className="font-semibold text-gray-700">
                                                {finStatus.remaining.toLocaleString(undefined, {
                                                  minimumFractionDigits: finStatus.remaining % 1 !== 0 ? 2 : 0,
                                                  maximumFractionDigits: 2,
                                                })}{' '}
                                                ر.س
                                              </span>
                                              {finStatus.hasSanad && finStatus.sanadUrl && (
                                                <a
                                                  href={finStatus.sanadUrl}
                                                  target="_blank"
                                                  rel="noopener noreferrer"
                                                  onClick={(e) => e.stopPropagation()}
                                                  className="inline-flex items-center gap-0.5 text-blue-600 hover:text-blue-800 text-[11px] underline font-medium"
                                                  title="عرض ملف السند لأمر"
                                                >
                                                  <FileText className="w-3 h-3" />
                                                  سند لأمر
                                                </a>
                                              )}
                                            </div>
                                          )}

                                          {/* بطاقة الشرح عند التمرير (Tooltip) */}
                                          <div
                                            className={`invisible group-hover:visible opacity-0 group-hover:opacity-100 transition-all duration-200 absolute z-50 ${
                                              isBottomRows ? 'bottom-full mb-2' : 'top-full mt-2'
                                            } right-0 w-72 p-3.5 bg-gray-900 text-white text-xs rounded-xl shadow-2xl pointer-events-auto border border-gray-700`}
                                            dir="rtl"
                                          >
                                            <div className="flex items-center gap-2 pb-2 mb-2 border-b border-gray-700 font-bold text-sm">
                                              <span className="text-base">{finStatus.icon}</span>
                                              <span className="text-white">{finStatus.label}</span>
                                            </div>

                                            <p className="text-gray-300 text-xs leading-relaxed mb-3">
                                              {finStatus.tooltip}
                                            </p>

                                            <div className="bg-gray-800/90 rounded-lg p-2.5 space-y-1.5 text-xs">
                                              <div className="flex justify-between items-center text-gray-300">
                                                <span>إجمالي العقد:</span>
                                                <span className="font-semibold text-white">{finStatus.total > 0 ? `${finStatus.total.toLocaleString()} ر.س` : 'غير محدد'}</span>
                                              </div>
                                              <div className="flex justify-between items-center text-gray-300">
                                                <span>المسدد:</span>
                                                <span className="font-semibold text-emerald-400">{finStatus.paid.toLocaleString()} ر.س</span>
                                              </div>
                                              <div className="flex justify-between items-center text-gray-300 border-t border-gray-700 pt-1">
                                                <span>المتبقي:</span>
                                                <span className={`font-bold ${finStatus.remaining > 0 ? 'text-rose-400' : 'text-gray-300'}`}>
                                                  {finStatus.remaining.toLocaleString()} ر.س
                                                </span>
                                              </div>
                                            </div>

                                            {finStatus.sanadUrl && finStatus.hasSanad && (
                                              <div className="mt-2.5 pt-2 border-t border-gray-700 flex justify-between items-center">
                                                <span className="text-emerald-400 font-medium flex items-center gap-1 text-[11px]">
                                                  ✓ سند لأمر مرفوع وموثق
                                                </span>
                                                <a
                                                  href={finStatus.sanadUrl}
                                                  target="_blank"
                                                  rel="noopener noreferrer"
                                                  onClick={(e) => e.stopPropagation()}
                                                  className="bg-teal-700 hover:bg-teal-600 text-white px-2 py-0.5 rounded text-[11px] font-medium inline-flex items-center gap-1 transition-colors"
                                                >
                                                  <FileText className="w-3 h-3" />
                                                  معاينة السند
                                                </a>
                                              </div>
                                            )}

                                            {!finStatus.hasSanad && (finStatus.code === 'two_installments_no_sanad') && (
                                              <div className="mt-2.5 pt-2 border-t border-gray-700 text-amber-300 text-[11px]">
                                                ⚠️ تنبيه: ملف السند لأمر غير مرفوع في النظام
                                              </div>
                                            )}

                                            {/* سهم التوجيه */}
                                            {isBottomRows ? (
                                              <div className="absolute top-full right-6 -mt-1 border-4 border-transparent border-t-gray-900"></div>
                                            ) : (
                                              <div className="absolute bottom-full right-6 -mb-1 border-4 border-transparent border-b-gray-900"></div>
                                            )}
                                          </div>
                                        </div>
                                      </td>
                                    );
                                  case 'status':
                                    const statusText = translateBookingStatus(booking.bookingstatus, booking) || 'غير متوفر';
                                    const statusParts = statusText.split('، ');
                                    return (
                                      <td key={col.key} className="p-4 text-md text-gray-800 text-right">
                                        {statusParts.map((part, index) => (
                                          <div key={index} className={(index === 0 && statusParts.length > 1) ? "text-sm text-gray-500 mb-1" : "font-semibold text-teal-700"}>
                                            {part}
                                          </div>
                                        ))}
                                      </td>
                                    );
                                  default:
                                    return null;
                                }
                              })}
                            </tr>
                          );
                        })
                      ) : (
                        <tr>
                          <td colSpan={visibleOrderColumnCount} className="p-8 text-center text-gray-500">
                            {financialStatusFilter !== 'all' ? (
                              <div className="flex flex-col items-center justify-center gap-2 py-4">
                                <span className="text-2xl">🔍</span>
                                <span className="font-semibold text-gray-700">لا توجد طلبات تطابق الحالة المالية المحددة في الصفحة الحالية</span>
                                <button
                                  type="button"
                                  onClick={() => setFinancialStatusFilter('all')}
                                  className="text-xs text-teal-800 underline hover:text-teal-900 mt-1 cursor-pointer font-medium"
                                >
                                  إلغاء فلتر الحالة المالية وعرض جميع السجلات
                                </button>
                              </div>
                            ) : (
                              'لا توجد بيانات متاحة'
                            )}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                )}
              </div>
              <div className="flex justify-between items-center mt-6 flex-col sm:flex-row gap-4">
                <p className="text-base text-black">
                  عرض {(currentPage - 1) * pageSize + 1}- {Math.min(currentPage * pageSize, totalCount)} من {totalCount} نتيجة
                </p>
                <div className="flex items-center gap-1.5">
                  <a
                    href="#"
                    onClick={(e) => {
                      e.preventDefault();
                      handlePageChange(currentPage - 1);
                    }}
                    className={`px-2.5 py-1 border rounded text-md ${
                      currentPage === 1 || isLoading ? 'border-gray-300 bg-gray-200 text-gray-500 cursor-not-allowed' : 'border-gray-300 bg-gray-50 text-gray-800'
                    }`}
                  >
                    السابق
                  </a>
                  {renderPagination()}
                  <a
                    // href="#"
                    onClick={(e) => {
                      e.preventDefault();
                      handlePageChange(currentPage + 1);
                    }}
                    className={`px-2.5 py-1 border rounded text-md ${
                      currentPage === totalPages || isLoading ? 'border-gray-300 bg-gray-200 text-gray-500 cursor-not-allowed' : 'border-gray-300 bg-gray-50 text-gray-800'
                    }`}
                  >
                    التالي
                  </a>
                </div>
              </div>
            </div>
          </main>
        </div>
      </section>

      {isModalOpen && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          {!activePopup ? (
            <div className="bg-white rounded-2xl shadow-lg w-full max-w-md text-center relative p-6">
              <button
                className="absolute top-2 left-2 text-gray-600 hover:text-gray-800"
                onClick={handleCloseModal}
              >
                <X className="w-5 h-5" />
              </button>

              <div className="flex flex-col gap-3 w-full">
                <p className="text-base font-medium">تحقق من العميل</p>
                <p className="text-sm text-gray-600">هل العميل موجود مسبقاً؟</p>

                <div className="relative client-search-container">
                  <input
                    type="text"
                    autoFocus
                    value={clientSearchTerm}
                    onChange={handleClientSearchChange}
                    onBlur={handleClientInputBlur}
                    placeholder="ابحث عن العميل بالاسم أو رقم الهاتف"
                    className="w-full p-3 border border-gray-300 rounded-md text-right bg-gray-50"
                  />
                  
                  {/* Client Search Results Dropdown */}
                  {showClientSuggestions && clientSuggestions.length > 0 && (
                    <div className="absolute z-10 w-full mt-1 bg-white border border-gray-300 rounded-md shadow-lg max-h-60 overflow-y-auto">
                      {clientSuggestions.map((client, index) => (
                        <div
                          key={index}
                          onClick={() => handleClientSuggestionClick(client)}
                          className="p-3 hover:bg-gray-100 cursor-pointer border-b border-gray-200 last:border-b-0"
                        >
                          <div className="font-medium text-md">{client.fullname}</div>
                          <div className="text-sm text-gray-500">{client.phonenumber} - {client.city || ''}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex flex-row gap-2">
                  <button 
                    onClick={() => router.push("/admin/clients")} 
                    className="bg-teal-900 text-white px-4 py-2 rounded w-full hover:bg-teal-800 transition duration-200"
                  >
                    عميل جديد
                  </button>
                  <button
                    className="bg-teal-900 text-white px-4 py-2 rounded w-full hover:bg-teal-800 transition duration-200"
                    onClick={() => {
                      router.push(`/admin/rentalform?clientId=${selectedClient?.id}`);
                    }}
                    disabled={!selectedClient}
                  >
                    متابعة طلب تأجير
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-gray-100 p-8 rounded-xl shadow-2xl w-120 text-center transform transition-all duration-300 ease-in-out relative">
              <button
                className="absolute top-2 right-2 text-gray-600 hover:text-gray-800"
                onClick={() => {
                  closePopup();
                  setSelectedClient(null);
                  setClientSearchTerm('');
                }}
              >
                <X className="w-5 h-5" />
              </button>
              <h2 className="text-xl font-semibold mb-4 text-teal-900">اختيار نوع الطلب</h2>
              <p className="text-gray-600 mb-6">هل تريد اختيار من العاملات المتاحات أو حسب المواصفات؟</p>
              {selectedClient && (
                <div className="mb-4 p-3 bg-white rounded-lg border border-gray-200">
                  <p className="text-sm text-gray-600 mb-1">العميل المختار:</p>
                  <p className="font-medium">{selectedClient.fullname}</p>
                  <p className="text-sm text-gray-500">{selectedClient.phonenumber} - {selectedClient.city || ''}</p>
                </div>
              )}
              <div className="flex justify-center gap-4">
                <button
                  className="bg-gray-100 text-gray-800 border-2 border-teal-800 px-6 py-3 rounded-lg hover:bg-gray-200 transition duration-200 text-base font-medium"
                  onClick={() => {
                    closePopup();
                    handleCloseModal();
                    const clientData = selectedClient ? `&clientId=${selectedClient.id}&clientName=${encodeURIComponent(selectedClient.fullname)}&clientPhone=${selectedClient.phonenumber}&clientCity=${selectedClient.city || ''}&contractType=rental` : '&contractType=rental';
                    router.push(`/admin/order-form?type=add-specs${clientData}`);
                  }}
                >
                  حسب المواصفات
                </button>
                <button
                  className="bg-teal-900 text-white px-6 py-3 rounded-lg hover:bg-teal-800 transition duration-200 text-base font-medium"
                  onClick={() => {
                    closePopup();
                    handleCloseModal();
                    const clientData = selectedClient ? `&clientId=${selectedClient.id}&clientName=${encodeURIComponent(selectedClient.fullname)}&clientPhone=${selectedClient.phonenumber}&clientCity=${selectedClient.city || ''}&contractType=rental` : '&contractType=rental';
                    router.push(`/admin/order-form?type=add-available${clientData}`);
                  }}
                >
                  قائمة العاملات المتاحة
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {isPermissionModalOpen && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 w-full max-w-md relative" dir="rtl">
            <button
              onClick={handlePermissionModalClose}
              className="absolute top-4 right-4 text-gray-500 hover:text-gray-800"
            >
              <X className="w-6 h-6" />
            </button>
            <h2 className="text-xl font-bold mb-4 text-right">غير مصرح</h2>
            <p className="text-right mb-4">ليس لديك الصلاحيات اللازمة للوصول إلى هذه الصفحة.</p>
            <button
              onClick={handlePermissionModalClose}
              className="bg-teal-900 text-white rounded px-4 py-2 w-full font-tajawal"
            >
              العودة للصفحة الرئيسية
            </button>
          </div>
        </div>
      )}
    </Layout>
  );
}

/** Next.js يتطلب JSON فقط في getStaticProps — تحويل حقول Date و Decimal من Prisma إلى أرقام ونصوص */
function serializeOrdersForStaticProps(orders: any[]) {
  return orders.map((order) => ({
    ...order,
    Total: order?.Total != null ? Number(order.Total) : null,
    paid: order?.paid != null ? Number(order.paid) : null,
    clientAccountStatement: Array.isArray(order.clientAccountStatement)
      ? order.clientAccountStatement.map((stmt: any) => ({
          ...stmt,
          totalRevenue: stmt?.totalRevenue != null ? Number(stmt.totalRevenue) : null,
          totalExpenses: stmt?.totalExpenses != null ? Number(stmt.totalExpenses) : null,
          netAmount: stmt?.netAmount != null ? Number(stmt.netAmount) : null,
          entries: Array.isArray(stmt.entries)
            ? stmt.entries.map((entry: any) => ({
                ...entry,
                debit: entry?.debit != null ? Number(entry.debit) : null,
                credit: entry?.credit != null ? Number(entry.credit) : null,
                balance: entry?.balance != null ? Number(entry.balance) : null,
              }))
            : [],
        }))
      : [],
    arrivals: Array.isArray(order.arrivals)
      ? order.arrivals.map((a: any) => ({
          ...a,
          DateOfApplication:
            a?.DateOfApplication == null
              ? null
              : typeof a.DateOfApplication === 'string'
                ? a.DateOfApplication
                : new Date(a.DateOfApplication as Date).toISOString(),
        }))
      : order.arrivals,
  }));
}

// Keep getStaticProps for initial load, fetching only the first page
export async function getStaticProps() {
  const pageSize = 10; // Define page size for getStaticProps

  try {
    const currentTime = new Date().toISOString();

    // Fetch initial recruitment orders (first page)
    const recruitmentOrders = await prisma.neworder.findMany({
      orderBy: { id: "desc" },
      select: {
        id: true,
        bookingstatus: true,
        typeOfContract: true,
        orderDocument: true,
        contract: true,
        PaymentMethod: true,
        Installments: true,
        Total: true,
        paid: true,
        clientAccountStatement: {
          select: {
            id: true,
            totalRevenue: true,
            totalExpenses: true,
            netAmount: true,
            attachment: true,
            entries: {
              select: {
                id: true,
                debit: true,
                credit: true,
                balance: true,
                description: true,
              },
            },
          },
        },
        arrivals: { select: { InternalmusanedContract: true, DateOfApplication: true } },
        client: {
          select: {
            fullname: true,
            phonenumber: true,
            nationalId: true,
            id: true,
          }
        },
        HomeMaid: {
          select: {
            Name: true,
            Passportnumber: true,
            id: true,
            office: { select: { office: true, Country: true } }
          }
        },
      },
      where: {
        typeOfContract: "recruitment",
        NOT: {
          OR: [
            {
              bookingstatus: {
                in: ["new_order", "new_orders", "delivered", "cancelled", "rejected", "closed", "مغلق لهروب العاملة من المطار"],
              },
            },
            {
              isContractEnded: true,
            },
            // استبعاد الطلبات التي لديها ملف استلام
            {
              DeliveryDetails: {
                some: {
                  deliveryFile: {
                    not: null,
                  },
                },
              },
            },
          ],
        },
      },
      take: pageSize, // Take only for the first page
    });

    // Fetch initial rental orders (first page)
    const rentalOrders = await prisma.neworder.findMany({
      orderBy: { id: "desc" },
      select: {
        id: true,
        bookingstatus: true,
        typeOfContract: true,
        orderDocument: true,
        contract: true,
        PaymentMethod: true,
        Installments: true,
        Total: true,
        paid: true,
        clientAccountStatement: {
          select: {
            id: true,
            totalRevenue: true,
            totalExpenses: true,
            netAmount: true,
            attachment: true,
            entries: {
              select: {
                id: true,
                debit: true,
                credit: true,
                balance: true,
                description: true,
              },
            },
          },
        },
        arrivals: { select: { InternalmusanedContract: true, DateOfApplication: true } },
        client: {
          select: {
            fullname: true,
            phonenumber: true,
            nationalId: true,
            id: true,
          }
        },
        HomeMaid: {
          select: {
            Name: true,
            Passportnumber: true,
            id: true,
            office: { select: { office: true, Country: true } }
          }
        },
      },
      where: {
        typeOfContract: "rental",
        NOT: {
          OR: [
            {
              bookingstatus: {
                in: ["new_order", "new_orders", "delivered", "cancelled", "rejected", "closed", "مغلق لهروب العاملة من المطار"],
              },
            },
            {
              isContractEnded: true,
            },
            // استبعاد الطلبات التي لديها ملف استلام
            {
              DeliveryDetails: {
                some: {
                  deliveryFile: {
                    not: null,
                  },
                },
              },
            },
          ],
        },
      },
      take: pageSize, // Take only for the first page
    });

    // Fetch offices and nationalities
    const offices = await prisma.offices.findMany({
      select: {
        id: true,
        office: true,
        Country: true,
        phoneNumber: true,
      },
      orderBy: { office: 'asc' }
    });

    // Get unique nationalities from offices
    const countries = offices.map(office => office.Country).filter(Boolean);
    const uniqueCountriesSet = new Set(countries);
    const uniqueCountries = Array.from(uniqueCountriesSet).map(country => ({
      Country: country
    }));

    // Count *all* orders by type (for total counts, not just first page)
    const recruitmentCount = await prisma.neworder.count({
      where: {
        typeOfContract: "recruitment",
        NOT: {
          OR: [
            {
              bookingstatus: {
                in: ["new_order", "new_orders", "delivered", "cancelled", "rejected", "closed", "مغلق لهروب العاملة من المطار"],
              },
            },
            {
              isContractEnded: true,
            },
            // استبعاد الطلبات التي لديها ملف استلام
            {
              DeliveryDetails: {
                some: {
                  deliveryFile: {
                    not: null,
                  },
                },
              },
            },
          ],
        },
      },
    });

    const rentalCount = await prisma.neworder.count({
      where: {
        typeOfContract: "rental",
        NOT: {
          OR: [
            {
              bookingstatus: {
                in: ["new_order", "new_orders", "delivered", "cancelled", "rejected", "closed", "مغلق لهروب العاملة من المطار"],
              },
            },
            {
              isContractEnded: true,
            },
            // استبعاد الطلبات التي لديها ملف استلام
            {
              DeliveryDetails: {
                some: {
                  deliveryFile: {
                    not: null,
                  },
                },
              },
            },
          ],
        },
      },
    });

    // The initial totalCount and totalPages should reflect the default view (recruitment)
    const initialTotalCount = recruitmentCount;
    const initialTotalPages = Math.ceil(initialTotalCount / pageSize);

    return {
      props: {
        hasPermission: true,
        recruitmentData: serializeOrdersForStaticProps(recruitmentOrders),
        rentalData: serializeOrdersForStaticProps(rentalOrders),
        initialCounts: {
          totalCount: initialTotalCount,
          totalPages: initialTotalPages,
          recruitment: recruitmentCount,
          rental: rentalCount,
        },
        initialOffices: offices,
        initialNationalities: uniqueCountries,
        lastUpdated: currentTime,
      },
      revalidate: 30, // Revalidate every 30 seconds
    };
  } catch (err) {
    console.error("ISR data fetching error:", err);
    return {
      props: {
        hasPermission: false,
        redirectTo: "/admin/home",
        recruitmentData: [],
        rentalData: [],
        initialCounts: { totalCount: 0, totalPages: 1, recruitment: 0, rental: 0 },
        initialOffices: [],
        initialNationalities: [],
        lastUpdated: new Date().toISOString(),
      },
      revalidate: 30,
    };
  }
}