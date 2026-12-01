import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Edit3,
  History,
  PlusCircle,
  User,
  XCircle,
} from 'lucide-react';

export interface OrderActivityLogItem {
  id: number;
  actionType: string;
  action: string;
  details: string;
  userName: string;
  createdAt: string | null;
}

interface OrderActivityTimelineProps {
  logs: OrderActivityLogItem[];
  onAddNoteClick?: () => void;
  stickyNotesCount?: number;
  maxStickyNotes?: number;
}

const SECTION_LABELS_AR: Record<string, string> = {
  clientInfo: 'معلومات العميل',
  homemaidInfo: 'معلومات العاملة',
  officeLinkInfo: 'الربط مع إدارة المكاتب',
  officeLinkApproval: 'موافقة إدارة المكاتب',
  externalOfficeInfo: 'المكتب الخارجي',
  externalOfficeApproval: 'موافقة المكتب الخارجي',
  medicalCheck: 'الفحص الطبي',
  medical: 'ملف الفحص الطبي',
  foreignLaborApproval: 'موافقة وزارة العمل الأجنبية',
  agencyPayment: 'دفع الوكالة',
  saudiEmbassyApproval: 'موافقة السفارة',
  visaIssuance: 'إصدار التأشيرة',
  travelPermit: 'تصريح السفر',
  destinations: 'الوجهات',
  deliveryDetails: 'الاستلام',
  delivery: 'الاستلام',
  receipt: 'الاستلام',
  documentUpload: 'رفع المستندات',
  orderFiles: 'ملفات الطلب',
  tickets: 'التذاكر',
};

function formatLogDateTime(iso: string | null): string {
  if (!iso) return 'غير محدد';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return 'غير محدد';
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  let hours = d.getHours();
  const minutes = String(d.getMinutes()).padStart(2, '0');
  const period = hours >= 12 ? 'م' : 'ص';
  hours = hours % 12 || 12;
  const hh = String(hours).padStart(2, '0');
  return `${year}/${month}/${day} • ${hh}:${minutes} ${period}`;
}

function summarizeChangesText(rawChanges: string): string {
  if (!rawChanges) return '';
  const parts = rawChanges
    .replace(/^التغييرات:\s*/i, '')
    .split('|')
    .map((p) => p.trim())
    .filter(Boolean);

  const meaningful: string[] = [];
  for (const part of parts) {
    // تجاهل التعديلات التي لم تتغير قيمتها فعلياً (من "X" إلى "X")
    const m = part.match(/^(.+?):\s*من\s*"([^"]*)"\s*إلى\s*"([^"]*)"$/);
    if (m) {
      const field = m[1].trim();
      const fromVal = m[2].trim();
      const toVal = m[3].trim();
      if (fromVal === toVal) continue;
      meaningful.push(`${field}: ${fromVal || 'فارغ'} ← ${toVal || 'فارغ'}`);
    } else {
      meaningful.push(part);
    }
  }

  return meaningful.join(' • ');
}

const APPROVAL_SECTIONS = new Set([
  'officeLinkApproval',
  'externalOfficeApproval',
  'medicalCheck',
  'foreignLaborApproval',
  'agencyPayment',
  'saudiEmbassyApproval',
  'visaIssuance',
  'travelPermit',
  'deliveryDetails',
  'delivery',
]);

function formatConciseLog(action: string, details: string): { title: string; summary: string; isNoOp?: boolean } {
  const rawAction = (action || '').trim();
  const rawDetails = (details || '').trim();

  // حالة تعديل قسم في تتبع الطلب
  const sectionMatch = rawAction.match(/تعديل قسم\s*"([^"]+)"/);
  if (sectionMatch) {
    const sectionKey = sectionMatch[1];
    const sectionAr = SECTION_LABELS_AR[sectionKey] || sectionKey;
    const colonMatch = rawAction.match(/(?:\)|الطلب\s*#?\d+)\s*:\s*(.*)$/);
    const inlineChanges = colonMatch ? colonMatch[1].trim() : '';
    const rawChanges = inlineChanges || rawDetails;
    const summary = summarizeChangesText(rawChanges);
    if (rawChanges && !summary) {
      return { title: `تعديل ${sectionAr}`, summary: '', isNoOp: true };
    }
    if (APPROVAL_SECTIONS.has(sectionKey)) {
      const combined = `${rawAction} ${rawDetails}`.toLowerCase();
      const isReverted =
        combined.includes('تراجع') ||
        combined.includes('إلغاء الموافقة') ||
        combined.includes('غير موافق') ||
        combined.includes('لم يتم');
      return {
        title: isReverted ? `التراجع عن ${sectionAr}` : `تم إنجاز ${sectionAr}`,
        summary,
      };
    }
    return {
      title: `تعديل ${sectionAr}`,
      summary,
    };
  }

  // حالة تعديل مراحل الإنجاز والموافقات المباشرة (تعديل الفحص الطبي / موافقة المكتب الخارجي / ...)
  const milestoneSteps = [
    'موافقة إدارة المكاتب',
    'موافقة المكتب الخارجي',
    'الفحص الطبي',
    'موافقة العمالة الأجنبية',
    'موافقة وزارة العمل الأجنبية',
    'دفع الوكالة',
    'موافقة السفارة السعودية',
    'موافقة السفارة',
    'إصدار التأشيرة',
    'تصريح السفر',
  ];

  // حالة إلغاء / رفض / استبدال عاملة / اعتماد
  const cleanedTitle = rawAction
    .replace(/^تتبع طلب\s*-\s*/, '')
    .replace(/\s*في الطلب\s*#?\d+.*$/, '')
    .trim();

  const matchedStep = milestoneSteps.find((step) => cleanedTitle === `تعديل ${step}`);
  if (matchedStep) {
    const isCompleted =
      rawAction.includes('إلى "معتمد"') ||
      rawAction.includes('إلى "مكتمل"') ||
      rawAction.includes('إلى "مدفوع"') ||
      rawAction.includes('إلى "صادر"');
    const isReverted =
      rawAction.includes('إلى "قيد الانتظار"') ||
      rawAction.includes('إلى "غير مكتمل"') ||
      rawAction.includes('إلى "غير مدفوع"') ||
      rawAction.includes('إلى "غير صادر"');
    return {
      title: isReverted ? `التراجع عن ${matchedStep}` : isCompleted ? `تم إنجاز ${matchedStep}` : cleanedTitle,
      summary: '',
    };
  }

  const summary =
    rawDetails &&
    rawDetails !== rawAction &&
    rawDetails !== 'تتبع طلب' &&
    !rawDetails.startsWith('التغييرات:')
      ? rawDetails
      : rawDetails.startsWith('التغييرات:')
      ? summarizeChangesText(rawDetails)
      : '';

  return {
    title: cleanedTitle || rawAction || 'إجراء على الطلب',
    summary: summary === cleanedTitle ? '' : summary,
  };
}

function getActionMeta(actionType: string, action: string, formattedTitle: string = '') {
  const t = (actionType || '').toLowerCase();
  const a = (action || '').toLowerCase();
  const ft = (formattedTitle || '').toLowerCase();

  // حذف ملاحظة
  if (
    (a.includes('حذف') || ft.includes('حذف') || t === 'delete') &&
    (t === 'note' || a.includes('ملاحظة') || ft.includes('ملاحظة'))
  ) {
    return {
      dotClass: 'bg-rose-500 ring-rose-100',
      badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
      label: 'حذف ملاحظة',
      Icon: XCircle,
    };
  }

  // إضافة ملاحظة
  if (t === 'note' || a.includes('ملاحظة') || ft.includes('ملاحظة')) {
    return {
      dotClass: 'bg-amber-500 ring-amber-100',
      badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
      label: 'إضافة ملاحظة',
      Icon: PlusCircle,
    };
  }
  if (t === 'create' || a.includes('إنشاء') || a.includes('تسجيل طلب جديد') || a.includes('قبول')) {
    return {
      dotClass: 'bg-emerald-500 ring-emerald-100',
      badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      label: 'إنشاء',
      Icon: PlusCircle,
    };
  }
  if (
    t === 'delete' ||
    t === 'cancel' ||
    ft.startsWith('التراجع عن') ||
    a.includes('إلغاء') ||
    a.includes('رفض') ||
    a.includes('حذف')
  ) {
    return {
      dotClass: 'bg-rose-500 ring-rose-100',
      badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
      label: ft.startsWith('التراجع عن') ? 'تراجع' : 'إلغاء / رفض',
      Icon: XCircle,
    };
  }
  if (
    t === 'approve' ||
    ft.startsWith('تم إنجاز') ||
    a.includes('موافقة') ||
    a.includes('اعتماد') ||
    a.includes('تأكيد') ||
    a.includes('استلام')
  ) {
    return {
      dotClass: 'bg-teal-600 ring-teal-100',
      badgeClass: 'bg-teal-50 text-teal-800 border-teal-200',
      label: 'موافقة',
      Icon: CheckCircle2,
    };
  }
  return {
    dotClass: 'bg-sky-500 ring-sky-100',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
    label: 'تعديل',
    Icon: Edit3,
  };
}

export default function OrderActivityTimeline({
  logs,
  onAddNoteClick,
  stickyNotesCount = 0,
  maxStickyNotes = 2,
}: OrderActivityTimelineProps) {
  const isNotesLimitReached = stickyNotesCount >= maxStickyNotes;
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [expandedIds, setExpandedIds] = useState<Record<number, boolean>>({});

  const toggleExpand = (id: number) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const sortedLogs = useMemo(() => {
    const copy = (logs || [])
      .map((log) => ({
        log,
        formatted: formatConciseLog(log.action, log.details),
      }))
      .filter((item) => !item.formatted.isNoOp);

    copy.sort((a, b) => {
      const ta = a.log.createdAt ? new Date(a.log.createdAt).getTime() : 0;
      const tb = b.log.createdAt ? new Date(b.log.createdAt).getTime() : 0;
      return sortOrder === 'desc' ? tb - ta : ta - tb;
    });
    return copy;
  }, [logs, sortOrder]);

  return (
    <aside
      dir="rtl"
      className="bg-white border border-gray-200 rounded-lg shadow-sm flex flex-col overflow-hidden"
    >
      {/* زر إضافة ملاحظة على الطلب مدمج أعلى القسم */}
      {onAddNoteClick && (
        <button
          type="button"
          onClick={onAddNoteClick}
          disabled={isNotesLimitReached}
          title={isNotesLimitReached ? 'تم الوصول للحد الأقصى (ملاحظتين)' : 'إضافة ملاحظة على الطلب'}
          className={`w-full flex items-center justify-center gap-1.5 py-2.5 px-3 text-xs font-bold transition-colors border-b border-teal-900/20 ${
            isNotesLimitReached
              ? 'bg-gray-200 text-gray-500 cursor-not-allowed'
              : 'bg-teal-800 hover:bg-teal-900 text-white'
          }`}
        >
          <PlusCircle className="w-4 h-4 shrink-0" />
          <span>
            {isNotesLimitReached
              ? `الحد الأقصى للملاحظات (${stickyNotesCount}/${maxStickyNotes})`
              : `إضافة ملاحظة على الطلب (${stickyNotesCount}/${maxStickyNotes})`}
          </span>
        </button>
      )}

      {/* Header */}
      <div className="px-3 py-2.5 border-b border-gray-200 bg-gray-50 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <History className="w-4 h-4 text-teal-800 shrink-0" />
          <h3 className="text-sm font-bold text-gray-800">سجل الإجراءات</h3>
          <span className="bg-teal-100 text-teal-800 text-xs font-bold px-2 py-0.5 rounded-full">
            {sortedLogs.length}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setSortOrder((s) => (s === 'desc' ? 'asc' : 'desc'))}
          className="flex items-center gap-1 text-xs text-gray-600 hover:text-teal-800 bg-white border border-gray-200 rounded-md px-2 py-1 transition-colors"
          title="تغيير الترتيب"
        >
          {sortOrder === 'desc' ? (
            <ChevronDown className="w-3.5 h-3.5" />
          ) : (
            <ChevronUp className="w-3.5 h-3.5" />
          )}
          <span>{sortOrder === 'desc' ? 'الأحدث' : 'الأقدم'}</span>
        </button>
      </div>

      {/* Body */}
      <div className="p-3.5">
        {sortedLogs.length === 0 ? (
          <div className="text-center py-6 text-gray-400 text-xs">
            لا توجد إجراءات مسجلة بعد
          </div>
        ) : (
          <div className="relative pr-4 border-r-2 border-gray-200 space-y-3">
            {sortedLogs.map(({ log, formatted }) => {
              const { title, summary } = formatted;
              const meta = getActionMeta(log.actionType, log.action, title);
              const Icon = meta.Icon;
              const hasDetails = Boolean(summary);
              const isExpanded = Boolean(expandedIds[log.id]);

              return (
                <div key={log.id} className="relative">
                  {/* Timeline Dot */}
                  <span
                    className={`absolute -right-[23px] top-2 w-2.5 h-2.5 rounded-full ring-4 ${meta.dotClass}`}
                  />

                  <div
                    onClick={hasDetails ? () => toggleExpand(log.id) : undefined}
                    className={`bg-gray-50 hover:bg-gray-100/80 border border-gray-200/80 rounded-lg p-2.5 transition-colors ${
                      hasDetails ? 'cursor-pointer select-none' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5 mb-1">
                      <span
                        className={`inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded border ${meta.badgeClass}`}
                      >
                        <Icon className="w-3 h-3" />
                        {meta.label}
                      </span>

                      {hasDetails && (
                        <span className="text-gray-400 hover:text-teal-700 transition-colors">
                          {isExpanded ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </span>
                      )}
                    </div>

                    <p className="text-xs font-semibold text-gray-800 leading-snug break-words">
                      {title}
                    </p>

                    {hasDetails && isExpanded && (
                      <p className="text-[11px] text-gray-600 mt-1.5 pt-1.5 border-t border-gray-200/60 leading-snug break-words whitespace-pre-wrap">
                        {summary}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-1.5 mt-2 pt-1.5 border-t border-gray-200/70 text-[10px] text-gray-500">
                      <span className="flex items-center gap-1 font-medium text-gray-700">
                        <User className="w-3 h-3 text-gray-400" />
                        {log.userName}
                      </span>
                      <span dir="rtl" className="flex items-center gap-1">
                        <Clock className="w-3 h-3 text-gray-400" />
                        {formatLogDateTime(log.createdAt)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}
