import React, { useState, useEffect, useRef, useMemo } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import Layout from 'example/containers/Layout';
import Style from 'styles/Home.module.css';
import AlertModal from '../../components/AlertModal';
import ManageExpenseTypesModal from '../../components/ManageExpenseTypesModal';
import {
  DocumentDownloadIcon,
  TableIcon,
  RefreshIcon,
  ChevronDownIcon,
  PencilAltIcon,
  TrashIcon,
  PlusIcon,
  StarIcon,
  CalendarIcon,
  CogIcon,
} from '@heroicons/react/outline';
import { StarIcon as SolidStarIcon } from '@heroicons/react/solid';
import { jwtDecode } from 'jwt-decode';
import jsPDF from 'jspdf';
import 'jspdf-autotable';
import ExcelJS from 'exceljs';
import Select from 'react-select';

interface LedgerTransaction {
  id: number;
  recordType: 'cash' | 'detail';
  isoDate: string;
  date: string;
  month: string;
  employeeId: number | null;
  employeeName: string;
  movementType: 'feed' | 'expense';
  expenseType: string;
  contractNumber: string;
  mainAccount: string;
  subAccount: string;
  expenseCard: string;
  daftraAccountId: string;
  daftraCostCenterId: string;
  daftraJournalId: string;
  client: string;
  debit: number;
  credit: number;
  balance: number;
  description: string;
  attachment: string;
}

interface LedgerSummary {
  totalEmployees: number;
  totalCount: number;
  openingBalance: number;
  totalReceived: number;
  totalExpenses: number;
  totalRemaining: number;
  netChange: number;
}

interface EmployeeOption {
  id: number;
  name: string;
  position?: string;
  department?: string;
}

interface DaftraExpenseType {
  id: string;
  code: string;
  name: string;
  mainAccountId: string;
  mainAccountName: string;
  mainAccountCode: string;
  requiresContract: boolean;
}

interface CustodyFormData {
  movementType: 'expense' | 'feed';
  transactionDate: string;
  employeeId: string;
  expenseType: string;
  customExpenseType: string;
  requiresContract: boolean;
  contractNumber: string;
  daftraAccountId: string;
  mainAccount: string;
  expenseCard: string;
  amount: string;
  description: string;
  attachment: string;
}

interface ExpenseCardItem {
  id: number;
  name: string;
  cardNumber?: string;
  last4?: string;
  displayName?: string;
  isActive?: boolean;
  isDefault?: boolean;
}

interface ContractSearchItem {
  id: number;
  contractNumber: string;
  musanedContract: string;
  clientName: string;
  workerName: string;
  bookingstatus: string;
}

function normalizeArabicText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // remove diacritics and tatweel
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();
}

function smartFilterExpenseTypes(list: DaftraExpenseType[], query: string): DaftraExpenseType[] {
  const normQuery = normalizeArabicText(query);
  if (!normQuery) return list;

  const tokens = normQuery.split(' ').filter(Boolean);

  const scored = list
    .map((opt) => {
      const normCode = normalizeArabicText(opt.code || '');
      const normName = normalizeArabicText(opt.name || '');
      const normMain = normalizeArabicText(opt.mainAccountName || '');
      const combined = `${normCode} ${normName} ${normMain}`;

      const allMatch = tokens.every((t) => combined.includes(t));
      if (!allMatch) return null;

      let score = 0;
      if (normCode === normQuery) score += 100;
      else if (normCode.startsWith(normQuery)) score += 70;
      if (normName.startsWith(normQuery)) score += 60;
      else if (normName.includes(normQuery)) score += 40;
      if (normMain.includes(normQuery)) score += 15;
      tokens.forEach((t) => {
        if (normName.startsWith(t)) score += 10;
        if (normCode.includes(t)) score += 8;
      });

      return { opt, score };
    })
    .filter((item): item is { opt: DaftraExpenseType; score: number } => item !== null)
    .sort((a, b) => b.score - a.score);

  return scored.map((s) => s.opt);
}

function getMainAccountBadgeClass(mainAccountCode?: string, mainAccountName?: string): string {
  const code = (mainAccountCode || '').trim();
  const name = (mainAccountName || '').trim();
  if (code === '55' || name.includes('التشغيل')) {
    return 'bg-teal-50 text-teal-800 border-teal-200';
  }
  if (code === '52' || name.includes('إدارية')) {
    return 'bg-blue-50 text-blue-800 border-blue-200';
  }
  if (code === '215' || name.includes('ضريبة')) {
    return 'bg-purple-50 text-purple-800 border-purple-200';
  }
  if (name.includes('تكلفة')) {
    return 'bg-orange-50 text-orange-800 border-orange-200';
  }
  return 'bg-slate-100 text-slate-700 border-slate-200';
}

function formatIsoToEnglishDisplay(isoDate: string): string {
  if (!isoDate) return '';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function formatAmount(val: number | string | null | undefined): string {
  const num = Number(val || 0);
  if (Number.isNaN(num)) return '0';
  return num.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

function EnglishDateInput({
  value,
  onChange,
  hasError = false,
  heightClass = 'h-[42px]',
}: {
  value: string;
  onChange: (val: string) => void;
  hasError?: boolean;
  heightClass?: string;
}) {
  return (
    <div
      dir="ltr"
      className={`relative w-full bg-gray-50 border rounded-lg px-3 ${heightClass} flex items-center justify-between text-sm text-gray-700 cursor-pointer hover:border-gray-400 transition-colors ${
        hasError ? 'border-red-500' : 'border-gray-300'
      }`}
    >
      <span className="font-sans tracking-wide select-none">
        {value ? formatIsoToEnglishDisplay(value) : 'DD/MM/YYYY'}
      </span>
      <CalendarIcon className="w-4 h-4 text-gray-500 shrink-0" />
      <input
        type="date"
        lang="en"
        value={value}
        onClick={(e) => {
          try {
            (e.currentTarget as any).showPicker?.();
          } catch {
            // fallback to native click
          }
        }}
        onChange={(e) => onChange(e.target.value)}
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
      />
    </div>
  );
}

function formatIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getCurrentMonthRange(): { fromDate: string; toDate: string } {
  const now = new Date();
  const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
  const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  return {
    fromDate: formatIsoDate(firstDay),
    toDate: formatIsoDate(lastDay),
  };
}

function getPreviousMonthRange(): { fromDate: string; toDate: string } {
  const now = new Date();
  const firstDay = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const lastDay = new Date(now.getFullYear(), now.getMonth(), 0);
  return {
    fromDate: formatIsoDate(firstDay),
    toDate: formatIsoDate(lastDay),
  };
}

function getCurrentYearRange(): { fromDate: string; toDate: string } {
  const now = new Date();
  return {
    fromDate: `${now.getFullYear()}-01-01`,
    toDate: `${now.getFullYear()}-12-31`,
  };
}

export default function ExpenseCustodyLedgerPage() {
  const defaultMonth = getCurrentMonthRange();

  const [transactions, setTransactions] = useState<LedgerTransaction[]>([]);
  const [summary, setSummary] = useState<LedgerSummary>({
    totalEmployees: 0,
    totalCount: 0,
    openingBalance: 0,
    totalReceived: 0,
    totalExpenses: 0,
    totalRemaining: 0,
    netChange: 0,
  });
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [expenseTypes, setExpenseTypes] = useState<DaftraExpenseType[]>([]);
  const [daftraAccounts, setDaftraAccounts] = useState<
    Array<{ id: string; name: string; code?: string; label: string }>
  >([]);
  const [loadingDaftraAccounts, setLoadingDaftraAccounts] = useState(false);
  const [expenseCards, setExpenseCards] = useState<ExpenseCardItem[]>([]);
  const [contractOptions, setContractOptions] = useState<ContractSearchItem[]>([]);
  const [selectedContractItem, setSelectedContractItem] = useState<ContractSearchItem | null>(null);
  const [loadingContracts, setLoadingContracts] = useState(false);
  const contractSearchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [loadingExpenseTypes, setLoadingExpenseTypes] = useState(false);
  const [showManageExpenseTypesModal, setShowManageExpenseTypesModal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [userName, setUserName] = useState('');

  // Expense Cards Management Modal State
  const [isCardsModalOpen, setIsCardsModalOpen] = useState(false);
  const [newCardName, setNewCardName] = useState('');
  const [newCardNumber, setNewCardNumber] = useState('');
  const [editingCardId, setEditingCardId] = useState<number | null>(null);
  const [editingCardName, setEditingCardName] = useState('');
  const [editingCardNumber, setEditingCardNumber] = useState('');
  const [cardActionLoading, setCardActionLoading] = useState(false);
  const [cardError, setCardError] = useState('');

  // Date & filter state (defaults to current month)
  const [datePreset, setDatePreset] = useState<'current_month' | 'prev_month' | 'current_year' | 'all' | 'custom'>('current_month');
  const [filters, setFilters] = useState({
    fromDate: defaultMonth.fromDate,
    toDate: defaultMonth.toDate,
    movementType: 'all',
    employee: '',
    expenseCard: 'all',
    contractNumber: '',
  });

  // Add / Edit Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<LedgerTransaction | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formData, setFormData] = useState<CustodyFormData>({
    movementType: 'expense',
    transactionDate: formatIsoDate(new Date()),
    employeeId: '',
    expenseType: '',
    customExpenseType: '',
    requiresContract: false,
    contractNumber: '',
    daftraAccountId: '',
    mainAccount: '',
    expenseCard: '',
    amount: '',
    description: '',
    attachment: '',
  });
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [fileUploaded, setFileUploaded] = useState(false);
  const [uploadedFileName, setUploadedFileName] = useState('');
  const [isUploadingFile, setIsUploadingFile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<LedgerTransaction | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Export loading
  const [isPdfLoading, setIsPdfLoading] = useState(false);
  const [isExcelLoading, setIsExcelLoading] = useState(false);

  // Alerts
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [showErrorModal, setShowErrorModal] = useState(false);
  const [modalMessage, setModalMessage] = useState('');

  // Open custody feed requests (for linking with InternalRequests)
  const [openFeedRequests, setOpenFeedRequests] = useState<
    Array<{
      id: number;
      requestNumber: string;
      source: 'auto' | 'manual';
      status: string;
      title: string;
      expenseCard?: string | null;
      requestedAmount: number;
    }>
  >([]);
  const [selectedFeedRequestId, setSelectedFeedRequestId] = useState<string>('');
  const handledFeedQueryRef = useRef<string>('');

  // Permissions (إدارة المحاسبة)
  const router = useRouter();
  const [accountingPermissions, setAccountingPermissions] = useState({
    canView: false,
    canAdd: false,
    canFeedCustody: false,
    canEdit: false,
    canDelete: false,
    canManageCards: false,
    canManageExpenseTypes: false,
  });
  const [permissionsLoaded, setPermissionsLoaded] = useState(false);

  const getAuthHeaders = (extra: Record<string, string> = {}) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    return token ? { ...extra, Authorization: `Bearer ${token}` } : extra;
  };

  useEffect(() => {
    const initAuthAndData = async () => {
      const authToken = localStorage.getItem('token');
      if (authToken) {
        try {
          const decoded: any = jwtDecode(authToken);
          setUserName(decoded?.username || '');
        } catch {
          // ignore
        }
      }

      try {
        const res = await fetch('/api/auth/me', { headers: getAuthHeaders() });
        if (res.ok) {
          const data = await res.json();
          const accPerms = data.user?.permissions?.['إدارة المحاسبة'] || {};
          const canView = accPerms['عرض'] === true;

          setAccountingPermissions({
            canView,
            canAdd: accPerms['إضافة'] === true,
            canFeedCustody: accPerms['تغذية العهدة'] === true,
            canEdit: accPerms['تعديل'] === true,
            canDelete: accPerms['حذف'] === true,
            canManageCards: accPerms['إدارة بطاقات المصروفات'] === true,
            canManageExpenseTypes: accPerms['إدارة قائمة أنواع المصروفات'] === true,
          });

          if (data.user?.username) {
            setUserName(data.user.username);
          }

          if (!canView) {
            router.push('/admin/home');
            return;
          }

          fetchDaftraExpenseTypes();
          fetchDaftraAccounts();
          fetchExpenseCards();
          fetchOpenFeedRequests();
        } else {
          router.push('/admin/login');
          return;
        }
      } catch (err) {
        console.error('Error loading accounting permissions:', err);
      } finally {
        setPermissionsLoaded(true);
      }
    };

    initAuthAndData();
  }, [router]);

  useEffect(() => {
    if (permissionsLoaded && accountingPermissions.canView) {
      fetchLedgerData();
    }
  }, [filters, permissionsLoaded, accountingPermissions.canView]);

  const fetchDaftraAccounts = async () => {
    setLoadingDaftraAccounts(true);
    try {
      const res = await fetch('/api/daftra/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ forceRefresh: false }),
      });
      if (res.ok) {
        const json = await res.json();
        const list = Array.isArray(json.data) ? json.data : [];
        const mapped = list.map((a: any) => {
          const name = String(a.name || '').trim();
          const code = String(a.code || '').trim();
          return {
            id: String(a.id),
            name,
            code,
            label: code ? `${name} - ${code}` : name,
          };
        });
        setDaftraAccounts(mapped);
      }
    } catch (err) {
      console.error('Error fetching Daftra accounts:', err);
    } finally {
      setLoadingDaftraAccounts(false);
    }
  };

  const fetchExpenseCards = async () => {
    try {
      const res = await fetch('/api/expense-cards');
      if (res.ok) {
        const json = await res.json();
        setExpenseCards(json.cards || []);
      }
    } catch (err) {
      console.error('Error fetching expense cards:', err);
    }
  };

  const fetchOpenFeedRequests = async () => {
    try {
      const res = await fetch('/api/internal-requests?openCustodyOnly=true', {
        headers: getAuthHeaders(),
      });
      if (res.ok) {
        const json = await res.json();
        setOpenFeedRequests(json.requests || []);
      }
    } catch (err) {
      console.error('Error fetching open feed requests:', err);
    }
  };

  useEffect(() => {
    if (!router.isReady || !permissionsLoaded || !accountingPermissions.canFeedCustody) return;
    const rawId = router.query.feedRequestId;
    if (!rawId) return;
    const idStr = String(rawId);
    if (handledFeedQueryRef.current === idStr) return;
    const matchedReq = openFeedRequests.find((r) => String(r.id) === idStr);
    if (matchedReq) {
      handledFeedQueryRef.current = idStr;
      openAddModal('feed');
      setSelectedFeedRequestId(idStr);
      setFormData((prev) => ({
        ...prev,
        amount: String(matchedReq.requestedAmount),
        ...(matchedReq.expenseCard ? { expenseCard: matchedReq.expenseCard } : {}),
        description:
          matchedReq.source === 'auto'
            ? 'تغذية العهدة بسبب انخفاض الرصيد عن الحد الأدنى'
            : `تغذية العهدة لتنفيذ ${matchedReq.requestNumber}`,
      }));
    }
  }, [router.isReady, router.query.feedRequestId, permissionsLoaded, accountingPermissions.canFeedCustody, openFeedRequests]);

  useEffect(() => {
    if (!isModalOpen || editingTx || formData.expenseCard || expenseCards.length === 0) return;
    const defaultCard = expenseCards.find((c) => c.isDefault) || expenseCards[0];
    if (defaultCard) {
      setFormData((prev) =>
        prev.expenseCard ? prev : { ...prev, expenseCard: defaultCard.displayName || defaultCard.name }
      );
    }
  }, [isModalOpen, editingTx, formData.expenseCard, expenseCards]);

  useEffect(() => {
    if (
      !isModalOpen ||
      editingTx ||
      formData.movementType !== 'feed' ||
      formData.daftraAccountId ||
      daftraAccounts.length === 0
    ) {
      return;
    }
    const defaultCredit =
      daftraAccounts.find(
        (a) =>
          a.code === '1102002' ||
          a.label.includes('1102002') ||
          a.label.includes('SA6020000001142034779940') ||
          a.name.includes('حساب الرياض')
      ) || null;
    if (defaultCredit) {
      setFormData((prev) =>
        prev.daftraAccountId
          ? prev
          : { ...prev, daftraAccountId: defaultCredit.id, mainAccount: defaultCredit.label }
      );
    }
  }, [isModalOpen, editingTx, formData.movementType, formData.daftraAccountId, daftraAccounts]);

  const searchContracts = async (query: string) => {
    setLoadingContracts(true);
    try {
      const res = await fetch(`/api/contracts/search?q=${encodeURIComponent(query)}`);
      if (res.ok) {
        const json = await res.json();
        setContractOptions(json.contracts || []);
      }
    } catch (err) {
      console.error('Error searching contracts:', err);
    } finally {
      setLoadingContracts(false);
    }
  };

  const handleContractInputChange = (inputValue: string, actionMeta: { action: string }) => {
    if (actionMeta.action === 'input-change') {
      if (contractSearchTimerRef.current) {
        clearTimeout(contractSearchTimerRef.current);
      }
      contractSearchTimerRef.current = setTimeout(() => {
        searchContracts(inputValue);
      }, 250);
    }
  };

  const handleAddCard = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newCardName.trim();
    const digits = newCardNumber.replace(/\D/g, '');
    if (!trimmed) {
      setCardError('يرجى إدخال اسم البطاقة');
      return;
    }
    if (digits.length !== 16) {
      setCardError('رقم البطاقة مطلوب ويجب أن يتكون من 16 رقماً');
      return;
    }
    setCardActionLoading(true);
    setCardError('');
    try {
      const res = await fetch('/api/expense-cards', {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ name: trimmed, cardNumber: digits }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'فشل في إضافة البطاقة');
      setNewCardName('');
      setNewCardNumber('');
      await fetchExpenseCards();
      const label = json.card?.displayName || json.card?.name;
      if (isModalOpen && label) {
        setFormData((prev) => ({ ...prev, expenseCard: label }));
        if (formErrors.expenseCard) setFormErrors((prev) => ({ ...prev, expenseCard: '' }));
      }
    } catch (err: any) {
      setCardError(err.message || 'حدث خطأ');
    } finally {
      setCardActionLoading(false);
    }
  };

  const handleUpdateCard = async (id: number, oldDisplayName: string) => {
    const trimmed = editingCardName.trim();
    const digits = editingCardNumber.replace(/\D/g, '');
    if (!trimmed) {
      setCardError('اسم البطاقة مطلوب');
      return;
    }
    if (digits.length !== 16) {
      setCardError('رقم البطاقة مطلوب ويجب أن يتكون من 16 رقماً');
      return;
    }
    setCardActionLoading(true);
    setCardError('');
    try {
      const res = await fetch('/api/expense-cards', {
        method: 'PUT',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ id, name: trimmed, cardNumber: digits }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'فشل في تعديل البطاقة');
      setEditingCardId(null);
      setEditingCardName('');
      setEditingCardNumber('');
      await Promise.all([fetchExpenseCards(), fetchLedgerData()]);
      const newDisplay = json.card?.displayName || trimmed;
      if (formData.expenseCard === oldDisplayName) {
        setFormData((prev) => ({ ...prev, expenseCard: newDisplay }));
      }
    } catch (err: any) {
      setCardError(err.message || 'حدث خطأ');
    } finally {
      setCardActionLoading(false);
    }
  };

  const handleDeleteCard = async (card: ExpenseCardItem) => {
    setCardActionLoading(true);
    setCardError('');
    try {
      const res = await fetch(`/api/expense-cards?id=${card.id}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'فشل في حذف البطاقة');
      await fetchExpenseCards();
      const cardLabel = card.displayName || card.name;
      if (formData.expenseCard === cardLabel || formData.expenseCard === card.name) {
        setFormData((prev) => ({ ...prev, expenseCard: '' }));
      }
      if (filters.expenseCard === cardLabel || filters.expenseCard === card.name) {
        setFilters((prev) => ({ ...prev, expenseCard: 'all' }));
      }
    } catch (err: any) {
      setCardError(err.message || 'حدث خطأ');
    } finally {
      setCardActionLoading(false);
    }
  };

  const handleSetDefaultCard = async (card: ExpenseCardItem) => {
    setCardActionLoading(true);
    setCardError('');
    try {
      const res = await fetch('/api/expense-cards', {
        method: 'PUT',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ id: card.id, isDefault: true }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'فشل في تعيين البطاقة الافتراضية');
      await fetchExpenseCards();
      const cardLabel = card.displayName || card.name;
      if (isModalOpen && !editingTx) {
        setFormData((prev) => ({ ...prev, expenseCard: cardLabel }));
        if (formErrors.expenseCard) setFormErrors((prev) => ({ ...prev, expenseCard: '' }));
      }
    } catch (err: any) {
      setCardError(err.message || 'حدث خطأ');
    } finally {
      setCardActionLoading(false);
    }
  };

  const fetchDaftraExpenseTypes = async (forceRefresh = false) => {
    setLoadingExpenseTypes(true);
    try {
      if (!forceRefresh) {
        const cached = localStorage.getItem('daftra_expense_types_cache');
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setExpenseTypes(parsed);
          }
        }
      }
      const res = await fetch(`/api/daftra/expense-types${forceRefresh ? '?forceRefresh=true' : ''}`);
      if (res.ok) {
        const json = await res.json();
        const list: DaftraExpenseType[] = json.data || [];
        if (list.length > 0) {
          setExpenseTypes(list);
          try {
            localStorage.setItem('daftra_expense_types_cache', JSON.stringify(list));
          } catch {
            // ignore storage quota errors
          }
        }
      }
    } catch (err) {
      console.error('Error fetching Daftra expense types:', err);
    } finally {
      setLoadingExpenseTypes(false);
    }
  };

  const fetchLedgerData = async () => {
    try {
      setLoading(true);
      const queryParams = new URLSearchParams();
      if (filters.fromDate) queryParams.append('fromDate', filters.fromDate);
      if (filters.toDate) queryParams.append('toDate', filters.toDate);
      if (filters.movementType && filters.movementType !== 'all') {
        queryParams.append('movementType', filters.movementType);
      }
      if (filters.employee) queryParams.append('employee', filters.employee);
      if (filters.expenseCard && filters.expenseCard !== 'all') {
        queryParams.append('expenseCard', filters.expenseCard);
      }
      if (filters.contractNumber.trim()) {
        queryParams.append('contractNumber', filters.contractNumber.trim());
      }
      queryParams.append('limit', '10000');

      const response = await fetch(`/api/employee-cash?${queryParams}`, {
        headers: getAuthHeaders(),
      });
      const result = await response.json();
      setTransactions(result.transactions || []);
      if (result.summary) {
        setSummary(result.summary);
      }
      if (result.filters?.employees) {
        setEmployees(result.filters.employees);
      }
    } catch (error) {
      console.error('Error fetching expense custody ledger:', error);
    } finally {
      setLoading(false);
    }
  };

  const applyDatePreset = (preset: 'current_month' | 'prev_month' | 'current_year' | 'all') => {
    setDatePreset(preset);
    if (preset === 'current_month') {
      const r = getCurrentMonthRange();
      setFilters((prev) => ({ ...prev, ...r }));
    } else if (preset === 'prev_month') {
      const r = getPreviousMonthRange();
      setFilters((prev) => ({ ...prev, ...r }));
    } else if (preset === 'current_year') {
      const r = getCurrentYearRange();
      setFilters((prev) => ({ ...prev, ...r }));
    } else {
      setFilters((prev) => ({ ...prev, fromDate: '', toDate: '' }));
    }
  };

  const handleResetFilters = () => {
    const r = getCurrentMonthRange();
    setDatePreset('current_month');
    setFilters({
      fromDate: r.fromDate,
      toDate: r.toDate,
      movementType: 'all',
      employee: '',
      expenseCard: 'all',
      contractNumber: '',
    });
  };

  const openAddModal = (defaultType: 'expense' | 'feed' = 'expense') => {
    if (defaultType === 'feed' && !accountingPermissions.canFeedCustody) return;
    if (defaultType === 'expense' && !accountingPermissions.canAdd) return;
    setEditingTx(null);
    setSelectedFeedRequestId('');
    const defaultCard = expenseCards.find((c) => c.isDefault) || expenseCards[0];
    const matchedEmp = userName
      ? employees.find((emp) => emp.name.trim().toLowerCase() === userName.trim().toLowerCase())
      : undefined;
    setFormData({
      movementType: defaultType,
      transactionDate: formatIsoDate(new Date()),
      employeeId: matchedEmp ? String(matchedEmp.id) : '',
      expenseType: '',
      customExpenseType: '',
      requiresContract: false,
      contractNumber: '',
      daftraAccountId: '',
      mainAccount: defaultType === 'feed' ? 'عهدة نقدية' : '',
      expenseCard: defaultCard ? (defaultCard.displayName || defaultCard.name) : '',
      amount: '',
      description: '',
      attachment: '',
    });
    setFormErrors({});
    setSelectedContractItem(null);
    searchContracts('');
    setFileUploaded(false);
    setUploadedFileName('');
    setIsModalOpen(true);
  };

  const openEditModal = (tx: LedgerTransaction) => {
    if (!accountingPermissions.canEdit) return;
    setEditingTx(tx);
    const matchedDaftra = expenseTypes.find(
      (o) => (tx.daftraAccountId && o.id === String(tx.daftraAccountId)) || o.name === tx.expenseType
    );

    setFormData({
      movementType: tx.movementType,
      transactionDate: tx.isoDate || formatIsoDate(new Date()),
      employeeId: tx.employeeId ? String(tx.employeeId) : '',
      expenseType: matchedDaftra ? matchedDaftra.name : tx.expenseType ? 'أخرى' : '',
      customExpenseType: !matchedDaftra && tx.expenseType ? tx.expenseType : '',
      requiresContract: Boolean(tx.contractNumber) || Boolean(matchedDaftra?.requiresContract),
      contractNumber: tx.contractNumber || '',
      daftraAccountId: matchedDaftra ? matchedDaftra.id : tx.daftraAccountId || '',
      mainAccount: matchedDaftra ? matchedDaftra.mainAccountName : tx.mainAccount || '',
      expenseCard: tx.expenseCard || '',
      amount: String(tx.movementType === 'feed' ? tx.debit : tx.credit),
      description: tx.description || '',
      attachment: tx.attachment || '',
    });
    if (tx.contractNumber) {
      setSelectedContractItem({
        id: 0,
        contractNumber: tx.contractNumber,
        musanedContract: '',
        clientName: '',
        workerName: '',
        bookingstatus: '',
      });
      searchContracts(tx.contractNumber);
    } else {
      setSelectedContractItem(null);
      searchContracts('');
    }
    setFormErrors({});
    setFileUploaded(Boolean(tx.attachment));
    setUploadedFileName(tx.attachment ? 'ملف مرفق حالي' : '');
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    setEditingTx(null);
    setFormErrors({});
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleExpenseTypeChange = (selectedValue: string) => {
    if (selectedValue === 'أخرى') {
      setFormData((prev) => ({
        ...prev,
        expenseType: 'أخرى',
        daftraAccountId: '',
        requiresContract: false,
      }));
    } else {
      const matched = expenseTypes.find((o) => o.id === selectedValue || o.name === selectedValue);
      if (matched) {
        setFormData((prev) => ({
          ...prev,
          expenseType: matched.name,
          daftraAccountId: matched.id,
          mainAccount: matched.mainAccountName,
          requiresContract: matched.requiresContract,
          contractNumber: matched.requiresContract ? prev.contractNumber : '',
        }));
      } else {
        setFormData((prev) => ({
          ...prev,
          expenseType: '',
          daftraAccountId: '',
          mainAccount: '',
          requiresContract: false,
          contractNumber: '',
        }));
      }
    }
    if (formErrors.expenseType) {
      setFormErrors((prev) => ({ ...prev, expenseType: '' }));
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const allowedFileTypes = ['application/pdf', 'image/jpeg', 'image/png'];
    if (file.size > 10 * 1024 * 1024) {
      setFormErrors((prev) => ({ ...prev, attachment: 'حجم الملف كبير جداً (الحد الأقصى 10 ميجابايت)' }));
      return;
    }
    if (!allowedFileTypes.includes(file.type)) {
      setFormErrors((prev) => ({ ...prev, attachment: 'نوع الملف غير مدعوم (PDF، JPEG، PNG فقط)' }));
      return;
    }

    setIsUploadingFile(true);
    setUploadedFileName(file.name);
    setFormErrors((prev) => ({ ...prev, attachment: '' }));

    try {
      const res = await fetch('/api/upload-presigned-url/attachment');
      if (!res.ok) throw new Error('فشل في الحصول على رابط الرفع');
      const { url, filePath } = await res.json();

      const uploadRes = await fetch(url, {
        method: 'PUT',
        body: file,
        headers: {
          'Content-Type': file.type,
          'x-amz-acl': 'public-read',
        },
      });
      if (!uploadRes.ok) throw new Error('فشل في رفع الملف');

      setFormData((prev) => ({ ...prev, attachment: filePath }));
      setFileUploaded(true);
    } catch (error: any) {
      setFormErrors((prev) => ({ ...prev, attachment: error.message || 'حدث خطأ أثناء رفع الملف' }));
      setFileUploaded(false);
      setUploadedFileName('');
    } finally {
      setIsUploadingFile(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const validateForm = (): boolean => {
    const errors: Record<string, string> = {};
    if (!formData.transactionDate) {
      errors.transactionDate = 'التاريخ مطلوب';
    }
    const numAmount = Number(formData.amount);
    if (!formData.amount || isNaN(numAmount) || numAmount <= 0) {
      errors.amount = 'مبلغ العملية مطلوب ويجب أن يكون أكبر من صفر';
    }
    if (formData.movementType === 'expense') {
      const resolvedExpenseType =
        formData.expenseType === 'أخرى' ? formData.customExpenseType.trim() : formData.expenseType;
      if (!resolvedExpenseType) {
        errors.expenseType = 'نوع المصروف مطلوب';
      }
      if (formData.requiresContract && !formData.contractNumber.trim()) {
        errors.contractNumber = 'رقم العقد مطلوب لهذا النوع من المصروفات';
      }
    } else if (formData.movementType === 'feed' && !formData.employeeId && !userName && !(editingTx?.employeeName && editingTx.employeeName !== 'غير محدد')) {
      errors.employeeId = 'يرجى تحديد الشخص الذي قام بتغذية العهدة';
    }
    if (formData.movementType === 'feed' && !formData.attachment) {
      errors.attachment = 'يرجى إرفاق إيصال التحويل / التغذية';
    }
    const resolvedCard = formData.expenseCard.trim();
    if (!resolvedCard) {
      errors.expenseCard = 'يرجى تحديد بطاقة المصروفات';
    }

    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;

    setIsSubmitting(true);
    const resolvedExpenseType =
      formData.movementType === 'feed'
        ? 'تغذية عهدة'
        : formData.expenseType === 'أخرى'
        ? formData.customExpenseType.trim()
        : formData.expenseType;
    const resolvedCard = formData.expenseCard.trim();
    const numericAmount = Number(formData.amount);

    try {
      if (editingTx) {
        const res = await fetch(`/api/employee-cash/${editingTx.id}?type=${editingTx.recordType}`, {
          method: 'PUT',
          headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            type: editingTx.recordType,
            transactionDate: formData.transactionDate,
            employeeId: formData.employeeId ? Number(formData.employeeId) : null,
            client:
              editingTx.employeeName && editingTx.employeeName !== 'غير محدد'
                ? editingTx.employeeName
                : userName || '',
            expenseType: resolvedExpenseType,
            contractNumber: formData.requiresContract || formData.contractNumber ? formData.contractNumber.trim() : '',
            mainAccount: formData.mainAccount.trim(),
            subAccount: resolvedExpenseType,
            daftraAccountId: formData.daftraAccountId,
            expenseCard: resolvedCard,
            debit: formData.movementType === 'feed' ? numericAmount : 0,
            credit: formData.movementType === 'expense' ? numericAmount : 0,
            description: formData.description.trim(),
            attachment: formData.attachment,
          }),
        });

        if (!res.ok) {
          const err = await res.json();
          throw new Error(err.error || 'فشل في تعديل السجل');
        }
        setModalMessage('تم تحديث العملية بنجاح');
      } else {
        const res = await fetch('/api/employee-cash', {
          method: 'POST',
          headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            movementType: formData.movementType,
            transactionDate: formData.transactionDate,
            employeeId: formData.employeeId ? Number(formData.employeeId) : null,
            client: userName || '',
            expenseType: resolvedExpenseType,
            contractNumber: formData.requiresContract || formData.contractNumber ? formData.contractNumber.trim() : '',
            mainAccount: formData.mainAccount.trim(),
            subAccount: resolvedExpenseType,
            daftraAccountId: formData.daftraAccountId,
            expenseCard: resolvedCard,
            amount: numericAmount,
            description: formData.description.trim(),
            attachment: formData.attachment,
            internalRequestId:
              formData.movementType === 'feed' && selectedFeedRequestId
                ? Number(selectedFeedRequestId)
                : undefined,
          }),
        });

        const createdJson = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(createdJson.error || 'فشل في إضافة العملية');
        }
        setModalMessage(
          formData.movementType === 'feed'
            ? createdJson?.fulfilledRequest?.requestNumber
              ? `تم تسجيل تغذية العهدة بنجاح وتم تنفيذ الطلب (${createdJson.fulfilledRequest.requestNumber}) تلقائياً`
              : 'تم تسجيل تغذية العهدة بنجاح'
            : 'تم تسجيل المصروف بنجاح'
        );
      }

      handleCloseModal();
      await Promise.all([fetchLedgerData(), fetchOpenFeedRequests()]);
      setShowSuccessModal(true);
    } catch (error: any) {
      setModalMessage(error.message || 'حدث خطأ أثناء الحفظ');
      setShowErrorModal(true);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !accountingPermissions.canDelete) return;
    setIsDeleting(true);
    try {
      const res = await fetch(`/api/employee-cash/${deleteTarget.id}?type=${deleteTarget.recordType}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'فشل في حذف العملية');
      }
      setDeleteTarget(null);
      await fetchLedgerData();
      setModalMessage('تم حذف العملية بنجاح');
      setShowSuccessModal(true);
    } catch (error: any) {
      setModalMessage(error.message || 'حدث خطأ أثناء الحذف');
      setShowErrorModal(true);
    } finally {
      setIsDeleting(false);
    }
  };

  // Export to PDF
  const exportToPDF = async () => {
    if (isPdfLoading) return;
    setIsPdfLoading(true);
    try {
      const doc = new jsPDF({ orientation: 'landscape' });
      const pageWidth = doc.internal.pageSize.width;
      const pageHeight = doc.internal.pageSize.height;

      const logo = await fetch('https://recruitmentrawaes.sgp1.cdn.digitaloceanspaces.com/coloredlogo.png');
      const logoBuffer = await logo.arrayBuffer();
      const logoBase64 = Buffer.from(new Uint8Array(logoBuffer)).toString('base64');

      const fontRes = await fetch('/fonts/Amiri-Regular.ttf');
      if (!fontRes.ok) throw new Error('Failed to fetch font');
      const fontBuffer = await fontRes.arrayBuffer();
      const fontBase64 = Buffer.from(new Uint8Array(fontBuffer)).toString('base64');

      doc.addFileToVFS('Amiri-Regular.ttf', fontBase64);
      doc.addFont('Amiri-Regular.ttf', 'Amiri', 'normal');
      doc.setFont('Amiri', 'normal');
      doc.setLanguage('ar');

      const tableColumn = [
        'الرصيد',
        'مبلغ العملية (دائن)',
        'التغذية (مدين)',
        'البيان',
        'بطاقة المصروفات',
        'الحساب الرئيسي',
        'رقم العقد',
        'نوع المصروف',
        'التاريخ',
        '#',
      ];

      const tableRows = transactions.map((tx, index) => [
        formatAmount(tx.balance),
        formatAmount(tx.credit),
        formatAmount(tx.debit),
        tx.description || '—',
        tx.expenseCard || '—',
        tx.mainAccount || '—',
        tx.contractNumber || '—',
        tx.expenseType || '—',
        tx.date,
        String(index + 1),
      ]);

      (doc as any).autoTable({
        head: [tableColumn],
        body: tableRows,
        styles: { font: 'Amiri', halign: 'right', fontSize: 9, cellPadding: 2, textColor: [0, 0, 0] },
        headStyles: { fillColor: [26, 77, 79], textColor: [255, 255, 255], halign: 'right' },
        margin: { top: 38, right: 10, left: 10 },
        didDrawPage: () => {
          doc.addImage(logoBase64, 'PNG', pageWidth - 40, 10, 25, 25);
          if (doc.getCurrentPageInfo().pageNumber === 1) {
            doc.setFontSize(14);
            doc.text('كشف حساب عهدة المصروفات', pageWidth / 2, 20, { align: 'center' });
          }
          doc.setFontSize(9);
          doc.text(userName, 10, pageHeight - 10, { align: 'left' });
          doc.text(`صفحة ${doc.getCurrentPageInfo().pageNumber}`, pageWidth / 2, pageHeight - 10, { align: 'center' });
        },
      });

      doc.save('expense_custody_ledger.pdf');
    } catch (error) {
      console.error('Error exporting PDF:', error);
      setModalMessage('حدث خطأ أثناء تصدير PDF');
      setShowErrorModal(true);
    } finally {
      setIsPdfLoading(false);
    }
  };

  // Export to Excel
  const exportToExcel = async () => {
    if (isExcelLoading) return;
    setIsExcelLoading(true);
    try {
      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet('كشف حساب عهدة المصروفات', {
        views: [{ rightToLeft: true }],
      });

      worksheet.columns = [
        { header: '#', key: 'index', width: 8 },
        { header: 'التاريخ', key: 'date', width: 14 },
        { header: 'الشهر', key: 'month', width: 12 },
        { header: 'نوع الحركة', key: 'movement', width: 14 },
        { header: 'نوع المصروف', key: 'expenseType', width: 22 },
        { header: 'رقم العقد', key: 'contractNumber', width: 15 },
        { header: 'الحساب الرئيسي', key: 'mainAccount', width: 22 },
        { header: 'بطاقة المصروفات', key: 'expenseCard', width: 20 },
        { header: 'الموظف', key: 'employeeName', width: 18 },
        { header: 'البيان', key: 'description', width: 30 },
        { header: 'التغذية (مدين)', key: 'debit', width: 15 },
        { header: 'مبلغ العملية (دائن)', key: 'credit', width: 18 },
        { header: 'الرصيد', key: 'balance', width: 15 },
      ];

      worksheet.getRow(1).font = { bold: true };
      transactions.forEach((tx, index) => {
        worksheet.addRow({
          index: index + 1,
          date: tx.date,
          month: tx.month,
          movement: tx.movementType === 'feed' ? 'تغذية عهدة' : 'مصروف',
          expenseType: tx.expenseType || '—',
          contractNumber: tx.contractNumber || '—',
          mainAccount: tx.mainAccount || '—',
          expenseCard: tx.expenseCard || '—',
          employeeName: tx.employeeName || '—',
          description: tx.description || '—',
          debit: tx.debit,
          credit: tx.credit,
          balance: tx.balance,
        });
      });

      worksheet.addRow({});
      const totalRow = worksheet.addRow({
        index: '',
        description: 'الإجمالي',
        debit: summary.totalReceived,
        credit: summary.totalExpenses,
        balance: summary.totalRemaining,
      });
      totalRow.font = { bold: true };

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'expense_custody_ledger.xlsx';
      a.click();
      window.URL.revokeObjectURL(url);
    } catch (error) {
      console.error('Error exporting Excel:', error);
      setModalMessage('حدث خطأ أثناء تصدير Excel');
      setShowErrorModal(true);
    } finally {
      setIsExcelLoading(false);
    }
  };

  return (
    <Layout>
      <Head>
        <title>كشف حساب عهدة المصروفات</title>
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      </Head>

      <div className={`min-h-screen bg-gray-50 ${Style['tajawal-regular']}`} dir="rtl">
        <div className="p-6 md:p-8 max-w-full">
          {/* Header */}
          <div className="flex flex-wrap justify-between items-center gap-4 mb-6">
            <div>
              <h2 className="text-2xl md:text-3xl font-bold text-gray-800 text-right">
                كشف حساب عهدة المصروفات
              </h2>
               <p className="text-sm text-gray-500 mt-1">
                سجل شهري موحد لحركات تغذية العهدة والمصروفات
              </p>
            </div>

            {(accountingPermissions.canFeedCustody || accountingPermissions.canAdd) && (
              <div className="flex flex-wrap items-center gap-3">
                {accountingPermissions.canFeedCustody && (
                  <button
                    type="button"
                    onClick={() => openAddModal('feed')}
                    className="bg-emerald-700 text-white rounded-lg px-4 py-2.5 flex items-center gap-2 text-sm font-medium hover:bg-emerald-600 transition-colors shadow-sm"
                  >
                    <PlusIcon className="w-4 h-4" />
                    <span>تغذية عهدة</span>
                  </button>
                )}
                {accountingPermissions.canAdd && (
                  <button
                    type="button"
                    onClick={() => openAddModal('expense')}
                    className="bg-teal-800 text-white rounded-lg px-4 py-2.5 flex items-center gap-2 text-sm font-medium hover:bg-teal-700 transition-colors shadow-sm"
                  >
                    <PlusIcon className="w-4 h-4" />
                    <span>تسجيل مصروف</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Summary Cards */}
          {(() => {
            const fromLabel = filters.fromDate ? formatIsoToEnglishDisplay(filters.fromDate) : '';
            const toLabel = filters.toDate ? formatIsoToEnglishDisplay(filters.toDate) : '';
            const periodHint =
              fromLabel && toLabel
                ? `خلال الفترة من ${fromLabel} إلى ${toLabel}`
                : fromLabel
                ? `من تاريخ ${fromLabel} حتى الآن`
                : toLabel
                ? `حتى تاريخ ${toLabel}`
                : 'على مستوى السجل بالكامل';

            return (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
                <div className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm flex flex-col justify-between">
                  <div>
                    <div className="text-xs font-medium text-gray-500 mb-1">الرصيد الافتتاحي</div>
                    <div className="text-xl font-bold text-gray-800">
                      {formatAmount(summary.openingBalance)}{' '}
                      <span className="text-xs font-normal text-gray-500">ر.س</span>
                    </div>
                  </div>
                  <p className="text-[11px] text-gray-500 mt-2 pt-2 border-t border-gray-100 leading-relaxed">
                    {fromLabel
                      ? `المبلغ المتبقي المرحّل من الفترة السابقة قبل ${fromLabel}`
                      : 'بداية السجل بالكامل (لا يوجد رصيد مرحّل سابق)'}
                  </p>
                </div>

                <div className="bg-white border border-emerald-200 rounded-xl p-4 shadow-sm flex flex-col justify-between">
                  <div>
                    <div className="text-xs font-medium text-emerald-700 mb-1">إجمالي التغذية (مدين)</div>
                    <div className="text-xl font-bold text-emerald-700">
                      {formatAmount(summary.totalReceived)}{' '}
                      <span className="text-xs font-normal">ر.س</span>
                    </div>
                  </div>
                  <p className="text-[11px] text-emerald-700/80 mt-2 pt-2 border-t border-emerald-100 leading-relaxed">
                    مجموع مبالغ تغذية العهدة {periodHint}
                  </p>
                </div>

                <div className="bg-white border border-rose-200 rounded-xl p-4 shadow-sm flex flex-col justify-between">
                  <div>
                    <div className="text-xs font-medium text-rose-700 mb-1">إجمالي المصروفات (دائن)</div>
                    <div className="text-xl font-bold text-rose-700">
                      {formatAmount(summary.totalExpenses)}{' '}
                      <span className="text-xs font-normal">ر.س</span>
                    </div>
                  </div>
                  <p className="text-[11px] text-rose-700/80 mt-2 pt-2 border-t border-rose-100 leading-relaxed">
                    مجموع المصروفات المسجلة {periodHint}
                  </p>
                </div>

                <div className="bg-white border border-teal-200 rounded-xl p-4 shadow-sm flex flex-col justify-between">
                  <div>
                    <div className="text-xs font-medium text-teal-800 mb-1">الرصيد المتبقي الحالي</div>
                    <div className="text-xl font-bold text-teal-900">
                      {formatAmount(summary.totalRemaining)}{' '}
                      <span className="text-xs font-normal">ر.س</span>
                    </div>
                  </div>
                  <p className="text-[11px] text-teal-800/80 mt-2 pt-2 border-t border-teal-100 leading-relaxed">
                    {toLabel
                      ? `الافتتاحي + التغذية − المصروفات (حتى ${toLabel})`
                      : 'الرصيد الافتتاحي + التغذية − المصروفات'}
                  </p>
                </div>
              </div>
            );
          })()}

          {/* Date Range Presets & Filters */}
          <section className="bg-white border border-gray-200 rounded-xl p-5 mb-5 shadow-sm">
            {/* Quick Date Range Pills */}
            <div className="flex flex-wrap items-center gap-2 mb-4 pb-4 border-b border-gray-100">
              <span className="text-sm font-medium text-gray-600 ml-2">نطاق التاريخ السريع:</span>
              {[
                { key: 'current_month', label: 'الشهر الحالي' },
                { key: 'prev_month', label: 'الشهر السابق' },
                { key: 'current_year', label: 'هذا العام' },
                { key: 'all', label: 'كل السجل' },
              ].map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => applyDatePreset(item.key as any)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    datePreset === item.key
                      ? 'bg-teal-800 text-white'
                      : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4 items-end">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-gray-700 text-right">من تاريخ</label>
                <EnglishDateInput
                  value={filters.fromDate}
                  heightClass="h-[40px]"
                  onChange={(val) => {
                    setDatePreset('custom');
                    setFilters({ ...filters, fromDate: val });
                  }}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-gray-700 text-right">إلى تاريخ</label>
                <EnglishDateInput
                  value={filters.toDate}
                  heightClass="h-[40px]"
                  onChange={(val) => {
                    setDatePreset('custom');
                    setFilters({ ...filters, toDate: val });
                  }}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-gray-700 text-right">نوع الحركة</label>
                <div className="relative w-full">
                  <select
                    className="w-full appearance-none bg-gray-50 border border-gray-300 rounded-lg pr-3 pl-9 text-sm text-gray-700 text-right h-[40px]"
                    value={filters.movementType}
                    onChange={(e) => setFilters({ ...filters, movementType: e.target.value })}
                  >
                    <option value="all">الكل (تغذية + مصروف)</option>
                    <option value="feed">تغذية عهدة (مدين)</option>
                    <option value="expense">مصروف (دائن)</option>
                  </select>
                  <ChevronDownIcon className="w-4 h-4 pointer-events-none text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-gray-700 text-right">بطاقة المصروفات</label>
                <div className="relative w-full">
                  <select
                    className="w-full appearance-none bg-gray-50 border border-gray-300 rounded-lg pr-3 pl-9 text-sm text-gray-700 text-right h-[40px]"
                    value={filters.expenseCard}
                    onChange={(e) => setFilters({ ...filters, expenseCard: e.target.value })}
                  >
                    <option value="all">جميع البطاقات</option>
                    {expenseCards.map((card) => {
                      const label = card.displayName || card.name;
                      return (
                        <option key={card.id} value={label}>
                          {label}
                        </option>
                      );
                    })}
                  </select>
                  <ChevronDownIcon className="w-4 h-4 pointer-events-none text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-gray-700 text-right">الموظف</label>
                <div className="relative w-full">
                  <select
                    className="w-full appearance-none bg-gray-50 border border-gray-300 rounded-lg pr-3 pl-9 text-sm text-gray-700 text-right h-[40px]"
                    value={filters.employee}
                    onChange={(e) => setFilters({ ...filters, employee: e.target.value })}
                  >
                    <option value="">جميع الموظفين</option>
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDownIcon className="w-4 h-4 pointer-events-none text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  placeholder="بحث برقم العقد..."
                  value={filters.contractNumber}
                  onChange={(e) => setFilters({ ...filters, contractNumber: e.target.value })}
                  className="w-full bg-gray-50 border border-gray-300 rounded-lg px-3 text-sm text-gray-700 text-right h-[40px]"
                />
                <button
                  type="button"
                  onClick={handleResetFilters}
                  title="إعادة ضبط للشهر الحالي"
                  className="flex items-center justify-center p-2 rounded-lg bg-gray-100 text-gray-600 hover:bg-gray-200 transition-colors h-[40px] w-[40px] shrink-0"
                >
                  <RefreshIcon className="w-5 h-5" />
                </button>
              </div>
            </div>
          </section>

          {/* Ledger Table Section */}
          <section className="bg-white border border-gray-200 rounded-xl shadow-sm overflow-hidden">
            {/* Export Toolbar */}
            <div className="flex flex-wrap justify-between items-center gap-3 p-4 border-b border-gray-200 bg-gray-50">
              <div className="text-sm text-gray-600 font-medium">
                عدد العمليات في الفترة: <span className="font-bold text-teal-800">{transactions.length}</span>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={exportToPDF}
                  disabled={isPdfLoading}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-800 text-white text-xs font-medium hover:bg-teal-700 transition-opacity ${
                    isPdfLoading ? 'opacity-50 cursor-not-allowed' : ''
                  }`}
                >
                  <DocumentDownloadIcon className="w-4 h-4" />
                  <span>{isPdfLoading ? 'جاري التحضير...' : 'PDF'}</span>
                </button>
                <button
                  type="button"
                  onClick={exportToExcel}
                  disabled={isExcelLoading}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-800 text-white text-xs font-medium hover:bg-teal-700 transition-opacity ${
                    isExcelLoading ? 'opacity-50 cursor-not-allowed' : ''
                  }`}
                >
                  <TableIcon className="w-4 h-4" />
                  <span>{isExcelLoading ? 'جاري التحضير...' : 'Excel'}</span>
                </button>
              </div>
            </div>

            {loading ? (
              <div className="flex justify-center items-center py-16">
                <div className="animate-spin rounded-full h-10 w-10 border-t-4 border-b-4 border-teal-800"></div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse bg-white text-sm">
                  <thead>
                    <tr className="bg-teal-800 text-white">
                      <th className="p-3 text-center font-medium">#</th>
                      <th className="p-3 text-center font-medium whitespace-nowrap">التاريخ</th>
                      <th className="p-3 text-center font-medium">الشهر</th>
                      <th className="p-3 text-center font-medium">نوع الحركة</th>
                      <th className="p-3 text-center font-medium">نوع المصروف</th>
                      <th className="p-3 text-center font-medium">رقم العقد</th>
                      <th className="p-3 text-center font-medium">الحساب الرئيسي</th>
                      <th className="p-3 text-center font-medium">بطاقة المصروفات</th>
                      <th className="p-3 text-center font-medium">الموظف</th>
                      <th className="p-3 text-center font-medium">البيان</th>
                      <th className="p-3 text-center font-medium whitespace-nowrap">التغذية (مدين)</th>
                      <th className="p-3 text-center font-medium whitespace-nowrap">مبلغ العملية (دائن)</th>
                      <th className="p-3 text-center font-medium">الرصيد</th>
                      <th className="p-3 text-center font-medium">المرفق</th>
                      {(accountingPermissions.canEdit || accountingPermissions.canDelete) && (
                        <th className="p-3 text-center font-medium">الإجراءات</th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {filters.fromDate && summary.openingBalance !== 0 && (
                      <tr className="bg-amber-50 border-b border-amber-200 font-medium text-amber-900">
                        <td className="p-3 text-center">—</td>
                        <td className="p-3 text-center" colSpan={9}>
                          الرصيد الافتتاحي المرحّل قبل تاريخ {filters.fromDate}
                        </td>
                        <td className="p-3 text-center">—</td>
                        <td className="p-3 text-center">—</td>
                        <td className="p-3 text-center font-bold">{formatAmount(summary.openingBalance)}</td>
                        <td className="p-3 text-center" colSpan={accountingPermissions.canEdit || accountingPermissions.canDelete ? 2 : 1}>—</td>
                      </tr>
                    )}

                    {transactions.length === 0 ? (
                      <tr>
                        <td colSpan={accountingPermissions.canEdit || accountingPermissions.canDelete ? 15 : 14} className="p-8 text-center text-gray-500">
                          لا توجد عمليات مسجلة في نطاق التاريخ المحدد
                        </td>
                      </tr>
                    ) : (
                      transactions.map((tx, index) => (
                        <tr
                          key={`${tx.recordType}-${tx.id}`}
                          className="border-b border-gray-200 hover:bg-gray-50 transition-colors"
                        >
                          <td className="p-3 text-center font-medium text-gray-600">{index + 1}</td>
                          <td className="p-3 text-center whitespace-nowrap">{tx.date}</td>
                          <td className="p-3 text-center">{tx.month}</td>
                          <td className="p-3 text-center">
                            <span
                              className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-medium ${
                                tx.movementType === 'feed'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {tx.movementType === 'feed' ? 'تغذية عهدة' : 'مصروف'}
                            </span>
                          </td>
                          <td className="p-3 text-center">{tx.expenseType || '—'}</td>
                          <td className="p-3 text-center font-mono text-xs">{tx.contractNumber || '—'}</td>
                          <td className="p-3 text-center">{tx.mainAccount || '—'}</td>
                          <td className="p-3 text-center">{tx.expenseCard || '—'}</td>
                          <td className="p-3 text-center">{tx.employeeName || '—'}</td>
                          <td className="p-3 text-right min-w-[220px] max-w-md whitespace-normal break-words leading-relaxed" title={tx.description}>
                            {tx.description || '—'}
                          </td>
                          <td className="p-3 text-center font-medium text-emerald-700">
                            {tx.debit > 0 ? formatAmount(tx.debit) : '0'}
                          </td>
                          <td className="p-3 text-center font-medium text-rose-700">
                            {tx.credit > 0 ? formatAmount(tx.credit) : '0'}
                          </td>
                          <td className="p-3 text-center font-bold text-gray-900">
                            {formatAmount(tx.balance)}
                          </td>
                          <td className="p-3 text-center">
                            {tx.attachment && tx.attachment !== 'عرض' ? (
                              <a
                                href={tx.attachment}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-teal-700 hover:underline font-medium"
                              >
                                عرض
                              </a>
                            ) : (
                              <span className="text-gray-400">—</span>
                            )}
                          </td>
                          {(accountingPermissions.canEdit || accountingPermissions.canDelete) && (
                            <td className="p-3 text-center">
                              <div className="flex justify-center items-center gap-2">
                                {accountingPermissions.canEdit && (
                                  <button
                                    type="button"
                                    onClick={() => openEditModal(tx)}
                                    title="تعديل"
                                    className="p-1.5 rounded hover:bg-teal-50 text-teal-700 transition-colors"
                                  >
                                    <PencilAltIcon className="w-4 h-4" />
                                  </button>
                                )}
                                {accountingPermissions.canDelete && (
                                  <button
                                    type="button"
                                    onClick={() => setDeleteTarget(tx)}
                                    title="حذف"
                                    className="p-1.5 rounded hover:bg-red-50 text-red-600 transition-colors"
                                  >
                                    <TrashIcon className="w-4 h-4" />
                                  </button>
                                )}
                              </div>
                            </td>
                          )}
                        </tr>
                      ))
                    )}
                  </tbody>
                  <tfoot>
                    <tr className="bg-gray-100 font-bold text-gray-900 border-t-2 border-gray-300">
                      <td colSpan={10} className="p-3 text-right">
                        الإجمالي للفترة المحددة
                      </td>
                      <td className="p-3 text-center text-emerald-800">
                        {formatAmount(summary.totalReceived)}
                      </td>
                      <td className="p-3 text-center text-rose-800">
                        {formatAmount(summary.totalExpenses)}
                      </td>
                      <td className="p-3 text-center text-teal-900">
                        {formatAmount(summary.totalRemaining)}
                      </td>
                      <td colSpan={accountingPermissions.canEdit || accountingPermissions.canDelete ? 2 : 1} className="p-3"></td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </section>
        </div>

        {/* Add / Edit Modal */}
        {isModalOpen && (
          <div
            className="fixed inset-0 bg-black bg-opacity-70 z-50 flex justify-center items-center p-4"
            onClick={handleCloseModal}
          >
            <div
              className="bg-white rounded-2xl shadow-xl p-6 md:p-8 w-full max-w-2xl max-h-[92vh] overflow-y-auto"
              dir="rtl"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="text-center text-xl font-bold mb-6 text-gray-800">
                {editingTx
                  ? formData.movementType === 'feed'
                    ? 'تعديل تغذية عهدة'
                    : 'تعديل مصروف'
                  : formData.movementType === 'feed'
                  ? 'تغذية عهدة جديدة'
                  : 'تسجيل مصروف جديد'}
              </h3>

              {!editingTx && formData.movementType === 'feed' && openFeedRequests.length > 0 && (
                <div className="mb-4 flex flex-col gap-1.5">
                  <label className="text-sm font-medium text-gray-700 text-right">
                    ربط بطلب تغذية مفتوح
                  </label>
                  <div className="relative w-full">
                    <select
                      value={selectedFeedRequestId}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSelectedFeedRequestId(val);
                        const reqObj = openFeedRequests.find((r) => String(r.id) === val);
                        if (reqObj) {
                          setFormData((prev) => ({
                            ...prev,
                            amount: String(reqObj.requestedAmount),
                            ...(reqObj.expenseCard ? { expenseCard: reqObj.expenseCard } : {}),
                            description:
                              reqObj.source === 'auto'
                                ? 'تغذية العهدة بسبب انخفاض الرصيد عن الحد الأدنى'
                                : `تغذية العهدة لتنفيذ ${reqObj.requestNumber}`,
                          }));
                        }
                      }}
                      className="w-full appearance-none bg-gray-50 border border-gray-300 rounded-lg pr-3 pl-9 h-[42px] text-sm text-right text-gray-800 font-sans"
                    >
                      <option value="">بدون تحديد طلب</option>
                      {openFeedRequests.map((r) => (
                        <option key={r.id} value={r.id}>
                          {`طلب رقم ${r.requestNumber} | المبلغ: ${r.requestedAmount.toFixed(2)} ر.س`}
                        </option>
                      ))}
                    </select>
                    <ChevronDownIcon className="w-4 h-4 pointer-events-none text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  </div>
                </div>
              )}

              <form onSubmit={handleFormSubmit} className="space-y-5">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Primary Field for Expense: نوع المصروف (Searchable & Dynamic from Daftra via react-select) */}
                  {formData.movementType === 'expense' && (
                    <div className="flex flex-col gap-1.5 md:col-span-2">
                      <div className="flex items-center justify-between">
                        <label className="text-sm font-medium text-gray-700 text-right">
                          نوع المصروف (من دفترة) <span className="text-red-500">*</span>
                        </label>
                        <div className="flex items-center gap-3">
                          {accountingPermissions.canManageExpenseTypes && (
                            <>
                              <button
                                type="button"
                                onClick={() => setShowManageExpenseTypesModal(true)}
                                className="text-xs text-teal-900 hover:underline font-semibold flex items-center gap-1 cursor-pointer"
                              >
                                <CogIcon className="w-3.5 h-3.5" />
                                <span>تعديل القائمة</span>
                              </button>
                              <span className="text-gray-300">|</span>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => fetchDaftraExpenseTypes(true)}
                            disabled={loadingExpenseTypes}
                            className="text-xs text-teal-800 hover:underline flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                          >
                            <RefreshIcon className={`w-3.5 h-3.5 ${loadingExpenseTypes ? 'animate-spin' : ''}`} />
                            <span>{loadingExpenseTypes ? 'جاري التحديث...' : 'تحديث من دفترة'}</span>
                          </button>
                        </div>
                      </div>

                      <Select
                        isRtl
                        isClearable
                        isSearchable
                        openMenuOnFocus
                        isLoading={loadingExpenseTypes && expenseTypes.length === 0}
                        options={expenseTypes.map((opt) => ({
                          value: opt.id,
                          label: `${opt.code ? `${opt.code} - ` : ''}${opt.name}`,
                          opt,
                        }))}
                        value={
                          formData.daftraAccountId
                            ? (() => {
                                const found = expenseTypes.find((o) => o.id === formData.daftraAccountId);
                                return found
                                  ? {
                                      value: found.id,
                                      label: `${found.code ? `${found.code} - ` : ''}${found.name}`,
                                      opt: found,
                                    }
                                  : null;
                              })()
                            : null
                        }
                        onChange={(selected: any) => {
                          if (selected && selected.value) {
                            handleExpenseTypeChange(selected.value);
                          } else {
                            handleExpenseTypeChange('');
                          }
                        }}
                        filterOption={(candidate: any, rawInput: string) => {
                          const normQuery = normalizeArabicText(rawInput || '');
                          if (!normQuery) return true;
                          const opt: DaftraExpenseType | undefined = candidate?.data?.opt;
                          if (!opt) return false;
                          const combined = normalizeArabicText(
                            `${opt.code || ''} ${opt.name || ''} ${opt.mainAccountName || ''}`
                          );
                          const tokens = normQuery.split(' ').filter(Boolean);
                          return tokens.every((t) => combined.includes(t));
                        }}
                        formatOptionLabel={(item: any, meta: { context: string }) => {
                          const opt: DaftraExpenseType = item.opt;
                          if (meta.context === 'value') {
                            return (
                              <div dir="rtl" className={`text-sm text-gray-800 font-medium ${Style['tajawal-regular']}`}>
                                {opt.code ? `${opt.code} - ` : ''}{opt.name}
                              </div>
                            );
                          }
                          return (
                            <div dir="rtl" className={`flex items-center justify-between gap-3 w-full ${Style['tajawal-regular']}`}>
                              <span className="font-medium text-gray-900 truncate">
                                {opt.code ? `${opt.code} - ` : ''}{opt.name}
                              </span>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {opt.mainAccountName && (
                                  <span
                                    className={`text-[11px] font-medium px-2 py-0.5 rounded border ${getMainAccountBadgeClass(
                                      opt.mainAccountCode,
                                      opt.mainAccountName
                                    )}`}
                                  >
                                    {opt.mainAccountName}
                                  </span>
                                )}
                                {opt.requiresContract && (
                                  <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200">
                                    يلزم عقد
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        }}
                        placeholder={
                          loadingExpenseTypes && expenseTypes.length === 0
                            ? 'جاري جلب أنواع المصروفات من دفترة...'
                            : 'ابحث بالاسم أو الكود أو الحساب الرئيسي...'
                        }
                        noOptionsMessage={() => 'لا توجد نتائج مطابقة للبحث'}
                        menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
                        styles={{
                          menuPortal: (base: any) => ({
                            ...base,
                            zIndex: 9999,
                            direction: 'rtl',
                            fontFamily: "'Tajawal', sans-serif",
                          }),
                          control: (base: any, state: any) => ({
                            ...base,
                            minHeight: '42px',
                            backgroundColor: '#f9fafb',
                            borderColor: formErrors.expenseType
                              ? '#ef4444'
                              : state.isFocused
                              ? '#115e59'
                              : '#d1d5db',
                            boxShadow: state.isFocused ? '0 0 0 1px #115e59' : 'none',
                            borderRadius: '0.5rem',
                            fontSize: '0.875rem',
                            fontFamily: 'inherit',
                          }),
                          option: (base: any, state: any) => ({
                            ...base,
                            backgroundColor: state.isFocused
                              ? '#ccfbf1'
                              : state.isSelected
                              ? '#f0fdfa'
                              : '#ffffff',
                            color: '#1f2937',
                            cursor: 'pointer',
                            textAlign: 'right',
                            fontSize: '0.875rem',
                            padding: '10px 12px',
                            borderBottom: '1px solid #f3f4f6',
                          }),
                          menuList: (base: any) => ({
                            ...base,
                            maxHeight: '240px',
                            paddingTop: 0,
                            paddingBottom: 0,
                          }),
                        }}
                      />

                      {formErrors.expenseType && (
                        <span className="text-red-500 text-xs">{formErrors.expenseType}</span>
                      )}
                    </div>
                  )}

                  {/* Contract Number (Searchable & validated against real contracts) */}
                  {formData.movementType === 'expense' && formData.requiresContract && (
                    <div className="flex flex-col gap-1.5 md:col-span-2">
                      <label className="text-sm font-medium text-gray-700 text-right">
                        رقم العقد (ابحث برقم العقد أو اسم العميل أو العاملة) <span className="text-red-500">*</span>
                      </label>
                      <Select
                        isRtl
                        isClearable
                        isSearchable
                        openMenuOnFocus
                        isLoading={loadingContracts}
                        filterOption={() => true}
                        onInputChange={handleContractInputChange}
                        options={contractOptions.map((c) => ({
                          value: c.contractNumber,
                          label: c.contractNumber,
                          contract: c,
                        }))}
                        value={
                          formData.contractNumber
                            ? (() => {
                                const found =
                                  contractOptions.find((c) => c.contractNumber === formData.contractNumber) ||
                                  selectedContractItem;
                                return found
                                  ? {
                                      value: found.contractNumber,
                                      label: found.contractNumber,
                                      contract: found,
                                    }
                                  : null;
                              })()
                            : null
                        }
                        onChange={(selected: any) => {
                          if (selected && selected.contract) {
                            setSelectedContractItem(selected.contract);
                            setFormData((prev) => ({
                              ...prev,
                              contractNumber: selected.contract.contractNumber,
                            }));
                            if (formErrors.contractNumber) {
                              setFormErrors((prev) => ({ ...prev, contractNumber: '' }));
                            }
                          } else {
                            setSelectedContractItem(null);
                            setFormData((prev) => ({ ...prev, contractNumber: '' }));
                          }
                        }}
                        formatOptionLabel={(item: any, meta: { context: string }) => {
                          const c: ContractSearchItem = item.contract;
                          if (meta.context === 'value') {
                            return (
                              <div dir="rtl" className={`flex items-center gap-2 text-sm text-gray-800 ${Style['tajawal-regular']}`}>
                                <span className="font-semibold text-teal-800">{c.contractNumber}</span>
                                {c.clientName && <span className="text-gray-600">— {c.clientName}</span>}
                                {c.workerName && c.workerName !== 'غير محدد' && (
                                  <span className="text-gray-500 text-xs">({c.workerName})</span>
                                )}
                              </div>
                            );
                          }
                          return (
                            <div dir="rtl" className={`flex items-center justify-between gap-3 w-full ${Style['tajawal-regular']}`}>
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="font-bold text-teal-800 shrink-0">{c.contractNumber}</span>
                                <span className="text-gray-800 font-medium truncate">{c.clientName}</span>
                              </div>
                              <span className="text-xs px-2 py-0.5 rounded bg-gray-100 text-gray-700 shrink-0">
                                العاملة: {c.workerName}
                              </span>
                            </div>
                          );
                        }}
                        placeholder="ابحث برقم العقد أو اسم العميل أو اسم العاملة..."
                        noOptionsMessage={() => 'لا يوجد عقد مطابق — تأكد من رقم العقد أو الاسم'}
                        menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
                        styles={{
                          menuPortal: (base: any) => ({
                            ...base,
                            zIndex: 9999,
                            direction: 'rtl',
                            fontFamily: "'Tajawal', sans-serif",
                          }),
                          control: (base: any, state: any) => ({
                            ...base,
                            minHeight: '42px',
                            backgroundColor: '#f9fafb',
                            borderColor: formErrors.contractNumber
                              ? '#ef4444'
                              : state.isFocused
                              ? '#115e59'
                              : '#d1d5db',
                            boxShadow: state.isFocused ? '0 0 0 1px #115e59' : 'none',
                            borderRadius: '0.5rem',
                            fontSize: '0.875rem',
                            fontFamily: 'inherit',
                          }),
                          option: (base: any, state: any) => ({
                            ...base,
                            backgroundColor: state.isFocused
                              ? '#ccfbf1'
                              : state.isSelected
                              ? '#f0fdfa'
                              : '#ffffff',
                            color: '#1f2937',
                            cursor: 'pointer',
                            textAlign: 'right',
                            fontSize: '0.875rem',
                            padding: '10px 12px',
                            borderBottom: '1px solid #f3f4f6',
                          }),
                          menuList: (base: any) => ({
                            ...base,
                            maxHeight: '240px',
                            paddingTop: 0,
                            paddingBottom: 0,
                          }),
                        }}
                      />
                      {formErrors.contractNumber && (
                        <span className="text-red-500 text-xs">{formErrors.contractNumber}</span>
                      )}
                    </div>
                  )}

                  {/* Operation Amount (مبلغ العملية) */}
                  <div className="flex flex-col gap-1.5">
                    <label className="text-sm font-medium text-gray-700 text-right">
                      مبلغ العملية <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      dir="ltr"
                      lang="en"
                      placeholder="0.00"
                      value={formData.amount}
                      onChange={(e) => {
                        const raw = e.target.value
                          .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
                          .replace(/[^0-9.]/g, '');
                        const parts = raw.split('.');
                        const cleaned =
                          parts.length > 2 ? `${parts[0]}.${parts.slice(1).join('')}` : raw;
                        setFormData((prev) => ({ ...prev, amount: cleaned }));
                        if (formErrors.amount) setFormErrors((prev) => ({ ...prev, amount: '' }));
                      }}
                      style={{ fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif' }}
                      className={`w-full bg-gray-50 border rounded-lg px-3 h-[42px] text-sm text-right ${
                        formErrors.amount ? 'border-red-500' : 'border-gray-300'
                      }`}
                    />
                    {formErrors.amount && (
                      <span className="text-red-500 text-xs">{formErrors.amount}</span>
                    )}
                  </div>

                  {/* Date */}
                  <div className="flex flex-col gap-1.5">
                    <label className="text-sm font-medium text-gray-700 text-right">
                      التاريخ <span className="text-red-500">*</span>
                    </label>
                    <EnglishDateInput
                      value={formData.transactionDate}
                      hasError={Boolean(formErrors.transactionDate)}
                      onChange={(val) => {
                        setFormData((prev) => ({ ...prev, transactionDate: val }));
                        if (formErrors.transactionDate) {
                          setFormErrors((prev) => ({ ...prev, transactionDate: '' }));
                        }
                      }}
                    />
                    {formErrors.transactionDate && (
                      <span className="text-red-500 text-xs">{formErrors.transactionDate}</span>
                    )}
                  </div>

                  {/* Main Account (auto-filled from Daftra expense type) */}
                  {/* Main Account (for Expense) OR Credit Account (for Feed) */}
                  <div className="flex flex-col gap-1.5">
                    <label className="text-sm font-medium text-gray-700 text-right">
                      {formData.movementType === 'feed'
                        ? 'حساب الدائن (مصدر التغذية)'
                        : 'الحساب الرئيسي (تلقائي من دفترة)'}
                    </label>
                    {formData.movementType === 'feed' ? (
                      <Select
                        instanceId="feed-credit-account-select"
                        isClearable
                        isSearchable
                        isLoading={loadingDaftraAccounts}
                        options={daftraAccounts.map((a) => ({
                          value: a.id,
                          label: a.label,
                          account: a,
                        }))}
                        value={
                          formData.daftraAccountId
                            ? (() => {
                                const found = daftraAccounts.find(
                                  (a) => a.id === String(formData.daftraAccountId)
                                );
                                return found
                                  ? { value: found.id, label: found.label, account: found }
                                  : {
                                      value: String(formData.daftraAccountId),
                                      label: formData.mainAccount || String(formData.daftraAccountId),
                                    };
                              })()
                            : formData.mainAccount
                            ? { value: '', label: formData.mainAccount }
                            : null
                        }
                        onChange={(selected: any) => {
                          if (!selected) {
                            setFormData((prev) => ({
                              ...prev,
                              daftraAccountId: '',
                              mainAccount: '',
                            }));
                            return;
                          }
                          setFormData((prev) => ({
                            ...prev,
                            daftraAccountId: String(selected.value || ''),
                            mainAccount: String(selected.label || ''),
                          }));
                        }}
                        placeholder="ابحث باسم الحساب أو الكود..."
                        noOptionsMessage={() => 'لا توجد حسابات مطابقة'}
                        menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
                        styles={{
                          menuPortal: (base: any) => ({
                            ...base,
                            zIndex: 9999,
                            direction: 'rtl',
                            fontFamily: "'Tajawal', sans-serif",
                          }),
                          control: (base: any, state: any) => ({
                            ...base,
                            minHeight: '42px',
                            backgroundColor: '#f9fafb',
                            borderColor: state.isFocused ? '#0f766e' : '#d1d5db',
                            borderRadius: '0.5rem',
                            boxShadow: 'none',
                            fontSize: '0.875rem',
                            direction: 'rtl',
                            textAlign: 'right',
                            '&:hover': { borderColor: '#9ca3af' },
                          }),
                          option: (base: any, state: any) => ({
                            ...base,
                            textAlign: 'right',
                            fontSize: '0.875rem',
                            backgroundColor: state.isSelected
                              ? '#115e59'
                              : state.isFocused
                              ? '#f0fdfa'
                              : '#ffffff',
                            color: state.isSelected ? '#ffffff' : '#1f2937',
                            cursor: 'pointer',
                          }),
                        }}
                      />
                    ) : (
                      <input
                        type="text"
                        placeholder="يتحدد تلقائياً عند اختيار نوع المصروف"
                        value={formData.mainAccount}
                        readOnly={Boolean(formData.daftraAccountId)}
                        onChange={(e) =>
                          setFormData((prev) => ({ ...prev, mainAccount: e.target.value }))
                        }
                        className={`w-full border border-gray-300 rounded-lg px-3 h-[42px] text-sm text-right ${
                          formData.daftraAccountId
                            ? 'bg-gray-100 text-gray-700 font-medium cursor-not-allowed'
                            : 'bg-gray-50 text-gray-800'
                        }`}
                      />
                    )}
                  </div>

                  {/* Expense Card (بطاقة المصروفات) */}
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-sm font-medium text-gray-700 text-right">
                        {formData.movementType === 'feed'
                          ? 'بطاقة المصروفات المحول إليها'
                          : 'بطاقة المصروفات المستخدمة'}{' '}
                        <span className="text-red-500">*</span>
                      </label>
                      {accountingPermissions.canManageCards && (
                        <button
                          type="button"
                          onClick={() => {
                            setCardError('');
                            setIsCardsModalOpen(true);
                          }}
                          className="text-xs text-teal-800 hover:underline font-medium"
                        >
                          + إدارة البطاقات
                        </button>
                      )}
                    </div>
                    <div className="relative w-full">
                      <select
                        value={formData.expenseCard}
                        onChange={(e) => {
                          setFormData((prev) => ({ ...prev, expenseCard: e.target.value }));
                          if (formErrors.expenseCard) {
                            setFormErrors((prev) => ({ ...prev, expenseCard: '' }));
                          }
                        }}
                        className={`w-full appearance-none bg-gray-50 border rounded-lg pr-3 pl-9 h-[42px] text-sm text-right ${
                          formErrors.expenseCard ? 'border-red-500' : 'border-gray-300'
                        }`}
                      >
                        <option value="">
                          {expenseCards.length === 0 ? 'لا توجد بطاقات — أضف بطاقة من إدارة البطاقات' : 'اختر بطاقة المصروفات'}
                        </option>
                        {expenseCards.map((card) => {
                          const label = card.displayName || card.name;
                          return (
                            <option key={card.id} value={label}>
                              {label}
                            </option>
                          );
                        })}
                        {formData.expenseCard &&
                          !expenseCards.some(
                            (c) => (c.displayName || c.name) === formData.expenseCard || c.name === formData.expenseCard
                          ) && (
                            <option value={formData.expenseCard}>{formData.expenseCard}</option>
                          )}
                      </select>
                      <ChevronDownIcon className="w-4 h-4 pointer-events-none text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    </div>
                    {formErrors.expenseCard && (
                      <span className="text-red-500 text-xs">{formErrors.expenseCard}</span>
                    )}
                  </div>

                  {/* Employee (auto-filled & locked for both expenses and feeds) */}
                  <div className="flex flex-col gap-1.5">
                    <label className="text-sm font-medium text-gray-700 text-right">
                      {formData.movementType === 'expense'
                        ? 'الموظف المسجّل للمصروف'
                        : 'الموظف القائم بالتغذية'}
                    </label>
                    <input
                      type="text"
                      readOnly
                      value={
                        editingTx
                          ? editingTx.employeeName && editingTx.employeeName !== 'غير محدد'
                            ? editingTx.employeeName
                            : userName || 'غير محدد'
                          : userName || 'المستخدم الحالي'
                      }
                      className="w-full bg-gray-100 border border-gray-300 rounded-lg px-3 h-[42px] text-sm text-right text-gray-700 font-medium cursor-not-allowed"
                    />
                  </div>

                  {/* Attachments (next to Employee) */}
                  <div className="flex flex-col gap-1.5">
                    <label className="text-sm font-medium text-gray-700 text-right">
                      المرفقات {formData.movementType === 'feed' && <span className="text-red-500">*</span>}
                    </label>
                    <div
                      className={`w-full border ${
                        formErrors.attachment ? 'border-red-500' : 'border-gray-300'
                      } rounded-lg px-3 h-[42px] flex justify-between items-center bg-gray-50 gap-2`}
                    >
                      <span className="text-gray-600 text-xs truncate">
                        {isUploadingFile ? (
                          'جاري رفع الملف...'
                        ) : fileUploaded ? (
                          <span className="text-teal-800 font-medium">
                            {uploadedFileName || 'تم إرفاق الملف'}{' '}
                            {formData.attachment && (
                              <a
                                href={formData.attachment}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="underline mr-1"
                              >
                                (فتح)
                              </a>
                            )}
                          </span>
                        ) : (
                          'إرفاق إيصال (PDF, PNG, JPG)'
                        )}
                      </span>
                      <input
                        type="file"
                        ref={fileInputRef}
                        className="hidden"
                        onChange={handleFileChange}
                        accept="application/pdf,image/jpeg,image/png"
                      />
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={isUploadingFile || isSubmitting}
                        className="px-3 py-1 rounded-md text-xs bg-teal-800 text-white hover:bg-teal-700 disabled:opacity-50 shrink-0"
                      >
                        اختيار ملف
                      </button>
                    </div>
                    {formErrors.attachment && (
                      <span className="text-red-500 text-xs">{formErrors.attachment}</span>
                    )}
                    {!formErrors.attachment && formData.movementType === 'expense' && !formData.attachment && (
                      <span className="text-amber-700 text-xs">
لم تقم بارفاق مرفق.                       
                      </span>
                    )}
                  </div>

                  {/* Description (wide textarea) */}
                  <div className="flex flex-col gap-1.5 md:col-span-2">
                    <label className="text-sm font-medium text-gray-700 text-right">البيان</label>
                    <textarea
                      rows={3}
                      placeholder="ادخل تفاصيل البيان..."
                      value={formData.description}
                      onChange={(e) =>
                        setFormData((prev) => ({ ...prev, description: e.target.value }))
                      }
                      className="w-full bg-gray-50 border border-gray-300 rounded-lg px-3 py-2.5 text-sm text-right resize-y min-h-[84px]"
                    />
                  </div>
                </div>

                <div className="flex justify-center gap-3 pt-4 border-t border-gray-100">
                  <button
                    type="button"
                    onClick={handleCloseModal}
                    disabled={isSubmitting}
                    className="bg-white text-gray-700 border border-gray-300 rounded-lg px-6 py-2 text-sm hover:bg-gray-50"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting || isUploadingFile}
                    className={`text-white rounded-lg px-8 py-2 text-sm font-medium disabled:opacity-50 ${
                      formData.movementType === 'feed'
                        ? 'bg-emerald-700 hover:bg-emerald-600'
                        : 'bg-teal-800 hover:bg-teal-700'
                    }`}
                  >
                    {isSubmitting
                      ? 'جاري الحفظ...'
                      : editingTx
                      ? 'حفظ التعديلات'
                      : formData.movementType === 'feed'
                      ? 'حفظ التغذية'
                      : 'حفظ المصروف'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Delete Confirmation Modal */}
        {deleteTarget && (
          <div
            className="fixed inset-0 bg-black bg-opacity-70 z-50 flex justify-center items-center p-4"
            onClick={() => !isDeleting && setDeleteTarget(null)}
          >
            <div
              className="bg-white rounded-2xl shadow-xl p-6 w-full max-w-md"
              dir="rtl"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="text-lg font-bold text-gray-800 mb-2">تأكيد الحذف</h3>
              <p className="text-sm text-gray-600 mb-6">
                هل أنت متأكد من حذف هذه العملية ({deleteTarget.expenseType || deleteTarget.description || deleteTarget.date})؟
              </p>
              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                  disabled={isDeleting}
                  className="px-4 py-2 rounded-lg border border-gray-300 text-sm text-gray-700 hover:bg-gray-50"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  disabled={isDeleting}
                  className="px-4 py-2 rounded-lg bg-red-600 text-white text-sm hover:bg-red-700 disabled:opacity-50"
                >
                  {isDeleting ? 'جاري الحذف...' : 'حذف'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Manage Expense Cards Modal */}
        {isCardsModalOpen && (
          <div
            className="fixed inset-0 bg-black bg-opacity-70 z-[60] flex justify-center items-center p-4"
            onClick={() => !cardActionLoading && setIsCardsModalOpen(false)}
          >
            <div
              className="bg-white rounded-2xl shadow-xl p-6 w-full max-w-lg max-h-[85vh] flex flex-col"
              dir="rtl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-4 pb-3 border-b border-gray-100">
                <h3 className="text-lg font-bold text-gray-800">إدارة بطاقات المصروفات</h3>
                <button
                  type="button"
                  onClick={() => setIsCardsModalOpen(false)}
                  className="text-gray-400 hover:text-gray-600 text-lg px-1"
                >
                  ✕
                </button>
              </div>

              <form onSubmit={handleAddCard} className="space-y-2.5 mb-4 bg-gray-50 p-3 rounded-xl border border-gray-200">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="اسم البطاقة (مثال: بطاقة البنك الأهلي)"
                    value={newCardName}
                    onChange={(e) => {
                      setNewCardName(e.target.value);
                      if (cardError) setCardError('');
                    }}
                    className="w-full bg-white border border-gray-300 rounded-lg px-3 h-[40px] text-sm text-right"
                  />
                  <div className="relative">
                    <input
                      type="text"
                      inputMode="numeric"
                      dir="ltr"
                      maxLength={16}
                      placeholder="رقم البطاقة (16 رقم)"
                      value={newCardNumber}
                      onChange={(e) => {
                        setNewCardNumber(e.target.value.replace(/\D/g, '').slice(0, 16));
                        if (cardError) setCardError('');
                      }}
                      className="w-full bg-white border border-gray-300 rounded-lg px-3 pl-12 h-[40px] text-sm font-mono text-left"
                    />
                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] font-mono text-gray-400">
                      {newCardNumber.length}/16
                    </span>
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={cardActionLoading}
                  className="w-full bg-teal-800 text-white rounded-lg px-4 h-[38px] text-sm font-medium hover:bg-teal-700 disabled:opacity-50"
                >
                  إضافة البطاقة
                </button>
              </form>

              {cardError && (
                <div className="mb-3 px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs">
                  {cardError}
                </div>
              )}

              <div className="flex-1 overflow-y-auto divide-y divide-gray-100 border border-gray-200 rounded-xl">
                {expenseCards.length === 0 ? (
                  <div className="p-6 text-center text-sm text-gray-500">
                    لا توجد بطاقات مسجلة بعد. أضف أول بطاقة من الحقل أعلاه.
                  </div>
                ) : (
                  expenseCards.map((card) => (
                    <div key={card.id} className="p-3 flex items-center justify-between gap-2 hover:bg-gray-50">
                      {editingCardId === card.id ? (
                        <div className="flex flex-col gap-2 flex-1">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              type="text"
                              placeholder="اسم البطاقة"
                              value={editingCardName}
                              onChange={(e) => setEditingCardName(e.target.value)}
                              className="w-full bg-white border border-teal-600 rounded-lg px-2.5 h-[36px] text-sm text-right"
                              autoFocus
                            />
                            <input
                              type="text"
                              inputMode="numeric"
                              dir="ltr"
                              maxLength={16}
                              placeholder="رقم البطاقة (16 رقم)"
                              value={editingCardNumber}
                              onChange={(e) => setEditingCardNumber(e.target.value.replace(/\D/g, '').slice(0, 16))}
                              className="w-full bg-white border border-teal-600 rounded-lg px-2.5 h-[36px] text-sm font-mono text-left"
                            />
                          </div>
                          <div className="flex items-center gap-2 justify-end">
                            <button
                              type="button"
                              disabled={cardActionLoading}
                              onClick={() => handleUpdateCard(card.id, card.displayName || card.name)}
                              className="px-3 h-[34px] rounded-lg bg-teal-800 text-white text-xs hover:bg-teal-700 disabled:opacity-50"
                            >
                              حفظ
                            </button>
                            <button
                              type="button"
                              disabled={cardActionLoading}
                              onClick={() => {
                                setEditingCardId(null);
                                setEditingCardName('');
                                setEditingCardNumber('');
                              }}
                              className="px-3 h-[34px] rounded-lg border border-gray-300 text-gray-600 text-xs hover:bg-gray-100"
                            >
                              إلغاء
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center gap-2 min-w-0">
                            <button
                              type="button"
                              disabled={cardActionLoading}
                              onClick={() => handleSetDefaultCard(card)}
                              title={card.isDefault ? 'البطاقة الافتراضية الحالية' : 'تعيين كبطاقة افتراضية'}
                              className="p-1 rounded hover:bg-amber-50 transition-colors shrink-0"
                            >
                              {card.isDefault ? (
                                <SolidStarIcon className="w-5 h-5 text-amber-500" />
                              ) : (
                                <StarIcon className="w-5 h-5 text-gray-400 hover:text-amber-500" />
                              )}
                            </button>
                            <div className="min-w-0">
                              <div className="text-sm font-medium text-gray-800 truncate">{card.name}</div>
                              {card.last4 ? (
                                <div className="text-xs font-mono text-gray-500" dir="ltr">
                                  **** {card.last4}
                                </div>
                              ) : (
                                <div className="text-[11px] text-amber-600">يرجى إضافة رقم البطاقة (16 رقم)</div>
                              )}
                            </div>
                            {card.isDefault && (
                              <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-medium shrink-0">
                                افتراضية
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={cardActionLoading}
                              onClick={() => {
                                setEditingCardId(card.id);
                                setEditingCardName(card.name);
                                setEditingCardNumber(card.cardNumber || '');
                                setCardError('');
                              }}
                              title="تعديل"
                              className="p-1.5 rounded hover:bg-teal-50 text-teal-700"
                            >
                              <PencilAltIcon className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              disabled={cardActionLoading}
                              onClick={() => handleDeleteCard(card)}
                              title="حذف"
                              className="p-1.5 rounded hover:bg-red-50 text-red-600"
                            >
                              <TrashIcon className="w-4 h-4" />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {accountingPermissions.canManageExpenseTypes && (
          <ManageExpenseTypesModal
            isOpen={showManageExpenseTypesModal}
            onClose={() => setShowManageExpenseTypesModal(false)}
            onSaved={(updatedList) => {
              setExpenseTypes(updatedList);
              // إذا كان الحساب المختار حالياً قد تغيّر شرط إلزامية العقد فيه نحدّثه فوراً
              if (formData.daftraAccountId) {
                const stillThere = updatedList.find((o) => o.id === formData.daftraAccountId);
                if (!stillThere) {
                  handleExpenseTypeChange('');
                }
              }
              setModalMessage('تم حفظ إعدادات قائمة أنواع المصروفات بنجاح');
              setShowSuccessModal(true);
            }}
          />
        )}

        <AlertModal
          isOpen={showSuccessModal}
          onClose={() => setShowSuccessModal(false)}
          type="success"
          title="تم بنجاح"
          message={modalMessage}
        />

        <AlertModal
          isOpen={showErrorModal}
          onClose={() => setShowErrorModal(false)}
          type="error"
          title="تنبيه"
          message={modalMessage}
        />
      </div>
    </Layout>
  );
}
