import React, { useEffect, useLayoutEffect, useState, useRef, useCallback } from 'react';
import { useRouter } from 'next/router';
import Layout from 'example/containers/Layout';
import { useSidebar } from 'utils/sidebarcontext';
import { jwtDecode } from 'jwt-decode';
import ExcelJS from 'exceljs';
import jsPDF from 'jspdf';
import 'jspdf-autotable';
import {
  Search,
  RotateCcw,
  Plus,
  Trash2,
  ChevronDown,
  Filter,
  LayoutGrid,
  List,
  CheckCircle2,
  XCircle,
  Download,
  FileText,
  GripVertical,
  Phone,
  BookOpen,
  Building,
  Eye,
  X,
  Columns,
  Edit3,
  ArrowUp,
  ArrowDown,
  ChevronsUp,
} from 'lucide-react';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

export interface WorkersDirectoryProps {
  genderMode: 'female' | 'male';
  hasDeletePermission: boolean;
  uniqueCountries: string[];
  initialCounts?: {
    recruitment: number;
    rental: number;
  };
}

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

interface WorkerRow {
  id: number;
  Name: string;
  gender?: string | null;
  phone: string;
  maritalstatus: string;
  dateofbirth: string;
  Passportnumber: string;
  PassportStart: string;
  PassportEnd: string;
  displayOrder: number;
  displayRank?: number | null;
  isApproved: boolean;
  isReserved: boolean;
  Picture: string | null;
  office: { office: string; Country: string };
  profession?: { name: string; gender?: string | null } | null;
}

type ColKey = 'id' | 'worker' | 'passport' | 'office' | 'status' | 'displayOrder' | 'actions';

const PAGE_SIZE_STORAGE_KEY = 'workers_directory_page_size';

function formatMaritalStatus(status?: string | null) {
  if (!status) return 'غير محدد';
  const lower = status.toLowerCase();
  if (status.includes('مطلقة') || status.includes('مطلق') || lower.includes('divorced')) return 'مطلق/ة';
  if (status.includes('متزوجة') || status.includes('متزوج') || lower.includes('married')) return 'متزوج/ة';
  if (status.includes('عازبة') || status.includes('أعزب') || lower.includes('single')) return 'أعزب/عزباء';
  if (status.includes('أرملة') || status.includes('أرمل') || lower.includes('widowed')) return 'أرمل/ة';
  if (status.includes('-')) {
    const parts = status.split('-');
    return parts[parts.length - 1].trim();
  }
  return status;
}

function formatYmd(date?: string | null): string {
  if (!date) return '—';
  const d = new Date(date);
  if (isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Riyadh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .format(d)
    .replace(/-/g, '/');
}

function calculateAge(birthDate?: string | null): string {
  if (!birthDate) return '—';
  const birth = new Date(birthDate);
  if (isNaN(birth.getTime())) return '—';
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const monthDiff = today.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) {
    age--;
  }
  return `${age} سنة`;
}

function resolveExplicitGender(raw?: string | null): 'male' | 'female' | 'unspecified' {
  const g = String(raw || '').trim().toLowerCase();
  if (!g) return 'unspecified';
  if (g === 'male' || g === 'm' || g === 'ذكر' || g === 'رجالي') return 'male';
  if (g === 'female' || g === 'f' || g === 'أنثى' || g === 'انثى' || g === 'نسائي') return 'female';
  return 'unspecified';
}

function renderGenderIndicator(rawGender?: string | null) {
  const resolved = resolveExplicitGender(rawGender);
  if (resolved === 'unspecified') {
    return (
      <span
        className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-gray-100 text-gray-500 border border-gray-200 leading-none shrink-0"
        title="الجنس غير محدد في قاعدة البيانات"
      >
        غير محدد
      </span>
    );
  }
  return renderGenderIcon(resolved === 'male');
}

function renderGenderIcon(isMale: boolean) {
  return isMale ? (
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
}

interface SortableRowProps {
  item: WorkerRow;
  rank: number | null;
  tier1Count: number;
  isMaleMode: boolean;
  isSelected: boolean;
  isRecentlyMoved: boolean;
  onToggleSelect: (id: number) => void;
  visibleColumns: ColKey[];
  hasDeletePermission: boolean;
  onNavigateProfile: (id: number) => void;
  onMoveToRank: (id: number, targetRank: number) => void;
  onDeleteSingle: (id: number) => void;
}

const SortableWorkerRow: React.FC<SortableRowProps> = ({
  item,
  rank,
  tier1Count,
  isMaleMode,
  isSelected,
  isRecentlyMoved,
  onToggleSelect,
  visibleColumns,
  hasDeletePermission,
  onNavigateProfile,
  onMoveToRank,
  onDeleteSingle,
}) => {
  const isTier1 = rank != null && !item.isReserved && item.isApproved;
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
    disabled: !isTier1,
  });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.55 : 1,
  };

  return (
    <tr
      ref={setNodeRef}
      data-worker-id={item.id}
      style={style}
      className={`border-b border-gray-200 last:border-b-0 transition-colors duration-700 ${
        isRecentlyMoved
          ? 'bg-teal-50/95 shadow-[inset_-4px_0_0_0_#0d9488]'
          : isSelected
            ? 'bg-teal-50/60'
            : 'bg-white hover:bg-gray-50/90'
      }`}
    >
      {/* Bulk Checkbox */}
      <td className="px-3 py-3.5 text-center w-10">
        <input
          type="checkbox"
          checked={isSelected}
          onChange={() => onToggleSelect(item.id)}
          className="w-4 h-4 rounded border-gray-300 text-[#1A4D4F] focus:ring-[#1A4D4F] cursor-pointer"
        />
      </td>

      {/* ID */}
      {visibleColumns.includes('id') && (
        <td
          onClick={() => onNavigateProfile(item.id)}
          className="px-3 py-3.5 text-right text-sm font-semibold text-gray-700 tabular-nums whitespace-nowrap cursor-pointer hover:text-[#1A4D4F]"
        >
          #{item.id}
        </td>
      )}

      {/* Worker Identity (Name + Gender Icon + Country | Marital Status | Age) */}
      {visibleColumns.includes('worker') && (
        <td className="px-3 py-3.5 text-right">
          <div className="flex items-center gap-3">
            <div
              onClick={() => onNavigateProfile(item.id)}
              className="w-10 h-10 rounded-full overflow-hidden border border-gray-200 bg-gray-100 shrink-0 cursor-pointer flex items-center justify-center text-xs font-bold text-gray-500"
            >
              {item.Picture ? (
                <img
                  src={item.Picture}
                  alt={item.Name}
                  className="w-full h-full object-cover"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).style.display = 'none';
                  }}
                />
              ) : (
                <span>{(item.Name || '?').charAt(0).toUpperCase()}</span>
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 whitespace-nowrap">
                <span
                  onClick={() => onNavigateProfile(item.id)}
                  className="font-semibold text-sm text-gray-900 cursor-pointer hover:text-[#1A4D4F] hover:underline"
                >
                  {item.Name || 'غير متوفر'}
                </span>
                {renderGenderIndicator(item.gender)}
              </div>
              <div className="mt-1 flex items-center gap-2 text-xs text-gray-600 whitespace-nowrap">
                <span>{item.office?.Country || 'غير متوفر'}</span>
                <span className="text-gray-300">|</span>
                <span>{formatMaritalStatus(item.maritalstatus)}</span>
                <span className="text-gray-300">|</span>
                <span
                  className="tabular-nums"
                  title={item.dateofbirth ? `تاريخ الميلاد: ${formatYmd(item.dateofbirth)}` : ''}
                >
                  {calculateAge(item.dateofbirth)}
                </span>
              </div>
            </div>
          </div>
        </td>
      )}

      {/* Passport & Contact (Passport Number | Phone / Start - End) */}
      {visibleColumns.includes('passport') && (
        <td className="px-3 py-3.5 text-right">
          <div className="inline-grid grid-cols-[auto_auto_auto] items-center gap-x-2 gap-y-1 whitespace-nowrap">
            <span className="inline-flex items-center gap-1 font-semibold text-sm text-gray-900 tabular-nums">
              <BookOpen className="w-3.5 h-3.5 text-gray-400 shrink-0" />
              {item.Passportnumber || 'غير متوفر'}
            </span>
            <span className="text-gray-300 text-xs">|</span>
            <span className="inline-flex items-center gap-1 text-xs text-gray-600 tabular-nums" dir="ltr">
              <Phone className="w-3 h-3 text-gray-400 shrink-0" />
              {item.phone || '—'}
            </span>

            <span className="text-xs text-gray-500 tabular-nums" dir="ltr" title="بداية الجواز">
              {formatYmd(item.PassportStart)}
            </span>
            <span className="text-gray-300 text-xs">←</span>
            <span className="text-xs text-gray-700 font-medium tabular-nums" dir="ltr" title="نهاية الجواز">
              {formatYmd(item.PassportEnd)}
            </span>
          </div>
        </td>
      )}

      {/* External Office & Profession */}
      {visibleColumns.includes('office') && (
        <td className="px-3 py-3.5 text-right">
          <div className="flex items-center gap-1.5 text-sm font-medium text-gray-800 whitespace-nowrap">
            <Building className="w-3.5 h-3.5 text-gray-400 shrink-0" />
            <span>{item.office?.office || 'غير محدد'}</span>
          </div>
          {item.profession?.name && (
            <div className="text-xs text-gray-500 mt-1 whitespace-nowrap">{item.profession.name}</div>
          )}
        </td>
      )}

      {/* Status & Approval */}
      {visibleColumns.includes('status') && (
        <td className="px-3 py-3.5 text-right whitespace-nowrap">
          <div className="flex flex-col gap-1">
            <span
              className="inline-flex items-center gap-1.5 text-xs font-bold"
              style={{ color: item.isReserved ? '#C2410C' : '#047857' }}
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: item.isReserved ? '#F97316' : '#10B981' }}
              />
              <span>{item.isReserved ? (isMaleMode ? 'محجوز' : 'محجوزة') : isMaleMode ? 'متاح' : 'متاحة'}</span>
            </span>
            <span
              className="inline-flex items-center gap-1.5 text-xs font-medium"
              style={{ color: item.isApproved ? '#1A4D4F' : '#B91C1C' }}
            >
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ backgroundColor: item.isApproved ? '#1A4D4F' : '#EF4444' }}
              />
              <span>{item.isApproved ? 'تم الاعتماد' : 'بانتظار الاعتماد'}</span>
            </span>
          </div>
        </td>
      )}

      {/* Display Order — Unified Tier-1 Rank (#1..#A) for Available & Approved ONLY */}
      {visibleColumns.includes('displayOrder') && (
        <td className="px-3 py-3.5 text-center whitespace-nowrap">
          {isTier1 && rank != null ? (
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                {...attributes}
                {...listeners}
                className="p-1 text-gray-400 hover:text-[#1A4D4F] cursor-grab active:cursor-grabbing"
                title="اسحب لتغيير الترتيب"
              >
                <GripVertical className="w-4 h-4" />
              </button>

              <input
                type="text"
                inputMode="numeric"
                dir="ltr"
                defaultValue={String(rank)}
                key={`${item.id}-rank-${rank}`}
                onChange={(e) => {
                  e.target.value = e.target.value.replace(/[^0-9]/g, '');
                }}
                onBlur={(e) => {
                  const parsed = parseInt(e.target.value, 10);
                  if (!isNaN(parsed) && parsed >= 1 && parsed !== rank) {
                    onMoveToRank(item.id, parsed);
                  } else {
                    e.target.value = String(rank);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                }}
                title={`اكتب رقم الترتيب المطلوب (1 إلى ${tier1Count}) واضغط Enter`}
                className={`w-12 h-8 px-1.5 text-center text-xs font-bold tabular-nums rounded-md transition-all duration-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/30 focus:border-[#1A4D4F] ${
                  isRecentlyMoved
                    ? 'bg-teal-100/80 border border-[#1A4D4F] text-[#1A4D4F] ring-2 ring-[#1A4D4F]/25'
                    : 'bg-gray-50 border border-gray-300'
                }`}
              />

              <div className="inline-flex items-center gap-0.5">
                <button
                  type="button"
                  disabled={rank <= 1}
                  onClick={() => onMoveToRank(item.id, 1)}
                  className="p-1 rounded border border-gray-200 text-gray-500 hover:text-[#1A4D4F] hover:bg-teal-50 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                  title="نقل إلى الأول (#1)"
                >
                  <ChevronsUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={rank <= 1}
                  onClick={() => onMoveToRank(item.id, rank - 1)}
                  className="p-1 rounded border border-gray-200 text-gray-500 hover:text-[#1A4D4F] hover:bg-teal-50 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                  title="رفع درجة للأعلى"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={rank >= tier1Count}
                  onClick={() => onMoveToRank(item.id, rank + 1)}
                  className="p-1 rounded border border-gray-200 text-gray-500 hover:text-[#1A4D4F] hover:bg-teal-50 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                  title="إنزال درجة للأسفل"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ) : !item.isReserved && !item.isApproved ? (
            <span className="text-[11px] text-gray-400 font-medium">يُرتّب بعد الاعتماد</span>
          ) : (
            <span className="text-xs text-gray-300">—</span>
          )}
        </td>
      )}

      {/* Actions */}
      {visibleColumns.includes('actions') && (
        <td className="px-3 py-3.5 text-center whitespace-nowrap">
          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onNavigateProfile(item.id)}
              className="p-1.5 rounded-lg border border-gray-200 text-gray-600 hover:text-[#1A4D4F] hover:border-[#1A4D4F]/40 hover:bg-teal-50/60 transition-colors cursor-pointer"
              title="عرض الملف الشخصي"
            >
              <Eye className="w-4 h-4" />
            </button>
            {hasDeletePermission && (
              <button
                type="button"
                onClick={() => onDeleteSingle(item.id)}
                className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                title="حذف"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </td>
      )}
    </tr>
  );
};

export default function WorkersDirectoryPage({
  genderMode,
  hasDeletePermission,
  uniqueCountries,
  initialCounts,
}: WorkersDirectoryProps) {
  const router = useRouter();
  const { toggleCollapse } = useSidebar();
  const isMaleMode = genderMode === 'male';
  const pageTitle = isMaleMode ? 'العمالة الرجالية' : 'العمالة النسائية';

  const [contractType, setContractType] = useState<'recruitment' | 'rental'>('recruitment');
  const [statusTab, setStatusTab] = useState<'all' | 'available' | 'reserved' | 'not_approved'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [countryFilter, setCountryFilter] = useState('');
  const [officeFilter, setOfficeFilter] = useState('');
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');

  const [pageSize, setPageSize] = useState<string>('10');
  const [pageSizeLoaded, setPageSizeLoaded] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [recruitmentCount, setRecruitmentCount] = useState(initialCounts?.recruitment || 0);
  const [rentalCount, setRentalCount] = useState(initialCounts?.rental || 0);
  const [statusCounts, setStatusCounts] = useState({
    all: 0,
    available: 0,
    reserved: 0,
    notApproved: 0,
  });

  const [data, setData] = useState<WorkerRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [recentlyMovedId, setRecentlyMovedId] = useState<number | null>(null);
  const tbodyRef = useRef<HTMLTableSectionElement | null>(null);
  const prevRowTopsRef = useRef<Map<number, number> | null>(null);
  const movedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const captureRowPositions = useCallback(() => {
    if (!tbodyRef.current) return;
    const map = new Map<number, number>();
    tbodyRef.current.querySelectorAll('tr[data-worker-id]').forEach((el) => {
      const wid = Number(el.getAttribute('data-worker-id'));
      if (!isNaN(wid)) {
        map.set(wid, el.getBoundingClientRect().top);
      }
    });
    prevRowTopsRef.current = map;
  }, []);

  const flashMovedWorker = useCallback((id: number) => {
    setRecentlyMovedId(id);
    if (movedTimerRef.current) clearTimeout(movedTimerRef.current);
    movedTimerRef.current = setTimeout(() => {
      setRecentlyMovedId(null);
    }, 1800);
  }, []);

  useEffect(() => {
    return () => {
      if (movedTimerRef.current) clearTimeout(movedTimerRef.current);
    };
  }, []);

  // FLIP animation: تحريك الصفوف بنعومة عند تبديل الترتيب
  useIsomorphicLayoutEffect(() => {
    const prevMap = prevRowTopsRef.current;
    if (!prevMap || !tbodyRef.current) return;
    prevRowTopsRef.current = null;

    const animatedRows: HTMLTableRowElement[] = [];
    tbodyRef.current.querySelectorAll('tr[data-worker-id]').forEach((node) => {
      const tr = node as HTMLTableRowElement;
      const wid = Number(tr.getAttribute('data-worker-id'));
      const oldTop = prevMap.get(wid);
      if (oldTop === undefined) return;
      const newTop = tr.getBoundingClientRect().top;
      const deltaY = oldTop - newTop;
      if (Math.abs(deltaY) > 1) {
        tr.style.transition = 'none';
        tr.style.transform = `translate3d(0, ${deltaY}px, 0)`;
        tr.style.willChange = 'transform';
        animatedRows.push(tr);
      }
    });

    if (animatedRows.length === 0) return;

    // Force single layout reflow before transitioning back to natural position
    tbodyRef.current.getBoundingClientRect();

    const rafId = requestAnimationFrame(() => {
      animatedRows.forEach((tr) => {
        tr.style.transition = 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)';
        tr.style.transform = 'translate3d(0, 0, 0)';
      });
    });

    const cleanupTimer = setTimeout(() => {
      animatedRows.forEach((tr) => {
        tr.style.transition = '';
        tr.style.transform = '';
        tr.style.willChange = '';
      });
    }, 360);

    return () => {
      cancelAnimationFrame(rafId);
      clearTimeout(cleanupTimer);
    };
  }, [data]);

  // Bulk selection state
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [bulkProcessing, setBulkProcessing] = useState(false);
  const [confirmDeleteIds, setConfirmDeleteIds] = useState<number[] | null>(null);

  // Bulk Field Edit modal state
  const [showBulkEditModal, setShowBulkEditModal] = useState(false);
  const [bulkEditField, setBulkEditField] = useState<'gender' | 'professionId' | 'contractType' | 'officeName' | 'isApproved'>('gender');
  const [bulkEditValue, setBulkEditValue] = useState<string>(genderMode);
  const [professionsList, setProfessionsList] = useState<Array<{ id: number; name: string }>>([]);
  const [officesList, setOfficesList] = useState<Array<{ id: number; office: string; Country?: string }>>([]);

  // Column visibility
  const [visibleColumns, setVisibleColumns] = useState<ColKey[]>([
    'id',
    'worker',
    'passport',
    'office',
    'status',
    'displayOrder',
    'actions',
  ]);
  const [columnsMenuOpen, setColumnsMenuOpen] = useState(false);
  const columnsMenuRef = useRef<HTMLDivElement>(null);

  // Header status filter dropdown
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const statusMenuRef = useRef<HTMLDivElement>(null);

  // Toast notification
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const showToast = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
  }, []);

  const [userName, setUserName] = useState('');

  useEffect(() => {
    try {
      const token = localStorage.getItem('token');
      if (token) {
        const decoded: any = jwtDecode(token);
        setUserName(decoded?.username || '');
      }
    } catch {}
  }, []);

  // Load professions & offices lazily when Bulk Edit modal opens
  useEffect(() => {
    if (!showBulkEditModal) return;
    if (professionsList.length === 0) {
      fetch('/api/professions')
        .then((r) => (r.ok ? r.json() : []))
        .then((list) => {
          if (Array.isArray(list)) setProfessionsList(list);
        })
        .catch(() => {});
    }
    if (officesList.length === 0) {
      fetch('/api/offices')
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          const arr = Array.isArray(data) ? data : Array.isArray(data?.offices) ? data.offices : [];
          setOfficesList(arr);
        })
        .catch(() => {});
    }
  }, [showBulkEditModal, professionsList.length, officesList.length]);

  // Load saved pageSize from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem(PAGE_SIZE_STORAGE_KEY);
      if (saved && ['10', '25', '50', '100', 'all'].includes(saved)) {
        setPageSize(saved);
      }
    } catch {}
    setPageSizeLoaded(true);
  }, []);

  // Sync ?tab=rental|recruitment from URL
  useEffect(() => {
    if (!router.isReady) return;
    const t = String(router.query.tab || '').toLowerCase();
    if (t === 'rental' || t === 'recruitment') {
      setContractType(t);
    }
  }, [router.isReady, router.query.tab]);

  // Close dropdown menus on click outside
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (columnsMenuRef.current && !columnsMenuRef.current.contains(e.target as Node)) {
        setColumnsMenuOpen(false);
      }
      if (statusMenuRef.current && !statusMenuRef.current.contains(e.target as Node)) {
        setStatusMenuOpen(false);
      }
    };
    if (columnsMenuOpen || statusMenuOpen) {
      document.addEventListener('mousedown', onDown);
    }
    return () => document.removeEventListener('mousedown', onDown);
  }, [columnsMenuOpen, statusMenuOpen]);

  const fetchData = useCallback(
    async (page = 1, limitOverride?: string, silent = false) => {
      if (!silent) setLoading(true);
      try {
        const effectiveLimit = limitOverride ?? pageSize;
        const params = new URLSearchParams({
          page: effectiveLimit === 'all' ? '1' : String(page),
          perPage: effectiveLimit,
          contractType,
          genderMode,
          sortBy: 'displayOrder',
          sortOrder: 'desc',
        });
        if (searchTerm.trim()) params.set('Name', searchTerm.trim());
        if (countryFilter) params.set('Country', countryFilter);
        if (officeFilter.trim()) params.set('office', officeFilter.trim());
        if (statusTab === 'available') {
          params.set('isReservedFilter', 'available');
          params.set('isApprovedFilter', 'approved');
        }
        if (statusTab === 'not_approved') {
          params.set('isReservedFilter', 'available');
          params.set('isApprovedFilter', 'not_approved');
        }
        if (statusTab === 'reserved') {
          params.set('isReservedFilter', 'reserved');
        }

        const res = await fetch(`/api/homemaidprisma?${params.toString()}`, { cache: 'no-store' });
        if (!res.ok) throw new Error('فشل في جلب البيانات');
        const json = await res.json();
        setData(Array.isArray(json.data) ? json.data : []);
        setTotalPages(json.totalPages || 1);
        setTotalCount(json.totalCount || 0);
        setRecruitmentCount(json.recruitment ?? 0);
        setRentalCount(json.rental ?? 0);
        if (json.statusCounts) setStatusCounts(json.statusCounts);
        setCurrentPage(effectiveLimit === 'all' ? 1 : page);
        if (!silent) setSelectedIds([]);
      } catch (err) {
        console.error(err);
        showToast('تعذر تحميل قائمة العمالة', 'error');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [pageSize, contractType, genderMode, searchTerm, countryFilter, officeFilter, statusTab, showToast]
  );

  useEffect(() => {
    if (!pageSizeLoaded) return;
    const timer = setTimeout(() => {
      fetchData(1, pageSize);
    }, 150);
    return () => clearTimeout(timer);
  }, [fetchData, pageSize, pageSizeLoaded]);

  const handleSwitchContractType = (nextType: 'recruitment' | 'rental') => {
    if (nextType === contractType) return;
    setContractType(nextType);
    setStatusTab('all');
    setSelectedIds([]);
    setCurrentPage(1);
    router.replace(
      { pathname: router.pathname, query: { ...router.query, tab: nextType } },
      undefined,
      { shallow: true }
    );
  };

  const handlePageSizeChange = (newSize: string) => {
    setPageSize(newSize);
    try {
      localStorage.setItem(PAGE_SIZE_STORAGE_KEY, newSize);
    } catch {}
  };

  const resetFilters = () => {
    setSearchTerm('');
    setCountryFilter('');
    setOfficeFilter('');
    setStatusTab('all');
    setCurrentPage(1);
  };

  // Drag & Drop display order
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleMoveToRank = async (id: number, targetRank: number) => {
    const prevData = data;
    captureRowPositions();
    flashMovedWorker(id);

    // تحديث فوري (Optimistic) بدون إعادة تحميل الجدول إذا كان الهدف ضمن الصفحة الحالية
    const tier1Indices: number[] = [];
    data.forEach((row, idx) => {
      if (row.displayRank != null && !row.isReserved && row.isApproved) {
        tier1Indices.push(idx);
      }
    });
    const currentIdxInTier1 = tier1Indices.findIndex((i) => data[i].id === id);
    if (currentIdxInTier1 >= 0 && tier1Indices.length > 0) {
      const firstRankOnPage = data[tier1Indices[0]].displayRank ?? 1;
      const lastRankOnPage = data[tier1Indices[tier1Indices.length - 1]].displayRank ?? firstRankOnPage;
      if (targetRank >= firstRankOnPage && targetRank <= lastRankOnPage) {
        const targetIdxInTier1 = targetRank - firstRankOnPage;
        const tier1Rows = tier1Indices.map((i) => data[i]);
        const movedTier1 = arrayMove(tier1Rows, currentIdxInTier1, targetIdxInTier1).map((row, offset) => ({
          ...row,
          displayRank: firstRankOnPage + offset,
        }));
        const nextData = [...data];
        tier1Indices.forEach((origIdx, k) => {
          nextData[origIdx] = movedTier1[k];
        });
        setData(nextData);
        requestAnimationFrame(() => {
          tbodyRef.current
            ?.querySelector(`tr[data-worker-id="${id}"]`)
            ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
      }
    }

    try {
      const res = await fetch('/api/homemaid/reorder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'move_to_rank',
          id,
          targetRank,
          genderMode,
          contractType,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'فشل تحديث الترتيب');
      showToast(json.message || 'تم تحديث الترتيب بنجاح');
      // مزامنة صامتة بالخلفية بدون إظهار شاشة تحميل
      fetchData(currentPage, undefined, true);
    } catch (err: any) {
      setData(prevData);
      showToast(err?.message || 'فشل تحديث الترتيب', 'error');
    }
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = data.findIndex((i) => i.id === active.id);
    const newIndex = data.findIndex((i) => i.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;

    // السماح بالسحب فقط ضمن فئة المتوفرة للحجز
    const activeRow = data[oldIndex];
    const overRow = data[newIndex];
    if (activeRow.displayRank == null || overRow.displayRank == null) return;

    const prevData = data;
    flashMovedWorker(Number(active.id));
    const reorderedRaw = arrayMove(data, oldIndex, newIndex);
    // تحديث أرقام displayRank فورياً للمتوفرات للحجز بدون إعادة تحميل
    const firstRankOnPage = Math.min(
      ...data.filter((r) => r.displayRank != null).map((r) => r.displayRank as number)
    );
    let offset = 0;
    const reordered = reorderedRaw.map((row) => {
      if (row.displayRank != null && !row.isReserved && row.isApproved) {
        const nextRank = firstRankOnPage + offset;
        offset += 1;
        return { ...row, displayRank: nextRank };
      }
      return row;
    });
    setData(reordered);

    try {
      const res = await fetch('/api/homemaid/reorder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'drag_reorder',
          orderedIds: reordered.filter((r) => r.displayRank != null).map((r) => r.id),
          genderMode,
          contractType,
        }),
      });
      if (!res.ok) throw new Error();
      showToast('تم حفظ الترتيب الجديد بنجاح');
      fetchData(currentPage, undefined, true);
    } catch {
      setData(prevData);
      showToast('فشل حفظ الترتيب الجديد', 'error');
    }
  };

  // Bulk selection handlers
  const allVisibleSelected = data.length > 0 && data.every((r) => selectedIds.includes(r.id));
  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(data.map((r) => r.id));
    }
  };
  const toggleSelectOne = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const runBulkAction = async (
    action: 'approve' | 'unapprove' | 'delete' | 'bulk_update',
    ids: number[],
    extra?: { field: string; value: any }
  ) => {
    if (ids.length === 0) return;
    setBulkProcessing(true);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch('/api/homemaid/bulk-action', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ action, ids, ...(extra || {}) }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'فشل تنفيذ الإجراء');
      showToast(json.message || 'تم تنفيذ الإجراء بنجاح');
      setConfirmDeleteIds(null);
      setShowBulkEditModal(false);
      setSelectedIds([]);
      fetchData(currentPage, undefined, true);
    } catch (err: any) {
      showToast(err?.message || 'حدث خطأ أثناء تنفيذ الإجراء', 'error');
    } finally {
      setBulkProcessing(false);
    }
  };

  const exportRowsToExcel = async (rows: WorkerRow[], fileName: string) => {
    try {
      const workbook = new ExcelJS.Workbook();
      const ws = workbook.addWorksheet(pageTitle);
      ws.views = [{ rightToLeft: true }];
      ws.columns = [
        { header: 'الرقم', key: 'id', width: 10 },
        { header: 'الاسم', key: 'name', width: 24 },
        { header: 'الجنس', key: 'gender', width: 10 },
        { header: 'الجنسية', key: 'country', width: 18 },
        { header: 'المكتب الخارجي', key: 'office', width: 26 },
        { header: 'رقم الجواز', key: 'passport', width: 16 },
        { header: 'بداية الجواز', key: 'pStart', width: 14 },
        { header: 'نهاية الجواز', key: 'pEnd', width: 14 },
        { header: 'رقم الجوال', key: 'phone', width: 16 },
        { header: 'الحالة الاجتماعية', key: 'marital', width: 16 },
        { header: 'العمر', key: 'age', width: 12 },
        { header: 'حالة الحجز', key: 'reserved', width: 14 },
        { header: 'الاعتماد', key: 'approved', width: 16 },
      ];
      rows.forEach((r) => {
        ws.addRow({
          id: r.id,
          name: r.Name,
          gender: isMaleMode ? 'ذكر' : 'أنثى',
          country: r.office?.Country || '—',
          office: r.office?.office || '—',
          passport: r.Passportnumber || '—',
          pStart: formatYmd(r.PassportStart),
          pEnd: formatYmd(r.PassportEnd),
          phone: r.phone || '—',
          marital: formatMaritalStatus(r.maritalstatus),
          age: calculateAge(r.dateofbirth),
          reserved: r.isReserved ? 'محجوز' : 'متاح',
          approved: r.isApproved ? 'معتمد' : 'بانتظار الاعتماد',
        });
      });
      const buf = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buf], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
      showToast(`تم تصدير ${rows.length} سجل إلى Excel`);
    } catch {
      showToast('فشل تصدير Excel', 'error');
    }
  };

  const handleExportAllExcel = async () => {
    try {
      const params = new URLSearchParams({
        page: '1',
        perPage: 'all',
        contractType,
        genderMode,
        sortBy: 'displayOrder',
        sortOrder: 'desc',
      });
      if (searchTerm.trim()) params.set('Name', searchTerm.trim());
      if (countryFilter) params.set('Country', countryFilter);
      if (officeFilter.trim()) params.set('office', officeFilter.trim());
      if (statusTab === 'available') {
        params.set('isReservedFilter', 'available');
        params.set('isApprovedFilter', 'approved');
      }
      if (statusTab === 'not_approved') {
        params.set('isReservedFilter', 'available');
        params.set('isApprovedFilter', 'not_approved');
      }
      if (statusTab === 'reserved') {
        params.set('isReservedFilter', 'reserved');
      }

      const res = await fetch(`/api/homemaidprisma?${params.toString()}`);
      const json = await res.json();
      await exportRowsToExcel(
        json.data || [],
        `${isMaleMode ? 'male' : 'female'}_${contractType}_workers.xlsx`
      );
    } catch {
      showToast('فشل تصدير البيانات', 'error');
    }
  };

  const handleExportPDF = async () => {
    try {
      const params = new URLSearchParams({
        page: '1',
        perPage: 'all',
        contractType,
        genderMode,
        sortBy: 'displayOrder',
        sortOrder: 'desc',
      });
      if (searchTerm.trim()) params.set('Name', searchTerm.trim());
      if (countryFilter) params.set('Country', countryFilter);
      if (officeFilter.trim()) params.set('office', officeFilter.trim());
      if (statusTab === 'available') {
        params.set('isReservedFilter', 'available');
        params.set('isApprovedFilter', 'approved');
      }
      if (statusTab === 'not_approved') {
        params.set('isReservedFilter', 'available');
        params.set('isApprovedFilter', 'not_approved');
      }
      if (statusTab === 'reserved') {
        params.set('isReservedFilter', 'reserved');
      }

      const res = await fetch(`/api/homemaidprisma?${params.toString()}`);
      const json = await res.json();
      const rows: WorkerRow[] = json.data || [];

      const doc: any = new jsPDF({ orientation: 'landscape' });
      const fontRes = await fetch('/fonts/Amiri-Regular.ttf');
      if (fontRes.ok) {
        const buf = await fontRes.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let binary = '';
        bytes.forEach((b) => (binary += String.fromCharCode(b)));
        doc.addFileToVFS('Amiri-Regular.ttf', btoa(binary));
        doc.addFont('Amiri-Regular.ttf', 'Amiri', 'normal');
        doc.setFont('Amiri', 'normal');
      }
      doc.setFontSize(14);
      const titleText = `${pageTitle} — ${contractType === 'recruitment' ? 'الاستقدام' : 'التأجير'}`;
      doc.text(titleText, doc.internal.pageSize.width - 14, 18, { align: 'right' });

      const headers = [
        'الرقم',
        'الاسم',
        'الجنسية',
        'المكتب',
        'رقم الجواز',
        'نهاية الجواز',
        'العمر',
        'الحالة',
        'الاعتماد',
      ].reverse();

      const body = rows.map((r) =>
        [
          String(r.id),
          r.Name || '—',
          r.office?.Country || '—',
          r.office?.office || '—',
          r.Passportnumber || '—',
          formatYmd(r.PassportEnd),
          calculateAge(r.dateofbirth),
          r.isReserved ? 'محجوز' : 'متاح',
          r.isApproved ? 'معتمد' : 'بانتظار الاعتماد',
        ].reverse()
      );

      doc.autoTable({
        head: [headers],
        body,
        startY: 26,
        styles: { font: 'Amiri', fontSize: 9, halign: 'center' },
        headStyles: { fillColor: [26, 77, 79], textColor: [255, 255, 255] },
      });

      doc.save(`${isMaleMode ? 'male' : 'female'}_${contractType}_workers.pdf`);
      showToast(`تم تصدير ${rows.length} سجل إلى PDF`);
    } catch {
      showToast('فشل تصدير PDF', 'error');
    }
  };

  const addButtonHref =
    contractType === 'recruitment'
      ? `/admin/newhomemaids?gender=${genderMode}`
      : `/admin/newhomemaidsrental?gender=${genderMode}`;

  const addButtonLabel = isMaleMode
    ? contractType === 'recruitment'
      ? 'إضافة عامل استقدام'
      : 'إضافة عامل تأجير'
    : contractType === 'recruitment'
      ? 'إضافة عاملة استقدام'
      : 'إضافة عاملة تأجير';

  const colDefs: Array<{ key: ColKey; label: string }> = [
    { key: 'id', label: 'الرقم' },
    { key: 'worker', label: isMaleMode ? 'بيانات العامل' : 'بيانات العاملة' },
    { key: 'passport', label: 'الجواز والتواصل' },
    { key: 'office', label: 'المكتب الخارجي' },
    { key: 'status', label: 'الحالة والاعتماد' },
    { key: 'displayOrder', label: 'ترتيب العرض' },
    { key: 'actions', label: 'إجراءات' },
  ];

  const pageSizeNum = pageSize === 'all' ? totalCount || 1 : Number(pageSize) || 10;

  return (
    <Layout>
      <div className="w-full min-h-screen bg-[#F5F7F9] px-4 sm:px-6 py-5 font-tajawal" dir="rtl">
        {/* Floating Toast (right side, next to sidebar & below navbar) */}
        {toast && (
          <div
            style={{ top: '5rem', right: toggleCollapse ? '5.5rem' : '17rem' }}
            className={`fixed z-[1100] px-4 py-3 rounded-xl shadow-lg border text-sm font-bold flex items-center gap-2 transition-all duration-300 ${
              toast.type === 'success'
                ? 'bg-[#1A4D4F] text-white border-[#164044]'
                : 'bg-red-600 text-white border-red-700'
            }`}
          >
            {toast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <XCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{toast.message}</span>
          </div>
        )}

        {/* Top Header + Instant Segmented Switcher (الاستقدام vs التأجير) */}
        <div className="bg-white rounded-2xl border border-gray-200 shadow-xs p-5 mb-5">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="flex items-center gap-3">
              <div
                className={`w-11 h-11 rounded-xl flex items-center justify-center border ${
                  isMaleMode
                    ? 'bg-blue-50 border-blue-200'
                    : 'bg-rose-50 border-rose-200'
                }`}
              >
                {renderGenderIcon(isMaleMode)}
              </div>
              <div>
                <h1 className="text-xl font-bold text-gray-900">{pageTitle}</h1>
                <p className="text-xs text-gray-500 mt-0.5">
                  إدارة ومتابعة {isMaleMode ? 'العمالة الرجالية' : 'العمالة النسائية'} في الاستقدام والتأجير
                </p>
              </div>
            </div>

            {/* Prominent Sub-Page Switcher: استقدام / تأجير */}
            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex p-1 rounded-xl bg-gray-100 border border-gray-200">
                <button
                  type="button"
                  onClick={() => handleSwitchContractType('recruitment')}
                  className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-bold transition-all cursor-pointer ${
                    contractType === 'recruitment'
                      ? 'bg-[#1A4D4F] text-white shadow-xs'
                      : 'text-gray-600 hover:text-gray-900'
                  }`}
                >
                  <span>{isMaleMode ? 'عمالة الاستقدام' : 'عاملات الاستقدام'}</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-xs tabular-nums ${
                      contractType === 'recruitment'
                        ? 'bg-white/20 text-white'
                        : 'bg-white text-gray-700 border border-gray-200'
                    }`}
                  >
                    {recruitmentCount}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchContractType('rental')}
                  className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-bold transition-all cursor-pointer ${
                    contractType === 'rental'
                      ? 'bg-[#1A4D4F] text-white shadow-xs'
                      : 'text-gray-600 hover:text-gray-900'
                  }`}
                >
                  <span>{isMaleMode ? 'عمالة التأجير' : 'عاملات التأجير'}</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-xs tabular-nums ${
                      contractType === 'rental'
                        ? 'bg-white/20 text-white'
                        : 'bg-white text-gray-700 border border-gray-200'
                    }`}
                  >
                    {rentalCount}
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* Quick Status Sub-Tabs */}
          <div className="mt-4 pt-4 border-t border-gray-100 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {[
                { id: 'all' as const, label: 'الكل', count: statusCounts.all },
                { id: 'available' as const, label: isMaleMode ? 'متوفر للحجز' : 'متوفرة للحجز', count: statusCounts.available },
                { id: 'not_approved' as const, label: 'بانتظار الاعتماد', count: statusCounts.notApproved },
                { id: 'reserved' as const, label: isMaleMode ? 'المحجوزون' : 'المحجوزات', count: statusCounts.reserved },
              ].map((t) => {
                const active = statusTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setStatusTab(t.id);
                      setCurrentPage(1);
                    }}
                    className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold border transition-all cursor-pointer ${
                      active
                        ? 'bg-[#1A4D4F]/10 text-[#1A4D4F] border-[#1A4D4F]/40'
                        : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                    }`}
                  >
                    <span>{t.label}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded-md text-[11px] tabular-nums ${
                        active ? 'bg-[#1A4D4F] text-white' : 'bg-gray-100 text-gray-600'
                      }`}
                    >
                      {t.count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportAllExcel}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800 transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Excel</span>
              </button>
              <button
                type="button"
                onClick={handleExportPDF}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-[#1A4D4F] text-white text-xs font-bold hover:bg-[#164044] transition-colors cursor-pointer"
              >
                <FileText className="w-4 h-4" />
                <span>PDF</span>
              </button>
            </div>
          </div>
        </div>

        {/* Filters & Controls Toolbar */}
        <div className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden">
          <div className="p-4 border-b border-gray-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              {/* Search */}
              <div className="relative min-w-[230px] flex-1 max-w-sm">
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="بحث بالاسم أو رقم الجواز..."
                  className="w-full h-10 pr-3.5 pl-9 text-sm bg-gray-50 border border-gray-300 rounded-lg text-right focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F]"
                />
                <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>

              {/* Country Filter (RTL-compliant select) */}
              <div className="relative min-w-[160px]">
                <select
                  value={countryFilter}
                  onChange={(e) => setCountryFilter(e.target.value)}
                  className="w-full appearance-none h-10 bg-white border border-gray-300 rounded-lg pr-3 pl-9 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F] cursor-pointer"
                >
                  <option value="">كل الجنسيات</option>
                  {uniqueCountries.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-4 h-4 pointer-events-none text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              </div>

              {/* Office Filter */}
              <input
                type="text"
                value={officeFilter}
                onChange={(e) => setOfficeFilter(e.target.value)}
                placeholder="تصفية بالمكتب..."
                className="h-10 px-3 text-sm bg-gray-50 border border-gray-300 rounded-lg text-right w-40 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F]"
              />

              {/* Reset */}
              {(searchTerm || countryFilter || officeFilter || statusTab !== 'all') && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex items-center gap-1.5 h-10 px-3 rounded-lg border border-gray-300 text-xs font-bold text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>إعادة ضبط</span>
                </button>
              )}
            </div>

            {/* Right-side Columns, View & Add Controls */}
            <div className="flex flex-wrap items-center gap-2.5">
              {/* Columns Visibility */}
              <div className="relative" ref={columnsMenuRef}>
                <button
                  type="button"
                  onClick={() => setColumnsMenuOpen((p) => !p)}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-gray-300 bg-white text-xs font-bold text-gray-700 hover:bg-gray-50 cursor-pointer"
                >
                  <Columns className="w-3.5 h-3.5" />
                  <span>الأعمدة</span>
                </button>
                {columnsMenuOpen && (
                  <div className="absolute left-0 mt-1.5 w-44 bg-white border border-gray-200 rounded-xl shadow-xl py-1.5 z-30">
                    {colDefs.map((col) => (
                      <label
                        key={col.key}
                        className="flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={visibleColumns.includes(col.key)}
                          onChange={() =>
                            setVisibleColumns((prev) =>
                              prev.includes(col.key)
                                ? prev.filter((k) => k !== col.key)
                                : [...prev, col.key]
                            )
                          }
                          className="w-3.5 h-3.5 rounded text-[#1A4D4F] focus:ring-[#1A4D4F]"
                        />
                        <span>{col.label}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>

              {/* View Mode Switch */}
              <div className="inline-flex p-0.5 rounded-lg bg-gray-100 border border-gray-200">
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                    viewMode === 'table' ? 'bg-[#1A4D4F] text-white' : 'text-gray-600 hover:text-gray-900'
                  }`}
                  title="عرض الجدول"
                >
                  <List className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                    viewMode === 'grid' ? 'bg-[#1A4D4F] text-white' : 'text-gray-600 hover:text-gray-900'
                  }`}
                  title="عرض البطاقات"
                >
                  <LayoutGrid className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => router.push(addButtonHref)}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#1A4D4F] text-white text-xs font-bold hover:bg-[#164044] transition-colors shadow-xs cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{addButtonLabel}</span>
              </button>
            </div>
          </div>

          {/* Bulk Actions Sticky Bar (visible when >= 1 selected) */}
          {selectedIds.length > 0 && (
            <div className="px-4 py-3 bg-[#1A4D4F]/10 border-b border-[#1A4D4F]/20 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-bold text-[#1A4D4F]">
                <span>تم تحديد {selectedIds.length} سجل</span>
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="text-xs underline text-gray-600 hover:text-gray-900 cursor-pointer"
                >
                  إلغاء التحديد
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={bulkProcessing}
                  onClick={() => {
                    setBulkEditField('gender');
                    setBulkEditValue(genderMode);
                    setShowBulkEditModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-sky-700 text-white text-xs font-bold hover:bg-sky-800 disabled:opacity-50 cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>تعديل حقل موحد</span>
                </button>
                <button
                  type="button"
                  disabled={bulkProcessing}
                  onClick={() => runBulkAction('approve', selectedIds)}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#1A4D4F] text-white text-xs font-bold hover:bg-[#164044] disabled:opacity-50 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>اعتماد المحدد</span>
                </button>
                <button
                  type="button"
                  disabled={bulkProcessing}
                  onClick={() => runBulkAction('unapprove', selectedIds)}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white border border-gray-300 text-gray-700 text-xs font-bold hover:bg-gray-50 disabled:opacity-50 cursor-pointer"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>إلغاء الاعتماد</span>
                </button>
                <button
                  type="button"
                  disabled={bulkProcessing}
                  onClick={() => {
                    const selectedRows = data.filter((r) => selectedIds.includes(r.id));
                    exportRowsToExcel(selectedRows, `selected_${genderMode}_${contractType}.xlsx`);
                  }}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>تصدير المحدد</span>
                </button>
                {hasDeletePermission && (
                  <button
                    type="button"
                    disabled={bulkProcessing}
                    onClick={() => setConfirmDeleteIds(selectedIds)}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-red-600 text-white text-xs font-bold hover:bg-red-700 disabled:opacity-50 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>حذف المحدد</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Table or Grid Content */}
          {loading ? (
            <div className="p-16 flex flex-col items-center justify-center gap-3 text-gray-500">
              <div className="animate-spin rounded-full h-9 w-9 border-b-2 border-[#1A4D4F]" />
              <span className="text-sm font-medium">جاري تحميل البيانات...</span>
            </div>
          ) : data.length === 0 ? (
            <div className="p-16 text-center text-gray-500">
              <p className="text-base font-bold text-gray-700">لا توجد سجلات مطابقة</p>
              <p className="text-xs text-gray-500 mt-1">
                جرّب تغيير الفلاتر أو أضف سجلاً جديداً في هذا القسم.
              </p>
            </div>
          ) : viewMode === 'table' ? (
            <div className="overflow-x-auto">
              <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="bg-[#1A4D4F] text-white text-sm">
                      <th className="px-3 py-3.5 text-center w-10">
                        <input
                          type="checkbox"
                          checked={allVisibleSelected}
                          onChange={toggleSelectAll}
                          className="w-4 h-4 rounded border-white/40 cursor-pointer"
                        />
                      </th>
                      {visibleColumns.includes('id') && (
                        <th className="px-3 py-3.5 text-right font-semibold whitespace-nowrap">الرقم</th>
                      )}
                      {visibleColumns.includes('worker') && (
                        <th className="px-3 py-3.5 text-right font-semibold whitespace-nowrap">
                          {isMaleMode ? 'بيانات العامل' : 'بيانات العاملة'}
                        </th>
                      )}
                      {visibleColumns.includes('passport') && (
                        <th className="px-3 py-3.5 text-right font-semibold whitespace-nowrap">الجواز والتواصل</th>
                      )}
                      {visibleColumns.includes('office') && (
                        <th className="px-3 py-3.5 text-right font-semibold whitespace-nowrap">المكتب الخارجي</th>
                      )}
                      {visibleColumns.includes('status') && (
                        <th className="px-3 py-3.5 text-right font-semibold whitespace-nowrap">
                          الحالة والاعتماد
                        </th>
                      )}
                      {visibleColumns.includes('displayOrder') && (
                        <th className="px-3 py-3.5 text-center font-semibold whitespace-nowrap">ترتيب العرض</th>
                      )}
                      {visibleColumns.includes('actions') && (
                        <th className="px-3 py-3.5 text-center font-semibold whitespace-nowrap">إجراءات</th>
                      )}
                    </tr>
                  </thead>
                  <tbody ref={tbodyRef}>
                    <SortableContext items={data.map((i) => i.id)} strategy={verticalListSortingStrategy}>
                      {data.map((item) => (
                        <SortableWorkerRow
                          key={item.id}
                          item={item}
                          rank={item.displayRank ?? null}
                          tier1Count={statusCounts.available}
                          isMaleMode={isMaleMode}
                          isSelected={selectedIds.includes(item.id)}
                          isRecentlyMoved={recentlyMovedId === item.id}
                          onToggleSelect={toggleSelectOne}
                          visibleColumns={visibleColumns}
                          hasDeletePermission={hasDeletePermission}
                          onNavigateProfile={(id) => router.push(`/admin/homemaidinfo?id=${id}`)}
                          onMoveToRank={handleMoveToRank}
                          onDeleteSingle={(id) => setConfirmDeleteIds([id])}
                        />
                      ))}
                    </SortableContext>
                  </tbody>
                </table>
              </DndContext>
            </div>
          ) : (
            /* Grid Cards View */
            <div className="p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {data.map((item) => {
                const isSelected = selectedIds.includes(item.id);
                return (
                  <div
                    key={item.id}
                    className={`rounded-xl border transition-all bg-white overflow-hidden flex flex-col ${
                      isSelected ? 'border-[#1A4D4F] ring-2 ring-[#1A4D4F]/20' : 'border-gray-200 hover:shadow-md'
                    }`}
                  >
                    <div className="p-4 flex items-start gap-3">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectOne(item.id)}
                        className="mt-1 w-4 h-4 rounded border-gray-300 text-[#1A4D4F] cursor-pointer shrink-0"
                      />
                      <div
                        onClick={() => router.push(`/admin/homemaidinfo?id=${item.id}`)}
                        className="w-14 h-14 rounded-xl overflow-hidden border border-gray-200 bg-gray-100 shrink-0 cursor-pointer flex items-center justify-center font-bold text-gray-500"
                      >
                        {item.Picture ? (
                          <img src={item.Picture} alt={item.Name} className="w-full h-full object-cover" />
                        ) : (
                          <span>{(item.Name || '?').charAt(0).toUpperCase()}</span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            onClick={() => router.push(`/admin/homemaidinfo?id=${item.id}`)}
                            className="font-bold text-sm text-gray-900 truncate cursor-pointer hover:text-[#1A4D4F]"
                          >
                            {item.Name}
                          </span>
                          {renderGenderIndicator(item.gender)}
                        </div>
                        <p className="text-xs text-gray-500 mt-0.5 truncate">
                          {item.office?.Country || '—'} • {calculateAge(item.dateofbirth)}
                        </p>
                        <p className="text-xs text-gray-600 mt-0.5 truncate tabular-nums">
                          {item.Passportnumber || '—'}
                        </p>
                      </div>
                    </div>
                    <div className="px-4 py-2.5 bg-gray-50 border-t border-gray-100 flex items-center justify-between text-xs mt-auto">
                      <span
                        className="inline-flex items-center gap-1 font-bold"
                        style={{ color: item.isReserved ? '#C2410C' : '#047857' }}
                      >
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: item.isReserved ? '#F97316' : '#10B981' }}
                        />
                        {item.isReserved ? (isMaleMode ? 'محجوز' : 'محجوزة') : isMaleMode ? 'متاح' : 'متاحة'}
                      </span>
                      <span className={item.isApproved ? 'text-[#1A4D4F] font-semibold' : 'text-red-600 font-semibold'}>
                        {item.isApproved ? 'معتمد' : 'بانتظار الاعتماد'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Pagination, Page Size & Range Summary */}
          {totalCount > 0 && (
            <div className="px-5 py-4 border-t border-gray-200 flex flex-wrap items-center justify-between gap-4 bg-gray-50/50">
              <div className="flex flex-wrap items-center gap-4">
                <div className="text-xs sm:text-sm text-gray-600 font-medium tabular-nums">
                  {pageSize === 'all'
                    ? `عرض الكل (${totalCount} سجل)`
                    : `عرض ${(currentPage - 1) * pageSizeNum + 1} إلى ${Math.min(
                        currentPage * pageSizeNum,
                        totalCount
                      )} من أصل ${totalCount} سجل`}
                </div>

                {/* Page Size Selector (RTL-compliant, persisted in localStorage) */}
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-gray-600 whitespace-nowrap">عدد الأسطر:</span>
                  <div className="relative">
                    <select
                      value={pageSize}
                      onChange={(e) => handlePageSizeChange(e.target.value)}
                      className="appearance-none h-8 bg-white border border-gray-300 rounded-lg pr-3 pl-8 text-xs font-bold text-gray-700 hover:border-[#1A4D4F] focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F] cursor-pointer"
                    >
                      <option value="10">10</option>
                      <option value="25">25</option>
                      <option value="50">50</option>
                      <option value="100">100</option>
                      <option value="all">الكل</option>
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 pointer-events-none text-gray-400 absolute left-2 top-1/2 -translate-y-1/2" />
                  </div>
                </div>
              </div>

              {totalPages > 1 && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={currentPage === 1}
                    onClick={() => fetchData(currentPage - 1)}
                    className="px-3 py-1.5 rounded-lg bg-[#1A4D4F] text-white text-xs font-bold disabled:bg-gray-300 disabled:cursor-not-allowed hover:bg-[#164044] cursor-pointer"
                  >
                    السابق
                  </button>
                  {(() => {
                    const win = 5;
                    let start = Math.max(1, currentPage - Math.floor(win / 2));
                    let end = Math.min(totalPages, start + win - 1);
                    start = Math.max(1, end - win + 1);
                    const pages: number[] = [];
                    for (let p = start; p <= end; p++) pages.push(p);
                    return pages.map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => fetchData(p)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold tabular-nums cursor-pointer ${
                          p === currentPage
                            ? 'bg-[#1A4D4F] text-white'
                            : 'bg-white border border-gray-300 text-gray-700 hover:bg-gray-100'
                        }`}
                      >
                        {p}
                      </button>
                    ));
                  })()}
                  <button
                    type="button"
                    disabled={currentPage === totalPages}
                    onClick={() => fetchData(currentPage + 1)}
                    className="px-3 py-1.5 rounded-lg bg-[#1A4D4F] text-white text-xs font-bold disabled:bg-gray-300 disabled:cursor-not-allowed hover:bg-[#164044] cursor-pointer"
                  >
                    التالي
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bulk Unified Field Edit Modal */}
        {showBulkEditModal && (
          <div className="fixed inset-0 bg-black/50 z-[1200] flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 text-right" dir="rtl">
              <div className="flex items-center justify-between mb-4 pb-3 border-b border-gray-100">
                <div className="flex items-center gap-2">
                  <Edit3 className="w-5 h-5 text-[#1A4D4F]" />
                  <h3 className="text-base font-bold text-gray-900">تعديل حقل موحد</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowBulkEditModal(false)}
                  className="p-1 text-gray-400 hover:text-gray-700 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-4">
                <div className="p-3 rounded-xl bg-teal-50/70 border border-teal-200 text-xs font-semibold text-[#1A4D4F]">
                  سيتم تطبيق التعديل على <strong>{selectedIds.length}</strong> سجل محدد دفعة واحدة.
                </div>

                {/* Field Selector (RTL-compliant) */}
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1.5">اختر الحقل المراد تعديله</label>
                  <div className="relative">
                    <select
                      value={bulkEditField}
                      onChange={(e) => {
                        const nextField = e.target.value as typeof bulkEditField;
                        setBulkEditField(nextField);
                        if (nextField === 'gender') setBulkEditValue(genderMode);
                        else if (nextField === 'contractType') setBulkEditValue(contractType);
                        else if (nextField === 'isApproved') setBulkEditValue('true');
                        else setBulkEditValue('');
                      }}
                      className="w-full appearance-none h-11 bg-white border border-gray-300 rounded-lg pr-3 pl-9 text-sm font-medium text-gray-800 focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F] cursor-pointer"
                    >
                      <option value="gender">الجنس (ذكر / أنثى)</option>
                      <option value="professionId">المهنة</option>
                      <option value="officeName">المكتب الخارجي</option>
                      <option value="contractType">نوع العقد (استقدام / تأجير)</option>
                      <option value="isApproved">حالة الاعتماد</option>
                    </select>
                    <ChevronDown className="w-4 h-4 pointer-events-none text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  </div>
                </div>

                {/* Dynamic Value Input */}
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1.5">القيمة الجديدة</label>

                  {bulkEditField === 'gender' && (
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => setBulkEditValue('female')}
                        className={`h-11 rounded-lg border-2 flex items-center justify-center gap-2 text-sm font-bold transition-all cursor-pointer ${
                          bulkEditValue === 'female'
                            ? 'border-rose-500 bg-rose-50 text-rose-800'
                            : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                        }`}
                      >
                        {renderGenderIcon(false)}
                        <span>أنثى</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setBulkEditValue('male')}
                        className={`h-11 rounded-lg border-2 flex items-center justify-center gap-2 text-sm font-bold transition-all cursor-pointer ${
                          bulkEditValue === 'male'
                            ? 'border-blue-500 bg-blue-50 text-blue-800'
                            : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                        }`}
                      >
                        {renderGenderIcon(true)}
                        <span>ذكر</span>
                      </button>
                    </div>
                  )}

                  {bulkEditField === 'professionId' && (
                    <div className="relative">
                      <select
                        value={bulkEditValue}
                        onChange={(e) => setBulkEditValue(e.target.value)}
                        className="w-full appearance-none h-11 bg-white border border-gray-300 rounded-lg pr-3 pl-9 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F] cursor-pointer"
                      >
                        <option value="">اختر المهنة...</option>
                        {professionsList.map((p) => (
                          <option key={p.id} value={String(p.id)}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="w-4 h-4 pointer-events-none text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    </div>
                  )}

                  {bulkEditField === 'officeName' && (
                    <div className="relative">
                      <select
                        value={bulkEditValue}
                        onChange={(e) => setBulkEditValue(e.target.value)}
                        className="w-full appearance-none h-11 bg-white border border-gray-300 rounded-lg pr-3 pl-9 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F] cursor-pointer"
                      >
                        <option value="">اختر المكتب الخارجي...</option>
                        {officesList.map((o) => (
                          <option key={o.id} value={o.office}>
                            {o.office} {o.Country ? `(${o.Country})` : ''}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="w-4 h-4 pointer-events-none text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    </div>
                  )}

                  {bulkEditField === 'contractType' && (
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => setBulkEditValue('recruitment')}
                        className={`h-11 rounded-lg border-2 text-sm font-bold transition-all cursor-pointer ${
                          bulkEditValue === 'recruitment'
                            ? 'border-[#1A4D4F] bg-[#1A4D4F]/10 text-[#1A4D4F]'
                            : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                        }`}
                      >
                        استقدام
                      </button>
                      <button
                        type="button"
                        onClick={() => setBulkEditValue('rental')}
                        className={`h-11 rounded-lg border-2 text-sm font-bold transition-all cursor-pointer ${
                          bulkEditValue === 'rental'
                            ? 'border-[#1A4D4F] bg-[#1A4D4F]/10 text-[#1A4D4F]'
                            : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                        }`}
                      >
                        تأجير
                      </button>
                    </div>
                  )}

                  {bulkEditField === 'isApproved' && (
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => setBulkEditValue('true')}
                        className={`h-11 rounded-lg border-2 text-sm font-bold transition-all cursor-pointer ${
                          bulkEditValue === 'true'
                            ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                            : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                        }`}
                      >
                        تم الاعتماد
                      </button>
                      <button
                        type="button"
                        onClick={() => setBulkEditValue('false')}
                        className={`h-11 rounded-lg border-2 text-sm font-bold transition-all cursor-pointer ${
                          bulkEditValue === 'false'
                            ? 'border-red-500 bg-red-50 text-red-700'
                            : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                        }`}
                      >
                        بانتظار الاعتماد
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 mt-6 pt-4 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setShowBulkEditModal(false)}
                  className="px-4 py-2 rounded-lg border border-gray-300 text-sm font-bold text-gray-700 hover:bg-gray-50 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  disabled={bulkProcessing || !bulkEditValue}
                  onClick={() =>
                    runBulkAction('bulk_update', selectedIds, {
                      field: bulkEditField,
                      value: bulkEditValue,
                    })
                  }
                  className="px-4 py-2 rounded-lg bg-[#1A4D4F] text-white text-sm font-bold hover:bg-[#164044] disabled:opacity-50 cursor-pointer"
                >
                  {bulkProcessing ? 'جاري التحديث...' : 'حفظ وتطبيق على الكل'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Confirm Delete Modal */}
        {confirmDeleteIds && (
          <div className="fixed inset-0 bg-black/50 z-[1200] flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 text-right" dir="rtl">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-base font-bold text-gray-900">تأكيد الحذف</h3>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteIds(null)}
                  className="p-1 text-gray-400 hover:text-gray-700 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <p className="text-sm text-gray-600 leading-relaxed mb-5">
                هل أنت متأكد من حذف {confirmDeleteIds.length === 1 ? 'هذا السجل' : `${confirmDeleteIds.length} سجل`}؟
                سيتم استثناء أي سجل مرتبط بطلب نشط تلقائياً.
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDeleteIds(null)}
                  className="px-4 py-2 rounded-lg border border-gray-300 text-sm font-bold text-gray-700 hover:bg-gray-50 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  disabled={bulkProcessing}
                  onClick={() => runBulkAction('delete', confirmDeleteIds)}
                  className="px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-bold hover:bg-red-700 disabled:opacity-50 cursor-pointer"
                >
                  {bulkProcessing ? 'جاري الحذف...' : 'تأكيد الحذف'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </Layout>
  );
}
