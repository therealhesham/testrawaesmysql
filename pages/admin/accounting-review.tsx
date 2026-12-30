import Head from 'next/head';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useRouter } from 'next/router';
import { useUrlPage } from 'lib/useUrlPagination';
import axios from 'axios';
import Layout from 'example/containers/Layout';
import Select from 'react-select';
import { jwtDecode } from 'jwt-decode';
import {
  ChevronRight,
  ChevronLeft,
  ChevronsRight,
  ChevronsLeft,
  ChevronDown,
} from 'lucide-react';

export default function AccountingReviewPage() {
  const router = useRouter();
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [orders, setOrders] = useState<any[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [expenses, setExpenses] = useState<any[]>([]);
  const [loadingExpenses, setLoadingExpenses] = useState(true);
  const [activeTab, setActiveTab] = useState<'pending' | 'posted'>('pending');
  const [subTab, setSubTab] = useState<'contracts' | 'expenses' | 'feeds' | 'foreign_offices'>('contracts');
  const [feeds, setFeeds] = useState<any[]>([]);
  const [installmentPayments, setInstallmentPayments] = useState<any[]>([]);
  const [foreignOfficeFees, setForeignOfficeFees] = useState<any[]>([]);
  const [loadingForeignOfficeFees, setLoadingForeignOfficeFees] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const { page: currentPage, setPage: setCurrentPage, isUrlReady } = useUrlPage(1);
  const skipFirstPageResetRef = useRef(true);
  const [pageSize, setPageSize] = useState(15);
  const [currentUserId, setCurrentUserId] = useState<number | null>(null);
  const [currentUserName, setCurrentUserName] = useState<string>('');
  
  // Modern Toast State
  const [toast, setToast] = useState<{
    show: boolean;
    message: string;
    type: 'success' | 'error' | 'warning' | 'info';
  }>({
    show: false,
    message: '',
    type: 'success'
  });
  const toastTimeoutRef = useRef<any>(null);

  const showToast = (message: string, type: 'success' | 'error' | 'warning' | 'info' = 'success', duration = 4500) => {
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    setToast({ show: true, message, type });
    toastTimeoutRef.current = setTimeout(() => {
      setToast(prev => ({ ...prev, show: false }));
    }, duration);
  };
  
  // Cost Centers and Accounts with Instant Local Storage Cache
  const [costCenters, setCostCenters] = useState<any[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const cached = localStorage.getItem('daftra_cost_centers_cache');
        return cached ? JSON.parse(cached) : [];
      } catch (e) {
        return [];
      }
    }
    return [];
  });

  const [accounts, setAccounts] = useState<any[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const cached = localStorage.getItem('daftra_accounts_cache');
        return cached ? JSON.parse(cached) : [];
      } catch (e) {
        return [];
      }
    }
    return [];
  });
  const [fetchingDaftraData, setFetchingDaftraData] = useState(false);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [submittingJournal, setSubmittingJournal] = useState(false);
  const [submittingSecondJournal, setSubmittingSecondJournal] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<any>(null);
  const [orderGenderFilter, setOrderGenderFilter] = useState<'all' | 'female' | 'male'>('all');
  const [showGenderFilterMenu, setShowGenderFilterMenu] = useState(false);
  const [manualJournalStage, setManualJournalStage] = useState<'primary' | 'secondary' | 'third' | 'fourth'>('primary');
  const [maleModalStep, setMaleModalStep] = useState<1 | 2>(1);
  const [installmentModalStep, setInstallmentModalStep] = useState<1 | 2 | 3 | 4>(1);
  const [submittingInstallmentStep, setSubmittingInstallmentStep] = useState(false);
  const [installmentEntries, setInstallmentEntries] = useState<Array<{
    stage: 'primary' | 'secondary' | 'third' | 'fourth';
    step: 1 | 2 | 3 | 4;
    title: string;
    date: string;
    notes: string;
    attachmentUrls: string[];
    attachmentLabels: string[];
    lines: any[];
  }>>([]);
  const [previewFileUrl, setPreviewFileUrl] = useState<string | null>(null);
  const [previewFileName, setPreviewFileName] = useState<string>('');
  
  // Create Cost Center Modal State
  const [isCcModalOpen, setIsCcModalOpen] = useState(false);
  const [creatingCc, setCreatingCc] = useState(false);
  const [ccFormData, setCcFormData] = useState({
    name: '',
    code: '',
    parentId: '',
    isPrimary: false,
  });

  // Create Account Modal State
  const [isAccModalOpen, setIsAccModalOpen] = useState(false);
  const [creatingAcc, setCreatingAcc] = useState(false);
  const [accFormData, setAccFormData] = useState({
    name: '',
    code: '',
    parentId: '',
  });

  // Mark Manually Posted Modal State
  const [isManualModalOpen, setIsManualModalOpen] = useState(false);
  const [submittingManual, setSubmittingManual] = useState(false);
  const [manualTargetOrder, setManualTargetOrder] = useState<any>(null);
  const [manualJournalNumber, setManualJournalNumber] = useState('');
  const [manualNotes, setManualNotes] = useState('');

  const [journalEntry, setJournalEntry] = useState({
    date: new Date().toISOString().split('T')[0],
    notes: '',
    currency: 'SAR ريال سعودي',
    clientDebit: 0,
    revenueCredit: 0,
    taxCredit: 0,
    lines: [] as any[]
  });

  const [secondJournalEntry, setSecondJournalEntry] = useState({
    date: new Date().toISOString().split('T')[0],
    notes: '',
    currency: 'SAR ريال سعودي',
    lines: [] as any[]
  });

  const accountOptions = accounts
    .filter(acc => !acc.is_category && !acc.JournalAccount?.is_category)
    .map(acc => {
      const a = acc.JournalAccount || acc;
      return { value: a.id, label: `${a.name}${a.code ? ` - ${a.code}` : ''}` };
    });

  const parentAccountOptions = accounts
    .filter(acc => {
      const a = acc.JournalAccount || acc;
      const name = (a.name || '').trim();
      if (a.is_category || a.is_parent) return true;
      // Filter out sub-accounts with 5+ digit contract numbers
      if (/\d{5,}/.test(name)) return false;
      return true;
    })
    .map(acc => {
      const a = acc.JournalAccount || acc;
      return { value: a.id, label: `${a.name}${a.code ? ` - ${a.code}` : ''}` };
    });

  const costCenterOptions = costCenters.map(cc => {
    const c = cc.CostCenter || cc;
    return { value: c.id, label: c.name };
  });

  const parentCostCenterOptions = costCenters
    .filter(cc => {
      const c = cc.CostCenter || cc;
      const name = (c.name || '').trim();
      if (!name) return false;

      // 1. Exclude any item that contains a 5+ digit contract number (definitely a contract sub-center)
      if (/\d{5,}/.test(name)) {
        return false;
      }

      // 2. Check if parent_id or cost_center_id is set (> 0), which means it's a sub-center
      const parentId = c.cost_center_id || c.parent_id;
      if (parentId && Number(parentId) > 0) {
        return false;
      }

      // 3. If explicit is_primary is provided and is 0/false, exclude it
      if (c.is_primary !== undefined && c.is_primary !== null && c.is_primary !== '') {
        const isPrim = c.is_primary == 1 || c.is_primary === '1' || c.is_primary === true;
        if (!isPrim) return false;
      }

      return true;
    })
    .map(cc => {
      const c = cc.CostCenter || cc;
      return { value: c.id, label: c.name };
    });

  useEffect(() => {
    const checkAuthAndInit = async () => {
      try {
        const token = localStorage.getItem('token');
        const headers: any = {};
        if (token) {
          headers['Authorization'] = `Bearer ${token}`;
        }
        const res = await fetch('/api/auth/me', { headers });
        if (res.ok) {
          const data = await res.json();
          const permissions = data.user?.permissions || {};
          const isOwner = String(data.user?.role || '').toLowerCase() === 'owner' || String(data.user?.role || '') === 'مالك';
          const canView = isOwner || !!permissions?.['إدارة المحاسبة']?.['عرض صفحة المراجعة'] || !!permissions?.['إدارة المحاسبة']?.['عرض صفحة المراجعة '];

          if (!canView) {
            router.push('/admin/home');
            return;
          }

          setIsAuthorized(true);
          if (data.user?.id) setCurrentUserId(Number(data.user.id));
          if (data.user?.username) setCurrentUserName(data.user.username);

          fetchOrders();
          fetchExpenses();
          fetchInstallmentPayments();
          fetchForeignOfficeFees();
          fetchDaftraData();
        } else {
          router.push('/admin/login');
        }
      } catch (err) {
        console.error('Auth error:', err);
        router.push('/admin/login');
      } finally {
        setCheckingAuth(false);
      }
    };

    checkAuthAndInit();
  }, [router]);

  // Support direct link from email with ?orderId= or ?search=
  useEffect(() => {
    if (!router.isReady) return;
    const target = router.query.orderId || router.query.search;
    if (target) {
      setSearchTerm(String(target).trim());
    }
  }, [router.isReady, router.query]);

  const fetchOrders = async () => {
    try {
      const res = await axios.get('/api/admin/orders-for-accounting');
      setOrders(res.data);
    } catch (err) {
      console.error('Error fetching orders:', err);
    } finally {
      setLoadingOrders(false);
    }
  };

  const fetchInstallmentPayments = async () => {
    try {
      const res = await axios.get('/api/admin/installment-payments-for-accounting');
      setInstallmentPayments(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      console.error('Error fetching installment payments:', err);
    }
  };

  const fetchForeignOfficeFees = async () => {
    setLoadingForeignOfficeFees(true);
    try {
      const res = await axios.get('/api/admin/foreign-office-fees-for-accounting');
      setForeignOfficeFees(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      console.error('Error fetching foreign office fees:', err);
    } finally {
      setLoadingForeignOfficeFees(false);
    }
  };

  const fetchExpenses = async () => {
    setLoadingExpenses(true);
    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const [expRes, delRes, feedsRes] = await Promise.all([
        axios.get('/api/admin/expenses-for-accounting', { headers }),
        axios.get('/api/admin/deleted-posted-expenses', { headers }).catch(() => ({ data: [] })),
        axios.get('/api/admin/feeds-for-accounting', { headers }).catch(() => ({ data: [] })),
      ]);
      setExpenses(expRes.data || []);
      setDeletedPostedExpenses(Array.isArray(delRes.data) ? delRes.data : []);
      setFeeds(Array.isArray(feedsRes.data) ? feedsRes.data : []);
    } catch (err) {
      console.error('Error fetching expenses:', err);
    } finally {
      setLoadingExpenses(false);
    }
  };

  const handleResolveDeletedExpense = async (
    id: number,
    action: 'delete_from_daftra' | 'keep'
  ) => {
    setResolvingDeletedId(id);
    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await axios.post(
        '/api/admin/deleted-posted-expenses',
        { id, action },
        { headers }
      );
      showToast(res.data?.message || 'تم تنفيذ الإجراء بنجاح', 'success');
      setDeletedPostedExpenses((prev) => prev.filter((item) => item.id !== id));
    } catch (err: any) {
      showToast(
        err.response?.data?.error || 'حدث خطأ أثناء معالجة القيد المحذوف',
        'error'
      );
    } finally {
      setResolvingDeletedId(null);
    }
  };

  const fetchDaftraData = async (force = false) => {
    setFetchingDaftraData(true);
    try {
      const [ccRes, accRes] = await Promise.all([
        axios.post('/api/daftra/cost-centers', { forceRefresh: force }),
        axios.post('/api/daftra/accounts', { forceRefresh: force })
      ]);
      
      if (ccRes.data && ccRes.data.data) {
        setCostCenters(ccRes.data.data);
        try {
          localStorage.setItem('daftra_cost_centers_cache', JSON.stringify(ccRes.data.data));
        } catch (e) {}
      }
      if (accRes.data && accRes.data.data) {
        setAccounts(accRes.data.data);
        try {
          localStorage.setItem('daftra_accounts_cache', JSON.stringify(accRes.data.data));
        } catch (e) {}
      }
    } catch (err) {
      console.error('Error fetching Daftra data:', err);
    } finally {
      setFetchingDaftraData(false);
    }
  };

  const findOfficeCostCenter = (officeName: string, centers: any[], isMale = false) => {
    if (!officeName || !centers || centers.length === 0) return '';
    const lower = officeName.toLowerCase();
    let keyword = '';
    if (lower.includes('rpr') || lower.includes('فلبين')) keyword = 'rpr';
    else if (lower.includes('fidel') || lower.includes('فيدل')) keyword = 'فيدل';
    else if (lower.includes('makka') || lower.includes('مكة') || lower.includes('مكه')) keyword = 'مكة';
    else if (lower.includes('el barq') || lower.includes('el-barq') || lower.includes('البرق') || lower.includes('barq')) keyword = 'البرق';
    else if (lower.includes('fursah') || lower.includes('فرصة') || lower.includes('فرصه')) keyword = 'فرصه';
    else if (lower.includes('ham') || lower.includes('حام') || lower.includes('هام') || lower.includes('shandhany') || lower.includes('shandhani') || lower.includes('شاندهاي') || lower.includes('شاندهاني') || lower.includes('بنجلاديش') || lower.includes('بنجلادش')) keyword = 'حام';
    else if (lower.includes('ranala') || lower.includes('رانال') || lower.includes('رنال')) keyword = 'رنال';
    else if (lower.includes('top high') || lower.includes('توب هاي') || lower.includes('tophigh')) keyword = 'توب هاي';
    else if (lower.includes('strepa') || lower.includes('ستريبيا') || lower.includes('ستريبا')) keyword = 'ستريبا';
    else if (lower.includes('kora') || lower.includes('كورا')) keyword = 'كورا';
    else if (lower.includes('jidar') || lower.includes('جدار')) keyword = 'جدار';
    else if (lower.includes('injaz') || lower.includes('إنجاز') || lower.includes('انجاز')) keyword = 'انجاز';
    else if (lower.includes('minkara') || lower.includes('منكارا')) keyword = 'منكارا';
    else if (lower.includes('riasat') || lower.includes('رياسات')) keyword = 'رياسات';
    else if (lower.includes('bright') || lower.includes('برايت')) keyword = 'برايت';
    else if (lower.includes('adel') || lower.includes('عادل')) keyword = 'عادل';
    else if (lower.includes('best migrant') || lower.includes('بيست')) keyword = 'بيست';
    else if (lower.includes('earth') || lower.includes('ايرث')) keyword = 'ايرث';
    else if (lower.includes('palma') || lower.includes('بالما')) keyword = 'بالما';
    else if (lower.includes('moulavi') || lower.includes('مولافي') || lower.includes('مولوي') || lower.includes('الهند') || lower.includes('india')) keyword = 'مولوي';

    if (keyword) {
      const normKeyword = normalizeArabic(keyword);
      const match = isMale
        ? centers.find((cc: any) => {
            const c = cc.CostCenter || cc;
            const cName = normalizeArabic(c.name || '');
            const parentId = c.cost_center_id || c.parent_id;
            const isParent = !parentId || Number(parentId) === 0;
            return isParent && cName.includes(normKeyword) && cName.includes('رجالي') && !/\d{5,}/.test(c.name || '');
          }) || centers.find((cc: any) => {
            const c = cc.CostCenter || cc;
            const cName = normalizeArabic(c.name || '');
            return cName.includes(normKeyword) && cName.includes('رجالي') && !/\d{5,}/.test(c.name || '');
          }) || centers.find((cc: any) => {
            const c = cc.CostCenter || cc;
            const cName = normalizeArabic(c.name || '');
            const parentId = c.cost_center_id || c.parent_id;
            const isParent = !parentId || Number(parentId) === 0;
            return isParent && cName.includes(normKeyword) && !/\d{5,}/.test(c.name || '');
          })
        : centers.find((cc: any) => {
            const c = cc.CostCenter || cc;
            const cName = normalizeArabic(c.name || '');
            const parentId = c.cost_center_id || c.parent_id;
            const isParent = !parentId || Number(parentId) === 0;
            return isParent && cName.includes(normKeyword) && !cName.includes('رجالي') && !/\d{5,}/.test(c.name || '');
          }) || centers.find((cc: any) => {
            const c = cc.CostCenter || cc;
            const cName = normalizeArabic(c.name || '');
            const parentId = c.cost_center_id || c.parent_id;
            const isParent = !parentId || Number(parentId) === 0;
            return isParent && cName.includes(normKeyword) && !/\d{5,}/.test(c.name || '');
          }) || centers.find((cc: any) => {
            const c = cc.CostCenter || cc;
            const cName = normalizeArabic(c.name || '');
            return cName.includes(normKeyword) && !cName.includes('رجالي') && !/\d{5,}/.test(c.name || '');
          }) || centers.find((cc: any) => {
            const c = cc.CostCenter || cc;
            const cName = normalizeArabic(c.name || '');
            return cName.includes(normKeyword) && !/\d{5,}/.test(c.name || '');
          });
      if (match) {
        const c = match.CostCenter || match;
        return c.id;
      }
    }
    return '';
  };

  const openCreateCostCenterModal = (order?: any) => {
    const targetOrder = order || selectedOrder;
    if (!targetOrder) return;
    setSelectedOrder(targetOrder);

    const contractNumber = targetOrder.arrivals && targetOrder.arrivals.length > 0
      ? targetOrder.arrivals[0].InternalmusanedContract?.trim()
      : '';
    const clientName = targetOrder.ClientName?.trim() || '';
    
    // Auto generated standard name: اسم العميل و رقم عقده
    const defaultName = contractNumber ? `${clientName} ${contractNumber}`.trim() : clientName;
    
    // Calculate next sequential numeric code in Daftra (e.g. 988, 989)
    let nextNumericCode = '';
    if (costCenters && costCenters.length > 0) {
      let maxNum = 0;
      costCenters.forEach((cc: any) => {
        const c = cc.CostCenter || cc;
        const codeNum = parseInt(c.code, 10);
        if (!isNaN(codeNum) && codeNum > maxNum && codeNum < 1000000) {
          maxNum = codeNum;
        }
      });
      if (maxNum > 0) {
        nextNumericCode = String(maxNum + 1);
      }
    }

    const targetOffice = targetOrder.officeName || targetOrder.arrivals?.[0]?.office || targetOrder.office || '';
    const autoParentId = findOfficeCostCenter(targetOffice, costCenters, Boolean(targetOrder?.isMaleOrder));

    setCcFormData({
      name: defaultName,
      code: nextNumericCode,
      parentId: autoParentId,
      isPrimary: false,
    });

    setIsCcModalOpen(true);
  };

  const handleCreateCostCenter = async () => {
    if (!ccFormData.name) {
      showToast('يرجى إدخال اسم مركز التكلفة', 'warning');
      return;
    }

    setCreatingCc(true);
    try {
      const contractNumber = isExpenseModalOpen && selectedExpense
        ? (selectedExpense.contractNumber || '')
        : (selectedOrder?.arrivals?.[0]?.InternalmusanedContract || '');
      const clientName = isExpenseModalOpen && selectedExpense
        ? (selectedExpense.clientName || selectedExpense.ClientName || '')
        : (selectedOrder?.ClientName || selectedOrder?.client?.fullname || '');
      const clientId = isExpenseModalOpen && selectedExpense
        ? (selectedExpense.clientId || null)
        : (selectedOrder?.client?.id || selectedOrder?.clientId || null);

      const res = await axios.post('/api/daftra/create-cost-center', {
        name: ccFormData.name,
        code: ccFormData.code,
        parentId: ccFormData.isPrimary ? 0 : ccFormData.parentId,
        isPrimary: ccFormData.isPrimary,
        clientId,
        userId: currentUserId,
        clientName,
        contractNumber,
      });

      const newId = res.data?.id || res.data?.data?.id || res.data?.CostCenter?.id || res.data?.data?.CostCenter?.id || (typeof res.data?.data === 'number' ? res.data.data : null);

      if (newId) {
        const newCostCenterObj = {
          id: newId,
          name: ccFormData.name,
          code: ccFormData.code,
          CostCenter: {
            id: newId,
            name: ccFormData.name,
            code: ccFormData.code,
          }
        };

        setCostCenters(prev => [...prev, newCostCenterObj]);

        // Auto-assign to current journal entry lines
        setJournalEntry(prev => ({
          ...prev,
          lines: prev.lines.map(l => ({ ...l, cost_center_id: newId }))
        }));
        if (isExpenseModalOpen) {
          setExpenseJournalData(prev => ({
            ...prev,
            lines: prev.lines.map(l => ({ ...l, cost_center_id: String(newId) }))
          }));
        }

        setIsCcModalOpen(false);
        showToast(`تم إنشاء مركز التكلفة "${ccFormData.name}" بنجاح في دفترة وتم تعيينه في القيد`, 'success');
      } else {
        showToast('تم إرسال الطلب إلى دفترة بنجاح', 'info');
        setIsCcModalOpen(false);
        fetchDaftraData();
      }
    } catch (err: any) {
      console.error('Error creating cost center:', err);
      showToast('فشل إنشاء مركز التكلفة: ' + (err.response?.data?.message || err.message), 'error');
    } finally {
      setCreatingCc(false);
    }
  };

  const openManualModal = (order: any, stage: 'primary' | 'secondary' | 'third' | 'fourth' = 'primary') => {
    setManualTargetExpense(null);
    setManualTargetOrder(order);
    setManualJournalStage(stage);
    setManualJournalNumber('');
    setManualNotes('');
    setIsManualModalOpen(true);
  };

  // Manual Post Expense support
  const [manualTargetExpense, setManualTargetExpense] = useState<any>(null);

  // Expense Review & Post Modal State
  const [selectedExpense, setSelectedExpense] = useState<any>(null);
  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);
  const [submittingExpenseJournal, setSubmittingExpenseJournal] = useState(false);
  const [includeExpenseVat, setIncludeExpenseVat] = useState(false);
  const [deletePreviousDaftraJournal, setDeletePreviousDaftraJournal] = useState(false);
  const [deletedPostedExpenses, setDeletedPostedExpenses] = useState<any[]>([]);
  const [resolvingDeletedId, setResolvingDeletedId] = useState<number | null>(null);
  const [expenseJournalData, setExpenseJournalData] = useState<{
    date: string;
    notes: string;
    lines: Array<{
      account_id: string;
      cost_center_id: string;
      notes: string;
      debit: number | string;
      credit: number | string;
    }>;
  }>({
    date: new Date().toISOString().split('T')[0],
    notes: '',
    lines: [],
  });

  const handleExpenseLineChange = (index: number, field: string, value: any) => {
    setExpenseJournalData((prev) => {
      const updated = [...prev.lines];
      updated[index] = { ...updated[index], [field]: value };
      return { ...prev, lines: updated };
    });
  };

  const findMatchingCostCenterId = (contractNum: string, clientName: string): string => {
    if (!costCenters || costCenters.length === 0) return '';
    const normContract = (contractNum || '').replace(/\D/g, '');
    const cleanClient = (clientName || '').trim();
    const normClient = normalizeArabic(cleanClient);

    // 1. Strict match by contract number first (since Daftra cost centers include "Client Name + Contract Number")
    if (normContract) {
      const matchedByContract = costCenters.find((cc: any) => {
        const c = cc.CostCenter || cc;
        const name = (c.name || '').trim();
        const nameDigits = name.replace(/\D/g, '');
        const codeDigits = String(c.code || '').replace(/\D/g, '');
        return (
          nameDigits === normContract ||
          codeDigits === normContract ||
          (normContract.length >= 5 && (nameDigits.includes(normContract) || codeDigits.includes(normContract)))
        );
      });
      if (matchedByContract) {
        const c = matchedByContract.CostCenter || matchedByContract;
        return String(c.id || '');
      }
      // Do not fall back to client name when a specific contract number was given,
      // so we never attach a different contract's cost center.
      return '';
    }

    // 2. Fallback to client name only if no contract number is present
    if (normClient && normClient.length >= 3) {
      const matchedByClient = costCenters.find((cc: any) => {
        const c = cc.CostCenter || cc;
        const normName = normalizeArabic((c.name || '').trim());
        if (normName.includes(normClient)) return true;
        const clientWords = cleanClient.split(/\s+/).filter((w: string) => w.length >= 3);
        return clientWords.length > 0 && clientWords.every((w: string) => normName.includes(normalizeArabic(w)));
      });
      if (matchedByClient) {
        const c = matchedByClient.CostCenter || matchedByClient;
        return String(c.id || '');
      }
    }

    return '';
  };

  const openExpenseReviewModal = (exp: any) => {
    setSelectedExpense(exp);
    const matchedCostCenterId =
      exp.daftraCostCenterId ||
      findMatchingCostCenterId(exp.contractNumber || '', exp.contractClientName || '');

    // Auto-match Daftra account by 16-digit card number (or last 4 digits), then fallback to saved cache
    let matchedCreditAccId = '';
    const cardDigits = String(exp.expenseCardNumber || '').replace(/\D/g, '');
    if (cardDigits.length >= 4 && accountOptions.length > 0) {
      const byFullCard = accountOptions.find((acc: any) =>
        String(acc.label || '').replace(/\D/g, '').includes(cardDigits)
      );
      if (byFullCard) {
        matchedCreditAccId = String(byFullCard.value);
      }
    }
    if (!matchedCreditAccId && exp.expenseCard && accountOptions.length > 0) {
      const last4Match = String(exp.expenseCard).match(/(\d{4})\s*$/);
      if (last4Match) {
        const last4 = last4Match[1];
        const byLast4 = accountOptions.find((acc: any) => {
          const namePart = String(acc.label || '').split(' - ')[0] || '';
          return namePart.replace(/\D/g, '').endsWith(last4) || namePart.includes(last4);
        });
        if (byLast4) {
          matchedCreditAccId = String(byLast4.value);
        }
      }
    }
    if (!matchedCreditAccId) {
      try {
        if (exp.expenseCard) {
          matchedCreditAccId = localStorage.getItem(`daftra_card_acc_${exp.expenseCard}`) || '';
        }
      } catch {}
    }

    const amt = Number(exp.amount || 0);
    const generalNotes = `${exp.expenseType || 'مصروف عهدة'}${exp.contractNumber ? ` - عقد #${exp.contractNumber}` : ''}${exp.description ? ` - ${exp.description}` : ''}`;

    setIncludeExpenseVat(false);
    setDeletePreviousDaftraJournal(false);
    setExpenseJournalData({
      date: exp.isoDate || new Date().toISOString().split('T')[0],
      notes: generalNotes,
      lines: [
        {
          account_id: exp.daftraAccountId ? String(exp.daftraAccountId) : '',
          cost_center_id: matchedCostCenterId,
          notes: generalNotes,
          debit: amt.toFixed(2),
          credit: '0.00',
        },
        {
          account_id: matchedCreditAccId,
          cost_center_id: matchedCostCenterId,
          notes: `صرف من ${exp.expenseCard || 'العهدة'}`,
          debit: '0.00',
          credit: amt.toFixed(2),
        },
      ],
    });
    setIsExpenseModalOpen(true);
  };

  const openFeedModal = (feed: any) => {
    setSelectedExpense({ ...feed, isFeed: true, expenseType: 'تغذية عهدة' });
    const amt = Number(feed.amount || 0);

    let matchedCardAccId = '';
    const cardDigits = String(feed.expenseCardNumber || '').replace(/\D/g, '');
    if (cardDigits) {
      const byFull = accountOptions.find((acc: any) =>
        String(acc.label || '').replace(/\D/g, '').includes(cardDigits)
      );
      if (byFull) matchedCardAccId = String(byFull.value);
    }
    if (!matchedCardAccId && feed.expenseCard) {
      const cardStr = String(feed.expenseCard);
      const last4Match = cardStr.match(/(\d{4})\s*$/);
      if (last4Match) {
        const last4 = last4Match[1];
        const byLast4 = accountOptions.find((acc: any) => String(acc.label || '').includes(last4));
        if (byLast4) matchedCardAccId = String(byLast4.value);
      }
    }

    const creditAccId = feed.daftraAccountId ? String(feed.daftraAccountId) : '';
    const desc = feed.description ? `تغذية العهدة - ${feed.description}` : 'تغذية العهدة';

    setIncludeExpenseVat(false);
    setDeletePreviousDaftraJournal(false);
    setExpenseJournalData({
      date: feed.isoDate || new Date().toISOString().split('T')[0],
      notes: desc,
      lines: [
        {
          account_id: matchedCardAccId,
          cost_center_id: '',
          notes: desc,
          debit: amt.toFixed(2),
          credit: '0.00',
        },
        {
          account_id: creditAccId,
          cost_center_id: '',
          notes: desc,
          debit: '0.00',
          credit: amt.toFixed(2),
        },
      ],
    });
    setIsExpenseModalOpen(true);
  };

  const openForeignOfficeFeeModal = (fee: any) => {
    const isRefundFee = Boolean(fee.isRefund || fee.milestoneId === 'deportation_refund');
    setSelectedExpense({
      ...fee,
      isForeignOfficeFee: true,
      expenseType: `${isRefundFee ? 'مرتجع رسوم مكتب خارجي' : 'رسوم مكتب خارجي'} - ${fee.officeName || ''}`,
      amount: fee.amountSar,
      attachment: fee.invoice || fee.attachment || null,
    });
    const amtSar = Number(fee.amountSar || 0);
    const postingAccounts = accounts.filter((acc: any) => !acc.is_category && !acc.JournalAccount?.is_category);
    const { officeDebitId: officeOnlyId, officeExpenseCreditId: officeExpenseId } =
      findMaleOfficeAccounts(fee.officeName || '', postingAccounts);

    const isDebitFee = fee.direction === 'debit';
    // Female (credit — مستحق للمكتب): Debit = Office Expense, Credit = Office Account ONLY
    // Male / Agency (debit — مستحق لنا على المكتب): Debit = Office Account ONLY, Credit = Office Expense
    const debitAccId = isDebitFee
      ? officeOnlyId
        ? String(officeOnlyId)
        : ''
      : officeExpenseId
        ? String(officeExpenseId)
        : '';
    const creditAccId = isDebitFee
      ? officeExpenseId
        ? String(officeExpenseId)
        : ''
      : officeOnlyId
        ? String(officeOnlyId)
        : '';

    const matchedCostCenterId = findMatchingCostCenterId(fee.contractNumber || '', fee.clientName || '');
    const desc = `${fee.description || 'رسوم مكتب خارجي'} - ${fee.officeName || ''} - عقد ${fee.contractNumber || ''}`.trim();

    setIncludeExpenseVat(false);
    setDeletePreviousDaftraJournal(false);
    setExpenseJournalData({
      date: fee.date
        ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(fee.date))
        : new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()),
      notes: desc,
      lines: [
        {
          account_id: debitAccId,
          cost_center_id: matchedCostCenterId,
          notes: desc,
          debit: amtSar.toFixed(2),
          credit: '0.00',
        },
        {
          account_id: creditAccId,
          cost_center_id: matchedCostCenterId,
          notes: desc,
          debit: '0.00',
          credit: amtSar.toFixed(2),
        },
      ],
    });
    setIsExpenseModalOpen(true);
  };

  const openInstallmentPaymentModal = (payment: any) => {
    setSelectedExpense({
      ...payment,
      isInstallmentPayment: true,
      expenseType: `سداد الدفعة ${payment.installmentNumber}`,
      attachment: payment.transferReceipt || '',
    });
    const amt = Number(payment.amount || 0);
    const postingAccounts = accounts.filter((acc: any) => !acc.is_category && !acc.JournalAccount?.is_category);
    const { riyadhBankId, promissoryNoteAccId } = findInstallmentAccounts(postingAccounts);
    const matchedCostCenterId = findMatchingCostCenterId(payment.contractNumber || '', payment.ClientName || '');
    const desc =
      payment.notes ||
      `سداد الدفعة ${payment.installmentNumber} لعقد #${payment.contractNumber || payment.orderId} - ${payment.ClientName || ''}`;

    setIncludeExpenseVat(false);
    setDeletePreviousDaftraJournal(false);
    setExpenseJournalData({
      date: payment.createdAt ? new Date(payment.createdAt).toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
      notes: desc,
      lines: [
        {
          account_id: riyadhBankId,
          cost_center_id: matchedCostCenterId,
          notes: desc,
          debit: amt.toFixed(2),
          credit: '0.00',
        },
        {
          account_id: promissoryNoteAccId,
          cost_center_id: matchedCostCenterId,
          notes: desc,
          debit: '0.00',
          credit: amt.toFixed(2),
        },
      ],
    });
    setIsExpenseModalOpen(true);
  };

  const handleToggleExpenseVat = (enabled: boolean) => {
    setIncludeExpenseVat(enabled);
    if (!selectedExpense) return;
    const totalAmt = Number(selectedExpense.amount || 0);

    setExpenseJournalData((prev) => {
      const expenseLine = prev.lines[0] || {
        account_id: selectedExpense.daftraAccountId ? String(selectedExpense.daftraAccountId) : '',
        cost_center_id: '',
        notes: prev.notes,
        debit: totalAmt.toFixed(2),
        credit: '0.00',
      };
      const creditLine = prev.lines[prev.lines.length - 1] || {
        account_id: '',
        cost_center_id: expenseLine.cost_center_id || '',
        notes: `صرف من ${selectedExpense.expenseCard || 'العهدة'}`,
        debit: '0.00',
        credit: totalAmt.toFixed(2),
      };

      if (enabled) {
        const netAmt = parseFloat((totalAmt / 1.15).toFixed(2));
        const vatAmt = parseFloat((totalAmt - netAmt).toFixed(2));
        const vatAccount = accountOptions.find(
          (acc: any) =>
            String(acc.label || '').includes('215002') ||
            String(acc.label || '').includes('ضريبة المشتريات')
        );

        return {
          ...prev,
          lines: [
            {
              ...expenseLine,
              debit: netAmt.toFixed(2),
              credit: '0.00',
            },
            {
              account_id: vatAccount ? String(vatAccount.value) : '',
              cost_center_id: expenseLine.cost_center_id || '',
              notes: `ضريبة القيمة المضافة 15% - ${selectedExpense.expenseType || 'مصروف'}`,
              debit: vatAmt.toFixed(2),
              credit: '0.00',
            },
            {
              ...creditLine,
              debit: '0.00',
              credit: totalAmt.toFixed(2),
            },
          ],
        };
      } else {
        return {
          ...prev,
          lines: [
            {
              ...expenseLine,
              debit: totalAmt.toFixed(2),
              credit: '0.00',
            },
            {
              ...creditLine,
              debit: '0.00',
              credit: totalAmt.toFixed(2),
            },
          ],
        };
      }
    });
  };

  const handlePostExpenseJournal = async () => {
    if (!selectedExpense) return;
    if (expenseJournalData.lines.some((l) => !l.account_id)) {
      showToast('يرجى تحديد الحساب المحاسبي لجميع الأسطر', 'warning');
      return;
    }

    const totalDebit = expenseJournalData.lines.reduce((s, l) => s + (Number(l.debit) || 0), 0);
    const totalCredit = expenseJournalData.lines.reduce((s, l) => s + (Number(l.credit) || 0), 0);
    if (Math.abs(totalDebit - totalCredit) > 0.01 || totalDebit <= 0) {
      showToast('القيد المحاسبي غير متزن! يجب أن يتساوى إجمالي المدين مع إجمالي الدائن.', 'error');
      return;
    }

    setSubmittingExpenseJournal(true);
    try {
      const creditAccId = expenseJournalData.lines[expenseJournalData.lines.length - 1]?.account_id;
      if (selectedExpense.expenseCard && creditAccId) {
        try {
          localStorage.setItem(`daftra_card_acc_${selectedExpense.expenseCard}`, String(creditAccId));
        } catch {}
      }

      const payload: any = {
        ...(selectedExpense.isForeignOfficeFee
          ? {
              foreignOfficeFeeId: selectedExpense.id,
              orderId: selectedExpense.orderId,
              clientName: selectedExpense.clientName,
              costCenterName: `${selectedExpense.clientName || ''} ${selectedExpense.contractNumber || ''}`.trim(),
            }
          : selectedExpense.isInstallmentPayment
          ? {
              installmentPaymentId: selectedExpense.id,
              orderId: selectedExpense.orderId,
              clientId: selectedExpense.clientId,
              clientName: selectedExpense.ClientName,
              attachmentUrl: selectedExpense.transferReceipt || '',
            }
          : selectedExpense.isFeed
          ? { feedId: selectedExpense.id }
          : { expenseId: selectedExpense.id }),
        expenseType: selectedExpense.expenseType,
        expenseCard: selectedExpense.expenseCard,
        contractNumber: selectedExpense.contractNumber || '',
        date: expenseJournalData.date,
        notes: expenseJournalData.notes,
        userId: currentUserId,
        totalAmount: totalDebit,
        deletePreviousDaftraJournal: Boolean(
          selectedExpense.previousDaftraJournalId && deletePreviousDaftraJournal
        ),
        previousDaftraJournalId: selectedExpense.previousDaftraJournalId || '',
        lines: expenseJournalData.lines.map((l) => ({
          account_id: Number(l.account_id),
          debit: Number(l.debit) || 0,
          credit: Number(l.credit) || 0,
          cost_center_id: l.cost_center_id ? Number(l.cost_center_id) : undefined,
          notes: l.notes,
        })),
      };

      const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
      await axios.post('/api/daftra/journal-entries', payload, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      showToast(
        selectedExpense.isForeignOfficeFee
          ? 'تم ترحيل قيد رسوم المكتب الخارجي إلى دفترة بنجاح!'
          : 'تم ترحيل قيد مصروف العهدة إلى دفترة بنجاح!',
        'success'
      );
      setIsExpenseModalOpen(false);
      fetchExpenses();
      fetchInstallmentPayments();
      fetchForeignOfficeFees();
    } catch (err: any) {
      console.error('Error posting expense journal:', err);
      showToast(err.response?.data?.message || 'حدث خطأ أثناء ترحيل المصروف لدفترة', 'error');
    } finally {
      setSubmittingExpenseJournal(false);
    }
  };

  const openManualExpenseModal = (exp: any) => {
    setManualTargetOrder(null);
    setManualTargetExpense(exp);
    setManualJournalNumber('');
    setManualNotes('');
    setIsManualModalOpen(true);
  };

  const handleMarkManuallyPosted = async () => {
    if (!manualTargetOrder && !manualTargetExpense) return;
    setSubmittingManual(true);
    try {
      if (manualTargetExpense) {
        const res = await axios.post('/api/daftra/mark-manually-posted', {
          ...(manualTargetExpense.isForeignOfficeFee
            ? { foreignOfficeFeeId: manualTargetExpense.id }
            : { expenseId: manualTargetExpense.id }),
          expenseType: manualTargetExpense.expenseType,
          daftraJournalNumber: manualJournalNumber,
          notes: manualNotes,
          userId: currentUserId,
        });
        showToast(res.data.message || 'تم نقل القيد لقائمة القيود المرحلة بنجاح!', 'success');
        setIsManualModalOpen(false);
        setManualTargetExpense(null);
        if (isExpenseModalOpen && selectedExpense?.id === manualTargetExpense.id) {
          setIsExpenseModalOpen(false);
        }
        fetchExpenses();
        fetchForeignOfficeFees();
      } else if (manualTargetOrder) {
        const contractNumber = manualTargetOrder.arrivals?.[0]?.InternalmusanedContract || '';
        const clientName = manualTargetOrder.ClientName || manualTargetOrder.client?.fullname || '';
        if (manualTargetOrder.__rowType === 'installment_payment' && manualTargetOrder.__paymentRecord?.id) {
          const res = await axios.post('/api/daftra/mark-manually-posted', {
            installmentPaymentId: manualTargetOrder.__paymentRecord.id,
            daftraJournalNumber: manualJournalNumber,
            notes: manualNotes,
            userId: currentUserId,
            clientName,
            contractNumber
          });
          showToast(res.data.message || 'تم تعيين قيد الدفعة كمرحل مسبقاً بنجاح!', 'success');
          setIsManualModalOpen(false);
          if (isModalOpen && selectedOrder?.id === manualTargetOrder.id) {
            setIsModalOpen(false);
          }
          fetchInstallmentPayments();
        } else {
          const res = await axios.post('/api/daftra/mark-manually-posted', {
            orderId: manualTargetOrder.id,
            journalStage: manualJournalStage,
            daftraJournalNumber: manualJournalNumber,
            notes: manualNotes,
            userId: currentUserId,
            clientName,
            contractNumber
          });
          showToast(res.data.message || 'تم تعيين القيد كمرحل مسبقاً بنجاح!', 'success');
          setIsManualModalOpen(false);
          if (isModalOpen && selectedOrder?.id === manualTargetOrder.id) {
            setIsModalOpen(false);
          }
          fetchOrders();
        }
      }
    } catch (err: any) {
      console.error('Error marking as manually posted:', err);
      showToast(err.response?.data?.message || 'فشل في تحديث حالة القيد', 'error');
    } finally {
      setSubmittingManual(false);
    }
  };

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
    if (booking?.arrivals && booking.arrivals.length > 0) {
      const arr = booking.arrivals[0];
      if (arr.DateOfApplication) translated += ' (تطبيق)';
    }

    if (status === 'pending_external_office') {
      if (!booking?.arrivals?.[0]?.ExternalDateLinking) {
        translated = 'مازال الطلب، بانتظار الربط مع إدارة المكاتب';
      } else {
        translated = 'تم الربط مع إدارة المكاتب، بانتظار موافقة المكتب الخارجي';
      }
    }

    return translated;
  };

  const findClientParentAccount = (accountList: any[]) => {
    if (!accountList || accountList.length === 0) return '';
    
    // 1. Exact or starts with "عملاء دفعات مقدمة" / contains "دفعات مقدمة"
    const match = accountList.find((acc: any) => {
      const a = acc.JournalAccount || acc;
      const name = (a.name || '').trim();
      return name === 'عملاء دفعات مقدمة' || name === 'عملاء دفعات مقدمه' || name.startsWith('عملاء دفعات مقدمة') || name.startsWith('عملاء دفعات مقدمه') || name.includes('دفعات مقدمة');
    });
    if (match) return match.JournalAccount?.id || match.id;

    // 2. Code starts with 1104
    const codeMatch = accountList.find((acc: any) => {
      const a = acc.JournalAccount || acc;
      const code = String(a.code || '');
      const name = (a.name || '').trim();
      return code.startsWith('1104') && (a.is_category || a.is_parent || !/\d{5,}/.test(name));
    });
    if (codeMatch) return codeMatch.JournalAccount?.id || codeMatch.id;

    return '';
  };

  const openCreateAccountModal = (order?: any) => {
    const targetOrder = order || selectedOrder;
    if (!targetOrder) return;
    setSelectedOrder(targetOrder);

    const contractNumber = targetOrder.arrivals && targetOrder.arrivals.length > 0
      ? targetOrder.arrivals[0].InternalmusanedContract?.trim()
      : '';
    const clientName = targetOrder.ClientName?.trim() || '';
    
    // Auto generated standard name: اسم العميل و رقم عقده
    const defaultName = contractNumber ? `${clientName} ${contractNumber}`.trim() : clientName;

    // Calculate next sequential numeric code in Daftra starting with 1104...
    let nextNumericCode = '';
    if (accounts && accounts.length > 0) {
      let maxNum = 0;
      accounts.forEach((acc: any) => {
        const a = acc.JournalAccount || acc;
        const codeNum = parseInt(a.code, 10);
        if (!isNaN(codeNum) && String(a.code).startsWith('1104') && codeNum > maxNum) {
          maxNum = codeNum;
        }
      });
      if (maxNum > 0) {
        nextNumericCode = String(maxNum + 1);
      }
    }

    const autoParentId = findClientParentAccount(accounts);

    setAccFormData({
      name: defaultName,
      code: nextNumericCode,
      parentId: autoParentId,
    });

    setIsAccModalOpen(true);
  };

  const handleCreateAccount = async () => {
    if (!accFormData.name) {
      showToast('يرجى إدخال اسم الحساب', 'warning');
      return;
    }

    setCreatingAcc(true);
    try {
      const contractNumber = isExpenseModalOpen && selectedExpense
        ? (selectedExpense.contractNumber || '')
        : (selectedOrder?.arrivals?.[0]?.InternalmusanedContract || '');
      const clientName = isExpenseModalOpen && selectedExpense
        ? (selectedExpense.clientName || selectedExpense.ClientName || '')
        : (selectedOrder?.ClientName || selectedOrder?.client?.fullname || '');
      const clientId = isExpenseModalOpen && selectedExpense
        ? (selectedExpense.clientId || null)
        : (selectedOrder?.client?.id || selectedOrder?.clientId || null);

      const res = await axios.post('/api/daftra/create-account', {
        name: accFormData.name,
        code: accFormData.code,
        parentId: accFormData.parentId,
        clientId,
        userId: currentUserId,
        clientName,
        contractNumber,
      });

      const newId = res.data?.id || res.data?.data?.id || res.data?.JournalAccount?.id || res.data?.data?.JournalAccount?.id || (typeof res.data?.data === 'number' ? res.data.data : null);

      if (newId) {
        const newAccountObj = {
          id: newId,
          name: accFormData.name,
          code: accFormData.code,
          JournalAccount: {
            id: newId,
            name: accFormData.name,
            code: accFormData.code,
          }
        };

        setAccounts(prev => [...prev, newAccountObj]);

        // Auto-assign to Line 1 (Client Line)
        setJournalEntry(prev => {
          const newLines = [...prev.lines];
          if (newLines.length > 0) {
            newLines[0] = { ...newLines[0], account_id: newId };
          }
          return { ...prev, lines: newLines };
        });

        setIsAccModalOpen(false);
        showToast(`تم إنشاء حساب العميل "${accFormData.name}" بنجاح في شجرة الحسابات وتم تعيينه في القيد`, 'success');
      } else {
        showToast('تم إرسال الطلب إلى دفترة بنجاح', 'info');
        setIsAccModalOpen(false);
        fetchDaftraData();
      }
    } catch (err: any) {
      console.error('Error creating account:', err);
      showToast('فشل إنشاء الحساب: ' + (err.response?.data?.message || err.message), 'error');
    } finally {
      setCreatingAcc(false);
    }
  };

  const normalizeArabic = (text: string) => {
    if (!text) return '';
    return text
      .toLowerCase()
      .replace(/[أإآ]/g, 'ا')
      .replace(/[ة]/g, 'ه')
      .replace(/[ى]/g, 'ي')
      .replace(/[\s\-_]/g, '')
      .trim();
  };

  const getOfficeArabicKeyword = (officeName: string) => {
    if (!officeName) return '';
    const o = officeName.toLowerCase();
    if (o.includes('palma') || o.includes('بالما')) return 'بالما';
    if (o.includes('fidel') || o.includes('فيدل')) return 'فيدل';
    if (o.includes('jidar') || o.includes('جدار')) return 'جدار';
    if (o.includes('top high') || o.includes('توب هاي') || o.includes('tophigh') || o.includes('توب')) return 'توب هاي';
    if (o.includes('strepa') || o.includes('ستريبيا')) return 'ستريبيا';
    if (o.includes('job hunt') || o.includes('جوب هانت') || o.includes('jobhunt')) return 'جوب هانت';
    if (o.includes('kora') || o.includes('كورا')) return 'كورا';
    if (o.includes('ranala') || o.includes('رانال') || o.includes('رنال')) return 'رانال';
    if (o.includes('fursah') || o.includes('فرصة') || o.includes('فرصه')) return 'فرصه';
    if (o.includes('el barq') || o.includes('el-barq') || o.includes('البرق') || o.includes('barq')) return 'البرق';
    if (o.includes('shandhany') || o.includes('shandhani') || o.includes('شاندهاي') || o.includes('شاندهاني') || o.includes('ham') || o.includes('حام') || o.includes('هام')) return 'حام';
    if (o.includes('injaz') || o.includes('إنجاز') || o.includes('انجاز')) return 'انجاز';
    if (o.includes('makka') || o.includes('مكة') || o.includes('مكه')) return 'مكة';
    if (o.includes('minkara') || o.includes('منكارا')) return 'منكارا';
    if (o.includes('riasat') || o.includes('رياسات')) return 'رياسات';
    if (o.includes('rpr') || o.includes('ار بي ار')) return 'rpr';
    if (o.includes('bright') || o.includes('برايت')) return 'برايت';
    if (o.includes('adel') || o.includes('عادل')) return 'عادل';
    if (o.includes('best') || o.includes('بيست')) return 'بيست';
    if (o.includes('earth') || o.includes('ايرث')) return 'ايرث';
    if (o.includes('moulavi') || o.includes('مولافي') || o.includes('مولوي') || o.includes('الهند') || o.includes('india')) return 'مولوي';
    return '';
  };

  const findMaleOfficeAccounts = (officeName: string, postingAccounts: any[]) => {
    let officeDebitId = '';
    let officeExpenseCreditId = '';
    const officeKw = getOfficeArabicKeyword(officeName || '');
    if (!officeKw || !postingAccounts || postingAccounts.length === 0) {
      return { officeDebitId, officeExpenseCreditId };
    }
    const normKw = normalizeArabic(officeKw);

    // 1. مدين: حساب المكتب فقط (بدون كلمة مبيعات أو إيراد أو مصروف أو مردود أو ضريبة)
    const matchedOfficeAcc =
      postingAccounts.find((acc: any) => {
        const a = acc.JournalAccount || acc;
        const normName = normalizeArabic((a.name || '').trim());
        if (
          normName.includes('مبيعات') ||
          normName.includes('ايراد') ||
          normName.includes('مصروف') ||
          normName.includes('مردود') ||
          normName.includes('ضريب')
        ) {
          return false;
        }
        return normName.includes('مكتب') && normName.includes(normKw);
      }) ||
      postingAccounts.find((acc: any) => {
        const a = acc.JournalAccount || acc;
        const normName = normalizeArabic((a.name || '').trim());
        if (
          normName.includes('مبيعات') ||
          normName.includes('ايراد') ||
          normName.includes('مصروف') ||
          normName.includes('مردود') ||
          normName.includes('ضريب')
        ) {
          return false;
        }
        return normName.includes(normKw);
      });

    if (matchedOfficeAcc) {
      const a = matchedOfficeAcc.JournalAccount || matchedOfficeAcc;
      officeDebitId = a.id;
    }

    // 2. دائن: حساب مصروفات المكتب الخارجي (مثال: مصروف مكتب حام أو مصروفات مكتب حام)
    const matchedOfficeExpenseAcc =
      postingAccounts.find((acc: any) => {
        const a = acc.JournalAccount || acc;
        const normName = normalizeArabic((a.name || '').trim());
        return normName.includes('مصروف') && normName.includes('مكتب') && normName.includes(normKw);
      }) ||
      postingAccounts.find((acc: any) => {
        const a = acc.JournalAccount || acc;
        const normName = normalizeArabic((a.name || '').trim());
        return normName.includes('مصروف') && normName.includes(normKw);
      });

    if (matchedOfficeExpenseAcc) {
      const a = matchedOfficeExpenseAcc.JournalAccount || matchedOfficeExpenseAcc;
      officeExpenseCreditId = a.id;
    }

    return { officeDebitId, officeExpenseCreditId };
  };

  const findInstallmentAccounts = (postingAccounts: any[]) => {
    let installmentSettlementAccId = '';
    let riyadhBankId = '';
    let promissoryNoteAccId = '';
    let govExpensesAccId = '';

    if (!postingAccounts || postingAccounts.length === 0) {
      return { installmentSettlementAccId, riyadhBankId, promissoryNoteAccId, govExpensesAccId };
    }

    // 1. حساب تسويات عقود على دفعات (دائن القيد الثاني)
    const settlementAcc =
      postingAccounts.find((acc: any) => {
        const a = acc.JournalAccount || acc;
        const n = normalizeArabic(a.name || '');
        return n.includes('تسويات') && n.includes('عقود') && n.includes('دفعات');
      }) ||
      postingAccounts.find((acc: any) => {
        const a = acc.JournalAccount || acc;
        const n = normalizeArabic(a.name || '');
        return n.includes('تسوي') && n.includes('دفعات');
      }) ||
      postingAccounts.find((acc: any) => {
        const a = acc.JournalAccount || acc;
        const n = normalizeArabic(a.name || '');
        return n.includes('تسويات') && n.includes('عقود');
      });
    if (settlementAcc) installmentSettlementAccId = (settlementAcc.JournalAccount || settlementAcc).id;

    // 2. حساب بنك الرياض (وليس بطاقة المصروفات)
    const bankAcc =
      postingAccounts.find((acc: any) => {
        const a = acc.JournalAccount || acc;
        const n = normalizeArabic(a.name || '');
        return (
          (n.includes('بنك') || n.includes('حساب')) &&
          n.includes('رياض') &&
          !n.includes('بطاق') &&
          !n.includes('مصروف') &&
          !n.includes('ايراد')
        );
      }) ||
      postingAccounts.find((acc: any) => {
        const a = acc.JournalAccount || acc;
        const n = normalizeArabic(a.name || '');
        return n.includes('رياض') && !n.includes('بطاق') && !n.includes('مصروف') && !n.includes('ايراد');
      });
    if (bankAcc) riyadhBankId = (bankAcc.JournalAccount || bankAcc).id;

    // 3. حساب سند لأمر
    const promAcc =
      postingAccounts.find((acc: any) => {
        const a = acc.JournalAccount || acc;
        const n = normalizeArabic(a.name || '');
        return n.includes('سند') && (n.includes('امر') || n.includes('لامر'));
      }) ||
      postingAccounts.find((acc: any) => {
        const a = acc.JournalAccount || acc;
        return normalizeArabic(a.name || '').includes('سند');
      });
    if (promAcc) promissoryNoteAccId = (promAcc.JournalAccount || promAcc).id;

    // 4. حساب مصاريف حكومية
    const govAcc =
      postingAccounts.find((acc: any) => {
        const a = acc.JournalAccount || acc;
        const n = normalizeArabic(a.name || '');
        return (n.includes('مصاريف') || n.includes('مصروف')) && n.includes('حكوم');
      }) ||
      postingAccounts.find((acc: any) => {
        const a = acc.JournalAccount || acc;
        return normalizeArabic(a.name || '').includes('حكوم');
      });
    if (govAcc) govExpensesAccId = (govAcc.JournalAccount || govAcc).id;

    return { installmentSettlementAccId, riyadhBankId, promissoryNoteAccId, govExpensesAccId };
  };

  const buildInstallmentEntries = (
    order: any,
    clientAccId: string,
    revenueAccId: string,
    taxAccId: string,
    costCenterId: string,
    postingAccounts: any[]
  ) => {
    const today = new Date().toISOString().split('T')[0];
    const total = parseFloat(order.Total) || 0;
    const hasExplicitFields = order.AmountWithoutTax != null && order.TaxAmount != null;
    const revenue = hasExplicitFields
      ? parseFloat(Number(order.AmountWithoutTax).toFixed(2))
      : parseFloat((total / 1.15).toFixed(2));
    const tax = hasExplicitFields
      ? parseFloat(Number(order.TaxAmount).toFixed(2))
      : parseFloat((total - revenue).toFixed(2));
    const insurance = parseFloat(order.InsuranceAmount) || 0;
    const totalWithInsurance = parseFloat((total + insurance).toFixed(2));
    const paid = parseFloat(order.paid) || 0;
    const remainingWithInsurance = parseFloat(Math.max(0, totalWithInsurance - paid).toFixed(2));
    const promissoryAmount = order.PromissoryNoteAmount != null ? parseFloat(order.PromissoryNoteAmount) || 0 : 100;

    const contractNumber = order.arrivals?.[0]?.InternalmusanedContract?.trim() || '';
    const contractText = contractNumber ? ` رقم ${contractNumber}` : '';
    const clientName = order.ClientName || '';

    const { installmentSettlementAccId, riyadhBankId, promissoryNoteAccId, govExpensesAccId } =
      findInstallmentAccounts(postingAccounts);

    const invoiceAttachments = order.contract ? [order.contract] : [];
    const invoiceLabels = order.contract ? ['ملف الفاتورة'] : [];
    const thirdAttachments = [order.transferReceipt, order.orderDocument].filter(Boolean);
    const thirdLabels = [
      order.transferReceipt ? 'إيصال الدفعة المسددة' : null,
      order.orderDocument ? 'ملف سند لأمر' : null,
    ].filter(Boolean) as string[];
    const promAttachments = order.orderDocument ? [order.orderDocument] : [];
    const promLabels = order.orderDocument ? ['ملف سند لأمر'] : [];

    return [
      {
        stage: 'primary' as const,
        step: 1 as const,
        title: 'قيد الإيراد والعميل',
        date: today,
        notes: `قيمة العقد (دفعات) للعميل ${clientName}${contractText}`,
        attachmentUrls: invoiceAttachments,
        attachmentLabels: invoiceLabels,
        lines: [
          {
            id: 1,
            type: 'client',
            label: 'حساب العميل (مدين)',
            debit: total ? String(total) : '0.00',
            credit: '0.00',
            account_id: clientAccId,
            cost_center_id: costCenterId,
            notes: `قيمة العقد للعميل ${clientName}${contractText}`,
          },
          {
            id: 2,
            type: 'revenue',
            label: 'إيراد مبيعات المكتب (دائن)',
            debit: '0.00',
            credit: revenue ? String(revenue) : '0.00',
            account_id: revenueAccId,
            cost_center_id: costCenterId,
            notes: `إيراد العقد للعميل ${clientName}${contractText}`,
          },
          {
            id: 3,
            type: 'tax',
            label: 'ضريبة المبيعات (دائن)',
            debit: '0.00',
            credit: tax ? String(tax) : '0.00',
            account_id: taxAccId,
            cost_center_id: costCenterId,
            notes: `ضريبة القيمة المضافة لعقد ${clientName}${contractText}`,
          },
        ],
      },
      {
        stage: 'secondary' as const,
        step: 2 as const,
        title: 'المبلغ الشامل والتأمين مقابل تسويات عقود على دفعات',
        date: today,
        notes: `قيمة العقد مع التأمين للعميل ${clientName}${contractText}`,
        attachmentUrls: invoiceAttachments,
        attachmentLabels: invoiceLabels,
        lines: [
          {
            id: 1,
            type: 'client_insurance',
            label: 'حساب العميل (مدين - المبلغ + التأمين)',
            debit: totalWithInsurance ? String(totalWithInsurance) : '0.00',
            credit: '0.00',
            account_id: clientAccId,
            cost_center_id: costCenterId,
            notes: `المبلغ كامل + التأمين لعقد ${clientName}${contractText}`,
          },
          {
            id: 2,
            type: 'installment_settlement',
            label: 'حساب تسويات عقود على دفعات (دائن)',
            debit: '0.00',
            credit: totalWithInsurance ? String(totalWithInsurance) : '0.00',
            account_id: installmentSettlementAccId,
            cost_center_id: costCenterId,
            notes: `تسويات عقود على دفعات لعقد ${clientName}${contractText}`,
          },
        ],
      },
      {
        stage: 'third' as const,
        step: 3 as const,
        title: 'إثبات الدفعة المسددة وسند الأمر',
        date: today,
        notes: `تحصيل الدفعة الأولى وسند لأمر لعقد ${clientName}${contractText}`,
        attachmentUrls: thirdAttachments,
        attachmentLabels: thirdLabels,
        lines: [
          {
            id: 1,
            type: 'bank_riyadh',
            label: 'حساب بنك الرياض (مدين - المبلغ المدفوع)',
            debit: paid ? String(paid) : '0.00',
            credit: '0.00',
            account_id: riyadhBankId,
            cost_center_id: costCenterId,
            notes: `الدفعة المسددة لعقد ${clientName}${contractText}`,
          },
          {
            id: 2,
            type: 'promissory_note',
            label: 'حساب سند لأمر (مدين - المبلغ المتبقي شامل التأمين)',
            debit: remainingWithInsurance ? String(remainingWithInsurance) : '0.00',
            credit: '0.00',
            account_id: promissoryNoteAccId,
            cost_center_id: costCenterId,
            notes: `المبلغ المتبقي شامل التأمين بموجب سند لأمر لعقد ${clientName}${contractText}`,
          },
          {
            id: 3,
            type: 'client_total',
            label: 'حساب العميل (دائن - إجمالي العقد شامل التأمين)',
            debit: '0.00',
            credit: totalWithInsurance ? String(totalWithInsurance) : '0.00',
            account_id: clientAccId,
            cost_center_id: costCenterId,
            notes: `إجمالي العقد شامل التأمين للعميل ${clientName}${contractText}`,
          },
        ],
      },
      {
        stage: 'fourth' as const,
        step: 4 as const,
        title: 'رسوم سند لأمر ومصاريف حكومية',
        date: today,
        notes: `رسوم سند لأمر لعقد ${clientName}${contractText}`,
        attachmentUrls: promAttachments,
        attachmentLabels: promLabels,
        lines: [
          {
            id: 1,
            type: 'client_prom_fee',
            label: 'حساب العميل (مدين - قيمة سند لأمر)',
            debit: String(promissoryAmount),
            credit: '0.00',
            account_id: clientAccId,
            cost_center_id: costCenterId,
            notes: `قيمة سند لأمر لعقد ${clientName}${contractText}`,
          },
          {
            id: 2,
            type: 'gov_expenses',
            label: 'حساب مصاريف حكومية (دائن)',
            debit: '0.00',
            credit: String(promissoryAmount),
            account_id: govExpensesAccId,
            cost_center_id: costCenterId,
            notes: `مصاريف حكومية (سند لأمر) لعقد ${clientName}${contractText}`,
          },
        ],
      },
    ];
  };

  const openReviewModal = (order: any) => {
    setSelectedOrder(order);
    
    const total = parseFloat(order.Total) || 0;
    const hasExplicitFields = order.AmountWithoutTax != null && order.TaxAmount != null;
    const revenue = hasExplicitFields 
      ? parseFloat(Number(order.AmountWithoutTax).toFixed(2)) 
      : parseFloat((total / 1.15).toFixed(2));
    const tax = hasExplicitFields 
      ? parseFloat(Number(order.TaxAmount).toFixed(2)) 
      : parseFloat((total - revenue).toFixed(2));

    // Try to auto-detect the cost center based on Office Contract Number or Client Name
    let matchedCostCenterId = '';
    const orderClientName = (order.ClientName || '').trim();
    const contractNumber = order.arrivals && order.arrivals.length > 0 
      ? (order.arrivals[0].InternalmusanedContract || '').trim() 
      : '';

    const normContract = contractNumber.replace(/\D/g, '');
    const normClient = normalizeArabic(orderClientName);

    if (costCenters && costCenters.length > 0) {
      const matched = costCenters.find((cc: any) => {
        const c = cc.CostCenter || cc;
        const name = (c.name || '').trim();
        const normName = normalizeArabic(name);
        const nameDigits = name.replace(/\D/g, '');

        // 1. Exact or substring match with contract digits (if contract has >= 5 digits)
        if (normContract && normContract.length >= 5 && nameDigits.includes(normContract)) {
          return true;
        }
        // 2. Full normalized client name match
        if (normClient && normClient.length >= 3 && normName.includes(normClient)) {
          return true;
        }
        // 3. All individual client words match
        const clientWords = orderClientName.split(/\s+/).filter((w: string) => w.length >= 3);
        if (clientWords.length > 0 && clientWords.every((w: string) => normName.includes(normalizeArabic(w)))) {
          return true;
        }
        return false;
      });
      if (matched) {
        const c = matched.CostCenter || matched;
        matchedCostCenterId = c.id;
      }
    }

    let matchedClientAccountId = '';
    let matchedTaxAccountId = '';
    let matchedRevenueAccountId = '';
    
    // Strictly search ONLY real posting accounts (exclude categories/journal_cat)
    const postingAccounts = accounts.filter((acc: any) => !acc.is_category && !acc.JournalAccount?.is_category);

    if (postingAccounts && postingAccounts.length > 0) {
      // 1. Strictly filter to Client sub-accounts (under عملاء دفعات مقدمة with code 1104... or 11...)
      const clientCandidateAccounts = postingAccounts.filter((acc: any) => {
        const a = acc.JournalAccount || acc;
        const code = String(a.code || '');
        return code.startsWith('1104') || code.startsWith('110');
      });

      const poolToSearch = clientCandidateAccounts.length > 0 ? clientCandidateAccounts : postingAccounts;

      const matchedClientAcc = poolToSearch.find((acc: any) => {
        const a = acc.JournalAccount || acc;
        const name = (a.name || '').trim();
        const normName = normalizeArabic(name);
        const nameDigits = name.replace(/\D/g, '');

        // 1. By contract number digits (e.g. 12210654654 in name)
        if (normContract && normContract.length >= 5 && nameDigits.includes(normContract)) {
          return true;
        }
        // 2. By client full name
        if (normClient && normClient.length >= 3 && normName.includes(normClient)) {
          return true;
        }
        // 3. By all client individual words
        const clientWords = orderClientName.split(/\s+/).filter((w: string) => w.length >= 3);
        if (clientWords.length > 0 && clientWords.every((w: string) => normName.includes(normalizeArabic(w)))) {
          return true;
        }
        return false;
      });

      if (matchedClientAcc) {
        const a = matchedClientAcc.JournalAccount || matchedClientAcc;
        matchedClientAccountId = a.id;
      }
      
      // Find tax account - ALWAYS prioritize "ضريبة المبيعات - 215001"
      const matchedTaxAcc = postingAccounts.find((acc: any) => {
        const a = acc.JournalAccount || acc;
        const name = (a.name || '').trim();
        const code = String(a.code || '');
        return code === '215001' || name.includes('ضريبة المبيعات');
      }) || postingAccounts.find((acc: any) => {
        const a = acc.JournalAccount || acc;
        const name = (a.name || '').trim();
        const code = String(a.code || '');
        const normName = normalizeArabic(name);
        return normName.includes('ضريبه') || code.startsWith('215');
      });
      if (matchedTaxAcc) {
        const a = matchedTaxAcc.JournalAccount || matchedTaxAcc;
        matchedTaxAccountId = a.id;
      }

      // Find revenue account based on Office Name using specific office keywords only
      const targetOffice = order.officeName || order.arrivals?.[0]?.office || order.office || '';
      const officeKw = getOfficeArabicKeyword(targetOffice);
      if (officeKw) {
        const normKw = normalizeArabic(officeKw);
        // Direct matching for Palma by code 4114001 or Moulavi by code 4115001 or keywords
        let directCodeAcc: any = null;
        if (normKw === 'بالما') {
          directCodeAcc = postingAccounts.find((acc: any) => {
            const a = acc.JournalAccount || acc;
            const code = String(a.code || '');
            return code === '4114001' || code === '4114';
          });
        } else if (normKw === 'مولوي') {
          directCodeAcc = postingAccounts.find((acc: any) => {
            const a = acc.JournalAccount || acc;
            const code = String(a.code || '');
            return code === '4115001' || code === '4115';
          });
        }

        // Prioritize accounts that explicitly start with or contain "ايراد" and NEVER "مردود" or "مصروف"
        const matchedRevenueAcc = directCodeAcc || postingAccounts.find((acc: any) => {
          const a = acc.JournalAccount || acc;
          const name = (a.name || '').trim();
          const normName = normalizeArabic(name);
          if (normName.includes('مردود') || normName.includes('مصروف') || normName.includes('ضريب')) return false;
          return normName.startsWith('ايراد') && normName.includes(normKw);
        }) || postingAccounts.find((acc: any) => {
          const a = acc.JournalAccount || acc;
          const name = (a.name || '').trim();
          const normName = normalizeArabic(name);
          if (normName.includes('مردود') || normName.includes('مصروف') || normName.includes('ضريب')) return false;
          return normName.includes('ايراد') && normName.includes(normKw);
        }) || postingAccounts.find((acc: any) => {
          const a = acc.JournalAccount || acc;
          const name = (a.name || '').trim();
          const normName = normalizeArabic(name);
          if (normName.includes('مردود') || normName.includes('مصروف') || normName.includes('ضريب')) return false;
          return normName.includes(normKw);
        });
        if (matchedRevenueAcc) {
          const a = matchedRevenueAcc.JournalAccount || matchedRevenueAcc;
          matchedRevenueAccountId = a.id;
        }
      }

      // Fallback revenue account (ايراد مبيعات / 41011 / 4101) - strictly exclude مردود
      if (!matchedRevenueAccountId) {
        const fallbackRev = postingAccounts.find((acc: any) => {
          const a = acc.JournalAccount || acc;
          const name = (a.name || '').trim();
          const normName = normalizeArabic(name);
          const code = String(a.code || '');
          if (normName.includes('مردود') || normName.includes('مصروف') || normName.includes('ضريب')) return false;
          return (normName.startsWith('ايراد') && normName.includes('مبيعات')) || code.startsWith('41011') || (normName.includes('ايراد') && (code.startsWith('4101') || code.startsWith('41')));
        });
        if (fallbackRev) {
          const a = fallbackRev.JournalAccount || fallbackRev;
          matchedRevenueAccountId = a.id;
        }
      }
    }

    const contractText = contractNumber ? ` رقم ${contractNumber}` : '';
    const targetOffice = order.officeName || order.arrivals?.[0]?.office || order.office || '';
    
    const genderTag = order.isMaleOrder ? ' (رجالي)' : '';
    
    setJournalEntry({
      date: new Date().toISOString().split('T')[0],
      notes: `قيمة العقد${genderTag} للعميل ${order.ClientName || ''}${contractText}`,
      currency: 'SAR ريال سعودي',
      clientDebit: total,
      revenueCredit: revenue,
      taxCredit: tax,
      lines: [
        {
          id: 1,
          type: 'client',
          debit: total ? String(total) : '',
          credit: '0.00',
          account_id: matchedClientAccountId,
          cost_center_id: matchedCostCenterId,
          notes: `قيمة العقد${genderTag} للعميل ${order.ClientName}${contractText}`
        },
        {
          id: 2,
          type: 'revenue',
          debit: '0.00',
          credit: revenue ? String(revenue) : '',
          account_id: matchedRevenueAccountId,
          cost_center_id: matchedCostCenterId,
          notes: `إيراد العقد${genderTag} للعميل ${order.ClientName}${contractText}`
        },
        {
          id: 3,
          type: 'tax',
          debit: '0.00',
          credit: tax ? String(tax) : '',
          account_id: matchedTaxAccountId,
          cost_center_id: matchedCostCenterId,
          notes: `ضريبة القيمة المضافة لعقد${genderTag} ${order.ClientName}${contractText}`
        }
      ]
    });

    if (order.isMaleOrder) {
      const { officeDebitId, officeExpenseCreditId } = findMaleOfficeAccounts(targetOffice, postingAccounts);
      const maleNotes = `تسوية مكتب ${targetOffice || ''} لعقد (رجالي) العميل ${order.ClientName || ''}${contractText}`.trim();
      setSecondJournalEntry({
        date: new Date().toISOString().split('T')[0],
        notes: maleNotes,
        currency: 'SAR ريال سعودي',
        lines: [
          {
            id: 1,
            type: 'office_debit',
            debit: '2950',
            credit: '0.00',
            account_id: officeDebitId,
            cost_center_id: matchedCostCenterId,
            notes: maleNotes,
          },
          {
            id: 2,
            type: 'office_expense_credit',
            debit: '0.00',
            credit: '2950',
            account_id: officeExpenseCreditId,
            cost_center_id: matchedCostCenterId,
            notes: maleNotes,
          },
        ],
      });
    } else {
      setSecondJournalEntry({
        date: new Date().toISOString().split('T')[0],
        notes: '',
        currency: 'SAR ريال سعودي',
        lines: [],
      });
    }
    
    if (order.isInstallmentFemaleOrder) {
      setInstallmentEntries(
        buildInstallmentEntries(
          order,
          matchedClientAccountId,
          matchedRevenueAccountId,
          matchedTaxAccountId,
          matchedCostCenterId,
          postingAccounts
        )
      );
      const firstPending = !order.isJournalPosted
        ? 1
        : !order.isSecondJournalPosted
        ? 2
        : !order.isThirdJournalPosted
        ? 3
        : 4;
      setInstallmentModalStep(firstPending as 1 | 2 | 3 | 4);
    } else {
      setInstallmentEntries([]);
      setInstallmentModalStep(1);
    }

    setMaleModalStep(order.isMaleOrder && order.isJournalPosted && !order.isSecondJournalPosted ? 2 : 1);
    setIsModalOpen(true);
  };

  // Reactive auto-matching: If accounts/costCenters finish loading while the modal is open, auto-fill empty fields
  useEffect(() => {
    if (!isModalOpen || !selectedOrder || accounts.length === 0 && costCenters.length === 0) return;

    setJournalEntry((prev) => {
      if (!prev.lines || prev.lines.length === 0) return prev;

      const orderClientName = (selectedOrder.ClientName || '').trim();
      const contractNumber = selectedOrder.arrivals && selectedOrder.arrivals.length > 0 
        ? (selectedOrder.arrivals[0].InternalmusanedContract || '').trim() 
        : '';
      const normContract = contractNumber.replace(/\D/g, '');
      const normClient = normalizeArabic(orderClientName);

      // 1. Cost Center
      let matchedCostCenterId = '';
      if (costCenters && costCenters.length > 0) {
        const matched = costCenters.find((cc: any) => {
          const c = cc.CostCenter || cc;
          const name = (c.name || '').trim();
          const normName = normalizeArabic(name);
          const nameDigits = name.replace(/\D/g, '');
          if (normContract && normContract.length >= 5 && nameDigits.includes(normContract)) return true;
          if (normClient && normClient.length >= 3 && normName.includes(normClient)) return true;
          const clientWords = orderClientName.split(/\s+/).filter((w: string) => w.length >= 3);
          if (clientWords.length > 0 && clientWords.every((w: string) => normName.includes(normalizeArabic(w)))) return true;
          return false;
        });
        if (matched) {
          const c = matched.CostCenter || matched;
          matchedCostCenterId = c.id;
        }
      }

      // 2. Client Account & Revenue & Tax (Strictly postingAccounts)
      let matchedClientAccountId = '';
      let matchedTaxAccountId = '';
      let matchedRevenueAccountId = '';

      const postingAccounts = accounts.filter((acc: any) => !acc.is_category && !acc.JournalAccount?.is_category);

      if (postingAccounts && postingAccounts.length > 0) {
        const clientCandidateAccounts = postingAccounts.filter((acc: any) => {
          const a = acc.JournalAccount || acc;
          const code = String(a.code || '');
          return code.startsWith('1104') || code.startsWith('110');
        });
        const poolToSearch = clientCandidateAccounts.length > 0 ? clientCandidateAccounts : postingAccounts;

        const matchedClientAcc = poolToSearch.find((acc: any) => {
          const a = acc.JournalAccount || acc;
          const name = (a.name || '').trim();
          const normName = normalizeArabic(name);
          const nameDigits = name.replace(/\D/g, '');
          if (normContract && normContract.length >= 5 && nameDigits.includes(normContract)) return true;
          if (normClient && normClient.length >= 3 && normName.includes(normClient)) return true;
          const clientWords = orderClientName.split(/\s+/).filter((w: string) => w.length >= 3);
          if (clientWords.length > 0 && clientWords.every((w: string) => normName.includes(normalizeArabic(w)))) return true;
          return false;
        });
        if (matchedClientAcc) {
          const a = matchedClientAcc.JournalAccount || matchedClientAcc;
          matchedClientAccountId = a.id;
        }

        const matchedTaxAcc = postingAccounts.find((acc: any) => {
          const a = acc.JournalAccount || acc;
          const name = (a.name || '').trim();
          const code = String(a.code || '');
          return code === '215001' || name.includes('ضريبة المبيعات');
        }) || postingAccounts.find((acc: any) => {
          const a = acc.JournalAccount || acc;
          const name = (a.name || '').trim();
          const code = String(a.code || '');
          const normName = normalizeArabic(name);
          return normName.includes('ضريبه') || code.startsWith('215');
        });
        if (matchedTaxAcc) {
          const a = matchedTaxAcc.JournalAccount || matchedTaxAcc;
          matchedTaxAccountId = a.id;
        }

        const officeKw = getOfficeArabicKeyword(selectedOrder.officeName);
        if (officeKw) {
          const normKw = normalizeArabic(officeKw);
          let directCodeAcc: any = null;
          if (normKw === 'بالما') {
            directCodeAcc = postingAccounts.find((acc: any) => {
              const a = acc.JournalAccount || acc;
              const code = String(a.code || '');
              return code === '4114001' || code === '4114';
            });
          } else if (normKw === 'مولوي') {
            directCodeAcc = postingAccounts.find((acc: any) => {
              const a = acc.JournalAccount || acc;
              const code = String(a.code || '');
              return code === '4115001' || code === '4115';
            });
          }
          // Prioritize accounts that explicitly start with or contain "ايراد" and NEVER "مردود" or "مصروف"
          const matchedRevenueAcc = directCodeAcc || postingAccounts.find((acc: any) => {
            const a = acc.JournalAccount || acc;
            const name = (a.name || '').trim();
            const normName = normalizeArabic(name);
            if (normName.includes('مردود') || normName.includes('مصروف') || normName.includes('ضريب')) return false;
            return normName.startsWith('ايراد') && normName.includes(normKw);
          }) || postingAccounts.find((acc: any) => {
            const a = acc.JournalAccount || acc;
            const name = (a.name || '').trim();
            const normName = normalizeArabic(name);
            if (normName.includes('مردود') || normName.includes('مصروف') || normName.includes('ضريب')) return false;
            return normName.includes('ايراد') && normName.includes(normKw);
          });
          if (matchedRevenueAcc) {
            const a = matchedRevenueAcc.JournalAccount || matchedRevenueAcc;
            matchedRevenueAccountId = a.id;
          }
        }

        if (!matchedRevenueAccountId) {
          const fallbackRev = postingAccounts.find((acc: any) => {
            const a = acc.JournalAccount || acc;
            const name = (a.name || '').trim();
            const normName = normalizeArabic(name);
            const code = String(a.code || '');
            if (normName.includes('مردود') || normName.includes('مصروف') || normName.includes('ضريب')) return false;
            return (normName.startsWith('ايراد') && normName.includes('مبيعات')) || code.startsWith('41011') || (normName.includes('ايراد') && (code.startsWith('4101') || code.startsWith('41')));
          });
          if (fallbackRev) {
            const a = fallbackRev.JournalAccount || fallbackRev;
            matchedRevenueAccountId = a.id;
          }
        }
      }

      let hasChanges = false;
      const updatedLines = prev.lines.map((line) => {
        let newLine = { ...line };
        // Auto-assign Cost Center if empty
        if (!newLine.cost_center_id && matchedCostCenterId) {
          newLine.cost_center_id = matchedCostCenterId;
          hasChanges = true;
        }
        // Auto-assign Accounts if empty
        if (!newLine.account_id) {
          if (newLine.type === 'client' && matchedClientAccountId) {
            newLine.account_id = matchedClientAccountId;
            hasChanges = true;
          } else if (newLine.type === 'revenue' && matchedRevenueAccountId) {
            newLine.account_id = matchedRevenueAccountId;
            hasChanges = true;
          } else if (newLine.type === 'tax' && matchedTaxAccountId) {
            newLine.account_id = matchedTaxAccountId;
            hasChanges = true;
          }
        }
        return newLine;
      });

      if (!hasChanges) return prev;
      return { ...prev, lines: updatedLines };
    });

    if (selectedOrder.isMaleOrder) {
      setSecondJournalEntry((prev) => {
        if (!prev.lines || prev.lines.length === 0) return prev;
        const postingAccounts = accounts.filter((acc: any) => !acc.is_category && !acc.JournalAccount?.is_category);
        const orderClientName = (selectedOrder.ClientName || '').trim();
        const contractNumber = selectedOrder.arrivals && selectedOrder.arrivals.length > 0
          ? (selectedOrder.arrivals[0].InternalmusanedContract || '').trim()
          : '';
        const normContract = contractNumber.replace(/\D/g, '');
        const normClient = normalizeArabic(orderClientName);

        let matchedCostCenterId = '';
        if (costCenters && costCenters.length > 0) {
          const matched = costCenters.find((cc: any) => {
            const c = cc.CostCenter || cc;
            const name = (c.name || '').trim();
            const normName = normalizeArabic(name);
            const nameDigits = name.replace(/\D/g, '');
            if (normContract && normContract.length >= 5 && nameDigits.includes(normContract)) return true;
            if (normClient && normClient.length >= 3 && normName.includes(normClient)) return true;
            const clientWords = orderClientName.split(/\s+/).filter((w: string) => w.length >= 3);
            return clientWords.length > 0 && clientWords.every((w: string) => normName.includes(normalizeArabic(w)));
          });
          if (matched) matchedCostCenterId = (matched.CostCenter || matched).id;
        }

        const targetOffice = selectedOrder.officeName || selectedOrder.arrivals?.[0]?.office || selectedOrder.office || '';
        const { officeDebitId, officeExpenseCreditId } = findMaleOfficeAccounts(targetOffice, postingAccounts);

        let hasChanges = false;
        const updatedLines = prev.lines.map((line) => {
          const newLine = { ...line };
          if (!newLine.cost_center_id && matchedCostCenterId) {
            newLine.cost_center_id = matchedCostCenterId;
            hasChanges = true;
          }
          if (!newLine.account_id) {
            if (newLine.type === 'office_debit' && officeDebitId) {
              newLine.account_id = officeDebitId;
              hasChanges = true;
            } else if (newLine.type === 'office_expense_credit' && officeExpenseCreditId) {
              newLine.account_id = officeExpenseCreditId;
              hasChanges = true;
            }
          }
          return newLine;
        });

        if (!hasChanges) return prev;
        return { ...prev, lines: updatedLines };
      });
    }

    if (selectedOrder.isInstallmentFemaleOrder) {
      setInstallmentEntries((prev) => {
        if (!prev || prev.length === 0) return prev;
        const postingAccounts = accounts.filter((acc: any) => !acc.is_category && !acc.JournalAccount?.is_category);
        const orderClientName = (selectedOrder.ClientName || '').trim();
        const contractNumber = selectedOrder.arrivals && selectedOrder.arrivals.length > 0
          ? (selectedOrder.arrivals[0].InternalmusanedContract || '').trim()
          : '';
        const normContract = contractNumber.replace(/\D/g, '');
        const normClient = normalizeArabic(orderClientName);

        let matchedCostCenterId = '';
        if (costCenters && costCenters.length > 0) {
          const matched = costCenters.find((cc: any) => {
            const c = cc.CostCenter || cc;
            const name = (c.name || '').trim();
            const normName = normalizeArabic(name);
            const nameDigits = name.replace(/\D/g, '');
            if (normContract && normContract.length >= 5 && nameDigits.includes(normContract)) return true;
            if (normClient && normClient.length >= 3 && normName.includes(normClient)) return true;
            const clientWords = orderClientName.split(/\s+/).filter((w: string) => w.length >= 3);
            return clientWords.length > 0 && clientWords.every((w: string) => normName.includes(normalizeArabic(w)));
          });
          if (matched) matchedCostCenterId = (matched.CostCenter || matched).id;
        }

        let matchedClientAccountId = '';
        const clientCandidateAccounts = postingAccounts.filter((acc: any) => {
          const a = acc.JournalAccount || acc;
          const code = String(a.code || '');
          return code.startsWith('1104') || code.startsWith('110');
        });
        const poolToSearch = clientCandidateAccounts.length > 0 ? clientCandidateAccounts : postingAccounts;
        const matchedClientAcc = poolToSearch.find((acc: any) => {
          const a = acc.JournalAccount || acc;
          const name = (a.name || '').trim();
          const normName = normalizeArabic(name);
          const nameDigits = name.replace(/\D/g, '');
          if (normContract && normContract.length >= 5 && nameDigits.includes(normContract)) return true;
          if (normClient && normClient.length >= 3 && normName.includes(normClient)) return true;
          const clientWords = orderClientName.split(/\s+/).filter((w: string) => w.length >= 3);
          return clientWords.length > 0 && clientWords.every((w: string) => normName.includes(normalizeArabic(w)));
        });
        if (matchedClientAcc) {
          matchedClientAccountId = (matchedClientAcc.JournalAccount || matchedClientAcc).id;
        }

        const { installmentSettlementAccId, riyadhBankId, promissoryNoteAccId, govExpensesAccId } =
          findInstallmentAccounts(postingAccounts);

        const clientTypes = new Set(['client', 'client_insurance', 'client_total', 'client_prom_fee']);
        let hasChanges = false;
        const nextEntries = prev.map((entry) => ({
          ...entry,
          lines: entry.lines.map((line) => {
            const newLine = { ...line };
            if (!newLine.cost_center_id && matchedCostCenterId) {
              newLine.cost_center_id = matchedCostCenterId;
              hasChanges = true;
            }
            if (!newLine.account_id) {
              if (clientTypes.has(newLine.type) && matchedClientAccountId) {
                newLine.account_id = matchedClientAccountId;
                hasChanges = true;
              } else if (newLine.type === 'installment_settlement' && installmentSettlementAccId) {
                newLine.account_id = installmentSettlementAccId;
                hasChanges = true;
              } else if (newLine.type === 'bank_riyadh' && riyadhBankId) {
                newLine.account_id = riyadhBankId;
                hasChanges = true;
              } else if (newLine.type === 'promissory_note' && promissoryNoteAccId) {
                newLine.account_id = promissoryNoteAccId;
                hasChanges = true;
              } else if (newLine.type === 'gov_expenses' && govExpensesAccId) {
                newLine.account_id = govExpensesAccId;
                hasChanges = true;
              }
            }
            return newLine;
          }),
        }));

        if (!hasChanges) return prev;
        return nextEntries;
      });
    }
  }, [accounts, costCenters, isModalOpen, selectedOrder]);

  const updateLine = (lineId: number, field: string, value: any) => {
    setJournalEntry(prev => ({
      ...prev,
      lines: prev.lines.map(line => line.id === lineId ? { ...line, [field]: value } : line)
    }));
  };

  const updateSecondLine = (lineId: number, field: string, value: any) => {
    setSecondJournalEntry(prev => ({
      ...prev,
      lines: prev.lines.map(line => line.id === lineId ? { ...line, [field]: value } : line)
    }));
  };

  const cleanAmountInput = (val: string) => {
    let cleaned = val.replace(/[,،]/g, '.');
    cleaned = cleaned.replace(/[^0-9.]/g, '');
    const parts = cleaned.split('.');
    if (parts.length > 2) {
      cleaned = parts[0] + '.' + parts.slice(1).join('');
    }
    return cleaned;
  };

  const validateJournalLines = (lines: any[], label: string): string | null => {
    if (!lines || lines.length === 0) {
      return `لا يوجد أسطر في ${label}`;
    }
    const totalDebit = lines.reduce((sum, l) => sum + (parseFloat(String(l.debit)) || 0), 0);
    const totalCredit = lines.reduce((sum, l) => sum + (parseFloat(String(l.credit)) || 0), 0);
    if (totalDebit <= 0 || totalCredit <= 0) {
      return `مبالغ ${label} يجب أن تكون أكبر من صفر`;
    }
    if (Math.abs(totalDebit - totalCredit) > 0.05) {
      return `تنبيه: ${label} غير متزن! الفرق: ${Math.abs(totalDebit - totalCredit).toFixed(2)} ر.س`;
    }
    if (lines.some((l) => !l.account_id)) {
      return `يرجى تحديد جميع الحسابات المطلوبة في ${label}`;
    }
    return null;
  };

  const submitJournalEntry = async () => {
    const err1 = validateJournalLines(journalEntry.lines, 'القيد الأول');
    if (err1) {
      showToast(err1, 'warning');
      return;
    }

    const totalDebit = journalEntry.lines.reduce((sum, l) => sum + (parseFloat(String(l.debit)) || 0), 0);

    setSubmittingJournal(true);
    try {
      const contractNumber = isExpenseModalOpen && selectedExpense
        ? (selectedExpense.contractNumber || '')
        : (selectedOrder?.arrivals?.[0]?.InternalmusanedContract || '');
      const clientName = isExpenseModalOpen && selectedExpense
        ? (selectedExpense.clientName || selectedExpense.ClientName || '')
        : (selectedOrder?.ClientName || selectedOrder?.client?.fullname || '');
      const clientId = isExpenseModalOpen && selectedExpense
        ? (selectedExpense.clientId || null)
        : (selectedOrder?.client?.id || selectedOrder?.clientId || null);

      const primaryCcId = journalEntry.lines.find(l => !!l.cost_center_id)?.cost_center_id;
      const costCenterObj = costCenters.find(c => String(c.id || c.CostCenter?.id) === String(primaryCcId));
      const costCenterName = costCenterObj ? (costCenterObj.CostCenter?.name || costCenterObj.name) : '';

      const clientLine = journalEntry.lines.find((l: any) => l.type === 'client') || journalEntry.lines[0];
      const revLine = journalEntry.lines.find((l: any) => l.type === 'revenue') || journalEntry.lines[1];
      const taxLine = journalEntry.lines.find((l: any) => l.type === 'tax') || journalEntry.lines[2];

      const clientAccObj = accounts.find(a => String(a.id || a.JournalAccount?.id) === String(clientLine?.account_id));
      const clientAccountName = clientAccObj ? (clientAccObj.JournalAccount?.name || clientAccObj.name) : '';

      const revAccObj = accounts.find(a => String(a.id || a.JournalAccount?.id) === String(revLine?.account_id));
      const revenueAccountName = revAccObj ? (revAccObj.JournalAccount?.name || revAccObj.name) : '';

      const taxAccObj = accounts.find(a => String(a.id || a.JournalAccount?.id) === String(taxLine?.account_id));
      const taxAccountName = taxAccObj ? (taxAccObj.JournalAccount?.name || taxAccObj.name) : '';

      const finalTotalAmount = parseFloat(String(clientLine?.debit || totalDebit)) || 0;
      const finalRevenueAmount = parseFloat(String(revLine?.credit || 0)) || 0;
      const finalTaxAmount = parseFloat(String(taxLine?.credit || 0)) || 0;

      const payload = {
        orderId: selectedOrder?.id,
        contractNumber,
        clientName,
        clientId,
        userId: currentUserId,
        date: journalEntry.date,
        notes: journalEntry.notes,
        costCenterName,
        clientAccountName,
        revenueAccountName,
        taxAccountName,
        totalAmount: finalTotalAmount,
        revenueAmount: finalRevenueAmount,
        taxAmount: finalTaxAmount,
        lines: journalEntry.lines.map((l) => ({
          ...l,
          debit: parseFloat(String(l.debit)) || 0,
          credit: parseFloat(String(l.credit)) || 0,
        }))
      };
      const res = await axios.post('/api/daftra/journal-entries', payload);
      showToast('تم ترحيل القيد الأول إلى دفترة وتسجيله في سجل النظام المحاسبي بنجاح!', 'success');
      if (selectedOrder?.isMaleOrder && !selectedOrder?.isSecondJournalPosted) {
        setSelectedOrder((prev: any) =>
          prev
            ? {
                ...prev,
                isJournalPosted: true,
                daftraJournalId: String(res.data?.daftraJournalId || ''),
              }
            : prev
        );
      } else {
        setIsModalOpen(false);
      }
      fetchOrders();
    } catch (err: any) {
      console.error('Submit Error:', err);
      const daftraError = err.response?.data?.error || err.response?.data?.message;
      const errorMsg = daftraError?.message || (typeof daftraError === 'string' ? daftraError : JSON.stringify(daftraError)) || err.message;
      showToast('حدث خطأ أثناء الترحيل: ' + errorMsg, 'error');
    } finally {
      setSubmittingJournal(false);
    }
  };

  const submitSecondJournalEntry = async () => {
    const err2 = validateJournalLines(secondJournalEntry.lines, 'القيد الثاني');
    if (err2) {
      showToast(err2, 'warning');
      return;
    }

    const totalDebit = secondJournalEntry.lines.reduce((sum, l) => sum + (parseFloat(String(l.debit)) || 0), 0);

    setSubmittingSecondJournal(true);
    try {
      const contractNumber = isExpenseModalOpen && selectedExpense
        ? (selectedExpense.contractNumber || '')
        : (selectedOrder?.arrivals?.[0]?.InternalmusanedContract || '');
      const clientName = isExpenseModalOpen && selectedExpense
        ? (selectedExpense.clientName || selectedExpense.ClientName || '')
        : (selectedOrder?.ClientName || selectedOrder?.client?.fullname || '');
      const clientId = isExpenseModalOpen && selectedExpense
        ? (selectedExpense.clientId || null)
        : (selectedOrder?.client?.id || selectedOrder?.clientId || null);

      const primaryCcId = secondJournalEntry.lines.find(l => !!l.cost_center_id)?.cost_center_id;
      const costCenterObj = costCenters.find(c => String(c.id || c.CostCenter?.id) === String(primaryCcId));
      const costCenterName = costCenterObj ? (costCenterObj.CostCenter?.name || costCenterObj.name) : '';

      const payload = {
        orderId: selectedOrder?.id,
        journalStage: 'secondary',
        contractNumber,
        clientName,
        clientId,
        userId: currentUserId,
        date: secondJournalEntry.date,
        notes: secondJournalEntry.notes,
        costCenterName,
        totalAmount: totalDebit,
        lines: secondJournalEntry.lines.map((l) => ({
          ...l,
          debit: parseFloat(String(l.debit)) || 0,
          credit: parseFloat(String(l.credit)) || 0,
        }))
      };
      const res = await axios.post('/api/daftra/journal-entries', payload);
      showToast('تم ترحيل القيد الثاني (تسوية المكتب) إلى دفترة بنجاح!', 'success');
      if (selectedOrder?.isJournalPosted) {
        setIsModalOpen(false);
      } else {
        setSelectedOrder((prev: any) =>
          prev
            ? {
                ...prev,
                isSecondJournalPosted: true,
                secondDaftraJournalId: String(res.data?.daftraJournalId || ''),
              }
            : prev
        );
      }
      fetchOrders();
    } catch (err: any) {
      console.error('Submit Second Journal Error:', err);
      const daftraError = err.response?.data?.error || err.response?.data?.message;
      const errorMsg = daftraError?.message || (typeof daftraError === 'string' ? daftraError : JSON.stringify(daftraError)) || err.message;
      showToast('حدث خطأ أثناء ترحيل القيد الثاني: ' + errorMsg, 'error');
    } finally {
      setSubmittingSecondJournal(false);
    }
  };

  const submitBothMaleJournals = async () => {
    if (!selectedOrder?.isMaleOrder) return;

    if (!selectedOrder.isJournalPosted) {
      const err1 = validateJournalLines(journalEntry.lines, 'القيد الأول');
      if (err1) {
        showToast(err1, 'warning');
        return;
      }
    }

    if (!selectedOrder.isSecondJournalPosted) {
      const err2 = validateJournalLines(secondJournalEntry.lines, 'القيد الثاني');
      if (err2) {
        showToast(err2, 'warning');
        return;
      }
    }

    const d1 = journalEntry.lines.reduce((s, l) => s + (parseFloat(String(l.debit)) || 0), 0);
    const d2 = secondJournalEntry.lines.reduce((s, l) => s + (parseFloat(String(l.debit)) || 0), 0);

    setSubmittingJournal(true);
    setSubmittingSecondJournal(true);
    try {
      const contractNumber = isExpenseModalOpen && selectedExpense
        ? (selectedExpense.contractNumber || '')
        : (selectedOrder?.arrivals?.[0]?.InternalmusanedContract || '');
      const clientName = isExpenseModalOpen && selectedExpense
        ? (selectedExpense.clientName || selectedExpense.ClientName || '')
        : (selectedOrder?.ClientName || selectedOrder?.client?.fullname || '');
      const clientId = isExpenseModalOpen && selectedExpense
        ? (selectedExpense.clientId || null)
        : (selectedOrder?.client?.id || selectedOrder?.clientId || null);

      if (!selectedOrder.isJournalPosted) {
        const primaryCcId = journalEntry.lines.find(l => !!l.cost_center_id)?.cost_center_id;
        const costCenterObj = costCenters.find(c => String(c.id || c.CostCenter?.id) === String(primaryCcId));
        const costCenterName = costCenterObj ? (costCenterObj.CostCenter?.name || costCenterObj.name) : '';
        const clientLine = journalEntry.lines.find((l: any) => l.type === 'client') || journalEntry.lines[0];
        const revLine = journalEntry.lines.find((l: any) => l.type === 'revenue') || journalEntry.lines[1];
        const taxLine = journalEntry.lines.find((l: any) => l.type === 'tax') || journalEntry.lines[2];
        const clientAccObj = accounts.find(a => String(a.id || a.JournalAccount?.id) === String(clientLine?.account_id));
        const revAccObj = accounts.find(a => String(a.id || a.JournalAccount?.id) === String(revLine?.account_id));
        const taxAccObj = accounts.find(a => String(a.id || a.JournalAccount?.id) === String(taxLine?.account_id));

        const res1 = await axios.post('/api/daftra/journal-entries', {
          orderId: selectedOrder.id,
          journalStage: 'primary',
          contractNumber,
          clientName,
          clientId,
          userId: currentUserId,
          date: journalEntry.date,
          notes: journalEntry.notes,
          costCenterName,
          clientAccountName: clientAccObj ? (clientAccObj.JournalAccount?.name || clientAccObj.name) : '',
          revenueAccountName: revAccObj ? (revAccObj.JournalAccount?.name || revAccObj.name) : '',
          taxAccountName: taxAccObj ? (taxAccObj.JournalAccount?.name || taxAccObj.name) : '',
          totalAmount: parseFloat(String(clientLine?.debit || d1)) || 0,
          revenueAmount: parseFloat(String(revLine?.credit || 0)) || 0,
          taxAmount: parseFloat(String(taxLine?.credit || 0)) || 0,
          lines: journalEntry.lines.map((l) => ({
            ...l,
            debit: parseFloat(String(l.debit)) || 0,
            credit: parseFloat(String(l.credit)) || 0,
          })),
        });
        setSelectedOrder((prev: any) =>
          prev
            ? { ...prev, isJournalPosted: true, daftraJournalId: String(res1.data?.daftraJournalId || '') }
            : prev
        );
      }

      if (!selectedOrder.isSecondJournalPosted) {
        const cc2Id = secondJournalEntry.lines.find(l => !!l.cost_center_id)?.cost_center_id;
        const cc2Obj = costCenters.find(c => String(c.id || c.CostCenter?.id) === String(cc2Id));
        const cc2Name = cc2Obj ? (cc2Obj.CostCenter?.name || cc2Obj.name) : '';

        await axios.post('/api/daftra/journal-entries', {
          orderId: selectedOrder.id,
          journalStage: 'secondary',
          contractNumber,
          clientName,
          clientId,
          userId: currentUserId,
          date: secondJournalEntry.date,
          notes: secondJournalEntry.notes,
          costCenterName: cc2Name,
          totalAmount: d2,
          lines: secondJournalEntry.lines.map((l) => ({
            ...l,
            debit: parseFloat(String(l.debit)) || 0,
            credit: parseFloat(String(l.credit)) || 0,
          })),
        });
      }

      showToast('تم ترحيل القيدين للعقد الرجالي إلى دفترة بنجاح!', 'success');
      setIsModalOpen(false);
      fetchOrders();
    } catch (err: any) {
      console.error('Submit Both Male Journals Error:', err);
      const daftraError = err.response?.data?.error || err.response?.data?.message;
      const errorMsg = daftraError?.message || (typeof daftraError === 'string' ? daftraError : JSON.stringify(daftraError)) || err.message;
      showToast('حدث خطأ أثناء الترحيل: ' + errorMsg, 'error');
      fetchOrders();
    } finally {
      setSubmittingJournal(false);
      setSubmittingSecondJournal(false);
    }
  };

  const updateInstallmentEntryField = (step: 1 | 2 | 3 | 4, field: 'date' | 'notes', value: string) => {
    setInstallmentEntries((prev) =>
      prev.map((entry) => (entry.step === step ? { ...entry, [field]: value } : entry))
    );
  };

  const updateInstallmentLine = (step: 1 | 2 | 3 | 4, lineId: number, field: string, value: any) => {
    setInstallmentEntries((prev) =>
      prev.map((entry) =>
        entry.step === step
          ? {
              ...entry,
              lines: entry.lines.map((l) => (l.id === lineId ? { ...l, [field]: value } : l)),
            }
          : entry
      )
    );
  };

  const isInstallmentStepPosted = (order: any, step: 1 | 2 | 3 | 4) => {
    if (!order) return false;
    if (step === 1) return Boolean(order.isJournalPosted);
    if (step === 2) return Boolean(order.isSecondJournalPosted);
    if (step === 3) return Boolean(order.isThirdJournalPosted);
    return Boolean(order.isFourthJournalPosted);
  };

  const getInstallmentStepJournalId = (order: any, step: 1 | 2 | 3 | 4) => {
    if (!order) return '';
    if (step === 1) return order.daftraJournalId || '';
    if (step === 2) return order.secondDaftraJournalId || '';
    if (step === 3) return order.thirdDaftraJournalId || '';
    return order.fourthDaftraJournalId || '';
  };

  const buildInstallmentPayload = (entry: typeof installmentEntries[number]) => {
    const contractNumber = selectedOrder?.arrivals?.[0]?.InternalmusanedContract || '';
    const clientName = selectedOrder?.ClientName || selectedOrder?.client?.fullname || '';
    const clientId = selectedOrder?.client?.id || selectedOrder?.clientId || null;
    const primaryCcId = entry.lines.find((l) => !!l.cost_center_id)?.cost_center_id;
    const costCenterObj = costCenters.find((c) => String(c.id || c.CostCenter?.id) === String(primaryCcId));
    const costCenterName = costCenterObj ? (costCenterObj.CostCenter?.name || costCenterObj.name) : '';
    const totalDebit = entry.lines.reduce((s, l) => s + (parseFloat(String(l.debit)) || 0), 0);

    const payload: any = {
      orderId: selectedOrder?.id,
      journalStage: entry.stage,
      contractNumber,
      clientName,
      clientId,
      userId: currentUserId,
      date: entry.date,
      notes: entry.notes,
      costCenterName,
      totalAmount: totalDebit,
      attachmentUrls: entry.attachmentUrls,
      lines: entry.lines.map((l) => ({
        ...l,
        debit: parseFloat(String(l.debit)) || 0,
        credit: parseFloat(String(l.credit)) || 0,
      })),
    };

    if (entry.stage === 'primary') {
      const clientLine = entry.lines.find((l: any) => l.type === 'client') || entry.lines[0];
      const revLine = entry.lines.find((l: any) => l.type === 'revenue') || entry.lines[1];
      const taxLine = entry.lines.find((l: any) => l.type === 'tax') || entry.lines[2];
      const clientAccObj = accounts.find((a) => String(a.id || a.JournalAccount?.id) === String(clientLine?.account_id));
      const revAccObj = accounts.find((a) => String(a.id || a.JournalAccount?.id) === String(revLine?.account_id));
      const taxAccObj = accounts.find((a) => String(a.id || a.JournalAccount?.id) === String(taxLine?.account_id));
      payload.clientAccountName = clientAccObj ? (clientAccObj.JournalAccount?.name || clientAccObj.name) : '';
      payload.revenueAccountName = revAccObj ? (revAccObj.JournalAccount?.name || revAccObj.name) : '';
      payload.taxAccountName = taxAccObj ? (taxAccObj.JournalAccount?.name || taxAccObj.name) : '';
      payload.revenueAmount = parseFloat(String(revLine?.credit || 0)) || 0;
      payload.taxAmount = parseFloat(String(taxLine?.credit || 0)) || 0;
    }

    return payload;
  };

  const applyPostedStepToSelectedOrder = (step: 1 | 2 | 3 | 4, jId: string) => {
    setSelectedOrder((prev: any) => {
      if (!prev) return prev;
      if (step === 1) return { ...prev, isJournalPosted: true, daftraJournalId: jId };
      if (step === 2) return { ...prev, isSecondJournalPosted: true, secondDaftraJournalId: jId };
      if (step === 3) return { ...prev, isThirdJournalPosted: true, thirdDaftraJournalId: jId };
      return { ...prev, isFourthJournalPosted: true, fourthDaftraJournalId: jId };
    });
  };

  const submitInstallmentStep = async (step: 1 | 2 | 3 | 4) => {
    const entry = installmentEntries.find((e) => e.step === step);
    if (!entry) return;
    const err = validateJournalLines(entry.lines, `القيد ${step}`);
    if (err) {
      showToast(err, 'warning');
      return;
    }
    setSubmittingInstallmentStep(true);
    try {
      const res = await axios.post('/api/daftra/journal-entries', buildInstallmentPayload(entry));
      const jId = String(res.data?.daftraJournalId || '');
      applyPostedStepToSelectedOrder(step, jId);
      showToast(`تم ترحيل القيد ${step} إلى دفترة بنجاح!`, 'success');
      fetchOrders();
      if (step < 4) {
        setInstallmentModalStep((step + 1) as 1 | 2 | 3 | 4);
      } else {
        setIsModalOpen(false);
      }
    } catch (err: any) {
      const daftraError = err.response?.data?.error || err.response?.data?.message;
      const errorMsg = daftraError?.message || (typeof daftraError === 'string' ? daftraError : JSON.stringify(daftraError)) || err.message;
      showToast(`حدث خطأ أثناء ترحيل القيد ${step}: ` + errorMsg, 'error');
    } finally {
      setSubmittingInstallmentStep(false);
    }
  };

  const submitAllInstallmentSteps = async () => {
    if (!selectedOrder?.isInstallmentFemaleOrder) return;
    const pendingEntries = installmentEntries.filter((e) => {
      if (isInstallmentStepPosted(selectedOrder, e.step)) return false;
      const totalDebit = e.lines.reduce((s, l) => s + (parseFloat(String(l.debit)) || 0), 0);
      if (e.step === 4 && totalDebit <= 0) return false;
      return true;
    });

    for (const entry of pendingEntries) {
      const err = validateJournalLines(entry.lines, `القيد ${entry.step}`);
      if (err) {
        setInstallmentModalStep(entry.step);
        showToast(err, 'warning');
        return;
      }
    }

    setSubmittingInstallmentStep(true);
    try {
      for (const entry of pendingEntries) {
        const res = await axios.post('/api/daftra/journal-entries', buildInstallmentPayload(entry));
        applyPostedStepToSelectedOrder(entry.step, String(res.data?.daftraJournalId || ''));
      }
      showToast('تم ترحيل جميع قيود العقد إلى دفترة بنجاح!', 'success');
      setIsModalOpen(false);
      fetchOrders();
    } catch (err: any) {
      const daftraError = err.response?.data?.error || err.response?.data?.message;
      const errorMsg = daftraError?.message || (typeof daftraError === 'string' ? daftraError : JSON.stringify(daftraError)) || err.message;
      showToast('حدث خطأ أثناء ترحيل القيود: ' + errorMsg, 'error');
      fetchOrders();
    } finally {
      setSubmittingInstallmentStep(false);
    }
  };

  const isOrderFullyPosted = (order: any) => {
    if (order.isMaleOrder) {
      return Boolean(order.isJournalPosted && order.isSecondJournalPosted);
    }
    if (order.isInstallmentFemaleOrder) {
      const needsFourth = Number(order.PromissoryNoteAmount || 0) > 0;
      return Boolean(
        order.isJournalPosted &&
          order.isSecondJournalPosted &&
          order.isThirdJournalPosted &&
          (!needsFourth || order.isFourthJournalPosted)
      );
    }
    return Boolean(order.isJournalPosted);
  };

  const pendingOrders = orders.filter(order => !isOrderFullyPosted(order) && order.AmountWithoutTax != null && order.TaxAmount != null);
  const postedOrders = orders.filter(order => isOrderFullyPosted(order) && order.AmountWithoutTax != null && order.TaxAmount != null);

  const pendingExpenses = expenses.filter(exp => !exp.isJournalPosted);
  const postedExpenses = expenses.filter(exp => !!exp.isJournalPosted);

  const pendingFeeds = feeds.filter(f => !f.isJournalPosted);
  const postedFeeds = feeds.filter(f => !!f.isJournalPosted);

  const pendingForeignOfficeFees = foreignOfficeFees.filter(f => !f.isJournalPosted);
  const postedForeignOfficeFees = foreignOfficeFees.filter(f => !!f.isJournalPosted);
  const currentForeignOfficeFeeList = activeTab === 'pending' ? pendingForeignOfficeFees : postedForeignOfficeFees;
  const filteredForeignOfficeFees = currentForeignOfficeFeeList.filter(f => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return true;
    return (
      String(f.officeName || '').toLowerCase().includes(q) ||
      String(f.clientName || '').toLowerCase().includes(q) ||
      String(f.contractNumber || '').toLowerCase().includes(q) ||
      String(f.maidName || '').toLowerCase().includes(q) ||
      String(f.description || '').toLowerCase().includes(q)
    );
  });

  const pendingInstallmentPayments = installmentPayments.filter(p => !p.isJournalPosted);
  const postedInstallmentPayments = installmentPayments.filter(p => !!p.isJournalPosted);

  const currentList = activeTab === 'pending' ? pendingOrders : postedOrders;
  const currentExpenseList = activeTab === 'pending' ? pendingExpenses : postedExpenses;
  const currentFeedList = activeTab === 'pending' ? pendingFeeds : postedFeeds;
  const currentPaymentList = activeTab === 'pending' ? pendingInstallmentPayments : postedInstallmentPayments;

  const filteredInstallmentPayments = currentPaymentList.filter(p => {
    if (!searchTerm.trim()) return true;
    const term = searchTerm.toLowerCase();
    return (
      String(p.id).includes(term) ||
      String(p.orderId).includes(term) ||
      (p.ClientName || '').toLowerCase().includes(term) ||
      (p.contractNumber || '').toLowerCase().includes(term) ||
      (p.notes || '').toLowerCase().includes(term) ||
      (p.daftraJournalId || '').toLowerCase().includes(term)
    );
  });

  const filteredFeeds = currentFeedList.filter(f => {
    if (!searchTerm.trim()) return true;
    const term = searchTerm.toLowerCase();
    return (
      String(f.id).includes(term) ||
      (f.mainAccount || '').toLowerCase().includes(term) ||
      (f.expenseCard || '').toLowerCase().includes(term) ||
      (f.employeeName || '').toLowerCase().includes(term) ||
      (f.description || '').toLowerCase().includes(term) ||
      (f.daftraJournalId || '').toLowerCase().includes(term)
    );
  });

  const filteredExpenses = currentExpenseList.filter(exp => {
    if (!searchTerm.trim()) return true;
    const term = searchTerm.toLowerCase();
    return (
      String(exp.id).includes(term) ||
      (exp.expenseType || '').toLowerCase().includes(term) ||
      (exp.mainAccount || '').toLowerCase().includes(term) ||
      (exp.contractNumber || '').toLowerCase().includes(term) ||
      (exp.expenseCard || '').toLowerCase().includes(term) ||
      (exp.employeeName || '').toLowerCase().includes(term) ||
      (exp.description || '').toLowerCase().includes(term) ||
      (exp.daftraJournalId || '').toLowerCase().includes(term)
    );
  });

  const filteredOrders = currentList.filter(order => {
    if (orderGenderFilter === 'male' && !order.isMaleOrder) return false;
    if (orderGenderFilter === 'female' && order.isMaleOrder) return false;
    if (!searchTerm.trim()) return true;
    const term = searchTerm.toLowerCase();
    const idMatch = String(order.id).includes(term);
    const clientMatch = (order.ClientName || '').toLowerCase().includes(term);
    const workerMatch = (order.workerName || '').toLowerCase().includes(term);
    const officeMatch = (order.officeName || '').toLowerCase().includes(term);
    const daftraIdMatch =
      String(order.daftraJournalId || '').toLowerCase().includes(term) ||
      String(order.secondDaftraJournalId || '').toLowerCase().includes(term);
    const contractMatch = order.arrivals?.some((a: any) => (a.InternalmusanedContract || '').includes(term));
    return idMatch || clientMatch || workerMatch || officeMatch || contractMatch || daftraIdMatch;
  });

  const totalGross = currentList.reduce((sum, o) => sum + (parseFloat(o.Total) || 0), 0);
  const totalTax = currentList.reduce((sum, o) => sum + (parseFloat(o.TaxAmount) || 0), 0);
  const totalNet = currentList.reduce((sum, o) => sum + (parseFloat(o.AmountWithoutTax) || 0), 0);

  // Reset pagination on tab or search change (skip initial mount so ?page=N is preserved)
  useEffect(() => {
    if (!isUrlReady) return;
    if (skipFirstPageResetRef.current) {
      skipFirstPageResetRef.current = false;
      return;
    }
    setCurrentPage(1);
  }, [activeTab, subTab, searchTerm, orderGenderFilter, isUrlReady]);

  const combinedContractItems = useMemo(() => {
    const orderItems = filteredOrders.map((o) => ({
      itemType: 'order' as const,
      sortDate: new Date(o.createdAt || 0).getTime(),
      data: o,
    }));
    const paymentItems =
      orderGenderFilter === 'male'
        ? []
        : filteredInstallmentPayments.map((p) => ({
            itemType: 'payment' as const,
            sortDate: new Date(p.createdAt || 0).getTime(),
            data: p,
          }));
    return [...orderItems, ...paymentItems].sort((a, b) => b.sortDate - a.sortDate);
  }, [filteredOrders, filteredInstallmentPayments, orderGenderFilter]);

  const totalCount =
    subTab === 'contracts'
      ? combinedContractItems.length
      : subTab === 'expenses'
      ? filteredExpenses.length
      : filteredFeeds.length;
  const paginatedFeeds = filteredFeeds.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const paginatedContractItems = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return combinedContractItems.slice(start, start + pageSize);
  }, [combinedContractItems, currentPage, pageSize]);
  const paginatedExpenses = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredExpenses.slice(start, start + pageSize);
  }, [filteredExpenses, currentPage, pageSize]);

  if (checkingAuth) {
    return (
      <Layout>
        <div className="min-h-screen flex items-center justify-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-teal-800"></div>
        </div>
      </Layout>
    );
  }

  if (!isAuthorized) {
    return null;
  }

  return (
    <div className="min-h-screen bg-[#F4F6F8] text-gray-900 font-sans" dir="rtl">
      <Head>
        <title>مراجعة وترحيل القيود المحاسبية</title>
      </Head>

      {/* Floating Modern Toast Notification (Top Right) */}
      {toast.show && (
        <div 
          className="fixed top-6 right-6 z-[999999] flex items-center gap-3 px-5 py-3.5 rounded-2xl shadow-2xl transition-all duration-300 transform bg-white border border-gray-100 max-w-md w-[92%] sm:w-auto animate-in fade-in slide-in-from-top-2 slide-in-from-right-4"
          style={{
            boxShadow: '0 20px 30px -5px rgba(0, 0, 0, 0.18), 0 10px 15px -5px rgba(0, 0, 0, 0.08)',
            borderRight: toast.type === 'success' ? '5px solid #10B981' : toast.type === 'error' ? '5px solid #EF4444' : toast.type === 'warning' ? '5px solid #F59E0B' : '5px solid #1A4D4F'
          }}
          dir="rtl"
        >
          {toast.type === 'success' && (
            <div className="w-8 h-8 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
              </svg>
            </div>
          )}
          {toast.type === 'error' && (
            <div className="w-8 h-8 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </div>
          )}
          {toast.type === 'warning' && (
            <div className="w-8 h-8 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center shrink-0">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
            </div>
          )}
          {toast.type === 'info' && (
            <div className="w-8 h-8 rounded-full bg-teal-100 text-teal-700 flex items-center justify-center shrink-0">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
          )}
          
          <div className="flex-1 text-sm font-bold text-gray-800 leading-relaxed pr-1 pl-3">
            {toast.message}
          </div>

          <button 
            onClick={() => setToast(prev => ({ ...prev, show: false }))}
            className="text-gray-400 hover:text-gray-600 p-1.5 rounded-lg hover:bg-gray-100 transition shrink-0"
            title="إغلاق"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      )}

      <Layout>
        <div className="flex flex-col min-h-screen w-full">
          <main className="flex-1 p-4 md:p-6 w-full max-w-none">
            
            {/* Page Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
              <div>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-gray-900 tracking-tight">
                  مراجعة وترحيل القيود المحاسبية
                </h1>
                <p className="text-sm text-gray-500 mt-1">
                  مراجعة مبالغ العقود، الضرائب، وإنشاء مراكز التكلفة وحسابات العملاء وترحيلها إلى دفترة ERP
                </p>
              </div>

              <div className="flex items-center gap-3">
                <button
                  onClick={() => { fetchOrders(); fetchDaftraData(true); }}
                  disabled={fetchingDaftraData || loadingOrders}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-xl bg-white text-teal-800 border border-teal-200 hover:bg-teal-50/70 hover:border-teal-300 transition-all shadow-sm active:scale-95 disabled:opacity-50"
                >
                  <svg className={`w-4 h-4 text-teal-700 ${fetchingDaftraData ? 'animate-spin' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                  </svg>
                  <span>{fetchingDaftraData ? 'جاري التحديث...' : 'تحديث البيانات'}</span>
                </button>
              </div>
            </div>

            {/* Quick Stat Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
              <div className="bg-white rounded-2xl p-4 border border-gray-100 shadow-sm flex items-center gap-3.5">
                <div className={`w-12 h-12 rounded-xl flex items-center justify-center font-bold text-lg border ${activeTab === 'pending' ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-emerald-50 text-emerald-800 border-emerald-200'}`}>
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                  </svg>
                </div>
                <div>
                  <p className="text-xs font-medium text-gray-500">{activeTab === 'pending' ? 'عقود بانتظار الترحيل' : 'عقود تم ترحيلها'}</p>
                  <p className="text-xl font-extrabold text-gray-900 mt-0.5">{currentList.length} عقد</p>
                </div>
              </div>

              <div className="bg-white rounded-2xl p-4 border border-gray-100 shadow-sm flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center font-bold text-lg border border-emerald-100">
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                </div>
                <div>
                  <p className="text-xs font-medium text-gray-500">الإيراد قبل الضريبة</p>
                  <p className="text-xl font-extrabold text-emerald-800 mt-0.5">
                    {totalNet.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} <span className="text-xs font-bold text-gray-400">ر.س</span>
                  </p>
                </div>
              </div>

              <div className="bg-white rounded-2xl p-4 border border-gray-100 shadow-sm flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center font-bold text-lg border border-amber-100">
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z" />
                  </svg>
                </div>
                <div>
                  <p className="text-xs font-medium text-gray-500">ضريبة القيمة المضافة (15%)</p>
                  <p className="text-xl font-extrabold text-amber-800 mt-0.5">
                    {totalTax.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} <span className="text-xs font-bold text-gray-400">ر.س</span>
                  </p>
                </div>
              </div>

              <div className="bg-white rounded-2xl p-4 border border-gray-100 shadow-sm flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center font-bold text-lg border border-indigo-100">
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z" />
                  </svg>
                </div>
                <div>
                  <p className="text-xs font-medium text-gray-500">إجمالي المبالغ كاملة</p>
                  <p className="text-xl font-extrabold text-indigo-900 mt-0.5">
                    {totalGross.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} <span className="text-xs font-bold text-gray-400">ر.س</span>
                  </p>
                </div>
              </div>
            </div>

            {/* Navigation Tabs Bar */}
            <div className="flex items-center gap-2 mb-4 border-b border-gray-200">
              <button
                onClick={() => setActiveTab('pending')}
                className={`group relative flex items-center gap-2.5 px-5 py-3.5 text-sm font-bold transition-all border-b-2 -mb-px ${
                  activeTab === 'pending'
                    ? 'border-[#1A4D4F] text-[#1A4D4F]'
                    : 'border-transparent text-gray-500 hover:text-gray-800 hover:border-gray-300'
                }`}
              >
                <svg className={`w-4 h-4 ${activeTab === 'pending' ? 'text-[#1A4D4F]' : 'text-gray-400 group-hover:text-gray-600'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <span>قيود بانتظار الترحيل</span>
                <span className={`px-2 py-0.5 text-xs font-extrabold rounded-full transition ${
                  activeTab === 'pending'
                    ? 'bg-[#1A4D4F] text-white shadow-sm'
                    : 'bg-gray-100 text-gray-600 group-hover:bg-gray-200'
                }`}>
                  {pendingOrders.length + pendingExpenses.length + pendingInstallmentPayments.length}
                </span>
              </button>

              <button
                onClick={() => setActiveTab('posted')}
                className={`group relative flex items-center gap-2.5 px-5 py-3.5 text-sm font-bold transition-all border-b-2 -mb-px ${
                  activeTab === 'posted'
                    ? 'border-emerald-600 text-emerald-800'
                    : 'border-transparent text-gray-500 hover:text-gray-800 hover:border-gray-300'
                }`}
              >
                <svg className={`w-4 h-4 ${activeTab === 'posted' ? 'text-emerald-600' : 'text-gray-400 group-hover:text-gray-600'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <span>قيود مرحلة</span>
                <span className={`px-2 py-0.5 text-xs font-extrabold rounded-full transition ${
                  activeTab === 'posted'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'bg-emerald-100 text-emerald-700 group-hover:bg-emerald-200'
                }`}>
                  {postedOrders.length + postedExpenses.length + postedInstallmentPayments.length}
                </span>
              </button>
            </div>

            {/* Sub-Tabs: عقود استقدام / مصروفات عهدة */}
            <div className="flex flex-wrap items-center gap-2 mb-5">
              <button
                type="button"
                onClick={() => setSubTab('contracts')}
                className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all border ${
                  subTab === 'contracts'
                    ? 'bg-[#1A4D4F] text-white border-[#1A4D4F] shadow-sm'
                    : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                }`}
              >
                <span>عقود استقدام</span>
                <span className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold ${
                  subTab === 'contracts' ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-700'
                }`}>
                  {activeTab === 'pending'
                    ? pendingOrders.length + pendingInstallmentPayments.length
                    : postedOrders.length + postedInstallmentPayments.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setSubTab('expenses')}
                className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all border ${
                  subTab === 'expenses'
                    ? 'bg-[#1A4D4F] text-white border-[#1A4D4F] shadow-sm'
                    : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                }`}
              >
                <span>مصروفات عهدة</span>
                <span className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold ${
                  subTab === 'expenses' ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-700'
                }`}>
                  {activeTab === 'pending' ? pendingExpenses.length : postedExpenses.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setSubTab('feeds')}
                className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all border ${
                  subTab === 'feeds'
                    ? 'bg-[#1A4D4F] text-white border-[#1A4D4F] shadow-sm'
                    : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                }`}
              >
                <span>تغذية العهدة</span>
                <span className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold ${
                  subTab === 'feeds' ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-700'
                }`}>
                  {activeTab === 'pending' ? pendingFeeds.length : postedFeeds.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setSubTab('foreign_offices')}
                className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all border ${
                  subTab === 'foreign_offices'
                    ? 'bg-[#1A4D4F] text-white border-[#1A4D4F] shadow-sm'
                    : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                }`}
              >
                <span>رسوم المكاتب الخارجية</span>
                <span className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold ${
                  subTab === 'foreign_offices' ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-700'
                }`}>
                  {activeTab === 'pending' ? pendingForeignOfficeFees.length : postedForeignOfficeFees.length}
                </span>
              </button>
            </div>

            {/* Tab Content */}
            <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden">
              {/* Search & Filter Toolbar */}
              <div className="p-4 sm:p-5 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-gray-50/50">
                <div className="relative flex-1 max-w-md">
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder={
                      subTab === 'contracts'
                        ? 'بحث باسم العميل، رقم العقد، رقم القيد، المكتب...'
                        : 'بحث بنوع المصروف، الحساب، رقم العقد، البطاقة، البيان...'
                    }
                    className="w-full pr-10 pl-4 py-2 border border-gray-300 rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-transparent transition"
                  />
                  <div className="absolute right-3 top-2.5 text-gray-400">
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                    </svg>
                  </div>
                </div>

                <div className="flex items-center gap-2 text-xs text-gray-500 font-medium">
                  <span>{subTab === 'contracts' ? 'عدد العقود المعروضة:' : 'عدد المصروفات المعروضة:'}</span>
                  <span className="font-bold text-gray-900 px-2 py-1 bg-white rounded-lg border border-gray-200 shadow-2xs">
                    {subTab === 'contracts'
                      ? `${paginatedContractItems.length} من ${totalCount}`
                      : `${paginatedExpenses.length} من ${totalCount}`}
                  </span>
                </div>
              </div>

              {subTab === 'expenses' && deletedPostedExpenses.length > 0 && (
                <div className="mx-6 mt-5 mb-2 rounded-2xl border border-rose-200 bg-rose-50/70 p-4 space-y-3">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2 text-rose-900 font-bold text-sm">
                      <span>مصروفات مرحّلة تم حذفها من وصل ({deletedPostedExpenses.length})</span>
                    </div>
                    <span className="text-xs text-rose-700">
                      يمكنك حذف القيد المرتبط من دفترة أو إبقاء القيد وإغلاق التنبيه
                    </span>
                  </div>
                  <div className="space-y-2">
                    {deletedPostedExpenses.map((delItem) => {
                      const isNumericJournal = /^\d+$/.test(
                        String(delItem.daftraJournalId || '').trim()
                      );
                      return (
                        <div
                          key={delItem.id}
                          className="bg-white border border-rose-200 rounded-xl px-4 py-3 flex items-center justify-between flex-wrap gap-3 text-sm"
                        >
                          <div className="space-y-0.5">
                            <div className="font-bold text-gray-900 flex items-center gap-2 flex-wrap">
                              <span>#{delItem.originalExpenseId}</span>
                              <span>• {delItem.expenseType}</span>
                              <span className="font-mono text-rose-700">
                                {Number(delItem.amount || 0).toFixed(2)} ر.س
                              </span>
                              <span className="px-2 py-0.5 rounded-full text-xs font-mono font-bold bg-rose-100 text-rose-800 border border-rose-200">
                                قيد دفترة #{delItem.daftraJournalId}
                              </span>
                            </div>
                            <div className="text-xs text-gray-500">
                              حُذف بواسطة: <strong className="text-gray-700">{delItem.deletedBy}</strong>
                              {delItem.contractNumber ? ` • عقد #${delItem.contractNumber}` : ''}
                              {delItem.description ? ` • ${delItem.description}` : ''}
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            {isNumericJournal && (
                              <button
                                type="button"
                                disabled={resolvingDeletedId === delItem.id}
                                onClick={() =>
                                  void handleResolveDeletedExpense(delItem.id, 'delete_from_daftra')
                                }
                                className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50 transition cursor-pointer"
                              >
                                {resolvingDeletedId === delItem.id
                                  ? 'جاري التنفيذ...'
                                  : `حذف القيد (#${delItem.daftraJournalId}) من دفترة`}
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={resolvingDeletedId === delItem.id}
                              onClick={() => void handleResolveDeletedExpense(delItem.id, 'keep')}
                              className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-white border border-gray-300 text-gray-700 hover:bg-gray-100 disabled:opacity-50 transition cursor-pointer"
                            >
                              إبقاء القيد / إغلاق التنبيه
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {subTab === 'foreign_offices' ? (
                loadingForeignOfficeFees ? (
                  <div className="p-12 text-center text-gray-500 flex flex-col items-center justify-center gap-3">
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-teal-700"></div>
                    <span className="text-sm font-medium">جاري تحميل رسوم المكاتب الخارجية...</span>
                  </div>
                ) : filteredForeignOfficeFees.length === 0 ? (
                  <div className="p-16 text-center text-gray-500 flex flex-col items-center gap-3">
                    <p className="font-bold text-gray-700 text-base">
                      {activeTab === 'pending'
                        ? 'لا توجد رسوم مكاتب خارجية بانتظار الترحيل'
                        : 'لا توجد قيود رسوم مكاتب خارجية مرحلة حتى الآن'}
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-right border-collapse">
                      <thead>
                        <tr className="bg-gray-50/80 text-gray-700 text-xs font-bold uppercase tracking-wider border-b border-gray-200">
                          <th className="p-4 w-24">رقم الحركة</th>
                          <th className="p-4">المكتب الخارجي / البيان</th>
                          <th className="p-4">العميل / العقد</th>
                          <th className="p-4">العاملة</th>
                          {activeTab === 'posted' && (
                            <th className="p-4 text-center">رقم القيد بدفترة</th>
                          )}
                          <th className="p-4 text-center">التاريخ</th>
                          <th className="p-4 text-center">المبلغ ($)</th>
                          <th className="p-4 text-center">المبلغ (ر.س)</th>
                          <th className="p-4 text-center">الحالة / الإجراءات</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100 text-sm">
                        {filteredForeignOfficeFees.map((f) => (
                          <tr key={f.id} className="hover:bg-teal-50/30 transition duration-150">
                            <td className="p-4 font-mono font-bold text-gray-900">
                              <span className="px-2 py-1 bg-gray-100 rounded-lg text-xs">#{f.id}</span>
                            </td>
                            <td className="p-4">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-bold text-gray-900">{f.officeName || '—'}</span>
                                <span
                                  className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                                    f.direction === 'debit'
                                      ? 'bg-sky-50 text-sky-800 border-sky-200'
                                      : 'bg-amber-50 text-amber-800 border-amber-200'
                                  }`}
                                >
                                  {f.direction === 'debit' ? 'لنا (مدين)' : 'للمكتب (دائن)'}
                                </span>
                              </div>
                              {f.description && (
                                <div className="text-xs text-gray-500 mt-0.5 max-w-sm whitespace-normal flex flex-col gap-1">
                                  {String(f.description).split('\n').map((line, i) => (
                                    <span
                                      key={i}
                                      className={
                                        i > 0 && line.includes('تم تعديل تاريخ العقد')
                                          ? 'inline-block w-fit text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5'
                                          : ''
                                      }
                                    >
                                      {line}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </td>
                            <td className="p-4">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-gray-800">{f.clientName || '—'}</span>
                                {(f.isRefund || f.milestoneId === 'deportation_refund') && (
                                  <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-orange-100 text-orange-800 border border-orange-300">
                                    مرتجع ترحيل (ضمان)
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                                <span className="text-xs font-mono text-teal-700">
                                  {f.contractNumber || (f.orderId ? `#${f.orderId}` : '—')}
                                </span>
                                {f.invoice && (
                                  <a
                                    href={f.invoice}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-[11px] font-bold text-amber-800 hover:underline"
                                  >
                                    معاينة الإثبات
                                  </a>
                                )}
                              </div>
                            </td>
                            <td className="p-4 text-gray-700">{f.maidName || '—'}</td>
                            {activeTab === 'posted' && (
                              <td className="p-4 text-center">
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-mono font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                  #{f.daftraJournalId || 'مرحل'}
                                </span>
                              </td>
                            )}
                            <td className="p-4 text-center font-mono text-gray-700">
                              {f.date ? new Date(f.date).toLocaleDateString('en-CA', { timeZone: 'Asia/Riyadh' }) : '—'}
                            </td>
                            <td className="p-4 text-center font-mono font-bold text-gray-600" dir="ltr">
                              ${Number(f.amountUsd || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}
                            </td>
                            <td className="p-4 text-center font-mono font-bold text-teal-800">
                              {Number(f.amountSar || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })} ر.س
                            </td>
                            <td className="p-4 text-center">
                              {!f.isJournalPosted ? (
                                <div className="flex flex-col items-center justify-center gap-1.5 w-full max-w-[170px] mx-auto">
                                  <button
                                    type="button"
                                    onClick={() => openForeignOfficeFeeModal(f)}
                                    className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-[#1A4D4F] text-white hover:bg-[#164044] transition shadow-2xs cursor-pointer"
                                  >
                                    <span>مراجعة القيد للترحيل</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openManualExpenseModal({ ...f, isForeignOfficeFee: true, expenseType: `رسوم مكتب خارجي - ${f.officeName || ''}` })}
                                    className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 transition cursor-pointer"
                                  >
                                    <span>تم ترحيله مسبقاً</span>
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => openForeignOfficeFeeModal(f)}
                                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 transition cursor-pointer"
                                >
                                  <span>معاينة القيد المرحل</span>
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              ) : subTab === 'feeds' ? (
                loadingExpenses ? (
                  <div className="p-12 text-center text-gray-500 flex flex-col items-center justify-center gap-3">
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-teal-700"></div>
                    <span className="text-sm font-medium">جاري تحميل حركات تغذية العهدة...</span>
                  </div>
                ) : filteredFeeds.length === 0 ? (
                  <div className="p-16 text-center text-gray-500 flex flex-col items-center gap-3">
                    <p className="font-bold text-gray-700 text-base">
                      {activeTab === 'pending'
                        ? 'لا توجد حركات تغذية عهدة بانتظار الترحيل'
                        : 'لا توجد قيود تغذية عهدة مرحلة حتى الآن'}
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-right border-collapse">
                      <thead>
                        <tr className="bg-gray-50/80 text-gray-700 text-xs font-bold uppercase tracking-wider border-b border-gray-200">
                          <th className="p-4 w-24">رقم الحركة</th>
                          <th className="p-4">حساب الدائن (المصدر)</th>
                          {activeTab === 'posted' && (
                            <th className="p-4 text-center">رقم القيد بدفترة</th>
                          )}
                          <th className="p-4 text-center">التاريخ</th>
                          <th className="p-4">البطاقة المحول إليها</th>
                          <th className="p-4">الموظف</th>
                          <th className="p-4 text-center">المبلغ</th>
                          <th className="p-4 text-center">الحالة / الإجراءات</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100 text-sm">
                        {paginatedFeeds.map((f) => (
                          <tr key={f.id} className="hover:bg-teal-50/30 transition duration-150">
                            <td className="p-4 font-mono font-bold text-gray-900">
                              <span className="px-2 py-1 bg-gray-100 rounded-lg text-xs">#{f.id}</span>
                            </td>
                            <td className="p-4">
                              <div className="font-bold text-gray-900">{f.mainAccount || '—'}</div>
                              {f.description && (
                                <div className="text-xs text-gray-500 mt-0.5 truncate max-w-xs">
                                  {f.description}
                                </div>
                              )}
                            </td>
                            {activeTab === 'posted' && (
                              <td className="p-4 text-center">
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-mono font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                  #{f.daftraJournalId || 'مرحل'}
                                </span>
                              </td>
                            )}
                            <td className="p-4 text-center font-mono text-gray-700">{f.date}</td>
                            <td className="p-4 text-gray-800">{f.expenseCard || '—'}</td>
                            <td className="p-4 text-gray-700">{f.employeeName || '—'}</td>
                            <td className="p-4 text-center font-mono font-bold text-emerald-700">
                              {Number(f.amount || 0).toFixed(2)} ر.س
                            </td>
                            <td className="p-4 text-center">
                              {!f.isJournalPosted ? (
                                <button
                                  type="button"
                                  onClick={() => openFeedModal(f)}
                                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-[#1A4D4F] text-white hover:bg-[#164044] transition shadow-2xs cursor-pointer"
                                >
                                  <span>مراجعة القيد للترحيل</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => openFeedModal(f)}
                                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 transition cursor-pointer"
                                >
                                  <span>معاينة القيد المرحل</span>
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              ) : subTab === 'expenses' ? (
                loadingExpenses ? (
                  <div className="p-12 text-center text-gray-500 flex flex-col items-center justify-center gap-3">
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-teal-700"></div>
                    <span className="text-sm font-medium">جاري تحميل مصروفات العهدة...</span>
                  </div>
                ) : filteredExpenses.length === 0 ? (
                  <div className="p-16 text-center text-gray-500 flex flex-col items-center gap-3">
                    <div className="w-16 h-16 rounded-full bg-gray-100 flex items-center justify-center text-gray-400">
                      <svg className="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                      </svg>
                    </div>
                    <p className="font-bold text-gray-700 text-base">
                      {activeTab === 'pending' ? 'لا توجد مصروفات عهدة بانتظار الترحيل' : 'لا توجد قيود مصروفات مرحلة حتى الآن'}
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-right border-collapse">
                      <thead>
                        <tr className="bg-gray-50/80 text-gray-700 text-xs font-bold uppercase tracking-wider border-b border-gray-200">
                          <th className="p-4 w-24">رقم المصروف</th>
                          <th className="p-4">نوع المصروف</th>
                          {activeTab === 'posted' && (
                            <th className="p-4 text-center">رقم القيد بدفترة</th>
                          )}
                          <th className="p-4 text-center">رقم العقد</th>
                          <th className="p-4 text-center">التاريخ</th>
                          <th className="p-4">بطاقة المصروفات</th>
                          <th className="p-4">الموظف</th>
                          <th className="p-4 text-center">المبلغ</th>
                          <th className="p-4 text-center">المرفق</th>
                          <th className="p-4 text-center">الحالة / الإجراءات</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100 text-sm">
                        {paginatedExpenses.map((exp) => (
                          <tr key={exp.id} className="hover:bg-teal-50/30 transition duration-150">
                            <td className="p-4 font-mono font-bold text-gray-900">
                              <span className="px-2 py-1 bg-gray-100 rounded-lg text-xs">
                                #{exp.id}
                              </span>
                            </td>
                            <td className="p-4">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-bold text-gray-900">{exp.expenseType}</span>
                                {exp.previousDaftraJournalId && !exp.isJournalPosted && (
                                  <span
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900 border border-amber-300"
                                    title={`تم تعديل هذا المصروف بعد ترحيله مسبقاً برقم قيد #${exp.previousDaftraJournalId}`}
                                  >
                                    قيد معدّل (سابقاً #{exp.previousDaftraJournalId})
                                  </span>
                                )}
                              </div>
                              {exp.mainAccount && (
                                <div className="text-[11px] text-gray-500 mt-0.5 flex items-center gap-1">
                                  <span className="w-1.5 h-1.5 rounded-full bg-teal-500 inline-block"></span>
                                  <span>{exp.mainAccount}</span>
                                </div>
                              )}
                            </td>
                            {activeTab === 'posted' && (
                              <td className="p-4 text-center">
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-mono font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                  <svg className="w-3 h-3 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                                  </svg>
                                  #{exp.daftraJournalId || 'مرحل'}
                                </span>
                              </td>
                            )}
                            <td className="p-4 text-center font-mono font-bold text-gray-900">
                              {exp.contractNumber ? (
                                <span className="px-2 py-1 bg-gray-100 rounded-lg text-xs">
                                  #{exp.contractNumber}
                                </span>
                              ) : (
                                <span className="text-gray-300">-</span>
                              )}
                            </td>
                            <td className="p-4 text-center text-xs font-mono font-bold text-gray-700" dir="ltr">
                              {exp.date}
                            </td>
                            <td className="p-4 text-xs font-medium text-gray-700">{exp.expenseCard || '—'}</td>
                            <td className="p-4 text-xs text-gray-600">{exp.employeeName || '—'}</td>
                            <td className="p-4 text-center font-mono font-extrabold text-gray-900 whitespace-nowrap">
                              <span>{Number(exp.amount || 0).toLocaleString()} <span className="text-[11px] text-gray-400 font-sans font-normal">ر.س</span></span>
                            </td>
                            <td className="p-4 text-center">
                              {exp.attachment && exp.attachment !== 'عرض' ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPreviewFileUrl(exp.attachment);
                                    setPreviewFileName(`مرفق مصروف عهدة #${exp.id}`);
                                  }}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg bg-teal-50 text-teal-800 border border-teal-200 hover:bg-teal-100 transition shadow-2xs active:scale-95"
                                >
                                  <svg className="w-3.5 h-3.5 text-teal-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                                  </svg>
                                  <span>معاينة المرفق</span>
                                </button>
                              ) : (
                                <span className="text-gray-400 text-xs font-medium">لا يوجد ملف</span>
                              )}
                            </td>
                            <td className="p-4 text-center">
                              {exp.isJournalPosted ? (
                                <button
                                  type="button"
                                  onClick={() => openExpenseReviewModal(exp)}
                                  className="inline-flex items-center justify-center gap-1.5 w-full max-w-[170px] mx-auto px-3.5 py-2 text-xs font-bold rounded-xl text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 transition shadow-2xs active:scale-95"
                                >
                                  <svg className="w-3.5 h-3.5 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                                  </svg>
                                  <span>معاينة القيد المرحل</span>
                                </button>
                              ) : (
                                <div className="flex flex-col items-center justify-center gap-1.5 w-full max-w-[170px] mx-auto">
                                  <button
                                    type="button"
                                    onClick={() => openExpenseReviewModal(exp)}
                                    className="inline-flex items-center justify-center gap-1.5 w-full px-3.5 py-2 text-xs font-bold rounded-xl text-white bg-[#1A4D4F] hover:bg-[#164044] transition shadow-sm active:scale-95"
                                  >
                                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                                    </svg>
                                    <span>مراجعة القيد للترحيل</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openManualExpenseModal(exp)}
                                    title="نقل إلى قائمة المرحلات بدون إرسال لدفترة (في حال تم ترحيله مسبقاً يدوياً)"
                                    className="inline-flex items-center justify-center gap-1.5 w-full px-3.5 py-2 text-xs font-bold rounded-xl text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 transition shadow-2xs active:scale-95"
                                  >
                                    <svg className="w-3.5 h-3.5 text-emerald-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                                    </svg>
                                    <span>تم ترحيله مسبقاً</span>
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              ) : (
              <>
              {/* Orders Table */}
              {loadingOrders ? (
                <div className="p-12 text-center text-gray-500 flex flex-col items-center justify-center gap-3">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-teal-700"></div>
                  <span className="text-sm font-medium">جاري تحميل البيانات...</span>
                </div>
              ) : combinedContractItems.length === 0 ? (
                <div className="p-12 text-center text-gray-500 flex flex-col items-center justify-center gap-2">
                  <div className="w-12 h-12 rounded-full bg-gray-100 flex items-center justify-center text-gray-400">
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                    </svg>
                  </div>
                  <p className="font-bold text-gray-700 mt-2">
                    {activeTab === 'pending' ? 'لا توجد عقود بانتظار الترحيل' : 'لا توجد قيود مرحلة حتى الآن'}
                  </p>
                  <p className="text-xs text-gray-400">
                    {activeTab === 'pending' ? 'كافة العقود المتاحة تم ترحيلها أو لا توجد نتائج مطابقة لبحثك' : 'عند ترحيل أي قيد إلى دفترة سيظهر في هذا السجل تلقائياً'}
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-right border-collapse">
                    <thead>
                      <tr className="bg-gray-50/80 text-gray-700 text-xs font-bold uppercase tracking-wider border-b border-gray-200">
                        <th className="p-4 w-24">رقم العقد</th>
                        <th className="p-4">العميل</th>
                        <th className="p-4 relative">
                          <div className="inline-flex items-center gap-1.5">
                            <span>العامل / العاملة</span>
                            <div className="relative">
                              <button
                                type="button"
                                onClick={() => setShowGenderFilterMenu((prev) => !prev)}
                                title="تصفية حسب الجنس"
                                className={`p-1.5 rounded-lg transition cursor-pointer ${
                                  orderGenderFilter !== 'all'
                                    ? 'bg-teal-100 text-teal-800 border border-teal-300'
                                    : 'text-gray-600 hover:text-gray-900 hover:bg-gray-200/80'
                                }`}
                              >
                                <svg className="w-4 h-4" fill={orderGenderFilter !== 'all' ? 'currentColor' : 'none'} stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z" />
                                </svg>
                              </button>
                              {showGenderFilterMenu && (
                                <div className="absolute right-0 mt-1.5 w-36 bg-white rounded-xl shadow-xl border border-gray-200 py-1.5 z-30 normal-case font-normal">
                                  {[
                                    { id: 'all' as const, label: 'الكل', icon: null },
                                    {
                                      id: 'female' as const,
                                      label: 'نسائي',
                                      icon: (
                                        <svg className="w-4 h-4 text-rose-600 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
                                          <circle cx="12" cy="9" r="5" />
                                          <path d="M12 14v7" />
                                          <path d="M9 18h6" />
                                        </svg>
                                      ),
                                    },
                                    {
                                      id: 'male' as const,
                                      label: 'رجالي',
                                      icon: (
                                        <svg className="w-4 h-4 text-blue-600 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
                                          <circle cx="10" cy="14" r="5" />
                                          <path d="M19 5l-5.4 5.4" />
                                          <path d="M15 5h4v4" />
                                        </svg>
                                      ),
                                    },
                                  ].map((opt) => (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      onClick={() => {
                                        setOrderGenderFilter(opt.id);
                                        setShowGenderFilterMenu(false);
                                      }}
                                      className={`w-full text-right px-3 py-2 text-xs font-bold flex items-center justify-between hover:bg-teal-50 transition cursor-pointer ${
                                        orderGenderFilter === opt.id ? 'text-teal-800 bg-teal-50/80' : 'text-gray-700'
                                      }`}
                                    >
                                      <span className="inline-flex items-center gap-2">
                                        <span>{opt.label}</span>
                                        {opt.icon}
                                      </span>
                                      {orderGenderFilter === opt.id && (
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
                        {activeTab === 'posted' ? (
                          <>
                            <th className="p-4 text-center">رقم القيد بدفترة</th>
                            <th className="p-4 text-center">تاريخ الترحيل</th>
                          </>
                        ) : (
                          <th className="p-4">حالة الحجز</th>
                        )}
                        <th className="p-4 text-center">المبلغ بدون ضريبة</th>
                        <th className="p-4 text-center">قيمة الضريبة</th>
                        <th className="p-4 text-center">المبلغ الإجمالي</th>
                        <th className="p-4 text-center">ملف العقد</th>
                        <th className="p-4 text-center">الحالة / الإجراءات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 text-sm">
                      {paginatedContractItems.map((item) => {
                        if (item.itemType === 'payment') {
                          const p = item.data;
                          return (
                            <tr key={`pay-${p.id}`} className="hover:bg-teal-50/30 transition duration-150">
                              <td className="p-4 font-mono font-bold text-gray-900">
                                <span className="px-2 py-1 bg-gray-100 rounded-lg text-xs">
                                  #{p.contractNumber || p.orderId}
                                </span>
                                <div className="font-sans text-[11px] font-semibold text-gray-800 mt-1 whitespace-nowrap">
                                  سداد الدفعة {p.installmentNumber} (القيد 5)
                                </div>
                              </td>
                              <td className="p-4">
                                <div className="font-bold text-gray-900">{p.ClientName || '-'}</div>
                                {p.officeName && (
                                  <div className="text-[11px] text-gray-500 mt-0.5 flex items-center gap-1">
                                    <span className="w-1.5 h-1.5 rounded-full bg-teal-500 inline-block"></span>
                                    <span>{p.officeName}</span>
                                  </div>
                                )}
                              </td>
                              <td className="p-4">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-semibold text-gray-800 text-xs sm:text-sm">
                                    {p.workerName || 'غير محدد'}
                                  </span>
                                  <span title="أنثى (دفعة عقد)" className="inline-flex items-center text-rose-600 shrink-0">
                                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
                                      <circle cx="12" cy="9" r="5" />
                                      <path d="M12 14v7" />
                                      <path d="M9 18h6" />
                                    </svg>
                                  </span>
                                </div>
                              </td>
                              {activeTab === 'posted' ? (
                                <>
                                  <td className="p-4 text-center">
                                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-mono font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                      #{p.daftraJournalId || 'مرحل'}
                                    </span>
                                  </td>
                                  <td className="p-4 text-center text-xs font-mono font-bold text-gray-700" dir="ltr">
                                    {p.journalPostedAt ? (() => {
                                      const d = new Date(p.journalPostedAt);
                                      return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
                                    })() : '-'}
                                  </td>
                                </>
                              ) : (
                                <td className="p-4 text-right">
                                  <div className="text-[11px] text-gray-400 font-medium">سداد دفعة عقد</div>
                                  <div className="text-xs font-bold text-teal-800 mt-0.5 truncate max-w-[180px]" title={p.notes}>
                                    {p.notes || `الدفعة ${p.installmentNumber}`}
                                  </div>
                                </td>
                              )}
                              <td className="p-4 text-center font-mono text-gray-300">-</td>
                              <td className="p-4 text-center font-mono text-gray-300">-</td>
                              <td className="p-4 text-center font-mono font-extrabold text-gray-900">
                                <span>{Number(p.amount || 0).toLocaleString()} <span className="text-[11px] text-gray-400 font-sans">ر.س</span></span>
                              </td>
                              <td className="p-4 text-center">
                                {p.transferReceipt ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setPreviewFileUrl(p.transferReceipt);
                                      setPreviewFileName(`إيصال الحوالة - الدفعة ${p.installmentNumber}`);
                                    }}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg bg-teal-50 text-teal-800 border border-teal-200 hover:bg-teal-100 transition shadow-2xs active:scale-95 cursor-pointer"
                                  >
                                    <span>معاينة الإيصال</span>
                                  </button>
                                ) : (
                                  <span className="text-gray-400 text-xs font-medium">لا يوجد ملف</span>
                                )}
                              </td>
                              <td className="p-4 text-center">
                                {p.isJournalPosted ? (
                                  <button
                                    type="button"
                                    onClick={() => openInstallmentPaymentModal(p)}
                                    className="inline-flex items-center justify-center gap-1.5 w-full max-w-[170px] mx-auto px-3.5 py-2 text-xs font-bold rounded-xl text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 transition shadow-2xs active:scale-95 cursor-pointer"
                                  >
                                    <span>معاينة القيد المرحل</span>
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => openInstallmentPaymentModal(p)}
                                    className="inline-flex items-center justify-center gap-1.5 w-full max-w-[170px] mx-auto px-3.5 py-2 text-xs font-bold rounded-xl text-white bg-[#1A4D4F] hover:bg-[#164044] transition shadow-2xs active:scale-95 cursor-pointer"
                                  >
                                    <span>مراجعة القيد للترحيل</span>
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        }
                        const order = item.data;
                        return (
                        <tr key={order.id} className="hover:bg-teal-50/30 transition duration-150">
                          <td className="p-4 font-mono font-bold text-gray-900">
                            <span className="px-2 py-1 bg-gray-100 rounded-lg text-xs">
                              #{order.arrivals?.[0]?.InternalmusanedContract?.trim() || order.id}
                            </span>
                            {order.isInstallmentFemaleOrder && (
                              <div className="font-sans text-[11px] font-semibold text-gray-800 mt-1 whitespace-nowrap">
                                عقد متعدد الدفعات
                              </div>
                            )}
                          </td>
                          <td className="p-4">
                            <div className="font-bold text-gray-900">{order.ClientName || '-'}</div>
                            {order.officeName && (
                              <div className="text-[11px] text-gray-500 mt-0.5 flex items-center gap-1">
                                <span className="w-1.5 h-1.5 rounded-full bg-teal-500 inline-block"></span>
                                <span>{order.officeName}</span>
                              </div>
                            )}
                            {activeTab === 'pending' && order.isMaleOrder && (order.isJournalPosted || order.isSecondJournalPosted) && (
                              <div className="mt-1 mr-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                                مرحل جزئياً (1/2)
                              </div>
                            )}
                            {activeTab === 'pending' &&
                              order.isInstallmentFemaleOrder &&
                              (order.isJournalPosted || order.isSecondJournalPosted || order.isThirdJournalPosted || order.isFourthJournalPosted) && (
                                <div className="mt-1 mr-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                                  مرحل جزئياً (
                                  {[
                                    order.isJournalPosted,
                                    order.isSecondJournalPosted,
                                    order.isThirdJournalPosted,
                                    order.isFourthJournalPosted,
                                  ].filter(Boolean).length}
                                  /{Number(order.PromissoryNoteAmount || 0) > 0 ? 4 : 3})
                                </div>
                              )}
                          </td>
                          <td className="p-4">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-gray-800 text-xs sm:text-sm">
                                {order.workerName || 'غير محدد'}
                              </span>
                              {order.isMaleOrder ? (
                                <span title="ذكر (عقد رجالي - قيدان)" className="inline-flex items-center text-blue-600 shrink-0">
                                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
                                    <circle cx="10" cy="14" r="5" />
                                    <path d="M19 5l-5.4 5.4" />
                                    <path d="M15 5h4v4" />
                                  </svg>
                                </span>
                              ) : (
                                <span title="أنثى (عقد نسائي)" className="inline-flex items-center text-rose-600 shrink-0">
                                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
                                    <circle cx="12" cy="9" r="5" />
                                    <path d="M12 14v7" />
                                    <path d="M9 18h6" />
                                  </svg>
                                </span>
                              )}
                            </div>
                          </td>
                          {activeTab === 'posted' ? (
                            <>
                              <td className="p-4 text-center">
                                <div className="flex flex-col items-center gap-1">
                                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-mono font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                    <svg className="w-3 h-3 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                                    </svg>
                                    #{order.daftraJournalId || 'مرحل'}
                                  </span>
                                  {order.isMaleOrder && order.secondDaftraJournalId && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-mono font-bold bg-blue-50 text-blue-800 border border-blue-200">
                                      قيد 2: #{order.secondDaftraJournalId}
                                    </span>
                                  )}
                                  {order.isInstallmentFemaleOrder && (
                                    <>
                                      {order.secondDaftraJournalId && (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-mono font-bold bg-purple-50 text-purple-800 border border-purple-200">
                                          قيد 2: #{order.secondDaftraJournalId}
                                        </span>
                                      )}
                                      {order.thirdDaftraJournalId && (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-mono font-bold bg-purple-50 text-purple-800 border border-purple-200">
                                          قيد 3: #{order.thirdDaftraJournalId}
                                        </span>
                                      )}
                                      {order.fourthDaftraJournalId && (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-mono font-bold bg-purple-50 text-purple-800 border border-purple-200">
                                          قيد 4: #{order.fourthDaftraJournalId}
                                        </span>
                                      )}
                                    </>
                                  )}
                                </div>
                              </td>
                              <td className="p-4 text-center text-xs font-mono font-bold text-gray-700" dir="ltr">
                                {order.journalPostedAt ? (() => {
                                  const d = new Date(order.journalPostedAt);
                                  const y = d.getFullYear();
                                  const m = String(d.getMonth() + 1).padStart(2, '0');
                                  const day = String(d.getDate()).padStart(2, '0');
                                  return `${y}/${m}/${day}`;
                                })() : '-'}
                              </td>
                            </>
                          ) : (
                            <td className="p-4 text-right">
                              {(() => {
                                const statusText = translateBookingStatus(order.bookingstatus, order) || 'غير متوفر';
                                const statusParts = statusText.split('، ');
                                return (
                                  <div>
                                    {statusParts.map((part, index) => (
                                      <div
                                        key={index}
                                        className={
                                          index === 0 && statusParts.length > 1
                                            ? "text-[11px] text-gray-400 font-medium"
                                            : "text-xs font-bold text-teal-800 mt-0.5"
                                        }
                                      >
                                        {part}
                                      </div>
                                    ))}
                                  </div>
                                );
                              })()}
                            </td>
                          )}
                          <td className="p-4 text-center font-mono font-medium text-gray-700">
                            {order.AmountWithoutTax != null ? (
                              <span>{Number(order.AmountWithoutTax).toLocaleString()} <span className="text-[11px] text-gray-400 font-sans">ر.س</span></span>
                            ) : (
                              <span className="text-gray-300">-</span>
                            )}
                          </td>
                          <td className="p-4 text-center font-mono font-medium text-amber-700">
                            {order.TaxAmount != null ? (
                              <span>{Number(order.TaxAmount).toLocaleString()} <span className="text-[11px] text-gray-400 font-sans">ر.س</span></span>
                            ) : (
                              <span className="text-gray-300">-</span>
                            )}
                          </td>
                          <td className="p-4 text-center font-mono font-extrabold text-gray-900">
                            <span>{Number(order.Total).toLocaleString()} <span className="text-[11px] text-gray-400 font-sans">ر.س</span></span>
                          </td>
                          <td className="p-4 text-center">
                            {order.contract ? (
                              <button
                                onClick={() => {
                                  setPreviewFileUrl(order.contract);
                                  setPreviewFileName(`عقد العميل ${order.ClientName || order.id}`);
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg bg-teal-50 text-teal-800 border border-teal-200 hover:bg-teal-100 transition shadow-2xs active:scale-95"
                              >
                                <svg className="w-3.5 h-3.5 text-teal-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                                </svg>
                                <span>معاينة العقد</span>
                              </button>
                            ) : (
                              <span className="text-gray-400 text-xs font-medium">لا يوجد ملف</span>
                            )}
                          </td>
                          <td className="p-4 text-center">
                            {order.isJournalPosted ? (
                              <button
                                onClick={() => openReviewModal(order)}
                                className="inline-flex items-center justify-center gap-1.5 w-full max-w-[170px] mx-auto px-3.5 py-2 text-xs font-bold rounded-xl text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 transition shadow-2xs active:scale-95"
                              >
                                <svg className="w-3.5 h-3.5 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                                </svg>
                                <span>معاينة القيد المرحل</span>
                              </button>
                            ) : (
                              <div className="flex flex-col items-center justify-center gap-1.5 w-full max-w-[170px] mx-auto">
                                <button
                                  onClick={() => openReviewModal(order)}
                                  className="inline-flex items-center justify-center gap-1.5 w-full px-3.5 py-2 text-xs font-bold rounded-xl text-white bg-[#1A4D4F] hover:bg-[#164044] transition shadow-sm active:scale-95"
                                >
                                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                                  </svg>
                                  <span>مراجعة القيد للترحيل</span>
                                </button>
                                <button
                                  onClick={() => openManualModal(order)}
                                  title="نقل إلى قائمة المرحلات بدون إرسال لدفترة (في حال تم ترحيله مسبقاً يدوياً)"
                                  className="inline-flex items-center justify-center gap-1.5 w-full px-3.5 py-2 text-xs font-bold rounded-xl text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 transition shadow-2xs active:scale-95"
                                >
                                  <svg className="w-3.5 h-3.5 text-emerald-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                                  </svg>
                                  <span>تم ترحيله مسبقاً</span>
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              </>
              )}

              {/* Comprehensive Pagination & Footer Toolbar */}
              {((subTab === 'contracts' && !loadingOrders && combinedContractItems.length > 0) ||
                (subTab === 'expenses' && !loadingExpenses && filteredExpenses.length > 0)) && (
                <div className="flex flex-col md:flex-row items-center justify-between gap-3 p-3.5 bg-gray-50/70 border-t border-gray-200 text-xs text-gray-700 select-none">
                  {/* Record count info & Page size selector */}
                  <div className="flex items-center gap-3 flex-wrap">
                    {totalCount === 0 ? (
                      <span className="text-gray-500 font-medium">لا توجد سجلات</span>
                    ) : totalPages <= 1 ? (
                      <span className="text-gray-700 font-medium">
                        إجمالي النتائج:{' '}
                        <span className="font-bold text-[#1A4D4F] font-mono text-sm" dir="ltr">
                          {totalCount}
                        </span>{' '}
                        {subTab === 'contracts'
                          ? totalCount === 1
                            ? 'عقد'
                            : totalCount === 2
                            ? 'عقدان'
                            : totalCount <= 10
                            ? 'عقود'
                            : 'عقد'
                          : 'مصروف'}
                      </span>
                    ) : (
                      <span className="text-gray-700 font-medium">
                        عرض{' '}
                        <span className="font-bold text-gray-900 font-mono" dir="ltr">
                          {(currentPage - 1) * pageSize + 1}
                        </span>{' '}
                        -{' '}
                        <span className="font-bold text-gray-900 font-mono" dir="ltr">
                          {Math.min(currentPage * pageSize, totalCount)}
                        </span>{' '}
                        من إجمالي{' '}
                        <span className="font-bold text-[#1A4D4F] font-mono text-sm" dir="ltr">
                          {totalCount}
                        </span>{' '}
                        {subTab === 'contracts' ? 'عقد' : 'مصروف'}
                      </span>
                    )}

                    <div className="flex items-center gap-2 border-r border-gray-200 pr-3 mr-1">
                      <span className="text-gray-500">لكل صفحة:</span>
                      <div className="relative inline-flex items-center">
                        <select
                          value={pageSize}
                          onChange={(e) => {
                            setPageSize(Number(e.target.value));
                            setCurrentPage(1);
                          }}
                          className="appearance-none bg-white border border-gray-300 rounded-lg pr-3 pl-7 py-1 text-xs font-bold text-gray-800 focus:outline-none focus:ring-1 focus:ring-teal-600 cursor-pointer shadow-2xs hover:border-gray-400 transition-colors"
                        >
                          <option value={10}>10</option>
                          <option value={15}>15</option>
                          <option value={25}>25</option>
                          <option value={50}>50</option>
                          <option value={100}>100</option>
                        </select>
                        <div className="absolute left-2 inset-y-0 flex items-center pointer-events-none text-gray-400">
                          <ChevronDown className="w-3.5 h-3.5" />
                        </div>
                      </div>
                    </div>

                    {totalPages > 1 && (
                      <span className="text-gray-400 border-r border-gray-200 pr-3 mr-1">
                        صفحة <span className="font-bold font-mono text-gray-800" dir="ltr">{currentPage}</span> من <span className="font-bold font-mono text-gray-800" dir="ltr">{totalPages}</span>
                      </span>
                    )}
                  </div>

                  {/* Pagination buttons */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {/* First Page */}
                    <button
                      disabled={currentPage <= 1}
                      onClick={() => setCurrentPage(1)}
                      className="w-8 h-8 flex items-center justify-center rounded-lg border border-gray-200 bg-white hover:bg-gray-100 disabled:opacity-40 disabled:hover:bg-white text-gray-700 transition-all cursor-pointer disabled:cursor-not-allowed shadow-2xs"
                      title="الصفحة الأولى"
                    >
                      <ChevronsRight className="w-4 h-4" />
                    </button>

                    {/* Previous Page */}
                    <button
                      disabled={currentPage <= 1}
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      className="h-8 px-2.5 flex items-center gap-1 rounded-lg border border-gray-200 bg-white hover:bg-gray-100 disabled:opacity-40 disabled:hover:bg-white text-gray-700 font-bold transition-all cursor-pointer disabled:cursor-not-allowed shadow-2xs"
                      title="الصفحة السابقة"
                    >
                      <ChevronRight className="w-4 h-4" />
                      <span className="hidden sm:inline">السابق</span>
                    </button>

                    {/* Numeric Page Buttons */}
                    <div className="flex items-center gap-1">
                      {Array.from({ length: totalPages }, (_, i) => i + 1)
                        .filter((p) => {
                          if (totalPages <= 7) return true;
                          return (
                            p === 1 ||
                            p === totalPages ||
                            Math.abs(p - currentPage) <= 1
                          );
                        })
                        .map((p, idx, arr) => {
                          const prev = arr[idx - 1];
                          const showEllipsis = prev && p - prev > 1;

                          return (
                            <React.Fragment key={p}>
                              {showEllipsis && (
                                <span className="px-1 text-gray-400 font-mono font-bold select-none">...</span>
                              )}
                              <button
                                onClick={() => setCurrentPage(p)}
                                className={`min-w-[32px] h-8 px-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                  p === currentPage
                                    ? 'bg-[#1A4D4F] text-white border border-[#164044] shadow-2xs'
                                    : 'bg-white text-gray-700 border border-gray-200 hover:bg-gray-100 hover:border-gray-300'
                                }`}
                              >
                                {p}
                              </button>
                            </React.Fragment>
                          );
                        })}
                    </div>

                    {/* Next Page */}
                    <button
                      disabled={currentPage >= totalPages}
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                      className="h-8 px-2.5 flex items-center gap-1 rounded-lg border border-gray-200 bg-white hover:bg-gray-100 disabled:opacity-40 disabled:hover:bg-white text-gray-700 font-bold transition-all cursor-pointer disabled:cursor-not-allowed shadow-2xs"
                      title="الصفحة التالية"
                    >
                      <span className="hidden sm:inline">التالي</span>
                      <ChevronLeft className="w-4 h-4" />
                    </button>

                    {/* Last Page */}
                    <button
                      disabled={currentPage >= totalPages}
                      onClick={() => setCurrentPage(totalPages)}
                      className="w-8 h-8 flex items-center justify-center rounded-lg border border-gray-200 bg-white hover:bg-gray-100 disabled:opacity-40 disabled:hover:bg-white text-gray-700 transition-all cursor-pointer disabled:cursor-not-allowed shadow-2xs"
                      title="الصفحة الأخيرة"
                    >
                      <ChevronsLeft className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>

          </main>
        </div>

        {isModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/60 backdrop-blur-sm" dir="rtl">
            <div className="rounded-2xl bg-white shadow-2xl border border-gray-100 max-w-[96vw] xl:max-w-7xl w-full max-h-[94vh] overflow-hidden flex flex-col transition-all">
              
              {/* Modal Header */}
              <div className="px-5 py-3 bg-gradient-to-r from-gray-50 via-teal-50/20 to-white border-b border-gray-200 flex items-center justify-between flex-wrap gap-2 shrink-0">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#1A4D4F] text-white flex items-center justify-center shadow-sm">
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01" />
                    </svg>
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-xl font-bold text-gray-900">
                        مراجعة وترحيل قيد العقد #{selectedOrder?.arrivals?.[0]?.InternalmusanedContract?.trim() || selectedOrder?.id}
                      </h2>
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-teal-100 text-teal-800 border border-teal-200">
                        دفترة ERP
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-xs text-gray-500 mt-1 flex-wrap">
                      <span>العميل: <strong className="text-gray-800">{selectedOrder?.ClientName || '-'}</strong></span>
                      {selectedOrder?.arrivals?.[0]?.InternalmusanedContract && (
                        <span>• رقم عقد إدارة المكاتب: <strong className="text-gray-800 font-mono">{selectedOrder.arrivals[0].InternalmusanedContract}</strong></span>
                      )}
                      {selectedOrder?.officeName && (
                        <span>• المكتب: <strong className="text-gray-800">{selectedOrder.officeName}</strong></span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  {selectedOrder?.isInstallmentFemaleOrder ? (
                    (() => {
                      const activeHeaderEntry =
                        installmentEntries.find((e) => e.step === installmentModalStep) || installmentEntries[0];
                      if (!activeHeaderEntry || activeHeaderEntry.attachmentUrls.length === 0) return null;
                      return activeHeaderEntry.attachmentUrls.map((url, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            setPreviewFileUrl(url);
                            setPreviewFileName(activeHeaderEntry.attachmentLabels[idx] || `مرفق ${idx + 1}`);
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl bg-teal-50 text-teal-800 border border-teal-200 hover:bg-teal-100 transition shadow-2xs active:scale-95 cursor-pointer"
                        >
                          <svg className="w-4 h-4 text-teal-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                          </svg>
                          <span>{activeHeaderEntry.attachmentLabels[idx] || `معاينة المرفق ${idx + 1}`}</span>
                        </button>
                      ));
                    })()
                  ) : (
                    selectedOrder?.contract && (
                      <button
                        onClick={() => {
                          setPreviewFileUrl(selectedOrder.contract);
                          setPreviewFileName(`عقد العميل ${selectedOrder.ClientName || selectedOrder.id}`);
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl bg-teal-50 text-teal-800 border border-teal-200 hover:bg-teal-100 transition shadow-2xs active:scale-95"
                      >
                        <svg className="w-4 h-4 text-teal-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                        </svg>
                        <span>معاينة ملف العقد</span>
                      </button>
                    )
                  )}
                  <button
                    onClick={() => setIsModalOpen(false)}
                    className="p-2 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-xl transition"
                    title="إغلاق"
                  >
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>
              </div>

              {/* Modal Body */}
              <div className="p-6 overflow-y-auto flex-1 min-h-0 flex flex-col gap-5">
                
                {/* Multi-Step Stepper for Installment Female Contracts (4 Steps) */}
                {selectedOrder?.isInstallmentFemaleOrder ? (
                  (() => {
                    const activeEntry =
                      installmentEntries.find((e) => e.step === installmentModalStep) || installmentEntries[0];
                    if (!activeEntry) return null;
                    const activeStepPosted = isInstallmentStepPosted(selectedOrder, activeEntry.step);
                    const activeStepJournalId = getInstallmentStepJournalId(selectedOrder, activeEntry.step);
                    const totalDebit = activeEntry.lines.reduce((s, l) => s + (parseFloat(String(l.debit)) || 0), 0);
                    const totalCredit = activeEntry.lines.reduce((s, l) => s + (parseFloat(String(l.credit)) || 0), 0);
                    const isBalanced = Math.abs(totalDebit - totalCredit) <= 0.05;

                    return (
                      <>
                        <div className="shrink-0 grid grid-cols-2 lg:grid-cols-4 gap-2 bg-gray-100/80 p-1.5 rounded-2xl border border-gray-200">
                          {installmentEntries.map((s) => {
                            const isActive = installmentModalStep === s.step;
                            const isPosted = isInstallmentStepPosted(selectedOrder, s.step);
                            const jId = getInstallmentStepJournalId(selectedOrder, s.step);
                            return (
                              <button
                                key={s.step}
                                type="button"
                                onClick={() => setInstallmentModalStep(s.step)}
                                className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                                  isActive
                                    ? 'bg-[#1A4D4F] text-white shadow-sm'
                                    : 'bg-white text-gray-700 hover:bg-gray-50 border border-gray-200'
                                }`}
                              >
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span
                                    className={`inline-flex items-center justify-center w-5 h-5 rounded-full text-[11px] font-extrabold shrink-0 ${
                                      isActive ? 'bg-white text-[#1A4D4F]' : 'bg-gray-200 text-gray-700'
                                    }`}
                                  >
                                    {s.step}
                                  </span>
                                  <span className="truncate">{s.title}</span>
                                </div>
                                {isPosted && (
                                  <span
                                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                                      isActive
                                        ? 'bg-emerald-400/20 text-emerald-100 border border-emerald-300/40'
                                        : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                    }`}
                                  >
                                    ✓ {jId ? `#${jId}` : 'مرحل'}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>

                        {activeStepPosted && (
                          <div className="shrink-0 bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex items-center gap-3 text-emerald-900 font-bold text-sm">
                            <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                              </svg>
                            </div>
                            <div>
                              <p className="text-emerald-800 text-base">تم ترحيل القيد {activeEntry.step} مسبقاً إلى دفترة ERP بنجاح</p>
                              <p className="text-xs text-emerald-600 font-normal mt-0.5">
                                رقم القيد بدفترة: <strong className="font-mono text-emerald-900">#{activeStepJournalId || '-'}</strong>
                              </p>
                            </div>
                          </div>
                        )}

                        {/* Classic Date / Currency / Description Card */}
                        <div className="shrink-0 bg-gray-50/80 rounded-2xl p-4 sm:p-5 border border-gray-200 grid grid-cols-1 lg:grid-cols-12 gap-4">
                          <div className="lg:col-span-5 flex flex-col gap-3">
                            <div>
                              <label className="block text-xs font-bold text-gray-700 mb-1.5">تاريخ القيد</label>
                              <div
                                onClick={(e) => {
                                  const input = e.currentTarget.querySelector('input[type="date"]');
                                  if (input) { try { (input as any).showPicker?.(); } catch {} }
                                }}
                                className="relative w-full px-3.5 py-2.5 border border-gray-300 rounded-xl bg-white text-sm text-gray-800 font-medium flex items-center justify-between cursor-pointer select-none focus-within:ring-2 focus-within:ring-teal-600 focus-within:border-transparent transition shadow-2xs"
                              >
                                <span dir="ltr" className="font-mono tracking-wide pointer-events-none">
                                  {activeEntry.date ? (() => {
                                    const parts = activeEntry.date.split('-');
                                    return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : activeEntry.date;
                                  })() : 'DD/MM/YYYY'}
                                </span>
                                <svg className="w-4 h-4 text-gray-500 shrink-0 pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                                </svg>
                                <input
                                  type="date"
                                  lang="en"
                                  value={activeEntry.date}
                                  onClick={(e) => { try { (e.currentTarget as any).showPicker?.(); } catch {} }}
                                  onChange={(e) => updateInstallmentEntryField(activeEntry.step, 'date', e.target.value)}
                                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                                />
                              </div>
                            </div>
                            <div>
                              <label className="block text-xs font-bold text-gray-700 mb-1.5">عملة القيد</label>
                              <div className="w-full px-3.5 py-2.5 border border-gray-300 rounded-xl bg-gray-100/70 text-sm font-semibold text-gray-700 flex items-center justify-between">
                                <span>ريال سعودي (SAR)</span>
                                <span className="text-xs px-2 py-0.5 rounded bg-white border border-gray-200 font-mono text-gray-500">SAR</span>
                              </div>
                            </div>
                          </div>
                          <div className="lg:col-span-7 flex flex-col">
                            <label className="block text-xs font-bold text-gray-700 mb-1.5">الوصف العام للقيد</label>
                            <textarea
                              rows={3}
                              value={activeEntry.notes}
                              onChange={(e) => updateInstallmentEntryField(activeEntry.step, 'notes', e.target.value)}
                              placeholder="أدخل وصف أو ملاحظات القيد المحاسبي..."
                              className="w-full flex-1 p-3 border border-gray-300 rounded-xl bg-white text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-transparent transition shadow-2xs resize-none"
                            ></textarea>
                          </div>
                        </div>

                        {/* Classic Journal Table */}
                        <div className="shrink-0 rounded-2xl border border-gray-200 overflow-hidden shadow-2xs bg-white">
                          <div className="overflow-x-visible">
                            <table className="w-full text-right border-collapse">
                              <thead>
                                <tr className="bg-gray-50/90 text-gray-700 text-xs font-bold uppercase tracking-wider border-b border-gray-200">
                                  <th className="p-3.5 w-[28%]">
                                    <div className="flex items-center justify-between gap-2">
                                      <span>اسم الحساب <span className="text-red-500">*</span></span>
                                      {!activeEntry.lines.find((l) => l.type.includes('client'))?.account_id && (
                                        <button
                                          type="button"
                                          onClick={() => openCreateAccountModal()}
                                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-lg bg-teal-50 text-teal-800 border border-teal-300 hover:bg-teal-100 transition shadow-2xs"
                                        >
                                          <span className="text-sm leading-none">+</span>
                                          <span>إنشاء حساب العميل</span>
                                        </button>
                                      )}
                                    </div>
                                  </th>
                                  <th className="p-3.5 w-[24%]">الوصف والبيان</th>
                                  <th className="p-3.5 w-[28%]">
                                    <div className="flex items-center justify-between gap-2">
                                      <span>مركز التكلفة</span>
                                      {!activeEntry.lines[0]?.cost_center_id && (
                                        <button
                                          type="button"
                                          onClick={() => openCreateCostCenterModal()}
                                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-lg bg-teal-50 text-teal-800 border border-teal-300 hover:bg-teal-100 transition shadow-2xs"
                                        >
                                          <span className="text-sm leading-none">+</span>
                                          <span>إنشاء مركز التكلفة</span>
                                        </button>
                                      )}
                                    </div>
                                  </th>
                                  <th className="p-3.5 w-[10%] text-center">مدين <span className="text-red-500">*</span></th>
                                  <th className="p-3.5 w-[10%] text-center">دائن <span className="text-red-500">*</span></th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-gray-100 text-sm">
                                {activeEntry.lines.map((line) => (
                                  <tr key={line.id} className="hover:bg-teal-50/20 transition">
                                    <td className="p-3 align-middle">
                                      <Select
                                        options={accountOptions}
                                        value={accountOptions.find((opt: any) => String(opt.value) === String(line.account_id)) || null}
                                        onChange={(opt: any) => updateInstallmentLine(activeEntry.step, line.id, 'account_id', opt?.value || '')}
                                        placeholder="اختر الحساب..."
                                        isSearchable
                                        menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
                                        styles={{
                                          control: (base: any) => ({ ...base, minHeight: '48px', borderRadius: '0.75rem', borderColor: '#d1d5db' }),
                                          menuPortal: (base: any) => ({ ...base, zIndex: 9999 }),
                                        }}
                                      />
                                    </td>
                                    <td className="p-3 align-middle">
                                      <textarea
                                        rows={2}
                                        value={line.notes}
                                        onChange={(e) => updateInstallmentLine(activeEntry.step, line.id, 'notes', e.target.value)}
                                        className="w-full h-[48px] px-3 py-1.5 border border-gray-300 rounded-xl text-xs leading-snug bg-white focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-transparent resize-none"
                                      />
                                    </td>
                                    <td className="p-3 align-middle">
                                      <Select
                                        options={costCenterOptions}
                                        value={costCenterOptions.find((opt: any) => String(opt.value) === String(line.cost_center_id)) || null}
                                        onChange={(opt: any) => updateInstallmentLine(activeEntry.step, line.id, 'cost_center_id', opt?.value || '')}
                                        placeholder="مركز التكلفة..."
                                        isSearchable
                                        isClearable
                                        menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
                                        styles={{
                                          control: (base: any) => ({ ...base, minHeight: '48px', borderRadius: '0.75rem', borderColor: '#d1d5db' }),
                                          menuPortal: (base: any) => ({ ...base, zIndex: 9999 }),
                                        }}
                                      />
                                    </td>
                                    <td className="p-3 align-middle text-center">
                                      <input
                                        type="text"
                                        inputMode="decimal"
                                        dir="ltr"
                                        value={line.debit}
                                        onChange={(e) => updateInstallmentLine(activeEntry.step, line.id, 'debit', cleanAmountInput(e.target.value))}
                                        className="w-full h-[48px] px-2.5 border border-gray-300 rounded-xl text-center font-mono text-sm font-bold text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                                      />
                                    </td>
                                    <td className="p-3 align-middle text-center">
                                      <input
                                        type="text"
                                        inputMode="decimal"
                                        dir="ltr"
                                        value={line.credit}
                                        onChange={(e) => updateInstallmentLine(activeEntry.step, line.id, 'credit', cleanAmountInput(e.target.value))}
                                        className="w-full h-[48px] px-2.5 border border-gray-300 rounded-xl text-center font-mono text-sm font-bold text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                                      />
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                              <tfoot className="bg-gray-50/90 border-t-2 border-gray-200">
                                <tr>
                                  <td colSpan={3} className="p-3.5 text-left font-bold text-gray-700">
                                    <div className="flex items-center justify-between">
                                      <span className="text-xs text-gray-500 font-medium">إجمالي القيد {activeEntry.step}</span>
                                      <span
                                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold"
                                        style={isBalanced ? {
                                          backgroundColor: '#ECFDF5',
                                          color: '#065F46',
                                          border: '1.5px solid #6EE7B7'
                                        } : {
                                          backgroundColor: '#FEF2F2',
                                          color: '#B91C1C',
                                          border: '1.5px solid #FCA5A5'
                                        }}
                                      >
                                        {isBalanced ? `✓ القيد متزن (0.00 ر.س)` : `يوجد فرق: ${Math.abs(totalDebit - totalCredit).toFixed(2)} ر.س`}
                                      </span>
                                    </div>
                                  </td>
                                  <td className="p-3.5 text-center font-mono text-base font-extrabold text-gray-900 border-l border-gray-200">
                                    {totalDebit.toFixed(2)}
                                  </td>
                                  <td className="p-3.5 text-center font-mono text-base font-extrabold text-gray-900">
                                    {totalCredit.toFixed(2)}
                                  </td>
                                </tr>
                              </tfoot>
                            </table>
                          </div>
                        </div>
                      </>
                    );
                  })()
                ) : (
                <>
                {/* Multi-Step Stepper for Male Contracts */}
                {selectedOrder?.isMaleOrder && (
                  <div className="shrink-0 grid grid-cols-2 gap-3 bg-gray-100/80 p-1.5 rounded-2xl border border-gray-200">
                    {[
                      {
                        step: 1 as const,
                        title: 'الخطوة 1: قيد الإيراد والعميل',
                        posted: Boolean(selectedOrder?.isJournalPosted),
                        journalId: selectedOrder?.daftraJournalId,
                      },
                      {
                        step: 2 as const,
                        title: 'الخطوة 2: تسوية المكتب الخارجي (2950 ر.س)',
                        posted: Boolean(selectedOrder?.isSecondJournalPosted),
                        journalId: selectedOrder?.secondDaftraJournalId,
                      },
                    ].map((s) => {
                      const isActive = maleModalStep === s.step;
                      return (
                        <button
                          key={s.step}
                          type="button"
                          onClick={() => setMaleModalStep(s.step)}
                          className={`flex items-center justify-between gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                            isActive
                              ? 'bg-[#1A4D4F] text-white shadow-sm'
                              : 'bg-white text-gray-700 hover:bg-gray-50 border border-gray-200'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <span
                              className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-extrabold ${
                                isActive ? 'bg-white text-[#1A4D4F]' : 'bg-gray-200 text-gray-700'
                              }`}
                            >
                              {s.step}
                            </span>
                            <span>{s.title}</span>
                          </div>
                          {s.posted && (
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                isActive
                                  ? 'bg-emerald-400/20 text-emerald-100 border border-emerald-300/40'
                                  : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                              }`}
                            >
                              ✓ مرحل #{s.journalId || ''}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Notice if current step is already posted */}
                {(!selectedOrder?.isMaleOrder || maleModalStep === 1) && selectedOrder?.isJournalPosted && (
                  <div className="shrink-0 bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex items-center gap-3 text-emerald-900 font-bold text-sm">
                    <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                      </svg>
                    </div>
                    <div>
                      <p className="text-emerald-800 text-base">تم ترحيل القيد الأول مسبقاً إلى دفترة ERP بنجاح</p>
                      <p className="text-xs text-emerald-600 font-normal mt-0.5">
                        رقم القيد بدفترة: <strong className="font-mono text-emerald-900">#{selectedOrder.daftraJournalId || '-'}</strong>
                        {selectedOrder.journalPostedAt && ` • تاريخ الترحيل: ${new Date(selectedOrder.journalPostedAt).toLocaleDateString('ar-SA')}`}
                      </p>
                    </div>
                  </div>
                )}

                {selectedOrder?.isMaleOrder && maleModalStep === 2 && selectedOrder?.isSecondJournalPosted && (
                  <div className="shrink-0 bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex items-center gap-3 text-emerald-900 font-bold text-sm">
                    <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                      </svg>
                    </div>
                    <div>
                      <p className="text-emerald-800 text-base">تم ترحيل القيد الثاني مسبقاً إلى دفترة ERP بنجاح</p>
                      <p className="text-xs text-emerald-600 font-normal mt-0.5">
                        رقم القيد بدفترة: <strong className="font-mono text-emerald-900">#{selectedOrder.secondDaftraJournalId || '-'}</strong>
                        {selectedOrder.secondJournalPostedAt && ` • تاريخ الترحيل: ${new Date(selectedOrder.secondJournalPostedAt).toLocaleDateString('ar-SA')}`}
                      </p>
                    </div>
                  </div>
                )}

                {(!selectedOrder?.isMaleOrder || maleModalStep === 1) ? (
                  <>
                    {/* Top Section: Date, Currency & Description (Classic Layout) */}
                    <div className="shrink-0 bg-gray-50/80 rounded-2xl p-4 sm:p-5 border border-gray-200 grid grid-cols-1 lg:grid-cols-12 gap-4">
                      <div className="lg:col-span-5 flex flex-col gap-3">
                        <div>
                          <label className="block text-xs font-bold text-gray-700 mb-1.5">تاريخ القيد</label>
                          <div
                            onClick={(e) => {
                              const input = e.currentTarget.querySelector('input[type="date"]');
                              if (input) { try { (input as any).showPicker?.(); } catch {} }
                            }}
                            className="relative w-full px-3.5 py-2.5 border border-gray-300 rounded-xl bg-white text-sm text-gray-800 font-medium flex items-center justify-between cursor-pointer select-none focus-within:ring-2 focus-within:ring-teal-600 focus-within:border-transparent transition shadow-2xs"
                          >
                            <span dir="ltr" className="font-mono tracking-wide pointer-events-none">
                              {journalEntry.date ? (() => {
                                const parts = journalEntry.date.split('-');
                                return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : journalEntry.date;
                              })() : 'DD/MM/YYYY'}
                            </span>
                            <svg className="w-4 h-4 text-gray-500 shrink-0 pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                            </svg>
                            <input 
                              type="date" 
                              lang="en"
                              value={journalEntry.date}
                              onClick={(e) => { try { (e.currentTarget as any).showPicker?.(); } catch {} }}
                              onChange={(e) => setJournalEntry({...journalEntry, date: e.target.value})}
                              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" 
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-gray-700 mb-1.5">عملة القيد</label>
                          <div className="w-full px-3.5 py-2.5 border border-gray-300 rounded-xl bg-gray-100/70 text-sm font-semibold text-gray-700 flex items-center justify-between">
                            <span>ريال سعودي (SAR)</span>
                            <span className="text-xs px-2 py-0.5 rounded bg-white border border-gray-200 font-mono text-gray-500">SAR</span>
                          </div>
                        </div>
                      </div>
                      <div className="lg:col-span-7 flex flex-col">
                        <label className="block text-xs font-bold text-gray-700 mb-1.5">الوصف العام للقيد</label>
                        <textarea 
                          rows={3} 
                          value={journalEntry.notes}
                          onChange={(e) => setJournalEntry({...journalEntry, notes: e.target.value})}
                          placeholder="أدخل وصف أو ملاحظات القيد المحاسبي..."
                          className="w-full flex-1 p-3 border border-gray-300 rounded-xl bg-white text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-transparent transition shadow-2xs resize-none" 
                        ></textarea>
                      </div>
                    </div>

                    {/* Journal Table */}
                <div className="shrink-0 rounded-2xl border border-gray-200 overflow-hidden shadow-2xs bg-white">
                  <div className="overflow-x-visible">
                    <table className="w-full text-right border-collapse">
                      <thead>
                        <tr className="bg-gray-50/90 text-gray-700 text-xs font-bold uppercase tracking-wider border-b border-gray-200">
                          <th className="p-3.5 w-[28%]">
                            <div className="flex items-center justify-between gap-2">
                              <span>اسم الحساب <span className="text-red-500">*</span></span>
                              {!journalEntry.lines[0]?.account_id && (
                                <button
                                  type="button"
                                  onClick={() => openCreateAccountModal()}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-lg bg-teal-50 text-teal-800 border border-teal-300 hover:bg-teal-100 transition shadow-2xs"
                                >
                                  <span className="text-sm leading-none">+</span>
                                  <span>إنشاء حساب العميل</span>
                                </button>
                              )}
                            </div>
                          </th>
                          <th className="p-3.5 w-[24%]">الوصف والبيان</th>
                          <th className="p-3.5 w-[28%]">
                            <div className="flex items-center justify-between gap-2">
                              <span>مركز التكلفة</span>
                              {!journalEntry.lines.some((l: any) => !!l.cost_center_id) && (
                                <button
                                  type="button"
                                  onClick={() => openCreateCostCenterModal()}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-lg bg-teal-50 text-teal-800 border border-teal-300 hover:bg-teal-100 transition shadow-2xs"
                                >
                                  <span className="text-sm leading-none">+</span>
                                  <span>إنشاء مركز التكلفة</span>
                                </button>
                              )}
                            </div>
                          </th>
                          <th className="p-3.5 w-[10%] text-center font-bold text-gray-800">
                            مدين <span className="text-red-500">*</span>
                          </th>
                          <th className="p-3.5 w-[10%] text-center font-bold text-gray-800">
                            دائن <span className="text-red-500">*</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100 text-sm">
                        {journalEntry.lines.map((line, index) => (
                          <tr key={line.id} className="hover:bg-gray-50/70 transition">
                            <td className="p-3 border-l border-gray-100">
                              <Select
                                isRtl={true}
                                isSearchable={true}
                                placeholder="-- اختر الحساب --"
                                options={accountOptions}
                                menuPortalTarget={typeof window !== 'undefined' ? document.body : undefined}
                                styles={{ 
                                  menuPortal: (base: any) => ({ ...base, zIndex: 9999 }),
                                  control: (base: any, state: any) => ({ 
                                    ...base, 
                                    minHeight: '48px', 
                                    backgroundColor: '#fff', 
                                    borderRadius: '12px',
                                    borderColor: state.isFocused ? '#1A4D4F' : '#E2E8F0',
                                    boxShadow: 'none',
                                    fontSize: '13px'
                                  }),
                                  input: (base: any) => ({ ...base, border: 'none !important', outline: 'none !important', boxShadow: 'none !important' })
                                }}
                                value={accountOptions.find(opt => String(opt.value) === String(line.account_id)) || null}
                                onChange={(selected: any) => updateLine(line.id, 'account_id', selected ? selected.value : '')}
                              />
                            </td>
                            <td className="p-3 border-l border-gray-100 align-middle">
                              <textarea
                                rows={2}
                                value={line.notes}
                                onChange={(e) => updateLine(line.id, 'notes', e.target.value)}
                                className="w-full h-[48px] px-3 py-1.5 border border-gray-200 rounded-xl bg-white text-xs leading-snug text-gray-800 focus:outline-none focus:ring-1 focus:ring-teal-600 focus:border-teal-600 transition resize-none"
                                placeholder="الوصف والبيان"
                              />
                            </td>
                            <td className="p-3 border-l border-gray-100 align-middle">
                              <Select
                                isRtl={true}
                                isSearchable={true}
                                placeholder="بدون مركز تكلفة"
                                isClearable={true}
                                options={costCenterOptions}
                                menuPortalTarget={typeof window !== 'undefined' ? document.body : undefined}
                                styles={{ 
                                  menuPortal: (base: any) => ({ ...base, zIndex: 9999 }),
                                  control: (base: any, state: any) => ({ 
                                    ...base, 
                                    minHeight: '48px', 
                                    backgroundColor: '#fff', 
                                    borderRadius: '12px',
                                    borderColor: state.isFocused ? '#1A4D4F' : '#E2E8F0',
                                    boxShadow: 'none',
                                    fontSize: '13px'
                                  }),
                                  input: (base: any) => ({ ...base, border: 'none !important', outline: 'none !important', boxShadow: 'none !important' })
                                }}
                                value={costCenterOptions.find(opt => String(opt.value) === String(line.cost_center_id)) || null}
                                onChange={(selected: any) => updateLine(line.id, 'cost_center_id', selected ? selected.value : '')}
                              />
                            </td>
                            <td className="p-3 border-l border-gray-100 text-center align-middle">
                              <input 
                                type="text" 
                                inputMode="decimal"
                                dir="ltr"
                                value={line.debit !== undefined && line.debit !== null ? String(line.debit) : ''} 
                                onChange={(e) => {
                                  const val = cleanAmountInput(e.target.value);
                                  updateLine(line.id, 'debit', val);
                                }}
                                className="w-full h-[48px] px-2 bg-gray-50 border border-gray-200 rounded-xl text-center font-mono font-bold text-sm text-gray-900 focus:bg-white focus:outline-none focus:ring-1 focus:ring-teal-600 focus:border-teal-600 transition" 
                                placeholder="0.00"
                              />
                            </td>
                            <td className="p-3 text-center align-middle">
                              <input 
                                type="text" 
                                inputMode="decimal"
                                dir="ltr"
                                value={line.credit !== undefined && line.credit !== null ? String(line.credit) : ''} 
                                onChange={(e) => {
                                  const val = cleanAmountInput(e.target.value);
                                  updateLine(line.id, 'credit', val);
                                }}
                                className="w-full h-[48px] px-2 bg-gray-50 border border-gray-200 rounded-xl text-center font-mono font-bold text-sm text-gray-900 focus:bg-white focus:outline-none focus:ring-1 focus:ring-teal-600 focus:border-teal-600 transition" 
                                placeholder="0.00"
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      
                      {/* Footer Totals */}
                      {(() => {
                        const totalDebit = journalEntry.lines.reduce((sum, l) => sum + (parseFloat(String(l.debit)) || 0), 0);
                        const totalCredit = journalEntry.lines.reduce((sum, l) => sum + (parseFloat(String(l.credit)) || 0), 0);
                        const isBalanced = Math.abs(totalDebit - totalCredit) < 0.01;

                        return (
                          <tfoot className="bg-gray-50/90 border-t-2 border-gray-200 font-bold">
                            <tr>
                              <td colSpan={3} className="p-3.5 text-left border-l border-gray-200">
                                <div className="flex items-center justify-between">
                                  <span className="text-gray-700 font-bold text-sm">إجمالي القيد المحاسبي:</span>
                                  <span 
                                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold shadow-2xs"
                                    style={isBalanced ? {
                                      backgroundColor: '#DCFCE7',
                                      color: '#15803D',
                                      border: '1.5px solid #86EFAC'
                                    } : {
                                      backgroundColor: '#FEE2E2',
                                      color: '#B91C1C',
                                      border: '1.5px solid #FCA5A5'
                                    }}
                                  >
                                    {isBalanced ? (
                                      <>
                                        <svg className="w-4 h-4 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                                        </svg>
                                        <span>القيد متزن (0.00 ر.س)</span>
                                      </>
                                    ) : (
                                      <>
                                        <svg className="w-4 h-4 text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                                        </svg>
                                        <span>يوجد فرق: {Math.abs(totalDebit - totalCredit).toFixed(2)} ر.س</span>
                                      </>
                                    )}
                                  </span>
                                </div>
                              </td>
                              <td className="p-3.5 text-center font-mono text-base font-extrabold text-gray-900 border-l border-gray-200">
                                {totalDebit.toFixed(2)}
                              </td>
                              <td className="p-3.5 text-center font-mono text-base font-extrabold text-gray-900">
                                {totalCredit.toFixed(2)}
                              </td>
                            </tr>
                          </tfoot>
                        );
                      })()}
                    </table>
                  </div>
                </div>
                  </>
                ) : (
                  <>
                    {/* Step 2: Second Journal Entry (Exact Classic Layout) */}
                    <div className="shrink-0 bg-gray-50/80 rounded-2xl p-4 sm:p-5 border border-gray-200 grid grid-cols-1 lg:grid-cols-12 gap-4">
                      <div className="lg:col-span-5 flex flex-col gap-3">
                        <div>
                          <label className="block text-xs font-bold text-gray-700 mb-1.5">تاريخ القيد الثاني</label>
                          <div
                            onClick={(e) => {
                              const input = e.currentTarget.querySelector('input[type="date"]');
                              if (input) { try { (input as any).showPicker?.(); } catch {} }
                            }}
                            className="relative w-full px-3.5 py-2.5 border border-gray-300 rounded-xl bg-white text-sm text-gray-800 font-medium flex items-center justify-between cursor-pointer select-none focus-within:ring-2 focus-within:ring-teal-600 focus-within:border-transparent transition shadow-2xs"
                          >
                            <span dir="ltr" className="font-mono tracking-wide pointer-events-none">
                              {secondJournalEntry.date ? (() => {
                                const parts = secondJournalEntry.date.split('-');
                                return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : secondJournalEntry.date;
                              })() : 'DD/MM/YYYY'}
                            </span>
                            <svg className="w-4 h-4 text-gray-500 shrink-0 pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                            </svg>
                            <input
                              type="date"
                              lang="en"
                              value={secondJournalEntry.date}
                              onClick={(e) => { try { (e.currentTarget as any).showPicker?.(); } catch {} }}
                              onChange={(e) => setSecondJournalEntry(prev => ({ ...prev, date: e.target.value }))}
                              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-gray-700 mb-1.5">عملة القيد</label>
                          <div className="w-full px-3.5 py-2.5 border border-gray-300 rounded-xl bg-gray-100/70 text-sm font-semibold text-gray-700 flex items-center justify-between">
                            <span>ريال سعودي (SAR)</span>
                            <span className="text-xs px-2 py-0.5 rounded bg-white border border-gray-200 font-mono text-gray-500">SAR</span>
                          </div>
                        </div>
                      </div>
                      <div className="lg:col-span-7 flex flex-col">
                        <label className="block text-xs font-bold text-gray-700 mb-1.5">الوصف العام للقيد الثاني</label>
                        <textarea
                          rows={3}
                          value={secondJournalEntry.notes}
                          onChange={(e) => setSecondJournalEntry(prev => ({ ...prev, notes: e.target.value }))}
                          placeholder="أدخل وصف أو ملاحظات قيد تسوية المكتب..."
                          className="w-full flex-1 p-3 border border-gray-300 rounded-xl bg-white text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-transparent transition shadow-2xs resize-none"
                        ></textarea>
                      </div>
                    </div>

                    <div className="shrink-0 rounded-2xl border border-gray-200 overflow-hidden shadow-2xs bg-white">
                      <div className="overflow-x-visible">
                        <table className="w-full text-right border-collapse">
                          <thead>
                            <tr className="bg-gray-50/90 text-gray-700 text-xs font-bold uppercase tracking-wider border-b border-gray-200">
                              <th className="p-3.5 w-[28%]">اسم الحساب <span className="text-red-500">*</span></th>
                              <th className="p-3.5 w-[24%]">الوصف والبيان</th>
                              <th className="p-3.5 w-[28%]">مركز التكلفة (العميل)</th>
                              <th className="p-3.5 w-[10%] text-center">مدين <span className="text-red-500">*</span></th>
                              <th className="p-3.5 w-[10%] text-center">دائن <span className="text-red-500">*</span></th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-100 text-sm">
                            {secondJournalEntry.lines.map((line) => (
                              <tr key={line.id} className="hover:bg-teal-50/20 transition">
                                <td className="p-3 align-middle">
                                  <Select
                                    options={accountOptions}
                                    value={accountOptions.find((opt: any) => String(opt.value) === String(line.account_id)) || null}
                                    onChange={(opt: any) => updateSecondLine(line.id, 'account_id', opt?.value || '')}
                                    placeholder="اختر الحساب..."
                                    isSearchable
                                    menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
                                    styles={{
                                      control: (base: any) => ({ ...base, minHeight: '48px', borderRadius: '0.75rem', borderColor: '#d1d5db' }),
                                      menuPortal: (base: any) => ({ ...base, zIndex: 9999 }),
                                    }}
                                  />
                                </td>
                                <td className="p-3 align-middle">
                                  <textarea
                                    rows={2}
                                    value={line.notes}
                                    onChange={(e) => updateSecondLine(line.id, 'notes', e.target.value)}
                                    className="w-full h-[48px] px-3 py-1.5 border border-gray-300 rounded-xl text-xs leading-snug bg-white focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-transparent resize-none"
                                  />
                                </td>
                                <td className="p-3 align-middle">
                                  <Select
                                    options={costCenterOptions}
                                    value={costCenterOptions.find((opt: any) => String(opt.value) === String(line.cost_center_id)) || null}
                                    onChange={(opt: any) => updateSecondLine(line.id, 'cost_center_id', opt?.value || '')}
                                    placeholder="مركز التكلفة..."
                                    isSearchable
                                    isClearable
                                    menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
                                    styles={{
                                      control: (base: any) => ({ ...base, minHeight: '48px', borderRadius: '0.75rem', borderColor: '#d1d5db' }),
                                      menuPortal: (base: any) => ({ ...base, zIndex: 9999 }),
                                    }}
                                  />
                                </td>
                                <td className="p-3 align-middle text-center">
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    dir="ltr"
                                    value={line.debit}
                                    onChange={(e) => updateSecondLine(line.id, 'debit', cleanAmountInput(e.target.value))}
                                    className="w-full h-[48px] px-2.5 border border-gray-300 rounded-xl text-center font-mono text-sm font-bold text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                                  />
                                </td>
                                <td className="p-3 align-middle text-center">
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    dir="ltr"
                                    value={line.credit}
                                    onChange={(e) => updateSecondLine(line.id, 'credit', cleanAmountInput(e.target.value))}
                                    className="w-full h-[48px] px-2.5 border border-gray-300 rounded-xl text-center font-mono text-sm font-bold text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                                  />
                                </td>
                              </tr>
                            ))}
                          </tbody>
                          {(() => {
                            const totalDebit2 = secondJournalEntry.lines.reduce((sum, l) => sum + (parseFloat(String(l.debit)) || 0), 0);
                            const totalCredit2 = secondJournalEntry.lines.reduce((sum, l) => sum + (parseFloat(String(l.credit)) || 0), 0);
                            const isBalanced2 = Math.abs(totalDebit2 - totalCredit2) <= 0.05;
                            return (
                              <tfoot className="bg-gray-50/90 border-t-2 border-gray-200">
                                <tr>
                                  <td colSpan={3} className="p-3.5 text-left font-bold text-gray-700">
                                    <div className="flex items-center justify-between">
                                      <span className="text-xs text-gray-500 font-medium">إجمالي القيد الثاني</span>
                                      <span
                                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold"
                                        style={isBalanced2 ? {
                                          backgroundColor: '#ECFDF5',
                                          color: '#065F46',
                                          border: '1.5px solid #6EE7B7'
                                        } : {
                                          backgroundColor: '#FEF2F2',
                                          color: '#B91C1C',
                                          border: '1.5px solid #FCA5A5'
                                        }}
                                      >
                                        {isBalanced2 ? `✓ القيد متزن (0.00 ر.س)` : `يوجد فرق: ${Math.abs(totalDebit2 - totalCredit2).toFixed(2)} ر.س`}
                                      </span>
                                    </div>
                                  </td>
                                  <td className="p-3.5 text-center font-mono text-base font-extrabold text-gray-900 border-l border-gray-200">
                                    {totalDebit2.toFixed(2)}
                                  </td>
                                  <td className="p-3.5 text-center font-mono text-base font-extrabold text-gray-900">
                                    {totalCredit2.toFixed(2)}
                                  </td>
                                </tr>
                              </tfoot>
                            );
                          })()}
                        </table>
                      </div>
                    </div>
                  </>
                )}
                </>
                )}

              </div>

              {/* Modal Footer Action Bar */}
              <div className="px-6 py-4 bg-gray-50 border-t border-gray-200 flex items-center justify-between flex-wrap gap-3 shrink-0">
                <div className="text-xs text-gray-500 font-medium">
                  {selectedOrder?.isInstallmentFemaleOrder
                    ? `الخطوة ${installmentModalStep} من 4 • عقد دفعات نسائي يُرحّل على 4 قيود معتمدة ومربوطة بمركز تكلفة العميل في دفترة.`
                    : selectedOrder?.isMaleOrder
                    ? `الخطوة ${maleModalStep} من 2 • العقد الرجالي يُرحّل على قيدين معتمدين ومربوطين بمركز تكلفة العميل في دفترة.`
                    : 'يتم ترحيل القيد كقيد يومية معتمد ومربوط بمراكز التكلفة في دفترة.'}
                </div>
                
                <div className="flex items-center gap-3 flex-wrap">
                  {selectedOrder?.isInstallmentFemaleOrder ? (
                    (() => {
                      const activeEntry = installmentEntries.find((e) => e.step === installmentModalStep);
                      const stepPosted = activeEntry ? isInstallmentStepPosted(selectedOrder, activeEntry.step) : false;
                      return (
                        <>
                          {activeEntry && !stepPosted && (
                            <button
                              type="button"
                              onClick={() => openManualModal(selectedOrder, activeEntry.stage)}
                              className="px-3.5 py-2.5 border border-emerald-300 text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-2xs active:scale-95"
                            >
                              <span>تم ترحيل القيد {activeEntry.step} يدوياً</span>
                            </button>
                          )}

                          {installmentModalStep > 1 && (
                            <button
                              type="button"
                              onClick={() => setInstallmentModalStep((installmentModalStep - 1) as 1 | 2 | 3 | 4)}
                              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-semibold border border-gray-300 text-gray-700 bg-white hover:bg-gray-100 transition cursor-pointer"
                            >
                              <ChevronRight className="w-4 h-4" />
                              <span>السابق</span>
                            </button>
                          )}

                          {activeEntry && !stepPosted && (
                            <button
                              type="button"
                              disabled={submittingInstallmentStep}
                              onClick={() => submitInstallmentStep(activeEntry.step)}
                              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold border border-teal-700 text-teal-900 bg-white hover:bg-teal-50 transition cursor-pointer disabled:opacity-60"
                            >
                              <span>{submittingInstallmentStep ? 'جاري الترحيل...' : `ترحيل القيد ${activeEntry.step} فقط`}</span>
                            </button>
                          )}

                          {installmentModalStep < 4 ? (
                            <button
                              type="button"
                              onClick={() => setInstallmentModalStep((installmentModalStep + 1) as 1 | 2 | 3 | 4)}
                              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-sm font-bold shadow-md transition-all active:scale-95 bg-[#1A4D4F] hover:bg-[#164044] text-white cursor-pointer"
                            >
                              <span>التالي: القيد {installmentModalStep + 1}</span>
                              <ChevronLeft className="w-4 h-4" />
                            </button>
                          ) : isOrderFullyPosted(selectedOrder) ? (
                            <div
                              style={{ backgroundColor: '#047857', color: '#ffffff', borderColor: '#065f46' }}
                              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-sm font-bold shadow-md select-none border"
                            >
                              <span style={{ color: '#ffffff' }}>✓ تم ترحيل جميع القيود لدفترة</span>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={submittingInstallmentStep}
                              onClick={submitAllInstallmentSteps}
                              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-sm font-bold shadow-md transition-all active:scale-95 bg-[#1A4D4F] hover:bg-[#164044] text-white hover:shadow-lg disabled:opacity-75 disabled:cursor-not-allowed cursor-pointer"
                            >
                              {submittingInstallmentStep ? (
                                <>
                                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
                                  <span>جاري الترحيل لدفترة...</span>
                                </>
                              ) : (
                                <span>اعتماد وترحيل جميع القيود لدفترة</span>
                              )}
                            </button>
                          )}
                        </>
                      );
                    })()
                  ) : selectedOrder?.isMaleOrder ? (
                    <>
                      {maleModalStep === 1 && !selectedOrder?.isJournalPosted && (
                        <button
                          type="button"
                          onClick={() => openManualModal(selectedOrder, 'primary')}
                          className="px-3.5 py-2.5 border border-emerald-300 text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-2xs active:scale-95"
                        >
                          <span>تم ترحيل القيد 1 يدوياً</span>
                        </button>
                      )}
                      {maleModalStep === 2 && !selectedOrder?.isSecondJournalPosted && (
                        <button
                          type="button"
                          onClick={() => openManualModal(selectedOrder, 'secondary')}
                          className="px-3.5 py-2.5 border border-emerald-300 text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-2xs active:scale-95"
                        >
                          <span>تم ترحيل القيد 2 يدوياً</span>
                        </button>
                      )}

                      {maleModalStep === 1 ? (
                        <>
                          {!selectedOrder?.isJournalPosted && (
                            <button
                              type="button"
                              disabled={submittingJournal || submittingSecondJournal}
                              onClick={submitJournalEntry}
                              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold border border-teal-700 text-teal-900 bg-white hover:bg-teal-50 transition cursor-pointer disabled:opacity-60"
                            >
                              <span>{submittingJournal ? 'جاري الترحيل...' : 'ترحيل القيد الأول فقط'}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setMaleModalStep(2)}
                            className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-sm font-bold shadow-md transition-all active:scale-95 bg-[#1A4D4F] hover:bg-[#164044] text-white cursor-pointer"
                          >
                            <span>التالي: القيد الثاني</span>
                            <ChevronLeft className="w-4 h-4" />
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => setMaleModalStep(1)}
                            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-semibold border border-gray-300 text-gray-700 bg-white hover:bg-gray-100 transition cursor-pointer"
                          >
                            <ChevronRight className="w-4 h-4" />
                            <span>السابق: القيد الأول</span>
                          </button>

                          {isOrderFullyPosted(selectedOrder) ? (
                            <div 
                              style={{ backgroundColor: '#047857', color: '#ffffff', borderColor: '#065f46' }}
                              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-sm font-bold shadow-md select-none border"
                            >
                              <span style={{ color: '#ffffff' }}>✓ تم ترحيل القيدين لدفترة</span>
                            </div>
                          ) : (
                            <>
                              {!selectedOrder?.isSecondJournalPosted && (
                                <button
                                  type="button"
                                  disabled={submittingJournal || submittingSecondJournal}
                                  onClick={submitSecondJournalEntry}
                                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold border border-teal-700 text-teal-900 bg-white hover:bg-teal-50 transition cursor-pointer disabled:opacity-60"
                                >
                                  <span>{submittingSecondJournal ? 'جاري الترحيل...' : 'ترحيل القيد الثاني فقط'}</span>
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={submittingJournal || submittingSecondJournal}
                                onClick={submitBothMaleJournals}
                                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-sm font-bold shadow-md transition-all active:scale-95 bg-[#1A4D4F] hover:bg-[#164044] text-white hover:shadow-lg disabled:opacity-75 disabled:cursor-not-allowed cursor-pointer"
                              >
                                {(submittingJournal || submittingSecondJournal) ? (
                                  <>
                                    <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
                                    <span>جاري الترحيل لدفترة...</span>
                                  </>
                                ) : (
                                  <span>
                                    {!selectedOrder?.isJournalPosted && !selectedOrder?.isSecondJournalPosted
                                      ? 'اعتماد وترحيل القيدين لدفترة'
                                      : !selectedOrder?.isJournalPosted
                                        ? 'ترحيل القيد الأول لدفترة'
                                        : 'ترحيل القيد الثاني لدفترة'}
                                  </span>
                                )}
                              </button>
                            </>
                          )}
                        </>
                      )}
                    </>
                  ) : (
                    <>
                      {!selectedOrder?.isJournalPosted && (
                        <button
                          type="button"
                          onClick={() => openManualModal(selectedOrder, 'primary')}
                          className="px-3.5 py-2.5 border border-emerald-300 text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-2xs active:scale-95"
                        >
                          <svg className="w-4 h-4 text-emerald-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                          </svg>
                          <span>تم ترحيله مسبقاً (يدوياً)</span>
                        </button>
                      )}
                      {(selectedOrder?.isJournalPosted || selectedOrder?.daftraJournalId) ? (
                        <div 
                          style={{ backgroundColor: '#047857', color: '#ffffff', borderColor: '#065f46' }}
                          className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-sm font-bold shadow-md select-none border"
                        >
                          <svg style={{ color: '#a7f3d0' }} className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                          </svg>
                          <span style={{ color: '#ffffff' }} className="font-bold">تم ترحيل هذا القيد مسبقاً لدفترة</span>
                        </div>
                      ) : (
                        <button 
                          type="button"
                          disabled={submittingJournal}
                          onClick={submitJournalEntry} 
                          className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-sm font-bold shadow-md transition-all active:scale-95 bg-[#1A4D4F] hover:bg-[#164044] text-white hover:shadow-lg disabled:opacity-75 disabled:cursor-not-allowed cursor-pointer"
                        >
                          {submittingJournal ? (
                            <>
                              <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
                              <span>جاري ترحيل القيد لدفترة...</span>
                            </>
                          ) : (
                            <>
                              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                              </svg>
                              <span>اعتماد وترحيل إلى دفترة</span>
                            </>
                          )}
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>

            </div>
          </div>
        )}

        {/* Inline Contract Preview Modal */}
        {previewFileUrl && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-6 bg-black/60 backdrop-blur-sm" dir="rtl">
            <div className="rounded-xl bg-white w-full max-w-5xl h-[90vh] flex flex-col shadow-2xl overflow-hidden border border-gray-200">
              {/* Header */}
              <div className="flex items-center justify-between px-5 py-3.5 bg-gray-50 border-b border-gray-200">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 bg-teal-100 text-teal-800 rounded-md">
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                    </svg>
                  </div>
                  <h3 className="font-bold text-gray-800 text-base">{previewFileName || 'معاينة ملف العقد'}</h3>
                </div>
                
                <div className="flex items-center gap-3">
                  <a
                    href={previewFileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-800 bg-white border border-teal-300 rounded hover:bg-teal-50 transition shadow-sm"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                    </svg>
                    فتح في نافذة خارجية
                  </a>
                  <button
                    onClick={() => setPreviewFileUrl(null)}
                    className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-200 rounded-lg transition"
                  >
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>
              </div>

              {/* Document Frame / Viewer */}
              <div className="flex-1 bg-gray-100 p-2 overflow-hidden">
                <iframe
                  src={previewFileUrl}
                  className="w-full h-full rounded border border-gray-300 bg-white"
                  title="معاينة ملف العقد"
                />
              </div>
            </div>
          </div>
        )}

        {/* Create Cost Center Modal */}
        {isCcModalOpen && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" dir="rtl">
            <div className="rounded-xl bg-white w-full max-w-lg shadow-2xl overflow-hidden border border-gray-200">
              {/* Header */}
              <div className="flex items-center justify-between px-5 py-4 bg-gray-50 border-b border-gray-200">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 bg-[#1A4D4F] text-white rounded-lg">
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
                    </svg>
                  </div>
                  <h3 className="font-bold text-gray-900 text-base">إنشاء مركز تكلفة في دفترة</h3>
                </div>
                <button
                  onClick={() => setIsCcModalOpen(false)}
                  className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>

              {/* Body */}
              <div className="p-5 flex flex-col gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1.5">
                    اسم مركز التكلفة <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={ccFormData.name}
                    onChange={(e) => setCcFormData({ ...ccFormData, name: e.target.value })}
                    placeholder="اسم العميل ورقم العقد"
                    className="w-full p-2.5 border border-gray-300 rounded-lg text-sm focus:border-teal-600 focus:ring-1 focus:ring-teal-600"
                  />
                  <p className="text-[11px] text-gray-500 mt-1">تمت صياغة الاسم تلقائياً بصيغة: اسم العميل ورقم عقده في مساند.</p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1.5">
                    كود مركز التكلفة (اختياري)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    value={ccFormData.code}
                    onChange={(e) => setCcFormData({ ...ccFormData, code: e.target.value.replace(/\D/g, '') })}
                    placeholder="تلقائي من دفترة (أرقام فقط)"
                    className="w-full p-2.5 border border-gray-300 rounded-lg text-sm text-left focus:border-teal-600 focus:ring-1 focus:ring-teal-600 font-mono"
                  />
                  <p className="text-[11px] text-gray-500 mt-1">يُقترح الرقم التسلسلي التالي في دفترة تلقائياً (يقبل أرقام فقط).</p>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-bold text-gray-700">
                      المركز الرئيسي التابع له (المكتب)
                    </label>
                    <label className="flex items-center gap-1.5 text-xs text-teal-800 cursor-pointer font-medium">
                      <input
                        type="checkbox"
                        checked={ccFormData.isPrimary}
                        onChange={(e) => setCcFormData({ ...ccFormData, isPrimary: e.target.checked })}
                        className="rounded border-gray-300 text-teal-600 focus:ring-teal-500"
                      />
                      <span>إنشاء كمركز رئيسي جديد (بدون أب)</span>
                    </label>
                  </div>

                  {!ccFormData.isPrimary && (
                    <Select
                      isRtl={true}
                      isSearchable={true}
                      placeholder="-- اختر المركز الرئيسي (المكتب) --"
                      options={parentCostCenterOptions}
                      value={parentCostCenterOptions.find(opt => opt.value == ccFormData.parentId) || null}
                      onChange={(selected: any) => setCcFormData({ ...ccFormData, parentId: selected ? selected.value : '' })}
                      menuPortalTarget={typeof window !== 'undefined' ? document.body : undefined}
                      menuPosition="fixed"
                      styles={{
                        menuPortal: (base: any) => ({ ...base, zIndex: 999999 }),
                        control: (base: any, state: any) => ({
                          ...base,
                          minHeight: '42px',
                          borderRadius: '8px',
                          borderColor: state.isFocused ? '#1A4D4F' : '#d1d5db',
                          boxShadow: 'none',
                          '&:hover': { borderColor: '#1A4D4F' }
                        }),
                        input: (base: any) => ({
                          ...base,
                          border: 'none !important',
                          outline: 'none !important',
                          boxShadow: 'none !important',
                          '& input': {
                            border: 'none !important',
                            outline: 'none !important',
                            boxShadow: 'none !important',
                          }
                        })
                      }}
                    />
                  )}
                  <p className="text-[11px] text-gray-500 mt-1">
                    تم تحديد المركز الرئيسي تلقائياً وفقاً لمكتب الاستقدام الخاص بالعقد. يمكنك تغييره حسب الحاجة.
                  </p>
                </div>
              </div>

              {/* Footer */}
              <div className="flex items-center justify-end gap-3 px-5 py-3.5 bg-gray-50 border-t border-gray-200">
                <button
                  type="button"
                  onClick={() => setIsCcModalOpen(false)}
                  className="px-4 py-2 border border-gray-300 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-100 transition"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  disabled={creatingCc || !ccFormData.name}
                  onClick={handleCreateCostCenter}
                  className="px-5 py-2 bg-[#1A4D4F] text-white rounded-lg text-sm font-bold hover:bg-[#164044] transition disabled:opacity-50 flex items-center gap-2 shadow-sm"
                >
                  {creatingCc ? (
                    <>
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
                      <span>جاري الإنشاء في دفترة...</span>
                    </>
                  ) : (
                    <span>إنشاء في دفترة وتعيين في القيد</span>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Create Account Modal */}
        {isAccModalOpen && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" dir="rtl">
            <div className="rounded-xl bg-white w-full max-w-lg shadow-2xl overflow-hidden border border-gray-200">
              {/* Header */}
              <div className="flex items-center justify-between px-5 py-4 bg-gray-50 border-b border-gray-200">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 bg-[#1A4D4F] text-white rounded-lg">
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z" />
                    </svg>
                  </div>
                  <h3 className="font-bold text-gray-900 text-base">إنشاء حساب عميل في دفترة</h3>
                </div>
                <button
                  onClick={() => setIsAccModalOpen(false)}
                  className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>

              {/* Body */}
              <div className="p-5 flex flex-col gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1.5">
                    نوع الحساب
                  </label>
                  <div className="w-full p-2.5 bg-gray-100 border border-gray-300 rounded-lg text-sm text-gray-700 font-medium">
                    حساب فرعي (مدين)
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1.5">
                    اسم الحساب <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={accFormData.name}
                    onChange={(e) => setAccFormData({ ...accFormData, name: e.target.value })}
                    placeholder="اسم العميل ورقم العقد"
                    className="w-full p-2.5 border border-gray-300 rounded-lg text-sm focus:border-teal-600 focus:ring-1 focus:ring-teal-600"
                  />
                  <p className="text-[11px] text-gray-500 mt-1">تمت صياغة الاسم تلقائياً بصيغة: اسم العميل ورقم عقده في مساند.</p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1.5">
                    كود الحساب (اختياري)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    value={accFormData.code}
                    onChange={(e) => setAccFormData({ ...accFormData, code: e.target.value.replace(/\D/g, '') })}
                    placeholder="تلقائي من دفترة (أرقام فقط)"
                    className="w-full p-2.5 border border-gray-300 rounded-lg text-sm text-left focus:border-teal-600 focus:ring-1 focus:ring-teal-600 font-mono"
                  />
                  <p className="text-[11px] text-gray-500 mt-1">يُقترح الرقم التسلسلي التالي تحت عملاء دفعات مقدمة (يقبل أرقام فقط).</p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1.5">
                    الحساب الرئيسي التابع له <span className="text-red-500">*</span>
                  </label>
                  <Select
                    isRtl={true}
                    isSearchable={true}
                    placeholder="-- اختر الحساب الرئيسي (مثل عملاء دفعات مقدمة) --"
                    options={parentAccountOptions}
                    value={parentAccountOptions.find(opt => opt.value == accFormData.parentId) || null}
                    onChange={(selected: any) => setAccFormData({ ...accFormData, parentId: selected ? selected.value : '' })}
                    menuPortalTarget={typeof window !== 'undefined' ? document.body : undefined}
                    menuPosition="fixed"
                    styles={{
                      menuPortal: (base: any) => ({ ...base, zIndex: 999999 }),
                      control: (base: any, state: any) => ({
                        ...base,
                        minHeight: '42px',
                        borderRadius: '8px',
                        borderColor: state.isFocused ? '#1A4D4F' : '#d1d5db',
                        boxShadow: 'none',
                        '&:hover': { borderColor: '#1A4D4F' }
                      }),
                      input: (base: any) => ({
                        ...base,
                        border: 'none !important',
                        outline: 'none !important',
                        boxShadow: 'none !important',
                        '& input': {
                          border: 'none !important',
                          outline: 'none !important',
                          boxShadow: 'none !important',
                        }
                      })
                    }}
                  />
                  <p className="text-[11px] text-gray-500 mt-1">
                    تم تحديد الحساب الرئيسي تلقائياً على "عملاء دفعات مقدمة". يمكنك تغييره إذا لزم الأمر.
                  </p>
                </div>
              </div>

              {/* Footer */}
              <div className="flex items-center justify-end gap-3 px-5 py-3.5 bg-gray-50 border-t border-gray-200">
                <button
                  type="button"
                  onClick={() => setIsAccModalOpen(false)}
                  className="px-4 py-2 border border-gray-300 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-100 transition"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  disabled={creatingAcc || !accFormData.name}
                  onClick={handleCreateAccount}
                  className="px-5 py-2 bg-[#1A4D4F] text-white rounded-lg text-sm font-bold hover:bg-[#164044] transition disabled:opacity-50 flex items-center gap-2 shadow-sm"
                >
                  {creatingAcc ? (
                    <>
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
                      <span>جاري الإنشاء في دفترة...</span>
                    </>
                  ) : (
                    <span>إنشاء في دفترة وتعيين في القيد</span>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
        {/* Mark Manually Posted Modal */}
        {isManualModalOpen && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" dir="rtl">
            <div className="rounded-2xl bg-white w-full max-w-lg shadow-2xl overflow-hidden border border-gray-200 animate-in fade-in zoom-in-95 duration-200">
              {/* Header */}
              <div className="flex items-center justify-between px-6 py-4 bg-gradient-to-r from-gray-50 via-teal-50/30 to-white border-b border-gray-200">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#1A4D4F] text-white flex items-center justify-center shadow-sm" style={{ backgroundColor: '#1A4D4F', color: '#ffffff' }}>
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                    </svg>
                  </div>
                  <div>
                    <h3 className="font-bold text-gray-900 text-base">تعيين القيد كمرحل مسبقاً</h3>
                    <p className="text-xs text-gray-500 mt-0.5">نقل العقد لقائمة القيود المرحلة دون إعادة إرساله لدفترة</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsManualModalOpen(false)}
                  className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>

              {/* Body */}
              <div className="p-6 space-y-4">
                {/* Order Summary Box */}
                <div className="p-3.5 bg-gray-50 border border-gray-200 rounded-xl space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-gray-500">اسم العميل:</span>
                    <strong className="text-gray-900 font-bold">{manualTargetOrder?.ClientName || '-'}</strong>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-gray-500">رقم العقد:</span>
                    <strong className="text-gray-900 font-mono font-bold">
                      {manualTargetOrder?.arrivals?.[0]?.InternalmusanedContract || `#${manualTargetOrder?.id}`}
                    </strong>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-gray-500">إجمالي المبلغ:</span>
                    <strong className="text-teal-900 font-bold font-mono">
                      {manualTargetOrder?.Total ? `${Number(manualTargetOrder.Total).toLocaleString()} ر.س` : '-'}
                    </strong>
                  </div>
                </div>

                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 flex items-start gap-2.5">
                  <svg className="w-4 h-4 text-amber-700 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  <span>
                    يُستخدم هذا الإجراء في حال تم إنشاء القيد المحاسبي مسبقاً داخل دفترة يدوياً، لتفادي تكرار القيد مع تحديث حالته في النظام.
                  </span>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1.5">
                    رقم القيد بدفترة (اختياري)
                  </label>
                  <input
                    type="text"
                    value={manualJournalNumber}
                    onChange={(e) => setManualJournalNumber(e.target.value)}
                    placeholder="مثال: 685 أو اتركه فارغاً ليُسجل 'مرحل يدوياً'"
                    className="w-full p-2.5 border border-gray-300 rounded-xl text-sm focus:border-teal-600 focus:ring-1 focus:ring-teal-600 font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1.5">
                    ملاحظات أو بيان (اختياري)
                  </label>
                  <textarea
                    rows={2}
                    value={manualNotes}
                    onChange={(e) => setManualNotes(e.target.value)}
                    placeholder="ملاحظات توضيحية حول التسجيل اليدوي..."
                    className="w-full p-2.5 border border-gray-300 rounded-xl text-xs focus:border-teal-600 focus:ring-1 focus:ring-teal-600"
                  />
                </div>
              </div>

              {/* Footer */}
              <div className="flex items-center justify-end gap-3 px-6 py-4 bg-gray-50 border-t border-gray-200">
                <button
                  type="button"
                  onClick={() => setIsManualModalOpen(false)}
                  className="px-4 py-2 border border-gray-300 rounded-xl text-sm font-semibold text-gray-700 hover:bg-gray-100 transition"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  disabled={submittingManual}
                  onClick={handleMarkManuallyPosted}
                  style={{ backgroundColor: '#1A4D4F', color: '#ffffff' }}
                  className="px-5 py-2.5 bg-[#1A4D4F] text-white rounded-xl text-sm font-bold hover:bg-[#164044] transition disabled:opacity-50 flex items-center gap-2 shadow-sm active:scale-95 cursor-pointer"
                >
                  {submittingManual ? (
                    <>
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
                      <span style={{ color: '#ffffff' }}>جاري الحفظ...</span>
                    </>
                  ) : (
                    <>
                      <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                      </svg>
                      <span style={{ color: '#ffffff' }}>تأكيد النقل إلى القيود المرحلة</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
        {/* Expense Review & Post Modal (Exact Twin of Contract Review Modal) */}
        {isExpenseModalOpen && selectedExpense && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/60 backdrop-blur-sm overflow-y-auto" dir="rtl">
            <div className="rounded-3xl bg-white shadow-2xl border border-gray-100 max-w-6xl w-[96vw] my-auto overflow-hidden flex flex-col transition-all">

              {/* Modal Header */}
              <div className="px-6 py-5 bg-gradient-to-r from-gray-50 via-teal-50/20 to-white border-b border-gray-200 flex items-center justify-between flex-wrap gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#1A4D4F] text-white flex items-center justify-center shadow-sm">
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01" />
                    </svg>
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-xl font-bold text-gray-900">
                        {selectedExpense.isForeignOfficeFee
                          ? `مراجعة وترحيل قيد رسوم مكتب خارجي #${selectedExpense.id}`
                          : `مراجعة وترحيل قيد مصروف عهدة #${selectedExpense.id}`}
                      </h2>
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-teal-100 text-teal-800 border border-teal-200">
                        دفترة ERP
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-xs text-gray-500 mt-1 flex-wrap">
                      <span>نوع المصروف: <strong className="text-gray-800">{selectedExpense.expenseType || '-'}</strong></span>
                      {selectedExpense.expenseCard && (
                        <span>• البطاقة: <strong className="text-gray-800">{selectedExpense.expenseCard}</strong></span>
                      )}
                      {selectedExpense.contractNumber && (
                        <span>• رقم العقد: <strong className="text-gray-800 font-mono">{selectedExpense.contractNumber}</strong></span>
                      )}
                      {selectedExpense.employeeName && selectedExpense.employeeName !== 'غير محدد' && (
                        <span>• الموظف: <strong className="text-gray-800">{selectedExpense.employeeName}</strong></span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {selectedExpense.attachment && selectedExpense.attachment !== 'عرض' && (
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewFileUrl(selectedExpense.attachment);
                        setPreviewFileName(`مرفق مصروف عهدة #${selectedExpense.id}`);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl bg-teal-50 text-teal-800 border border-teal-200 hover:bg-teal-100 transition shadow-2xs active:scale-95"
                    >
                      <svg className="w-4 h-4 text-teal-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                      </svg>
                      <span>معاينة المرفق</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsExpenseModalOpen(false)}
                    className="p-2 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-xl transition"
                    title="إغلاق"
                  >
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>
              </div>

              {/* Modal Body */}
              <div className="p-4 overflow-y-auto flex-1 min-h-0 flex flex-col gap-3">
                {selectedExpense.isJournalPosted && (
                  <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex items-center gap-3 text-emerald-900 font-bold text-sm">
                    <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                      </svg>
                    </div>
                    <div>
                      <p className="text-emerald-800 text-base">تم ترحيل هذا القيد مسبقاً إلى دفترة ERP بنجاح</p>
                      <p className="text-xs text-emerald-600 font-normal mt-0.5">
                        رقم القيد بدفترة: <strong className="font-mono text-emerald-900">#{selectedExpense.daftraJournalId || '-'}</strong>
                      </p>
                    </div>
                  </div>
                )}

                {/* Top Section: Date, Currency & Description */}
                <div className="bg-gray-50/80 rounded-2xl p-4 sm:p-5 border border-gray-200 grid grid-cols-1 lg:grid-cols-12 gap-4">
                  <div className="lg:col-span-5 flex flex-col gap-3">
                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-1.5">تاريخ القيد</label>
                      <div
                        dir="ltr"
                        className="relative w-full px-3.5 py-2.5 border border-gray-300 rounded-xl bg-white text-sm text-gray-800 font-mono font-medium flex items-center justify-between cursor-pointer hover:border-teal-600 transition shadow-2xs"
                      >
                        <span>
                          {expenseJournalData.date
                            ? (() => {
                                const parts = expenseJournalData.date.split('-');
                                return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : expenseJournalData.date;
                              })()
                            : 'DD/MM/YYYY'}
                        </span>
                        <svg className="w-4 h-4 text-gray-500 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                        </svg>
                        <input
                          type="date"
                          lang="en"
                          value={expenseJournalData.date}
                          onClick={(e) => {
                            try {
                              (e.currentTarget as any).showPicker?.();
                            } catch {}
                          }}
                          onChange={(e) => setExpenseJournalData({ ...expenseJournalData, date: e.target.value })}
                          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-1.5">عملة القيد</label>
                      <div className="w-full px-3.5 py-2.5 border border-gray-300 rounded-xl bg-gray-100/70 text-sm font-semibold text-gray-700 flex items-center justify-between">
                        <span>ريال سعودي (SAR)</span>
                        <span className="text-xs px-2 py-0.5 rounded bg-white border border-gray-200 font-mono text-gray-500">SAR</span>
                      </div>
                    </div>
                  </div>

                  <div className="lg:col-span-7 flex flex-col">
                    <label className="block text-xs font-bold text-gray-700 mb-1.5">الوصف العام للقيد</label>
                    <textarea
                      rows={3}
                      value={expenseJournalData.notes}
                      onChange={(e) => setExpenseJournalData({ ...expenseJournalData, notes: e.target.value })}
                      placeholder="أدخل وصف أو ملاحظات القيد المحاسبي..."
                      className="w-full flex-1 p-3 border border-gray-300 rounded-xl bg-white text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-transparent transition shadow-2xs resize-none"
                    />
                  </div>
                </div>

                {/* Journal Table */}
                <div className="shrink-0 rounded-2xl border border-gray-200 overflow-hidden shadow-2xs bg-white">
                  <div className="overflow-x-visible">
                    <table className="w-full text-right border-collapse">
                      <thead>
                        <tr className="bg-gray-50/90 text-gray-700 text-xs font-bold uppercase tracking-wider border-b border-gray-200">
                          <th className="p-3.5 w-[28%]">اسم الحساب <span className="text-red-500">*</span></th>
                          <th className="p-3.5 w-[24%]">الوصف والبيان</th>
                          <th className="p-3.5 w-[28%]">
                            <div className="flex items-center justify-between gap-2">
                              <span>مركز التكلفة</span>
                              {selectedExpense?.isForeignOfficeFee && !selectedExpense?.isJournalPosted && !expenseJournalData.lines[0]?.cost_center_id && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const defaultName = `${selectedExpense.clientName || ''} ${selectedExpense.contractNumber || ''}`.trim();
                                    let nextNumericCode = '1001';
                                    if (costCenters.length > 0) {
                                      let maxNum = 0;
                                      costCenters.forEach((cc: any) => {
                                        const c = cc.CostCenter || cc;
                                        const codeNum = parseInt(String(c.code || '').replace(/\D/g, ''), 10);
                                        if (!isNaN(codeNum) && codeNum > maxNum && codeNum < 1000000) {
                                          maxNum = codeNum;
                                        }
                                      });
                                      if (maxNum > 0) nextNumericCode = String(maxNum + 1);
                                    }
                                    const autoParentId = findOfficeCostCenter(selectedExpense.officeName || '', costCenters, false);
                                    setCcFormData({
                                      name: defaultName,
                                      code: nextNumericCode,
                                      parentId: autoParentId,
                                      isPrimary: false,
                                    });
                                    setIsCcModalOpen(true);
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-lg bg-teal-50 text-teal-800 border border-teal-300 hover:bg-teal-100 transition shadow-2xs cursor-pointer"
                                >
                                  <span className="text-sm leading-none">+</span>
                                  <span>إنشاء مركز التكلفة</span>
                                </button>
                              )}
                            </div>
                          </th>
                          <th className="p-3.5 w-[10%] text-center font-bold text-gray-800">مدين <span className="text-red-500">*</span></th>
                          <th className="p-3.5 w-[10%] text-center font-bold text-gray-800">دائن <span className="text-red-500">*</span></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {expenseJournalData.lines.map((line: any, idx: number) => (
                          <tr key={idx} className="hover:bg-teal-50/10 transition-colors">
                            <td className="p-2.5">
                              <Select
                                isRtl
                                isSearchable
                                placeholder={idx === 0 ? 'اختر حساب المصروف...' : 'اختر حساب العهدة / البطاقة...'}
                                options={accountOptions}
                                value={accountOptions.find((opt: any) => String(opt.value) === String(line.account_id)) || null}
                                onChange={(selected: any) =>
                                  handleExpenseLineChange(idx, 'account_id', selected ? String(selected.value) : '')
                                }
                                menuPortalTarget={typeof window !== 'undefined' ? document.body : undefined}
                                menuPosition="fixed"
                                styles={{
                                  menuPortal: (base: any) => ({ ...base, zIndex: 99999 }),
                                  control: (base: any, state: any) => ({
                                    ...base,
                                    minHeight: '48px',
                                    borderRadius: '12px',
                                    borderColor: state.isFocused ? '#1A4D4F' : '#d1d5db',
                                    boxShadow: 'none',
                                    fontSize: '12px',
                                    backgroundColor: '#fff',
                                  }),
                                  menu: (base: any) => ({ ...base, fontSize: '12px', zIndex: 99999 }),
                                }}
                              />
                            </td>

                            <td className="p-2.5 align-middle">
                              <textarea
                                rows={2}
                                value={line.notes}
                                onChange={(e) => handleExpenseLineChange(idx, 'notes', e.target.value)}
                                className="w-full h-[48px] px-3 py-1.5 border border-gray-300 rounded-xl text-xs leading-snug bg-white focus:outline-none focus:ring-1 focus:ring-teal-600 focus:border-teal-600 transition resize-none"
                              />
                            </td>

                            <td className="p-2.5 align-middle">
                              <Select
                                isRtl
                                isSearchable
                                isClearable
                                placeholder="بدون مركز تكلفة"
                                options={costCenterOptions}
                                value={costCenterOptions.find((opt: any) => String(opt.value) === String(line.cost_center_id)) || null}
                                onChange={(selected: any) =>
                                  handleExpenseLineChange(idx, 'cost_center_id', selected ? String(selected.value) : '')
                                }
                                menuPortalTarget={typeof window !== 'undefined' ? document.body : undefined}
                                menuPosition="fixed"
                                styles={{
                                  menuPortal: (base: any) => ({ ...base, zIndex: 99999 }),
                                  control: (base: any, state: any) => ({
                                    ...base,
                                    minHeight: '48px',
                                    borderRadius: '12px',
                                    borderColor: state.isFocused ? '#1A4D4F' : '#d1d5db',
                                    boxShadow: 'none',
                                    fontSize: '12px',
                                    backgroundColor: '#fff',
                                  }),
                                  menu: (base: any) => ({ ...base, fontSize: '12px', zIndex: 99999 }),
                                }}
                              />
                            </td>

                            <td className="p-3 border-l border-gray-100 text-center align-middle">
                              <input
                                type="text"
                                inputMode="decimal"
                                dir="ltr"
                                value={line.debit !== undefined && line.debit !== null ? String(line.debit) : ''}
                                onChange={(e) => {
                                  const val = cleanAmountInput(e.target.value);
                                  handleExpenseLineChange(idx, 'debit', val);
                                }}
                                className="w-full h-[48px] px-2 bg-gray-50 border border-gray-200 rounded-xl text-center font-mono font-bold text-sm text-gray-900 focus:bg-white focus:outline-none focus:ring-1 focus:ring-teal-600 focus:border-teal-600 transition"
                                placeholder="0.00"
                              />
                            </td>

                            <td className="p-3 text-center align-middle">
                              <input
                                type="text"
                                inputMode="decimal"
                                dir="ltr"
                                value={line.credit !== undefined && line.credit !== null ? String(line.credit) : ''}
                                onChange={(e) => {
                                  const val = cleanAmountInput(e.target.value);
                                  handleExpenseLineChange(idx, 'credit', val);
                                }}
                                className="w-full h-[48px] px-2 bg-gray-50 border border-gray-200 rounded-xl text-center font-mono font-bold text-sm text-gray-900 focus:bg-white focus:outline-none focus:ring-1 focus:ring-teal-600 focus:border-teal-600 transition"
                                placeholder="0.00"
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>

                      {(() => {
                        const totalDebit = expenseJournalData.lines.reduce((s, l) => s + (Number(l.debit) || 0), 0);
                        const totalCredit = expenseJournalData.lines.reduce((s, l) => s + (Number(l.credit) || 0), 0);
                        const isBalanced = Math.abs(totalDebit - totalCredit) <= 0.01 && totalDebit > 0;
                        return (
                          <tfoot>
                            <tr className="bg-gray-50/95 border-t-2 border-gray-200 font-bold text-gray-800 text-sm">
                              <td colSpan={3} className="p-3.5 text-right">
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                  <span className="text-gray-700 font-extrabold">إجمالي القيد المحاسبي:</span>
                                  <div className="flex items-center gap-2 flex-wrap">
                                    {!selectedExpense.isJournalPosted &&
                                      selectedExpense.previousDaftraJournalId &&
                                      /^\d+$/.test(String(selectedExpense.previousDaftraJournalId).trim()) && (
                                        <label
                                          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border cursor-pointer transition select-none ${
                                            deletePreviousDaftraJournal
                                              ? 'bg-rose-50 border-rose-300 text-rose-900'
                                              : 'bg-amber-50 border-amber-300 text-amber-900 hover:bg-amber-100'
                                          }`}
                                          title="عند التفعيل سيتم حذف القيد القديم من دفترة أولاً ثم ترحيل القيد المعدل"
                                        >
                                          <input
                                            type="checkbox"
                                            checked={deletePreviousDaftraJournal}
                                            onChange={(e) => setDeletePreviousDaftraJournal(e.target.checked)}
                                            className="w-3.5 h-3.5 rounded border-amber-400 text-rose-600 focus:ring-rose-500"
                                          />
                                          <span>
                                            حذف القيد القديم (#{selectedExpense.previousDaftraJournalId}) وإعادة الترحيل
                                          </span>
                                        </label>
                                      )}
                                    {!selectedExpense.isJournalPosted && !selectedExpense.isFeed && !selectedExpense.isForeignOfficeFee && (
                                      <label
                                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border cursor-pointer transition select-none ${
                                          includeExpenseVat
                                            ? 'bg-amber-50 border-amber-300 text-amber-900'
                                            : 'bg-white border-gray-300 text-gray-700 hover:bg-gray-100'
                                        }`}
                                      >
                                        <input
                                          type="checkbox"
                                          checked={includeExpenseVat}
                                          onChange={(e) => handleToggleExpenseVat(e.target.checked)}
                                          className="w-3.5 h-3.5 rounded border-gray-300 text-[#1A4D4F] focus:ring-[#1A4D4F]"
                                        />
                                        <span>إضافة ضريبة 15%</span>
                                      </label>
                                    )}
                                    <span
                                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold shadow-2xs"
                                      style={
                                        isBalanced
                                          ? { backgroundColor: '#ECFDF5', color: '#047857', border: '1.5px solid #A7F3D0' }
                                          : { backgroundColor: '#FEF2F2', color: '#B91C1C', border: '1.5px solid #FCA5A5' }
                                      }
                                    >
                                      {isBalanced ? (
                                        <>
                                          <svg className="w-4 h-4 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                                          </svg>
                                          <span>القيد متزن (0.00 ر.س)</span>
                                        </>
                                      ) : (
                                        <>
                                          <svg className="w-4 h-4 text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                                          </svg>
                                          <span>يوجد فرق: {Math.abs(totalDebit - totalCredit).toFixed(2)} ر.س</span>
                                        </>
                                      )}
                                    </span>
                                  </div>
                                </div>
                              </td>
                              <td className="p-3.5 text-center font-mono text-base font-extrabold text-gray-900 border-l border-gray-200">
                                {totalDebit.toFixed(2)}
                              </td>
                              <td className="p-3.5 text-center font-mono text-base font-extrabold text-gray-900">
                                {totalCredit.toFixed(2)}
                              </td>
                            </tr>
                          </tfoot>
                        );
                      })()}
                    </table>
                  </div>
                </div>
              </div>

              {/* Modal Footer Action Bar */}
              <div className="px-6 py-4 bg-gray-50 border-t border-gray-200 flex items-center justify-between flex-wrap gap-3">
                <div className="text-xs text-gray-500 font-medium">
                  يتم ترحيل القيد كقيد يومية معتمد ومربوط بمراكز التكلفة في دفترة.
                </div>

                <div className="flex items-center gap-3">
                  {!selectedExpense.isJournalPosted && (
                    <button
                      type="button"
                      onClick={() => openManualExpenseModal(selectedExpense)}
                      className="px-3.5 py-2.5 border border-emerald-300 text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-2xs active:scale-95"
                    >
                      <svg className="w-4 h-4 text-emerald-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                      </svg>
                      <span>تم ترحيله مسبقاً (يدوياً)</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsExpenseModalOpen(false)}
                    className="px-5 py-2.5 border border-gray-300 rounded-xl text-sm font-semibold text-gray-700 bg-white hover:bg-gray-100 transition cursor-pointer"
                  >
                    إلغاء
                  </button>

                  {selectedExpense.isJournalPosted ? (
                    <div
                      style={{ backgroundColor: '#047857', color: '#ffffff', borderColor: '#065f46' }}
                      className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-sm font-bold shadow-md select-none border"
                    >
                      <svg style={{ color: '#a7f3d0' }} className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                      </svg>
                      <span style={{ color: '#ffffff' }} className="font-bold">تم ترحيل هذا القيد مسبقاً لدفترة</span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={submittingExpenseJournal}
                      onClick={handlePostExpenseJournal}
                      className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-sm font-bold shadow-md transition-all active:scale-95 bg-[#1A4D4F] hover:bg-[#164044] text-white hover:shadow-lg disabled:opacity-75 disabled:cursor-not-allowed cursor-pointer"
                    >
                      {submittingExpenseJournal ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
                          <span>جاري ترحيل القيد لدفترة...</span>
                        </>
                      ) : (
                        <>
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                          </svg>
                          <span>اعتماد وترحيل إلى دفترة</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

      </Layout>
    </div>
  );
}
