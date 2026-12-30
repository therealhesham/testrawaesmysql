import React, { useEffect, useMemo, useState } from 'react';
import { X, Search, Plus, Check, Eye, EyeOff, Trash2, RefreshCw, Save, FileText } from 'lucide-react';

export interface ManageableExpenseType {
  id: string;
  code: string;
  name: string;
  originalName?: string;
  mainAccountId: string;
  mainAccountName: string;
  mainAccountCode: string;
  requiresContract: boolean;
  defaultRequiresContract?: boolean;
  hidden?: boolean;
  isExtra?: boolean;
}

interface ExpenseTypeOverride {
  hidden?: boolean;
  requiresContract?: boolean;
  customName?: string;
}

interface DaftraExpenseTypesConfig {
  overrides: Record<string, ExpenseTypeOverride>;
  extraCodes: string[];
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSaved: (updatedVisibleList: ManageableExpenseType[]) => void;
}

const normalizeSearch = (str: string) =>
  String(str || '')
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();

export default function ManageExpenseTypesModal({ isOpen, onClose, onSaved }: Props) {
  const [activeTab, setActiveTab] = useState<'current' | 'add'>('current');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [addSearchQuery, setAddSearchQuery] = useState('');

  const [currentItems, setCurrentItems] = useState<ManageableExpenseType[]>([]);
  const [otherAccounts, setOtherAccounts] = useState<ManageableExpenseType[]>([]);
  const [config, setConfig] = useState<DaftraExpenseTypesConfig>({
    overrides: {},
    extraCodes: [],
  });

  const getAuthHeaders = (): Record<string, string> => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    return token
      ? { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
      : { 'Content-Type': 'application/json' };
  };

  const loadAllFromDaftra = async (forceRefresh = false) => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/daftra/expense-types', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ includeAll: true, forceRefresh }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.message || 'فشل تحميل الحسابات من دفترة');
      setCurrentItems(Array.isArray(json.data) ? json.data : []);
      setOtherAccounts(Array.isArray(json.allDaftraAccounts) ? json.allDaftraAccounts : []);
      setConfig(
        json.config && typeof json.config === 'object'
          ? {
              overrides: json.config.overrides || {},
              extraCodes: Array.isArray(json.config.extraCodes) ? json.config.extraCodes : [],
            }
          : { overrides: {}, extraCodes: [] }
      );
    } catch (err: any) {
      setError(err?.message || 'تعذر تحميل حسابات دفترة');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setActiveTab('current');
      setSearchQuery('');
      setAddSearchQuery('');
      loadAllFromDaftra(false);
    }
  }, [isOpen]);

  const toggleRequiresContract = (code: string) => {
    setCurrentItems((prev) =>
      prev.map((item) => {
        if (item.code !== code) return item;
        const nextVal = !item.requiresContract;
        setConfig((cfg) => ({
          ...cfg,
          overrides: {
            ...cfg.overrides,
            [code]: {
              ...(cfg.overrides[code] || {}),
              requiresContract: nextVal,
            },
          },
        }));
        return { ...item, requiresContract: nextVal };
      })
    );
  };

  const toggleHidden = (code: string) => {
    setCurrentItems((prev) =>
      prev.map((item) => {
        if (item.code !== code) return item;
        const nextVal = !item.hidden;
        setConfig((cfg) => ({
          ...cfg,
          overrides: {
            ...cfg.overrides,
            [code]: {
              ...(cfg.overrides[code] || {}),
              hidden: nextVal,
            },
          },
        }));
        return { ...item, hidden: nextVal };
      })
    );
  };

  const handleAddFromDaftra = (acc: ManageableExpenseType, requiresContract = false) => {
    setOtherAccounts((prev) => prev.filter((x) => x.code !== acc.code));
    const addedItem: ManageableExpenseType = {
      ...acc,
      requiresContract,
      hidden: false,
      isExtra: true,
    };
    setCurrentItems((prev) =>
      [...prev, addedItem].sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
    );
    setConfig((cfg) => ({
      overrides: {
        ...cfg.overrides,
        [acc.code]: {
          ...(cfg.overrides[acc.code] || {}),
          requiresContract,
          hidden: false,
        },
      },
      extraCodes: cfg.extraCodes.includes(acc.code)
        ? cfg.extraCodes
        : [...cfg.extraCodes, acc.code],
    }));
  };

  const handleRemoveExtra = (acc: ManageableExpenseType) => {
    setCurrentItems((prev) => prev.filter((x) => x.code !== acc.code));
    setOtherAccounts((prev) =>
      [...prev, { ...acc, isExtra: false, hidden: false }].sort((a, b) =>
        a.code.localeCompare(b.code, undefined, { numeric: true })
      )
    );
    setConfig((cfg) => {
      const nextOverrides = { ...cfg.overrides };
      delete nextOverrides[acc.code];
      return {
        overrides: nextOverrides,
        extraCodes: cfg.extraCodes.filter((c) => c !== acc.code),
      };
    });
  };

  const handleSave = async () => {
    setSaving(true);
    setError('');
    try {
      const res = await fetch('/api/daftra/expense-types', {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({ config }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.message || 'فشل حفظ التعديلات');
      onSaved(Array.isArray(json.data) ? json.data : []);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'حدث خطأ أثناء الحفظ');
    } finally {
      setSaving(false);
    }
  };

  const filteredCurrent = useMemo(() => {
    const q = normalizeSearch(searchQuery);
    if (!q) return currentItems;
    const tokens = q.split(' ').filter(Boolean);
    return currentItems.filter((item) => {
      const hay = normalizeSearch(`${item.code} ${item.name} ${item.mainAccountName}`);
      return tokens.every((t) => hay.includes(t));
    });
  }, [currentItems, searchQuery]);

  const filteredOther = useMemo(() => {
    const q = normalizeSearch(addSearchQuery);
    if (!q) return otherAccounts.slice(0, 60);
    const tokens = q.split(' ').filter(Boolean);
    return otherAccounts
      .filter((item) => {
        const hay = normalizeSearch(`${item.code} ${item.name} ${item.mainAccountName}`);
        return tokens.every((t) => hay.includes(t));
      })
      .slice(0, 80);
  }, [otherAccounts, addSearchQuery]);

  if (!isOpen) return null;

  const visibleCount = currentItems.filter((i) => !i.hidden).length;

  return (
    <div
      className="fixed inset-0 bg-black/50 backdrop-blur-[1px] z-[10000] flex items-center justify-center p-4"
      dir="rtl"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl border border-gray-200 w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden font-tajawal"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 bg-[#1A4D4F] text-white flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold">إدارة قائمة أنواع المصروفات (من دفترة)</h3>
            <p className="text-xs text-teal-100 mt-0.5">
              تفعيل/إخفاء الحسابات، تحديد إلزامية رقم العقد، أو إضافة حسابات جديدة من شجرة دفترة
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => loadAllFromDaftra(true)}
              disabled={loading}
              title="تحديث شجرة الحسابات من دفترة"
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>تحديث</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-lg hover:bg-white/15 flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="px-5 pt-3 bg-gray-50 border-b border-gray-200 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('current')}
            className={`px-4 py-2 text-xs font-bold rounded-t-xl border-b-2 transition-colors cursor-pointer ${
              activeTab === 'current'
                ? 'border-[#1A4D4F] text-[#1A4D4F] bg-white'
                : 'border-transparent text-gray-500 hover:text-gray-700'
            }`}
          >
            القائمة الحالية ({visibleCount} ظاهر / {currentItems.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('add')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-t-xl border-b-2 transition-colors cursor-pointer ${
              activeTab === 'add'
                ? 'border-[#1A4D4F] text-[#1A4D4F] bg-white'
                : 'border-transparent text-gray-500 hover:text-gray-700'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>إضافة حساب من دفترة ({otherAccounts.length})</span>
          </button>
        </div>

        {error && (
          <div className="mx-5 mt-3 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
            {error}
          </div>
        )}

        {/* Body */}
        <div className="p-5 flex-1 overflow-y-auto space-y-3">
          {loading ? (
            <div className="py-12 text-center text-sm text-gray-500 flex flex-col items-center gap-2">
              <span className="w-6 h-6 rounded-full border-2 border-[#1A4D4F] border-t-transparent animate-spin" />
              <span>جاري جلب شجرة الحسابات من دفترة...</span>
            </div>
          ) : activeTab === 'current' ? (
            <>
              <div className="relative">
                <Search className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ابحث بالكود أو الاسم أو الحساب الرئيسي..."
                  className="w-full h-10 pr-9 pl-3 rounded-xl border border-gray-300 text-xs focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F]"
                />
              </div>

              <div className="divide-y divide-gray-100 border border-gray-200 rounded-xl overflow-hidden">
                {filteredCurrent.length === 0 ? (
                  <div className="p-8 text-center text-xs text-gray-400">لا توجد نتائج مطابقة</div>
                ) : (
                  filteredCurrent.map((item) => (
                    <div
                      key={item.code}
                      className={`px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 transition-colors ${
                        item.hidden ? 'bg-gray-50/80 opacity-65' : 'bg-white hover:bg-teal-50/30'
                      }`}
                    >
                      <div className="min-w-0 flex-1 text-right">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-mono font-bold text-[#1A4D4F] bg-teal-50 border border-teal-100 px-1.5 py-0.5 rounded">
                            {item.code}
                          </span>
                          <span className={`text-xs font-bold ${item.hidden ? 'line-through text-gray-400' : 'text-gray-900'}`}>
                            {item.name}
                          </span>
                          {item.mainAccountName && (
                            <span className="text-[10px] px-2 py-0.5 rounded bg-gray-100 text-gray-600 border border-gray-200">
                              {item.mainAccountName}
                            </span>
                          )}
                          {item.isExtra && (
                            <span className="text-[10px] px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 font-semibold">
                              مضاف يدوياً
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {/* Toggle يلزم عقد */}
                        <button
                          type="button"
                          onClick={() => toggleRequiresContract(item.code)}
                          title="تبديل إلزامية رقم العقد لهذا المصروف"
                          className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                            item.requiresContract
                              ? 'bg-amber-100 text-amber-800 border-amber-300 hover:bg-amber-200/70'
                              : 'bg-white text-gray-500 border-gray-200 hover:bg-gray-100'
                          }`}
                        >
                          <FileText className="w-3 h-3" />
                          <span>{item.requiresContract ? 'يلزم عقد' : 'بدون عقد'}</span>
                        </button>

                        {/* Toggle إظهار/إخفاء */}
                        <button
                          type="button"
                          onClick={() => toggleHidden(item.code)}
                          title={item.hidden ? 'إظهار في القائمة' : 'إخفاء من القائمة'}
                          className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                            item.hidden
                              ? 'bg-red-50 text-red-600 border-red-200 hover:bg-red-100'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                          }`}
                        >
                          {item.hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                          <span>{item.hidden ? 'مخفي' : 'ظاهر'}</span>
                        </button>

                        {/* حذف إذا كان مضافاً يدوياً */}
                        {item.isExtra && (
                          <button
                            type="button"
                            onClick={() => handleRemoveExtra(item)}
                            title="إزالة من القائمة"
                            className="w-7 h-7 rounded-lg border border-red-200 bg-red-50/70 text-red-600 hover:bg-red-100 flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          ) : (
            <>
              <div className="relative">
                <Search className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={addSearchQuery}
                  onChange={(e) => setAddSearchQuery(e.target.value)}
                  placeholder="ابحث في شجرة حسابات دفترة بالكود أو الاسم لإضافته للقائمة..."
                  className="w-full h-10 pr-9 pl-3 rounded-xl border border-gray-300 text-xs focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F]"
                />
              </div>

              <div className="divide-y divide-gray-100 border border-gray-200 rounded-xl overflow-hidden">
                {filteredOther.length === 0 ? (
                  <div className="p-8 text-center text-xs text-gray-400">
                    لا توجد حسابات مطابقة في دفترة
                  </div>
                ) : (
                  filteredOther.map((acc) => (
                    <div
                      key={acc.code}
                      className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 bg-white hover:bg-teal-50/30"
                    >
                      <div className="min-w-0 flex-1 text-right">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-mono font-bold text-gray-700 bg-gray-100 border border-gray-200 px-1.5 py-0.5 rounded">
                            {acc.code}
                          </span>
                          <span className="text-xs font-bold text-gray-900">{acc.name}</span>
                          {acc.mainAccountName && (
                            <span className="text-[10px] px-2 py-0.5 rounded bg-gray-100 text-gray-500">
                              {acc.mainAccountName}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleAddFromDaftra(acc, false)}
                          className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-[#1A4D4F] text-white text-[11px] font-bold hover:bg-[#153e40] transition-colors cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>إضافة (بدون عقد)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAddFromDaftra(acc, true)}
                          className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-bold hover:bg-amber-200/80 transition-colors cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>إضافة (يلزم عقد)</span>
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-gray-50 border-t border-gray-200 flex items-center justify-between gap-3">
          <span className="text-[11px] text-gray-500">
            يُطبَّق التعديل فوراً على نموذج تسجيل المصروفات لكل المستخدمين.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-xl border border-gray-300 bg-white text-xs font-bold text-gray-700 hover:bg-gray-100 cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={saving || loading}
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 h-9 px-5 rounded-xl bg-[#1A4D4F] text-white text-xs font-bold hover:bg-[#153e40] disabled:opacity-50 cursor-pointer"
            >
              {saving ? (
                <>
                  <span className="w-3.5 h-3.5 rounded-full border-2 border-white border-t-transparent animate-spin" />
                  <span>جاري الحفظ...</span>
                </>
              ) : (
                <>
                  <Save className="w-3.5 h-3.5" />
                  <span>حفظ التعديلات</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
