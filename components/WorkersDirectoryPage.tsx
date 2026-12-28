import React, { useEffect, useLayoutEffect, useState, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/router';
import Layout from 'example/containers/Layout';
import { useSidebar } from 'utils/sidebarcontext';
import { jwtDecode } from 'jwt-decode';
import { downloadWorkerCvPdf, printWorkerCvPdf, formatCleanSalary, cleanArabicLabel } from 'lib/workerCvPdf';
import { getCountryFlagUrl } from 'lib/flagHelper';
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
  Copy,
  AlertTriangle,
  ExternalLink,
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
  Religion?: string;
  Salary?: string;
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
  activeOrder?: {
    id: number;
    contractNumber: string;
    clientName: string;
    bookingstatus: string;
    stageLabel: string;
    workerFeeCategory?: string | null;
  } | null;
  Picture: string | null;
  office: { office: string; Country: string };
  profession?: { name: string; gender?: string | null } | null;
}

function getPassportExpiryInfo(endDateStr?: string | null): {
  status: 'expired' | 'soon' | 'ok';
  tooltip: string;
} {
  if (!endDateStr) return { status: 'ok', tooltip: 'نهاية الجواز' };
  const end = new Date(endDateStr);
  if (isNaN(end.getTime())) return { status: 'ok', tooltip: 'نهاية الجواز' };
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  end.setHours(0, 0, 0, 0);
  const diffDays = Math.ceil((end.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) {
    return {
      status: 'expired',
      tooltip: `الجواز منتهي الصلاحية منذ ${Math.abs(diffDays)} يوم — يجب التجديد قبل الاستقدام`,
    };
  }
  if (diffDays <= 180) {
    return {
      status: 'soon',
      tooltip: `متبقي ${diffDays} يوم على الانتهاء (أقل من 6 أشهر) — شرط مساند يتطلب صلاحية 6 أشهر على الأقل`,
    };
  }
  return { status: 'ok', tooltip: 'صلاحية الجواز سارية (أكثر من 6 أشهر)' };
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
  isReservedTab: boolean;
  isSelected: boolean;
  isRecentlyMoved: boolean;
  isTogglingApprove: boolean;
  onToggleSelect: (id: number) => void;
  visibleColumns: ColKey[];
  hasDeletePermission: boolean;
  onNavigateProfile: (id: number) => void;
  onNavigateOrder: (orderId: number) => void;
  onCopyText: (text: string, label: string) => void;
  onQuickView: (item: WorkerRow) => void;
  onMoveToRank: (id: number, targetRank: number) => void;
  onQuickToggleApprove: (item: WorkerRow) => void;
  onDeleteSingle: (id: number) => void;
}

const WorkerRowCells: React.FC<
  SortableRowProps & {
    isTier1: boolean;
    dragAttributes?: any;
    dragListeners?: any;
  }
> = React.memo(({
  item,
  rank,
  tier1Count,
  isMaleMode,
  isReservedTab,
  isSelected,
  isRecentlyMoved,
  isTogglingApprove,
  onToggleSelect,
  visibleColumns,
  hasDeletePermission,
  onNavigateProfile,
  onNavigateOrder,
  onCopyText,
  onQuickView,
  onMoveToRank,
  onQuickToggleApprove,
  onDeleteSingle,
  isTier1,
  dragAttributes,
  dragListeners,
}) => {
  return (
    <>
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
              onClick={() => onQuickView(item)}
              title="معاينة سريعة للبيانات والسيرة الذاتية"
              className="w-10 h-10 rounded-full overflow-hidden border border-gray-200 bg-gray-100 shrink-0 cursor-pointer hover:ring-2 hover:ring-[#1A4D4F]/50 transition-all flex items-center justify-center text-xs font-bold text-gray-500"
            >
              {item.Picture ? (
                <img
                  src={item.Picture}
                  alt={item.Name}
                  loading="lazy"
                  decoding="async"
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
                {(() => {
                  const countryName = item.office?.Country || '';
                  const flagUrl = getCountryFlagUrl(countryName);
                  return flagUrl ? (
                    <img
                      src={flagUrl}
                      alt={countryName}
                      title={countryName}
                      className="w-5 h-3.5 object-cover rounded-xs shadow-xs inline-block border border-gray-200 shrink-0"
                      loading="lazy"
                    />
                  ) : (
                    <span>{countryName || 'غير متوفر'}</span>
                  );
                })()}
                <span className="text-gray-300">|</span>
                <span>{formatMaritalStatus(item.maritalstatus)}</span>
                <span className="text-gray-300">|</span>
                <span
                  className="tabular-nums"
                  title={item.dateofbirth ? `تاريخ الميلاد: ${formatYmd(item.dateofbirth)}` : ''}
                >
                  {calculateAge(item.dateofbirth)}
                </span>
                {item.Religion && (
                  <>
                    <span className="text-gray-300">|</span>
                    <span className="text-gray-600">{cleanArabicLabel(item.Religion)}</span>
                  </>
                )}
                {item.Salary && formatCleanSalary(item.Salary) && (
                  <>
                    <span className="text-gray-300">|</span>
                    <span className="font-semibold text-[#1A4D4F] tabular-nums">
                      {formatCleanSalary(item.Salary)} ر.س
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>
        </td>
      )}

      {/* Passport & Contact (Passport Number with 1-click Copy | Phone / Start - End with 6-month Musaned alert) */}
      {visibleColumns.includes('passport') && (() => {
        const expiry = getPassportExpiryInfo(item.PassportEnd);
        return (
          <td className="px-3 py-3.5 text-right">
            <div className="inline-grid grid-cols-[auto_auto_auto] items-center gap-x-2 gap-y-1 whitespace-nowrap">
              {item.Passportnumber ? (
                <button
                  type="button"
                  onClick={() => onCopyText(item.Passportnumber, 'رقم الجواز')}
                  title="اضغط لنسخ رقم الجواز"
                  className="group inline-flex items-center gap-1 font-semibold text-sm text-gray-900 hover:text-[#1A4D4F] tabular-nums cursor-pointer transition-colors"
                >
                  <BookOpen className="w-3.5 h-3.5 text-gray-400 group-hover:text-[#1A4D4F] shrink-0" />
                  <span>{item.Passportnumber}</span>
                  <Copy className="w-3 h-3 text-gray-300 group-hover:text-[#1A4D4F] shrink-0 transition-colors" />
                </button>
              ) : (
                <span className="inline-flex items-center gap-1 font-semibold text-sm text-gray-400">
                  <BookOpen className="w-3.5 h-3.5 text-gray-300 shrink-0" />
                  غير متوفر
                </span>
              )}
              <span className="text-gray-300 text-xs">|</span>
              <span className="inline-flex items-center gap-1 text-xs text-gray-600 tabular-nums" dir="ltr">
                <Phone className="w-3 h-3 text-gray-400 shrink-0" />
                {item.phone || '—'}
              </span>

              <span className="text-xs text-gray-500 tabular-nums" dir="ltr" title="بداية الجواز">
                {formatYmd(item.PassportStart)}
              </span>
              <span className="text-gray-300 text-xs">←</span>
              <span className="relative group inline-flex items-center gap-1">
                <span
                  dir="ltr"
                  className={`inline-flex items-center gap-1 text-xs tabular-nums ${
                    expiry.status === 'expired'
                      ? 'text-red-600 font-bold'
                      : expiry.status === 'soon'
                        ? 'text-amber-600 font-bold'
                        : 'text-gray-700 font-medium'
                  }`}
                >
                  {formatYmd(item.PassportEnd)}
                  {expiry.status !== 'ok' && <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
                </span>
                {expiry.status !== 'ok' && (
                  <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 z-50 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-white shadow-lg whitespace-nowrap bg-gray-900">
                    {expiry.tooltip}
                  </span>
                )}
              </span>
            </div>
          </td>
        );
      })()}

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

      {/* Status & Approval (or Status & Worker Contract Category when on Reserved Tab) */}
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
              <span>{item.isReserved ? (isMaleMode ? 'محجوز' : 'محجوزة') : isMaleMode ? 'متوفر للحجز' : 'متوفرة للحجز'}</span>
            </span>
            {isReservedTab ? (
              (() => {
                const cat = String(item.activeOrder?.workerFeeCategory || '').trim();
                const meta =
                  cat === 'female_named'
                    ? { label: 'نسائي معين', dotColor: '#BE185D', textColor: '#9D174D' }
                    : cat === 'female_unnamed'
                      ? { label: 'نسائي غير معين', dotColor: '#FB7185', textColor: '#BE123C' }
                      : cat === 'male_agency'
                        ? { label: 'وكالة رجالية', dotColor: '#1E40AF', textColor: '#1E3A8A' }
                        : cat === 'male_named'
                          ? { label: 'رجالي معين', dotColor: '#0284C7', textColor: '#075985' }
                          : cat === 'male_unnamed'
                            ? { label: 'رجالي غير معين', dotColor: '#60A5FA', textColor: '#1D4ED8' }
                            : { label: 'غير محدد', dotColor: '#9CA3AF', textColor: '#6B7280' };
                return (
                  <span
                    className="inline-flex items-center gap-1.5 text-xs font-medium"
                    style={{ color: meta.textColor }}
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: meta.dotColor }}
                    />
                    <span>{meta.label}</span>
                  </span>
                );
              })()
            ) : (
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
            )}
          </div>
        </td>
      )}

      {/* Display Order (or Booking / Contract Details when on Reserved Tab) */}
      {visibleColumns.includes('displayOrder') && (
        <td className={`px-3 py-3.5 whitespace-nowrap ${isReservedTab ? 'text-right' : 'text-center'}`}>
          {isReservedTab ? (
            item.activeOrder ? (
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onNavigateOrder(item.activeOrder!.id)}
                    title="فتح صفحة تتبع الطلب"
                    className="text-xs font-bold text-[#1A4D4F] hover:underline font-mono cursor-pointer"
                  >
                    {item.activeOrder.contractNumber || `طلب #${item.activeOrder.id}`}
                  </button>
                  {item.activeOrder.contractNumber && (
                    <button
                      type="button"
                      onClick={() => onCopyText(item.activeOrder!.contractNumber, 'رقم العقد')}
                      title="نسخ رقم العقد"
                      className="p-0.5 rounded text-gray-400 hover:text-[#1A4D4F] hover:bg-teal-50 transition-colors cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                    </button>
                  )}
                  <span className="text-[11px] text-gray-400 font-mono">#{item.activeOrder.id}</span>
                </div>
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="font-semibold text-gray-800 truncate max-w-[140px]" title={item.activeOrder.clientName}>
                    {item.activeOrder.clientName}
                  </span>
                  <span className="text-gray-300">•</span>
                  <span className="text-[11px] font-medium text-teal-800 bg-teal-50 border border-teal-100 px-1.5 py-0.5 rounded">
                    {item.activeOrder.stageLabel}
                  </span>
                </div>
              </div>
            ) : (
              <span className="text-xs text-gray-400">غير متوفر</span>
            )
          ) : isTier1 && rank != null ? (
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                {...(dragAttributes || {})}
                {...(dragListeners || {})}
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
        <td className="px-2.5 py-3.5 text-center whitespace-nowrap">
          <div className="inline-flex items-center gap-1.5">
            {isReservedTab && item.activeOrder ? (
              <button
                type="button"
                onClick={() => onNavigateOrder(item.activeOrder!.id)}
                className="p-1.5 rounded-lg border border-teal-200 bg-teal-50/70 text-[#1A4D4F] hover:bg-teal-100 hover:border-[#1A4D4F]/40 transition-colors cursor-pointer"
                title={`تتبع الطلب #${item.activeOrder.id}`}
              >
                <ExternalLink className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                disabled={isTogglingApprove}
                onClick={() => onQuickToggleApprove(item)}
                className={`p-1.5 rounded-lg border transition-colors cursor-pointer disabled:opacity-50 ${
                  item.isApproved
                    ? 'border-gray-200 text-gray-400 hover:text-amber-700 hover:border-amber-300 hover:bg-amber-50'
                    : 'border-emerald-200 bg-emerald-50/60 text-emerald-700 hover:bg-emerald-100 hover:border-emerald-400'
                }`}
                title={item.isApproved ? 'إلغاء الاعتماد' : 'اعتماد سريع'}
              >
                {isTogglingApprove ? (
                  <span className="block w-4 h-4 rounded-full border-2 border-current border-t-transparent animate-spin" />
                ) : item.isApproved ? (
                  <XCircle className="w-4 h-4" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
              </button>
            )}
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
    </>
  );
});
WorkerRowCells.displayName = 'WorkerRowCells';

const SortableTier1Row: React.FC<SortableRowProps> = React.memo((props) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: props.item.id,
  });
  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.55 : 1,
  };
  return (
    <tr
      ref={setNodeRef}
      data-worker-id={props.item.id}
      style={style}
      className={`border-b border-gray-200 last:border-b-0 transition-colors duration-700 ${
        props.isRecentlyMoved
          ? 'bg-teal-50/95 shadow-[inset_-4px_0_0_0_#0d9488]'
          : props.isSelected
            ? 'bg-teal-50/60'
            : 'bg-white hover:bg-gray-50/90'
      }`}
    >
      <WorkerRowCells {...props} isTier1 dragAttributes={attributes} dragListeners={listeners} />
    </tr>
  );
});
SortableTier1Row.displayName = 'SortableTier1Row';

const SortableWorkerRow: React.FC<SortableRowProps> = React.memo((props) => {
  const isTier1 = props.rank != null && !props.item.isReserved && props.item.isApproved;
  if (isTier1) {
    return <SortableTier1Row {...props} />;
  }
  return (
    <tr
      data-worker-id={props.item.id}
      className={`border-b border-gray-200 last:border-b-0 transition-colors duration-700 ${
        props.isRecentlyMoved
          ? 'bg-teal-50/95 shadow-[inset_-4px_0_0_0_#0d9488]'
          : props.isSelected
            ? 'bg-teal-50/60'
            : 'bg-white hover:bg-gray-50/90'
      }`}
    >
      <WorkerRowCells {...props} isTier1={false} />
    </tr>
  );
});
SortableWorkerRow.displayName = 'SortableWorkerRow';

const getOrderContractCategoryLabel = (cat?: string | null): string => {
  const c = String(cat || '').trim();
  if (c === 'female_named') return 'نسائي معين';
  if (c === 'female_unnamed') return 'نسائي غير معين';
  if (c === 'male_agency') return 'وكالة رجالية';
  if (c === 'male_named') return 'رجالي معين';
  if (c === 'male_unnamed') return 'رجالي غير معين';
  return 'غير محدد';
};

const ORDER_STAGE_FILTER_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'كل المراحل' },
  { value: 'active_in_progress', label: 'تحت الإجراء (عدا تم الاستلام)' },
  { value: 'delivered_completed', label: 'تم الاستلام / مكتمل' },
  { value: 'new_order', label: 'طلب جديد' },
  { value: 'pending_office_link', label: 'بانتظار الربط مع إدارة المكاتب' },
  { value: 'office_link_approved', label: 'تمت موافقة ربط المكتب' },
  { value: 'external_office_approved', label: 'موافقة المكتب الخارجي' },
  { value: 'medical_check_passed', label: 'اجتاز الفحص الطبي' },
  { value: 'foreign_labor_approved', label: 'موافقة وزارة العمل الأجنبية' },
  { value: 'agency_paid', label: 'تم دفع الوكالة' },
  { value: 'embassy_approved', label: 'موافقة السفارة السعودية' },
  { value: 'visa_issued', label: 'تم إصدار التأشيرة' },
  { value: 'travel_permit_issued', label: 'تم إصدار تصريح السفر' },
  { value: 'ticket_uploaded', label: 'تم رفع التذكرة' },
];

const ContractCategoryFilterPopover: React.FC<{
  isMaleMode: boolean;
  value: string;
  onChange: (val: string) => void;
}> = React.memo(({ isMaleMode, value, onChange }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const options = isMaleMode
    ? [
        { id: '', label: 'الكل', dot: null as string | null },
        { id: 'male_named', label: 'رجالي معين', dot: '#0284C7' },
        { id: 'male_unnamed', label: 'رجالي غير معين', dot: '#60A5FA' },
        { id: 'male_agency', label: 'وكالة رجالية', dot: '#1E40AF' },
        { id: 'unspecified', label: 'غير محدد', dot: '#9CA3AF' },
      ]
    : [
        { id: '', label: 'الكل', dot: null as string | null },
        { id: 'female_named', label: 'نسائي معين', dot: '#BE185D' },
        { id: 'female_unnamed', label: 'نسائي غير معين', dot: '#FB7185' },
        { id: 'unspecified', label: 'غير محدد', dot: '#9CA3AF' },
      ];

  return (
    <div className="relative inline-flex items-center gap-1.5" ref={ref}>
      <span>الحالة ونوع التعاقد</span>
      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((p) => !p);
        }}
        title="تصفية حسب نوع التعاقد"
        className={`p-1 rounded-md transition-colors cursor-pointer ${
          value
            ? 'bg-emerald-500 text-white shadow-xs'
            : open
              ? 'bg-white/25 text-white'
              : 'text-white/75 hover:text-white hover:bg-white/15'
        }`}
      >
        <Filter className="w-3.5 h-3.5" />
      </button>

      {open && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className="absolute right-0 top-full mt-2 w-52 bg-white text-gray-800 border border-gray-200 rounded-xl shadow-2xl z-50 whitespace-normal font-normal overflow-hidden py-1"
        >
          <div className="px-3 py-1.5 bg-gray-50 border-b border-gray-100 flex items-center justify-between text-xs font-bold text-gray-700">
            <span>نوع التعاقد</span>
            {value && (
              <button
                type="button"
                onClick={() => {
                  onChange('');
                  setOpen(false);
                }}
                className="text-[11px] text-red-600 hover:underline cursor-pointer"
              >
                مسح
              </button>
            )}
          </div>
          {options.map((opt) => (
            <button
              key={opt.id || 'all'}
              type="button"
              onClick={() => {
                onChange(opt.id);
                setOpen(false);
              }}
              className={`w-full px-3 py-2 text-right text-xs flex items-center justify-between gap-2 hover:bg-teal-50/70 transition-colors cursor-pointer ${
                value === opt.id ? 'bg-teal-50 text-[#1A4D4F] font-bold' : 'text-gray-700'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                {opt.dot && (
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: opt.dot }}
                  />
                )}
                <span>{opt.label}</span>
              </span>
              {value === opt.id && <CheckCircle2 className="w-3.5 h-3.5 text-[#1A4D4F] shrink-0" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
});
ContractCategoryFilterPopover.displayName = 'ContractCategoryFilterPopover';

const OrderStageFilterPopover: React.FC<{
  value: string;
  onChange: (val: string) => void;
}> = React.memo(({ value, onChange }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  return (
    <div className="relative inline-flex items-center gap-1.5" ref={ref}>
      <span>بيانات الحجز / العقد</span>
      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((p) => !p);
        }}
        title="تصفية حسب مرحلة الطلب"
        className={`p-1 rounded-md transition-colors cursor-pointer ${
          value
            ? 'bg-emerald-500 text-white shadow-xs'
            : open
              ? 'bg-white/25 text-white'
              : 'text-white/75 hover:text-white hover:bg-white/15'
        }`}
      >
        <Filter className="w-3.5 h-3.5" />
      </button>

      {open && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className="absolute right-0 top-full mt-2 w-60 bg-white text-gray-800 border border-gray-200 rounded-xl shadow-2xl z-50 whitespace-normal font-normal overflow-hidden"
        >
          <div className="px-3 py-2 bg-gray-50 border-b border-gray-100 flex items-center justify-between text-xs font-bold text-gray-700">
            <span>مرحلة الطلب</span>
            {value && (
              <button
                type="button"
                onClick={() => {
                  onChange('');
                  setOpen(false);
                }}
                className="text-[11px] text-red-600 hover:underline cursor-pointer"
              >
                مسح
              </button>
            )}
          </div>
          <div className="max-h-64 overflow-y-auto py-1">
            {ORDER_STAGE_FILTER_OPTIONS.map((opt) => (
              <button
                key={opt.value || 'all'}
                type="button"
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`w-full px-3 py-2 text-right text-xs flex items-center justify-between gap-2 hover:bg-teal-50/70 transition-colors cursor-pointer ${
                  value === opt.value ? 'bg-teal-50 text-[#1A4D4F] font-bold' : 'text-gray-700'
                }`}
              >
                <span className="truncate">{opt.label}</span>
                {value === opt.value && <CheckCircle2 className="w-3.5 h-3.5 text-[#1A4D4F] shrink-0" />}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
});
OrderStageFilterPopover.displayName = 'OrderStageFilterPopover';

const WorkerSearchInput: React.FC<{
  resetKey: number;
  isFetching: boolean;
  placeholder?: string;
  onDebouncedChange: (val: string) => void;
}> = React.memo(({ resetKey, isFetching, placeholder, onDebouncedChange }) => {
  const [localVal, setLocalVal] = useState('');
  const isFirstRef = useRef(true);

  useEffect(() => {
    setLocalVal('');
  }, [resetKey]);

  useEffect(() => {
    if (isFirstRef.current) {
      isFirstRef.current = false;
      return;
    }
    const timer = setTimeout(() => {
      onDebouncedChange(localVal.trim());
    }, 450);
    return () => clearTimeout(timer);
  }, [localVal, onDebouncedChange]);

  return (
    <div className="relative min-w-[230px] flex-1 max-w-sm">
      <input
        type="text"
        value={localVal}
        onChange={(e) => setLocalVal(e.target.value)}
        placeholder={placeholder || 'بحث بالاسم أو رقم الجواز أو الرقم...'}
        className="w-full h-10 pr-3.5 pl-9 text-sm bg-gray-50 border border-gray-300 rounded-lg text-right focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F]"
      />
      {isFetching ? (
        <span className="w-4 h-4 rounded-full border-2 border-[#1A4D4F] border-t-transparent animate-spin absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
      ) : localVal ? (
        <button
          type="button"
          onClick={() => {
            setLocalVal('');
            onDebouncedChange('');
          }}
          title="مسح البحث"
          className="text-gray-400 hover:text-gray-600 absolute left-2.5 top-1/2 -translate-y-1/2 p-0.5 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      ) : (
        <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
      )}
    </div>
  );
});
WorkerSearchInput.displayName = 'WorkerSearchInput';

interface CountryReligionFilterProps {
  isMaleMode: boolean;
  uniqueCountries: string[];
  countryFilter: string;
  religionFilter: '' | 'muslim' | 'non_muslim';
  onChangeCountry: (val: string) => void;
  onChangeReligion: (val: '' | 'muslim' | 'non_muslim') => void;
}

const CountryReligionFilterPopover: React.FC<CountryReligionFilterProps> = React.memo(
  ({ isMaleMode, uniqueCountries, countryFilter, religionFilter, onChangeCountry, onChangeReligion }) => {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);

    useEffect(() => {
      if (!open) return;
      const onDown = (e: MouseEvent) => {
        if (ref.current && !ref.current.contains(e.target as Node)) {
          setOpen(false);
        }
      };
      document.addEventListener('mousedown', onDown);
      return () => document.removeEventListener('mousedown', onDown);
    }, [open]);

    return (
      <div className="relative inline-flex items-center gap-1.5" ref={ref}>
        <span>{isMaleMode ? 'بيانات العامل' : 'بيانات العاملة'}</span>
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            setOpen((prev) => !prev);
          }}
          title="تصفية حسب الجنسية والديانة"
          className={`p-1 rounded-md transition-colors cursor-pointer ${
            countryFilter || religionFilter
              ? 'bg-emerald-500 text-white shadow-xs'
              : open
                ? 'bg-white/25 text-white'
                : 'text-white/75 hover:text-white hover:bg-white/15'
          }`}
        >
          <Filter className="w-3.5 h-3.5" />
        </button>

        {open && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="absolute right-0 top-full mt-2 w-60 bg-white text-gray-800 border border-gray-200 rounded-xl shadow-2xl z-50 whitespace-normal font-normal overflow-hidden"
          >
            <div className="p-2.5 bg-gray-50 border-b border-gray-100 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold text-gray-700">
                <span>الديانة</span>
                {(countryFilter || religionFilter) && (
                  <button
                    type="button"
                    onClick={() => {
                      onChangeCountry('');
                      onChangeReligion('');
                      setOpen(false);
                    }}
                    className="text-[11px] text-red-600 hover:underline cursor-pointer"
                  >
                    مسح الكل
                  </button>
                )}
              </div>
              <div className="grid grid-cols-3 gap-1">
                {[
                  { val: '' as const, lbl: 'الكل' },
                  { val: 'muslim' as const, lbl: isMaleMode ? 'مسلم' : 'مسلمة' },
                  { val: 'non_muslim' as const, lbl: isMaleMode ? 'غير مسلم' : 'غير مسلمة' },
                ].map((opt) => (
                  <button
                    key={opt.val || 'all'}
                    type="button"
                    onClick={() => {
                      onChangeReligion(opt.val);
                      setOpen(false);
                    }}
                    className={`py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                      religionFilter === opt.val
                        ? 'bg-[#1A4D4F] text-white border-[#1A4D4F]'
                        : 'bg-white text-gray-700 border-gray-200 hover:bg-teal-50'
                    }`}
                  >
                    {opt.lbl}
                  </button>
                ))}
              </div>
            </div>
            <div className="px-3 py-1.5 bg-gray-50/70 border-b border-gray-100 text-[11px] font-bold text-gray-500">
              الجنسية
            </div>
            <div className="max-h-64 overflow-y-auto py-1 flex flex-col">
              <button
                type="button"
                onClick={() => {
                  onChangeCountry('');
                  setOpen(false);
                }}
                className={`w-full px-3 py-2 text-right text-xs flex items-center justify-between hover:bg-teal-50/70 transition-colors cursor-pointer ${
                  !countryFilter ? 'bg-teal-50 font-bold text-[#1A4D4F]' : 'text-gray-700'
                }`}
              >
                <span>كل الجنسيات</span>
                {!countryFilter && <CheckCircle2 className="w-3.5 h-3.5 text-[#1A4D4F]" />}
              </button>
              {uniqueCountries.map((c) => {
                const flag = getCountryFlagUrl(c);
                const active = countryFilter === c;
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => {
                      onChangeCountry(c);
                      setOpen(false);
                    }}
                    className={`w-full px-3 py-2 text-right text-xs flex items-center justify-between gap-2 hover:bg-teal-50/70 transition-colors cursor-pointer ${
                      active ? 'bg-teal-50 font-bold text-[#1A4D4F]' : 'text-gray-700'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {flag && (
                        <img
                          src={flag}
                          alt={c}
                          className="w-4 h-3 object-cover rounded-[2px] border border-gray-200 shrink-0"
                        />
                      )}
                      <span className="truncate">{c}</span>
                    </span>
                    {active && <CheckCircle2 className="w-3.5 h-3.5 text-[#1A4D4F] shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }
);
CountryReligionFilterPopover.displayName = 'CountryReligionFilterPopover';

interface OfficeProfessionFilterProps {
  officesList: Array<{ id: number; office: string; Country?: string }>;
  professionsList: Array<{ id: number; name: string }>;
  officeFilter: string;
  professionFilter: string;
  onChangeOffice: (val: string) => void;
  onChangeProfession: (val: string) => void;
  onEnsureListsLoaded: () => void;
}

const OfficeProfessionFilterPopover: React.FC<OfficeProfessionFilterProps> = React.memo(
  ({
    officesList,
    professionsList,
    officeFilter,
    professionFilter,
    onChangeOffice,
    onChangeProfession,
    onEnsureListsLoaded,
  }) => {
    const [open, setOpen] = useState(false);
    const [searchText, setSearchText] = useState('');
    const ref = useRef<HTMLDivElement>(null);

    useEffect(() => {
      if (!open) return;
      onEnsureListsLoaded();
      const onDown = (e: MouseEvent) => {
        if (ref.current && !ref.current.contains(e.target as Node)) {
          setOpen(false);
        }
      };
      document.addEventListener('mousedown', onDown);
      return () => document.removeEventListener('mousedown', onDown);
    }, [open, onEnsureListsLoaded]);

    return (
      <div className="relative inline-flex items-center gap-1.5" ref={ref}>
        <span>المكتب الخارجي</span>
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            setOpen((prev) => !prev);
          }}
          title="تصفية حسب المكتب الخارجي والمهنة"
          className={`p-1 rounded-md transition-colors cursor-pointer ${
            officeFilter || professionFilter
              ? 'bg-emerald-500 text-white shadow-xs'
              : open
                ? 'bg-white/25 text-white'
                : 'text-white/75 hover:text-white hover:bg-white/15'
          }`}
        >
          <Filter className="w-3.5 h-3.5" />
        </button>

        {open && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="absolute right-0 top-full mt-2 w-68 bg-white text-gray-800 border border-gray-200 rounded-xl shadow-2xl z-50 whitespace-normal font-normal overflow-hidden"
          >
            <div className="p-2.5 bg-gray-50 border-b border-gray-100 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold text-gray-700">
                <span>المهنة</span>
                {(officeFilter || professionFilter) && (
                  <button
                    type="button"
                    onClick={() => {
                      onChangeOffice('');
                      onChangeProfession('');
                      setSearchText('');
                      setOpen(false);
                    }}
                    className="text-[11px] text-red-600 hover:underline cursor-pointer"
                  >
                    مسح الكل
                  </button>
                )}
              </div>
              <div className="relative">
                <select
                  value={professionFilter}
                  onChange={(e) => {
                    onChangeProfession(e.target.value);
                    setOpen(false);
                  }}
                  className="w-full appearance-none h-8 bg-white border border-gray-300 rounded-lg pr-2.5 pl-8 text-xs text-gray-800 focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F] cursor-pointer"
                >
                  <option value="">كل المهن</option>
                  {professionsList.map((p) => (
                    <option key={p.id} value={String(p.id)}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-3.5 h-3.5 pointer-events-none text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              </div>
            </div>

            <div className="p-2.5 bg-gray-50/70 border-b border-gray-100 space-y-1.5">
              <div className="text-[11px] font-bold text-gray-500">المكتب الخارجي</div>
              <div className="relative">
                <input
                  type="text"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && searchText.trim()) {
                      onChangeOffice(searchText.trim());
                      setOpen(false);
                    }
                  }}
                  placeholder="ابحث باسم المكتب..."
                  className="w-full h-8 pr-2.5 pl-7 text-xs bg-white border border-gray-300 rounded-lg text-right focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F]"
                />
                <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>

            <div className="max-h-56 overflow-y-auto py-1 flex flex-col">
              <button
                type="button"
                onClick={() => {
                  onChangeOffice('');
                  setSearchText('');
                  setOpen(false);
                }}
                className={`w-full px-3 py-2 text-right text-xs flex items-center justify-between hover:bg-teal-50/70 transition-colors cursor-pointer ${
                  !officeFilter ? 'bg-teal-50 font-bold text-[#1A4D4F]' : 'text-gray-700'
                }`}
              >
                <span>كل المكاتب</span>
                {!officeFilter && <CheckCircle2 className="w-3.5 h-3.5 text-[#1A4D4F]" />}
              </button>
              {officesList
                .filter((o) =>
                  !searchText.trim()
                    ? true
                    : o.office.toLowerCase().includes(searchText.trim().toLowerCase()) ||
                      (o.Country || '').toLowerCase().includes(searchText.trim().toLowerCase())
                )
                .map((o) => {
                  const active = officeFilter === o.office;
                  return (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() => {
                        onChangeOffice(o.office);
                        setOpen(false);
                      }}
                      className={`w-full px-3 py-2 text-right text-xs flex items-center justify-between gap-2 hover:bg-teal-50/70 transition-colors cursor-pointer ${
                        active ? 'bg-teal-50 font-bold text-[#1A4D4F]' : 'text-gray-700'
                      }`}
                    >
                      <span className="truncate">{o.office}</span>
                      {active && <CheckCircle2 className="w-3.5 h-3.5 text-[#1A4D4F] shrink-0" />}
                    </button>
                  );
                })}
            </div>
          </div>
        )}
      </div>
    );
  }
);
OfficeProfessionFilterPopover.displayName = 'OfficeProfessionFilterPopover';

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
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [searchResetKey, setSearchResetKey] = useState(0);
  const [countryFilter, setCountryFilter] = useState('');
  const [religionFilter, setReligionFilter] = useState<'' | 'muslim' | 'non_muslim'>('');
  const [officeFilter, setOfficeFilter] = useState('');
  const [professionFilter, setProfessionFilter] = useState('');
  const [passportReviewFilter, setPassportReviewFilter] = useState(false);
  const [contractCategoryFilter, setContractCategoryFilter] = useState('');
  const [orderStageFilter, setOrderStageFilter] = useState('');
  const [sortBy, setSortBy] = useState<'displayOrder' | 'id' | 'dateofbirth' | 'Salary'>('displayOrder');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const sortMenuRef = useRef<HTMLDivElement>(null);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const addMenuRef = useRef<HTMLDivElement>(null);
  const [passportGuardWorker, setPassportGuardWorker] = useState<{
    worker: WorkerRow;
    status: 'expired' | 'soon';
    tooltip: string;
  } | null>(null);
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');

  const [pageSize, setPageSize] = useState<string>('10');
  const [pageSizeLoaded, setPageSizeLoaded] = useState(false);
  const [urlReady, setUrlReady] = useState(false);
  const initialUrlRestoredRef = useRef(false);
  const pendingInitialPageRef = useRef<number | null>(null);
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
    passportReview: 0,
  });

  const [data, setData] = useState<WorkerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [isFetching, setIsFetching] = useState(false);
  const hasLoadedOnceRef = useRef(false);
  const fetchAbortRef = useRef<AbortController | null>(null);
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
  const [exportingExcel, setExportingExcel] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [togglingApproveId, setTogglingApproveId] = useState<number | null>(null);
  const [confirmDeleteIds, setConfirmDeleteIds] = useState<number[] | null>(null);

  // Bulk Field Edit modal state
  const [showBulkEditModal, setShowBulkEditModal] = useState(false);
  const [bulkEditField, setBulkEditField] = useState<
    'gender' | 'professionId' | 'contractType' | 'officeName' | 'isApproved' | 'Religion' | 'Salary'
  >('gender');
  const [bulkEditValue, setBulkEditValue] = useState<string>(genderMode);
  const [professionsList, setProfessionsList] = useState<Array<{ id: number; name: string }>>([]);
  const [officesList, setOfficesList] = useState<Array<{ id: number; office: string; Country?: string }>>([]);

  // Quick View Side Drawer state
  const [quickViewRow, setQuickViewRow] = useState<WorkerRow | null>(null);
  const [quickViewDetail, setQuickViewDetail] = useState<any | null>(null);
  const [quickViewLoading, setQuickViewLoading] = useState(false);
  const [downloadingCv, setDownloadingCv] = useState(false);
  const [cvMenuOpen, setCvMenuOpen] = useState(false);

  const openQuickView = useCallback(async (row: WorkerRow) => {
    setQuickViewRow(row);
    setQuickViewDetail(null);
    setQuickViewLoading(true);
    try {
      const res = await fetch(`/api/hommeaidfind?id=${row.id}&lite=1`);
      if (res.ok) {
        const detail = await res.json();
        setQuickViewDetail(detail);
      }
    } catch (err) {
      console.error('QuickView fetch error:', err);
    } finally {
      setQuickViewLoading(false);
    }
  }, []);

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
  const [bulkMenuOpen, setBulkMenuOpen] = useState(false);
  const bulkMenuRef = useRef<HTMLDivElement>(null);

  const sortableIds = useMemo(
    () =>
      data
        .filter((i) => i.displayRank != null && !i.isReserved && i.isApproved)
        .map((i) => i.id),
    [data]
  );
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);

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

  const handleCopyText = useCallback(
    async (text: string, label: string) => {
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
        showToast(`تم نسخ ${label}: ${text}`);
      } catch {
        showToast('تعذر النسخ إلى الحافظة', 'error');
      }
    },
    [showToast]
  );

  const ensureFilterListsLoaded = useCallback(() => {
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
          const arr = Array.isArray(data)
            ? data
            : Array.isArray(data?.items)
              ? data.items
              : Array.isArray(data?.finder)
                ? data.finder
                : Array.isArray(data?.offices)
                  ? data.offices
                  : [];
          setOfficesList(arr);
        })
        .catch(() => {});
    }
  }, [professionsList.length, officesList.length]);

  useEffect(() => {
    if (showBulkEditModal) ensureFilterListsLoaded();
  }, [showBulkEditModal, ensureFilterListsLoaded]);

  const handleChangeCountryFilter = useCallback((val: string) => {
    setCountryFilter(val);
    setCurrentPage(1);
  }, []);

  const handleChangeReligionFilter = useCallback((val: '' | 'muslim' | 'non_muslim') => {
    setReligionFilter(val);
    setCurrentPage(1);
  }, []);

  const handleChangeOfficeFilter = useCallback((val: string) => {
    setOfficeFilter(val);
    setCurrentPage(1);
  }, []);

  const handleChangeProfessionFilter = useCallback((val: string) => {
    setProfessionFilter(val);
    setCurrentPage(1);
  }, []);

  const handleChangeContractCategoryFilter = useCallback((val: string) => {
    setContractCategoryFilter(val);
    setCurrentPage(1);
  }, []);

  const handleChangeOrderStageFilter = useCallback((val: string) => {
    setOrderStageFilter(val);
    setCurrentPage(1);
  }, []);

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

  // استعادة التبويب والحالة ورقم الصفحة من الرابط عند فتح الصفحة أو الرجوع للخلف (Back)
  useEffect(() => {
    if (!router.isReady || initialUrlRestoredRef.current) return;
    initialUrlRestoredRef.current = true;

    const t = String(router.query.tab || '').toLowerCase();
    if (t === 'rental' || t === 'recruitment') {
      setContractType(t);
    }
    const st = String(router.query.status || '').toLowerCase();
    if (st === 'available' || st === 'reserved' || st === 'not_approved' || st === 'all') {
      setStatusTab(st);
    }
    const parsedPage = parseInt(String(router.query.page || '1'), 10);
    if (Number.isFinite(parsedPage) && parsedPage > 1) {
      pendingInitialPageRef.current = parsedPage;
      setCurrentPage(parsedPage);
    }
    setUrlReady(true);
  }, [router.isReady, router.query.tab, router.query.status, router.query.page]);

  // Close dropdown menus on click outside
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (columnsMenuRef.current && !columnsMenuRef.current.contains(e.target as Node)) {
        setColumnsMenuOpen(false);
      }
      if (statusMenuRef.current && !statusMenuRef.current.contains(e.target as Node)) {
        setStatusMenuOpen(false);
      }
      if (bulkMenuRef.current && !bulkMenuRef.current.contains(e.target as Node)) {
        setBulkMenuOpen(false);
      }
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target as Node)) {
        setSortMenuOpen(false);
      }
      if (addMenuRef.current && !addMenuRef.current.contains(e.target as Node)) {
        setAddMenuOpen(false);
      }
    };
    if (columnsMenuOpen || statusMenuOpen || bulkMenuOpen || sortMenuOpen || addMenuOpen) {
      document.addEventListener('mousedown', onDown);
    }
    return () => document.removeEventListener('mousedown', onDown);
  }, [columnsMenuOpen, statusMenuOpen, bulkMenuOpen, sortMenuOpen, addMenuOpen]);

  const handleDebouncedSearchChange = useCallback((val: string) => {
    setDebouncedSearch(val);
  }, []);

  const fetchData = useCallback(
    async (page = 1, limitOverride?: string, silent = false) => {
      if (fetchAbortRef.current) {
        fetchAbortRef.current.abort();
      }
      const controller = new AbortController();
      fetchAbortRef.current = controller;

      const showFullLoader = !silent && !hasLoadedOnceRef.current;
      if (showFullLoader) setLoading(true);
      setIsFetching(true);

      try {
        const effectiveLimit = limitOverride ?? pageSize;
        const params = new URLSearchParams({
          page: effectiveLimit === 'all' ? '1' : String(page),
          perPage: effectiveLimit,
          contractType,
          genderMode,
          sortBy,
          sortOrder,
        });
        if (debouncedSearch) params.set('Name', debouncedSearch);
        if (countryFilter) params.set('Country', countryFilter);
        if (religionFilter) params.set('religionFilter', religionFilter);
        if (officeFilter.trim()) params.set('office', officeFilter.trim());
        if (professionFilter) params.set('professionId', professionFilter);
        if (passportReviewFilter) params.set('passportFilter', 'needs_review');
        if (statusTab === 'reserved' && contractCategoryFilter) {
          params.set('contractCategory', contractCategoryFilter);
        }
        if (statusTab === 'reserved' && orderStageFilter) {
          params.set('orderStage', orderStageFilter);
        }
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

        const res = await fetch(`/api/homemaidprisma?${params.toString()}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!res.ok) throw new Error('فشل في جلب البيانات');
        const json = await res.json();
        setData(Array.isArray(json.data) ? json.data : []);
        setTotalPages(json.totalPages || 1);
        setTotalCount(json.totalCount || 0);
        setRecruitmentCount(json.recruitment ?? 0);
        setRentalCount(json.rental ?? 0);
        if (json.statusCounts) setStatusCounts(json.statusCounts);
        const resolvedPage = effectiveLimit === 'all' ? 1 : page;
        setCurrentPage(resolvedPage);
        if (!silent) setSelectedIds([]);
        hasLoadedOnceRef.current = true;

        // مزامنة رقم الصفحة والتبويب في الرابط بدون إعادة تحميل حتى يعود الموظف لنفس الصفحة عند الضغط على "رجوع"
        if (!silent && router.isReady) {
          const nextQuery: Record<string, any> = { ...router.query };
          if (resolvedPage > 1) {
            nextQuery.page = String(resolvedPage);
          } else {
            delete nextQuery.page;
          }
          if (statusTab !== 'all') {
            nextQuery.status = statusTab;
          } else {
            delete nextQuery.status;
          }
          if (contractType !== 'recruitment') {
            nextQuery.tab = contractType;
          } else {
            delete nextQuery.tab;
          }
          const curPageStr = router.query.page ? String(router.query.page) : undefined;
          const curStatusStr = router.query.status ? String(router.query.status) : undefined;
          const curTabStr = router.query.tab ? String(router.query.tab) : undefined;
          if (
            curPageStr !== nextQuery.page ||
            curStatusStr !== nextQuery.status ||
            curTabStr !== nextQuery.tab
          ) {
            router.replace(
              { pathname: router.pathname, query: nextQuery },
              undefined,
              { shallow: true }
            );
          }
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        console.error(err);
        showToast('تعذر تحميل قائمة العمالة', 'error');
      } finally {
        if (fetchAbortRef.current === controller) {
          setLoading(false);
          setIsFetching(false);
        }
      }
    },
    [pageSize, contractType, genderMode, debouncedSearch, countryFilter, religionFilter, officeFilter, professionFilter, passportReviewFilter, contractCategoryFilter, orderStageFilter, sortBy, sortOrder, statusTab, showToast]
  );

  useEffect(() => {
    if (!pageSizeLoaded || !urlReady) return;
    const targetPage = pendingInitialPageRef.current ?? 1;
    pendingInitialPageRef.current = null;
    fetchData(targetPage, pageSize);
  }, [fetchData, pageSize, pageSizeLoaded, urlReady]);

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
    setDebouncedSearch('');
    setSearchResetKey((k) => k + 1);
    setCountryFilter('');
    setReligionFilter('');
    setOfficeFilter('');
    setProfessionFilter('');
    setPassportReviewFilter(false);
    setContractCategoryFilter('');
    setOrderStageFilter('');
    setSortBy('displayOrder');
    setSortOrder('desc');
    setStatusTab('all');
    setCurrentPage(1);
  };

  const handleDirectOrder = useCallback(
    (worker: WorkerRow) => {
      const expiry = getPassportExpiryInfo(worker.PassportEnd);
      if (expiry.status === 'expired' || expiry.status === 'soon') {
        setPassportGuardWorker({ worker, status: expiry.status, tooltip: expiry.tooltip });
        return;
      }
      router.push(`/admin/order-form?type=add-available&homemaidId=${worker.id}`);
    },
    [router]
  );

  // Drag & Drop display order (require 6px drag distance so normal clicks in table/header are never intercepted)
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleMoveToRank = useCallback(
    async (id: number, targetRank: number) => {
      captureRowPositions();
      flashMovedWorker(id);

      let prevSnapshot: WorkerRow[] = [];
      setData((curr) => {
        prevSnapshot = curr;
        const tier1Indices: number[] = [];
        curr.forEach((row, idx) => {
          if (row.displayRank != null && !row.isReserved && row.isApproved) {
            tier1Indices.push(idx);
          }
        });
        const currentIdxInTier1 = tier1Indices.findIndex((i) => curr[i].id === id);
        if (currentIdxInTier1 >= 0 && tier1Indices.length > 0) {
          const firstRankOnPage = curr[tier1Indices[0]].displayRank ?? 1;
          const lastRankOnPage = curr[tier1Indices[tier1Indices.length - 1]].displayRank ?? firstRankOnPage;
          if (targetRank >= firstRankOnPage && targetRank <= lastRankOnPage) {
            const targetIdxInTier1 = targetRank - firstRankOnPage;
            const tier1Rows = tier1Indices.map((i) => curr[i]);
            const movedTier1 = arrayMove(tier1Rows, currentIdxInTier1, targetIdxInTier1).map((row, offset) => ({
              ...row,
              displayRank: firstRankOnPage + offset,
            }));
            const nextData = [...curr];
            tier1Indices.forEach((origIdx, k) => {
              nextData[origIdx] = movedTier1[k];
            });
            requestAnimationFrame(() => {
              tbodyRef.current
                ?.querySelector(`tr[data-worker-id="${id}"]`)
                ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            });
            return nextData;
          }
        }
        return curr;
      });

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
        fetchData(currentPage, undefined, true);
      } catch (err: any) {
        if (prevSnapshot.length > 0) setData(prevSnapshot);
        showToast(err?.message || 'فشل تحديث الترتيب', 'error');
      }
    },
    [captureRowPositions, flashMovedWorker, genderMode, contractType, showToast, fetchData, currentPage]
  );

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
  const toggleSelectOne = useCallback((id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }, []);

  const handleNavigateProfile = useCallback(
    (id: number) => {
      router.push(`/admin/homemaidinfo?id=${id}`);
    },
    [router]
  );

  const handleNavigateOrder = useCallback(
    (orderId: number) => {
      router.push(`/admin/track_order/${orderId}`);
    },
    [router]
  );

  const handleDeleteSingle = useCallback((id: number) => {
    setConfirmDeleteIds([id]);
  }, []);

  const handleQuickToggleApprove = useCallback(
    async (item: WorkerRow) => {
      const nextApproved = !item.isApproved;
      setTogglingApproveId(item.id);
      try {
        const token = localStorage.getItem('token');
        const res = await fetch('/api/homemaid/bulk-action', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            action: nextApproved ? 'approve' : 'unapprove',
            ids: [item.id],
          }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.message || 'فشل تحديث حالة الاعتماد');
        flashMovedWorker(item.id);
        showToast(
          nextApproved
            ? `تم اعتماد ${item.Name || 'السجل'} ونقله تلقائياً إلى ${isMaleMode ? 'المتوفر للحجز' : 'المتوفرة للحجز'}`
            : `تم إلغاء اعتماد ${item.Name || 'السجل'}`
        );
        await fetchData(currentPage, undefined, true);
      } catch (err: any) {
        showToast(err?.message || 'حدث خطأ أثناء تحديث الاعتماد', 'error');
      } finally {
        setTogglingApproveId(null);
      }
    },
    [flashMovedWorker, showToast, fetchData, currentPage]
  );

  const runBulkAction = async (
    action: 'approve' | 'unapprove' | 'delete' | 'bulk_update' | 'push_to_top',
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
        body: JSON.stringify({
          action,
          ids,
          ...(action === 'push_to_top' ? { genderMode, contractType } : {}),
          ...(extra || {}),
        }),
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

  // Preload ExcelJS silently after initial render so Excel exports are instant on the very first click
  useEffect(() => {
    const timer = setTimeout(() => {
      import('exceljs').catch(() => {});
    }, 1500);
    return () => clearTimeout(timer);
  }, []);

  const exportRowsToExcel = async (rows: WorkerRow[], fileName: string) => {
    if (!rows || rows.length === 0) {
      showToast('لا توجد سجلات محددة للتصدير', 'error');
      return;
    }
    try {
      const ExcelJSMod: any = await import('exceljs');
      const WorkbookCtor =
        ExcelJSMod?.Workbook ||
        ExcelJSMod?.default?.Workbook ||
        ExcelJSMod?.default?.default?.Workbook;
      if (!WorkbookCtor) {
        throw new Error('تعذر تحميل مكتبة ExcelJS');
      }
      const workbook = new WorkbookCtor();
      const ws = workbook.addWorksheet(pageTitle);
      ws.views = [{ rightToLeft: true }];
      const baseCols: Array<{ header: string; key: string; width: number }> = [
        { header: 'الرقم', key: 'id', width: 10 },
        { header: 'الاسم', key: 'name', width: 24 },
        { header: 'الجنس', key: 'gender', width: 10 },
        { header: 'الجنسية', key: 'country', width: 18 },
        { header: 'الديانة', key: 'religion', width: 14 },
        { header: 'الراتب', key: 'salary', width: 12 },
        { header: 'المكتب الخارجي', key: 'office', width: 26 },
        { header: 'رقم الجواز', key: 'passport', width: 16 },
        { header: 'بداية الجواز', key: 'pStart', width: 14 },
        { header: 'نهاية الجواز', key: 'pEnd', width: 14 },
        { header: 'رقم الجوال', key: 'phone', width: 16 },
        { header: 'الحالة الاجتماعية', key: 'marital', width: 16 },
        { header: 'العمر', key: 'age', width: 12 },
        { header: 'حالة الحجز', key: 'reserved', width: 14 },
        ...(statusTab === 'reserved'
          ? [
              { header: 'رقم العقد', key: 'contractNumber', width: 18 },
              { header: 'اسم العميل', key: 'clientName', width: 24 },
              { header: 'نوع التعاقد', key: 'contractCategory', width: 16 },
              { header: 'مرحلة الطلب', key: 'orderStage', width: 24 },
            ]
          : [{ header: 'الاعتماد', key: 'approved', width: 16 }]),
      ];
      ws.columns = baseCols;
      rows.forEach((r) => {
        ws.addRow({
          id: r.id,
          name: r.Name,
          gender: isMaleMode ? 'ذكر' : 'أنثى',
          country: r.office?.Country || '—',
          religion: r.Religion ? cleanArabicLabel(r.Religion) : '—',
          salary: r.Salary ? formatCleanSalary(r.Salary) : '—',
          office: r.office?.office || '—',
          passport: r.Passportnumber || '—',
          pStart: formatYmd(r.PassportStart),
          pEnd: formatYmd(r.PassportEnd),
          phone: r.phone || '—',
          marital: formatMaritalStatus(r.maritalstatus),
          age: calculateAge(r.dateofbirth),
          reserved: r.isReserved ? (isMaleMode ? 'محجوز' : 'محجوزة') : (isMaleMode ? 'متوفر للحجز' : 'متوفرة للحجز'),
          ...(statusTab === 'reserved'
            ? {
                contractNumber: r.activeOrder?.contractNumber || (r.activeOrder ? `#${r.activeOrder.id}` : '—'),
                clientName: r.activeOrder?.clientName || '—',
                contractCategory: getOrderContractCategoryLabel(r.activeOrder?.workerFeeCategory),
                orderStage: r.activeOrder?.stageLabel || '—',
              }
            : {
                approved: r.isApproved ? 'معتمد' : 'بانتظار الاعتماد',
              }),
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
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      showToast(`تم تصدير ${rows.length} سجل إلى Excel`);
    } catch (err) {
      console.error('Excel export error:', err);
      showToast('فشل تصدير Excel', 'error');
    }
  };

  const buildExportParams = () => {
    const params = new URLSearchParams({
      page: '1',
      perPage: 'all',
      contractType,
      genderMode,
      sortBy,
      sortOrder,
    });
    if (debouncedSearch) params.set('Name', debouncedSearch);
    if (countryFilter) params.set('Country', countryFilter);
    if (religionFilter) params.set('religionFilter', religionFilter);
    if (officeFilter.trim()) params.set('office', officeFilter.trim());
    if (professionFilter) params.set('professionId', professionFilter);
    if (passportReviewFilter) params.set('passportFilter', 'needs_review');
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
      if (contractCategoryFilter) params.set('contractCategory', contractCategoryFilter);
      if (orderStageFilter) params.set('orderStage', orderStageFilter);
    }
    return params;
  };

  const handleExportAllExcel = async () => {
    if (exportingExcel) return;
    setExportingExcel(true);
    try {
      const params = buildExportParams();
      const res = await fetch(`/api/homemaidprisma?${params.toString()}`);
      const json = await res.json();
      await exportRowsToExcel(
        json.data || [],
        `${isMaleMode ? 'male' : 'female'}_${contractType}_workers.xlsx`
      );
    } catch {
      showToast('فشل تصدير البيانات', 'error');
    } finally {
      setExportingExcel(false);
    }
  };

  const handleExportPDF = async () => {
    if (exportingPdf) return;
    setExportingPdf(true);
    try {
      const params = buildExportParams();
      const res = await fetch(`/api/homemaidprisma?${params.toString()}`);
      const json = await res.json();
      const rows: WorkerRow[] = json.data || [];

      const { default: jsPDF } = await import('jspdf');
      await import('jspdf-autotable');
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
      const titleText = `${pageTitle} — ${contractType === 'recruitment' ? 'الاستقدام' : 'التأجير'}${statusTab === 'reserved' ? ' (المحجوزات)' : ''}`;
      doc.text(titleText, doc.internal.pageSize.width - 14, 18, { align: 'right' });

      const headers = (
        statusTab === 'reserved'
          ? [
              'الرقم',
              'الاسم',
              'الجنسية',
              'المكتب',
              'رقم الجواز',
              'رقم العقد',
              'اسم العميل',
              'نوع التعاقد',
              'مرحلة الطلب',
            ]
          : [
              'الرقم',
              'الاسم',
              'الجنسية',
              'المكتب',
              'رقم الجواز',
              'نهاية الجواز',
              'العمر',
              'الحالة',
              'الاعتماد',
            ]
      ).reverse();

      const body = rows.map((r) =>
        (statusTab === 'reserved'
          ? [
              String(r.id),
              r.Name || '—',
              r.office?.Country || '—',
              r.office?.office || '—',
              r.Passportnumber || '—',
              r.activeOrder?.contractNumber || (r.activeOrder ? `#${r.activeOrder.id}` : '—'),
              r.activeOrder?.clientName || '—',
              getOrderContractCategoryLabel(r.activeOrder?.workerFeeCategory),
              r.activeOrder?.stageLabel || '—',
            ]
          : [
              String(r.id),
              r.Name || '—',
              r.office?.Country || '—',
              r.office?.office || '—',
              r.Passportnumber || '—',
              formatYmd(r.PassportEnd),
              calculateAge(r.dateofbirth),
              r.isReserved ? (isMaleMode ? 'محجوز' : 'محجوزة') : (isMaleMode ? 'متوفر للحجز' : 'متوفرة للحجز'),
              r.isApproved ? 'معتمد' : 'بانتظار الاعتماد',
            ]
        ).reverse()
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
    } finally {
      setExportingPdf(false);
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
                      if (t.id === 'reserved') {
                        setPassportReviewFilter(false);
                      } else {
                        setContractCategoryFilter('');
                        setOrderStageFilter('');
                      }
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
                disabled={exportingExcel}
                onClick={handleExportAllExcel}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800 disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                {exportingExcel ? (
                  <span className="w-3.5 h-3.5 rounded-full border-2 border-white border-t-transparent animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                <span>Excel</span>
              </button>
              <button
                type="button"
                disabled={exportingPdf}
                onClick={handleExportPDF}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-[#1A4D4F] text-white text-xs font-bold hover:bg-[#164044] disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                {exportingPdf ? (
                  <span className="w-3.5 h-3.5 rounded-full border-2 border-white border-t-transparent animate-spin" />
                ) : (
                  <FileText className="w-4 h-4" />
                )}
                <span>PDF</span>
              </button>
            </div>
          </div>
        </div>

        {/* Filters & Controls Toolbar */}
        <div className="bg-white rounded-2xl border border-gray-200 shadow-xs">
          <div className="p-4 border-b border-gray-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              {/* Search (isolated component so typing never re-renders the table) */}
              <WorkerSearchInput
                resetKey={searchResetKey}
                isFetching={isFetching}
                placeholder={
                  statusTab === 'reserved'
                    ? 'بحث بالاسم، الجواز، رقم العقد، رقم الطلب، أو اسم العميل...'
                    : 'بحث بالاسم أو رقم الجواز أو الرقم...'
                }
                onDebouncedChange={handleDebouncedSearchChange}
              />

              {/* Active Filter Chips */}
              {countryFilter && (
                <span className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-teal-50 border border-teal-200 text-xs font-bold text-[#1A4D4F]">
                  {getCountryFlagUrl(countryFilter) && (
                    <img
                      src={getCountryFlagUrl(countryFilter) || ''}
                      alt={countryFilter}
                      className="w-4 h-3 object-cover rounded-[2px]"
                    />
                  )}
                  <span>{countryFilter}</span>
                  <button
                    type="button"
                    onClick={() => setCountryFilter('')}
                    className="text-teal-700 hover:text-red-600 cursor-pointer"
                    title="إزالة فلتر الجنسية"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              )}

              {officeFilter && (
                <span className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-teal-50 border border-teal-200 text-xs font-bold text-[#1A4D4F]">
                  <Building className="w-3.5 h-3.5 text-teal-700" />
                  <span className="max-w-[160px] truncate">{officeFilter}</span>
                  <button
                    type="button"
                    onClick={() => setOfficeFilter('')}
                    className="text-teal-700 hover:text-red-600 cursor-pointer"
                    title="إزالة فلتر المكتب"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              )}

              {religionFilter && (
                <span className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-teal-50 border border-teal-200 text-xs font-bold text-[#1A4D4F]">
                  <span>
                    {religionFilter === 'muslim'
                      ? isMaleMode ? 'مسلم' : 'مسلمة'
                      : isMaleMode ? 'غير مسلم' : 'غير مسلمة'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setReligionFilter('')}
                    className="text-teal-700 hover:text-red-600 cursor-pointer"
                    title="إزالة فلتر الديانة"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              )}

              {professionFilter && (
                <span className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-teal-50 border border-teal-200 text-xs font-bold text-[#1A4D4F]">
                  <span>
                    {professionsList.find((p) => String(p.id) === professionFilter)?.name || 'مهنة محددة'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setProfessionFilter('')}
                    className="text-teal-700 hover:text-red-600 cursor-pointer"
                    title="إزالة فلتر المهنة"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              )}

              {passportReviewFilter && (
                <span className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-amber-50 border border-amber-300 text-xs font-bold text-amber-900">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                  <span>جوازات تحتاج مراجعة</span>
                  <button
                    type="button"
                    onClick={() => {
                      setPassportReviewFilter(false);
                      setCurrentPage(1);
                    }}
                    className="text-amber-700 hover:text-red-600 cursor-pointer"
                    title="إزالة فلتر الجوازات"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              )}

              {statusTab === 'reserved' && contractCategoryFilter && (
                <span className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-teal-50 border border-teal-200 text-xs font-bold text-[#1A4D4F]">
                  <span>{getOrderContractCategoryLabel(contractCategoryFilter)}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setContractCategoryFilter('');
                      setCurrentPage(1);
                    }}
                    className="text-teal-700 hover:text-red-600 cursor-pointer"
                    title="إزالة فلتر نوع التعاقد"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              )}

              {statusTab === 'reserved' && orderStageFilter && (
                <span className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-teal-50 border border-teal-200 text-xs font-bold text-[#1A4D4F]">
                  <span>
                    {ORDER_STAGE_FILTER_OPTIONS.find((o) => o.value === orderStageFilter)?.label || orderStageFilter}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setOrderStageFilter('');
                      setCurrentPage(1);
                    }}
                    className="text-teal-700 hover:text-red-600 cursor-pointer"
                    title="إزالة فلتر مرحلة الطلب"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              )}

              {/* Reset */}
              {(debouncedSearch || countryFilter || religionFilter || officeFilter || professionFilter || passportReviewFilter || contractCategoryFilter || orderStageFilter || sortBy !== 'displayOrder' || statusTab !== 'all') && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-gray-300 text-xs font-bold text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>إعادة ضبط</span>
                </button>
              )}
            </div>

            {/* Right-side Bulk Actions, Columns, View & Add Controls */}
            <div className="flex flex-wrap items-center gap-2.5">
              {/* Unified Bulk Actions Dropdown (Always Visible) */}
              <div className={`relative ${bulkMenuOpen ? 'z-50' : ''}`} ref={bulkMenuRef}>
                <button
                  type="button"
                  onClick={() => setBulkMenuOpen((p) => !p)}
                  className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
                    selectedIds.length > 0
                      ? 'border-[#1A4D4F] bg-[#1A4D4F]/10 text-[#1A4D4F] hover:bg-[#1A4D4F]/15'
                      : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
                  }`}
                >
                  <span>إجراءات جماعية</span>
                  {selectedIds.length > 0 && (
                    <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-[#1A4D4F] text-white text-[11px] font-bold tabular-nums">
                      {selectedIds.length}
                    </span>
                  )}
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform ${bulkMenuOpen ? 'rotate-180' : ''}`}
                  />
                </button>

                {bulkMenuOpen && (
                  <div
                    onMouseDown={(e) => e.stopPropagation()}
                    onPointerDown={(e) => e.stopPropagation()}
                    className="absolute left-0 mt-1.5 w-64 bg-white border border-gray-200 rounded-xl shadow-xl z-50 overflow-hidden text-right"
                  >
                    {/* Header */}
                    <div className="px-3.5 py-2.5 bg-gray-50/90 border-b border-gray-100 flex items-center justify-between gap-2">
                      {selectedIds.length > 0 ? (
                        <>
                          <span className="text-xs font-bold text-[#1A4D4F]">
                            المحدد: {selectedIds.length} سجل
                          </span>
                          <button
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setSelectedIds([]);
                              setBulkMenuOpen(false);
                            }}
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setSelectedIds([]);
                              setBulkMenuOpen(false);
                            }}
                            className="px-2 py-1 rounded-md text-[11px] font-bold text-gray-600 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                          >
                            إلغاء التحديد
                          </button>
                        </>
                      ) : (
                        <span className="text-[11px] font-medium text-gray-500">
                          حدد سجلاً أو أكثر من الجدول لتفعيل الإجراءات
                        </span>
                      )}
                    </div>

                    {/* Group 1: Approval */}
                    <div className="py-1.5">
                      <div className="px-3.5 py-1 text-[10px] font-bold text-gray-400">
                        حالة الاعتماد
                      </div>
                      <button
                        type="button"
                        disabled={selectedIds.length === 0 || bulkProcessing}
                        onClick={() => {
                          setBulkMenuOpen(false);
                          runBulkAction('approve', selectedIds);
                        }}
                        className="w-full px-3.5 py-2 flex items-center gap-2.5 text-xs font-semibold text-gray-700 hover:bg-teal-50/70 hover:text-[#1A4D4F] disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent transition-colors cursor-pointer"
                      >
                        <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0" />
                        <div className="text-right">
                          <div>اعتماد المحدد</div>
                          <div className="text-[10px] font-normal text-gray-400">
                            إتاحة الحجز وترتيب تلقائي
                          </div>
                        </div>
                      </button>
                      <button
                        type="button"
                        disabled={selectedIds.length === 0 || bulkProcessing}
                        onClick={() => {
                          setBulkMenuOpen(false);
                          runBulkAction('unapprove', selectedIds);
                        }}
                        className="w-full px-3.5 py-2 flex items-center gap-2.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent transition-colors cursor-pointer"
                      >
                        <XCircle className="w-4 h-4 text-gray-500 shrink-0" />
                        <div className="text-right">
                          <div>إلغاء الاعتماد</div>
                          <div className="text-[10px] font-normal text-gray-400">
                            نقل إلى بانتظار الاعتماد
                          </div>
                        </div>
                      </button>
                    </div>

                    {/* Group 2: Edit & Export */}
                    <div className="py-1.5 border-t border-gray-100">
                      <div className="px-3.5 py-1 text-[10px] font-bold text-gray-400">
                        التعديل والبيانات
                      </div>
                      <button
                        type="button"
                        disabled={selectedIds.length === 0 || bulkProcessing}
                        onClick={() => {
                          setBulkMenuOpen(false);
                          runBulkAction('push_to_top', selectedIds);
                        }}
                        className="w-full px-3.5 py-2 flex items-center gap-2.5 text-xs font-semibold text-gray-700 hover:bg-teal-50/70 hover:text-[#1A4D4F] disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent transition-colors cursor-pointer"
                      >
                        <ChevronsUp className="w-4 h-4 text-[#1A4D4F] shrink-0" />
                        <div className="text-right">
                          <div>رفع المحدد للمقدمة (#1)</div>
                          <div className="text-[10px] font-normal text-gray-400">
                            {isMaleMode ? 'للمتوفرين للحجز فقط' : 'للمتوفرات للحجز فقط'}
                          </div>
                        </div>
                      </button>
                      <button
                        type="button"
                        disabled={selectedIds.length === 0 || bulkProcessing}
                        onClick={() => {
                          setBulkMenuOpen(false);
                          setBulkEditField('gender');
                          setBulkEditValue(genderMode);
                          setShowBulkEditModal(true);
                        }}
                        className="w-full px-3.5 py-2 flex items-center gap-2.5 text-xs font-semibold text-gray-700 hover:bg-teal-50/70 hover:text-[#1A4D4F] disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent transition-colors cursor-pointer"
                      >
                        <Edit3 className="w-4 h-4 text-[#1A4D4F] shrink-0" />
                        <div className="text-right">
                          <div>تعديل حقل موحد...</div>
                          <div className="text-[10px] font-normal text-gray-400">
                            الجنس، الديانة، الراتب، المهنة، المكتب
                          </div>
                        </div>
                      </button>
                      <button
                        type="button"
                        disabled={selectedIds.length === 0 || bulkProcessing}
                        onClick={async (e) => {
                          e.stopPropagation();
                          const selectedRows = data.filter((r) => selectedIdSet.has(r.id));
                          setBulkMenuOpen(false);
                          await exportRowsToExcel(selectedRows, `selected_${genderMode}_${contractType}.xlsx`);
                        }}
                        className="w-full px-3.5 py-2 flex items-center gap-2.5 text-xs font-semibold text-gray-700 hover:bg-emerald-50/70 hover:text-emerald-800 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent transition-colors cursor-pointer"
                      >
                        <Download className="w-4 h-4 text-emerald-700 shrink-0" />
                        <span>تصدير المحدد (Excel)</span>
                      </button>
                    </div>

                    {/* Group 3: Danger Zone */}
                    {hasDeletePermission && (
                      <div className="py-1.5 border-t border-gray-100">
                        <button
                          type="button"
                          disabled={selectedIds.length === 0 || bulkProcessing}
                          onClick={() => {
                            setBulkMenuOpen(false);
                            setConfirmDeleteIds(selectedIds);
                          }}
                          className="w-full px-3.5 py-2 flex items-center gap-2.5 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4 shrink-0" />
                          <span>حذف المحدد</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Sort Dropdown */}
              <div className={`relative ${sortMenuOpen ? 'z-40' : ''}`} ref={sortMenuRef}>
                <button
                  type="button"
                  onClick={() => setSortMenuOpen((p) => !p)}
                  className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
                    sortBy !== 'displayOrder'
                      ? 'border-[#1A4D4F] bg-[#1A4D4F]/10 text-[#1A4D4F]'
                      : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
                  }`}
                >
                  <svg
                    className="w-3.5 h-3.5 shrink-0"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="m7 15 5 5 5-5" />
                    <path d="m7 9 5-5 5 5" />
                  </svg>
                  <span>
                    {sortBy === 'displayOrder'
                      ? 'الفرز'
                      : sortBy === 'id'
                        ? sortOrder === 'desc'
                          ? 'الأحدث إضافة'
                          : 'الأقدم إضافة'
                        : sortBy === 'dateofbirth'
                          ? sortOrder === 'desc'
                            ? 'الأصغر سناً'
                            : 'الأكبر سناً'
                          : sortOrder === 'desc'
                            ? 'الأعلى راتباً'
                            : 'الأقل راتباً'}
                  </span>
                </button>
                {sortMenuOpen && (
                  <div
                    onMouseDown={(e) => e.stopPropagation()}
                    className="absolute left-0 mt-1.5 w-48 bg-white border border-gray-200 rounded-xl shadow-xl py-1 z-40 text-right"
                  >
                    {[
                      { by: 'displayOrder' as const, order: 'desc' as const, label: 'ترتيب العرض (الافتراضي)' },
                      { by: 'id' as const, order: 'desc' as const, label: 'الأحدث إضافة' },
                      { by: 'id' as const, order: 'asc' as const, label: 'الأقدم إضافة' },
                      { by: 'dateofbirth' as const, order: 'desc' as const, label: 'الأصغر سناً' },
                      { by: 'dateofbirth' as const, order: 'asc' as const, label: 'الأكبر سناً' },
                      { by: 'Salary' as const, order: 'desc' as const, label: 'الأعلى راتباً' },
                      { by: 'Salary' as const, order: 'asc' as const, label: 'الأقل راتباً' },
                    ].map((opt) => {
                      const active = sortBy === opt.by && sortOrder === opt.order;
                      return (
                        <button
                          key={`${opt.by}-${opt.order}`}
                          type="button"
                          onClick={() => {
                            setSortBy(opt.by);
                            setSortOrder(opt.order);
                            setCurrentPage(1);
                            setSortMenuOpen(false);
                          }}
                          className={`w-full px-3 py-2 text-xs flex items-center justify-between hover:bg-teal-50/70 transition-colors cursor-pointer ${
                            active ? 'bg-teal-50 text-[#1A4D4F] font-bold' : 'text-gray-700'
                          }`}
                        >
                          <span>{opt.label}</span>
                          {active && <CheckCircle2 className="w-3.5 h-3.5 text-[#1A4D4F]" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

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

              {/* Split Add Worker Button: Default = AI (/admin/pdf-processor), Dropdown = Manual Form */}
              <div className={`relative inline-flex ${addMenuOpen ? 'z-40' : ''}`} ref={addMenuRef}>
                <button
                  type="button"
                  onClick={() => router.push(`/admin/pdf-processor?gender=${genderMode}&contractType=${contractType}`)}
                  title="الإضافة التلقائية بالذكاء الاصطناعي (AI)"
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-r-lg bg-[#1A4D4F] text-white text-xs font-bold hover:bg-[#164044] transition-colors shadow-xs cursor-pointer"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>{addButtonLabel}</span>
                  <span className="px-1.5 py-0.5 rounded bg-white/15 text-[10px] font-bold tracking-wide">
                    AI
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setAddMenuOpen((p) => !p)}
                  title="خيارات الإضافة (بالذكاء الاصطناعي أو يدوياً)"
                  className="inline-flex items-center justify-center h-9 px-2 rounded-l-lg bg-[#1A4D4F] text-white border-r border-white/20 hover:bg-[#164044] transition-colors shadow-xs cursor-pointer"
                >
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform ${addMenuOpen ? 'rotate-180' : ''}`}
                  />
                </button>

                {addMenuOpen && (
                  <div
                    onMouseDown={(e) => e.stopPropagation()}
                    onPointerDown={(e) => e.stopPropagation()}
                    className="absolute left-0 top-full mt-1.5 w-60 bg-white border border-gray-200 rounded-xl shadow-xl py-1.5 z-50 text-right overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setAddMenuOpen(false);
                        router.push(`/admin/pdf-processor?gender=${genderMode}&contractType=${contractType}`);
                      }}
                      className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-xs font-bold text-[#1A4D4F] hover:bg-teal-50/70 transition-colors cursor-pointer"
                    >
                      <span className="w-6 h-6 rounded-md bg-[#1A4D4F]/10 text-[#1A4D4F] flex items-center justify-center text-[10px] font-extrabold shrink-0">
                        AI
                      </span>
                      <div className="text-right">
                        <div>إضافة بالذكاء الاصطناعي</div>
                        <div className="text-[10px] font-normal text-gray-400">
                          رفع ملف PDF واستخراج البيانات تلقائياً
                        </div>
                      </div>
                    </button>
                    <div className="border-t border-gray-100 my-0.5" />
                    <button
                      type="button"
                      onClick={() => {
                        setAddMenuOpen(false);
                        router.push(addButtonHref);
                      }}
                      className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 transition-colors cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4 text-gray-500 shrink-0 mx-1" />
                      <div className="text-right">
                        <div>إضافة يدوياً</div>
                        <div className="text-[10px] font-normal text-gray-400">
                          فتح نموذج الإدخال خطوة بخطوة
                        </div>
                      </div>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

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
            <div className="overflow-x-auto min-h-[320px]">
              <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="bg-[#1A4D4F] text-white text-sm">
                      <th className="px-2.5 py-3.5 text-center w-10">
                        <input
                          type="checkbox"
                          checked={allVisibleSelected}
                          onChange={toggleSelectAll}
                          className="w-4 h-4 rounded border-white/40 cursor-pointer"
                        />
                      </th>
                      {visibleColumns.includes('id') && (
                        <th className="px-2.5 py-3.5 text-right font-semibold whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              if (sortBy !== 'id') {
                                setSortBy('id');
                                setSortOrder('desc');
                              } else if (sortOrder === 'desc') {
                                setSortOrder('asc');
                              } else {
                                setSortBy('displayOrder');
                                setSortOrder('desc');
                              }
                              setCurrentPage(1);
                            }}
                            title="فرز حسب الرقم (الأحدث / الأقدم)"
                            className="inline-flex items-center gap-1 hover:text-emerald-200 transition-colors cursor-pointer"
                          >
                            <span>الرقم</span>
                            {sortBy === 'id' ? (
                              sortOrder === 'desc' ? (
                                <ArrowDown className="w-3.5 h-3.5 text-emerald-300" />
                              ) : (
                                <ArrowUp className="w-3.5 h-3.5 text-emerald-300" />
                              )
                            ) : (
                              <svg
                                className="w-3 h-3 text-white/60 shrink-0"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth={2}
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <path d="m7 15 5 5 5-5" />
                                <path d="m7 9 5-5 5 5" />
                              </svg>
                            )}
                          </button>
                        </th>
                      )}
                      {visibleColumns.includes('worker') && (
                        <th className="px-2.5 py-3.5 text-right font-semibold whitespace-nowrap">
                          <CountryReligionFilterPopover
                            isMaleMode={isMaleMode}
                            uniqueCountries={uniqueCountries}
                            countryFilter={countryFilter}
                            religionFilter={religionFilter}
                            onChangeCountry={handleChangeCountryFilter}
                            onChangeReligion={handleChangeReligionFilter}
                          />
                        </th>
                      )}
                      {visibleColumns.includes('passport') && (
                        <th className="px-2.5 py-3.5 text-right font-semibold whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <span>الجواز والتواصل</span>
                            {statusTab !== 'reserved' &&
                              ((statusCounts.passportReview || 0) > 0 || passportReviewFilter) && (
                                <button
                                  type="button"
                                  onPointerDown={(e) => e.stopPropagation()}
                                  onMouseDown={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setPassportReviewFilter((prev) => !prev);
                                    setCurrentPage(1);
                                  }}
                                  title="تصفية الجوازات المنتهية أو التي تنتهي خلال أقل من 6 أشهر (شرط مساند)"
                                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                                    passportReviewFilter
                                      ? 'bg-emerald-500 text-white shadow-xs'
                                      : 'bg-amber-400/20 text-amber-200 hover:bg-amber-400/35 hover:text-white border border-amber-300/30'
                                  }`}
                                >
                                  <AlertTriangle className="w-3 h-3 shrink-0" />
                                  <span className="tabular-nums">{statusCounts.passportReview || 0}</span>
                                </button>
                              )}
                          </div>
                        </th>
                      )}
                      {visibleColumns.includes('office') && (
                        <th className="px-2.5 py-3.5 text-right font-semibold whitespace-nowrap">
                          <OfficeProfessionFilterPopover
                            officesList={officesList}
                            professionsList={professionsList}
                            officeFilter={officeFilter}
                            professionFilter={professionFilter}
                            onChangeOffice={handleChangeOfficeFilter}
                            onChangeProfession={handleChangeProfessionFilter}
                            onEnsureListsLoaded={ensureFilterListsLoaded}
                          />
                        </th>
                      )}
                      {visibleColumns.includes('status') && (
                        <th className="px-2.5 py-3.5 text-right font-semibold whitespace-nowrap">
                          {statusTab === 'reserved' ? (
                            <ContractCategoryFilterPopover
                              isMaleMode={isMaleMode}
                              value={contractCategoryFilter}
                              onChange={handleChangeContractCategoryFilter}
                            />
                          ) : (
                            'الحالة والاعتماد'
                          )}
                        </th>
                      )}
                      {visibleColumns.includes('displayOrder') && (
                        <th className={`px-2.5 py-3.5 font-semibold whitespace-nowrap ${statusTab === 'reserved' ? 'text-right' : 'text-center'}`}>
                          {statusTab === 'reserved' ? (
                            <OrderStageFilterPopover
                              value={orderStageFilter}
                              onChange={handleChangeOrderStageFilter}
                            />
                          ) : (
                            'ترتيب العرض'
                          )}
                        </th>
                      )}
                      {visibleColumns.includes('actions') && (
                        <th className="px-2.5 py-3.5 text-center font-semibold whitespace-nowrap">إجراءات</th>
                      )}
                    </tr>
                  </thead>
                  <tbody ref={tbodyRef}>
                    <SortableContext items={sortableIds} strategy={verticalListSortingStrategy}>
                      {data.map((item) => (
                        <SortableWorkerRow
                          key={item.id}
                          item={item}
                          rank={item.displayRank ?? null}
                          tier1Count={statusCounts.available}
                          isMaleMode={isMaleMode}
                          isReservedTab={statusTab === 'reserved'}
                          isSelected={selectedIdSet.has(item.id)}
                          isRecentlyMoved={recentlyMovedId === item.id}
                          isTogglingApprove={togglingApproveId === item.id}
                          onToggleSelect={toggleSelectOne}
                          visibleColumns={visibleColumns}
                          hasDeletePermission={hasDeletePermission}
                          onNavigateProfile={handleNavigateProfile}
                          onNavigateOrder={handleNavigateOrder}
                          onCopyText={handleCopyText}
                          onQuickView={openQuickView}
                          onMoveToRank={handleMoveToRank}
                          onQuickToggleApprove={handleQuickToggleApprove}
                          onDeleteSingle={handleDeleteSingle}
                        />
                      ))}
                    </SortableContext>
                  </tbody>
                </table>
              </DndContext>
            </div>
          ) : (
            /* Enriched Grid Cards View */
            <div className="p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {data.map((item) => {
                const isSelected = selectedIdSet.has(item.id);
                const expiry = getPassportExpiryInfo(item.PassportEnd);
                const isAvailForOrder = !item.isReserved && item.isApproved;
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
                        onClick={() => openQuickView(item)}
                        title="معاينة سريعة"
                        className="w-14 h-14 rounded-xl overflow-hidden border border-gray-200 bg-gray-100 shrink-0 cursor-pointer hover:ring-2 hover:ring-[#1A4D4F]/50 transition-all flex items-center justify-center font-bold text-gray-500"
                      >
                        {item.Picture ? (
                          <img src={item.Picture} alt={item.Name} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                        ) : (
                          <span>{(item.Name || '?').charAt(0).toUpperCase()}</span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            onClick={() => handleNavigateProfile(item.id)}
                            className="font-bold text-sm text-gray-900 truncate cursor-pointer hover:text-[#1A4D4F]"
                          >
                            {item.Name}
                          </span>
                          {renderGenderIndicator(item.gender)}
                        </div>
                        <p className="text-xs text-gray-500 mt-1 flex items-center gap-1.5 truncate">
                          {(() => {
                            const countryName = item.office?.Country || '';
                            const flagUrl = getCountryFlagUrl(countryName);
                            return flagUrl ? (
                              <img
                                src={flagUrl}
                                alt={countryName}
                                title={countryName}
                                className="w-5 h-3.5 object-cover rounded-xs shadow-xs inline-block border border-gray-200 shrink-0"
                                loading="lazy"
                              />
                            ) : (
                              <span>{countryName || '—'}</span>
                            );
                          })()}
                          <span>•</span>
                          <span>{calculateAge(item.dateofbirth)}</span>
                          {item.Religion && (
                            <>
                              <span>•</span>
                              <span className="truncate">{cleanArabicLabel(item.Religion)}</span>
                            </>
                          )}
                        </p>
                        <div className="mt-1.5 flex items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-[#1A4D4F] tabular-nums">
                            {item.Salary ? `${formatCleanSalary(item.Salary)} ر.س` : '—'}
                          </span>
                          <span
                            title={expiry.tooltip}
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              expiry.status === 'expired'
                                ? 'bg-red-50 text-red-700 border border-red-200'
                                : expiry.status === 'soon'
                                  ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                  : 'bg-gray-100 text-gray-600'
                            }`}
                          >
                            {expiry.status !== 'ok' && <AlertTriangle className="w-2.5 h-2.5" />}
                            <span>
                              {expiry.status === 'expired'
                                ? 'جواز منتهي'
                                : expiry.status === 'soon'
                                  ? 'أقل من 6 أشهر'
                                  : item.Passportnumber || 'جواز ساري'}
                            </span>
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Card Action Row */}
                    <div className="px-3.5 py-2 border-t border-gray-100 flex items-center gap-1.5">
                      {isAvailForOrder && (
                        <button
                          type="button"
                          onClick={() => handleDirectOrder(item)}
                          className="flex-1 h-7 rounded-lg bg-[#1A4D4F] text-white text-[11px] font-bold hover:bg-[#153e40] transition flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>إنشاء طلب</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const res = await fetch(`/api/hommeaidfind?id=${item.id}&lite=1`);
                            const full = res.ok ? await res.json() : item;
                            await downloadWorkerCvPdf(full);
                            showToast('تم تحميل السيرة الذاتية (PDF) بنجاح');
                          } catch {
                            showToast('تعذر تحميل السيرة الذاتية', 'error');
                          }
                        }}
                        className="h-7 px-2.5 rounded-lg border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        title="تحميل السيرة الذاتية PDF"
                      >
                        <Download className="w-3 h-3 text-[#1A4D4F]" />
                        <span>PDF</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openQuickView(item)}
                        className="h-7 px-2.5 rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 text-[11px] font-semibold cursor-pointer"
                      >
                        معاينة
                      </button>
                    </div>

                    <div className="px-4 py-2 bg-gray-50 border-t border-gray-100 flex items-center justify-between text-xs mt-auto">
                      <span
                        className="inline-flex items-center gap-1 font-bold"
                        style={{ color: item.isReserved ? '#C2410C' : '#047857' }}
                      >
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: item.isReserved ? '#F97316' : '#10B981' }}
                        />
                        {item.isReserved ? (isMaleMode ? 'محجوز' : 'محجوزة') : isMaleMode ? 'متوفر للحجز' : 'متوفرة للحجز'}
                      </span>
                      <button
                        type="button"
                        disabled={togglingApproveId === item.id}
                        onClick={() => handleQuickToggleApprove(item)}
                        title={item.isApproved ? 'اضغط لإلغاء الاعتماد' : 'اضغط للاعتماد السريع'}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                          item.isApproved
                            ? 'text-[#1A4D4F] hover:bg-amber-50 hover:text-amber-700'
                            : 'text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100'
                        }`}
                      >
                        {item.isApproved ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>معتمد</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>اعتماد سريع</span>
                          </>
                        )}
                      </button>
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
                        else if (nextField === 'Religion') setBulkEditValue(isMaleMode ? 'مسلم' : 'مسلمة');
                        else setBulkEditValue('');
                      }}
                      className="w-full appearance-none h-11 bg-white border border-gray-300 rounded-lg pr-3 pl-9 text-sm font-medium text-gray-800 focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F] cursor-pointer"
                    >
                      <option value="gender">الجنس (ذكر / أنثى)</option>
                      <option value="Religion">الديانة (مسلم / غير مسلم)</option>
                      <option value="Salary">الراتب الشهري</option>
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

                  {bulkEditField === 'Religion' && (
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => setBulkEditValue(isMaleMode ? 'مسلم' : 'مسلمة')}
                        className={`h-11 rounded-lg border-2 text-sm font-bold transition-all cursor-pointer ${
                          bulkEditValue === 'مسلم' || bulkEditValue === 'مسلمة'
                            ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                            : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                        }`}
                      >
                        {isMaleMode ? 'مسلم' : 'مسلمة'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setBulkEditValue(isMaleMode ? 'غير مسلم' : 'غير مسلمة')}
                        className={`h-11 rounded-lg border-2 text-sm font-bold transition-all cursor-pointer ${
                          bulkEditValue === 'غير مسلم' || bulkEditValue === 'غير مسلمة'
                            ? 'border-[#1A4D4F] bg-[#1A4D4F]/10 text-[#1A4D4F]'
                            : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                        }`}
                      >
                        {isMaleMode ? 'غير مسلم' : 'غير مسلمة'}
                      </button>
                    </div>
                  )}

                  {bulkEditField === 'Salary' && (
                    <div className="relative">
                      <input
                        type="text"
                        inputMode="numeric"
                        dir="ltr"
                        value={bulkEditValue}
                        onChange={(e) => setBulkEditValue(e.target.value.replace(/[^0-9.]/g, ''))}
                        placeholder="مثال: 1000"
                        className="w-full h-11 bg-white border border-gray-300 rounded-lg pl-14 pr-3 text-left font-mono text-sm font-bold text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F]"
                      />
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-gray-500 pointer-events-none">
                        ر.س
                      </span>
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

        {/* Quick View Side Drawer (rendered via Portal on document.body so it sits above Layout & scroll-to-top arrow) */}
        {quickViewRow && typeof document !== 'undefined' && createPortal((() => {
          const d = quickViewDetail;
          const extractPic = (p: any) =>
            p && typeof p === 'object' && 'url' in p ? p.url : typeof p === 'string' ? p : '';
          const portraitUrl = extractPic(d?.Picture) || quickViewRow.Picture || '';
          const fullPicUrl = extractPic(d?.FullPicture) || '';
          const currentApproved = d ? Boolean(d.isApproved) : quickViewRow.isApproved;
          const isAvailableForOrder = !quickViewRow.isReserved && currentApproved;

          const skills = [
            { label: 'الطبخ', val: d?.cookingLevel || d?.CookingLevel },
            { label: 'التنظيف', val: d?.cleaningLevel || d?.CleaningLevel },
            { label: 'الغسيل', val: d?.washingLevel || d?.WashingLevel },
            { label: 'الكوي', val: d?.ironingLevel || d?.IroningLevel },
            { label: 'رعاية الأطفال', val: d?.childcareLevel || d?.ChildcareLevel },
            { label: 'رعاية الرضع', val: d?.BabySitterLevel },
            { label: 'رعاية كبار السن', val: d?.elderlycareLevel || d?.ElderlycareLevel },
            { label: 'الخياطة', val: d?.sewingLevel || d?.SewingLevel },
          ].filter((s) => s.val && String(s.val).trim() !== '' && String(s.val) !== 'غير محدد');

          return (
            <div
              className="fixed inset-0 z-[99999] bg-black/40 backdrop-blur-[1px] flex justify-end"
              dir="rtl"
              onClick={() => {
                setCvMenuOpen(false);
                setQuickViewRow(null);
              }}
            >
              <div
                className="bg-white w-full max-w-lg h-full shadow-2xl flex flex-col overflow-hidden"
                onClick={(e) => e.stopPropagation()}
              >
                {/* Drawer Header */}
                <div className="px-5 py-4 bg-[#1A4D4F] text-white flex items-center justify-between gap-3 shrink-0">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-12 h-12 rounded-xl overflow-hidden border-2 border-white/25 bg-white/10 shrink-0 flex items-center justify-center font-bold">
                      {portraitUrl ? (
                        <img src={portraitUrl} alt={quickViewRow.Name} className="w-full h-full object-cover" />
                      ) : (
                        <span>{(quickViewRow.Name || '?').charAt(0).toUpperCase()}</span>
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-bold truncate">{quickViewRow.Name || 'غير متوفر'}</h3>
                        <span className="text-xs font-mono bg-white/15 px-1.5 py-0.5 rounded shrink-0">
                          #{quickViewRow.id}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 mt-1 text-xs text-teal-100">
                        <span>{quickViewRow.office?.Country || d?.Nationalitycopy || 'غير محدد'}</span>
                        <span>•</span>
                        <span>{quickViewRow.isReserved ? (isMaleMode ? 'محجوز' : 'محجوزة') : isMaleMode ? 'متوفر للحجز' : 'متوفرة للحجز'}</span>
                        <span>•</span>
                        <span>{currentApproved ? 'معتمد' : 'بانتظار الاعتماد'}</span>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setQuickViewRow(null)}
                    className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition cursor-pointer shrink-0"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Drawer Body */}
                <div className="flex-1 overflow-y-auto p-5 space-y-4">
                  {quickViewLoading ? (
                    <div className="py-16 flex flex-col items-center justify-center gap-2.5 text-gray-500">
                      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#1A4D4F]" />
                      <span className="text-xs font-medium">جاري تحميل التفاصيل...</span>
                    </div>
                  ) : (
                    <>
                      {/* Full Picture (if available) */}
                      {fullPicUrl && (
                        <div className="rounded-xl overflow-hidden border border-gray-200 bg-gray-50 flex justify-center max-h-64">
                          <img
                            src={fullPicUrl}
                            alt={quickViewRow.Name}
                            className="max-h-64 w-auto object-contain"
                          />
                        </div>
                      )}

                      {/* Key Specs Grid */}
                      <div className="grid grid-cols-2 gap-2.5 text-xs">
                        <div className="p-3 rounded-xl bg-gray-50 border border-gray-100">
                          <div className="text-gray-400 font-medium">الديانة</div>
                          <div className="font-bold text-gray-900 mt-0.5">{d?.Religion || 'غير محدد'}</div>
                        </div>
                        <div className="p-3 rounded-xl bg-gray-50 border border-gray-100">
                          <div className="text-gray-400 font-medium">الراتب الشهري</div>
                          <div className="font-bold text-[#1A4D4F] mt-0.5 tabular-nums">
                            {d?.Salary ? `${formatCleanSalary(d.Salary)} ر.س` : 'غير محدد'}
                          </div>
                        </div>
                        <div className="p-3 rounded-xl bg-gray-50 border border-gray-100">
                          <div className="text-gray-400 font-medium">العمر / الحالة</div>
                          <div className="font-bold text-gray-900 mt-0.5">
                            {calculateAge(d?.dateofbirth || quickViewRow.dateofbirth)} • {formatMaritalStatus(d?.maritalstatus || quickViewRow.maritalstatus)}
                          </div>
                        </div>
                        <div className="p-3 rounded-xl bg-gray-50 border border-gray-100">
                          <div className="text-gray-400 font-medium">المهنة</div>
                          <div className="font-bold text-gray-900 mt-0.5">
                            {d?.profession?.name || quickViewRow.profession?.name || 'غير محدد'}
                          </div>
                        </div>
                        <div className="p-3 rounded-xl bg-gray-50 border border-gray-100">
                          <div className="text-gray-400 font-medium">المكتب الخارجي</div>
                          <div className="font-bold text-gray-900 mt-0.5 truncate">
                            {d?.office?.office || quickViewRow.office?.office || 'غير محدد'}
                          </div>
                        </div>
                        <div className="p-3 rounded-xl bg-gray-50 border border-gray-100">
                          <div className="text-gray-400 font-medium">رقم الجواز</div>
                          <div className="font-bold text-gray-900 mt-0.5 font-mono" dir="ltr">
                            {d?.Passportnumber || quickViewRow.Passportnumber || 'غير محدد'}
                          </div>
                        </div>
                        <div className="p-3 rounded-xl bg-gray-50 border border-gray-100">
                          <div className="text-gray-400 font-medium">الخبرة</div>
                          <div className="font-bold text-gray-900 mt-0.5">
                            {d?.Experience || 'غير محدد'}{d?.ExperienceYears ? ` (${d.ExperienceYears})` : ''}
                          </div>
                        </div>
                        <div className="p-3 rounded-xl bg-gray-50 border border-gray-100">
                          <div className="text-gray-400 font-medium">اللغات</div>
                          <div className="font-bold text-gray-900 mt-0.5">
                            عربي: {d?.ArabicLanguageLeveL || '—'} | إنجليزي: {d?.EnglishLanguageLevel || '—'}
                          </div>
                        </div>
                      </div>

                      {/* Skills */}
                      {skills.length > 0 && (
                        <div>
                          <div className="text-xs font-bold text-gray-700 mb-2">المهارات</div>
                          <div className="flex flex-wrap gap-1.5">
                            {skills.map((s) => (
                              <span
                                key={s.label}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-50 border border-teal-100 text-[11px] font-semibold text-teal-900"
                              >
                                <span>{s.label}:</span>
                                <span className="text-teal-700">{cleanArabicLabel(s.val)}</span>
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* Drawer Footer Actions */}
                <div className="p-4 border-t border-gray-200 bg-gray-50/80 space-y-2 shrink-0">
                  <div className="grid grid-cols-2 gap-2">
                    {isAvailableForOrder && (
                      <button
                        type="button"
                        onClick={() => handleDirectOrder(quickViewRow)}
                        className="col-span-2 h-10 rounded-xl bg-[#1A4D4F] text-white text-xs font-bold hover:bg-[#153e40] transition flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        <span>إنشاء طلب مباشر {isMaleMode ? 'لهذا العامل' : 'لهذه العاملة'}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={togglingApproveId === quickViewRow.id}
                      onClick={async () => {
                        await handleQuickToggleApprove({
                          ...quickViewRow,
                          isApproved: currentApproved,
                        });
                        setQuickViewDetail((prev: any) =>
                          prev ? { ...prev, isApproved: !currentApproved } : prev
                        );
                        setQuickViewRow((prev) =>
                          prev ? { ...prev, isApproved: !currentApproved } : prev
                        );
                      }}
                      className={`h-9 rounded-xl border text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                        currentApproved
                          ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                          : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                      }`}
                    >
                      {currentApproved ? <XCircle className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                      <span>{currentApproved ? 'إلغاء الاعتماد' : 'اعتماد سريع'}</span>
                    </button>

                    <div className="relative flex">
                      <button
                        type="button"
                        disabled={downloadingCv || quickViewLoading}
                        onClick={async () => {
                          setCvMenuOpen(false);
                          setDownloadingCv(true);
                          try {
                            const targetWorker = quickViewDetail || quickViewRow;
                            await downloadWorkerCvPdf(targetWorker);
                            showToast('تم تحميل السيرة الذاتية (PDF) بنجاح');
                          } catch (err) {
                            console.error('CV PDF download error:', err);
                            showToast('تعذر تحميل ملف السيرة الذاتية', 'error');
                          } finally {
                            setDownloadingCv(false);
                          }
                        }}
                        className="flex-1 h-9 rounded-r-xl border border-gray-300 bg-white text-gray-800 text-xs font-bold hover:bg-gray-100 transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {downloadingCv ? (
                          <>
                            <span className="block w-3.5 h-3.5 rounded-full border-2 border-[#1A4D4F] border-t-transparent animate-spin" />
                            <span>جاري التجهيز...</span>
                          </>
                        ) : (
                          <>
                            <Download className="w-3.5 h-3.5 text-[#1A4D4F]" />
                            <span>السيرة الذاتية (PDF)</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={downloadingCv || quickViewLoading}
                        onClick={() => setCvMenuOpen((p) => !p)}
                        title="خيارات السيرة الذاتية (تحميل أو طباعة)"
                        className="h-9 px-2 rounded-l-xl border border-r-0 border-gray-300 bg-gray-50 text-gray-700 hover:bg-gray-100 transition flex items-center justify-center cursor-pointer disabled:opacity-50"
                      >
                        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${cvMenuOpen ? 'rotate-180' : ''}`} />
                      </button>

                      {cvMenuOpen && (
                        <div className="absolute left-0 bottom-full mb-1.5 w-48 bg-white border border-gray-200 rounded-xl shadow-xl z-50 overflow-hidden py-1 text-right">
                          <button
                            type="button"
                            onClick={async () => {
                              setCvMenuOpen(false);
                              setDownloadingCv(true);
                              try {
                                const targetWorker = quickViewDetail || quickViewRow;
                                await downloadWorkerCvPdf(targetWorker);
                                showToast('تم تحميل السيرة الذاتية (PDF) بنجاح');
                              } catch (err) {
                                console.error('CV PDF download error:', err);
                                showToast('تعذر تحميل ملف السيرة الذاتية', 'error');
                              } finally {
                                setDownloadingCv(false);
                              }
                            }}
                            className="w-full px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-teal-50 hover:text-[#1A4D4F] flex items-center gap-2 cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5 text-[#1A4D4F]" />
                            <span>تحميل مباشر (PDF)</span>
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              setCvMenuOpen(false);
                              setDownloadingCv(true);
                              try {
                                const targetWorker = quickViewDetail || quickViewRow;
                                await printWorkerCvPdf(targetWorker);
                              } catch (err) {
                                console.error('CV print error:', err);
                                showToast('تعذر فتح نافذة الطباعة', 'error');
                              } finally {
                                setDownloadingCv(false);
                              }
                            }}
                            className="w-full px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-teal-50 hover:text-[#1A4D4F] flex items-center gap-2 cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5 text-[#1A4D4F]" />
                            <span>طباعة / معاينة</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => router.push(`/admin/homemaidinfo?id=${quickViewRow.id}`)}
                    className="w-full h-9 rounded-xl border border-gray-200 bg-white text-gray-600 text-xs font-semibold hover:text-[#1A4D4F] hover:border-[#1A4D4F]/40 transition cursor-pointer"
                  >
                    فتح الملف الكامل والتعديل
                  </button>
                </div>
              </div>
            </div>
          );
        })(), document.body)}

        {/* Proactive Passport Expiry Guard Modal before Direct Booking */}
        {passportGuardWorker && typeof document !== 'undefined' && createPortal(
          <div
            className="fixed inset-0 z-[100000] bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4"
            dir="rtl"
            onClick={() => setPassportGuardWorker(null)}
          >
            <div
              className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 text-right"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-3 mb-3">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    passportGuardWorker.status === 'expired'
                      ? 'bg-red-100 text-red-700'
                      : 'bg-amber-100 text-amber-700'
                  }`}
                >
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-gray-900">
                    {passportGuardWorker.status === 'expired'
                      ? 'تحذير: جواز السفر منتهي الصلاحية'
                      : 'تنبيه: صلاحية الجواز أقل من 6 أشهر'}
                  </h3>
                  <p className="text-xs text-gray-500 mt-0.5">{passportGuardWorker.worker.Name}</p>
                </div>
              </div>
              <p className="text-sm text-gray-700 leading-relaxed mb-5 bg-gray-50 border border-gray-200 rounded-xl p-3">
                {passportGuardWorker.tooltip}
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPassportGuardWorker(null)}
                  className="px-4 py-2 rounded-lg border border-gray-300 text-xs font-bold text-gray-700 hover:bg-gray-50 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const targetId = passportGuardWorker.worker.id;
                    setPassportGuardWorker(null);
                    setQuickViewRow(null);
                    router.push(`/admin/order-form?type=add-available&homemaidId=${targetId}`);
                  }}
                  className={`px-4 py-2 rounded-lg text-white text-xs font-bold cursor-pointer ${
                    passportGuardWorker.status === 'expired'
                      ? 'bg-red-600 hover:bg-red-700'
                      : 'bg-amber-600 hover:bg-amber-700'
                  }`}
                >
                  متابعة إنشاء الطلب رغم التنبيه
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
      </div>
    </Layout>
  );
}
