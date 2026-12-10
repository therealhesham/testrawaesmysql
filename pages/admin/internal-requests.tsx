import React, { useEffect, useState } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import Layout from 'example/containers/Layout';
import Style from 'styles/Home.module.css';
import AlertModal from '../../components/AlertModal';
import {
  PlusIcon,
  RefreshIcon,
  ChevronDownIcon,
  TrashIcon,
  CheckCircleIcon,
  XCircleIcon,
  ClockIcon,
  ExternalLinkIcon,
} from '@heroicons/react/outline';

interface InternalRequestItem {
  id: number;
  requestNumber: string;
  requestType: string;
  source: 'auto' | 'manual';
  status: 'جديد' | 'قيد التنفيذ' | 'تحت المراجعة' | 'تم التنفيذ' | 'مرفوض';
  title: string;
  expenseCard: string | null;
  requestedAmount: number;
  fulfilledAmount: number | null;
  currentBalanceAtRequest: number | null;
  minBalanceThreshold: number | null;
  notes: string | null;
  rejectionReason: string | null;
  requestedBy: string | null;
  reviewedBy: string | null;
  employeeCashId: number | null;
  reviewedAt: string | null;
  fulfilledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export default function InternalRequestsPage() {
  const router = useRouter();
  const [permissionsLoaded, setPermissionsLoaded] = useState(false);
  const [perms, setPerms] = useState({
    canView: false,
    canCreate: false,
    canApprove: false,
    canDelete: false,
    canFeedCustody: false,
  });

  const [requests, setRequests] = useState<InternalRequestItem[]>([]);
  const [summary, setSummary] = useState({
    total: 0,
    newCount: 0,
    underReviewCount: 0,
    fulfilledCount: 0,
    rejectedCount: 0,
  });
  const [custodyStatus, setCustodyStatus] = useState<{
    currentBalance: number;
    minBalance: number | null;
  }>({ currentBalance: 0, minBalance: null });

  const [loading, setLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchFilter, setSearchFilter] = useState('');

  // Create modal
  const [expenseCards, setExpenseCards] = useState<
    Array<{ id: number; name: string; displayName?: string; isDefault?: boolean }>
  >([]);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({
    requestType: 'custody_feed',
    requestedAmount: '',
    expenseCard: '',
    notes: '',
  });
  const [createError, setCreateError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Reject modal
  const [rejectTarget, setRejectTarget] = useState<InternalRequestItem | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [rejectError, setRejectError] = useState('');
  const [actionLoadingId, setActionLoadingId] = useState<number | null>(null);

  // Delete modal
  const [deleteTarget, setDeleteTarget] = useState<InternalRequestItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Details modal
  const [selectedRequest, setSelectedRequest] = useState<InternalRequestItem | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!selectedRequest) return;
    if (selectedRequest.status === 'تم التنفيذ' || selectedRequest.status === 'مرفوض') return;
    setNowMs(Date.now());
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [selectedRequest]);

  // Alerts
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [showErrorModal, setShowErrorModal] = useState(false);
  const [modalMessage, setModalMessage] = useState('');

  const getAuthHeaders = (extra: Record<string, string> = {}) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    return token ? { ...extra, Authorization: `Bearer ${token}` } : extra;
  };

  useEffect(() => {
    const initAuth = async () => {
      try {
        const res = await fetch('/api/auth/me', { headers: getAuthHeaders() });
        if (!res.ok) {
          router.push('/admin/login');
          return;
        }
        const data = await res.json();
        const reqPerms = data.user?.permissions?.['الطلبات الداخلية'] || {};
        const accPerms = data.user?.permissions?.['إدارة المحاسبة'] || {};
        const canView = reqPerms['عرض'] === true;

        setPerms({
          canView,
          canCreate: reqPerms['إنشاء'] === true,
          canApprove: reqPerms['اعتماد/تنفيذ'] === true,
          canDelete: reqPerms['حذف'] === true,
          canFeedCustody: accPerms['تغذية العهدة'] === true,
        });

        if (!canView) {
          router.push('/admin/home');
          return;
        }
      } catch (err) {
        console.error('Auth error:', err);
        router.push('/admin/login');
        return;
      } finally {
        setPermissionsLoaded(true);
      }
    };

    initAuth();
  }, [router]);

  useEffect(() => {
    const loadCards = async () => {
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
    loadCards();
  }, []);

  const fetchRequests = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter && statusFilter !== 'all') params.append('status', statusFilter);
      if (searchFilter.trim()) params.append('search', searchFilter.trim());

      const res = await fetch(`/api/internal-requests?${params.toString()}`, {
        headers: getAuthHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        setRequests(data.requests || []);
        if (data.summary) setSummary(data.summary);
        if (data.custodyStatus) setCustodyStatus(data.custodyStatus);
      }
    } catch (err) {
      console.error('Error fetching internal requests:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (permissionsLoaded && perms.canView) {
      fetchRequests();
    }
  }, [permissionsLoaded, perms.canView, statusFilter, searchFilter]);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(createForm.requestedAmount);
    if (!createForm.requestedAmount || Number.isNaN(num) || num <= 0) {
      setCreateError('يرجى إدخال مبلغ صحيح أكبر من صفر');
      return;
    }

    setIsSubmitting(true);
    setCreateError('');
    try {
      const res = await fetch('/api/internal-requests', {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          requestType: createForm.requestType || 'custody_feed',
          requestedAmount: num,
          expenseCard: createForm.expenseCard || null,
          notes: createForm.notes.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'فشل في إنشاء الطلب');
      }
      const defaultCard = expenseCards.find((c) => c.isDefault) || expenseCards[0];
      setIsCreateOpen(false);
      setCreateForm({
        requestType: 'custody_feed',
        requestedAmount: '',
        expenseCard: defaultCard ? defaultCard.displayName || defaultCard.name : '',
        notes: '',
      });
      setModalMessage(`تم إنشاء ${data.request?.requestNumber || 'الطلب'} بنجاح`);
      setShowSuccessModal(true);
      await fetchRequests();
    } catch (err: any) {
      setCreateError(err.message || 'حدث خطأ أثناء الحفظ');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAcceptRequest = async (item: InternalRequestItem) => {
    setActionLoadingId(item.id);
    try {
      const res = await fetch(`/api/internal-requests/${item.id}`, {
        method: 'PATCH',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ action: 'accept' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'فشل في تحديث الحالة');
      }
      setModalMessage(`تم قبول الطلب ${item.requestNumber} وتحويله إلى قيد التنفيذ`);
      setShowSuccessModal(true);
      await fetchRequests();
    } catch (err: any) {
      setModalMessage(err.message || 'حدث خطأ أثناء التحديث');
      setShowErrorModal(true);
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    if (!rejectionReason.trim()) {
      setRejectError('سبب الرفض إلزامي');
      return;
    }

    setActionLoadingId(rejectTarget.id);
    setRejectError('');
    try {
      const res = await fetch(`/api/internal-requests/${rejectTarget.id}`, {
        method: 'PATCH',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          action: 'reject',
          rejectionReason: rejectionReason.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'فشل في رفض الطلب');
      }
      const rejectedNum = rejectTarget.requestNumber;
      setRejectTarget(null);
      setRejectionReason('');
      setModalMessage(`تم رفض الطلب ${rejectedNum}`);
      setShowSuccessModal(true);
      await fetchRequests();
    } catch (err: any) {
      setRejectError(err.message || 'حدث خطأ أثناء رفض الطلب');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      const res = await fetch(`/api/internal-requests/${deleteTarget.id}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'فشل في حذف الطلب');
      }
      setDeleteTarget(null);
      setModalMessage('تم حذف الطلب بنجاح');
      setShowSuccessModal(true);
      await fetchRequests();
    } catch (err: any) {
      setModalMessage(err.message || 'حدث خطأ أثناء الحذف');
      setShowErrorModal(true);
    } finally {
      setIsDeleting(false);
    }
  };

  const formatEnDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleDateString('en-GB');
    } catch {
      return iso;
    }
  };

  const formatMoney = (val: number | null) => {
    if (val === null || val === undefined) return '—';
    return `${Number(val).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })} ر.س`;
  };

  const formatEnDateTime = (iso: string | null) => {
    if (!iso) return '—';
    try {
      const d = new Date(iso);
      const dateStr = d.toLocaleDateString('en-GB');
      const timeStr = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
      return `${dateStr} ${timeStr}`;
    } catch {
      return iso;
    }
  };

  const formatDuration = (startIso: string | null, endIsoOrMs: string | number | null) => {
    if (!startIso || endIsoOrMs === null || endIsoOrMs === undefined) return null;
    const endMs =
      typeof endIsoOrMs === 'number' ? endIsoOrMs : new Date(endIsoOrMs).getTime();
    const rawDiff = endMs - new Date(startIso).getTime();
    if (Number.isNaN(rawDiff)) return null;
    const diffMs = Math.max(0, rawDiff);
    const totalMinutes = Math.floor(diffMs / 60000);
    if (totalMinutes < 1) return 'أقل من دقيقة';
    const days = Math.floor(totalMinutes / (60 * 24));
    const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
    const minutes = totalMinutes % 60;
    const parts: string[] = [];
    if (days > 0) parts.push(`${days} يوم`);
    if (hours > 0) parts.push(`${hours} ساعة`);
    if (minutes > 0 && days === 0) parts.push(`${minutes} دقيقة`);
    return parts.join(' و ') || 'أقل من دقيقة';
  };

  const getStatusBadge = (status: InternalRequestItem['status']) => {
    switch (status) {
      case 'جديد':
        return 'bg-blue-100 text-blue-800 border-blue-200';
      case 'قيد التنفيذ':
      case 'تحت المراجعة':
        return 'bg-amber-100 text-amber-800 border-amber-200';
      case 'تم التنفيذ':
        return 'bg-emerald-100 text-emerald-800 border-emerald-200';
      case 'مرفوض':
        return 'bg-rose-100 text-rose-800 border-rose-200';
      default:
        return 'bg-gray-100 text-gray-800 border-gray-200';
    }
  };

  return (
    <Layout>
      <Head>
        <title>الطلبات الداخلية (التشغيل والمحاسبة)</title>
      </Head>

      <div className={`min-h-screen bg-gray-100 py-8 px-4 sm:px-6 ${Style['tajawal-regular']}`} dir="rtl">
        <div className="w-full space-y-6">
          {/* Header */}
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">
                الطلبات الداخلية بين التشغيل والمحاسبة
              </h1>
              <p className="text-sm text-gray-500 mt-1">
                متابعة وإدارة الطلبات المتبادلة بين قسمي التشغيل والمحاسبة وربطها بالتنفيذ الفعلي
              </p>
            </div>

            {perms.canCreate && (
              <button
                type="button"
                onClick={() => {
                  const defaultCard = expenseCards.find((c) => c.isDefault) || expenseCards[0];
                  setCreateForm({
                    requestType: 'custody_feed',
                    requestedAmount: '',
                    expenseCard: defaultCard ? defaultCard.displayName || defaultCard.name : '',
                    notes: '',
                  });
                  setCreateError('');
                  setIsCreateOpen(true);
                }}
                className="bg-teal-800 text-white rounded-lg px-4 py-2.5 flex items-center gap-2 text-sm font-medium hover:bg-teal-700 transition-colors shadow-sm"
              >
                <PlusIcon className="w-4 h-4" />
                <span>إضافة طلب</span>
              </button>
            )}
          </div>

          {/* Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-xl p-5 shadow-sm border border-gray-200">
              <p className="text-xs font-medium text-gray-500">إجمالي الطلبات</p>
              <p className="text-2xl font-bold text-gray-900 mt-2 font-mono" dir="ltr">
                {summary.total}
              </p>
            </div>
            <div className="bg-white rounded-xl p-5 shadow-sm border border-amber-200 bg-amber-50/30">
              <p className="text-xs font-medium text-amber-800">طلبات مفتوحة (جديد / قيد التنفيذ)</p>
              <p className="text-2xl font-bold text-amber-900 mt-2 font-mono" dir="ltr">
                {summary.newCount + summary.underReviewCount}
              </p>
            </div>
            <div className="bg-white rounded-xl p-5 shadow-sm border border-emerald-200 bg-emerald-50/30">
              <p className="text-xs font-medium text-emerald-800">تم التنفيذ</p>
              <p className="text-2xl font-bold text-emerald-900 mt-2 font-mono" dir="ltr">
                {summary.fulfilledCount}
              </p>
            </div>
            <div className="bg-white rounded-xl p-5 shadow-sm border border-rose-200 bg-rose-50/30">
              <p className="text-xs font-medium text-rose-800">مرفوضة</p>
              <p className="text-2xl font-bold text-rose-900 mt-2 font-mono" dir="ltr">
                {summary.rejectedCount}
              </p>
            </div>
          </div>

          {/* Filters */}
          <section className="bg-white rounded-xl shadow-sm border border-gray-200 p-5">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
              <div className="md:col-span-4 flex flex-col gap-1.5">
                <label className="text-xs font-medium text-gray-700 text-right">حالة الطلب</label>
                <div className="relative w-full">
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="w-full appearance-none bg-gray-50 border border-gray-300 rounded-lg pr-3 pl-9 h-[40px] text-sm text-right"
                  >
                    <option value="all">جميع الحالات</option>
                    <option value="جديد">جديد</option>
                    <option value="قيد التنفيذ">قيد التنفيذ</option>
                    <option value="تم التنفيذ">تم التنفيذ</option>
                    <option value="مرفوض">مرفوض</option>
                  </select>
                  <ChevronDownIcon className="w-4 h-4 pointer-events-none text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                </div>
              </div>

              <div className="md:col-span-8 flex flex-col gap-1.5">
                <label className="text-xs font-medium text-gray-700 text-right">بحث</label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={searchFilter}
                    onChange={(e) => setSearchFilter(e.target.value)}
                    placeholder="بحث برقم الطلب، العنوان، الملاحظات، أو مقدم الطلب..."
                    className="w-full bg-gray-50 border border-gray-300 rounded-lg px-3 h-[40px] text-sm text-right"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setStatusFilter('all');
                      setSearchFilter('');
                    }}
                    title="إعادة تعيين الفلاتر"
                    aria-label="إعادة تعيين الفلاتر"
                    className="h-[40px] w-[42px] shrink-0 bg-gray-100 hover:bg-gray-200 border border-gray-300 text-gray-700 rounded-lg flex items-center justify-center transition-colors"
                  >
                    <RefreshIcon className="w-5 h-5" />
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* Table */}
          <section className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
            {loading ? (
              <div className="p-12 text-center text-gray-500">جاري تحميل الطلبات...</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="bg-teal-800 text-white">
                      <th className="p-3 text-center font-medium">رقم الطلب</th>
                      <th className="p-3 text-center font-medium">نوع الطلب</th>
                      <th className="p-3 text-center font-medium">المصدر</th>
                      <th className="p-3 text-right font-medium">تفاصيل الطلب</th>
                      <th className="p-3 text-center font-medium">المبلغ المطلوب</th>
                      <th className="p-3 text-center font-medium">المبلغ المنفّذ</th>
                      <th className="p-3 text-center font-medium">مقدّم الطلب</th>
                      <th className="p-3 text-center font-medium">التاريخ</th>
                      <th className="p-3 text-center font-medium">الحالة</th>
                      {(perms.canApprove || perms.canFeedCustody || perms.canDelete) && (
                        <th className="p-3 text-center font-medium">الإجراءات</th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {requests.length === 0 ? (
                      <tr>
                        <td
                          colSpan={perms.canApprove || perms.canFeedCustody || perms.canDelete ? 10 : 9}
                          className="p-10 text-center text-gray-500"
                        >
                          لا توجد طلبات مطابقة للبحث
                        </td>
                      </tr>
                    ) : (
                      requests.map((item) => {
                        const isOpen =
                          item.status === 'جديد' ||
                          item.status === 'قيد التنفيذ' ||
                          item.status === 'تحت المراجعة';
                        return (
                          <tr
                            key={item.id}
                            className="border-b border-gray-200 hover:bg-gray-50 transition-colors"
                          >
                            <td className="p-3 text-center font-mono whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => setSelectedRequest(item)}
                                className="font-bold text-teal-800 hover:text-teal-600 hover:underline cursor-pointer"
                                title="عرض تفاصيل الطلب والمدد الزمنية"
                              >
                                {item.requestNumber}
                              </button>
                            </td>
                            <td className="p-3 text-center whitespace-nowrap font-medium text-gray-800">
                              {item.requestType === 'custody_feed' ? 'تغذية عهدة' : item.requestType}
                            </td>
                            <td className="p-3 text-center whitespace-nowrap">
                              <span
                                className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                                  item.source === 'auto'
                                    ? 'bg-purple-100 text-purple-800'
                                    : 'bg-sky-100 text-sky-800'
                                }`}
                              >
                                {item.source === 'auto' ? 'تلقائي (مراقب الرصيد)' : 'يدوي'}
                              </span>
                            </td>
                            <td className="p-3 text-right max-w-xs">
                              <div className="font-semibold text-gray-900">{item.title}</div>
                              {item.notes && (
                                <div className="text-xs text-gray-500 mt-0.5 line-clamp-2">
                                  {item.notes}
                                </div>
                              )}
                              {item.status === 'مرفوض' && item.rejectionReason && (
                                <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded px-2 py-1 mt-1">
                                  سبب الرفض: {item.rejectionReason}
                                </div>
                              )}
                              {item.status === 'تم التنفيذ' && item.employeeCashId && (
                                <div className="text-xs text-emerald-700 mt-1 font-mono">
                                  مرتبط بحركة تغذية العهدة #{item.employeeCashId}
                                </div>
                              )}
                            </td>
                            <td className="p-3 text-center font-bold text-gray-900 font-mono whitespace-nowrap">
                              {formatMoney(item.requestedAmount)}
                            </td>
                            <td className="p-3 text-center font-mono whitespace-nowrap text-emerald-700 font-bold">
                              {formatMoney(item.fulfilledAmount)}
                            </td>
                            <td className="p-3 text-center text-gray-700">
                              {item.requestedBy || '—'}
                            </td>
                            <td className="p-3 text-center font-mono text-gray-600 whitespace-nowrap">
                              {formatEnDate(item.createdAt)}
                            </td>
                            <td className="p-3 text-center whitespace-nowrap">
                              <span
                                className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold border ${getStatusBadge(
                                  item.status
                                )}`}
                              >
                                {item.status}
                              </span>
                            </td>
                            {(perms.canApprove || perms.canFeedCustody || perms.canDelete) && (
                              <td className="p-3 text-center">
                                <div className="flex flex-wrap justify-center items-center gap-1.5">
                                  {perms.canApprove && item.status === 'جديد' && (
                                    <button
                                      type="button"
                                      disabled={actionLoadingId === item.id}
                                      onClick={() => void handleAcceptRequest(item)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100"
                                      title="قبول الطلب وتحويله إلى قيد التنفيذ"
                                    >
                                      <CheckCircleIcon className="w-3.5 h-3.5" />
                                      <span>قبول</span>
                                    </button>
                                  )}

                                  {(perms.canApprove || perms.canFeedCustody) &&
                                    (item.status === 'قيد التنفيذ' || item.status === 'تحت المراجعة') && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          router.push(`/admin/employee_cash?feedRequestId=${item.id}`)
                                        }
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-teal-800 text-white hover:bg-teal-700"
                                        title="الانتقال لتغذية العهدة وإتمام الطلب"
                                      >
                                        <CheckCircleIcon className="w-3.5 h-3.5" />
                                        <span>تغذية وتنفيذ</span>
                                        <ExternalLinkIcon className="w-3 h-3" />
                                      </button>
                                    )}

                                  {perms.canApprove && isOpen && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setRejectTarget(item);
                                        setRejectionReason('');
                                        setRejectError('');
                                      }}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100"
                                      title="رفض الطلب"
                                    >
                                      <XCircleIcon className="w-3.5 h-3.5" />
                                      <span>رفض</span>
                                    </button>
                                  )}

                                  {perms.canDelete && (
                                    <button
                                      type="button"
                                      onClick={() => setDeleteTarget(item)}
                                      className="p-1.5 rounded hover:bg-red-50 text-red-600 transition-colors"
                                      title="حذف"
                                    >
                                      <TrashIcon className="w-4 h-4" />
                                    </button>
                                  )}
                                </div>
                              </td>
                            )}
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>

        {/* Create Manual Request Modal */}
        {isCreateOpen && (
          <div
            className="fixed inset-0 bg-black/30 backdrop-blur-sm z-50 flex justify-center items-center p-4"
            onClick={() => setIsCreateOpen(false)}
          >
            <div
              className="bg-white rounded-2xl shadow-xl p-6 w-full max-w-lg"
              dir="rtl"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="text-xl font-bold text-gray-900 mb-2 text-center">
                إضافة طلب جديد
              </h3>
              <p className="text-xs text-gray-500 text-center mb-5">
                اختر نوع الطلب وأدخل التفاصيل المطلوبة لإرساله إلى القسم المختص.
              </p>

              <form onSubmit={handleCreateSubmit} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    نوع الطلب <span className="text-red-500">*</span>
                  </label>
                  <div className="relative w-full">
                    <select
                      value={createForm.requestType}
                      onChange={(e) =>
                        setCreateForm((prev) => ({ ...prev, requestType: e.target.value }))
                      }
                      className="w-full appearance-none border border-gray-300 rounded-lg pr-3 pl-9 h-[42px] text-sm text-right bg-gray-50"
                    >
                      <option value="custody_feed">طلب تغذية عهدة</option>
                    </select>
                    <ChevronDownIcon className="w-4 h-4 pointer-events-none text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    المبلغ المطلوب (ر.س) <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    dir="ltr"
                    lang="en"
                    value={createForm.requestedAmount}
                    onChange={(e) => {
                      const raw = e.target.value
                        .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
                        .replace(/[^0-9.]/g, '');
                      const parts = raw.split('.');
                      const cleaned =
                        parts.length > 2 ? `${parts[0]}.${parts.slice(1).join('')}` : raw;
                      setCreateForm((prev) => ({ ...prev, requestedAmount: cleaned }));
                    }}
                    style={{ fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif' }}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-right bg-gray-50"
                    placeholder="0.00"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    بطاقة المصروفات المحول إليها
                  </label>
                  <div className="relative w-full">
                    <select
                      value={createForm.expenseCard}
                      onChange={(e) =>
                        setCreateForm((prev) => ({ ...prev, expenseCard: e.target.value }))
                      }
                      className="w-full appearance-none border border-gray-300 rounded-lg pr-3 pl-9 h-[42px] text-sm text-right bg-gray-50 font-sans"
                    >
                      <option value="">اختر بطاقة المصروفات...</option>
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

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">البيان</label>
                  <textarea
                    rows={3}
                    value={createForm.notes}
                    onChange={(e) =>
                      setCreateForm((prev) => ({ ...prev, notes: e.target.value }))
                    }
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-right bg-gray-50"
                    placeholder="اذكر سبب أو غرض طلب تغذية العهدة..."
                  />
                </div>

                {createError && (
                  <p className="text-xs text-rose-600 bg-rose-50 border border-rose-200 rounded-lg p-2.5">
                    {createError}
                  </p>
                )}

                <div className="flex justify-center gap-3 pt-2">
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="bg-teal-800 hover:bg-teal-700 text-white px-6 py-2.5 rounded-lg text-sm font-medium disabled:opacity-50"
                  >
                    {isSubmitting ? 'جاري الإرسال...' : 'إرسال الطلب'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsCreateOpen(false)}
                    className="bg-white border border-gray-300 text-gray-700 px-6 py-2.5 rounded-lg text-sm font-medium hover:bg-gray-50"
                  >
                    إلغاء
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Reject Modal */}
        {rejectTarget && (
          <div
            className="fixed inset-0 bg-black/30 backdrop-blur-sm z-50 flex justify-center items-center p-4"
            onClick={() => setRejectTarget(null)}
          >
            <div
              className="bg-white rounded-2xl shadow-xl p-6 w-full max-w-md"
              dir="rtl"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="text-lg font-bold text-gray-900 mb-2">
                رفض الطلب {rejectTarget.requestNumber}
              </h3>
              <form onSubmit={handleConfirmReject} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    سبب الرفض <span className="text-red-500">*</span>
                  </label>
                  <textarea
                    rows={3}
                    value={rejectionReason}
                    onChange={(e) => {
                      setRejectionReason(e.target.value);
                      if (rejectError) setRejectError('');
                    }}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-right bg-gray-50"
                    placeholder="اكتب سبب رفض الطلب..."
                  />
                  {rejectError && <p className="text-xs text-rose-600 mt-1">{rejectError}</p>}
                </div>

                <div className="flex justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => setRejectTarget(null)}
                    className="bg-white border border-gray-300 text-gray-700 px-4 py-2 rounded-lg text-sm"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    disabled={actionLoadingId === rejectTarget.id}
                    className="bg-rose-600 hover:bg-rose-700 text-white px-5 py-2 rounded-lg text-sm font-medium disabled:opacity-50"
                  >
                    {actionLoadingId === rejectTarget.id ? 'جاري الرفض...' : 'تأكيد الرفض'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Delete Modal */}
        {deleteTarget && (
          <div
            className="fixed inset-0 bg-black/30 backdrop-blur-sm z-50 flex justify-center items-center p-4"
            onClick={() => setDeleteTarget(null)}
          >
            <div
              className="bg-white rounded-2xl shadow-xl p-6 w-full max-w-md"
              dir="rtl"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="text-lg font-bold text-gray-900 mb-2">تأكيد حذف الطلب</h3>
              <p className="text-sm text-gray-600 mb-5">
                هل أنت متأكد من حذف الطلب <strong>{deleteTarget.requestNumber}</strong>؟
              </p>
              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                  className="bg-white border border-gray-300 text-gray-700 px-4 py-2 rounded-lg text-sm"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={() => void handleConfirmDelete()}
                  className="bg-rose-600 hover:bg-rose-700 text-white px-5 py-2 rounded-lg text-sm font-medium disabled:opacity-50"
                >
                  {isDeleting ? 'جاري الحذف...' : 'تأكيد الحذف'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Request Details Modal */}
        {selectedRequest && (
          <div
            className="fixed inset-0 bg-black/30 backdrop-blur-sm z-50 flex justify-center items-center p-4"
            onClick={() => setSelectedRequest(null)}
          >
            <div
              className="bg-white rounded-2xl shadow-xl p-6 w-full max-w-2xl max-h-[90vh] overflow-y-auto"
              dir="rtl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-gray-200 pb-4 mb-5">
                <div>
                  <div className="flex items-center gap-2.5">
                    <h3 className="text-xl font-bold text-gray-900 font-mono">
                      {selectedRequest.requestNumber}
                    </h3>
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border ${getStatusBadge(
                        selectedRequest.status
                      )}`}
                    >
                      {selectedRequest.status}
                    </span>
                  </div>
                  <p className="text-sm text-gray-500 mt-1">{selectedRequest.title}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedRequest(null)}
                  className="text-gray-400 hover:text-gray-600 text-xl font-bold px-2"
                >
                  ×
                </button>
              </div>

              {/* Timing Metrics */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-5">
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-amber-800 mb-1">
                    <ClockIcon className="w-4 h-4" />
                    <span>الوقت المستغرق للتجاوب مع الطلب</span>
                  </div>
                  {selectedRequest.reviewedAt ? (
                    <>
                      <p className="text-sm font-bold text-gray-900">
                        {formatDuration(selectedRequest.createdAt, selectedRequest.reviewedAt)}
                      </p>
                      <p className="text-[11px] text-gray-500 mt-1 font-mono" dir="ltr">
                        {formatEnDateTime(selectedRequest.reviewedAt)}
                      </p>
                    </>
                  ) : (
                    <p className="text-sm font-bold text-amber-900">
                      {formatDuration(selectedRequest.createdAt, nowMs)}
                    </p>
                  )}
                </div>

                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-800 mb-1">
                    <CheckCircleIcon className="w-4 h-4" />
                    <span>الوقت المستغرق لتنفيذ الطلب</span>
                  </div>
                  {selectedRequest.status === 'مرفوض' ? (
                    <p className="text-sm font-bold text-rose-700">تم رفض الطلب</p>
                  ) : !selectedRequest.reviewedAt ? (
                    <p className="text-sm font-bold text-gray-500">لم يبدأ بعد</p>
                  ) : selectedRequest.fulfilledAt ? (
                    <>
                      <p className="text-sm font-bold text-gray-900">
                        {formatDuration(selectedRequest.reviewedAt, selectedRequest.fulfilledAt)}
                      </p>
                      <p className="text-[11px] text-gray-500 mt-1 font-mono" dir="ltr">
                        {formatEnDateTime(selectedRequest.fulfilledAt)}
                      </p>
                    </>
                  ) : (
                    <p className="text-sm font-bold text-emerald-900">
                      {formatDuration(selectedRequest.reviewedAt, nowMs)}
                    </p>
                  )}
                </div>
              </div>

              {/* Full Details Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm mb-5">
                <div className="bg-gray-50 rounded-lg p-3 border border-gray-200">
                  <span className="text-xs text-gray-500 block">نوع الطلب</span>
                  <span className="font-semibold text-gray-900">
                    {selectedRequest.requestType === 'custody_feed' ? 'طلب تغذية عهدة' : selectedRequest.requestType}
                  </span>
                </div>
                <div className="bg-gray-50 rounded-lg p-3 border border-gray-200">
                  <span className="text-xs text-gray-500 block">مصدر الطلب</span>
                  <span className="font-semibold text-gray-900">
                    {selectedRequest.source === 'auto' ? 'تلقائي (مراقب الرصيد)' : 'يدوي'}
                  </span>
                </div>
                <div className="bg-gray-50 rounded-lg p-3 border border-gray-200">
                  <span className="text-xs text-gray-500 block">المبلغ المطلوب</span>
                  <span className="font-bold text-gray-900 font-mono">{formatMoney(selectedRequest.requestedAmount)}</span>
                </div>
                <div className="bg-gray-50 rounded-lg p-3 border border-gray-200">
                  <span className="text-xs text-gray-500 block">المبلغ المنفّذ فعلياً</span>
                  <span className="font-bold text-emerald-700 font-mono">{formatMoney(selectedRequest.fulfilledAmount)}</span>
                </div>
                <div className="bg-gray-50 rounded-lg p-3 border border-gray-200">
                  <span className="text-xs text-gray-500 block">مقدّم الطلب</span>
                  <span className="font-semibold text-gray-900">{selectedRequest.requestedBy || '—'}</span>
                </div>
                <div className="bg-gray-50 rounded-lg p-3 border border-gray-200">
                  <span className="text-xs text-gray-500 block">المراجع / المعتمد</span>
                  <span className="font-semibold text-gray-900">{selectedRequest.reviewedBy || '—'}</span>
                </div>
                <div className="bg-gray-50 rounded-lg p-3 border border-gray-200">
                  <span className="text-xs text-gray-500 block">تاريخ ووقت الإنشاء</span>
                  <span className="font-mono text-gray-900" dir="ltr">{formatEnDateTime(selectedRequest.createdAt)}</span>
                </div>
                <div className="bg-gray-50 rounded-lg p-3 border border-gray-200">
                  <span className="text-xs text-gray-500 block">رقم حركة العهدة المرتبطة</span>
                  <span className="font-mono font-bold text-teal-800">
                    {selectedRequest.employeeCashId ? `#${selectedRequest.employeeCashId}` : 'غير مرتبط بعد'}
                  </span>
                </div>
                {selectedRequest.expenseCard && (
                  <div className="bg-gray-50 rounded-lg p-3 border border-gray-200">
                    <span className="text-xs text-gray-500 block">بطاقة المصروفات المحول إليها</span>
                    <span className="font-semibold text-gray-900 font-sans">{selectedRequest.expenseCard}</span>
                  </div>
                )}
                {selectedRequest.currentBalanceAtRequest !== null && (
                  <div className="bg-gray-50 rounded-lg p-3 border border-gray-200">
                    <span className="text-xs text-gray-500 block">رصيد العهدة عند الطلب</span>
                    <span className="font-mono text-gray-900">{formatMoney(selectedRequest.currentBalanceAtRequest)}</span>
                  </div>
                )}
                {selectedRequest.minBalanceThreshold !== null && (
                  <div className="bg-gray-50 rounded-lg p-3 border border-gray-200">
                    <span className="text-xs text-gray-500 block">الحد الأدنى المحدد وقتها</span>
                    <span className="font-mono text-gray-900">{formatMoney(selectedRequest.minBalanceThreshold)}</span>
                  </div>
                )}
              </div>

              {selectedRequest.notes && (
                <div className="bg-gray-50 rounded-lg p-3.5 border border-gray-200 mb-4">
                  <span className="text-xs text-gray-500 block mb-1">الملاحظات والتفاصيل</span>
                  <p className="text-sm text-gray-800 whitespace-pre-wrap">{selectedRequest.notes}</p>
                </div>
              )}

              {selectedRequest.status === 'مرفوض' && selectedRequest.rejectionReason && (
                <div className="bg-rose-50 rounded-lg p-3.5 border border-rose-200 mb-4">
                  <span className="text-xs font-bold text-rose-700 block mb-1">سبب الرفض</span>
                  <p className="text-sm text-rose-900">{selectedRequest.rejectionReason}</p>
                </div>
              )}

              <div className="flex flex-wrap justify-between items-center gap-3 pt-3 border-t border-gray-100">
                <div className="flex flex-wrap items-center gap-2">
                  {perms.canApprove && selectedRequest.status === 'جديد' && (
                    <button
                      type="button"
                      disabled={actionLoadingId === selectedRequest.id}
                      onClick={async () => {
                        const target = selectedRequest;
                        await handleAcceptRequest(target);
                        setSelectedRequest(null);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <CheckCircleIcon className="w-4 h-4" />
                      <span>قبول</span>
                    </button>
                  )}

                  {(perms.canApprove || perms.canFeedCustody) &&
                    (selectedRequest.status === 'قيد التنفيذ' ||
                      selectedRequest.status === 'تحت المراجعة') && (
                      <button
                        type="button"
                        onClick={() => {
                          const id = selectedRequest.id;
                          setSelectedRequest(null);
                          router.push(`/admin/employee_cash?feedRequestId=${id}`);
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium bg-teal-800 text-white hover:bg-teal-700"
                      >
                        <CheckCircleIcon className="w-4 h-4" />
                        <span>تغذية وتنفيذ</span>
                        <ExternalLinkIcon className="w-3.5 h-3.5" />
                      </button>
                    )}

                  {perms.canApprove &&
                    (selectedRequest.status === 'جديد' ||
                      selectedRequest.status === 'قيد التنفيذ' ||
                      selectedRequest.status === 'تحت المراجعة') && (
                      <button
                        type="button"
                        onClick={() => {
                          const target = selectedRequest;
                          setSelectedRequest(null);
                          setRejectTarget(target);
                          setRejectionReason('');
                          setRejectError('');
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100"
                      >
                        <XCircleIcon className="w-4 h-4" />
                        <span>رفض</span>
                      </button>
                    )}
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedRequest(null)}
                  className="bg-white border border-gray-300 text-gray-700 px-5 py-2 rounded-lg text-sm font-medium hover:bg-gray-50"
                >
                  إغلاق
                </button>
              </div>
            </div>
          </div>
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
