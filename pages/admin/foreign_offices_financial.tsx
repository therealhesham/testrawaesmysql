import Head from 'next/head';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import axios from 'axios';
import type { ChangeEvent } from 'react';
import Layout from 'example/containers/Layout';
import { useRouter } from 'next/router';
import { useUrlPage } from 'lib/useUrlPagination';
import Style from "styles/Home.module.css";
import { FileExcelOutlined, FilePdfOutlined, HistoryOutlined } from '@ant-design/icons';
import jsPDF from 'jspdf';
import 'jspdf-autotable';
import ExcelJS from 'exceljs';
import { jwtDecode } from 'jwt-decode';
import { RefreshIcon } from '@heroicons/react/outline';
import { ChevronDown } from 'lucide-react';
import SettlementModal from 'example/components/SettlementModal';
import BulkAddRecordTab from 'example/components/BulkAddRecordTab';
import ModernAddRecordModal from 'example/components/ModernAddRecordModal';
import RecordSettlementHistoryModal from 'example/components/RecordSettlementHistoryModal';
import InvoiceSettlementHistoryModal from 'example/components/InvoiceSettlementHistoryModal';

interface Office {
  id: number;
  office: string;
  Country: string;
  phoneNumber: string;
}

interface FinancialRecord {
  id: number;
  date: string;
  clientName: string;
  contractNumber: string;
  internalMusanedContract?: string; // InternalmusanedContract من arrivallist
  /** تاريخ العقد من arrivallist.DateOfApplication (كما في track_order — ربط إدارة المكاتب) */
  contractDate?: string | null;
  payment: string;
  description: string;
  credit: number;
  debit: number;
  balance: number;
  invoice?: string;
  invoiceNumber?: string | null;
  debitSettlements?: any[];
  creditSettlements?: any[];
  officeId: number;
  office?: Office;
}

interface PaginationData {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

type CurrencyCode = 'SAR' | 'USD';

/** القيم في قاعدة البيانات (credit/debit/balance) مخزنة بالدولار الأمريكي */
const SAR_PER_USD = 3.75;

const CURRENCY_CONFIG: Record<CurrencyCode, { symbol: string; label: string }> = {
  USD: { symbol: '$', label: 'دولار أمريكي (كما في التخزين)' },
  SAR: { symbol: 'ر.س', label: 'ريال سعودي (عرض فقط)' },
};

/** ترتيب التبديل: الدولار أولاً ليطابق التخزين */
const CURRENCY_ORDER: CurrencyCode[] = ['USD', 'SAR'];

function pad2(n: number) {
  return n < 10 ? `0${n}` : String(n);
}

/** تخزين API: yyyy-mm-dd → عرض dd/mm/yyyy */
function isoDateToDMY(iso: string): string {
  if (!iso || typeof iso !== 'string') return '';
  const part = iso.trim().split('T')[0];
  const m = part.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (!y || !mo || !d) return '';
  return `${pad2(d)}/${pad2(mo)}/${y}`;
}

/** إدخال المستخدم dd/mm/yyyy → yyyy-mm-dd */
function parseDMYToIso(dmy: string): string | null {
  const s = dmy.trim().replace(/\s/g, '');
  const match = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return null;
  const day = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const year = parseInt(match[3], 10);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dt = new Date(year, month - 1, day);
  if (dt.getFullYear() !== year || dt.getMonth() !== month - 1 || dt.getDate() !== day) return null;
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export default function ForeignOfficesFinancial() {
  const router = useRouter();
  
  // -- FEATURE FLAGS --
  const useLegacyModal = false;

  // -- STATES --
  const [userName, setUserName] = useState('');
  const [financialRecords, setFinancialRecords] = useState<FinancialRecord[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const PAGE_SIZE_STORAGE_KEY = 'foreign_offices_financial_page_size';
  const [pageSize, setPageSize] = useState<string>('10');
  const [pageSizeLoaded, setPageSizeLoaded] = useState(false);
  const { page: urlPage, setPage: setUrlPage, isUrlReady } = useUrlPage(1);
  const initialOfficeAutoSetRef = useRef(false);
  const hasInitialFetchedRef = useRef(false);
  const [overallTotals, setOverallTotals] = useState<{ debit: number; credit: number; balance: number } | null>(null);
  const [pagination, setPagination] = useState<PaginationData>({
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 0,
  });
  const [filters, setFilters] = useState({
    officeId: '',
    fromDate: '',
    toDate: '',
    groupByInvoice: false,
  });
  const [expandedInvoice, setExpandedInvoice] = useState<string | null>(null);
  const [selectedCurrency, setSelectedCurrency] = useState<CurrencyCode>('USD');
  const [searchTerm, setSearchTerm] = useState('');
  const [offices, setOffices] = useState<Office[]>([]);
  const [loadingOffices, setLoadingOffices] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showSettlementModal, setShowSettlementModal] = useState(false);
  const [activeAddTab, setActiveAddTab] = useState<'new' | 'old' | 'bulk'>('new');
  const [newRecordIsContract, setNewRecordIsContract] = useState(true);
  const [newRecord, setNewRecord] = useState({
    contractNumber: '',
    maidName: '',
    maidPassport: '',
    /** من arrivallist عبر /api/contracts — للعرض فقط */
    contractDate: '',
    clientName: '',
    description: '',
    payment: '',
    credit: '',
    debit: '',
    invoice: '',
    invoiceNumber: '',
    balance: '0',
    date: new Date().toISOString().split('T')[0]
  });
  const [lastBalance, setLastBalance] = useState<number>(0);
  const [contractSuggestions, setContractSuggestions] = useState<
    Array<{
      contractNumber: string;
      officeName: string;
      officeId?: number | null;
      maidName?: string | null;
      passportNumber?: string | null;
    }>
  >([]);
  const [showContractSuggestions, setShowContractSuggestions] = useState(false);
  const [isSearchingContract, setIsSearchingContract] = useState(false);
  const [selectedOfficeName, setSelectedOfficeName] = useState<string>('');
  /** offices.id من اقتراح العقد (من DB عبر /api/contracts/suggestions) */
  const [selectedOfficeIdFromContract, setSelectedOfficeIdFromContract] = useState<
    number | null
  >(null);
  const [manualOfficeId, setManualOfficeId] = useState<string>('');
  const [showEditModal, setShowEditModal] = useState(false);
  const [editRecord, setEditRecord] = useState<FinancialRecord | null>(null);
  const [editForm, setEditForm] = useState({
    clientName: '',
    contractNumber: '',
    maidName: '',
    maidPassport: '',
    description: '',
    payment: '',
    credit: '',
    debit: '',
    balance: '',
    date: '',
  });

  // Modal state for alerts
  const [showAlertModal, setShowAlertModal] = useState(false);
  const [alertMessage, setAlertMessage] = useState('');
  const [alertType, setAlertType] = useState<'success' | 'error'>('success');

  const pageTotals = useMemo(() => {
    return financialRecords.reduce(
      (acc, curr) => {
        let debitRemaining = 0;
        let creditRemaining = 0;

        if (filters.groupByInvoice) {
          debitRemaining = Math.max(0, Number(curr.debit || 0) - Number(curr.totalDebitSettled || 0));
          creditRemaining = Math.max(0, Number(curr.credit || 0) - Number(curr.totalCreditSettled || 0));
        } else {
          const debitSettled = curr.debitSettlements?.reduce((sum: number, s: any) => sum + Number(s.settledAmount), 0) || 0;
          const creditSettled = curr.creditSettlements?.reduce((sum: number, s: any) => sum + Number(s.settledAmount), 0) || 0;
          debitRemaining = Math.max(0, Number(curr.debit || 0) - debitSettled);
          creditRemaining = Math.max(0, Number(curr.credit || 0) - creditSettled);
        }

        return {
          debit: acc.debit + debitRemaining,
          credit: acc.credit + creditRemaining,
        };
      },
      { debit: 0, credit: 0 }
    );
  }, [financialRecords, filters.groupByInvoice]);
  
  // Delete confirmation modal state
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [recordToDelete, setRecordToDelete] = useState<FinancialRecord | null>(null);
  const [selectedClientRecord, setSelectedClientRecord] = useState<FinancialRecord | null>(null);

  // السجل المحدد لعرض تاريخ تسويته
  const [selectedRecordForHistory, setSelectedRecordForHistory] = useState<number | null>(null);
  const [selectedInvoiceForHistory, setSelectedInvoiceForHistory] = useState<string | null>(null);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [showInvoiceHistoryModal, setShowInvoiceHistoryModal] = useState(false);

  const handleShowHistory = (recordId: number) => {
    setSelectedRecordForHistory(recordId);
    setShowHistoryModal(true);
  };

  // File upload state
  const [invoiceFile, setInvoiceFile] = useState<File | null>(null);
  const [invoiceFileName, setInvoiceFileName] = useState<string>('');
  const [uploadingInvoice, setUploadingInvoice] = useState(false);
  const invoiceFileInputRef = useRef<HTMLInputElement>(null);

  const [addModalDateText, setAddModalDateText] = useState('');
  const [editModalDateText, setEditModalDateText] = useState('');

  const showAlert = (message: string, type: 'success' | 'error' = 'success') => {
    setAlertMessage(message);
    setAlertType(type);
    setShowAlertModal(true);
  };

  const fetchFinancialRecords = async (page = 1, limitOverride?: string) => {
    setLoadingData(true);
    try {
      const effectiveLimit = limitOverride ?? pageSize;
      const params = new URLSearchParams({
        page: effectiveLimit === 'all' ? '1' : page.toString(),
        limit: effectiveLimit,
        sortOrder: 'asc',
        ...(filters.officeId && { officeId: filters.officeId }),
        ...(filters.fromDate && { fromDate: filters.fromDate }),
        ...(filters.toDate && { toDate: filters.toDate }),
        ...(searchTerm && { search: searchTerm }),
        ...(filters.groupByInvoice && { groupByInvoice: 'true' }),
        ...(filters.hideSettled && { hideSettled: 'true' }),
      });

      const res = await axios.get(`/api/foreign-offices-financial?${params}`);
      setFinancialRecords(res.data.items || []);
      setPagination(res.data.pagination || pagination);
      if (res.data.totals) {
        setOverallTotals({
          debit: Number(res.data.totals.debit || 0),
          credit: Number(res.data.totals.credit || 0),
          balance: Number(res.data.totals.balance || 0),
        });
      } else {
        setOverallTotals(null);
      }
      setDataError(null);
    } catch (err) {
      console.error('Failed to fetch financial records:', err);
      setDataError('تعذر جلب السجلات');
    } finally {
      setLoadingData(false);
    }
  };

  useEffect(() => {
    try {
      const saved = localStorage.getItem(PAGE_SIZE_STORAGE_KEY);
      if (saved && ['10', '25', '50', '100', 'all'].includes(saved)) {
        setPageSize(saved);
      }
    } catch {}
    setPageSizeLoaded(true);
  }, []);

  const handlePageSizeChange = (newSize: string) => {
    setPageSize(newSize);
    try {
      localStorage.setItem(PAGE_SIZE_STORAGE_KEY, newSize);
    } catch {}
  };

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (token) {
      const decoded = jwtDecode(token) as any;
      setUserName(decoded.username || '');
    }
  }, []);

  useEffect(() => {
    if (!pageSizeLoaded || !isUrlReady) return;
    if (!hasInitialFetchedRef.current) {
      hasInitialFetchedRef.current = true;
      fetchFinancialRecords(urlPage, pageSize);
    } else if (initialOfficeAutoSetRef.current) {
      initialOfficeAutoSetRef.current = false;
      fetchFinancialRecords(urlPage, pageSize);
    } else {
      setUrlPage(1);
      fetchFinancialRecords(1, pageSize);
    }
  }, [filters, searchTerm, pageSize, pageSizeLoaded, isUrlReady]);

  const fetchOffices = async () => {
    setLoadingOffices(true);
    try {
      const res = await axios.get('/api/foreign-offices-financial/offices');
      if (res.data.success && res.data.offices) {
        const officesData = res.data.offices;
        setOffices(officesData);
        
        // Select office with highest transaction count by default
        if (officesData.length > 0 && !filters.officeId) {
          const topOffice = [...officesData].sort((a, b) => 
            (b._count?.financialRecords || 0) - (a._count?.financialRecords || 0)
          )[0];
          
          if (topOffice && topOffice._count?.financialRecords > 0) {
            initialOfficeAutoSetRef.current = true;
            setFilters(prev => ({ ...prev, officeId: topOffice.id.toString() }));
          }
        }
      }
    } catch (err) {
      console.error('Failed to fetch offices:', err);
      showAlert('تعذر جلب قائمة المكاتب', 'error');
    } finally {
      setLoadingOffices(false);
    }
  };

  useEffect(() => {
    fetchOffices();
  }, []);

  useEffect(() => {
    if (showAddModal) {
      setAddModalDateText(isoDateToDMY(newRecord.date));
    }
  }, [showAddModal]);

  // Close contract suggestions when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (!target.closest('.contract-search-container')) {
        setShowContractSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  const handleFilterChange = (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFilters((prev) => ({ ...prev, [name]: value }));
  };

  const handleCurrencyToggle = () => {
    setSelectedCurrency((prev) => {
      const idx = CURRENCY_ORDER.indexOf(prev);
      return CURRENCY_ORDER[(idx + 1) % CURRENCY_ORDER.length];
    });
  };

  const formatCurrency = (amount: number | string, currency: CurrencyCode = 'USD') => {
    const usdStored = Number(amount);
    if (!Number.isFinite(usdStored)) return '-';
    const value = currency === 'USD' ? usdStored : usdStored * SAR_PER_USD;
    const { symbol } = CURRENCY_CONFIG[currency];
    return `${value.toLocaleString('en-US', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    })} ${symbol}`;
  };

  const renderDualCurrency = (amount: number | string, colorClass: string = 'text-gray-800', sarColorClass: string = 'text-gray-500') => {
    const usd = formatCurrency(amount, 'USD');
    const sar = formatCurrency(amount, 'SAR');
    if (usd === '-') return '-';
    return (
      <div className="flex flex-col items-center justify-center">
        <span className={`text-sm font-semibold ${colorClass}`}>{usd}</span>
        <span className={`text-[10px] ${sarColorClass} font-normal leading-tight`}>{sar}</span>
      </div>
    );
  };

  const formatDualConcise = (amount: number | string) => {
    const usd = formatCurrency(amount, 'USD');
    const sar = formatCurrency(amount, 'SAR');
    if (usd === '-') return '-';
    return `${usd} (${sar})`;
  };

  function getDate(date: string) {
    if (!date) return null;
    const currentDate = new Date(date);
    const formatted = currentDate.getDate() + '/' + (currentDate.getMonth() + 1) + '/' + currentDate.getFullYear();
    return formatted;
  }

  const handlePageChange = (newPage: number) => {
    setUrlPage(newPage);
    fetchFinancialRecords(newPage);
  };

  const handleOfficeClick = (officeId: number) => {
    router.push(`/admin/foreign_offices_financial/${officeId}`);
  };

  const fetchFilteredDataExporting = async () => {
    const query = new URLSearchParams({
      page: "1",
      limit: "1000",
      sortOrder: 'asc',
      ...(filters.officeId && { officeId: filters.officeId }),
      ...(filters.fromDate && { fromDate: filters.fromDate }),
      ...(filters.toDate && { toDate: filters.toDate }),
      ...(searchTerm && { search: searchTerm }),
      ...(filters.groupByInvoice && { groupByInvoice: 'true' }),
      ...(filters.hideSettled && { hideSettled: 'true' }),
    }).toString();
    const res = await fetch(`/api/foreign-offices-financial?${query}`);
    
    if (!res.ok) throw new Error("Failed to fetch data");
    const data = await res.json();
    return data.items || [];
  };

  const exportToPDF = async () => {
    try {
      let dataToExport = financialRecords;
      
      if (filters.officeId || filters.fromDate || filters.toDate || searchTerm) {
        dataToExport = await fetchFilteredDataExporting();
      }

      const doc = new jsPDF({ orientation: 'landscape' });
      const pageWidth = doc.internal.pageSize.width;
      const pageHeight = doc.internal.pageSize.height;

      // تحميل الشعار
      const logo = await fetch('https://recruitmentrawaes.sgp1.cdn.digitaloceanspaces.com/coloredlogo.png');
      const logoBuffer = await logo.arrayBuffer();
      const logoBytes = new Uint8Array(logoBuffer);
      let logoBase64 = '';
      for (let i = 0; i < logoBytes.length; i += 1024) {
        const chunk = logoBytes.slice(i, i + 1024);
        logoBase64 += String.fromCharCode.apply(null, Array.from(chunk));
      }
      logoBase64 = btoa(logoBase64);

      // تحميل خط أميري
      try {
        const response = await fetch('/fonts/Amiri-Regular.ttf');
        if (!response.ok) throw new Error('Failed to fetch font');
        const fontBuffer = await response.arrayBuffer();
        const fontBytes = new Uint8Array(fontBuffer);
        let fontBase64 = '';
        for (let i = 0; i < fontBytes.length; i += 1024) {
          const chunk = fontBytes.slice(i, i + 1024);
          fontBase64 += String.fromCharCode.apply(null, Array.from(chunk));
        }
        fontBase64 = btoa(fontBase64);
        doc.addFileToVFS('Amiri-Regular.ttf', fontBase64);
        doc.addFont('Amiri-Regular.ttf', 'Amiri', 'normal');
        doc.setFont('Amiri', 'normal');
      } catch (error) {
        console.error('Error loading Amiri font:', error);
        showAlert('خطأ في تحميل الخط العربي', 'error');
        return;
      }

      doc.setLanguage('ar');
      doc.setFontSize(12);

      const tableColumn = filters.groupByInvoice ? [
        'صافي الفاتورة',
        'إجمالي دائن',
        'إجمالي مدين',
        'عدد الحركات',
        'الفاتورة المجمعة',
        'المكتب',
        'الدولة',
        'تاريخ أول حركة',
        '#',
      ] : [
        'الرصيد',
        'دائن',
        'مدين',
        'البيان',
        'رقم العقد',
        'تاريخ العقد',
        'اسم العميل',
        'اسم المكتب',
        'الدولة',
        'التاريخ',
        '#',
      ];

      const tableRows = dataToExport.map((row: any, index: number) => {
        if (filters.groupByInvoice) {
          const netValue = Number(row.debit) - Number(row.credit);
          return [
            netValue !== 0 ? formatCurrency(Math.abs(netValue)) + (netValue > 0 ? ' مدين' : ' دائن') : '-',
            row.credit > 0 ? formatCurrency(row.credit) : '-',
            row.debit > 0 ? formatCurrency(row.debit) : '-',
            `${row.recordsCount} حركات`,
            row.invoiceNumber,
            row.office?.office || 'غير متوفر',
            row.office?.Country || 'غير متوفر',
            row.date ? getDate(row.date) : 'غير متوفر',
            (index + 1).toString(),
          ];
        }
        return [
          formatCurrency(row.balance),
          row.credit > 0 ? formatCurrency(row.credit) : '-',
          row.debit > 0 ? formatCurrency(row.debit) : '-',
          row.description || 'غير متوفر',
          row.internalMusanedContract || 'غير متوفر',
          row.contractDate ? getDate(row.contractDate) : 'غير متوفر',
          row.clientName || 'غير متوفر',
          row.office?.office || 'غير متوفر',
          row.office?.Country || 'غير متوفر',
          row.date ? getDate(row.date) : 'غير متوفر',
          (index + 1).toString(),
        ];
      });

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
          halign: 'right',
        },
        margin: { top: 39, right: 10, left: 10 },

        didDrawPage: (data: any) => {
          const pageHeight = doc.internal.pageSize.height;
          const pageWidth = doc.internal.pageSize.width;

          // إضافة اللوجو أعلى الصفحة (في كل صفحة)
          doc.addImage(logoBase64, 'PNG', pageWidth - 40, 10, 25, 25);

          // كتابة العنوان في أول صفحة فقط
          if (doc.getCurrentPageInfo().pageNumber === 1) {
            doc.setFontSize(12);
            doc.setFont('Amiri', 'normal');
            doc.text('كشف حساب للمكاتب الخارجية', pageWidth / 2, 20, { align: 'right' });
          }

          // الفوتر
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

      doc.save('foreign_offices_financial.pdf');
    } catch (error) {
      console.error('Error exporting to PDF:', error);
      showAlert('حدث خطأ أثناء تصدير PDF', 'error');
    }
  };

  const exportToExcel = async () => {
    try {
      let dataToExport = financialRecords;
      
      if (filters.officeId || filters.fromDate || filters.toDate || searchTerm) {
        dataToExport = await fetchFilteredDataExporting();
      }

      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet('كشف حساب للمكاتب الخارجية', { properties: { defaultColWidth: 20 } });
      
      if (filters.groupByInvoice) {
        worksheet.columns = [
          { header: '#', key: 'index', width: 10 },
          { header: 'تاريخ أول حركة', key: 'date', width: 15 },
          { header: 'الدولة', key: 'country', width: 15 },
          { header: 'المكتب', key: 'office', width: 20 },
          { header: 'الفاتورة المجمعة', key: 'invoiceNumber', width: 20 },
          { header: 'عدد الحركات', key: 'recordsCount', width: 15 },
          { header: 'إجمالي مدين', key: 'debit', width: 15 },
          { header: 'إجمالي دائن', key: 'credit', width: 15 },
          { header: 'صافي الفاتورة', key: 'net', width: 15 },
        ];
      } else {
        worksheet.columns = [
          { header: '#', key: 'index', width: 10 },
          { header: 'التاريخ', key: 'date', width: 15 },
          { header: 'الدولة', key: 'country', width: 15 },
          { header: 'اسم المكتب', key: 'office', width: 20 },
          { header: 'اسم العميل', key: 'clientName', width: 20 },
          { header: 'رقم العقد', key: 'contractNumber', width: 15 },
          { header: 'تاريخ العقد', key: 'contractDate', width: 15 },
          { header: 'البيان', key: 'description', width: 20 },
          { header: 'مدين', key: 'debit', width: 15 },
          { header: 'دائن', key: 'credit', width: 15 },
          { header: 'الرصيد', key: 'balance', width: 15 },
        ];
      }

      worksheet.getRow(1).font = { name: 'Amiri', size: 12 };
      worksheet.getRow(1).alignment = { horizontal: 'right' };

      dataToExport.forEach((row: any, index: number) => {
        if (filters.groupByInvoice) {
          const netValue = Number(row.debit) - Number(row.credit);
          worksheet.addRow({
            index: index + 1,
            date: row.date ? getDate(row.date) : 'غير متوفر',
            country: row.office?.Country || 'غير متوفر',
            office: row.office?.office || 'غير متوفر',
            invoiceNumber: row.invoiceNumber,
            recordsCount: `${row.recordsCount} حركات`,
            debit: row.debit > 0 ? formatCurrency(row.debit) : '-',
            credit: row.credit > 0 ? formatCurrency(row.credit) : '-',
            net: netValue !== 0 ? formatCurrency(Math.abs(netValue)) + (netValue > 0 ? ' مدين' : ' دائن') : '-',
          }).alignment = { horizontal: 'right' };
        } else {
          worksheet.addRow({
            index: index + 1,
            date: row.date ? getDate(row.date) : 'غير متوفر',
            country: row.office?.Country || 'غير متوفر',
            office: row.office?.office || 'غير متوفر',
            clientName: row.clientName || 'غير متوفر',
            contractNumber: row.internalMusanedContract || 'غير متوفر',
            contractDate: row.contractDate ? getDate(row.contractDate) : 'غير متوفر',
            description: row.description || 'غير متوفر',
            debit: row.debit > 0 ? formatCurrency(row.debit) : '-',
            credit: row.credit > 0 ? formatCurrency(row.credit) : '-',
            balance: formatCurrency(row.balance),
          }).alignment = { horizontal: 'right' };
        }
      });

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'foreign_offices_financial.xlsx';
      a.click();
      window.URL.revokeObjectURL(url);
    } catch (error) {
      console.error('Error exporting to Excel:', error);
      showAlert('حدث خطأ أثناء تصدير Excel', 'error');
    }
  };

  const handleExport = (type: string) => {
    if (type === 'PDF') {
      exportToPDF();
    } else if (type === 'Excel') {
      exportToExcel();
    }
  };

  const handleSearch = () => {
    fetchFinancialRecords(1);
  };

  const handleResetFilters = () => {
    setFilters({
      officeId: '',
      fromDate: '',
      toDate: '',
      groupByInvoice: false,
    });
    setSearchTerm('');
    fetchFinancialRecords(1);
  };

  const [recalculating, setRecalculating] = useState(false);
  const handleRecalculateBalances = async () => {
    if (recalculating) return;
    const confirmMsg = filters.officeId
      ? 'سيتم إعادة حساب الأرصدة لهذا المكتب فقط بناءً على المعادلة: المدين ينقص والدائن يزيد. هل تريد المتابعة؟'
      : 'سيتم إعادة حساب الأرصدة لكل المكاتب الخارجية بناءً على المعادلة: المدين ينقص والدائن يزيد. هل تريد المتابعة؟';
    if (!window.confirm(confirmMsg)) return;
    setRecalculating(true);
    try {
      const params = filters.officeId ? `?officeId=${filters.officeId}` : '';
      const res = await axios.post(`/api/foreign-offices-financial/recalculate${params}`);
      if (res.data?.success) {
        showAlert(
          `تم إعادة حساب الأرصدة (${res.data.recalculatedOffices ?? 0} مكتب)`,
          'success'
        );
        fetchFinancialRecords(pagination.page);
      } else {
        showAlert('تعذر إعادة حساب الأرصدة', 'error');
      }
    } catch (error) {
      console.error('Error recalculating balances:', error);
      showAlert('حدث خطأ أثناء إعادة حساب الأرصدة', 'error');
    } finally {
      setRecalculating(false);
    }
  };

  const handleInvoiceFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const allowedFileTypes = ['application/pdf', 'image/jpeg', 'image/png', 'image/jpg'];
    if (!allowedFileTypes.includes(file.type)) {
      showAlert('نوع الملف غير مدعوم (PDF، JPEG، PNG فقط)', 'error');
      return;
    }

    setInvoiceFile(file);
    setInvoiceFileName(file.name);
    setUploadingInvoice(true);

    try {
      const res = await fetch(`/api/upload-presigned-url/invoice-${newRecord.contractNumber}`);
      if (!res.ok) throw new Error('فشل في الحصول على رابط الرفع');
      
      const { url, filePath } = await res.json();

      const uploadRes = await fetch(url, {
        method: 'PUT',
        body: file,
        headers: {
          // 'Content-Type': file.type ,
          'x-amz-acl': 'public-read',
        },
      });

      if (!uploadRes.ok) throw new Error('فشل في رفع الملف');
      
      setNewRecord(prev => ({ ...prev, invoice: filePath }));
      setUploadingInvoice(false);
      showAlert('تم رفع الملف بنجاح', 'success');
      
      if (invoiceFileInputRef.current) {
        invoiceFileInputRef.current.value = '';
      }
    } catch (error: any) {
      console.error('Error uploading invoice:', error);
      setUploadingInvoice(false);
      setInvoiceFile(null);
      setInvoiceFileName('');
      showAlert(error.message || 'حدث خطأ أثناء رفع الملف', 'error');
    }
  };

  const handleInvoiceButtonClick = () => {
    if (invoiceFileInputRef.current) {
      invoiceFileInputRef.current.click();
    }
  };

  const resolveOfficeIdByName = (name: string): number | null => {
    const t = name.trim();
    if (!t || t === 'غير محدد') return null;
    return (
      offices.find((o) => (o.office || '').trim().toLowerCase() === t.toLowerCase())?.id ??
      null
    );
  };

  const handleAddRecord = async () => {
    try {
      const dateIso = parseDMYToIso(addModalDateText.trim());
      if (!dateIso) {
        showAlert('أدخل تاريخ الإشعار بالصيغة يوم/شهر/سنة (مثال 19/04/2026)', 'error');
        return;
      }
      const officeIdFromSelection =
        activeAddTab === 'old'
          ? (manualOfficeId ? parseInt(manualOfficeId, 10) : null)
          : (selectedOfficeIdFromContract ??
            (selectedOfficeName ? resolveOfficeIdByName(selectedOfficeName) : null) ??
            (filters.officeId ? parseInt(filters.officeId, 10) : null));
            
      const defaultOfficeId =
        officeIdFromSelection != null && officeIdFromSelection > 0
          ? String(officeIdFromSelection)
          : offices.length > 0
            ? String(offices[0].id)
            : '1';
      // ملاحظة: balance يُحسب على السيرفر تلقائياً ولا يُرسل من هنا
      const response = await axios.post('/api/foreign-offices-financial', {
        ...newRecord,
        date: dateIso,
        officeId: defaultOfficeId,
        credit: parseFloat(newRecord.credit) || 0,
        debit: parseFloat(newRecord.debit) || 0,
      });
      
      if (response.status === 201) {
        setShowAddModal(false);
        const todayIso = new Date().toISOString().split('T')[0];
        setNewRecord({
          contractNumber: '',
          maidName: '',
          maidPassport: '',
          contractDate: '',
          clientName: '',
          description: '',
          payment: '',
          credit: '',
          debit: '',
          invoice: '',
          invoiceNumber: '',
          balance: '0',
          date: todayIso
        });
        setAddModalDateText(isoDateToDMY(todayIso));
        setInvoiceFile(null);
        setInvoiceFileName('');
        setLastBalance(0);
        setSelectedOfficeIdFromContract(null);
        setManualOfficeId('');
        fetchFinancialRecords(pagination.page);
        showAlert('تم إضافة السجل بنجاح', 'success');
      }
    } catch (error) {
      console.error('Error adding record:', error);
      showAlert('حدث خطأ أثناء إضافة السجل', 'error');
    }
  };

  const fetchLastBalance = async (officeId: number) => {
    try {
      // نجلب كل سجلات المكتب مرتبة تصاعدياً (الأقدم أولاً) ونأخذ آخر سجل
      // ده يضمن إن "آخر رصيد" هو فعلاً آخر سجل زمنياً وليس فقط أحدث تاريخ
      const response = await axios.get(
        `/api/foreign-offices-financial?officeId=${officeId}&limit=1000&sortOrder=asc`
      );
      const items = response.data.items || [];
      if (items.length > 0) {
        const lastRecord = items[items.length - 1];
        const balance = Number(lastRecord.balance) || 0;
        setLastBalance(balance);
        return balance;
      }
      setLastBalance(0);
      return 0;
    } catch (error) {
      console.error('Error fetching last balance:', error);
      setLastBalance(0);
      return 0;
    }
  };

  const calculateBalance = (credit: string, debit: string, baseBalance: number) => {
    const creditNum = parseFloat(credit) || 0;
    const debitNum = parseFloat(debit) || 0;
    // المدين يزيده، الدائن ينقصه
    return baseBalance + debitNum - creditNum;
  };

  const handleNewRecordChange = (e: ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    const updatedRecord = { ...newRecord, [name]: value };
    
    // حساب الرصيد تلقائياً عند تغيير المدين أو الدائن
    if (name === 'credit' || name === 'debit') {
      const newBalance = calculateBalance(
        name === 'credit' ? value : updatedRecord.credit,
        name === 'debit' ? value : updatedRecord.debit,
        lastBalance
      );
      updatedRecord.balance = newBalance.toString();
    }
    
    setNewRecord(updatedRecord);
  };

  const searchContracts = async (searchTerm: string) => {
    if (!searchTerm.trim()) {
      setContractSuggestions([]);
      setShowContractSuggestions(false);
      return;
    }
    
    setIsSearchingContract(true);
    try {
      const response = await fetch(`/api/contracts/suggestions?q=${encodeURIComponent(searchTerm)}`);
      if (response.ok) {
        const data = await response.json();
        const raw = (data.suggestions || []) as unknown[];
        const normalized = raw.map((item) => {
          if (typeof item === 'string') {
            return { contractNumber: item, officeName: 'غير محدد', officeId: null as number | null };
          }
          const o = item as Record<string, unknown>;
          const rawId = o.officeId;
          const officeId =
            typeof rawId === 'number' && Number.isFinite(rawId)
              ? rawId
              : rawId != null && String(rawId).trim() !== ''
                ? parseInt(String(rawId), 10)
                : null;
          return {
            contractNumber: String(o.contractNumber ?? ''),
            officeName: String(o.officeName ?? 'غير محدد'),
            officeId: officeId != null && Number.isFinite(officeId) ? officeId : null,
            maidName: o.maidName != null ? String(o.maidName) : null,
            passportNumber: o.passportNumber != null ? String(o.passportNumber) : null,
          };
        }).filter((s) => s.contractNumber);
        setContractSuggestions(normalized);
        setShowContractSuggestions(true);
      } else {
        setContractSuggestions([]);
        setShowContractSuggestions(false);
      }
    } catch (error) {
      console.error('Error searching contracts:', error);
      setContractSuggestions([]);
      setShowContractSuggestions(false);
    } finally {
      setIsSearchingContract(false);
    }
  };

  const fetchContractData = async (contractNumber: string) => {
    try {
      const response = await axios.get(
        `/api/contracts/${encodeURIComponent(contractNumber)}`
      );
      if (response.data && response.status !== 404) {
        setNewRecord((prev) => ({
          ...prev,
          clientName: response.data.client?.fullname || '',
          maidName:
            response.data.maidName != null && response.data.maidName !== ''
              ? String(response.data.maidName)
              : prev.maidName,
          maidPassport:
            response.data.passportNumber != null &&
            response.data.passportNumber !== ''
              ? String(response.data.passportNumber)
              : prev.maidPassport,
          contractDate:
            response.data.contractDate != null && response.data.contractDate !== ''
              ? String(response.data.contractDate)
              : '',
        }));
      } else {
        // إذا لم يتم العثور على بيانات العميل، لا نعرض رسالة خطأ
        // فقط نترك الحقول كما هي
        console.log('Contract data not fully available');
      }
    } catch (error: any) {
      // إذا كان الخطأ 404، لا نعرض رسالة خطأ لأن المستخدم قد يريد إدخال رقم عقد جديد
      if (error.response?.status !== 404) {
        console.error('Error fetching contract:', error);
        showAlert('حدث خطأ أثناء جلب بيانات العقد', 'error');
      }
    }
  };

  const handleContractNumberChange = (e: ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setSelectedOfficeName('');
    setSelectedOfficeIdFromContract(null);
    if (!value.trim()) {
      setNewRecord((prev) => ({
        ...prev,
        contractNumber: value,
        maidName: '',
        maidPassport: '',
        contractDate: '',
      }));
      setContractSuggestions([]);
      setShowContractSuggestions(false);
      return;
    }
    setNewRecord((prev) => ({ ...prev, contractNumber: value }));
    searchContracts(value);
  };

  const handleContractSuggestionClick = async (suggestion: {
    contractNumber: string;
    officeName: string;
    officeId?: number | null;
    maidName?: string | null;
    passportNumber?: string | null;
  }) => {
    setNewRecord((prev) => ({
      ...prev,
      contractNumber: suggestion.contractNumber,
      maidName: suggestion.maidName?.trim() || prev.maidName || '',
      maidPassport: suggestion.passportNumber?.trim() || prev.maidPassport || '',
    }));
    setSelectedOfficeName(suggestion.officeName);
    const idFromApi =
      suggestion.officeId != null && !Number.isNaN(Number(suggestion.officeId))
        ? Number(suggestion.officeId)
        : null;
    const idFromName =
      idFromApi == null && suggestion.officeName
        ? resolveOfficeIdByName(suggestion.officeName)
        : undefined;
    const resolvedOfficeId = idFromApi ?? idFromName ?? null;
    setSelectedOfficeIdFromContract(resolvedOfficeId);
    setShowContractSuggestions(false);
    if (resolvedOfficeId != null) {
      await fetchLastBalance(resolvedOfficeId);
    }
    await fetchContractData(suggestion.contractNumber);
  };

  const handleContractInputBlur = () => {
    setTimeout(() => {
      setShowContractSuggestions(false);
    }, 200);
  };

  const fetchPreviousBalance = async (recordId: number, officeId: number) => {
    try {
      // جلب كل السجلات بترتيب تصاعدي (الأقدم أولاً) للبحث عن السجل السابق زمنياً
      const response = await axios.get(
        `/api/foreign-offices-financial?officeId=${officeId}&limit=1000&sortOrder=asc`
      );
      const records: FinancialRecord[] = response.data.items || [];
      if (records.length === 0) return 0;

      const currentIndex = records.findIndex((r) => r.id === recordId);
      if (currentIndex > 0) {
        return Number(records[currentIndex - 1].balance) || 0;
      }
      // أول سجل في الكشف — لا يوجد رصيد سابق
      return 0;
    } catch (error) {
      console.error('Error fetching previous balance:', error);
      return 0;
    }
  };

  const handleEditClick = async (record: FinancialRecord) => {
    setEditRecord(record);
    
    // جلب الرصيد السابق
    const previousBalance = await fetchPreviousBalance(record.id, record.officeId);
    setLastBalance(previousBalance);

    let maidName = '';
    let maidPassport = '';
    const cn = record.contractNumber?.trim();
    if (cn) {
      try {
        const { data } = await axios.get(`/api/contracts/${encodeURIComponent(cn)}`);
        if (data?.maidName) maidName = String(data.maidName);
        if (data?.passportNumber) maidPassport = String(data.passportNumber);
      } catch {
        /* ignore */
      }
    }

    const dateIso = record.date
      ? new Date(record.date).toISOString().split('T')[0]
      : '';
    setEditForm({
      clientName: record.clientName || '',
      contractNumber: record.contractNumber || '',
      maidName,
      maidPassport,
      description: record.description || '',
      payment: record.payment || '',
      credit: record.credit.toString(),
      debit: record.debit.toString(),
      balance: record.balance.toString(),
      date: dateIso,
    });
    setEditModalDateText(isoDateToDMY(dateIso));
    setShowEditModal(true);
  };

  const handleEditFormChange = (e: ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    const updatedForm = { ...editForm, [name]: value };
    if (name === 'contractNumber' && !value.trim()) {
      updatedForm.maidName = '';
      updatedForm.maidPassport = '';
    }

    // حساب الرصيد تلقائياً عند تغيير المدين أو الدائن
    if (name === 'credit' || name === 'debit') {
      const newBalance = calculateBalance(
        name === 'credit' ? value : updatedForm.credit,
        name === 'debit' ? value : updatedForm.debit,
        lastBalance
      );
      updatedForm.balance = newBalance.toString();
    }
    
    setEditForm(updatedForm);
  };

  const handleUpdateRecord = async () => {
    if (!editRecord) return;

    const dateIso = parseDMYToIso(editModalDateText.trim());
    if (!dateIso) {
      showAlert('أدخل تاريخ الإشعار بالصيغة يوم/شهر/سنة (مثال 19/04/2026)', 'error');
      return;
    }

    try {
      // ملاحظة: balance يُحسب على السيرفر تلقائياً ولا يُرسل من هنا
      const response = await axios.put(`/api/foreign-offices-financial/${editRecord.id}`, {
        date: dateIso,
        clientName: editForm.clientName,
        contractNumber: editForm.contractNumber,
        description: editForm.description,
        payment: editForm.payment,
        credit: parseFloat(editForm.credit) || 0,
        debit: parseFloat(editForm.debit) || 0,
      });
      
      if (response.status === 200) {
        setShowEditModal(false);
        setEditRecord(null);
        fetchFinancialRecords(pagination.page);
        showAlert('تم تعديل السجل بنجاح', 'success');
      }
    } catch (error) {
      console.error('Error updating record:', error);
      showAlert('حدث خطأ أثناء تعديل السجل', 'error');
    }
  };

  const handleDeleteClick = (record: FinancialRecord) => {
    setRecordToDelete(record);
    setShowDeleteModal(true);
  };

  const handleClientDetailsClick = (record: FinancialRecord) => {
    setSelectedClientRecord(record);
  };

  const handleDeleteRecord = async () => {
    if (!recordToDelete) return;
    
    try {
      const response = await axios.delete(`/api/foreign-offices-financial/${recordToDelete.id}`);
      
      if (response.status === 200) {
        setShowDeleteModal(false);
        setRecordToDelete(null);
        fetchFinancialRecords(pagination.page);
        showAlert('تم حذف السجل بنجاح', 'success');
      }
    } catch (error) {
      console.error('Error deleting record:', error);
      showAlert('حدث خطأ أثناء حذف السجل', 'error');
    }
  };

  return (
    <div className="min-h-screen bg-[#F2F3F5] text-gray-900" dir="rtl">
      <Head>
        <title>كشف الحساب للمكاتب الخارجية - وصل للاستقدام</title>
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      </Head>
      
      <Layout>
        <div className={`flex flex-col min-h-screen ${Style["tajawal-regular"]}`}>
          <main className="flex-1 p-4 md:p-8" dir="rtl">
            <div className="flex justify-between items-center mb-10">
              <h2 className="text-3xl text-black">كشف حساب للمكاتب الخارجية</h2>
              <div className="flex gap-4">
                <button
                  className="bg-[#1A4D4F] text-white border-none rounded-md px-4 py-2 flex items-center gap-2 text-md cursor-pointer hover:bg-[#164044]"
                  onClick={() => {
                    if (!filters.officeId) {
                      showAlert('الرجاء اختيار المكتب أولاً', 'error');
                      return;
                    }
                    setShowSettlementModal(true);
                  }}
                >
                  <span>مركز التسوية</span>
                </button>
                <button
                  className="bg-[#1A4D4F] text-white border-none rounded-md px-4 py-2 flex items-center gap-2 text-md cursor-pointer hover:bg-[#164044]"
                  onClick={async () => {
                  const defaultOfficeId = filters.officeId ? parseInt(filters.officeId) : (offices.length > 0 ? offices[0].id : 1);
                  await fetchLastBalance(defaultOfficeId);
                  setSelectedOfficeName(''); // مسح اسم المكتب عند فتح modal جديد
                  setSelectedOfficeIdFromContract(null);
                  setManualOfficeId('');
                  setActiveAddTab('new');
                  setShowAddModal(true);
                }}
              >
                <span>إضافة سجل</span>
                <svg width="8" height="8" viewBox="0 0 8 8" fill="none">
                  <path d="M4 1v6M1 4h6" stroke="white" strokeWidth="2" strokeLinecap="round"/>
                </svg>
              </button>
              </div>
            </div>

            {/* Filters Section */}
            <section className="bg-gray-50 border border-gray-300 rounded-lg p-6 mb-4">
              <div className="flex gap-6 justify-start items-end">
                <div className="flex flex-col gap-2 min-w-56">
                  <label className="text-md text-gray-700 text-right">المكتب</label>
                  <div className="relative">
                    <select
                      name="officeId"
                      value={filters.officeId}
                      onChange={handleFilterChange}
                      disabled={loadingOffices}
                      className="w-full bg-gray-100 border border-gray-300 rounded  text-md text-gray-500 text-right h-[42px] pr-8 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <option value="">جميع المكاتب ({offices.length})</option>
                      {offices.map((office) => (
                        <option key={office.id} value={office.id.toString()}>
                          {office.office}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex flex-col gap-2 min-w-56">
                  <label className="text-md text-gray-700 text-right">من</label>
                  <div className="relative">
                    <input
                      type="date"
                      name="fromDate"
                      value={filters.fromDate}
                      onChange={handleFilterChange}
                      className="w-full bg-gray-100 border border-gray-300 rounded px-4 py-2 text-md text-gray-500 text-right h-[42px]"
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-2 min-w-56">
                  <label className="text-md text-gray-700 text-right">الى</label>
                  <div className="relative">
                    <input
                      type="date"
                      name="toDate"
                      value={filters.toDate}
                      onChange={handleFilterChange}
                      className="w-full bg-gray-100 border border-gray-300 rounded px-4 py-2 text-md text-gray-500 text-right h-[42px]"
                    />
                  </div>
                </div>



                <button
                  className="bg-teal-800 text-white border-none rounded px-4 py-2 text-md cursor-pointer h-[42px] hover:bg-teal-700 transition-colors"
                  onClick={handleSearch}
                >
                  كشف حساب
                </button>

                <button
                  onClick={handleResetFilters}
                  title="إعادة ضبط الفلاتر"
                  className="flex items-center justify-center p-2 rounded-md bg-gray-200 text-gray-600 hover:bg-gray-300 transition-colors h-[42px] w-[42px]"
                >
                  <RefreshIcon className="w-5 h-5" />
                </button>
                  {/* 
                  <button
                    onClick={handleRecalculateBalances}
                    disabled={recalculating}
                    title={filters.officeId ? 'إعادة حساب الأرصدة للمكتب المحدد' : 'إعادة حساب الأرصدة لكل المكاتب'}
                    className="inline-flex items-center gap-2 rounded-lg border-2 border-orange-400 bg-gradient-to-b from-orange-500 to-orange-600 px-4 py-2 text-sm font-bold text-white shadow-md ring-2 ring-orange-200/80 transition hover:from-orange-600 hover:to-orange-700 hover:ring-orange-300 disabled:cursor-not-allowed disabled:border-gray-300 disabled:from-gray-400 disabled:to-gray-500 disabled:ring-0 disabled:shadow-none"
                  >
                    {recalculating ? 'جاري الحساب...' : 'إعادة حساب الأرصدة'}
                  </button>
                  */}
              </div>
            </section>

            {/* Results Section */}
            <section className="bg-[#F2F3F5] border border-[#E0E0E0] rounded-lg shadow-sm">
              {/* Table Controls */}
              <div className="flex justify-between items-center px-4 py-6">
               
                <div className="flex items-center gap-4">
                  <div className="inline-flex shadow-sm rounded-md" role="group">
                    <button
                      onClick={() => setFilters(prev => ({ ...prev, hideSettled: !prev.hideSettled }))}
                      className={`flex items-center gap-2 px-4 py-2 text-sm font-bold transition-colors border border-gray-300 rounded-r-md ${
                        filters.hideSettled 
                          ? 'bg-[#1A4D4F] text-white border-[#1A4D4F] shadow-inner z-10' 
                          : 'bg-white text-gray-700 hover:bg-gray-50'
                      }`}
                      title={filters.hideSettled ? 'إظهار جميع السجلات' : 'إخفاء السجلات المسددة بالكامل'}
                    >
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        {filters.hideSettled ? (
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.478 0-8.268-2.943-9.542-7z" />
                        ) : (
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.542-7a9.978 9.978 0 013.9-5.147M15 12a3 3 0 01-4.243 4.243M9.878 9.878a3 3 0 014.244-4.244M21.542 12a9.978 9.978 0 01-3.9 5.147M3 3l18 18" />
                        )}
                      </svg>
                      <span>
                        {filters.hideSettled ? 'إظهار المسددة' : 'إخفاء المسددة'}
                      </span>
                    </button>
                    
                    <button
                      onClick={() => setFilters(prev => ({ ...prev, groupByInvoice: !prev.groupByInvoice }))}
                      className={`flex items-center gap-2 px-4 py-2 text-sm font-bold transition-colors border border-r-0 border-gray-300 rounded-l-md ${
                        filters.groupByInvoice 
                          ? 'bg-[#1A4D4F] text-white border-[#1A4D4F] border-r-[#1A4D4F] shadow-inner z-10' 
                          : 'bg-white text-gray-700 hover:bg-gray-50'
                      }`}
                      title={filters.groupByInvoice ? 'إلغاء تجميع الفواتير وعرض السجلات الفردية' : 'تجميع السجلات كفواتير'}
                    >
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        {filters.groupByInvoice ? (
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
                        ) : (
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 002-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
                        )}
                      </svg>
                      <span>
                        {filters.groupByInvoice ? 'عرض السجلات' : 'عرض كفواتير'}
                      </span>
                    </button>
                  </div>

                  {/* Page Size Selector (RTL-compliant, persisted in localStorage) */}
                  <div className="flex items-center gap-2">
                    <label htmlFor="foreign-office-page-size" className="text-xs font-bold text-gray-600 whitespace-nowrap">
                      عدد الأسطر:
                    </label>
                    <div className="relative">
                      <select
                        id="foreign-office-page-size"
                        value={pageSize}
                        onChange={(e) => handlePageSizeChange(e.target.value)}
                        className="appearance-none bg-white border border-gray-300 rounded-md h-9 pr-3 pl-9 text-sm font-bold text-gray-700 hover:border-[#1A4D4F] focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F] cursor-pointer"
                      >
                        <option value="10">10</option>
                        <option value="25">25</option>
                        <option value="50">50</option>
                        <option value="100">100</option>
                        <option value="all">الكل</option>
                      </select>
                      <ChevronDown className="w-4 h-4 pointer-events-none text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    </div>
                  </div>
                  <div className="relative">
                    <input
                      type="text"
                      placeholder="بحث (عميل، عقد، بيان، اسم المكتب)"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="w-[428px] p-2 bg-[#F7F8FA] border border-[#E0E0E0] rounded-md text-md text-gray-600 pr-10"
                    />
                    <svg className="absolute right-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <circle cx="11" cy="11" r="8" strokeWidth="2" />
                      <path d="M21 21l-4.35-4.35" strokeWidth="2" strokeLinecap="round" />
                    </svg>
                  </div>
                </div>

                 <div className="flex flex-wrap items-center gap-2">
                  {/* 
                  <button
                    type="button"
                    onClick={handleRecalculateBalances}
                    disabled={recalculating}
                    title={filters.officeId ? 'إعادة حساب الأرصدة لهذا المكتب' : 'إعادة حساب الأرصدة لكل المكاتب'}
                    className="inline-flex items-center gap-2 rounded-lg border-2 border-orange-400 bg-gradient-to-b from-orange-500 to-orange-600 px-4 py-2 text-sm font-bold text-white shadow-md ring-2 ring-orange-200/80 transition hover:from-orange-600 hover:to-orange-700 hover:ring-orange-300 disabled:cursor-not-allowed disabled:border-gray-300 disabled:from-gray-400 disabled:to-gray-500 disabled:ring-0 disabled:shadow-none"
                  >
                    {recalculating ? 'جارٍ الحساب...' : 'إعادة حساب الأرصدة'}
                  </button>
                  */}
                  <button
                    className="bg-[#1A4D4F] text-white border-none rounded-sm px-3  flex items-center gap-1 py-2 text-md hover:bg-[#164044] "
                    onClick={() => handleExport('Excel')}
                  >

<FileExcelOutlined />
                    Excel
                  </button>
                  <button
                    className="bg-[#1A4D4F] text-white border-none rounded-sm px-3  flex items-center gap-1 py-2 text-md hover:bg-[#164044] "
                    onClick={() => handleExport('PDF')}
                  >
                    <FilePdfOutlined  />
                    PDF
                  </button>
                </div>
                
              </div>
              

              {/* Data Table */}
              <div className="overflow-x-auto">
                {filters.groupByInvoice ? (
                  <table className="w-full bg-white border-collapse">
                    <thead>
                      <tr>
                        <th className="bg-[#1A4D4F] text-white p-4 text-center text-md font-normal">#</th>
                        <th className="bg-[#1A4D4F] text-white p-4 text-center text-md font-normal">تاريخ أول حركة</th>
                        <th className="bg-[#1A4D4F] text-white p-4 text-center text-md font-normal">الدولة</th>
                        <th className="bg-[#1A4D4F] text-white p-4 text-center text-md font-normal">المكتب</th>
                        <th className="bg-[#1A4D4F] text-white p-4 text-center text-md font-normal">الفاتورة المجمعة</th>
                        <th className="bg-[#1A4D4F] text-white p-4 text-center text-md font-normal">عدد الحركات</th>
                        <th className="bg-[#1A4D4F] text-white p-4 text-center text-md font-normal">إجمالي مدين</th>
                        <th className="bg-[#1A4D4F] text-white p-4 text-center text-md font-normal">إجمالي دائن</th>
                        <th className="bg-[#1A4D4F] text-white p-4 text-center text-md font-normal">صافي الفاتورة</th>
                        <th className="bg-[#1A4D4F] text-white p-4 text-center text-md font-normal">إجراءات</th>
                      </tr>
                    </thead>
                    <tbody>
                      {loadingData ? (
                        <tr>
                          <td colSpan={9} className="p-8 text-center text-gray-500">جاري التحميل...</td>
                        </tr>
                      ) : dataError ? (
                        <tr>
                          <td colSpan={9} className="p-8 text-center text-red-500">{dataError}</td>
                        </tr>
                      ) : financialRecords.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="p-8 text-center text-gray-500">لا توجد سجلات</td>
                        </tr>
                      ) : (
                        financialRecords.map((record: any, index) => {
                          const netValue = Number(record.debit) - Number(record.credit);
                          return (
                            <React.Fragment key={record.id}>
                              <tr className="hover:bg-gray-50">
                                <td className="p-4 text-center text-md border-b border-[#E0E0E0] bg-[#F7F8FA]">
                                #{(pagination.page - 1) * pagination.limit + index + 1}
                              </td>
                              <td className="p-4 text-center text-md border-b border-[#E0E0E0] bg-[#F7F8FA]">
                                {new Date(record.date).toLocaleDateString()}
                              </td>
                              <td className="p-4 text-center text-md border-b border-[#E0E0E0] bg-[#F7F8FA]">
                                {record.office?.Country || '-'}
                              </td>
                              <td className="p-4 text-center text-md border-b border-[#E0E0E0] bg-[#F7F8FA]">
                                <button
                                  className="text-[#1A4D4F] hover:text-[#164044] hover:underline"
                                  onClick={() => handleOfficeClick(record.office?.id)}
                                >
                                  {record.office?.office || '-'}
                                </button>
                              </td>
                              <td className="p-4 text-center text-md border-b border-[#E0E0E0] bg-[#F7F8FA]">
                                <span className="font-bold text-[#1A4D4F] bg-[#1A4D4F]/10 px-3 py-1 rounded-full border border-[#1A4D4F]/20">{record.invoiceNumber}</span>
                              </td>
                              <td className="p-4 text-center text-md border-b border-[#E0E0E0] bg-[#F7F8FA]">
                                <button 
                                  onClick={() => setExpandedInvoice(prev => prev === record.invoiceNumber ? null : record.invoiceNumber)}
                                  className="text-[#1A4D4F] hover:text-[#164044] bg-[#1A4D4F]/10 hover:bg-[#1A4D4F]/20 transition-colors px-3 py-1 rounded-full border border-[#1A4D4F]/20 cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]"
                                  title="عرض الحركات"
                                >
                                  {record.recordsCount} حركات
                                </button>
                              </td>
                              <td className="p-4 text-center text-md border-b border-[#E0E0E0] bg-[#F7F8FA] whitespace-nowrap">
                                {record.debit > 0 ? (
                                  <div>
                                    {renderDualCurrency(record.debit)}
                                    {record.totalDebitSettled > 0 && (
                                      <div className="text-xs mt-1 font-bold text-gray-500">
                                        {(Number(record.debit) - record.totalDebitSettled) <= 0 ? (
                                          <span className="text-green-600 bg-green-100 px-2 py-0.5 rounded-full">تم سداد الفاتورة بالكامل</span>
                                        ) : (
                                          <span className="text-orange-600 bg-orange-100 px-2 py-0.5 rounded-full">متبقي: ${ (Number(record.debit) - record.totalDebitSettled).toFixed(2) }</span>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                ) : '-'}
                              </td>
                              <td className="p-4 text-center text-md border-b border-[#E0E0E0] bg-[#F7F8FA] whitespace-nowrap">
                                {record.credit > 0 ? (
                                  <div>
                                    {renderDualCurrency(record.credit)}
                                    {record.totalCreditSettled > 0 && (
                                      <div className="text-xs mt-1 font-bold text-gray-500">
                                        {(Number(record.credit) - record.totalCreditSettled) <= 0 ? (
                                          <span className="text-green-600 bg-green-100 px-2 py-0.5 rounded-full">تم خصم كامل المبلغ</span>
                                        ) : (
                                          <span className="text-orange-600 bg-orange-100 px-2 py-0.5 rounded-full">متبقي: ${ (Number(record.credit) - record.totalCreditSettled).toFixed(2) }</span>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                ) : '-'}
                              </td>
                              <td className="p-4 text-center text-md border-b border-[#E0E0E0] bg-[#F7F8FA]" dir="ltr">
                                {(() => {
                                  const remDebit = Math.max(0, Number(record.debit) - record.totalDebitSettled);
                                  const remCredit = Math.max(0, Number(record.credit) - record.totalCreditSettled);
                                  const remNet = remDebit - remCredit;
                                  const totalSettled = Number(record.totalDebitSettled) + Number(record.totalCreditSettled);
                                  const isFullySettled = (Number(record.debit) > 0 || Number(record.credit) > 0) && remDebit === 0 && remCredit === 0;

                                  if (netValue === 0 && remNet === 0 && !isFullySettled) return '-';

                                  return (
                                    <div className="flex flex-col items-center justify-center">
                                      {isFullySettled ? (
                                        <>
                                          <div className="line-through opacity-50">
                                            {renderDualCurrency(Math.abs(netValue), netValue > 0 ? 'text-green-600' : 'text-red-600')}
                                          </div>
                                          <span className="text-green-600 bg-green-100 px-2 py-0.5 rounded-full text-[10px] font-bold mt-1 inline-block" dir="rtl">
                                            تم تسوية الفاتورة تماماً
                                          </span>
                                        </>
                                      ) : (
                                        <>
                                          <div className="font-bold">
                                            {renderDualCurrency(Math.abs(remNet), remNet > 0 ? 'text-green-600' : 'text-orange-600')}
                                          </div>
                                          {totalSettled > 0 && (
                                            <span className="text-blue-600 bg-blue-100 px-2 py-0.5 rounded-full text-[10px] font-bold mt-1 inline-block" dir="rtl">
                                              تم تسوية: ${totalSettled.toFixed(2)}
                                            </span>
                                          )}
                                        </>
                                      )}
                                    </div>
                                  );
                                })()}
                              </td>
                              <td className="p-4 text-center text-md border-b border-[#E0E0E0] bg-[#F7F8FA]">
                                <button
                                  className="bg-transparent border-none cursor-pointer p-1 rounded-md hover:bg-blue-100"
                                  onClick={() => setSelectedInvoiceForHistory(record.invoiceNumber)}
                                  title="عرض التفاصيل (التسويات)"
                                >
                                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" stroke="#3b82f6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                                    <circle cx="12" cy="12" r="3" stroke="#3b82f6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                                  </svg>
                                </button>
                              </td>
                            </tr>
                            {expandedInvoice === record.invoiceNumber && (
                              <tr key={`${record.id}-expanded`}>
                                <td colSpan={10} className="p-0 border-b border-[#E0E0E0] bg-white">
                                  <div className="p-4 bg-gray-50 shadow-inner rounded-md m-2 border border-gray-200">
                                    <h4 className="text-md font-bold text-[#1A4D4F] mb-3">حركات الفاتورة: {record.invoiceNumber}</h4>
                                    <table className="w-full bg-white border border-gray-200 rounded-md">
                                      <thead className="bg-gray-100">
                                        <tr>
                                          <th className="p-2 text-center text-sm font-bold text-gray-700">التاريخ</th>
                                          <th className="p-2 text-center text-sm font-bold text-gray-700">اسم العميل</th>
                                          <th className="p-2 text-center text-sm font-bold text-gray-700">رقم العقد</th>
                                          <th className="p-2 text-center text-sm font-bold text-gray-700">البيان</th>
                                          <th className="p-2 text-center text-sm font-bold text-gray-700">مدين</th>
                                          <th className="p-2 text-center text-sm font-bold text-gray-700">دائن</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {record.records?.map((subRec: any) => (
                                          <tr key={subRec.id} className="border-t border-gray-200">
                                            <td className="p-2 text-center text-sm">{subRec.date ? new Date(subRec.date).toLocaleDateString() : '-'}</td>
                                            <td className="p-2 text-center text-sm">{subRec.clientName || 'مصروف عام'}</td>
                                            <td className="p-2 text-center text-sm">{subRec.internalMusanedContract || subRec.contractNumber || '-'}</td>
                                            <td className="p-2 text-center text-sm">{subRec.description || '-'}</td>
                                            <td className="p-2 text-center text-sm">{subRec.debit > 0 ? renderDualCurrency(subRec.debit) : '-'}</td>
                                            <td className="p-2 text-center text-sm">{subRec.credit > 0 ? renderDualCurrency(subRec.credit) : '-'}</td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                        })
                      )}
                    </tbody>
                    {financialRecords.length > 0 && (
                      <tfoot className="sticky bottom-0 z-10">
                        <tr className="bg-[#1A4D4F] text-white font-bold shadow-[0_-2px_4px_rgba(0,0,0,0.1)]">
                          <td colSpan={6} className="p-4 text-center border-t-2 border-[#164044]">
                            الإجمالي العام (المتبقي الفعلي بعد الخصم)
                          </td>
                          <td className="p-4 text-center border-t-2 border-[#164044]">
                            {renderDualCurrency(overallTotals ? overallTotals.debit : pageTotals.debit, 'text-white', 'text-white/80')}
                          </td>
                          <td className="p-4 text-center border-t-2 border-[#164044]">
                            {renderDualCurrency(overallTotals ? overallTotals.credit : pageTotals.credit, 'text-white', 'text-white/80')}
                          </td>
                          <td className="p-4 text-center border-t-2 border-[#164044]">
                            {renderDualCurrency(overallTotals ? overallTotals.balance : (pageTotals.debit - pageTotals.credit), 'text-white', 'text-white/80')}
                          </td>
                          <td className="p-4 text-center border-t-2 border-[#164044]">
                          </td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                ) : (
                <table className="w-full bg-white border-collapse">
                  <thead>
                    <tr>
                      <th className="bg-[#1A4D4F] text-white p-4 text-center text-md font-normal">#</th>
                      <th className="bg-[#1A4D4F] text-white p-4 text-center text-md font-normal">التاريخ</th>
                      <th className="bg-[#1A4D4F] text-white p-4 text-center text-md font-normal">الدولة</th>
                      <th className="bg-[#1A4D4F] text-white p-4 text-center text-md font-normal">اسم المكتب</th>
                      <th className="bg-[#1A4D4F] text-white p-4 text-center text-md font-normal">اسم العميل</th>
                      <th className="bg-[#1A4D4F] text-white p-4 text-center text-md font-normal">رقم العقد</th>
                      <th className="bg-[#1A4D4F] text-white p-4 text-center text-md font-normal">تاريخ العقد / الفاتورة</th>
                      <th className="bg-[#1A4D4F] text-white p-4 text-center text-md font-normal">البيان</th>
                      <th className="bg-[#1A4D4F] text-white p-4 text-center text-md font-normal">مدين</th>
                      <th className="bg-[#1A4D4F] text-white p-4 text-center text-md font-normal">دائن</th>
                      <th className="bg-[#1A4D4F] text-white p-4 text-center text-md font-normal">الرصيد</th>
                      <th className="bg-[#1A4D4F] text-white p-4 text-center text-md font-normal">إجراءات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loadingData ? (
                      <tr>
                        <td colSpan={12} className="p-8 text-center text-gray-500">
                          جاري التحميل...
                        </td>
                      </tr>
                    ) : dataError ? (
                      <tr>
                        <td colSpan={12} className="p-8 text-center text-red-500">
                          {dataError}
                        </td>
                      </tr>
                    ) : financialRecords.length === 0 ? (
                      <tr>
                        <td colSpan={12} className="p-8 text-center text-gray-500">
                          لا توجد سجلات
                        </td>
                      </tr>
                    ) : (
                      financialRecords.map((record, index) => (
                        <tr key={record.id} className="hover:bg-gray-50">
                          <td className="p-4 text-center text-md border-b border-[#E0E0E0] bg-[#F7F8FA]">
                            #{(pagination.page - 1) * pagination.limit + index + 1}
                          </td>
                          <td className="p-4 text-center text-md border-b border-[#E0E0E0] bg-[#F7F8FA]">
                            {new Date(record.date).toLocaleDateString()}
                          </td>
                          <td className="p-4 text-center text-md border-b border-[#E0E0E0] bg-[#F7F8FA]">
                            {record.office?.Country || '-'}
                          </td>
                          <td className="p-4 text-center text-md border-b border-[#E0E0E0] bg-[#F7F8FA]">
                            <button
                              className="text-[#1A4D4F] hover:text-[#164044] hover:underline"
                              onClick={() => handleOfficeClick(record.officeId)}
                            >
                              {record.office?.office || '-'}
                            </button>
                          </td>
                          <td className="p-4 text-center text-md border-b border-[#E0E0E0] bg-[#F7F8FA]">
                            <button
                              className="text-[#1A4D4F] hover:text-[#164044] hover:underline"
                              onClick={() => handleClientDetailsClick(record)}
                              title="عرض تفاصيل العميل والمرفقات"
                            >
                              {record.clientName || 'مصروف عام'}
                            </button>
                          </td>
                          <td className="p-4 text-center text-md border-b border-[#E0E0E0] bg-[#F7F8FA]">
                            {record.internalMusanedContract || '-'}
                          </td>
                          <td className="p-4 text-center text-md border-b border-[#E0E0E0] bg-[#F7F8FA]">
                            <div>{record.contractDate ? getDate(record.contractDate) : '-'}</div>
                            {record.invoiceNumber && (
                              <div className="text-xs text-blue-600 mt-1 font-bold" title="رقم الفاتورة المجمعة">{record.invoiceNumber}</div>
                            )}
                          </td>
                          <td className="p-4 text-center text-md border-b border-[#E0E0E0] bg-[#F7F8FA]">
                            {record.description ? (
                              <div className="flex flex-col items-center gap-1">
                                {String(record.description).split('\n').map((line, i) => (
                                  <span
                                    key={i}
                                    className={
                                      i > 0 && line.includes('تم تعديل تاريخ العقد')
                                        ? 'text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-0.5 leading-snug'
                                        : ''
                                    }
                                  >
                                    {line}
                                  </span>
                                ))}
                              </div>
                            ) : '-'}
                          </td>
                           <td className="p-4 text-center text-md border-b border-[#E0E0E0] bg-[#F7F8FA] whitespace-nowrap">
                            {record.debit > 0 ? (
                              <div>
                                {renderDualCurrency(record.debit)}
                                {record.debitSettlements && record.debitSettlements.length > 0 && (
                                  <div className="text-xs mt-1 font-bold text-gray-500">
                                    {(Number(record.debit) - record.debitSettlements.reduce((sum: number, s: any) => sum + Number(s.settledAmount), 0)) <= 0 ? (
                                      <span className="text-green-600 bg-green-100 px-2 py-0.5 rounded-full">تم خصم كامل المبلغ</span>
                                    ) : (
                                      <span className="text-orange-600 bg-orange-100 px-2 py-0.5 rounded-full">متبقي: ${ (Number(record.debit) - record.debitSettlements.reduce((sum: number, s: any) => sum + Number(s.settledAmount), 0)).toFixed(2) }</span>
                                    )}
                                  </div>
                                )}
                              </div>
                            ) : '-'}
                          </td>
                          <td className="p-4 text-center text-md border-b border-[#E0E0E0] bg-[#F7F8FA] whitespace-nowrap">
                            {record.credit > 0 ? (
                              <div>
                                {renderDualCurrency(record.credit)}
                                {record.creditSettlements && record.creditSettlements.length > 0 && (
                                  <div className="text-xs mt-1 font-bold text-gray-500">
                                    {(Number(record.credit) - record.creditSettlements.reduce((sum: number, s: any) => sum + Number(s.settledAmount), 0)) <= 0 ? (
                                      <span className="text-green-600 bg-green-100 px-2 py-0.5 rounded-full">تم خصم كامل المبلغ</span>
                                    ) : (
                                      <span className="text-orange-600 bg-orange-100 px-2 py-0.5 rounded-full">متبقي: ${ (Number(record.credit) - record.creditSettlements.reduce((sum: number, s: any) => sum + Number(s.settledAmount), 0)).toFixed(2) }</span>
                                    )}
                                  </div>
                                )}
                              </div>
                            ) : '-'}
                          </td>
                          <td className="p-4 text-center text-md border-b border-[#E0E0E0] bg-[#F7F8FA] whitespace-nowrap">
                            {renderDualCurrency(record.balance)}
                          </td>
                          <td className="p-4 text-center text-md border-b border-[#E0E0E0] bg-[#F7F8FA]">
                            <div className="flex gap-2 justify-center">
                              <button
                                className="bg-transparent border-none cursor-pointer p-1 rounded-md hover:bg-blue-100"
                                onClick={() => handleShowHistory(record.id)}
                                title="عرض التفاصيل (التسويات)"
                              >
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" stroke="#3b82f6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                                  <circle cx="12" cy="12" r="3" stroke="#3b82f6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                                </svg>
                              </button>
                              <button
                                className="bg-transparent border-none cursor-pointer p-1 rounded-md hover:bg-[#1A4D4F]/10"
                                onClick={() => handleEditClick(record)}
                                title="تعديل السجل"
                              >
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                                  <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" stroke="#1A4D4F" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                                  <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" stroke="#1A4D4F" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                                </svg>
                              </button>
                              <button
                                className="bg-transparent border-none cursor-pointer p-1 rounded-md hover:bg-red-100"
                                onClick={() => handleDeleteClick(record)}
                                title="حذف السجل"
                              >
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                                  <path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" stroke="#dc2626" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                                  <path d="M10 11v6M14 11v6" stroke="#dc2626" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                                </svg>
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  {financialRecords.length > 0 && (
                    <tfoot className="sticky bottom-0 z-10">
                      <tr className="bg-[#1A4D4F] text-white font-bold shadow-[0_-2px_4px_rgba(0,0,0,0.1)]">

                        <td colSpan={filters.groupByInvoice ? 6 : 8} className="p-4 text-right border-t border-[#E0E0E0] pr-8">
                          الإجمالي العام (المتبقي الفعلي بعد الخصم)
                        </td>
                        <td className="p-4 text-center border-t border-[#E0E0E0] whitespace-nowrap">
                          {renderDualCurrency(overallTotals ? overallTotals.debit : pageTotals.debit, 'text-white', 'text-white/80')}
                        </td>
                        <td className="p-4 text-center border-t border-[#E0E0E0] whitespace-nowrap">
                          {renderDualCurrency(overallTotals ? overallTotals.credit : pageTotals.credit, 'text-white', 'text-white/80')}
                        </td>
                        <td className="p-4 text-center border-t border-[#E0E0E0] whitespace-nowrap">
                          {renderDualCurrency(overallTotals ? overallTotals.balance : (pageTotals.debit - pageTotals.credit), 'text-white', 'text-white/80')}
                        </td>
                        <td className="p-4 text-center border-t border-[#E0E0E0]"></td>
                      </tr>
                    </tfoot>
                  )}
                </table>
                )}
              </div>

              {/* Pagination & Count Summary */}
              {pagination.total > 0 && (
                <div className="flex flex-wrap justify-between items-center gap-4 px-6 py-4 border-t border-gray-200">
                  <div className="text-sm text-gray-600 font-medium">
                    {pageSize === 'all'
                      ? `عرض الكل (${pagination.total} سجل)`
                      : `عرض ${(pagination.page - 1) * pagination.limit + 1} إلى ${Math.min(
                          pagination.page * pagination.limit,
                          pagination.total
                        )} من أصل ${pagination.total} سجل`}
                  </div>

                  {pagination.totalPages > 1 && (
                    <div className="flex justify-center items-center gap-2">
                      <button
                        onClick={() => handlePageChange(pagination.page - 1)}
                        disabled={pagination.page === 1}
                        className="px-3 py-1.5 bg-[#1A4D4F] text-white rounded-md text-sm disabled:bg-gray-400 disabled:cursor-not-allowed hover:bg-[#164044] cursor-pointer"
                      >
                        السابق
                      </button>

                      <div className="flex gap-1">
                        {(() => {
                          const totalPages = pagination.totalPages;
                          const current = pagination.page;
                          const windowSize = 5;
                          let start = Math.max(1, current - Math.floor(windowSize / 2));
                          let end = Math.min(totalPages, start + windowSize - 1);
                          start = Math.max(1, end - windowSize + 1);
                          const pages: number[] = [];
                          for (let p = start; p <= end; p++) pages.push(p);
                          return pages.map((pageNum) => (
                            <button
                              key={pageNum}
                              onClick={() => handlePageChange(pageNum)}
                              className={`px-3 py-1.5 rounded-md text-sm cursor-pointer ${
                                current === pageNum
                                  ? 'bg-[#1A4D4F] text-white font-bold'
                                  : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
                              }`}
                            >
                              {pageNum}
                            </button>
                          ));
                        })()}
                      </div>

                      <button
                        onClick={() => handlePageChange(pagination.page + 1)}
                        disabled={pagination.page === pagination.totalPages}
                        className="px-3 py-1.5 bg-[#1A4D4F] text-white rounded-md text-sm disabled:bg-gray-400 disabled:cursor-not-allowed hover:bg-[#164044] cursor-pointer"
                      >
                        التالي
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>
          </main>
        </div>
      </Layout>

      {/* Add Record Modal */}
      {showSettlementModal && filters.officeId && (
        <SettlementModal
          officeId={Number(filters.officeId)}
          officeName={offices.find(o => o.id === Number(filters.officeId))?.office || 'المكتب'}
          onClose={() => setShowSettlementModal(false)}
          onSuccess={() => {
            setShowSettlementModal(false);
            showAlert('تمت التسوية بنجاح!', 'success');
            fetchFinancialRecords(pagination.page); // تحديث السجلات
          }}
        />
      )}

      {showAddModal && !useLegacyModal && (
        <ModernAddRecordModal
          offices={offices}
          currentOfficeId={filters.officeId}
          onClose={() => setShowAddModal(false)}
          onSuccess={() => {
            setShowAddModal(false);
            fetchFinancialRecords(1);
          }}
          showAlert={showAlert}
        />
      )}

      {/* Record Settlement History Modal */}
      {showHistoryModal && selectedRecordForHistory !== null && (
        <RecordSettlementHistoryModal
          recordId={selectedRecordForHistory}
          onClose={() => {
            setShowHistoryModal(false);
            setSelectedRecordForHistory(null);
          }}
        />
      )}

      {/* Invoice Settlement History Modal */}
      {selectedInvoiceForHistory !== null && (
        <InvoiceSettlementHistoryModal
          invoiceNumber={selectedInvoiceForHistory}
          onClose={() => setSelectedInvoiceForHistory(null)}
        />
      )}

      {showAddModal && useLegacyModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50" dir="rtl">
          <div className="bg-white rounded-lg p-8 max-w-4xl w-full mx-4 max-h-[90vh] overflow-y-auto relative">
            <h2 className="text-2xl font-bold text-center mb-6 text-gray-800">
              {activeAddTab === 'new' ? 'إضافة سجل' : 'إضافة سجل قديم'}
            </h2>

            <div className="flex border-b border-gray-200 mb-6">
              <button
                type="button"
                className={`flex-1 py-2 text-center text-lg font-semibold border-b-2 transition-colors ${
                  activeAddTab === 'new'
                    ? 'border-[#1A4D4F] text-[#1A4D4F]'
                    : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
                }`}
                onClick={() => setActiveAddTab('new')}
              >
                إضافة سجل
              </button>
              <button
                type="button"
                className={`flex-1 py-2 text-center text-lg font-semibold border-b-2 transition-colors ${
                  activeAddTab === 'old'
                    ? 'border-[#1A4D4F] text-[#1A4D4F]'
                    : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
                }`}
                onClick={() => setActiveAddTab('old')}
              >
                إضافة سجل قديم
              </button>
              <button
                type="button"
                className={`flex-1 py-2 text-center text-lg font-semibold border-b-2 transition-colors ${
                  activeAddTab === 'bulk'
                    ? 'border-[#1A4D4F] text-[#1A4D4F]'
                    : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
                }`}
                onClick={() => setActiveAddTab('bulk')}
              >
                إضافة فاتورة مجمعة
              </button>
            </div>
            
            {activeAddTab === 'bulk' ? (
              <BulkAddRecordTab 
                offices={offices} 
                onSuccess={() => {
                  setShowAddModal(false);
                  fetchFinancialRecords(pagination.page);
                }} 
                showAlert={showAlert} 
              />
            ) : (
            <form onSubmit={(e) => { e.preventDefault(); handleAddRecord(); }}>
              {/* Contract Search / Manual Input */}
              {activeAddTab === 'new' ? (
                <div className="mb-6">
                  <label className="block text-md font-bold mb-2 text-gray-700">رقم العقد</label>
                  <div className="relative contract-search-container">
                    <input
                      type="text"
                      name="contractNumber"
                      value={newRecord.contractNumber}
                      onChange={handleContractNumberChange}
                      onBlur={handleContractInputBlur}
                      onFocus={() => newRecord.contractNumber.length >= 1 && setShowContractSuggestions(true)}
                      placeholder="ابحث برقم العقد"
                      className="w-full p-3 border border-gray-300 rounded-md bg-white text-md pr-10"
                    />
                    {isSearchingContract && (
                      <div className="absolute right-3 top-3">
                        <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-[#1A4D4F]"></div>
                      </div>
                    )}
                    
                    {/* Contract Suggestions Dropdown */}
                    {showContractSuggestions && contractSuggestions.length > 0 && (
                      <div className="absolute z-10 w-full mt-1 bg-white border border-gray-300 rounded-md shadow-lg max-h-60 overflow-y-auto">
                        {contractSuggestions.map((suggestion, index) => (
                          <div
                            key={index}
                            onClick={() => handleContractSuggestionClick(suggestion)}
                            className="p-3 hover:bg-gray-100 cursor-pointer border-b border-gray-200 last:border-b-0"
                          >
                            <div className="font-medium text-md">
                              <span className="text-gray-700">رقم العقد: {suggestion.contractNumber}</span>
                              <span className="text-gray-500 mr-2">• {suggestion.officeName}</span>
                            </div>
                            {(suggestion.maidName || suggestion.passportNumber) && (
                              <div className="text-xs text-gray-600 mt-1 space-y-0.5">
                                {suggestion.maidName ? (
                                  <div>العاملة: {suggestion.maidName}</div>
                                ) : null}
                                {suggestion.passportNumber ? (
                                  <div>رقم الجواز: {suggestion.passportNumber}</div>
                                ) : null}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  
                  {/* Display Selected Office Name */}
                  {selectedOfficeName && newRecord.contractNumber && (
                    <div className="mt-2 p-2 bg-blue-50 border border-blue-200 rounded-md">
                      <span className="text-sm text-blue-800">
                        <strong>المكتب:</strong> {selectedOfficeName}
                      </span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-4">
                    <div>
                      <label className="block text-md font-bold mb-2 text-gray-700">اسم العاملة</label>
                      <input
                        type="text"
                        readOnly
                        value={newRecord.maidName}
                        placeholder="يظهر تلقائياً عند اختيار العقد"
                        className="w-full p-3 border border-gray-200 rounded-md bg-gray-50 text-md cursor-default"
                      />
                    </div>
                    <div>
                      <label className="block text-md font-bold mb-2 text-gray-700">رقم جواز العاملة</label>
                      <input
                        type="text"
                        readOnly
                        value={newRecord.maidPassport}
                        placeholder="يظهر تلقائياً عند اختيار العقد"
                        className="w-full p-3 border border-gray-200 rounded-md bg-gray-50 text-md cursor-default"
                      />
                    </div>
                    <div>
                      <label className="block text-md font-bold mb-2 text-gray-700">تاريخ العقد</label>
                      <input
                        type="text"
                        readOnly
                        value={
                          newRecord.contractDate
                            ? getDate(newRecord.contractDate) || newRecord.contractDate
                            : ''
                        }
                        placeholder="يظهر تلقائياً عند اختيار العقد (من إدارة المكاتب)"
                        className="w-full p-3 border border-gray-200 rounded-md bg-gray-50 text-md cursor-default"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="mb-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div>
                      <label className="block text-md font-bold mb-2 text-gray-700">المكتب</label>
                      <select
                        value={manualOfficeId}
                        onChange={(e) => {
                          setManualOfficeId(e.target.value);
                          if (e.target.value) {
                            fetchLastBalance(Number(e.target.value));
                          }
                        }}
                        className="w-full p-3 border border-gray-300 rounded-md bg-white text-md bg-[position:left_0.75rem_center] pr-3 pl-8"
                        required={activeAddTab === 'old'}
                      >
                        <option value="">اختر المكتب</option>
                        {offices.map(o => (
                          <option key={o.id} value={o.id}>{o.office}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-md font-bold mb-2 text-gray-700">رقم العقد</label>
                      <input
                        type="text"
                        name="contractNumber"
                        value={newRecord.contractNumber}
                        onChange={handleNewRecordChange}
                        placeholder="ادخل رقم العقد"
                        className="w-full p-3 border border-gray-300 rounded-md bg-white text-md"
                      />
                    </div>
                    <div>
                      <label className="block text-md font-bold mb-2 text-gray-700">اسم العاملة</label>
                      <input
                        type="text"
                        name="maidName"
                        value={newRecord.maidName}
                        onChange={handleNewRecordChange}
                        placeholder="ادخل اسم العاملة"
                        className="w-full p-3 border border-gray-300 rounded-md bg-white text-md"
                      />
                    </div>
                    <div>
                      <label className="block text-md font-bold mb-2 text-gray-700">رقم جواز العاملة</label>
                      <input
                        type="text"
                        name="maidPassport"
                        value={newRecord.maidPassport}
                        onChange={handleNewRecordChange}
                        placeholder="ادخل رقم جواز العاملة"
                        className="w-full p-3 border border-gray-300 rounded-md bg-white text-md"
                      />
                    </div>
                    <div>
                      <label className="block text-md font-bold mb-2 text-gray-700">تاريخ العقد</label>
                      <input
                        type="date"
                        name="contractDate"
                        value={newRecord.contractDate ? newRecord.contractDate.split('T')[0] : ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          setNewRecord(prev => ({...prev, contractDate: val ? val + 'T00:00:00.000Z' : ''}));
                        }}
                        className="w-full p-3 border border-gray-300 rounded-md bg-white text-md"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Form Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
                <div>
                  <label className="block text-md font-bold mb-2 text-gray-700">تاريخ الاشعار</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="يوم/شهر/سنة (مثال 19/04/2026)"
                    value={addModalDateText}
                    onChange={(e) => setAddModalDateText(e.target.value)}
                    onBlur={() => {
                      const iso = parseDMYToIso(addModalDateText.trim());
                      if (iso) setNewRecord((p) => ({ ...p, date: iso }));
                    }}
                    className="w-full p-3 border border-gray-300 rounded-md bg-white text-md"
                  />
                </div>
                
                <div>
                  <label className="block text-md font-bold mb-2 text-gray-700">العميل</label>
                  <input
                    type="text"
                    name="clientName"
                    value={newRecord.clientName}
                    onChange={handleNewRecordChange}
                    placeholder="اسم العميل"
                    className="w-full p-3 border border-gray-300 rounded-md bg-white text-md"
                  />
                </div>

                <div>
                  <label className="block text-md font-bold mb-2 text-gray-700">البيان</label>
                  <input
                    type="text"
                    name="description"
                    value={newRecord.description}
                    onChange={handleNewRecordChange}
                    placeholder="ادخل البيان"
                    className="w-full p-3 border border-gray-300 rounded-md bg-white text-md"
                  />
                </div>
                
                <div>
                  <label className="block text-md font-bold mb-2 text-gray-700">الدفعة</label>
                  <input
                    type="text"
                    name="payment"
                    value={newRecord.payment}
                    onChange={handleNewRecordChange}
                    placeholder="ادخل بيان الدفعة"
                    className="w-full p-3 border border-gray-300 rounded-md bg-white text-md"
                  />
                </div>

                <div>
                  <label className="block text-md font-bold mb-2 text-gray-700">رقم الفاتورة (اختياري)</label>
                  <input
                    type="text"
                    name="invoiceNumber"
                    value={newRecord.invoiceNumber}
                    onChange={handleNewRecordChange}
                    placeholder="مثال: INV-0258"
                    className="w-full p-3 border border-gray-300 rounded-md bg-white text-md"
                  />
                </div>

                <div>
                  <label className="block text-md font-bold mb-2 text-gray-700">رصيد الدائن</label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 font-semibold">$</span>
                    <input
                      type="number"
                      name="credit"
                      value={newRecord.credit}
                      onChange={handleNewRecordChange}
                      placeholder="ادخل رصيد الدائن ( بالدولار الامريكي )"
                      className="w-full p-3 pl-8 border border-gray-300 rounded-md bg-white text-md"
                    />
                  </div>
                </div>
                
                <div>
                  <label className="block text-md font-bold mb-2 text-gray-700">رصيد المدين</label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 font-semibold">$</span>
                    <input
                      type="number"
                      name="debit"
                      value={newRecord.debit}
                      onChange={handleNewRecordChange}
                      placeholder="ادخل رصيد المدين ( بالدولار الامريكي )"
                      className="w-full p-3 pl-8 border border-gray-300 rounded-md bg-white text-md"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-md font-bold mb-2 text-gray-700">الاشعار</label>
                  <input
                    type="file"
                    ref={invoiceFileInputRef}
                    onChange={handleInvoiceFileChange}
                    accept="application/pdf,image/*"
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={handleInvoiceButtonClick}
                    disabled={uploadingInvoice}
                    className="bg-[#1A4D4F] text-white px-4 py-2 rounded-md text-md hover:bg-[#164044] disabled:bg-gray-400 disabled:cursor-not-allowed"
                  >
                    {uploadingInvoice ? 'جاري الرفع...' : 'اختيار ملف'}
                  </button>
                  {invoiceFileName && (
                    <div className="mt-2 text-sm text-gray-600">
                      <span className="text-green-600">✓</span> {invoiceFileName}
                    </div>
                  )}
                  {newRecord.invoice && !invoiceFileName && (
                    <div className="mt-2 text-sm text-gray-600">
                      <span className="text-green-600">✓</span> تم رفع الملف
                    </div>
                  )}
                </div>
                
                <div>
                  <label className="block text-md font-bold mb-2 text-gray-700">الرصيد (محسوب تلقائياً)</label>
                  <input
                    type="text"
                    name="balance"
                    value={newRecord.balance}
                    disabled
                    className="w-full p-3 border border-gray-300 rounded-md bg-gray-100 text-md cursor-not-allowed"
                  />
                  <div className="text-sm text-gray-500 mt-1">
                    الرصيد السابق: <span className="font-semibold">{formatDualConcise(lastBalance)}</span>
                    {(newRecord.debit || newRecord.credit) && (
                      <span className="mr-2">
                        {newRecord.debit && ` - ${formatDualConcise(parseFloat(newRecord.debit) || 0)} (مدين)`}
                        {newRecord.credit && ` + ${formatDualConcise(parseFloat(newRecord.credit) || 0)} (دائن)`}
                        {` = ${formatDualConcise(parseFloat(newRecord.balance) || 0)}`}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Modal Actions */}
              <div className="flex justify-center gap-4 mt-8">
                <button
                  type="submit"
                  className="bg-[#1A4D4F] text-white px-8 py-3 rounded-md font-bold hover:bg-[#164044]"
                >
                  إضافة
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowAddModal(false);
                    setActiveAddTab('new');
                    const todayIso = new Date().toISOString().split('T')[0];
                    setNewRecord({
                      contractNumber: '',
                      maidName: '',
                      maidPassport: '',
                      contractDate: '',
                      clientName: '',
                      description: '',
                      payment: '',
                      credit: '',
                      debit: '',
                      invoice: '',
                      invoiceNumber: '',
                      balance: '0',
                      date: todayIso
                    });
                    setAddModalDateText(isoDateToDMY(todayIso));
                    setInvoiceFile(null);
                    setInvoiceFileName('');
                    setLastBalance(0);
                    setManualOfficeId('');
                  }}
                  className="bg-transparent text-[#1A4D4F] border-2 border-[#1A4D4F] px-8 py-3 rounded-md font-bold hover:bg-[#1A4D4F] hover:text-white"
                >
                  إلغاء
                </button>
              </div>
            </form>
            )}
          </div>
        </div>
      )}

      {/* Edit Record Modal */}
      {showEditModal && editRecord && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50" dir="rtl">
          <div className="bg-white rounded-lg p-8 max-w-4xl w-full mx-4 max-h-[90vh] overflow-y-auto">
            <h2 className="text-2xl font-bold text-center mb-8 text-gray-800">تعديل سجل</h2>
            
            <form onSubmit={(e) => { e.preventDefault(); handleUpdateRecord(); }}>
              {/* Form Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
                <div>
                  <label className="block text-md font-bold mb-2 text-gray-700">تاريخ الاشعار</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="يوم/شهر/سنة (مثال 19/04/2026)"
                    value={editModalDateText}
                    onChange={(e) => setEditModalDateText(e.target.value)}
                    onBlur={() => {
                      const iso = parseDMYToIso(editModalDateText.trim());
                      if (iso) setEditForm((p) => ({ ...p, date: iso }));
                    }}
                    className="w-full p-3 border border-gray-300 rounded-md bg-white text-md"
                  />
                </div>
                
                <div>
                  <label className="block text-md font-bold mb-2 text-gray-700">العميل</label>
                  <input
                    type="text"
                    name="clientName"
                    value={editForm.clientName}
                    onChange={handleEditFormChange}
                    placeholder="اسم العميل"
                    className="w-full p-3 border border-gray-300 rounded-md bg-white text-md"
                  />
                </div>

                <div>
                  <label className="block text-md font-bold mb-2 text-gray-700">رقم العقد</label>
                  <input
                    type="text"
                    name="contractNumber"
                    value={editForm.contractNumber}
                    onChange={handleEditFormChange}
                    placeholder="رقم العقد"
                    className="w-full p-3 border border-gray-300 rounded-md bg-white text-md"
                  />
                </div>

                <div>
                  <label className="block text-md font-bold mb-2 text-gray-700">اسم العاملة</label>
                  <input
                    type="text"
                    readOnly
                    value={editForm.maidName}
                    placeholder="يظهر من بيانات العقد"
                    className="w-full p-3 border border-gray-200 rounded-md bg-gray-50 text-md cursor-default"
                  />
                </div>
                <div>
                  <label className="block text-md font-bold mb-2 text-gray-700">رقم جواز العاملة</label>
                  <input
                    type="text"
                    readOnly
                    value={editForm.maidPassport}
                    placeholder="يظهر من بيانات العقد"
                    className="w-full p-3 border border-gray-200 rounded-md bg-gray-50 text-md cursor-default"
                  />
                </div>

                <div>
                  <label className="block text-md font-bold mb-2 text-gray-700">البيان</label>
                  <input
                    type="text"
                    name="description"
                    value={editForm.description}
                    onChange={handleEditFormChange}
                    placeholder="ادخل البيان"
                    className="w-full p-3 border border-gray-300 rounded-md bg-white text-md"
                  />
                </div>
                
                <div>
                  <label className="block text-md font-bold mb-2 text-gray-700">الدفعة</label>
                  <input
                    type="text"
                    name="payment"
                    value={editForm.payment}
                    onChange={handleEditFormChange}
                    placeholder="ادخل بيان الدفعة"
                    className="w-full p-3 border border-gray-300 rounded-md bg-white text-md"
                  />
                </div>

                <div>
                  <label className="block text-md font-bold mb-2 text-gray-700">رصيد الدائن</label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 font-semibold">$</span>
                    <input
                      type="number"
                      name="credit"
                      value={editForm.credit}
                      onChange={handleEditFormChange}
                      placeholder="ادخل رصيد الدائن ( بالدولار الامريكي )"
                      className="w-full p-3 pl-8 border border-gray-300 rounded-md bg-white text-md"
                    />
                  </div>
                </div>
                
                <div>
                  <label className="block text-md font-bold mb-2 text-gray-700">رصيد المدين</label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 font-semibold">$</span>
                    <input
                      type="number"
                      name="debit"
                      value={editForm.debit}
                      onChange={handleEditFormChange}
                      placeholder="ادخل رصيد المدين ( بالدولار الامريكي )"
                      className="w-full p-3 pl-8 border border-gray-300 rounded-md bg-white text-md"
                    />
                  </div>
                </div>
                
                <div>
                  <label className="block text-md font-bold mb-2 text-gray-700">الرصيد (محسوب تلقائياً)</label>
                  <input
                    type="text"
                    name="balance"
                    value={editForm.balance}
                    disabled
                    className="w-full p-3 border border-gray-300 rounded-md bg-gray-100 text-md cursor-not-allowed"
                  />
                  <div className="text-sm text-gray-500 mt-1">
                    الرصيد السابق: <span className="font-semibold">{formatDualConcise(lastBalance)}</span>
                    {(editForm.debit || editForm.credit) && (
                      <span className="mr-2">
                        {editForm.debit && ` - ${formatDualConcise(parseFloat(editForm.debit) || 0)} (مدين)`}
                        {editForm.credit && ` + ${formatDualConcise(parseFloat(editForm.credit) || 0)} (دائن)`}
                        {` = ${formatDualConcise(parseFloat(editForm.balance) || 0)}`}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Modal Actions */}
              <div className="flex justify-center gap-4 mt-8">
                <button
                  type="submit"
                  className="bg-[#1A4D4F] text-white px-8 py-3 rounded-md font-bold hover:bg-[#164044]"
                >
                  حفظ التعديلات
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowEditModal(false);
                    setEditRecord(null);
                  }}
                  className="bg-transparent text-[#1A4D4F] border-2 border-[#1A4D4F] px-8 py-3 rounded-md font-bold hover:bg-[#1A4D4F] hover:text-white"
                >
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Client Details Modal */}
      {selectedClientRecord && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50" dir="rtl">
          <div className="bg-white rounded-lg p-8 max-w-4xl w-full mx-4 max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="flex items-start justify-between gap-4 mb-6">
              <div>
                <h2 className="text-2xl font-bold text-gray-800">تفاصيل العميل</h2>
                <p className="text-gray-600 mt-1">{selectedClientRecord.clientName || 'غير متوفر'}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedClientRecord(null)}
                className="text-gray-500 hover:text-gray-800 text-2xl leading-none"
                aria-label="إغلاق"
              >
                ×
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
              <div className="bg-[#F7F8FA] border border-[#E0E0E0] rounded-md p-4">
                <div className="text-sm text-gray-500 mb-1">تاريخ الإشعار</div>
                <div className="font-semibold text-gray-800">
                  {selectedClientRecord.date ? getDate(selectedClientRecord.date) : '-'}
                </div>
              </div>
              <div className="bg-[#F7F8FA] border border-[#E0E0E0] rounded-md p-4">
                <div className="text-sm text-gray-500 mb-1">الدولة</div>
                <div className="font-semibold text-gray-800">
                  {selectedClientRecord.office?.Country || '-'}
                </div>
              </div>
              <div className="bg-[#F7F8FA] border border-[#E0E0E0] rounded-md p-4">
                <div className="text-sm text-gray-500 mb-1">اسم المكتب</div>
                <div className="font-semibold text-gray-800">
                  {selectedClientRecord.office?.office || '-'}
                </div>
              </div>
              <div className="bg-[#F7F8FA] border border-[#E0E0E0] rounded-md p-4">
                <div className="text-sm text-gray-500 mb-1">رقم العقد</div>
                <div className="font-semibold text-gray-800">
                  {selectedClientRecord.internalMusanedContract || selectedClientRecord.contractNumber || '-'}
                </div>
              </div>
              <div className="bg-[#F7F8FA] border border-[#E0E0E0] rounded-md p-4">
                <div className="text-sm text-gray-500 mb-1">تاريخ العقد</div>
                <div className="font-semibold text-gray-800">
                  {selectedClientRecord.contractDate ? getDate(selectedClientRecord.contractDate) : '-'}
                </div>
              </div>
              <div className="bg-[#F7F8FA] border border-[#E0E0E0] rounded-md p-4">
                <div className="text-sm text-gray-500 mb-1">الدفعة</div>
                <div className="font-semibold text-gray-800">
                  {selectedClientRecord.payment || '-'}
                </div>
              </div>
              <div className="bg-[#F7F8FA] border border-[#E0E0E0] rounded-md p-4 md:col-span-2">
                <div className="text-sm text-gray-500 mb-1">البيان</div>
                <div className="font-semibold text-gray-800">
                  {selectedClientRecord.description || '-'}
                </div>
              </div>
              <div className="bg-[#F7F8FA] border border-[#E0E0E0] rounded-md p-4">
                <div className="text-sm text-gray-500 mb-1">مدين</div>
                <div className="font-semibold text-gray-800">
                  {selectedClientRecord.debit > 0 ? formatCurrency(selectedClientRecord.debit) : '-'}
                </div>
              </div>
              <div className="bg-[#F7F8FA] border border-[#E0E0E0] rounded-md p-4">
                <div className="text-sm text-gray-500 mb-1">دائن</div>
                <div className="font-semibold text-gray-800">
                  {selectedClientRecord.credit > 0 ? formatCurrency(selectedClientRecord.credit) : '-'}
                </div>
              </div>
              <div className="bg-[#F7F8FA] border border-[#E0E0E0] rounded-md p-4">
                <div className="text-sm text-gray-500 mb-1">الرصيد</div>
                <div className="font-semibold text-gray-800">
                  {formatCurrency(selectedClientRecord.balance)}
                </div>
              </div>
            </div>

            <div className="border border-[#E0E0E0] rounded-lg p-5 mb-8">
              <h3 className="text-lg font-bold text-gray-800 mb-4">المرفقات</h3>
              {selectedClientRecord.invoice ? (
                <a
                  href={selectedClientRecord.invoice}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 bg-[#1A4D4F] text-white px-4 py-2 rounded-md hover:bg-[#164044]"
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    <polyline points="14,2 14,8 20,8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    <line x1="16" y1="13" x2="8" y2="13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    <line x1="16" y1="17" x2="8" y2="17" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  عرض المرفق
                </a>
              ) : (
                <p className="text-gray-500">لا توجد مرفقات لهذا السجل</p>
              )}
            </div>

            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => setSelectedClientRecord(null)}
                className="bg-transparent text-[#1A4D4F] border-2 border-[#1A4D4F] px-8 py-3 rounded-md font-bold hover:bg-[#1A4D4F] hover:text-white"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Alert Modal */}
      {showAlertModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50" dir="rtl">
          <div className="bg-white rounded-lg p-8 max-w-md w-full mx-4 shadow-2xl">
            <div className="flex flex-col items-center">
              {/* Icon */}
              <div className={`w-16 h-16 rounded-full flex items-center justify-center mb-4 ${
                alertType === 'success' ? 'bg-green-100' : 'bg-red-100'
              }`}>
                {alertType === 'success' ? (
                  <svg className="w-8 h-8 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
                  </svg>
                ) : (
                  <svg className="w-8 h-8 text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                )}
              </div>
              
              {/* Message */}
              <p className={`text-xl font-semibold text-center mb-6 ${
                alertType === 'success' ? 'text-gray-800' : 'text-gray-800'
              }`}>
                {alertMessage}
              </p>
              
              {/* Button */}
              <button
                onClick={() => setShowAlertModal(false)}
                className={`px-8 py-3 rounded-md font-bold text-white ${
                  alertType === 'success' 
                    ? 'bg-green-600 hover:bg-green-700' 
                    : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                حسناً
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {showDeleteModal && recordToDelete && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50" dir="rtl">
          <div className="bg-white rounded-lg p-8 max-w-md w-full mx-4 shadow-2xl">
            <div className="flex flex-col items-center">
              {/* Warning Icon */}
              <div className="w-16 h-16 rounded-full flex items-center justify-center mb-4 bg-red-100">
                <svg className="w-8 h-8 text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
              </div>
              
              {/* Message */}
              <p className="text-xl font-semibold text-center mb-2 text-gray-800">
                هل أنت متأكد من حذف هذا السجل؟
              </p>
              <p className="text-md text-center mb-6 text-gray-600">
                {recordToDelete.clientName && `العميل: ${recordToDelete.clientName}`}
                {recordToDelete.internalMusanedContract && ` - العقد: ${recordToDelete.internalMusanedContract}`}
              </p>
              
              {/* Buttons */}
              <div className="flex gap-4">
                <button
                  onClick={handleDeleteRecord}
                  className="px-6 py-3 rounded-md font-bold text-white bg-red-600 hover:bg-red-700"
                >
                  حذف
                </button>
                <button
                  onClick={() => {
                    setShowDeleteModal(false);
                    setRecordToDelete(null);
                  }}
                  className="px-6 py-3 rounded-md font-bold text-gray-700 bg-gray-200 hover:bg-gray-300"
                >
                  إلغاء
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}