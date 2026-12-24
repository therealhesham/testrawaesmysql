import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Plus,
  Trash2,
  Save,
  CheckCircle2,
  AlertTriangle,
  GripVertical,
  Loader2,
  Layers,
  History,
  X,
  RotateCcw,
} from 'lucide-react';
import {
  WORKER_FEE_CATEGORIES,
  WorkerFeeCategoryKey,
  OfficeFeeSettings,
  OfficeFeeMilestone,
  createEmptyOfficeFeeSettings,
  normalizeOfficeFeeSettings,
  getMilestoneSumPercentage,
  calculateMilestoneUsdAmount,
  calculateMilestoneSarAmount,
  convertUsdToSar,
  USD_TO_SAR_RATE,
  validateOfficeFeeSettings,
} from '../lib/officeFeeSettings';
import { DEFAULT_STAGES, TimelineStage } from '../lib/timelineStage';
import { useSidebar } from '../utils/sidebarcontext';

interface OfficeFinancialConfigProps {
  office: {
    id: number;
    office?: string;
    commission?: any;
    feeSettings?: any;
  };
  onSaved?: (data: { commission: string; feeSettings: OfficeFeeSettings }) => void;
  onSuccess?: (msg: string) => void;
  onError?: (msg: string) => void;
}

const makeMilestoneId = () => `ms_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

/** Official New Saudi Riyal Symbol (SAMA) */
function SaudiRiyalIcon({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 1124.14 1256.39"
      fill="currentColor"
      className={className}
      aria-label="ريال سعودي"
    >
      <path d="M699.62,1113.02h0c-20.06,44.48-33.32,92.75-38.4,143.37l424.51-90.24c20.06-44.47,33.31-92.75,38.4-143.37l-424.51,90.24Z" />
      <path d="M1085.73,895.8c20.06-44.47,33.32-92.75,38.4-143.37l-330.68,70.33v-135.2l292.27-62.11c20.06-44.47,33.32-92.75,38.4-143.37l-330.68,70.27V66.13c-50.67,28.45-95.67,66.32-132.25,110.99v403.35l-132.25,28.11V0c-50.67,28.44-95.67,66.32-132.25,110.99v525.69l-295.91,62.88c-20.06,44.47-33.33,92.75-38.42,143.37l334.33-71.05v170.26l-358.3,76.14c-20.06,44.47-33.32,92.75-38.4,143.37l375.04-79.7c30.53-6.35,56.77-24.4,73.83-49.24l68.78-101.97v-.02c7.14-10.55,11.3-23.27,11.3-36.97v-149.98l132.25-28.11v270.4l424.53-90.28Z" />
    </svg>
  );
}

export default function OfficeFinancialConfig({
  office,
  onSaved,
  onSuccess,
  onError,
}: OfficeFinancialConfigProps) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const { toggleCollapse } = useSidebar();
  const [feeSettings, setFeeSettings] = useState<OfficeFeeSettings>(
    createEmptyOfficeFeeSettings()
  );
  const [stages, setStages] = useState<TimelineStage[]>(DEFAULT_STAGES);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localSuccess, setLocalSuccess] = useState<string | null>(null);

  // Add-category dropdown
  const [showAddMenu, setShowAddMenu] = useState(false);
  const addMenuRef = useRef<HTMLDivElement>(null);

  // Drag & Drop state
  const [draggedKey, setDraggedKey] = useState<WorkerFeeCategoryKey | null>(null);
  const [dragOverKey, setDragOverKey] = useState<WorkerFeeCategoryKey | null>(null);

  // Percentage quick-select popover state
  const [openPctId, setOpenPctId] = useState<string | null>(null);

  // Agreement History state
  const [history, setHistory] = useState<any[]>([]);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [expandedHistoryId, setExpandedHistoryId] = useState<number | null>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (addMenuRef.current && !addMenuRef.current.contains(e.target as Node)) {
        setShowAddMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    let active = true;
    const loadSettings = async () => {
      setLoading(true);
      setLocalError(null);
      try {
        const res = await fetch(`/api/offices/financial_settings?officeId=${office.id}`);
        if (!res.ok) throw new Error('فشل جلب الإعدادات المالية');
        const data = await res.json();
        if (!active) return;
        setFeeSettings(normalizeOfficeFeeSettings(data.feeSettings));
        if (Array.isArray(data.history)) {
          setHistory(data.history);
        }
        if (Array.isArray(data.stages) && data.stages.length > 0) {
          setStages(data.stages);
        } else {
          setStages(DEFAULT_STAGES);
        }
      } catch (err: any) {
        if (!active) return;
        setFeeSettings(normalizeOfficeFeeSettings(office.feeSettings));
        setLocalError(err?.message || 'تعذر تحميل الإعدادات المالية للمكتب');
      } finally {
        if (active) setLoading(false);
      }
    };
    loadSettings();
    return () => {
      active = false;
    };
  }, [office.id]);

  const getDefaultStage = (index: number): TimelineStage => {
    const visaStage = stages.find((s) => s.field === 'visaIssuance');
    const receiptStage = stages.find((s) => s.field === 'receipt');
    if (index === 0 && visaStage) return visaStage;
    if (index === 1 && receiptStage) return receiptStage;
    return stages[Math.min(index, stages.length - 1)] || DEFAULT_STAGES[0];
  };

  const enableCategory = (key: WorkerFeeCategoryKey) => {
    setLocalError(null);
    setShowAddMenu(false);
    setFeeSettings((prev) => {
      const current = prev.categories[key];
      const currentOrder = prev.order || WORKER_FEE_CATEGORIES.map((c) => c.key);
      const nextMilestones =
        current.milestones.length === 0
          ? [
              {
                id: makeMilestoneId(),
                stageField: getDefaultStage(0).field,
                stageLabel: getDefaultStage(0).label,
                percentage: 100,
              },
            ]
          : current.milestones;

      return {
        ...prev,
        order: currentOrder.includes(key) ? currentOrder : [...currentOrder, key],
        categories: {
          ...prev.categories,
          [key]: {
            ...current,
            enabled: true,
            milestones: nextMilestones,
          },
        },
      };
    });
  };

  const hideCategory = (key: WorkerFeeCategoryKey) => {
    setLocalError(null);
    setFeeSettings((prev) => ({
      ...prev,
      categories: {
        ...prev.categories,
        [key]: {
          ...prev.categories[key],
          enabled: false,
        },
      },
    }));
  };

  const updateCategoryFee = (
    key: WorkerFeeCategoryKey,
    rawVal: string,
    field: 'totalFee' | 'muslimFee' | 'nonMuslimFee' = 'totalFee'
  ) => {
    const cleaned = rawVal.replace(/[^0-9.]/g, '');
    const num = cleaned === '' ? 0 : parseFloat(cleaned);
    setLocalError(null);
    setFeeSettings((prev) => ({
      ...prev,
      categories: {
        ...prev.categories,
        [key]: {
          ...prev.categories[key],
          [field]: isNaN(num) ? 0 : num,
        },
      },
    }));
  };

  const toggleSplitByReligion = (key: WorkerFeeCategoryKey) => {
    setLocalError(null);
    setFeeSettings((prev) => {
      const current = prev.categories[key];
      const nextSplit = !current.splitByReligion;
      const baseFee = Number(current.totalFee) || 0;
      const nextMuslim =
        nextSplit && !(Number(current.muslimFee) > 0) && baseFee > 0
          ? baseFee
          : Number(current.muslimFee) || 0;
      const nextNonMuslim =
        nextSplit && !(Number(current.nonMuslimFee) > 0) && baseFee > 0
          ? baseFee
          : Number(current.nonMuslimFee) || 0;
      return {
        ...prev,
        categories: {
          ...prev.categories,
          [key]: {
            ...current,
            splitByReligion: nextSplit,
            muslimFee: nextMuslim,
            nonMuslimFee: nextNonMuslim,
          },
        },
      };
    });
  };

  const roundPct = (n: number) => Math.round(n * 100) / 100;

  const rebalanceOthers = (
    list: OfficeFeeMilestone[],
    fixedId: string,
    fixedPct: number
  ): OfficeFeeMilestone[] => {
    const clamped = Math.min(100, Math.max(0, roundPct(fixedPct)));
    const others = list.filter((m) => m.id !== fixedId);
    if (others.length === 0) {
      return list.map((m) => (m.id === fixedId ? { ...m, percentage: clamped } : m));
    }

    const remaining = Math.max(0, roundPct(100 - clamped));
    const othersSum = others.reduce((acc, m) => acc + (Number(m.percentage) || 0), 0);

    const newOtherMap = new Map<string, number>();
    let allocated = 0;

    others.forEach((m, idx) => {
      if (idx === others.length - 1) {
        newOtherMap.set(m.id, Math.max(0, roundPct(remaining - allocated)));
      } else {
        const share =
          othersSum > 0
            ? roundPct((remaining * (Number(m.percentage) || 0)) / othersSum)
            : roundPct(remaining / others.length);
        newOtherMap.set(m.id, share);
        allocated = roundPct(allocated + share);
      }
    });

    return list.map((m) =>
      m.id === fixedId
        ? { ...m, percentage: clamped }
        : { ...m, percentage: newOtherMap.get(m.id) ?? 0 }
    );
  };

  const addMilestone = (key: WorkerFeeCategoryKey) => {
    setLocalError(null);
    setFeeSettings((prev) => {
      const current = prev.categories[key];
      const defStage = getDefaultStage(current.milestones.length);
      const next: OfficeFeeMilestone = {
        id: makeMilestoneId(),
        stageField: defStage.field,
        stageLabel: defStage.label,
        percentage: 0,
      };
      const combined = [...current.milestones, next];
      const currentSum = getMilestoneSumPercentage(current.milestones);
      let balanced: OfficeFeeMilestone[];

      if (currentSum < 100) {
        balanced = combined.map((m) =>
          m.id === next.id ? { ...m, percentage: roundPct(100 - currentSum) } : m
        );
      } else {
        // Already at 100%: distribute evenly across all milestones so total stays 100%
        let allocated = 0;
        const even = roundPct(100 / combined.length);
        balanced = combined.map((m, idx) => {
          if (idx === combined.length - 1) {
            return { ...m, percentage: Math.max(0, roundPct(100 - allocated)) };
          }
          allocated = roundPct(allocated + even);
          return { ...m, percentage: even };
        });
      }

      return {
        ...prev,
        categories: {
          ...prev.categories,
          [key]: {
            ...current,
            milestones: balanced,
          },
        },
      };
    });
  };

  const updateMilestone = (
    key: WorkerFeeCategoryKey,
    milestoneId: string,
    patch: Partial<OfficeFeeMilestone>
  ) => {
    setLocalError(null);
    setFeeSettings((prev) => {
      const current = prev.categories[key];
      const updated = current.milestones.map((m) =>
        m.id === milestoneId ? { ...m, ...patch } : m
      );
      const nextMilestones =
        patch.percentage !== undefined
          ? rebalanceOthers(updated, milestoneId, patch.percentage)
          : updated;
      return {
        ...prev,
        categories: {
          ...prev.categories,
          [key]: {
            ...current,
            milestones: nextMilestones,
          },
        },
      };
    });
  };

  const removeMilestone = (key: WorkerFeeCategoryKey, milestoneId: string) => {
    setLocalError(null);
    setFeeSettings((prev) => {
      const current = prev.categories[key];
      const remainingList = current.milestones.filter((m) => m.id !== milestoneId);
      let balanced = remainingList;
      if (remainingList.length > 0) {
        balanced = rebalanceOthers(
          remainingList,
          remainingList[0].id,
          remainingList.length === 1 ? 100 : remainingList[0].percentage
        );
      }
      return {
        ...prev,
        categories: {
          ...prev.categories,
          [key]: {
            ...current,
            milestones: balanced,
          },
        },
      };
    });
  };

  const applyQuickSplit = (key: WorkerFeeCategoryKey, type: 'full' | 'half') => {
    setLocalError(null);
    const firstStage = getDefaultStage(0);
    const secondStage = getDefaultStage(1);
    const milestones: OfficeFeeMilestone[] =
      type === 'full'
        ? [
            {
              id: makeMilestoneId(),
              stageField: firstStage.field,
              stageLabel: firstStage.label,
              percentage: 100,
            },
          ]
        : [
            {
              id: makeMilestoneId(),
              stageField: firstStage.field,
              stageLabel: firstStage.label,
              percentage: 50,
            },
            {
              id: makeMilestoneId(),
              stageField: secondStage.field,
              stageLabel: secondStage.label,
              percentage: 50,
            },
          ];

    setFeeSettings((prev) => ({
      ...prev,
      categories: {
        ...prev.categories,
        [key]: {
          ...prev.categories[key],
          milestones,
        },
      },
    }));
  };

  // Drag & Drop handlers
  const handleDragStart = (e: React.DragEvent, key: WorkerFeeCategoryKey) => {
    setDraggedKey(key);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', key);
  };

  const handleDragOver = (e: React.DragEvent, targetKey: WorkerFeeCategoryKey) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (draggedKey && draggedKey !== targetKey && dragOverKey !== targetKey) {
      setDragOverKey(targetKey);
    }
  };

  const handleDrop = (e: React.DragEvent, targetKey: WorkerFeeCategoryKey) => {
    e.preventDefault();
    const sourceKey = draggedKey || (e.dataTransfer.getData('text/plain') as WorkerFeeCategoryKey);
    setDraggedKey(null);
    setDragOverKey(null);
    if (!sourceKey || sourceKey === targetKey) return;

    setFeeSettings((prev) => {
      const currentOrder = [...(prev.order || WORKER_FEE_CATEGORIES.map((c) => c.key))];
      const fromIdx = currentOrder.indexOf(sourceKey);
      const toIdx = currentOrder.indexOf(targetKey);
      if (fromIdx === -1 || toIdx === -1) return prev;
      currentOrder.splice(fromIdx, 1);
      currentOrder.splice(toIdx, 0, sourceKey);
      return { ...prev, order: currentOrder };
    });
  };

  const handleDragEnd = () => {
    setDraggedKey(null);
    setDragOverKey(null);
  };

  const handleSave = async () => {
    setLocalError(null);
    setLocalSuccess(null);

    const validationError = validateOfficeFeeSettings(feeSettings);
    if (validationError) {
      setLocalError(validationError);
      if (onError) onError(validationError);
      return;
    }

    setSaving(true);
    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
      const res = await fetch('/api/offices/financial_settings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          officeId: office.id,
          feeSettings,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data.error || 'فشل حفظ الإعدادات المالية';
        setLocalError(msg);
        if (onError) onError(msg);
        return;
      }

      const okMsg = data.message || 'تم حفظ الإعدادات المالية بنجاح';
      setLocalSuccess(okMsg);
      // Re-fetch settings so history includes fresh editor name + matched orders count
      try {
        const refRes = await fetch(`/api/offices/financial_settings?officeId=${office.id}`);
        if (refRes.ok) {
          const refData = await refRes.json();
          if (Array.isArray(refData.history)) setHistory(refData.history);
        } else if (Array.isArray(data.history)) {
          setHistory(data.history);
        }
      } catch {
        if (Array.isArray(data.history)) setHistory(data.history);
      }
      if (onSuccess) onSuccess(okMsg);
      if (onSaved) {
        onSaved({
          commission: office.commission?.toString() || '0',
          feeSettings: data.feeSettings || feeSettings,
        });
      }
      setTimeout(() => setLocalSuccess(null), 3500);
    } catch (err: any) {
      const msg = err?.message || 'حدث خطأ أثناء الحفظ';
      setLocalError(msg);
      if (onError) onError(msg);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16 text-teal-800 gap-2">
        <Loader2 className="w-5 h-5 animate-spin" />
        <span className="text-sm font-medium">جاري تحميل الإعدادات المالية للمكتب...</span>
      </div>
    );
  }

  const orderedCategories = (feeSettings.order || WORKER_FEE_CATEGORIES.map((c) => c.key))
    .map((key) => WORKER_FEE_CATEGORIES.find((c) => c.key === key))
    .filter((m): m is (typeof WORKER_FEE_CATEGORIES)[number] => Boolean(m));

  const enabledCategories = orderedCategories.filter(
    (meta) => feeSettings.categories[meta.key]?.enabled
  );
  const disabledCategories = orderedCategories.filter(
    (meta) => !feeSettings.categories[meta.key]?.enabled
  );

  return (
    <div className="space-y-5 text-right" dir="rtl">
      {/* Clean Action Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-gray-200">
        <div>
          <h4 className="text-lg font-bold text-gray-900">اتفاقية المكتب المالية</h4>
          <p className="text-xs text-gray-500 mt-0.5">
            تفاصيل التعامل المالي والية استحقاق الدفعات
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {/* History Button */}
          <button
            type="button"
            onClick={() => setShowHistoryModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-sm font-semibold bg-white border border-gray-300 text-gray-700 hover:bg-gray-50 hover:border-gray-400 transition shadow-2xs"
          >
            <History className="w-4 h-4 text-gray-500" />
            <span>سجل الاتفاقيات</span>
            {history.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-full text-[11px] font-bold bg-gray-100 text-gray-700 font-mono">
                {history.length}
              </span>
            )}
          </button>

          {/* Add Category Dropdown */}
          {disabledCategories.length > 0 && (
            <div className="relative" ref={addMenuRef}>
              <button
                type="button"
                onClick={() => setShowAddMenu((v) => !v)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-semibold bg-white border border-teal-600 text-teal-800 hover:bg-teal-50 transition shadow-2xs"
              >
                <Plus className="w-4 h-4" />
                <span>إضافة فئة</span>
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showAddMenu ? 'rotate-180' : ''}`} />
              </button>

              {showAddMenu && (
                <div className="absolute left-0 mt-2 w-72 bg-white border border-gray-200 rounded-xl shadow-xl z-40 overflow-hidden py-1.5">
                  {disabledCategories.map((meta) => (
                    <button
                      key={meta.key}
                      type="button"
                      onClick={() => enableCategory(meta.key)}
                      className="w-full px-3.5 py-2.5 text-right hover:bg-teal-50/70 transition flex items-start gap-2.5"
                    >
                      <span
                        className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${
                          meta.gender === 'female' ? 'bg-pink-500' : 'bg-sky-500'
                        }`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-gray-800">{meta.label}</span>
                          <span className="text-[11px] font-medium text-gray-400">
                            {meta.gender === 'female' ? 'نسائي' : 'رجالي'}
                          </span>
                        </div>
                        <p className="text-[11px] text-gray-500 mt-0.5 leading-snug">
                          {meta.shortDesc}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Save Button */}
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold bg-[#1A4D4F] text-white hover:bg-[#153e40] transition shadow-sm disabled:opacity-60 disabled:cursor-wait"
          >
            {saving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>جاري الحفظ...</span>
              </>
            ) : (
              <>
                <Save className="w-4 h-4" />
                <span>حفظ التغييرات</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Floating Toast Feedback (below navbar, next to sidebar) */}
      {(localError || localSuccess) && (
        <div
          dir="rtl"
          className={`fixed top-[4.75rem] z-[9999] flex items-center gap-2.5 px-4 py-2.5 rounded-xl shadow-lg border text-sm font-bold transition-all duration-300 ${
            toggleCollapse ? 'right-24' : 'right-[21.5rem]'
          } ${
            localError
              ? 'bg-red-600 text-white border-red-700'
              : 'bg-[#1A4D4F] text-white border-teal-800'
          }`}
        >
          {localError ? (
            <AlertTriangle className="w-4 h-4 shrink-0 text-white" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-300" />
          )}
          <span>{localError || localSuccess}</span>
        </div>
      )}

      {/* Active Categories List (Drag & Drop) */}
      {enabledCategories.length === 0 ? (
        <div className="py-14 px-6 rounded-2xl bg-gray-50/80 border border-gray-200 flex flex-col items-center justify-center text-center">
          <div className="w-12 h-12 rounded-2xl bg-white border border-gray-200 shadow-2xs flex items-center justify-center text-teal-700 mb-3">
            <Layers className="w-6 h-6" />
          </div>
          <h5 className="text-sm font-bold text-gray-800">لم تتم إضافة فئات رسوم لهذا المكتب بعد</h5>
          <p className="text-xs text-gray-500 mt-1 mb-4 max-w-sm">
            اختر فقط الفئات التي يوفرها المكتب (مثل: نسائي غير معين أو رجالي وكالة رجالية) وحدد رسومها ومراحل استحقاقها.
          </p>
          {disabledCategories.length > 0 && (
            <button
              type="button"
              onClick={() => setShowAddMenu(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-[#1A4D4F] text-white hover:bg-[#153e40] transition shadow-sm"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة أول فئة</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {enabledCategories.map((meta) => {
            const cat = feeSettings.categories[meta.key];
            const sumPct = getMilestoneSumPercentage(cat.milestones);
            const isValidSum = Math.abs(sumPct - 100) <= 0.01;
            const remainingPct = Math.round((100 - sumPct) * 100) / 100;
            const isDragging = draggedKey === meta.key;
            const isDragOver = dragOverKey === meta.key;

            return (
              <div
                key={meta.key}
                draggable
                onDragStart={(e) => handleDragStart(e, meta.key)}
                onDragOver={(e) => handleDragOver(e, meta.key)}
                onDragLeave={() => {
                  if (dragOverKey === meta.key) setDragOverKey(null);
                }}
                onDrop={(e) => handleDrop(e, meta.key)}
                onDragEnd={handleDragEnd}
                className={`rounded-2xl bg-white border transition-all duration-200 ${
                  isDragging
                    ? 'opacity-50 scale-[0.99] border-teal-500 shadow-lg'
                    : isDragOver
                      ? 'border-teal-600 ring-2 ring-teal-500/25 shadow-md'
                      : 'border-gray-200 shadow-2xs hover:border-gray-300'
                }`}
              >
                {/* Card Header */}
                <div className="px-4 py-3.5 bg-gray-50/60 border-b border-gray-100 rounded-t-2xl flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      title="اسحب لإعادة الترتيب"
                      className="p-1.5 rounded-lg text-gray-400 hover:text-teal-700 hover:bg-gray-100 cursor-grab active:cursor-grabbing shrink-0 transition"
                    >
                      <GripVertical className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-gray-900">{meta.label}</span>
                        <span
                          className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            meta.gender === 'female'
                              ? 'bg-pink-50 text-pink-700 border border-pink-200'
                              : 'bg-sky-50 text-sky-700 border border-sky-200'
                          }`}
                        >
                          {meta.gender === 'female' ? 'نسائي' : 'رجالي'}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full ${
                            isValidSum
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-amber-50 text-amber-700'
                          }`}
                        >
                          {isValidSum ? (
                            <>
                              <CheckCircle2 className="w-3 h-3" />
                              <span>100%</span>
                            </>
                          ) : (
                            <>
                              <AlertTriangle className="w-3 h-3" />
                              <span>
                                {sumPct}% ({remainingPct > 0 ? `متبقي ${remainingPct}%` : `زيادة ${Math.abs(remainingPct)}%`})
                              </span>
                            </>
                          )}
                        </span>
                      </div>
                      <p className="text-[11px] text-gray-500 truncate mt-0.5">{meta.shortDesc}</p>
                    </div>
                  </div>

                  {/* Fee Input(s) + Religion Split Toggle + Live SAR + Remove */}
                  <div className="flex items-start gap-2.5 self-end md:self-auto shrink-0 flex-wrap justify-end">
                    <button
                      type="button"
                      onClick={() => toggleSplitByReligion(meta.key)}
                      title="تحديد رسوم مختلفة للمسلم وغير المسلم في هذه الفئة"
                      className={`h-10 inline-flex items-center gap-2 px-3.5 rounded-xl text-xs font-bold border transition cursor-pointer shrink-0 ${
                        cat.splitByReligion ? 'mt-5' : ''
                      } ${
                        cat.splitByReligion
                          ? 'bg-teal-50 text-teal-800 border-teal-500'
                          : 'bg-white text-gray-700 border-gray-300 hover:border-teal-400 hover:text-teal-800'
                      }`}
                    >
                      <span
                        className={`w-4 h-4 rounded flex items-center justify-center border text-[11px] leading-none transition ${
                          cat.splitByReligion
                            ? 'bg-[#1A4D4F] border-[#1A4D4F] text-white'
                            : 'border-gray-300 bg-white'
                        }`}
                      >
                        {cat.splitByReligion ? '✓' : ''}
                      </span>
                      <span>حسب الديانة</span>
                    </button>

                    {cat.splitByReligion ? (
                      <div className="flex items-start gap-2.5">
                        {/* Muslim Fee */}
                        <div className="flex flex-col items-end gap-1">
                          <span className="h-4 leading-4 text-[11px] font-bold text-emerald-700 self-start">
                            {meta.gender === 'female' ? 'مسلمة' : 'مسلم'}
                          </span>
                          <div className="relative w-36">
                            <input
                              type="text"
                              inputMode="decimal"
                              dir="ltr"
                              value={!cat.muslimFee ? '' : String(cat.muslimFee)}
                              onChange={(e) => updateCategoryFee(meta.key, e.target.value, 'muslimFee')}
                              placeholder="0.00"
                              className="w-full h-10 bg-white border border-emerald-300 rounded-xl pl-8 pr-3 text-left font-mono text-sm font-bold text-gray-900 focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-teal-500"
                            />
                            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-gray-400 pointer-events-none">
                              $
                            </span>
                          </div>
                          <div dir="ltr" className="relative w-36 pl-8 pr-3 text-left flex items-center text-xs font-bold text-teal-800 font-mono">
                            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-teal-700 pointer-events-none">
                              <SaudiRiyalIcon className="w-3 h-3" />
                            </span>
                            <span>{convertUsdToSar(cat.muslimFee || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}</span>
                          </div>
                        </div>

                        {/* Non-Muslim Fee */}
                        <div className="flex flex-col items-end gap-1">
                          <span className="h-4 leading-4 text-[11px] font-bold text-slate-600 self-start">
                            {meta.gender === 'female' ? 'غير مسلمة' : 'غير مسلم'}
                          </span>
                          <div className="relative w-36">
                            <input
                              type="text"
                              inputMode="decimal"
                              dir="ltr"
                              value={!cat.nonMuslimFee ? '' : String(cat.nonMuslimFee)}
                              onChange={(e) => updateCategoryFee(meta.key, e.target.value, 'nonMuslimFee')}
                              placeholder="0.00"
                              className="w-full h-10 bg-white border border-gray-300 rounded-xl pl-8 pr-3 text-left font-mono text-sm font-bold text-gray-900 focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-teal-500"
                            />
                            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-gray-400 pointer-events-none">
                              $
                            </span>
                          </div>
                          <div dir="ltr" className="relative w-36 pl-8 pr-3 text-left flex items-center text-xs font-bold text-teal-800 font-mono">
                            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-teal-700 pointer-events-none">
                              <SaudiRiyalIcon className="w-3 h-3" />
                            </span>
                            <span>{convertUsdToSar(cat.nonMuslimFee || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}</span>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col items-end gap-1">
                        <div className="relative w-36">
                          <input
                            type="text"
                            inputMode="decimal"
                            dir="ltr"
                            value={cat.totalFee === 0 ? '' : String(cat.totalFee)}
                            onChange={(e) => updateCategoryFee(meta.key, e.target.value)}
                            placeholder="0.00"
                            className="w-full h-10 bg-white border border-gray-300 rounded-xl pl-8 pr-3 text-left font-mono text-sm font-bold text-gray-900 focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-teal-500"
                          />
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-gray-400 pointer-events-none">
                            $
                          </span>
                        </div>
                        <div dir="ltr" className="relative w-36 pl-8 pr-3 text-left flex items-center text-xs font-bold text-teal-800 font-mono">
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-teal-700 pointer-events-none">
                            <SaudiRiyalIcon className="w-3 h-3" />
                          </span>
                          <span>{convertUsdToSar(cat.totalFee).toLocaleString('en-US', { maximumFractionDigits: 2 })}</span>
                        </div>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => hideCategory(meta.key)}
                      title="إزالة الفئة من هذا المكتب"
                      className={`h-10 w-10 flex items-center justify-center rounded-xl text-gray-400 hover:text-red-600 hover:bg-red-50 transition shrink-0 ${
                        cat.splitByReligion ? 'mt-5' : ''
                      }`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Progress Bar */}
                <div className="h-1 w-full bg-gray-100">
                  <div
                    className={`h-full transition-all duration-300 ${
                      isValidSum ? 'bg-emerald-500' : sumPct > 100 ? 'bg-red-500' : 'bg-amber-400'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(0, sumPct))}%` }}
                  />
                </div>

                {/* Milestones Body */}
                <div className="p-4 space-y-2.5">
                  {cat.milestones.map((ms, idx) => {
                    const usdAmount = calculateMilestoneUsdAmount(cat.totalFee, ms.percentage);
                    const sarAmount = calculateMilestoneSarAmount(cat.totalFee, ms.percentage);
                    return (
                      <div
                        key={ms.id}
                        className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center"
                      >
                        <div className="md:col-span-6 flex items-center gap-2">
                          <span className="w-6 h-6 rounded-full bg-gray-100 text-gray-600 text-xs font-bold flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          <div className="relative flex-1">
                            <select
                              value={ms.stageField}
                              onChange={(e) => {
                                const selected = stages.find((s) => s.field === e.target.value);
                                updateMilestone(meta.key, ms.id, {
                                  stageField: e.target.value,
                                  stageLabel: selected?.label || e.target.value,
                                });
                              }}
                              style={{ backgroundImage: 'none' }}
                              className="w-full appearance-none bg-white border border-gray-200 rounded-xl py-2 pr-3 pl-9 text-right text-sm text-gray-800 hover:border-gray-300 focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-teal-500 cursor-pointer transition"
                            >
                              {stages.map((st, sIdx) => (
                                <option key={st.field} value={st.field}>
                                  {(st.order != null ? st.order + 1 : sIdx + 1)} - {st.label}
                                </option>
                              ))}
                            </select>
                            <ChevronDown className="w-4 h-4 pointer-events-none text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          </div>
                        </div>

                        <div className="md:col-span-2 relative">
                          <div className="relative flex items-center bg-white border border-gray-200 rounded-xl hover:border-gray-300 focus-within:ring-2 focus-within:ring-teal-500 focus-within:border-teal-500 transition">
                            <input
                              type="text"
                              inputMode="decimal"
                              dir="ltr"
                              value={ms.percentage === 0 ? '' : String(ms.percentage)}
                              onFocus={() => setOpenPctId(ms.id)}
                              onBlur={() => setTimeout(() => setOpenPctId((curr) => (curr === ms.id ? null : curr)), 120)}
                              onChange={(e) => {
                                const cleaned = e.target.value.replace(/[^0-9.]/g, '');
                                const pct = cleaned === '' ? 0 : parseFloat(cleaned);
                                updateMilestone(meta.key, ms.id, {
                                  percentage: isNaN(pct) ? 0 : Math.min(100, pct),
                                });
                              }}
                              placeholder="50"
                              className="w-full bg-transparent border-none outline-none focus:ring-0 pl-7 pr-7 py-2 text-center font-mono text-sm font-bold text-gray-900"
                            />
                            <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-gray-400 pointer-events-none">
                              %
                            </span>
                            <button
                              type="button"
                              tabIndex={-1}
                              onMouseDown={(e) => {
                                e.preventDefault();
                                setOpenPctId((curr) => (curr === ms.id ? null : ms.id));
                              }}
                              className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded text-gray-400 hover:text-teal-700 transition"
                              title="خيارات سريعة"
                            >
                              <ChevronDown className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          {openPctId === ms.id && (
                            <div className="absolute left-0 right-0 mt-1 bg-white border border-gray-200 rounded-xl shadow-lg z-30 p-1 grid grid-cols-2 gap-1">
                              {[25, 50, 75, 100].map((val) => {
                                const active = Number(ms.percentage) === val;
                                return (
                                  <button
                                    key={val}
                                    type="button"
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      updateMilestone(meta.key, ms.id, { percentage: val });
                                      setOpenPctId(null);
                                    }}
                                    className={`py-1.5 rounded-lg font-mono text-xs font-bold transition ${
                                      active
                                        ? 'bg-[#1A4D4F] text-white'
                                        : 'text-gray-700 hover:bg-teal-50 hover:text-teal-900'
                                    }`}
                                  >
                                    {val}%
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        <div className="md:col-span-3">
                          {cat.splitByReligion ? (
                            <div className="bg-teal-50/60 border border-teal-100 rounded-xl px-2.5 py-1.5 grid grid-cols-2 gap-2 text-[11px]">
                              <div className="flex flex-col items-center border-l border-teal-200/70 pl-1.5">
                                <span className="text-[10px] font-bold text-emerald-700">
                                  {meta.gender === 'female' ? 'مسلمة' : 'مسلم'}
                                </span>
                                <span dir="ltr" className="font-mono font-bold text-gray-600">
                                  ${calculateMilestoneUsdAmount(cat.muslimFee || 0, ms.percentage).toLocaleString('en-US', { maximumFractionDigits: 2 })}
                                </span>
                                <span dir="ltr" className="inline-flex items-center gap-0.5 font-mono font-extrabold text-teal-900">
                                  <SaudiRiyalIcon className="w-2.5 h-2.5 text-teal-800" />
                                  {calculateMilestoneSarAmount(cat.muslimFee || 0, ms.percentage).toLocaleString('en-US', { maximumFractionDigits: 2 })}
                                </span>
                              </div>
                              <div className="flex flex-col items-center">
                                <span className="text-[10px] font-bold text-slate-600">
                                  {meta.gender === 'female' ? 'غير مسلمة' : 'غير مسلم'}
                                </span>
                                <span dir="ltr" className="font-mono font-bold text-gray-600">
                                  ${calculateMilestoneUsdAmount(cat.nonMuslimFee || 0, ms.percentage).toLocaleString('en-US', { maximumFractionDigits: 2 })}
                                </span>
                                <span dir="ltr" className="inline-flex items-center gap-0.5 font-mono font-extrabold text-teal-900">
                                  <SaudiRiyalIcon className="w-2.5 h-2.5 text-teal-800" />
                                  {calculateMilestoneSarAmount(cat.nonMuslimFee || 0, ms.percentage).toLocaleString('en-US', { maximumFractionDigits: 2 })}
                                </span>
                              </div>
                            </div>
                          ) : (
                            <div className="bg-teal-50/60 border border-teal-100 rounded-xl px-3 py-1.5 flex justify-center">
                              <div dir="ltr" className="inline-grid grid-cols-[14px_auto] gap-x-1.5 gap-y-0.5 items-center text-left font-mono text-xs leading-tight">
                                <span className="text-gray-500 font-bold text-center">$</span>
                                <span className="font-bold text-gray-600">
                                  {usdAmount.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                                </span>
                                <span className="text-teal-800 flex items-center justify-center">
                                  <SaudiRiyalIcon className="w-3 h-3" />
                                </span>
                                <span className="font-extrabold text-teal-900">
                                  {sarAmount.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                                </span>
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="md:col-span-1 flex justify-end md:justify-center">
                          <button
                            type="button"
                            onClick={() => removeMilestone(meta.key, ms.id)}
                            title="حذف المرحلة"
                            className="p-2 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  {/* Bottom Inline Controls */}
                  <div className="pt-2 flex items-center justify-between flex-wrap gap-2 border-t border-gray-100">
                    <button
                      type="button"
                      onClick={() => addMilestone(meta.key)}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-700 hover:text-teal-900 px-2 py-1 rounded-lg hover:bg-teal-50 transition"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>إضافة مرحلة استحقاق</span>
                    </button>

                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-gray-400">تقسيم سريع:</span>
                      <button
                        type="button"
                        onClick={() => applyQuickSplit(meta.key, 'full')}
                        className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-gray-100 text-gray-700 hover:bg-teal-100 hover:text-teal-900 transition"
                      >
                        100%
                      </button>
                      <button
                        type="button"
                        onClick={() => applyQuickSplit(meta.key, 'half')}
                        className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-gray-100 text-gray-700 hover:bg-teal-100 hover:text-teal-900 transition"
                      >
                        50 / 50
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {/* Agreement History Modal */}
      {showHistoryModal && (
        <div
          className="fixed inset-0 z-[9998] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
          dir="rtl"
          onClick={() => setShowHistoryModal(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-gray-200 w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-gray-200 flex items-center justify-between bg-gray-50/70">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-teal-900 text-white flex items-center justify-center">
                  <History className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-base font-bold text-gray-900">سجل الاتفاقيات المالية السابقة</h4>
                  <p className="text-xs text-gray-500">{office.office || ''}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowHistoryModal(false)}
                className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-200/70 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 flex-1">
              {history.length === 0 ? (
                <div className="text-center py-12 text-sm text-gray-500">
                  لا توجد نسخ اتفاقيات محفوظة لهذا المكتب بعد.
                </div>
              ) : (
                history.map((item) => {
                  const isActive = !item.effectiveTo;
                  const histCats = WORKER_FEE_CATEGORIES.filter(
                    (meta) => item.feeSettings?.categories?.[meta.key]?.enabled
                  );
                  const formatDt = (val: string) =>
                    new Date(val).toLocaleString('en-GB', {
                      year: 'numeric',
                      month: '2-digit',
                      day: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                    });

                  return (
                    <div
                      key={item.id}
                      className={`rounded-xl border p-4 space-y-3 ${
                        isActive
                          ? 'border-teal-300 bg-teal-50/30'
                          : 'border-gray-200 bg-white'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-gray-100">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                              isActive
                                ? 'bg-teal-700 text-white'
                                : 'bg-gray-100 text-gray-600'
                            }`}
                          >
                            {isActive ? 'الاتفاقية الحالية' : 'اتفاقية سابقة'}
                          </span>
                          <span className="text-xs font-mono text-gray-600" dir="ltr">
                            {formatDt(item.effectiveFrom)}
                            {' → '}
                            {item.effectiveTo ? formatDt(item.effectiveTo) : 'حتى الآن'}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedHistoryId((curr) => (curr === item.id ? null : item.id))
                            }
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                              (item.ordersCount || 0) > 0
                                ? 'bg-teal-50 text-teal-800 border-teal-200 hover:bg-teal-100'
                                : 'bg-gray-50 text-gray-500 border-gray-200'
                            }`}
                          >
                            <span>
                              {item.ordersCount > 0
                                ? `${item.ordersCount} ${item.ordersCount === 1 ? 'عقد' : item.ordersCount === 2 ? 'عقدان' : 'عقود'}`
                                : '0 عقود'}
                            </span>
                            {item.ordersCount > 0 && (
                              <ChevronDown
                                className={`w-3 h-3 transition-transform ${
                                  expandedHistoryId === item.id ? 'rotate-180' : ''
                                }`}
                              />
                            )}
                          </button>
                          <span className="text-xs text-gray-500">بواسطة: {item.changedBy || 'غير محدد'}</span>
                          {!isActive && (
                            <button
                              type="button"
                              onClick={() => {
                                setFeeSettings(normalizeOfficeFeeSettings(item.feeSettings));
                                setShowHistoryModal(false);
                                setLocalSuccess('تم تحميل الاتفاقية السابقة في المحرر — اضغط "حفظ التغييرات" لاعتمادها');
                                setTimeout(() => setLocalSuccess(null), 4500);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold bg-white border border-teal-300 text-teal-800 hover:bg-teal-50 transition"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>استعادة</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {histCats.length === 0 ? (
                        <p className="text-xs text-gray-400">لا توجد فئات مفعلة في هذه النسخة</p>
                      ) : (
                        <div className="space-y-2">
                          {histCats.map((meta) => {
                            const c = item.feeSettings.categories[meta.key];
                            return (
                              <div
                                key={meta.key}
                                className="rounded-lg bg-white border border-gray-100 p-3 flex flex-col gap-1.5"
                              >
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                  <span className="text-xs font-bold text-gray-900">{meta.label}</span>
                                  {c.splitByReligion ? (
                                    <div className="flex items-center gap-3 text-xs flex-wrap">
                                      <span className="inline-flex items-center gap-1.5 bg-emerald-50 border border-emerald-200 rounded-md px-2 py-0.5">
                                        <span className="font-bold text-emerald-700">{meta.gender === 'female' ? 'مسلمة' : 'مسلم'}:</span>
                                        <span dir="ltr" className="font-mono font-bold text-gray-700">
                                          ${Number(c.muslimFee || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}
                                        </span>
                                        <span dir="ltr" className="inline-flex items-center gap-0.5 font-mono font-bold text-teal-800">
                                          <SaudiRiyalIcon className="w-3 h-3" />
                                          {convertUsdToSar(c.muslimFee || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}
                                        </span>
                                      </span>
                                      <span className="inline-flex items-center gap-1.5 bg-gray-50 border border-gray-200 rounded-md px-2 py-0.5">
                                        <span className="font-bold text-slate-600">{meta.gender === 'female' ? 'غير مسلمة' : 'غير مسلم'}:</span>
                                        <span dir="ltr" className="font-mono font-bold text-gray-700">
                                          ${Number(c.nonMuslimFee || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}
                                        </span>
                                        <span dir="ltr" className="inline-flex items-center gap-0.5 font-mono font-bold text-teal-800">
                                          <SaudiRiyalIcon className="w-3 h-3" />
                                          {convertUsdToSar(c.nonMuslimFee || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}
                                        </span>
                                      </span>
                                    </div>
                                  ) : (
                                    <div className="flex items-center gap-3 font-mono text-xs" dir="ltr">
                                      <span className="font-bold text-gray-700">
                                        ${Number(c.totalFee || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}
                                      </span>
                                      <span className="inline-flex items-center gap-1 font-bold text-teal-800">
                                        <SaudiRiyalIcon className="w-3 h-3" />
                                        {convertUsdToSar(c.totalFee).toLocaleString('en-US', { maximumFractionDigits: 2 })}
                                      </span>
                                    </div>
                                  )}
                                </div>
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  {(c.milestones || []).map((m: OfficeFeeMilestone, i: number) => (
                                    <span
                                      key={m.id || i}
                                      className="text-[11px] bg-gray-50 border border-gray-200 text-gray-700 rounded-md px-2 py-0.5"
                                    >
                                      {m.stageLabel}: <strong className="font-mono">{m.percentage}%</strong>
                                    </span>
                                  ))}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                      {expandedHistoryId === item.id && Array.isArray(item.orders) && item.orders.length > 0 && (
                        <div className="mt-2 border border-gray-200 rounded-lg overflow-hidden bg-white">
                          <div className="bg-gray-50 px-3 py-2 text-[11px] font-bold text-gray-600 border-b border-gray-200">
                            العقود التي سرت عليها هذه الاتفاقية ({item.orders.length})
                          </div>
                          <div className="max-h-48 overflow-y-auto divide-y divide-gray-100">
                            {item.orders.map((ord: any) => (
                              <a
                                key={ord.id}
                                href={`/admin/track_order/${ord.id}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="px-3 py-2 flex items-center justify-between gap-2 text-xs hover:bg-teal-50/50 transition"
                              >
                                <div className="min-w-0 flex-1 flex items-center gap-2 flex-wrap">
                                  <span className="font-mono font-bold text-teal-800">
                                    {ord.contractNumber || `#${ord.id}`}
                                  </span>
                                  <span className="font-semibold text-gray-800 truncate">
                                    {ord.clientName}
                                  </span>
                                  <span className="text-gray-400">•</span>
                                  <span className="text-gray-600 truncate">{ord.maidName}</span>
                                </div>
                                <span dir="ltr" className="font-mono text-[11px] text-gray-500 shrink-0">
                                  {ord.createdAt ? new Date(ord.createdAt).toLocaleDateString('en-CA') : '—'}
                                </span>
                              </a>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
