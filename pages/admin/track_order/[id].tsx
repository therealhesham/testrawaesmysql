
/*
الحالات المختلفة التي يتم التعامل معها
medicalCheck
travelPermit
foreignLaborApproval
saudiEmbassyApproval
*/

import { useRouter } from 'next/router';
import Link from 'next/link';
import { useEffect, useState, useRef, useContext } from 'react';
import SidebarContext from 'context/SidebarContext';
import InfoCard from 'components/InfoCard';
import OrderNotFound from 'components/OrderNotFound';
import ContractElapsedBadge from 'components/ContractElapsedBadge';
import OrderActivityTimeline, { OrderActivityLogItem } from 'components/OrderActivityTimeline';
import VisaModal, { VisaData } from 'components/VisaModal';
import Head from 'next/head';
import OrderStepper from 'components/OrderStepper';
import ErrorModal from 'components/ErrorModal';
import { CheckCircleIcon } from '@heroicons/react/solid';
import { CashIcon, CreditCardIcon, CurrencyDollarIcon } from '@heroicons/react/outline';
import { Calendar, AlarmClock, ArrowRight, Upload, FileText, Trash2, CheckCircle, Clock, AlertTriangle, X, Plane, PlusCircle } from 'lucide-react';
import { FaCog, FaTimes, FaUserCog, FaFileInvoiceDollar } from 'react-icons/fa';
import Layout from 'example/containers/Layout';
import { DateInputField, TimeInputField } from 'components/admin/DateTimeInputs';
import Style from 'styles/Home.module.css';
import { jwtDecode } from 'jwt-decode';
import Select from 'react-select'; // Added for autocomplete
import prisma from 'pages/api/globalprisma';

export interface OrderTicketDetail {
  id: number;
  order_id: number;
  reference_id: string | null;
  airlines: string | null;
  flight_number: string | null;
  departure_date: string | null;
  departure_time: string | null;
  arrival_date: string | null;
  arrival_time: string | null;
  departure_airport: string | null;
  arrival_airport: string | null;
  ticketFile: string | null;
  createdAt: string | null;
}

export interface StickyNoteItem {
  id: string;
  text: string;
  color?: string;
  user?: string;
  createdAt?: string;
}

interface OrderData {
  orderId: string;
  stickyNotes?: StickyNoteItem[];
  activityLogs?: OrderActivityLogItem[];
  clientInfo: { id?: string; name: string; phone: string; email: string; dateofbirth?: string | null };
  homemaidInfo: { id: string; name: string; passportNumber: string; nationality: string; externalOffice: string };
  applicationInfo: { applicationDate: string; applicationTime: string };
  orderFiles?: { orderDocument?: string | null; contract?: string | null };
  officeLinkInfo: { nationalId: string; visaNumber: string; internalMusanedContract: string; musanedDate: string };
  officeLinkApproval: { approved: boolean };
  externalOfficeInfo: { officeName: string; country: string; externalMusanedContract: string };
  externalOfficeApproval: { approved: boolean };
  medicalCheck: { passed: boolean };
  medicalFile?: string | null;
  foreignLaborApproval: { approved: boolean };
  agencyPayment: { paid: boolean };
  saudiEmbassyApproval: { approved: boolean };
  visaIssuance: { issued: boolean; visaFile?: string | null };
  travelPermit: { issued: boolean };
  destinations: { departureCity: string; arrivalCity: string; departureDateTime: string; arrivalDateTime: string; deliveryOfficer?: string | null };
  ticketUpload: { files: string };
  receipt: { received: boolean; method?: string };
  documentUpload: { files: string | string[] | null };
  bookingStatus: string;
  nationality?: string;
  reasonOfRejection?: string | null;
  reasonOfCancellation?: string | null;
  cancelledOrderNationality?: string | null;
  deliveryDetails?: {
    deliveryDate?: string;
    deliveryTime?: string;
    deliveryFile?: string | null;
    deliveryNotes?: string;
    cost?: string | number;
  };
  accountingStatementId?: number | null;
  totalAmount?: number | null;
  paidAmount?: number | null;
  PaymentMethod?: string | null;
  Installments?: number | null;
  AmountWithoutTax?: number | null;
  TaxAmount?: number | null;
  contract?: string | null;
  orderDocument?: string | null;
  ticketsDetails?: OrderTicketDetail[];
}

interface Homemaid {
  id: string;
  Name: string;
  Passportnumber: string;
  office: { Country: string; office: string };
}

/**
 * خدمة استخراج بيانات التذكرة (AI). يرسل الطلب multipart بحقل الملف فقط باسم `Image`.
 */
const TICKET_EXTRACT_API_URL = 'https://aidoc.rawaes.com/api/extractdatafromtickets';

function omitTicketAutoFields(obj: Record<string, unknown>): Record<string, unknown> {
  const out = { ...obj };
  delete out.id;
  delete out.createdAt;
  delete out.updatedAt;
  return out;
}

const formatDateToYMD = (val: unknown): string => {
  if (!val || String(val).trim() === '' || String(val).toLowerCase() === 'null' || String(val).toLowerCase() === 'n/a') return '';
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.substring(0, 10);
  const dmY = /^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})/.exec(s);
  if (dmY) {
    const d = dmY[1].padStart(2, '0');
    const m = dmY[2].padStart(2, '0');
    const y = dmY[3];
    return `${y}-${m}-${d}`;
  }
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
  return s;
};

const iataToCityAr: Record<string, string> = {
  // Saudi Arabia
  'RUH': 'الرياض',
  'JED': 'جدة',
  'MED': 'المدينة المنورة',
  'DMM': 'الدمام',
  'AHB': 'أبها',
  'ELQ': 'القصيم',
  'TUI': 'طريف',
  'TAB': 'تبوك',
  'HIL': 'حائل',
  'GJI': 'جازان',
  'HOF': 'الهفوف',
  'EAM': 'نجران',
  'YNB': 'ينبع',
  'AQI': 'القيصومة',
  'RAE': 'عرعر',
  'AJF': 'الجوف',
  'BHH': 'الباحة',
  'ULH': 'العلا',
  'SHW': 'شرورة',
  'WAE': 'وادي الدواسر',
  'DWD': 'الدوادمي',
  'URY': 'القريات',
  'EJH': 'الوجه',
  'RAH': 'رفحاء',
  'NUM': 'نيوم',

  // Gulf Countries
  'DOH': 'الدوحة',
  'DXB': 'دبي',
  'DWC': 'دبي',
  'SHJ': 'الشارقة',
  'AUH': 'أبوظبي',
  'BAH': 'المنامة',
  'KWI': 'الكويت',
  'MCT': 'مسقط',
  'SLL': 'صلالة',

  // Arab & Levant
  'CAI': 'القاهرة',
  'HBE': 'الإسكندرية',
  'ALY': 'الإسكندرية',
  'LXR': 'الأقصر',
  'HRG': 'الغردقة',
  'SSH': 'شرم الشيخ',
  'AMM': 'عمان',
  'BEY': 'بيروت',
  'DAM': 'دمشق',
  'BGW': 'بغداد',
  'KBL': 'كابول',
  'SNA': 'صنعاء',
  'ADE': 'عدن',
  'KRT': 'الخرطوم',
  'TUN': 'تونس',
  'ALG': 'الجزائر',
  'CMN': 'الدار البيضاء',
  'RBA': 'الرباط',

  // East Africa / Labor Countries
  'ADD': 'أديس أبابا',
  'NBO': 'نيروبي',
  'MBA': 'مومباسا',
  'DAR': 'دار السلام',
  'EBB': 'كمبالا', // Entebbe/Kampala
  'ASM': 'أسمرة',
  'HGA': 'هرجيسا',
  'MGQ': 'مقديشو',

  // South / Southeast Asia / Labor Countries
  'DAC': 'دكا',
  'CGP': 'تشيتاجونج',
  'MNL': 'مانيلا',
  'CRK': 'كلارك',
  'CEB': 'سيبو',
  'CMB': 'كولومبو',
  'CGK': 'جاكرتا',
  'SUB': 'سورابايا',
  'KUL': 'كوالالمبور',
  'BKK': 'بانكوك',
  'DMK': 'بانكوك',
  'DEL': 'نيودلهي',
  'BOM': 'مومباي',
  'CCJ': 'كاليكوت',
  'COK': 'كوتشي',
  'MAA': 'تشيناي',
  'HYD': 'حيدر أباد',
  'BLR': 'بنغالور',
  'TRV': 'تريفاندروم',
  'ISB': 'إسلام آباد',
  'LHE': 'لاهور',
  'KHI': 'كراتشي',
  'PEW': 'بيشاور',
  'MUX': 'مولتان',
  'KTM': 'كاتماندو',
};

function resolveIataCity(code: string | null | undefined): string {
  if (!code) return '';
  const clean = code.trim().toUpperCase();
  
  if (iataToCityAr[clean]) {
    return iataToCityAr[clean];
  }
  
  for (const [iata, cityAr] of Object.entries(iataToCityAr)) {
    if (clean.includes(iata) || clean.includes(cityAr.toUpperCase())) {
      return cityAr;
    }
  }

  const engToArCities: Record<string, string> = {
    'ADDIS ABABA': 'أديس أبابا',
    'DOHA': 'الدوحة',
    'RIYADH': 'الرياض',
    'JEDDAH': 'جدة',
    'MADINAH': 'المدينة المنورة',
    'MEDINA': 'المدينة المنورة',
    'DAMMAM': 'الدمام',
    'CAIRO': 'القاهرة',
    'DUBAI': 'دبي',
    'MANILA': 'مانيلا',
    'DHAKA': 'دكا',
    'COLOMBO': 'كولومبو',
    'JAKARTA': 'جاكرتا',
    'NATIVE': 'الرياض',
  };

  for (const [eng, ar] of Object.entries(engToArCities)) {
    if (clean.includes(eng)) {
      return ar;
    }
  }

  return code;
}

function convert12hTo24h(timeStr: string | null | undefined): string {
  if (!timeStr) return '';
  const cleanStr = timeStr.trim().toUpperCase();
  
  // Detect PM if string contains 'PM' or 'م'
  const isPm = cleanStr.includes('PM') || cleanStr.includes('م');
  const isAm = cleanStr.includes('AM') || cleanStr.includes('ص');
  
  // Extract hours and minutes
  const match = /(\d{1,2}):(\d{2})/.exec(cleanStr);
  if (!match) return cleanStr;
  
  let hours = parseInt(match[1], 10);
  const minutes = match[2];
  
  if (isPm && hours < 12) hours += 12;
  if (isAm && hours === 12) hours = 0;
  
  return `${String(hours).padStart(2, '0')}:${minutes}`;
}


type TicketExtractFormFields = {
  reference_id: string;
  airlines: string;
  flight_number: string;
  departure_date: string;
  departure_time: string;
  arrival_date: string;
  arrival_time: string;
  departure_airport: string;
  arrival_airport: string;
};

const emptyTicketExtractForm = (): TicketExtractFormFields => ({
  reference_id: '',
  airlines: '',
  flight_number: '',
  departure_date: '',
  departure_time: '',
  arrival_date: '',
  arrival_time: '',
  departure_airport: '',
  arrival_airport: '',
});

function recordToTicketForm(d: Record<string, unknown>): TicketExtractFormFields {
  const s = (k: string) => {
    const v = d[k];
    if (v == null || v === '') return '';
    return String(v);
  };
  return {
    reference_id: s('reference_id'),
    airlines: s('airlines'),
    flight_number: s('flight_number'),
    departure_date: s('departure_date'),
    departure_time: s('departure_time'),
    arrival_date: s('arrival_date'),
    arrival_time: s('arrival_time'),
    departure_airport: s('departure_airport'),
    arrival_airport: s('arrival_airport'),
  };
}

/** تاريخ العقد بصيغة YYYY-MM-DD: مسموح اليوم أو تاريخ سابق فقط (التوقيت المحلي للمتصفح). */
function isOfficeContractMusanedDateAllowed(ymd: string): boolean {
  const s = ymd.trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const input = new Date(y, mo, d);
  if (input.getFullYear() !== y || input.getMonth() !== mo || input.getDate() !== d) return false;
  const t = new Date();
  const today = new Date(t.getFullYear(), t.getMonth(), t.getDate());
  return input.getTime() <= today.getTime();
}

export default function TrackOrder() {
  const router = useRouter();
  const { id } = router.query;
  const [orderData, setOrderData] = useState<OrderData | null>(null);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showChangeHomemaidModal, setShowChangeHomemaidModal] = useState(false);
  const [showUnfitChangeModal, setShowUnfitChangeModal] = useState(false);
  const [unfitHomemaidForChange, setUnfitHomemaidForChange] = useState<any>(null);
  const [homemaidSearchQuery, setHomemaidSearchQuery] = useState('');
  const [newHomemaidData, setNewHomemaidData] = useState({
    id: '',
    name: '',
    passportNumber: '',
    nationality: '',
    externalOffice: '',
  });
  const [homemaids, setHomemaids] = useState<Homemaid[]>([]); // State for homemaid options
  const [selectedHomemaid, setSelectedHomemaid] = useState<{ value: string; label: string } | null>(null);
  const [documentUploadFields, setDocumentUploadFields] = useState<number[]>([0]); // Track upload field indices
  const [deliveryDetails, setDeliveryDetails] = useState({
    deliveryDate: '',
    deliveryTime: '',
    deliveryFile: null as string | null,
    deliveryNotes: '',
    cost: '',
  });
  const [deliveryDetailsErrors, setDeliveryDetailsErrors] = useState<Record<string, string>>({});
  const [isDeliveryDetailsEditMode, setIsDeliveryDetailsEditMode] = useState(false);

  // --- Airport Escape State ---
  const [showAirportEscapeModal, setShowAirportEscapeModal] = useState(false);
  const [airportEscapeForm, setAirportEscapeForm] = useState({
    escapeDate: '',
    escapeTime: '',
    notes: '',
    reportFile: '',
  });
  const [isUploadingEscapeReport, setIsUploadingEscapeReport] = useState(false);
  const [escapeReportFileName, setEscapeReportFileName] = useState('');
  const [escapeReportUploadError, setEscapeReportUploadError] = useState('');
  const [isSubmittingAirportEscape, setIsSubmittingAirportEscape] = useState(false);

  const handleEscapeReportFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setIsUploadingEscapeReport(true);
      setEscapeReportUploadError('');
      setEscapeReportFileName(file.name);

      let uploadedUrl = '';
      try {
        const presignRes = await fetch(`/api/upload-presigned-url/escapeReportFile?contentType=${encodeURIComponent(file.type)}`);
        if (presignRes.ok) {
          const { url, filePath } = await presignRes.json();
          const putRes = await fetch(url, {
            method: 'PUT',
            body: file,
            headers: { 'x-amz-acl': 'public-read', 'Content-Type': file.type },
          });
          if (putRes.ok) {
            uploadedUrl = filePath;
          }
        }
      } catch {}

      if (!uploadedUrl) {
        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as string);
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
        const res = await fetch('/api/housing/upload-worker-photo', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            file: base64,
            filename: file.name,
            contentType: file.type || 'application/octet-stream',
          }),
        });
        const json = await res.json();
        uploadedUrl = json?.url || json?.filePath || '';
      }

      if (uploadedUrl) {
        setAirportEscapeForm((prev) => ({ ...prev, reportFile: uploadedUrl }));
      }
    } catch (err: any) {
      setEscapeReportUploadError(err.message || 'فشل في رفع ملف بلاغ الهروب');
    } finally {
      setIsUploadingEscapeReport(false);
    }
  };

  const handleOpenAirportEscapeModal = () => {
    let prefillDate = '';
    let prefillTime = '';
    if (orderData?.destinations?.arrivalDateTime) {
      try {
        const d = new Date(orderData.destinations.arrivalDateTime);
        if (!isNaN(d.getTime())) {
          prefillDate = d.toISOString().split('T')[0];
          prefillTime = d.toTimeString().substring(0, 5);
        }
      } catch (e) {}
    }
    if (!prefillDate) {
      prefillDate = new Date().toISOString().split('T')[0];
      prefillTime = new Date().toTimeString().substring(0, 5);
    }
    setAirportEscapeForm({
      escapeDate: prefillDate,
      escapeTime: prefillTime,
      notes: '',
      reportFile: '',
    });
    setEscapeReportFileName('');
    setEscapeReportUploadError('');
    setShowAirportEscapeModal(true);
  };

  const handleSubmitAirportEscape = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderData?.homemaidInfo?.id) return;
    setIsSubmittingAirportEscape(true);
    try {
      const res = await fetch('/api/escapes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          escapeType: 'airport',
          homeMaidId: orderData.homemaidInfo.id,
          orderId: id,
          clientId: orderData.clientInfo?.id || null,
          escapeDate: airportEscapeForm.escapeDate,
          escapeTime: airportEscapeForm.escapeTime,
          reportFile: airportEscapeForm.reportFile || null,
          notes: airportEscapeForm.notes || 'هروب العاملة من المطار عند الوصول',
        }),
      });

      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.message || 'فشل في حفظ بلاغ الهروب من المطار');
      }

      setShowAirportEscapeModal(false);
      setShowAlertModal({
        isOpen: true,
        message: 'تم تسجيل هروب العاملة من المطار بنجاح واعتماد بلاغ الهروب كمرفق استلام للطلب',
      });
      await fetchOrderData();
    } catch (err: any) {
      setShowErrorModal({
        isOpen: true,
        title: 'خطأ',
        message: err.message || 'حدث خطأ أثناء تسجيل الهروب من المطار',
      });
    } finally {
      setIsSubmittingAirportEscape(false);
    }
  };

  // --- Modal States ---
  const [showConfirmModal, setShowConfirmModal] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    isWarning?: boolean;
    onConfirm: () => void;
    onCancel?: () => void;
  }>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {},
  });

  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancellationReason, setCancellationReason] = useState('');
  const [cancellationDateTime, setCancellationDateTime] = useState('');

  const [showAlertModal, setShowAlertModal] = useState({
    isOpen: false,
    message: '',
  });

  const [showErrorModal, setShowErrorModal] = useState({
    isOpen: false,
    title: 'حدث خطأ',
    message: '',
  });

  const [showRejectedModal, setShowRejectedModal] = useState(false);
  const [showCancelledModal, setShowCancelledModal] = useState(false);

  const [showCreateAccountingModal, setShowCreateAccountingModal] = useState(false);
  const [accountingModalTotal, setAccountingModalTotal] = useState('');
  const [accountingModalPaid, setAccountingModalPaid] = useState('');
  const [accountingModalAmountWithoutTax, setAccountingModalAmountWithoutTax] = useState('');
  const [accountingModalTaxAmount, setAccountingModalTaxAmount] = useState('');
  const [accountingModalContract, setAccountingModalContract] = useState('');
  const [accountingModalOrderDocument, setAccountingModalOrderDocument] = useState('');
  const [accountingModalPaymentMethod, setAccountingModalPaymentMethod] = useState<'cash' | 'two-installments' | 'three-installments' | 'custom'>('cash');
  const [accountingModalErrors, setAccountingModalErrors] = useState<Record<string, string>>({});
  const [isUploadingAccountingContract, setIsUploadingAccountingContract] = useState(false);
  const [isExtractingAccountingContract, setIsExtractingAccountingContract] = useState(false);
  const [isUploadingAccountingOrderDoc, setIsUploadingAccountingOrderDoc] = useState(false);
  const [justExtractedAccountingContract, setJustExtractedAccountingContract] = useState(false);
  const accountingContractInputRef = useRef<HTMLInputElement>(null);
  const accountingOrderDocInputRef = useRef<HTMLInputElement>(null);
  const [showSettingsMenu, setShowSettingsMenu] = useState(false);
  const [showStickyNoteModal, setShowStickyNoteModal] = useState(false);
  const [stickyNoteText, setStickyNoteText] = useState('');
  const [savingStickyNote, setSavingStickyNote] = useState(false);
  const { isSidebarOpen } = useContext(SidebarContext);
  const [windowWidth, setWindowWidth] = useState<number>(0);

  useEffect(() => {
    const updateWidth = () => setWindowWidth(window.innerWidth);
    updateWidth();
    window.addEventListener('resize', updateWidth);
    return () => window.removeEventListener('resize', updateWidth);
  }, []);

  const MAX_STICKY_NOTES = 2;
  const MAX_STICKY_NOTE_LENGTH = 180;
  const canFloatTimelineLeft = !isSidebarOpen && windowWidth >= 1700;
  const stickyNotesCount = orderData?.stickyNotes?.length || 0;
  const isStickyNotesLimitReached = stickyNotesCount >= MAX_STICKY_NOTES;

  const handleAddStickyNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = stickyNoteText.trim();
    if (!trimmed || !id) return;
    if (isStickyNotesLimitReached) {
      setShowErrorModal({
        isOpen: true,
        title: 'تنبيه',
        message: 'الحد الأقصى للملاحظات على الطلب هو ملاحظتين فقط',
      });
      return;
    }
    if (trimmed.length > MAX_STICKY_NOTE_LENGTH) {
      setShowErrorModal({
        isOpen: true,
        title: 'تنبيه',
        message: `يجب ألا يتجاوز نص الملاحظة ${MAX_STICKY_NOTE_LENGTH} حرفاً`,
      });
      return;
    }
    setSavingStickyNote(true);
    try {
      const res = await fetch(`/api/track_order/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          section: 'stickyNote',
          updatedData: {
            action: 'add',
            text: trimmed,
            color: 'yellow',
          },
        }),
      });
      const resData = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(resData?.error || 'فشل في حفظ الملاحظة');
      setStickyNoteText('');
      setShowStickyNoteModal(false);
      await fetchOrderData();
    } catch (err: any) {
      setShowErrorModal({
        isOpen: true,
        title: 'خطأ',
        message: err?.message || 'حدث خطأ أثناء حفظ الملاحظة',
      });
    } finally {
      setSavingStickyNote(false);
    }
  };

  const handleDeleteStickyNote = async (noteId: string) => {
    if (!id) return;
    setUpdating(true);
    try {
      const res = await fetch(`/api/track_order/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          section: 'stickyNote',
          updatedData: {
            action: 'delete',
            noteId,
          },
        }),
      });
      if (!res.ok) throw new Error('فشل في حذف الملاحظة');
      await fetchOrderData();
    } catch (err: any) {
      setShowErrorModal({
        isOpen: true,
        title: 'خطأ',
        message: err?.message || 'حدث خطأ أثناء حذف الملاحظة',
      });
    } finally {
      setUpdating(false);
    }
  };
  const [isAccountingEditMode, setIsAccountingEditMode] = useState(false);

  // ملف التذكرة المؤقت في قسم الوجهات - يُرفع مع البيانات عند الضغط على حفظ
  const [destinationsPendingFile, setDestinationsPendingFile] = useState<File | null>(null);
  const [destinationsExternalFormData, setDestinationsExternalFormData] = useState<Record<string, string> | undefined>(undefined);
  const [extractedTicketDetails, setExtractedTicketDetails] = useState<any>(null);
  const [pendingDeliveryOfficer, setPendingDeliveryOfficer] = useState<string | null>(null);
  const [users, setUsers] = useState<{ id: number; name: string }[]>([]);

  const [ticketExtractPromptOpen, setTicketExtractPromptOpen] = useState(false);
  const [ticketExtracting, setTicketExtracting] = useState(false);
  const [ticketExtractResultModal, setTicketExtractResultModal] = useState<{
    open: boolean;
    recordId: number | null;
    ticketFileUrl: string | null;
    saveError: string | null;
    form: TicketExtractFormFields;
    savingEdit: boolean;
  }>({
    open: false,
    recordId: null,
    ticketFileUrl: null,
    saveError: null,
    form: emptyTicketExtractForm(),
    savingEdit: false,
  });

  // مودال إضافة تأشيرة (نفس مودال clientdetails)
  const [showVisaModal, setShowVisaModal] = useState(false);
  const [visaInfo, setVisaInfo] = useState<VisaData>({
    id: 0,
    visaNumber: '',
    gender: '',
    profession: '',
    visaFile: '',
    nationality: '',
    createdAt: '',
  });
  const [visaRefetchTrigger, setVisaRefetchTrigger] = useState(0);
  const [nationalities, setNationalities] = useState<Array<{ value: string; label: string }>>([]);
  const [professions, setProfessions] = useState<Array<{ id: number; name: string; gender?: string | null }>>([]);

  const [currentStep, setCurrentStep] = useState(0);

  // دالة للتحقق من اكتمال مرحلة معينة
  const isStepCompleted = (stepName: string): boolean => {
    if (!orderData) return false;
    
    switch (stepName) {
      case 'officeLinkInfo':
        // الربط مع إدارة المكاتب - مكتمل إذا كان هناك رقم تأشيرة أو رقم عقد
        return !!(orderData.officeLinkInfo.visaNumber || orderData.officeLinkInfo.internalMusanedContract);
      case 'officeLinkApproval':
        return orderData.officeLinkApproval.approved;
      case 'externalOfficeInfo':
        // المكتب الخارجي - مكتمل إذا كان هناك اسم مكتب
        return !!orderData.externalOfficeInfo.officeName;
      case 'externalOfficeApproval':
        return orderData.externalOfficeApproval.approved;
      case 'medicalCheck':
        return orderData.medicalCheck.passed;
      case 'foreignLaborApproval':
        return orderData.foreignLaborApproval.approved;
      case 'agencyPayment':
        return orderData.agencyPayment.paid;
      case 'saudiEmbassyApproval':
        return orderData.saudiEmbassyApproval.approved;
      case 'visaIssuance':
        return orderData.visaIssuance.issued;
      case 'travelPermit':
        return orderData.travelPermit.issued;
      case 'destinations':
        // الوجهات - مكتمل إذا كان هناك تاريخ مغادرة أو وصول
        return (orderData.destinations.departureDateTime !== 'N/A' && orderData.destinations.departureDateTime !== '') || 
               (orderData.destinations.arrivalDateTime !== 'N/A' && orderData.destinations.arrivalDateTime !== '');
      case 'receipt':
        return orderData.receipt.received;
      default:
        return false;
    }
  };

  // ترتيب المراحل
  const stepsOrder = [
    'officeLinkInfo',
    'officeLinkApproval',
    'externalOfficeInfo', 
    'externalOfficeApproval',
    'medicalCheck',
    'foreignLaborApproval',
    'agencyPayment',
    'saudiEmbassyApproval',
    'visaIssuance',
    'travelPermit',
    'destinations',
    'receipt'
  ];

  // دالة للتحقق من أن موعد الوصول قد مر
  const isArrivalDatePassed = (): boolean => {
    if (!orderData?.destinations?.arrivalDateTime) return false;
    
    const arrivalDateTime = new Date(orderData.destinations.arrivalDateTime);
    const now = new Date();
    
    return now >= arrivalDateTime;
  };

  // دالة للتحقق من أن المرحلة السابقة مكتملة
  const canCompleteStep = (stepName: string): boolean => {
    const stepIndex = stepsOrder.indexOf(stepName);
    if (stepIndex === 0) return true; // المرحلة الأولى يمكن إكمالها دائماً
    if (stepIndex === -1) return false;
    
    // التحقق من أن كل المراحل السابقة مكتملة
    for (let i = 0; i < stepIndex; i++) {
      if (!isStepCompleted(stepsOrder[i])) {
        return false;
      }
    }
    
    // التحقق الإضافي لمرحلة الاستلام: يجب أن يكون موعد الوصول قد مر
    if (stepName === 'receipt') {
      if (!isArrivalDatePassed()) {
        return false;
      }
    }
    
    return true;
  };

  // دالة للحصول على اسم المرحلة السابقة غير المكتملة
  const getPreviousIncompleteStep = (stepName: string): string | null => {
    const stepIndex = stepsOrder.indexOf(stepName);
    if (stepIndex <= 0) return null;
    
    for (let i = 0; i < stepIndex; i++) {
      if (!isStepCompleted(stepsOrder[i])) {
        return fieldNames[stepsOrder[i]] || stepsOrder[i];
      }
    }
    
    // التحقق الإضافي لمرحلة الاستلام: إذا لم يحن موعد الوصول بعد
    if (stepName === 'receipt' && !isArrivalDatePassed()) {
      if (!orderData?.destinations?.arrivalDateTime) {
        return 'تحديد موعد الوصول أولاً';
      }
      const arrivalDate = new Date(orderData.destinations.arrivalDateTime);
      return `موعد الوصول (${arrivalDate.toLocaleDateString('ar-SA')} ${arrivalDate.toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' })})`;
    }
    
    return null;
  };

  // دالة للحصول على آخر مرحلة موافق عليها
  const getLastApprovedStage = (): string | null => {
    if (!orderData) return null;
    
    // المراحل التي يمكن التراجع عنها مرتبة حسب الترتيب
    const reversibleStages = [
      'officeLinkApproval',
      'externalOfficeApproval',
      'medicalCheck',
      'foreignLaborApproval',
      'agencyPayment',
      'saudiEmbassyApproval',
      'visaIssuance',
      'travelPermit',
      'destinations',
      'receipt'
    ];
    
    // البحث من النهاية إلى البداية للعثور على آخر مرحلة موافق عليها
    for (let i = reversibleStages.length - 1; i >= 0; i--) {
      const stage = reversibleStages[i];
      if (isStepCompleted(stage)) {
        return stage;
      }
    }
    
    return null;
  };

  useEffect(() => {
    if (id) {
      setDestinationsPendingFile(null);
      fetchOrderData();
    }
    fetchHomemaids(); // Fetch homemaids for autocomplete
    fetchUsers(); // Fetch users for delivery officer
  }, [id]);

  const fetchUsers = async () => {
    try {
      const res = await fetch('/api/usersfortask');
      const data = await res.json();
      if (Array.isArray(data)) setUsers(data.map((u: any) => ({ id: u.id, name: u.username })));
    } catch (err) {
      console.error('Error fetching users:', err);
    }
  };

  const fetchNationalities = async () => {
    try {
      const response = await fetch('/api/nationalities');
      const data = await response.json();
      if (data.success && data.nationalities) {
        const options = data.nationalities.map((nat: any) => ({
          value: nat.Country || nat.value,
          label: nat.Country || nat.label,
        }));
        setNationalities(options);
      }
    } catch (err) {
      console.error('Error fetching nationalities:', err);
    }
  };

  const fetchProfessions = async () => {
    try {
      const response = await fetch('/api/professions');
      const data = await response.json();
      if (Array.isArray(data)) {
        setProfessions(data);
      }
    } catch (err) {
      console.error('Error fetching professions:', err);
    }
  };

  useEffect(() => {
    fetchNationalities();
    fetchProfessions();
  }, []);

  const fetchOrderData = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/track_order/${id}`);
      if (!res.ok) throw new Error('فشل في جلب بيانات الطلب');
      const data = await res.json();
      setOrderData(data);
      // عرض مودال إنذار أحمر للطلبات المرفوضة
      if (data.bookingStatus === 'rejected' || data.bookingStatus === 'طلب مرفوض') {
        setShowRejectedModal(true);
      }
      // عرض مودال إنذار أحمر للطلبات الملغاة
      if (data.bookingStatus === 'cancelled' || data.bookingStatus === 'عقد ملغي') {
        setShowCancelledModal(true);
      }
      
      // فتح نافذة اختيار العاملة إجبارياً إذا لم تكن هناك عاملة محددة
      const noHomemaid = !data.homemaidInfo?.id || data.homemaidInfo.id === 'N/A' || data.homemaidInfo.id === '';
      if (noHomemaid && data.bookingStatus !== 'cancelled' && data.bookingStatus !== 'عقد ملغي') {
        setShowChangeHomemaidModal(true);
      }

      // Update deliveryDetails state if available
      if (data.deliveryDetails) {
        setDeliveryDetails({
          deliveryDate: data.deliveryDetails.deliveryDate || '',
          deliveryTime: data.deliveryDetails.deliveryTime || '',
          deliveryFile: data.deliveryDetails.deliveryFile || null,
          deliveryNotes: data.deliveryDetails.deliveryNotes || '',
          cost: data.deliveryDetails.cost?.toString() || '',
        });
        // مسح الأخطاء عند تحديث البيانات
        setDeliveryDetailsErrors({});
      }
      
      // التحقق من وجود custom timeline وإعادة التوجيه
      // التحقق من وجود custom timeline وإعادة التوجيه
      const forceDefault = router.asPath.includes('forceDefault=true');
      if (data.nationality && !forceDefault) {
        try {
          const timelineRes = await fetch(`/api/custom-timeline/by-office/${encodeURIComponent(data.office || '')}`);
          if (timelineRes.ok) {
            // يوجد custom timeline، إعادة التوجيه
            setTimeout(() => {
              router.replace(`/admin/track_timeline/${id}`);
            }, 100);
            return; // إيقاف التنفيذ هنا لتجنب عرض الصفحة العادية
          }
        } catch (error) {
          // لا يوجد custom timeline، استمر في الصفحة العادية
          console.log('No custom timeline found, using default');
        }
      }
      
      setError(null);
    } catch (error: any) {
      console.error('Error fetching order:', error);
      setShowErrorModal({
        isOpen: true,
        title: 'خطأ في جلب البيانات',
        message: error.message || 'حدث خطأ غير متوقع',
      });
    } finally {
      setLoading(false);
    }
  };

  const fetchHomemaids = async () => {
    try {
      const res = await fetch('/api/autocomplete/homemaids');
      if (!res.ok) throw new Error('فشل في جلب بيانات العاملات');
      const data = await res.json();
      setHomemaids(data.data); // Store homemaids for autocomplete
    } catch (error: any) {
      console.error('Error fetching homemaids:', error);
      setShowErrorModal({
        isOpen: true,
        title: 'خطأ في جلب بيانات العاملات',
        message: 'حدث خطأ أثناء جلب بيانات العاملات',
      });
    }
  };

  // خريطة لتحويل أسماء الحقول الإنجليزية إلى أسماء عربية
  const fieldNames: { [key: string]: string } = {
    'officeLinkInfo': 'الربط مع إدارة المكاتب',
    'officeLinkApproval': 'موافقة الربط مع إدارة المكاتب',
    'externalOfficeInfo': 'المكتب الخارجي',
    'externalOfficeApproval': 'موافقة المكتب الخارجي',
    'medicalCheck': 'الفحص الطبي',
    'foreignLaborApproval': 'موافقة وزارة العمل الأجنبية',
    'agencyPayment': 'دفع الوكالة',
    'saudiEmbassyApproval': 'موافقة السفارة السعودية',
    'visaIssuance': 'إصدار التأشيرة',
    'travelPermit': 'تصريح السفر',
    'destinations': 'الوجهات',
    'receipt': 'الاستلام',
    'ticketUpload': 'رفع المستندات'
  };

  // Helper to replace 'N/A' with empty string for display
  const valOrEmpty = (val: any) => {
    return val === 'N/A' ? '' : val;
  };

  const handleVisaFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setUpdating(true);
      try {
        const res = await fetch(`/api/upload-presigned-url/${id}`);
        if (!res.ok) throw new Error('فشل في الحصول على رابط الرفع');
        const { url, filePath } = await res.json();

        const uploadRes = await fetch(url, {
          method: 'PUT',
          body: file,
          headers: {
            'Content-Type': file.type || 'application/octet-stream',
            'x-amz-acl': 'public-read',
          },
        });

        if (!uploadRes.ok) throw new Error('فشل في رفع الملف');

        await fetch(`/api/track_order/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            section: 'visaIssuance',
            updatedData: { visaFile: filePath },
          }),
        });

        await fetchOrderData();
        setShowAlertModal({ isOpen: true, message: 'تم رفع ملف التأشيرة بنجاح' });
      } catch (error: any) {
        console.error('Error uploading visa file:', error);
        setShowErrorModal({
          isOpen: true,
          title: 'خطأ في رفع الملف',
          message: error.message || 'حدث خطأ أثناء رفع الملف',
        });
      } finally {
        setUpdating(false);
      }
    }
  };

  const handleMedicalCheckFailed = async () => {
    setUpdating(true);
    try {
      const res = await fetch(`/api/track_order/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ section: 'medicalCheckFailed' }),
      });

      if (!res.ok) {
        const errorData = await res.json();
        throw new Error(errorData.error || 'حدث خطأ أثناء إجراء لم تجتز');
      }

      const data = await res.json();
      if (data.newOrderId) {
        setShowAlertModal({
          isOpen: true,
          message: 'تم إنشاء الطلب البديل بنجاح، سيتم توجيهك إليه الآن.',
        });
        setTimeout(() => {
          router.push(`/admin/track_order/${data.newOrderId}`);
        }, 2000);
      }
    } catch (error: any) {
      console.error('Error handling medical check failed:', error);
      setShowErrorModal({
        isOpen: true,
        title: 'خطأ',
        message: error.message || 'حدث خطأ أثناء الاتصال بالخادم',
      });
    } finally {
      setUpdating(false);
    }
  };

  const handleStatusUpdate = async (field: string, value: boolean) => {
    const fieldName = fieldNames[field] || field;
    
    // التحقق من رقم عقد إدارة المكاتب عند تأكيد الموافقة فقط (value === true)
    if(field === 'officeLinkApproval' && value === true){
      if(!orderData?.officeLinkInfo?.internalMusanedContract || orderData?.officeLinkInfo?.internalMusanedContract.trim() === '' || orderData?.officeLinkInfo?.internalMusanedContract === 'N/A'){
          setShowErrorModal({
            isOpen: true,
            title: 'خطأ في تحديث الحالة',
            message: 'رقم عقد إدارة المكاتب مطلوب',
          });
          return;
      }
      // التحقق من رقم التأشيرة وتاريخ العقد
      if(!orderData?.officeLinkInfo?.visaNumber || orderData?.officeLinkInfo?.visaNumber.trim() === '' || orderData?.officeLinkInfo?.visaNumber === 'N/A'){
          setShowErrorModal({
            isOpen: true,
            title: 'خطأ في تحديث الحالة',
            message: 'رقم التأشيرة مطلوب',
          });
          return;
      }
      if(!orderData?.officeLinkInfo?.musanedDate || orderData?.officeLinkInfo?.musanedDate.trim() === '' || orderData?.officeLinkInfo?.musanedDate === 'N/A'){
          setShowErrorModal({
            isOpen: true,
            title: 'خطأ في تحديث الحالة',
            message: 'تاريخ العقد مطلوب',
          });
          return;
      }
      if (!isOfficeContractMusanedDateAllowed(orderData.officeLinkInfo.musanedDate)) {
        setShowErrorModal({
          isOpen: true,
          title: 'خطأ في تحديث الحالة',
          message: 'تاريخ العقد يجب أن يكون اليوم أو تاريخاً سابقاً، ولا يُقبل تاريخ مستقبلي',
        });
        return;
      }
    }

    // التحقق من رقم عقد مساند التوثيق عند تأكيد الموافقة فقط (value === true)
    if(field === 'externalOfficeApproval' && value === true){
      if(!orderData?.externalOfficeInfo?.externalMusanedContract || orderData?.externalOfficeInfo?.externalMusanedContract.trim() === '' || orderData?.externalOfficeInfo?.externalMusanedContract === 'N/A'){
          setShowErrorModal({
            isOpen: true,
            title: 'خطأ في تحديث الحالة',
            message: 'رقم عقد مساند التوثيق مطلوب',
          }); 
          return;
       }
     }
    setShowConfirmModal({
      isOpen: true,
      title: 'تحديث الحالة',
      message: `هل أنت متأكد من تحديث حالة ${fieldName}؟`,
      onConfirm: async () => {
        setUpdating(true);
        try {
          const res = await fetch(`/api/track_order/${id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ field, value }),
          });

          if (!res.ok) {
            const errorData = await res.json();
            throw new Error(errorData.error || 'فشل في تحديث الحالة');
          }
          // await fetchOrderData();
          setShowAlertModal({
            isOpen: true,
            message: 'تم تحديث الحالة بنجاح',
          });
        } catch (error: any) {
          console.error('Error updating status:', error);
    
          setShowErrorModal({
            isOpen: true,
            title: 'خطأ في تحديث الحالة',
            message: error.message || 'حدث خطأ أثناء تحديث الحالة',
          });
    
        } finally {
    
          setUpdating(false);
          await fetchOrderData(); // تحديث البيانات بعد التحديث
        }
      },
    });
    };
  const checknationalid = async (nationalId: string)=>{
    const res = await fetch(`/api/checkNationaliiduniquness`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nationalId }),
    });
    const data = await res.json();
   
   
    return data.exists;
  }




  const handleSaveEdits = (section: string, updatedData: Record<string, string>) => {
    // التحقق من رقم الهاتف في قسم معلومات العميل
    if (section === 'clientInfo' && updatedData['رقم الهاتف']) {
      const phone = updatedData['رقم الهاتف'].trim();
      
      // التحقق فقط إذا كان الرقم غير فارغ وليس 'N/A'
      if (phone && phone !== 'N/A' && phone !== '') {
        // التحقق من أن الرقم يحتوي على أرقام فقط
        if (!/^\d+$/.test(phone)) {
          setShowErrorModal({
            isOpen: true,
            title: 'خطأ في التحقق',
            message: 'رقم الهاتف يجب أن يحتوي على أرقام فقط',
          });
          return Promise.reject(new Error('validation error'));
        }
        
        // التحقق من أن الرقم يبدأ بـ 05
        if (!phone.startsWith('05')) {
          setShowErrorModal({
            isOpen: true,
            title: 'خطأ في التحقق',
            message: 'رقم الهاتف يجب أن يبدأ بـ 05',
          });
          return Promise.reject(new Error('validation error'));
        }
        
        // التحقق من أن الرقم 9 أو 10 أرقام
        if (phone.length !== 10) {
          setShowErrorModal({
            isOpen: true,
            title: 'خطأ في التحقق',
            message: 'رقم الهاتف يجب أن يكون إجمالي الأرقام 10 أرقام',
          });
          return Promise.reject(new Error('validation error'));
        }
      }
    }

    // التحقق من هوية العميل في قسم الربط مع إدارة المكاتب
    if (section === 'officeLinkInfo' && updatedData['هوية العميل']) {
      const nationalId = updatedData['هوية العميل'].trim();
        // التحقق من أن الهوية تحتوي على أرقام فقط
        if (!/^\d+$/.test(nationalId)) {
          setShowErrorModal({
            isOpen: true,
            title: 'خطأ في التحقق',
            message: 'هوية العميل يجب أن تحتوي على أرقام فقط',
          });
          return Promise.reject(new Error('validation error'));
        }

      const originalNationalId = orderData?.officeLinkInfo?.nationalId?.trim() || '';
      
      // التحقق فقط إذا كان الرقم غير فارغ وليس 'N/A' ومختلف عن القيمة الأصلية
      if (nationalId && nationalId !== 'N/A' && nationalId !== '' && nationalId !== originalNationalId) {
        return checknationalid(nationalId).then((exists) => {
          if (exists) {
            setShowErrorModal({
              isOpen: true,
              title: 'خطأ في التحقق',
              message: 'هوية العميل متسجلة مسبقا',
            });
            void fetchOrderData();
            throw new Error('validation error');
          }
          return proceedWithSaving();
        });
      }
    }

    // التحقق من رقم عقد إدارة المكاتب في قسم الربط مع إدارة المكاتب
    if (section === 'officeLinkInfo' && updatedData['رقم عقد إدارة المكاتب']) {
      const contract = updatedData['رقم عقد إدارة المكاتب'].trim();
      
      // التحقق فقط إذا كان الرقم غير فارغ وليس 'N/A'
      if (contract && contract !== 'N/A' && contract !== '') {
        // التحقق من أن الرقم يحتوي على أرقام فقط
        if (!/^\d+$/.test(contract)) {
          setShowErrorModal({
            isOpen: true,
            title: 'خطأ في التحقق',
            message: 'رقم العقد يجب أن يحتوي على أرقام فقط',
          });
          return Promise.reject(new Error('validation error'));
        }
      }
    }

    if (section === 'officeLinkInfo' && Object.prototype.hasOwnProperty.call(updatedData, 'تاريخ العقد')) {
      const raw = String(updatedData['تاريخ العقد'] ?? '').trim();
      if (raw && raw !== 'N/A') {
        if (!isOfficeContractMusanedDateAllowed(raw)) {
          setShowErrorModal({
            isOpen: true,
            title: 'خطأ في التحقق',
            message: 'تاريخ العقد يجب أن يكون اليوم أو تاريخاً سابقاً، ولا يُقبل تاريخ مستقبلي',
          });
          return Promise.reject(new Error('validation error'));
        }
      }
    }

    // التحقق من رقم عقد مساند التوثيق في قسم المكتب الخارجي
    if (section === 'externalOfficeInfo' && updatedData['رقم عقد مساند التوثيق']) {
      const contract = updatedData['رقم عقد مساند التوثيق'].trim();
      
      if (contract && contract !== 'N/A' && contract !== '') {
        if (!/^\d+$/.test(contract)) {
          setShowErrorModal({
            isOpen: true,
            title: 'خطأ في التحقق',
            message: 'رقم عقد مساند التوثيق يجب أن يحتوي على أرقام فقط',
          });
          return Promise.reject(new Error('validation error'));
        }
        
        if (!contract.startsWith('20')) {
          setShowErrorModal({
            isOpen: true,
            title: 'خطأ في التحقق',
            message: 'رقم عقد مساند التوثيق يجب أن يبدأ بـ 20',
          });
          return Promise.reject(new Error('validation error'));
        }
        
        if (contract.length !== 10) {
          setShowErrorModal({
            isOpen: true,
            title: 'خطأ في التحقق',
            message: 'رقم عقد مساند التوثيق يجب أن يكون 10 أرقام',
          });
          return Promise.reject(new Error('validation error'));
        }
      }
    }
    // التحقق من تاريخ ووقت الوصول والمغادرة في قسم الوجهات
    if (section === 'destinations') {
      const departureDate = updatedData['تاريخ ووقت المغادرة_date'] || (updatedData.departureDateTime ? updatedData.departureDateTime.split(' ')[0] : undefined);
      const arrivalDate = updatedData['تاريخ ووقت الوصول_date'] || (updatedData.arrivalDateTime ? updatedData.arrivalDateTime.split(' ')[0] : undefined);

      if (!departureDate || departureDate.trim() === '' || !arrivalDate || arrivalDate.trim() === '') {
        setShowErrorModal({
          isOpen: true,
          title: 'حقل مطلوب',
          message: 'يجب تحديد تاريخ المغادرة وتاريخ الوصول لحفظ التذكرة وجعلها تظهر في قائمة الوصول.',
        });
        return Promise.reject(new Error('validation error'));
      }

      const departureDateTime = updatedData['تاريخ ووقت المغادرة'] || updatedData.departureDateTime;
      const arrivalDateTime = updatedData['تاريخ ووقت الوصول'] || updatedData.arrivalDateTime;
      
      // التحقق من أن كلا التاريخين موجودان
      if (departureDateTime && arrivalDateTime) {
        const departureDateObj = new Date(departureDateTime);
        const arrivalDateObj = new Date(arrivalDateTime);
        
        // التحقق من أن التواريخ صحيحة
        if (!isNaN(departureDateObj.getTime()) && !isNaN(arrivalDateObj.getTime())) {
          // التحقق من أن تاريخ الوصول لا يسبق تاريخ المغادرة
          if (arrivalDateObj < departureDateObj) {
            setShowErrorModal({
              isOpen: true,
              title: 'خطأ في التحقق',
              message: 'تاريخ ووقت الوصول لا يمكن أن يسبق تاريخ ووقت المغادرة',
            });
            return Promise.reject(new Error('validation error'));
          }
        }
      }
    }

    return proceedWithSaving();

    function proceedWithSaving() {
      return new Promise<void>((resolve, reject) => {
        setShowConfirmModal({
          isOpen: true,
          title: 'حفظ التعديلات',
          message: 'هل أنت متأكد من حفظ التعديلات؟',
          onConfirm: async () => {
            setUpdating(true);
            try {
              let dataToSend: Record<string, string | undefined> = { ...updatedData };
              // في قسم الوجهات: رفع الملف المعلّق مع البيانات في طلب واحد
              if (section === 'destinations' && destinationsPendingFile) {
                const presignedRes = await fetch(`/api/upload-presigned-url/${id}`);
                if (!presignedRes.ok) throw new Error('فشل في الحصول على رابط الرفع');
                const { url, filePath } = await presignedRes.json();
                const uploadRes = await fetch(url, {
                  method: 'PUT',
                  body: destinationsPendingFile,
                  headers: {
                    'Content-Type': 'application/pdf',
                    'x-amz-acl': 'public-read',
                  },
                });
                if (!uploadRes.ok) throw new Error('فشل في رفع الملف');
                dataToSend.ticketFile = filePath;
                setDestinationsPendingFile(null);
              }

              // توحيد صيغة التاريخ من جهة العميل إلى YYYY-MM-DD
              if (section === 'destinations') {
                if (pendingDeliveryOfficer !== null) {
                  dataToSend.deliveryOfficer = pendingDeliveryOfficer;
                }
                if (dataToSend['تاريخ ووقت المغادرة_date']) {
                  dataToSend['تاريخ ووقت المغادرة_date'] = formatDateToYMD(dataToSend['تاريخ ووقت المغادرة_date']);
                }
                if (dataToSend['تاريخ ووقت الوصول_date']) {
                  dataToSend['تاريخ ووقت الوصول_date'] = formatDateToYMD(dataToSend['تاريخ ووقت الوصول_date']);
                }
              }

              // إذا تم استخراج بيانات التذكرة وبانتظار الحفظ، نقوم بحفظها الآن في جدول تفاصيل التذاكر
              if (section === 'destinations' && extractedTicketDetails) {
                const ticketFileUrl = dataToSend.ticketFile || orderData?.ticketUpload?.files || '';
                const cleaned = omitTicketAutoFields(extractedTicketDetails);

                // توحيد صيغة تواريخ تفاصيل التذكرة إلى YYYY-MM-DD لتوافق شروط السيرفر
                if (cleaned.departure_date) cleaned.departure_date = formatDateToYMD(cleaned.departure_date);
                if (cleaned.arrival_date) cleaned.arrival_date = formatDateToYMD(cleaned.arrival_date);

                const saveRes = await fetch(
                  `/api/track_order/${encodeURIComponent(String(id))}/tickets-details`,
                  {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    credentials: 'include',
                    body: JSON.stringify({
                      tickets_details: cleaned,
                      ticketFile: ticketFileUrl,
                    }),
                  }
                );
                if (!saveRes.ok) {
                  console.error('Failed to log tickets-details database entry');
                }
              }

              const res = await fetch(`/api/track_order/${id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ section, updatedData: dataToSend }),
              });

              if (!res.ok) {
                const errorData = await res.json();
                throw new Error(errorData.error || 'فشل في حفظ التعديلات');
              }

              // Reset temporary parent states only after successful PATCH save
              if (section === 'destinations') {
                if (extractedTicketDetails) {
                  setExtractedTicketDetails(null);
                  setDestinationsExternalFormData(undefined);
                }
                setPendingDeliveryOfficer(null);
              }

              await fetchOrderData();
              setShowAlertModal({
                isOpen: true,
                message: 'تم حفظ التعديلات بنجاح',
              });
              resolve();
            } catch (error: any) {
              console.error('Error saving edits:', error);
              setShowErrorModal({
                isOpen: true,
                title: 'خطأ في حفظ التعديلات',
                message: error.message || 'حدث خطأ أثناء حفظ التعديلات',
              });
              reject(error);
            } finally {
              await fetchOrderData();
              setUpdating(false);
            }
          },
          onCancel: () => {
            reject(new Error('canceled'));
          }
        });
      });
    }
  };

  const runTicketDataExtraction = async (file: File) => {
    setTicketExtractPromptOpen(false);
    setTicketExtracting(true);
    try {
      const formData = new FormData();
      formData.append('image', file, file.name);

      const res = await fetch(TICKET_EXTRACT_API_URL, {
        method: 'POST',
        body: formData,
      });
      let json: Record<string, unknown> = {};
      try {
        json = (await res.json()) as Record<string, unknown>;
      } catch {
        /* ignore */
      }
      if (!res.ok) {
        const msg =
          (typeof json.error === 'string' && json.error) ||
          (typeof json.providerError === 'string' && json.providerError) ||
          'فشل استخراج بيانات التذكرة';
        throw new Error(msg);
      }
      const rawDetails = json.tickets_details;
      const details =
        rawDetails != null && typeof rawDetails === 'object' && !Array.isArray(rawDetails)
          ? (rawDetails as Record<string, unknown>)
          : null;
      if (!details) {
        throw new Error('استجابة غير صالحة: لا توجد tickets_details');
      }

      // Map details to the info card's external form data format
      const externalData: Record<string, string> = {};
      if (details.departure_airport) {
        externalData['مدينة المغادرة'] = resolveIataCity(String(details.departure_airport));
      }
      if (details.arrival_airport) {
        externalData['مدينة الوصول'] = resolveIataCity(String(details.arrival_airport));
      }


      if (details.departure_date) {
        externalData['تاريخ ووقت المغادرة_date'] = formatDateToYMD(details.departure_date);
      }
      if (details.departure_time) {
        externalData['تاريخ ووقت المغادرة_time'] = convert12hTo24h(String(details.departure_time));
      }
      if (details.arrival_date) {
        externalData['تاريخ ووقت الوصول_date'] = formatDateToYMD(details.arrival_date);
      }
      if (details.arrival_time) {
        externalData['تاريخ ووقت الوصول_time'] = convert12hTo24h(String(details.arrival_time));
      }

      setDestinationsExternalFormData(externalData);
      setExtractedTicketDetails(details);

      setShowAlertModal({
        isOpen: true,
        message: 'تم استخراج بيانات التذكرة وتعبئتها في الحقول بنجاح. اضغط «حفظ» لحفظ البيانات.',
      });
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : 'حدث خطأ أثناء استخراج بيانات التذكرة';
      setShowErrorModal({
        isOpen: true,
        title: 'استخراج التذكرة',
        message,
      });
    } finally {
      setTicketExtracting(false);
    }
  };

  const closeTicketExtractResultModal = () => {
    setTicketExtractResultModal({
      open: false,
      recordId: null,
      ticketFileUrl: null,
      saveError: null,
      form: emptyTicketExtractForm(),
      savingEdit: false,
    });
  };

  const updateTicketExtractForm = (key: keyof TicketExtractFormFields, value: string) => {
    setTicketExtractResultModal((m) => ({
      ...m,
      form: { ...m.form, [key]: value },
    }));
  };

  const handleSaveTicketExtractEdits = async () => {
    const rawId = Array.isArray(id) ? id[0] : id;
    if (rawId == null || String(rawId).trim() === '') return;
    const { recordId, form, ticketFileUrl } = ticketExtractResultModal;
    setTicketExtractResultModal((m) => ({ ...m, savingEdit: true }));
    try {
      if (recordId != null) {
        const res = await fetch(
          `/api/track_order/${encodeURIComponent(String(rawId))}/tickets-details`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({
              id: recordId,
              ...form,
              ...(ticketFileUrl ? { ticketFile: ticketFileUrl } : {}),
            }),
          }
        );
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) {
          throw new Error(typeof j.error === 'string' ? j.error : 'فشل تحديث البيانات');
        }
        setShowAlertModal({ isOpen: true, message: 'تم تحديث بيانات التذكرة' });
        const refreshRes = await fetch(`/api/track_order/${encodeURIComponent(String(rawId))}`);
        if (refreshRes.ok) setOrderData(await refreshRes.json());
      } else if (ticketFileUrl) {
        const res = await fetch(
          `/api/track_order/${encodeURIComponent(String(rawId))}/tickets-details`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({
              tickets_details: { ...form },
              ticketFile: ticketFileUrl,
            }),
          }
        );
        const j = (await res.json().catch(() => ({}))) as {
          error?: string;
          tickets_details?: { id?: number };
        };
        if (!res.ok) {
          throw new Error(typeof j.error === 'string' ? j.error : 'فشل حفظ البيانات');
        }
        const nid = typeof j.tickets_details?.id === 'number' ? j.tickets_details.id : null;
        setTicketExtractResultModal((m) => ({
          ...m,
          recordId: nid,
          saveError: null,
        }));
        setShowAlertModal({ isOpen: true, message: 'تم حفظ بيانات التذكرة' });
        const refreshRes = await fetch(`/api/track_order/${encodeURIComponent(String(rawId))}`);
        if (refreshRes.ok) setOrderData(await refreshRes.json());
      } else {
        setShowErrorModal({
          isOpen: true,
          title: 'حفظ',
          message: 'لا يمكن الحفظ: لم يُنشأ سجل بعد أو رابط ملف التذكرة غير متوفر.',
        });
      }
    } catch (e: unknown) {
      setShowErrorModal({
        isOpen: true,
        title: 'خطأ',
        message: e instanceof Error ? e.message : 'حدث خطأ',
      });
    } finally {
      setTicketExtractResultModal((m) => ({ ...m, savingEdit: false }));
    }
  };

  const handleDeleteTicketRow = (ticketId: number) => {
    const rawId = Array.isArray(id) ? id[0] : id;
    if (rawId == null || String(rawId).trim() === '') return;
    setShowConfirmModal({
      isOpen: true,
      title: 'حذف سجل التذكرة',
      message: 'هل أنت متأكد من حذف سجل التذكرة من قاعدة البيانات؟',
      onConfirm: async () => {
        setUpdating(true);
        try {
          const qs = new URLSearchParams({ order_id: String(rawId) });
          const res = await fetch(`/api/tickets-details/${ticketId}?${qs.toString()}`, {
            method: 'DELETE',
            credentials: 'include',
          });
          const j = (await res.json().catch(() => ({}))) as { error?: string };
          if (!res.ok) {
            throw new Error(typeof j.error === 'string' ? j.error : 'فشل الحذف');
          }
          await fetchOrderData();
          setShowAlertModal({ isOpen: true, message: 'تم حذف سجل التذكرة' });
        } catch (e: unknown) {
          setShowErrorModal({
            isOpen: true,
            title: 'خطأ في الحذف',
            message: e instanceof Error ? e.message : 'حدث خطأ',
          });
        } finally {
          setUpdating(false);
        }
      },
    });
  };

  const handleCancelContract = async () => {
    setCancellationReason('');
    const d = new Date();
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    setCancellationDateTime(d.toISOString().slice(0, 16));
    setShowCancelModal(true);
  };

  const handleConfirmCancel = async () => {
    if (!cancellationReason.trim()) {
      setShowErrorModal({
        isOpen: true,
        title: 'خطأ',
        message: 'يرجى إدخال سبب الإلغاء',
      });
      return;
    }

    if (!cancellationDateTime.trim()) {
      setShowErrorModal({
        isOpen: true,
        title: 'خطأ',
        message: 'يرجى إدخال تاريخ ووقت الإلغاء',
      });
      return;
    }

    const cancellationDateParsed = new Date(cancellationDateTime);
    if (Number.isNaN(cancellationDateParsed.getTime())) {
      setShowErrorModal({
        isOpen: true,
        title: 'خطأ',
        message: 'تاريخ الإلغاء غير صالح',
      });
      return;
    }

    setUpdating(true);
    try {
      const res = await fetch(`/api/cancelbookingprisma`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
        HomeMaidId: orderData?.homemaidInfo?.id,
        id: id,
        ReasonOfCancellation: cancellationReason,
        clientID: orderData?.clientInfo?.id,
        CancellationDate: cancellationDateParsed.toISOString(),
        }),
      });

      if (!res.ok) {
        const errorData = await res.json();
        throw new Error(errorData.error || 'فشل في إلغاء العقد');
      }
      setShowCancelModal(false);
      setCancellationReason('');
      setCancellationDateTime('');
      router.push('/admin/neworders');
    } catch (error: any) {
      console.error('Error cancelling contract:', error);
      setShowErrorModal({
        isOpen: true,
        title: 'خطأ في إلغاء العقد',
        message: error.message || 'حدث خطأ أثناء إلغاء العقد',
      });
    } finally {
      setUpdating(false);
    }
  };

  const handleChangeHomemaid = () => {
    setShowConfirmModal({
      isOpen: true,
      title: 'تغيير العاملة',
      message: 'هل أنت متأكد من تغيير العاملة؟',
      onConfirm: () => {
        if (orderData?.homemaidInfo) {
          setNewHomemaidData({
            id: orderData.homemaidInfo.id || '',
            name: orderData.homemaidInfo.name || '',
            passportNumber: orderData.homemaidInfo.passportNumber || '',
            nationality: orderData.homemaidInfo.nationality || '',
            externalOffice: orderData.homemaidInfo.externalOffice || '',
          });
          const currentHomemaid = homemaids.find((h) => h.Name === orderData.homemaidInfo.name);
          setSelectedHomemaid(currentHomemaid ? { value: currentHomemaid.id, label: currentHomemaid.Name } : null);
        }
        setShowChangeHomemaidModal(true);
      },
    });
  };

  const getInitialAccountingPaymentMethod = (totalStr: string, paidStr: string): 'cash' | 'two-installments' | 'three-installments' | 'custom' => {
    const rawMethod = String(orderData?.PaymentMethod || '').trim().toLowerCase();
    const inst = orderData?.Installments;
    if (rawMethod === 'three-installments' || rawMethod === 'ثلاث دفعات' || rawMethod === 'ثلاثة دفعات' || inst === 3) {
      return 'three-installments';
    }
    if (rawMethod === 'two-installments' || rawMethod === 'دفعتين' || rawMethod === 'دفعتان' || inst === 2) {
      return 'two-installments';
    }
    if (rawMethod === 'custom') {
      return 'custom';
    }
    if (rawMethod === 'cash' || rawMethod === 'كاش' || rawMethod === 'دفعة واحدة' || inst === 1) {
      return 'cash';
    }
    const tot = Number(totalStr) || 0;
    const pd = Number(paidStr) || 0;
    if (tot > 0 && pd > 0 && tot - pd > 0) {
      return 'two-installments';
    }
    return 'cash';
  };

  const openCreateAccountingModal = () => {
    setIsAccountingEditMode(false);
    const total = orderData?.totalAmount != null ? String(orderData.totalAmount) : ((orderData as any)?.Total != null ? String((orderData as any).Total) : '');
    const paid = orderData?.paidAmount != null ? String(orderData.paidAmount) : ((orderData as any)?.paid != null ? String((orderData as any).paid) : '');
    const withoutTax = orderData?.AmountWithoutTax != null ? String(orderData.AmountWithoutTax) : (total ? String(Math.round((Number(total) / 1.15) * 100) / 100) : '');
    const tax = orderData?.TaxAmount != null ? String(orderData.TaxAmount) : (total && withoutTax ? String(Math.round((Number(total) - Number(withoutTax)) * 100) / 100) : '');

    setAccountingModalTotal(total);
    setAccountingModalPaid(paid);
    setAccountingModalAmountWithoutTax(withoutTax);
    setAccountingModalTaxAmount(tax);
    setAccountingModalPaymentMethod(getInitialAccountingPaymentMethod(total, paid));
    setAccountingModalContract((orderData?.documentUpload as any)?.contract || orderData?.contract || orderData?.orderFiles?.contract || '');
    setAccountingModalOrderDocument((orderData?.documentUpload as any)?.orderDocument || orderData?.orderDocument || orderData?.orderFiles?.orderDocument || '');
    setAccountingModalErrors({});
    setShowCreateAccountingModal(true);
  };

  const openEditAccountingModal = () => {
    setIsAccountingEditMode(true);
    const total = orderData?.totalAmount != null ? String(orderData.totalAmount) : ((orderData as any)?.Total != null ? String((orderData as any).Total) : '');
    const paid = orderData?.paidAmount != null ? String(orderData.paidAmount) : ((orderData as any)?.paid != null ? String((orderData as any).paid) : '');
    const withoutTax = orderData?.AmountWithoutTax != null ? String(orderData.AmountWithoutTax) : (total ? String(Math.round((Number(total) / 1.15) * 100) / 100) : '');
    const tax = orderData?.TaxAmount != null ? String(orderData.TaxAmount) : (total && withoutTax ? String(Math.round((Number(total) - Number(withoutTax)) * 100) / 100) : '');

    setAccountingModalTotal(total);
    setAccountingModalPaid(paid);
    setAccountingModalAmountWithoutTax(withoutTax);
    setAccountingModalTaxAmount(tax);
    setAccountingModalContract((orderData?.documentUpload as any)?.contract || orderData?.contract || orderData?.orderFiles?.contract || '');
    setAccountingModalOrderDocument((orderData?.documentUpload as any)?.orderDocument || orderData?.orderDocument || orderData?.orderFiles?.orderDocument || '');
    setAccountingModalPaymentMethod(getInitialAccountingPaymentMethod(total, paid));
    setAccountingModalErrors({});
    setShowCreateAccountingModal(true);
  };

  const accountingModalRemaining = Math.max(
    0,
    (Number(accountingModalTotal) || 0) - (Number(accountingModalPaid) || 0)
  );

  const handleAccountingModalFileUpload = async (e: React.ChangeEvent<HTMLInputElement>, fileId: 'contract' | 'orderDocument') => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const file = files[0];

    if (file.size > 10 * 1024 * 1024) {
      setAccountingModalErrors((prev) => ({ ...prev, [fileId]: 'حجم الملف كبير جداً (الحد الأقصى 10 ميجابايت)' }));
      return;
    }

    if (fileId === 'contract') setIsUploadingAccountingContract(true);
    if (fileId === 'orderDocument') setIsUploadingAccountingOrderDoc(true);

    try {
      const res = await fetch(`/api/upload-presigned-url/${fileId}`);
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

      if (fileId === 'contract') {
        setAccountingModalContract(filePath);
        setAccountingModalErrors((prev) => ({ ...prev, contract: '' }));

        // AI Extraction
        setIsExtractingAccountingContract(true);
        try {
          const formDataUpload = new FormData();
          formDataUpload.append('image', file, file.name);

          const response = await fetch('https://aidoc.rawaes.com/api/extractcontract', {
            method: 'POST',
            body: formDataUpload,
          });

          if (response.ok) {
            const aiRes = await response.json();
            if (aiRes) {
              if (aiRes.amount_without_tax !== undefined && aiRes.tax_amount !== undefined) {
                const withoutTax = Number(aiRes.amount_without_tax);
                const tax = Number(aiRes.tax_amount);
                if (!isNaN(withoutTax) && !isNaN(tax)) {
                  const extractedAmount = withoutTax + tax;
                  if (extractedAmount > 0) {
                    setAccountingModalTotal(String(extractedAmount));
                    setAccountingModalAmountWithoutTax(String(withoutTax));
                    setAccountingModalTaxAmount(String(tax));
                    if (accountingModalPaymentMethod === 'cash') {
                      setAccountingModalPaid(String(extractedAmount));
                    }
                    setJustExtractedAccountingContract(true);
                    setTimeout(() => setJustExtractedAccountingContract(false), 5000);
                  }
                }
              } else if (aiRes.amount !== undefined) {
                const extractedAmount = Number(aiRes.amount);
                if (!isNaN(extractedAmount) && extractedAmount > 0) {
                  setAccountingModalTotal(String(extractedAmount));
                  const net = Math.round((extractedAmount / 1.15) * 100) / 100;
                  const vat = Math.round((extractedAmount - net) * 100) / 100;
                  setAccountingModalAmountWithoutTax(String(net));
                  setAccountingModalTaxAmount(String(vat));
                  if (accountingModalPaymentMethod === 'cash') {
                    setAccountingModalPaid(String(extractedAmount));
                  }
                  setJustExtractedAccountingContract(true);
                  setTimeout(() => setJustExtractedAccountingContract(false), 5000);
                }
              }
            }
          }
        } catch (aiErr) {
          console.error('Error extracting amount from contract:', aiErr);
          setAccountingModalErrors(prev => ({ ...prev, contract: 'تعذر استخراج المبالغ بالذكاء الاصطناعي، يرجى إدخالها يدوياً' }));
        } finally {
          setIsExtractingAccountingContract(false);
        }
      } else {
        setAccountingModalOrderDocument(filePath);
        setAccountingModalErrors((prev) => ({ ...prev, orderDocument: '' }));
      }
    } catch (err: any) {
      console.error('Upload error:', err);
      setAccountingModalErrors((prev) => ({ ...prev, [fileId]: err.message || 'حدث خطأ أثناء رفع الملف' }));
    } finally {
      if (fileId === 'contract') setIsUploadingAccountingContract(false);
      if (fileId === 'orderDocument') setIsUploadingAccountingOrderDoc(false);
      if (e.target) e.target.value = '';
    }
  };

  const handleCreateAccountingRecords = async () => {
    const totalNum = accountingModalTotal.trim() ? Number(accountingModalTotal) : undefined;
    if (accountingModalTotal.trim() && (totalNum == null || Number.isNaN(totalNum) || (totalNum as number) <= 0)) {
      setShowErrorModal({
        isOpen: true,
        title: isAccountingEditMode ? 'تعديل السجلات المحاسبية' : 'إنشاء السجلات المحاسبية',
        message: 'المبلغ المطلوب يجب أن يكون رقماً أكبر من صفر',
      });
      return;
    }
    const paidNum = accountingModalPaid.trim() ? Number(accountingModalPaid) : undefined;
    if (accountingModalPaid.trim() && (paidNum == null || Number.isNaN(paidNum) || (paidNum as number) < 0)) {
      setShowErrorModal({
        isOpen: true,
        title: isAccountingEditMode ? 'تعديل السجلات المحاسبية' : 'إنشاء السجلات المحاسبية',
        message: 'المبلغ المدفوع يجب أن يكون رقماً غير سالب',
      });
      return;
    }

    if (accountingModalPaymentMethod !== 'cash' && !accountingModalOrderDocument) {
      setAccountingModalErrors(prev => ({ ...prev, orderDocument: 'ملف سند الأمر مطلوب لطرق الدفع المقسمة' }));
      return;
    }

    const withoutTaxNum = accountingModalAmountWithoutTax.trim() ? Number(accountingModalAmountWithoutTax) : undefined;
    const taxNum = accountingModalTaxAmount.trim() ? Number(accountingModalTaxAmount) : undefined;

    if (!id) return;
    setShowCreateAccountingModal(false);
    setUpdating(true);
    try {
      const res = await fetch('/api/client-accounts/create-from-order', {
        method: isAccountingEditMode ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: id,
          ...(totalNum != null && !Number.isNaN(totalNum) && { total: totalNum }),
          ...(paidNum != null && !Number.isNaN(paidNum) && { paid: paidNum }),
          ...(withoutTaxNum != null && !Number.isNaN(withoutTaxNum) && { amountWithoutTax: withoutTaxNum }),
          ...(taxNum != null && !Number.isNaN(taxNum) && { taxAmount: taxNum }),
          ...(accountingModalContract && { contract: accountingModalContract }),
          ...(accountingModalOrderDocument && { orderDocument: accountingModalOrderDocument }),
          paymentMethod: accountingModalPaymentMethod,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setShowErrorModal({
          isOpen: true,
          title: isAccountingEditMode ? 'تعديل السجلات المحاسبية' : 'إنشاء السجلات المحاسبية',
          message: data.message || 'حدث خطأ أثناء حفظ السجلات المحاسبية',
        });
        return;
      }
      setShowAlertModal({
        isOpen: true,
        message: data.message || (isAccountingEditMode ? 'تم تعديل السجلات المحاسبية بنجاح' : 'تم إنشاء السجلات المحاسبية بنجاح'),
      });
      fetchOrderData();
    } catch (err: any) {
      setShowErrorModal({
        isOpen: true,
        title: isAccountingEditMode ? 'تعديل السجلات المحاسبية' : 'إنشاء السجلات المحاسبية',
        message: err?.message || 'حدث خطأ غير متوقع',
      });
    } finally {
      setUpdating(false);
    }
  };

  const handleHomemaidSelect = (selectedOption: { value: string; label: string } | null) => {
    setSelectedHomemaid(selectedOption);
    if (selectedOption) {
      const selectedHomemaid = homemaids.find((h) => h.id === selectedOption.value);
      if (selectedHomemaid) {
        setNewHomemaidData({
          id: selectedHomemaid.id,
          name: selectedHomemaid.Name || '',
          passportNumber: selectedHomemaid.Passportnumber || '',
          nationality: selectedHomemaid.office.Country || '',
          externalOffice: selectedHomemaid.office?.office || '',
        });
      }
    } else {
      setNewHomemaidData({
        name: '',
        id: '',
        passportNumber: '',
        nationality: '',
        externalOffice: '',
      });
    }
  };
  const proceedSaveHomemaidChange = async () => {
    setShowUnfitChangeModal(false);
    setUpdating(true);
    try {
      const res = await fetch(`/api/track_order/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          section: 'homemaidInfo',
          updatedData: newHomemaidData,
        }),
      });

      if (!res.ok) {
        const errorData = await res.json();
        throw new Error(errorData.error || 'فشل في تغيير العاملة');
      }

      await fetchOrderData();
      setShowChangeHomemaidModal(false);
      setShowAlertModal({
        isOpen: true,
        message: 'تم تغيير العاملة بنجاح',
      });
    } catch (error: any) {
      console.error('Error changing homemaid:', error);
      setShowChangeHomemaidModal(false);
      setShowErrorModal({
        isOpen: true,
        title: 'خطأ في تغيير العاملة',
        message: error.message || 'حدث خطأ أثناء تغيير العاملة',
      });
    } finally {
      setUpdating(false);
    }
  };

  const handleSaveHomemaidChange = async () => {
    if (!newHomemaidData.name.trim()) {
      setShowAlertModal({
        isOpen: true,
        message: 'يرجى إدخال اسم العاملة',
      });
      return;
    }

    const selectedObj = homemaids.find((h) => String(h.id) === String(newHomemaidData.id));
    if (selectedObj && ((selectedObj as any).bookingstatus === 'غير لائقة طبيا' || (selectedObj as any).bookingstatus === 'غير لائقة طبياً')) {
      setUnfitHomemaidForChange(selectedObj);
      setShowUnfitChangeModal(true);
      return;
    }

    proceedSaveHomemaidChange();
  };

  const handleSaveDeliveryDetails = async () => {
    // التحقق من أن تاريخ ووقت الاستلام مطلوبان
    const errors: Record<string, string> = {};
    if (!deliveryDetails.deliveryDate || deliveryDetails.deliveryDate.trim() === '') {
      errors.deliveryDate = 'تاريخ الاستلام مطلوب';
    }
    if (!deliveryDetails.deliveryTime || deliveryDetails.deliveryTime.trim() === '') {
      errors.deliveryTime = 'وقت الاستلام مطلوب';
    }

    if (Object.keys(errors).length > 0) {
      setDeliveryDetailsErrors(errors);
      return;
    }

    // مسح الأخطاء إذا كانت البيانات صحيحة
    setDeliveryDetailsErrors({});
    setUpdating(true);
    try {
      const res = await fetch(`/api/track_order/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          section: 'deliveryDetails',
          updatedData: deliveryDetails,
        }),
      });

      if (!res.ok) {
        const errorData = await res.json();
        throw new Error(errorData.error || 'فشل في حفظ بيانات الاستلام');
      }

      await fetchOrderData();
      setIsDeliveryDetailsEditMode(false); // إغلاق وضع التعديل بعد الحفظ
      setShowAlertModal({
        isOpen: true,
        message: 'تم حفظ بيانات الاستلام بنجاح',
      });
    } catch (error: any) {
      console.error('Error saving delivery details:', error);
      setShowErrorModal({
        isOpen: true,
        title: 'خطأ في حفظ بيانات الاستلام',
        message: error.message || 'حدث خطأ أثناء حفظ بيانات الاستلام',
      });
    } finally {
      setUpdating(false);
    }
  };

  const handleDeleteDeliveryFile = async () => {
    if (!orderData?.deliveryDetails?.deliveryFile && !deliveryDetails.deliveryFile) return;

    setShowConfirmModal({
      isOpen: true,
      title: 'حذف ملف الاستلام',
      message: 'هل أنت متأكد من حذف ملف الاستلام؟',
      onConfirm: async () => {
        setUpdating(true);
        try {
          // Update local state immediately for better UX
          setDeliveryDetails((prev) => ({ ...prev, deliveryFile: null }));

          const res = await fetch(`/api/track_order/${id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              section: 'deliveryDetails',
              updatedData: { deliveryFile: null },
            }),
          });

          if (!res.ok) {
            const errorData = await res.json().catch(() => ({}));
            throw new Error((errorData as any)?.error || 'فشل في حذف ملف الاستلام');
          }

          await fetchOrderData();
          setShowAlertModal({ isOpen: true, message: 'تم حذف ملف الاستلام بنجاح' });
        } catch (error: any) {
          console.error('Error deleting delivery file:', error);
          setShowErrorModal({
            isOpen: true,
            title: 'خطأ في حذف الملف',
            message: error.message || 'حدث خطأ أثناء حذف ملف الاستلام',
          });
        } finally {
          setUpdating(false);
        }
      },
    });
  };

  // Format homemaids for react-select, filtered by cancelled order nationality if available
  let filteredHomemaids = orderData?.cancelledOrderNationality
    ? homemaids.filter((h: any) => h.Nationalitycopy === orderData.cancelledOrderNationality)
    : homemaids;

  if (homemaidSearchQuery.trim() !== '') {
    const query = homemaidSearchQuery.toLowerCase().trim();
    filteredHomemaids = filteredHomemaids.filter((h: any) => 
      h.Name?.toLowerCase().includes(query) ||
      h.Passportnumber?.toLowerCase().includes(query) ||
      h.id?.toString().includes(query)
    );
  }

  const homemaidOptions = filteredHomemaids.map((homemaid) => ({
    value: homemaid.id,
    label: homemaid.Name,
  }));

  // Handle step click to scroll to corresponding section
  const handleStepClick = (stepIndex: number) => {
    setCurrentStep(stepIndex);
    
    // Map step indices to section IDs - يجب أن يتطابق مع ترتيب steps في OrderStepper
    const stepToSectionMap: { [key: number]: string } = {
      0: 'office-link-info',          // الربط مع إدارة المكاتب
      1: 'external-office-info',       // المكتب الخارجي
      2: 'external-office-approval',   // موافقة المكتب الخارجي
      3: 'medical-check',              // الفحص الطبي
      4: 'foreign-labor-approval',     // موافقة وزارة العمل الأجنبية
      5: 'agency-payment',             // دفع الوكالة
      6: 'saudi-embassy-approval',      // موافقة السفارة
      7: 'visa-issuance',               // إصدار التأشيرة
      8: 'travel-permit',               // تصريح السفر
      9: 'destinations',                // الوجهات
      10: 'receipt'                     // الاستلام
    };

    const sectionId = stepToSectionMap[stepIndex];
    if (sectionId) {
      const element = document.getElementById(sectionId);
      if (element) {
        element.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  };

  if (loading) {
    return (
      <Layout>
        <div className="min-h-screen font-tajawal flex justify-center items-center" dir="rtl">
          <div className="flex justify-center items-center py-8">
                    <div className="animate-spin rounded-full h-16 w-16 border-b-2 border-teal-900"></div>
                    <span className="mr-2 text-teal-900">جاري التحميل...</span>
                  </div>
        </div>
      </Layout>
    );
  }

  if (error || !orderData) {
    return (
      <Layout>
        <OrderNotFound 
          orderId={id} 
          errorMessage={error} 
          onRetry={fetchOrderData} 
        />
      </Layout>
    );
  }

  // --- Confirm Modal Component ---
  const ConfirmModal = () => {
    if (!showConfirmModal.isOpen) return null;

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50">
        <div
          className="bg-white rounded-lg shadow-lg w-11/12 md:w-1/3 p-6"
          onClick={(e) => e.stopPropagation()}
        >
          <h3 className={`text-lg font-bold mb-2 text-right ${showConfirmModal.isWarning ? 'text-red-600' : 'text-gray-900'}`}>{showConfirmModal.title}</h3>
          <p className="text-gray-700 mb-6 text-right">{showConfirmModal.message}</p>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              className="px-4 py-2 border border-gray-300 text-gray-700 rounded-md hover:bg-gray-50"
              onClick={() => {
                if (showConfirmModal.onCancel) showConfirmModal.onCancel();
                setShowConfirmModal({ ...showConfirmModal, isOpen: false });
              }}
            >
              إلغاء
            </button>
            <button
              type="button"
              className={`px-4 py-2 text-white rounded-md ${showConfirmModal.isWarning ? 'bg-red-600 hover:bg-red-700' : 'bg-teal-800 hover:bg-teal-900'}`}
              onClick={() => {
                showConfirmModal.onConfirm();
                setShowConfirmModal({ ...showConfirmModal, isOpen: false });
              }}
            >
              تأكيد
            </button>
          </div>
        </div>
      </div>
    );
  };


  // --- Rejected Order Modal (انذار احمر) ---
  const RejectedModal = () => {
    if (!showRejectedModal) return null;
    const reason = orderData?.reasonOfRejection?.trim();
    return (
      <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black bg-opacity-50">
        <div
          className="bg-white rounded-lg shadow-xl w-11/12 md:w-1/3 p-6 text-center border-2 border-red-500"
          onClick={(e) => e.stopPropagation()}
        >
          <FaTimes className="w-14 h-14 text-red-600 mx-auto mb-4" />
          <p className="text-xl font-bold text-red-600 mb-2">طلب مرفوض</p>
          <p className="text-gray-700 mb-2 text-right">هذا الطلب تم رفضه.</p>
          <p className="text-gray-800 mb-4 p-3 bg-red-50 rounded text-right border border-red-200">
            <span className="font-medium text-red-700">سبب الرفض: </span>
            {reason || 'غير متوفر'}
          </p>
          <button
            type="button"
            className="px-6 py-2 bg-red-600 text-white rounded-md hover:bg-red-700"
            onClick={() => setShowRejectedModal(false)}
          >
            موافق
          </button>
        </div>
      </div>
    );
  };

  // --- Cancelled Order Modal (انذار احمر) ---
  const CancelledModal = () => {
    if (!showCancelledModal) return null;
    const reason = orderData?.reasonOfCancellation?.trim();
    return (
      <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black bg-opacity-50">
        <div
          className="bg-white rounded-lg shadow-xl w-11/12 md:w-1/3 p-6 text-center border-2 border-red-500"
          onClick={(e) => e.stopPropagation()}
        >
          <FaTimes className="w-14 h-14 text-red-600 mx-auto mb-4" />
          <p className="text-xl font-bold text-red-600 mb-2">طلب ملغي</p>
          <p className="text-gray-700 mb-2 text-right">هذا الطلب تم إلغاؤه.</p>
          <p className="text-gray-800 mb-4 p-3 bg-red-50 rounded text-right border border-red-200">
            <span className="font-medium text-red-700">سبب الإلغاء: </span>
            {reason || 'غير متوفر'}
          </p>
          <button
            type="button"
            className="px-6 py-2 bg-red-600 text-white rounded-md hover:bg-red-700"
            onClick={() => setShowCancelledModal(false)}
          >
            موافق
          </button>
        </div>
      </div>
    );
  };

  // --- Alert Modal Component ---
  const AlertModal = () => {
    if (!showAlertModal.isOpen) return null;

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50">
        <div
          className="bg-white rounded-lg shadow-lg w-11/12 md:w-1/3 p-6 text-center"
          onClick={(e) => e.stopPropagation()}
        >
          <CheckCircleIcon className="w-12 h-12 text-green-600 mx-auto mb-4" />
          <p className="text-gray-800 mb-6 text-right">{showAlertModal.message}</p>
          <button
            type="button"
            className="px-6 py-2 bg-teal-800 text-white rounded-md hover:bg-teal-900"
            onClick={() => setShowAlertModal({ ...showAlertModal, isOpen: false })}
          >
            موافق
          </button>
        </div>
      </div>
    );
  };

  // --- Unfit Change Modal ---
  const UnfitChangeModal = () => {
    if (!showUnfitChangeModal || !unfitHomemaidForChange) return null;

    return (
      <div className="fixed inset-0 bg-black bg-opacity-50 z-[9999] flex items-center justify-center p-4">
        <div className="bg-white p-6 rounded-lg shadow-xl w-full max-w-md text-center relative" style={{ direction: 'rtl' }}>
          <button
            className="absolute top-3 left-3 text-gray-500 hover:text-gray-700 p-1 rounded-full hover:bg-gray-100 transition-colors"
            onClick={() => setShowUnfitChangeModal(false)}
          >
            <X className="w-5 h-5" />
          </button>
          <div className="flex flex-col items-center gap-4 mb-6">
            <div className="w-16 h-16 bg-amber-100 rounded-full flex items-center justify-center">
              <AlertTriangle className="w-10 h-10 text-amber-500" />
            </div>
            <p className="text-gray-800 text-lg font-semibold">هذه العاملة فشلت في الفحص الطبي. هل تود المتابعة واختيارها؟</p>
          </div>
          <div className="flex gap-3 justify-center">
            <button
              className="flex-1 bg-teal-600 text-white px-4 py-2.5 rounded-lg font-medium hover:bg-teal-700 transition-colors"
              onClick={proceedSaveHomemaidChange}
            >
              حسناً
            </button>
            <button
              className="flex-1 border-2 border-gray-300 text-gray-700 px-4 py-2.5 rounded-lg font-medium hover:bg-gray-100 transition-colors"
              onClick={() => setShowUnfitChangeModal(false)}
            >
              إلغاء
            </button>
          </div>
        </div>
      </div>
    );
  };

  // --- Loading Modal Component ---
  const LoadingModal = () => {
    if (!updating) return null;

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50">
        <div
          className="bg-white rounded-lg shadow-lg w-11/12 md:w-1/3 p-8 text-center"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex flex-col items-center justify-center">
            <div className="animate-spin rounded-full h-16 w-16 border-b-2 border-teal-900 mb-6"></div>
            <p className="text-gray-800 text-lg font-medium">جاري التحميل...</p>
            <p className="text-gray-600 text-sm mt-2">يرجى الانتظار</p>
          </div>
        </div>
      </div>
    );
  };

  return (
    <Layout>
      <div className={`min-h-screen ${Style['tajawal-regular']}`} style={{ overflowX: 'clip' }} dir="rtl">
        <Head>
          <title>تتبع الطلب</title>
        </Head>
        <main className={`max-w-7xl mx-auto px-5 py-8 ${orderData.deliveryDetails?.deliveryFile ? 'pb-20' : ''}`}>
          {error && <div className="text-red-600 text-md mb-4 text-right">{error}</div>}

          <div className="flex items-center gap-3 mb-6 justify-start" dir="rtl">
            <button
              onClick={() => router.back()}
              className="flex items-center gap-2 p-2 hover:bg-gray-100 rounded-full transition-colors duration-200"
              title="العودة للصفحة السابقة"
              aria-label="العودة للصفحة السابقة"
            >
              <ArrowRight className="w-6 h-6 text-teal-800" />
            </button>
            <h1 className="text-3xl font-bold text-teal-800 text-right">طلب #{orderData.orderId}</h1>
          </div>

          {/* أيقونة الإعدادات مع القائمة المنسدلة */}
          <div className="flex justify-end mb-4 relative">
            <div className="relative">
              <button
                onClick={() => setShowSettingsMenu(!showSettingsMenu)}
                className="p-3 bg-teal-800 text-white rounded-full hover:bg-teal-700 transition-all duration-200 shadow-md hover:shadow-lg"
                title="الإعدادات"
              >
                <FaCog className={`w-5 h-5 transition-transform duration-300 ${showSettingsMenu ? 'rotate-90' : ''}`} />
              </button>

              {showSettingsMenu && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setShowSettingsMenu(false)}
                  />
                  <div className="absolute left-0 mt-2 w-48 bg-white rounded-lg shadow-xl border border-gray-200 z-50 overflow-hidden" dir="rtl">
                    {orderData.bookingStatus !== 'cancelled' && (
                      <button
                        onClick={() => {
                          handleCancelContract();
                          setShowSettingsMenu(false);
                        }}
                        disabled={updating}
                        className="w-full flex items-center gap-3 px-4 py-3 text-right transition-colors text-red-600 hover:bg-red-50 border-b border-gray-100"
                      >
                        <FaTimes className="w-4 h-4" />
                        <span>إلغاء العقد</span>
                      </button>
                    )}
                    <button
                      onClick={() => {
                        handleChangeHomemaid();
                        setShowSettingsMenu(false);
                      }}
                      disabled={updating}
                      className="w-full flex items-center gap-3 px-4 py-3 text-gray-700 hover:bg-teal-50 hover:text-teal-800 transition-colors text-right border-t border-gray-100"
                    >
                      <FaUserCog className="w-4 h-4 text-teal-600" />
                      <span>تغيير العاملة</span>
                    </button>
                     {orderData.accountingStatementId && orderData.totalAmount != null ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setShowSettingsMenu(false);
                            router.push(`/admin/client-accounts/${orderData.accountingStatementId}`);
                          }}
                          className="w-full flex items-center gap-3 px-4 py-3 text-gray-700 hover:bg-teal-50 hover:text-teal-800 transition-colors text-right border-t border-gray-100"
                        >
                          <FaFileInvoiceDollar className="w-4 h-4 text-teal-600" />
                          <span>السجلات المحاسبية</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            openEditAccountingModal();
                            setShowSettingsMenu(false);
                          }}
                          disabled={updating}
                          className="w-full flex items-center gap-3 px-4 py-3 text-gray-700 hover:bg-teal-50 hover:text-teal-800 transition-colors text-right border-t border-gray-100"
                        >
                          <FaFileInvoiceDollar className="w-4 h-4 text-teal-600" />
                          <span>تعديل السجلات المحاسبية</span>
                        </button>
                      </>
                    ) : (
                      <button
                        onClick={() => {
                          openCreateAccountingModal();
                          setShowSettingsMenu(false);
                        }}
                        disabled={updating}
                        className="w-full flex items-center gap-3 px-4 py-3 text-gray-700 hover:bg-teal-50 hover:text-teal-800 transition-colors text-right border-t border-gray-100"
                      >
                        <FaFileInvoiceDollar className="w-4 h-4 text-teal-600" />
                        <span>انشاء سجلات محاسبية</span>
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="relative">
          {/* الملاحظات اللاصقة (Sticky Notes) بحد أقصى ملاحظتين في الفراغ يمين ويسار "تتبع الطلب" بدون تغطية أي عنصر */}
          {orderData.stickyNotes && orderData.stickyNotes.length > 0 && (() => {
            const notes = orderData.stickyNotes.slice(0, MAX_STICKY_NOTES);
            const rightNote = notes[0];
            const leftNote = notes[1];

            const renderStickyCard = (note: StickyNoteItem, idx: number) => {
              const dateStr = note.createdAt
                ? new Date(note.createdAt).toLocaleDateString('en-CA')
                : '';
              const textLen = (note.text || '').length;
              const textSizeClass =
                textLen <= 70
                  ? 'text-xs leading-snug'
                  : textLen <= 125
                  ? 'text-[11px] leading-snug'
                  : 'text-[10px] leading-tight';

              return (
                <div
                  key={note.id}
                  className={`relative group border rounded-md p-2.5 pt-3 shadow-md transition-transform duration-200 hover:rotate-0 w-60 bg-amber-100 border-amber-300 text-amber-950 ${
                    idx % 2 === 0 ? '-rotate-1' : 'rotate-1'
                  }`}
                >
                  <span
                    className="absolute -top-1.5 left-1/2 -translate-x-1/2 w-10 h-2.5 rounded-sm bg-amber-300/70"
                  />
                  <button
                    type="button"
                    onClick={() => handleDeleteStickyNote(note.id)}
                    title="حذف الملاحظة"
                    className="opacity-0 group-hover:opacity-100 transition-opacity absolute top-1 left-1 w-4 h-4 rounded-full bg-white/70 hover:bg-red-500 hover:text-white text-gray-600 flex items-center justify-center text-[11px] font-bold"
                  >
                    ×
                  </button>
                  <p className={`${textSizeClass} font-medium break-words whitespace-pre-wrap max-h-[68px] overflow-y-auto`}>
                    {note.text}
                  </p>
                  <div className="flex items-center justify-between gap-2 mt-1.5 pt-1 border-t border-black/10 text-[10px] opacity-75">
                    <span>{note.user || 'موظف'}</span>
                    <span dir="ltr">{dateStr}</span>
                  </div>
                </div>
              );
            };

            return (
              <div className="mb-4 flex flex-wrap justify-center gap-3 lg:mb-0 lg:block" dir="rtl">
                {rightNote && (
                  <div className="lg:absolute lg:-top-7 lg:right-[14%] z-20">
                    {renderStickyCard(rightNote, 0)}
                  </div>
                )}
                {leftNote && (
                  <div className="lg:absolute lg:-top-7 lg:left-[14%] z-20">
                    {renderStickyCard(leftNote, 1)}
                  </div>
                )}
              </div>
            );
          })()}

          <OrderStepper 
            status={orderData.bookingStatus} 
            onStepClick={handleStepClick} 
            reason={orderData.reasonOfCancellation}
          />
          </div>

          <div className="relative">
          <div className={(orderData.bookingStatus === 'cancelled' || orderData.bookingStatus === 'عقد ملغي') ? 'opacity-60 pointer-events-none grayscale relative' : ''}>

          <InfoCard
            title="معلومات العميل"
            data={[
              { label: 'اسم العميل', value: valOrEmpty(orderData.clientInfo.name) },
              { label: 'رقم الهاتف', value: valOrEmpty(orderData.clientInfo.phone), fieldType: 'phone' },
              { label: 'البريد الإلكتروني', value: valOrEmpty(orderData.clientInfo.email) },
              { label: 'تاريخ الميلاد', value: valOrEmpty(orderData.clientInfo.dateofbirth ? new Date(orderData.clientInfo.dateofbirth).toISOString().split('T')[0] : ''), fieldType: 'hijriDate' },
              { label: 'رقم الطلب', value: orderData.orderId },
            ]}
            gridCols={3}
            editable={true}
            clientID={orderData.clientInfo?.id ? Number(orderData.clientInfo.id) : undefined}
            onSave={(updatedData) => handleSaveEdits('clientInfo', updatedData)}
          />

          <InfoCard
            title="معلومات العاملة"
            data={[
              { label: 'اسم العاملة', value: valOrEmpty(orderData.homemaidInfo.name) },
              { label: 'رقم جواز السفر', value: valOrEmpty(orderData.homemaidInfo.passportNumber) },
              { label: 'الجنسية', value: valOrEmpty(orderData.nationality) || 'غير محدد' },
              { label: 'المكتب الخارجي', value: valOrEmpty(orderData.homemaidInfo.externalOffice) },
            ]}
            gridCols={3}
          />

          <InfoCard
            title="التقديم"
            data={[
              { label: 'تاريخ استلام الطلب', value: orderData.applicationInfo.applicationDate },
              { label: 'وقت استلام الطلب', value: orderData.applicationInfo.applicationTime },
            ]}
            gridCols={2}
          />

          <InfoCard
            id="office-link-info"
            title="1- الربط مع إدارة المكاتب"
            data={[
              { label: 'هوية العميل', value: valOrEmpty(orderData.officeLinkInfo.nationalId) },
              { label: 'رقم التأشيرة', value: valOrEmpty(orderData.officeLinkInfo.visaNumber), fieldType: 'visa' },
              { label: 'رقم عقد إدارة المكاتب', value: valOrEmpty(orderData.officeLinkInfo.internalMusanedContract) },
              {
                label: 'تاريخ العقد',
                value: (
                  <div className="flex flex-wrap items-center justify-end gap-x-1 gap-y-1">
                    <span>{valOrEmpty(orderData.officeLinkInfo.musanedDate) || '\u00A0'}</span>
                    <ContractElapsedBadge contractDate={orderData.officeLinkInfo.musanedDate} />
                  </div>
                ),
                rawValue:
                  orderData.officeLinkInfo.musanedDate === 'N/A'
                    ? ''
                    : orderData.officeLinkInfo.musanedDate || '',
              },
            ]}
            gridCols={3}
            editable={true}
            clientID={orderData.clientInfo?.id ? Number(orderData.clientInfo.id) : undefined}
            onSave={(updatedData) => handleSaveEdits('officeLinkInfo', updatedData)}
            onAddVisaClick={() => {
              setVisaInfo({ id: 0, visaNumber: '', gender: '', profession: '', visaFile: '', nationality: '', createdAt: '' });
              setShowVisaModal(true);
            }}
            visaRefetchTrigger={visaRefetchTrigger}
            actions={[
              ...(orderData.officeLinkApproval.approved ? [
                {
                  label: 'تراجع عن الموافقة',
                  type: 'secondary' as const,
                  onClick: () => handleStatusUpdate('officeLinkApproval', false),
                  disabled: updating || (getLastApprovedStage() !== 'officeLinkApproval' && getLastApprovedStage() !== null),
                },
              ] : [
                {
                  label: 'تأكيد الموافقة',
                  type: 'primary' as const,
                  onClick: () => handleStatusUpdate('officeLinkApproval', true),
                  disabled: updating || !canCompleteStep('officeLinkApproval') || 
                    !orderData?.officeLinkInfo?.visaNumber || 
                    orderData?.officeLinkInfo?.visaNumber.trim() === '' || 
                    orderData?.officeLinkInfo?.visaNumber === 'N/A' ||
                    !orderData?.officeLinkInfo?.musanedDate || 
                    orderData?.officeLinkInfo?.musanedDate.trim() === '' || 
                    orderData?.officeLinkInfo?.musanedDate === 'N/A' ||
                    !isOfficeContractMusanedDateAllowed(orderData.officeLinkInfo.musanedDate),
                },
              ]),
            ]}
          />

          <InfoCard
            id="external-office-info"
            title="2- المكتب الخارجي"
            data={[
              { label: 'اسم المكتب الخارجي', value: valOrEmpty(orderData.externalOfficeInfo.officeName) },
              { label: 'دولة المكتب الخارجي', value: valOrEmpty(orderData.externalOfficeInfo.country) },
              { label: 'رقم عقد مساند التوثيق', value: valOrEmpty(orderData.externalOfficeInfo.externalMusanedContract) },
            ]}
            gridCols={3}
            editable={true}
            onSave={(updatedData) => handleSaveEdits('externalOfficeInfo', updatedData)}
          />

          <InfoCard
            id="external-office-approval"
            title="3- موافقة المكتب الخارجي"
            data={[
              {
                label: 'هل تمت موافقة المكتب الخارجي؟',
                value: orderData.externalOfficeApproval.approved ? (
                  <CheckCircleIcon className="w-8 h-8 mx-auto text-teal-800" aria-label="تم الموافقة" />
                ) : (
                  <div className="flex flex-col items-center gap-2">
                    <button
                      className={`bg-teal-800 text-white px-4 py-2 rounded-md text-md hover:bg-teal-900 disabled:opacity-50 disabled:cursor-not-allowed`}
                      onClick={() => handleStatusUpdate('externalOfficeApproval', true)}
                      disabled={updating || !canCompleteStep('externalOfficeApproval')}
                      title={!canCompleteStep('externalOfficeApproval') ? `يجب إكمال: ${getPreviousIncompleteStep('externalOfficeApproval')}` : ''}
                    >
                      تأكيد الموافقة
                    </button>
                    {!canCompleteStep('externalOfficeApproval') && (
                      <span className="text-red-600 text-sm">يجب إكمال: {getPreviousIncompleteStep('externalOfficeApproval')}</span>
                    )}
                  </div>
                ),
              },
            ]}
            actions={[
              {
                label: 'تراجع',
                type: 'secondary',
                onClick: () => handleStatusUpdate('externalOfficeApproval', false),
                disabled: updating || !orderData.externalOfficeApproval.approved || getLastApprovedStage() !== 'externalOfficeApproval',
              },
            ]}
          />

          <InfoCard
            id="medical-check"
            title="4- الفحص الطبي"
            data={[
              {
                label: 'هل تجاوزت العاملة الفحص الطبي؟',
                value: orderData.medicalCheck.passed ? (
                  <CheckCircleIcon className="w-8 h-8 mx-auto text-teal-800" aria-label="تم الاجتياز" />
                ) : (
                  <div className="flex flex-col items-center gap-2">
                    <div className="flex gap-2 justify-center">
                      <button
                        className={`bg-teal-800 text-white px-4 py-2 rounded-md text-md hover:bg-teal-900 disabled:opacity-50 disabled:cursor-not-allowed`}
                        onClick={() => handleStatusUpdate('medicalCheck', true)}
                        disabled={updating || !canCompleteStep('medicalCheck')}
                        title={!canCompleteStep('medicalCheck') ? `يجب إكمال: ${getPreviousIncompleteStep('medicalCheck')}` : ''}
                      >
                        تأكيد الاجتياز
                      </button>
                      <button
                        className={`bg-red-600 text-white px-4 py-2 rounded-md text-md hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed`}
                        onClick={() => {
                          setShowConfirmModal({
                            isOpen: true,
                            title: 'تأكيد عدم الاجتياز',
                            message: 'هل أنت متأكد من أن العاملة لم تجتز الفحص الطبي؟ سيتم إلغاء هذا الطلب وإنشاء طلب بديل فوري للعميل بنفس البيانات.',
                            isWarning: true,
                            onConfirm: () => handleMedicalCheckFailed(),
                          });
                        }}
                        disabled={updating || !canCompleteStep('medicalCheck')}
                        title={!canCompleteStep('medicalCheck') ? `يجب إكمال: ${getPreviousIncompleteStep('medicalCheck')}` : ''}
                      >
                        لم تجتز
                      </button>
                    </div>
                    {!canCompleteStep('medicalCheck') && (
                      <span className="text-red-600 text-sm">يجب إكمال: {getPreviousIncompleteStep('medicalCheck')}</span>
                    )}
                  </div>
                ),
              },
              {
                label: 'ملف الفحص الطبي',
                value: (
                  <div className="file-upload-display border border-none rounded-md p-1 flex justify-between items-center">
                    <span className="text-gray-500 text-md pr-2 flex items-center gap-2">
                      {orderData.medicalFile ? (
                        <>
                          <a
                            href={orderData.medicalFile}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-teal-800 hover:underline"
                          >
                            {orderData.medicalFile.split('/').pop()}
                          </a>
                          <button
                            aria-label="حذف ملف الفحص الطبي"
                            className="text-red-600 hover:text-red-700 text-lg font-bold"
                            onClick={async () => {
                              setUpdating(true);
                              try {
                                await fetch(`/api/track_order/${id}`, {
                                  method: 'PATCH',
                                  headers: { 'Content-Type': 'application/json' },
                                  body: JSON.stringify({ section: 'medical', updatedData: { medicalCheckFile: null } }),
                                });
                                await fetchOrderData();
                              } catch (error) {
                                console.error('Error deleting medical file:', error);
                              } finally {
                                setUpdating(false);
                              }
                            }}
                          >
                            ×
                          </button>
                        </>
                      ) : (
                        'إرفاق ملف الفحص الطبي'
                      )}
                    </span>
                    <input
                      type="file"
                      id="file-upload-medical"
                      className="hidden"
                      accept="application/pdf,image/*"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          setUpdating(true);
                          try {
                            const res = await fetch(`/api/upload-presigned-url/${id}`);
                            if (!res.ok) throw new Error('فشل في الحصول على رابط الرفع');
                            const { url, filePath } = await res.json();

                            const uploadRes = await fetch(url, {
                              method: 'PUT',
                              body: file,
                              headers: {
                                'Content-Type': file.type || 'application/octet-stream',
                                'x-amz-acl': 'public-read',
                              },
                            });

                            if (!uploadRes.ok) throw new Error('فشل في رفع الملف');

                            await fetch(`/api/track_order/${id}`, {
                              method: 'PATCH',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({
                                section: 'medical',
                                updatedData: { medicalCheckFile: filePath },
                              }),
                            });

                            await fetchOrderData();
                            setShowAlertModal({ isOpen: true, message: 'تم رفع ملف الفحص الطبي بنجاح' });
                          } catch (error: any) {
                            console.error('Error uploading medical file:', error);
                            setShowErrorModal({
                              isOpen: true,
                              title: 'خطأ في رفع الملف',
                              message: error.message || 'حدث خطأ أثناء رفع الملف',
                            });
                          } finally {
                            setUpdating(false);
                          }
                        }
                      }}
                    />
                    <label
                      htmlFor="file-upload-medical"
                      className={`bg-teal-800 text-white px-3 py-1 rounded-md text-md cursor-pointer hover:bg-teal-900 ${updating ? 'opacity-50' : ''}`}
                    >
                      اختيار ملف
                    </label>
                  </div>
                ),
              },
            ]}
            actions={[
              {
                label: 'تراجع',
                type: 'secondary',
                onClick: () => handleStatusUpdate('medicalCheck', false),
                disabled: updating || !orderData.medicalCheck.passed || getLastApprovedStage() !== 'medicalCheck',
              },
            ]}
          />

          <InfoCard
            id="foreign-labor-approval"
            title="5- موافقة وزارة العمل الأجنبية"
            data={[
              {
                label: 'هل تمت موافقة وزارة العمل الأجنبية؟',
                value: orderData.foreignLaborApproval.approved ? (
                  <CheckCircleIcon className="w-8 h-8 text-teal-800 mx-auto" aria-label="تم الموافقة" />
                ) : (
                  <div className="flex flex-col items-center gap-2">
                    <button
                      className={`bg-teal-800 text-white px-4 py-2 rounded-md text-md hover:bg-teal-900 disabled:opacity-50 disabled:cursor-not-allowed`}
                      onClick={() => handleStatusUpdate('foreignLaborApproval', true)}
                      disabled={updating || !canCompleteStep('foreignLaborApproval')}
                      title={!canCompleteStep('foreignLaborApproval') ? `يجب إكمال: ${getPreviousIncompleteStep('foreignLaborApproval')}` : ''}
                    >
                      تأكيد الموافقة
                    </button>
                    {!canCompleteStep('foreignLaborApproval') && (
                      <span className="text-red-600 text-sm">يجب إكمال: {getPreviousIncompleteStep('foreignLaborApproval')}</span>
                    )}
                  </div>
                ),
              },
            ]}
            actions={[
              {
                label: 'تراجع',
                type: 'secondary',
                onClick: () => handleStatusUpdate('foreignLaborApproval', false),
                disabled: updating || !orderData.foreignLaborApproval.approved || getLastApprovedStage() !== 'foreignLaborApproval',
              },
            ]}
          />

          <InfoCard
            id="agency-payment"
            title="6- دفع الوكالة"
            data={[
              {
                label: 'هل تم دفع الوكالة؟',
                value: orderData.agencyPayment.paid ? (
                  <CheckCircleIcon className="w-8 h-8 text-teal-800 mx-auto" aria-label="تم الدفع" />
                ) : (
                  <div className="flex flex-col items-center gap-2">
                    <button
                      className={`bg-teal-800 text-white px-4 py-2 rounded-md text-md hover:bg-teal-900 disabled:opacity-50 disabled:cursor-not-allowed`}
                      onClick={() => handleStatusUpdate('agencyPayment', true)}
                      disabled={updating || !canCompleteStep('agencyPayment')}
                      title={!canCompleteStep('agencyPayment') ? `يجب إكمال: ${getPreviousIncompleteStep('agencyPayment')}` : ''}
                    >
                      تأكيد الدفع
                    </button>
                    {!canCompleteStep('agencyPayment') && (
                      <span className="text-red-600 text-sm">يجب إكمال: {getPreviousIncompleteStep('agencyPayment')}</span>
                    )}
                  </div>
                ),
              },
            ]}
            actions={[
              {
                label: 'تراجع',
                type: 'secondary',
                onClick: () => handleStatusUpdate('agencyPayment', false),
                disabled: updating || !orderData.agencyPayment.paid || getLastApprovedStage() !== 'agencyPayment',
              },
            ]}
          />

          <InfoCard
            id="saudi-embassy-approval"
            title="7- موافقة السفارة السعودية"
            data={[
              {
                label: 'هل تمت موافقة السفارة السعودية؟',
                value: orderData.saudiEmbassyApproval.approved ? (
                  <CheckCircleIcon className="w-8 h-8 mx-auto text-teal-800" aria-label="تم الموافقة" />
                ) : (
                  <div className="flex flex-col items-center gap-2">
                    <button
                      className={`bg-teal-800 text-white px-4 py-2 rounded-md text-md hover:bg-teal-900 disabled:opacity-50 disabled:cursor-not-allowed`}
                      onClick={() => handleStatusUpdate('saudiEmbassyApproval', true)}
                      disabled={updating || !canCompleteStep('saudiEmbassyApproval')}
                      title={!canCompleteStep('saudiEmbassyApproval') ? `يجب إكمال: ${getPreviousIncompleteStep('saudiEmbassyApproval')}` : ''}
                    >
                      تأكيد الموافقة
                    </button>
                    {!canCompleteStep('saudiEmbassyApproval') && (
                      <span className="text-red-600 text-sm">يجب إكمال: {getPreviousIncompleteStep('saudiEmbassyApproval')}</span>
                    )}
                  </div>
                ),
              },
            ]}
            actions={[
              {
                label: 'تراجع',
                type: 'secondary',
                onClick: () => handleStatusUpdate('saudiEmbassyApproval', false),
                disabled: updating || !orderData.saudiEmbassyApproval.approved || getLastApprovedStage() !== 'saudiEmbassyApproval',
              },
            ]}
          />

          {/* تنبيه وامض لضرورة الدفعة الثانية للطلبات التي تحتوي على سند لأمر */}
          {orderData.orderFiles?.orderDocument && (
            <div className="bg-red-50 border border-red-200 text-red-700 p-4 mb-4 rounded-lg flex items-center gap-3 animate-pulse shadow-sm w-full mx-auto max-w-4xl">
              <AlertTriangle className="w-6 h-6 flex-shrink-0" />
              <p className="font-semibold text-base m-0">
                تنبيه: قبل هذه الخطوة يجب على العميل إكمال سداد الدفعة الثانية
              </p>
            </div>
          )}

          <InfoCard
            id="visa-issuance"
            title="8- إصدار التأشيرة"
            data={[
              {
                label: 'هل تم إصدار التأشيرة؟',
                value: orderData.visaIssuance.issued ? (
                  <CheckCircleIcon className="w-8 h-8 text-teal-800 mx-auto" aria-label="تم الإصدار" />
                ) : (
                  <div className="flex flex-col items-center gap-2">
                    <button
                      className={`bg-teal-800 text-white px-4 py-2 rounded-md text-md hover:bg-teal-900 disabled:opacity-50 disabled:cursor-not-allowed`}
                      onClick={() => handleStatusUpdate('visaIssuance', true)}
                      disabled={updating || !canCompleteStep('visaIssuance')}
                      title={!canCompleteStep('visaIssuance') ? `يجب إكمال: ${getPreviousIncompleteStep('visaIssuance')}` : ''}
                    >
                      تأكيد الإصدار
                    </button>
                    {!canCompleteStep('visaIssuance') && (
                      <span className="text-red-600 text-sm">يجب إكمال: {getPreviousIncompleteStep('visaIssuance')}</span>
                    )}
                  </div>
                ),
              },
              {
                label: 'ملف التأشيرة',
                value: (
                  <div className="flex items-center gap-2 justify-between w-full border border-gray-200 rounded p-2">
                    <div className="flex items-center gap-2">
                      {orderData.visaIssuance.visaFile ? (
                        <div className="flex items-center gap-2">
                          <a 
                            href={orderData.visaIssuance.visaFile} 
                            target="_blank" 
                            rel="noopener noreferrer"
                            className="text-teal-800 hover:underline flex items-center gap-1 font-medium"
                          >
                            <FileText className="w-4 h-4" />
                            عرض الملف
                          </a>
                          <button
                            onClick={async () => {
                              if (!confirm('هل أنت متأكد من حذف الملف؟')) return;
                              setUpdating(true);
                              try {
                                const response = await fetch(`/api/track_order/${id}`, {
                                  method: 'PATCH',
                                  headers: { 'Content-Type': 'application/json' },
                                  body: JSON.stringify({
                                    section: 'visaIssuance',
                                    updatedData: { visaFile: null }
                                  }),
                                });
                                if (response.ok) {
                                  setOrderData((prev: any) => ({
                                    ...prev,
                                    visaIssuance: { ...prev.visaIssuance, visaFile: null }
                                  }));
                                  await fetchOrderData();
                                }
                              } catch (error: any) {
                                console.error('Error deleting file:', error);
                              } finally {
                                setUpdating(false);
                              }
                            }}
                            className="text-red-500 hover:text-red-700 p-1"
                            title="حذف الملف"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      ) : (
                        <span className="text-gray-400 text-sm">لا يوجد ملف مرفق</span>
                      )}
                    </div>
                    <label className={`bg-teal-800 hover:bg-teal-900 text-white px-3 py-1 rounded-md text-sm transition-colors duration-200 flex items-center gap-2 cursor-pointer ${updating ? 'opacity-50 cursor-not-allowed' : ''}`}>
                      <Upload className="w-4 h-4" />
                      {orderData.visaIssuance.visaFile ? 'تغيير' : 'رفع ملف'}
                      <input
                        type="file"
                        className="hidden"
                        accept=".pdf,.jpg,.jpeg,.png"
                        onChange={handleVisaFileChange}
                        disabled={updating}
                      />
                    </label>
                  </div>
                )
              }
            ]}
            actions={[
              {
                label: 'تراجع',
                type: 'secondary',
                onClick: () => handleStatusUpdate('visaIssuance', false),
                disabled: updating || !orderData.visaIssuance.issued || getLastApprovedStage() !== 'visaIssuance',
              },
            ]}
          />

          <InfoCard
            id="travel-permit"
            title="9- تصريح السفر"
            data={[
              {
                label: 'هل تم إصدار تصريح السفر؟',
                value: orderData.travelPermit.issued ? (
                  <CheckCircleIcon className="w-8 h-8 text-teal-800 mx-auto" aria-label="تم الإصدار" />
                ) : (
                  <div className="flex flex-col items-center gap-2">
                    <button
                      className={`bg-teal-800 text-white px-4 py-2 rounded-md text-md hover:bg-teal-900 disabled:opacity-50 disabled:cursor-not-allowed`}
                      onClick={() => handleStatusUpdate('travelPermit', true)}
                      disabled={updating || !canCompleteStep('travelPermit')}
                      title={!canCompleteStep('travelPermit') ? `يجب إكمال: ${getPreviousIncompleteStep('travelPermit')}` : ''}
                    >
                      تأكيد الإصدار
                    </button>
                    {!canCompleteStep('travelPermit') && (
                      <span className="text-red-600 text-sm">يجب إكمال: {getPreviousIncompleteStep('travelPermit')}</span>
                    )}
                  </div>
                ),
              },
            ]}
            actions={[
              {
                label: 'تراجع',
                type: 'secondary',
                onClick: () => handleStatusUpdate('travelPermit', false),
                disabled: updating || !orderData.travelPermit.issued || getLastApprovedStage() !== 'travelPermit',
              },
            ]}
          />

          <InfoCard
            id="destinations"
            title="10- الوجهات"
            data={[
              { label: 'مدينة المغادرة', value: valOrEmpty(orderData.destinations.departureCity), fieldType: 'city' },
              { label: 'مدينة الوصول', value: valOrEmpty(orderData.destinations.arrivalCity), fieldType: 'saudiCity' },
              {
                label: 'تاريخ ووقت المغادرة',
                value: (
                  <div className="flex items-center justify-end gap-2">
                    <span>{valOrEmpty(orderData.destinations.departureDateTime)}</span>
                    {/* <Calendar className="w-5 h-5 text-teal-800" aria-label="calendar icon" /> */}
                  </div>
                ),
                rawValue: valOrEmpty(orderData.destinations.departureDateTime),
              },
              {
                label: 'تاريخ ووقت الوصول',
                value: (
                  <div className="flex items-center justify-end gap-2">
                    <span>{valOrEmpty(orderData.destinations.arrivalDateTime)}</span>
                    {/* <Calendar className="w-5 h-5 text-teal-800" aria-label="calendar icon" /> */}
                  </div>
                ),
                rawValue: valOrEmpty(orderData.destinations.arrivalDateTime),
              },
              {
                label: 'مسؤول التوصيل',
                fieldType: 'file',
                value: (editMode: boolean) => (
                  <div className={editMode ? "" : "text-right text-gray-700 border border-gray-300 rounded-md px-3 py-2 bg-gray-50 min-h-[42px]"}>
                    {editMode ? (
                      <Select
                        options={users.map((u) => ({ value: u.name, label: u.name }))}
                        value={
                          users.map((u) => ({ value: u.name, label: u.name })).find((opt: any) => opt.value === (pendingDeliveryOfficer !== null ? pendingDeliveryOfficer : orderData.destinations?.deliveryOfficer)) || null
                        }
                        onChange={(opt: any) => {
                          setPendingDeliveryOfficer(opt?.value || '');
                        }}
                        placeholder="اختر مسؤول التوصيل"
                        isClearable
                        menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
                        styles={{ 
                          menuPortal: (base: any) => ({ ...base, zIndex: 9999 }),
                          control: (base: any) => ({ ...base, textAlign: 'right', minHeight: '42px', borderColor: '#d1d5db' })
                        }}
                        noOptionsMessage={() => "لا يوجد خيارات"}
                      />
                    ) : (
                      orderData.destinations?.deliveryOfficer || 'غير محدد'
                    )}
                  </div>
                ),
              },
              {
                label: 'ملف التذكرة',
                fieldType: 'file',
                value: (editMode: boolean) => (
                  <div className="file-upload-display border border-none rounded-md p-1 flex justify-between items-center">
                    {!editMode ? (
                      // عرض رابط الملف فقط عندما لا يكون في وضع التعديل
                      <span className="text-gray-500 text-md pr-2">
                        {orderData.ticketUpload.files ? (
                          <a
                            href={orderData.ticketUpload.files}
                            target="_blank" 
                            rel="noopener noreferrer"
                            className="text-teal-800 hover:underline"
                          >
                            تصفح الملف
                          </a>
                        ) : (
                          'لا يوجد ملف مرفق'
                        )}
                      </span>
                    ) : (
                      // عرض زر الرفع فقط عندما يكون في وضع التعديل
                      <>
                        <span className="text-gray-500 text-md pr-2">
                          إرفاق ملف التذكرة
                        </span>
                        <input
                          type="file"
                          id="file-upload-destinations"
                          className="hidden"
                          accept="application/pdf"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                              setDestinationsPendingFile(file);
                              void runTicketDataExtraction(file);
                              e.target.value = '';
                            }
                          }}
                        />
                        <label
                          htmlFor="file-upload-destinations"
                          className="bg-teal-800 text-white px-3 py-1 rounded-md text-md cursor-pointer hover:bg-teal-900"
                        >
                          اختيار ملف
                        </label>
                        {destinationsPendingFile && (
                          <span className="text-teal-700 text-sm pr-2">
                            تم اختيار: {destinationsPendingFile.name} — اضغط «حفظ» لحفظ البيانات والملف
                          </span>
                        )}
                      </>
                    )}
                  </div>
                ),
              },
            ]}
            gridCols={2}
            editable={canCompleteStep('destinations')}
            onSave={(updatedData) => handleSaveEdits('destinations', updatedData)}
            disabled={!canCompleteStep('destinations')}
            bottomMessage={!canCompleteStep('destinations') ? (
              <span className="text-red-600 text-sm">يجب إكمال: {getPreviousIncompleteStep('destinations')}</span>
            ) : undefined}
            externalFormData={destinationsExternalFormData}
            onCancel={() => {
              setDestinationsPendingFile(null);
              setDestinationsExternalFormData(undefined);
              setExtractedTicketDetails(null);
              setPendingDeliveryOfficer(null);
            }}
            actions={[
              {
                label: 'تراجع',
                type: 'secondary',
                onClick: () => handleStatusUpdate('destinations', false),
                disabled: updating || !isStepCompleted('destinations') || getLastApprovedStage() !== 'destinations',
              },
            ]}
          />

          <InfoCard
            id="receipt"
            title="11- الاستلام"
            data={[
              {
                label: 'طريقة الاستلام',
                value: (orderData.receipt.received || orderData.receipt.method === 'airport_escape' || orderData.bookingStatus === 'مغلق لهروب العاملة من المطار') ? (
                  <div className="text-right">
                    <div className="flex items-center gap-2">
                      <CheckCircleIcon className="w-6 h-6 text-teal-800" aria-label="تم الاستلام" />
                      <span className="text-gray-700">
                        {orderData.receipt.method === 'direct' ? 'مباشر' :
                         orderData.receipt.method === 'indirect' ? 'غير مباشر' :
                         orderData.receipt.method === 'intermediary' ? 'عن طريق وسيط' :
                         (orderData.receipt.method === 'airport_escape' || orderData.bookingStatus === 'مغلق لهروب العاملة من المطار') ? 'هروب من المطار' :
                         'غير محدد'}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-3">
                    {!canCompleteStep('receipt') && (
                      <span className="text-red-600 text-sm flex items-center gap-1">
                        {!isArrivalDatePassed() && orderData.destinations?.arrivalDateTime
                          ? (() => {
                              const arrivalDate = new Date(orderData.destinations.arrivalDateTime);
                              const isValidDate = !isNaN(arrivalDate.getTime());
                              if (isValidDate) {
                                return (
                                  <>
                                    <AlarmClock className="inline-block w-4 h-4" />
                                    لا يمكن الاستلام قبل موعد الوصول ({arrivalDate.toLocaleDateString('ar-SA')} {arrivalDate.toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' })})
                                  </>
                                );
                              }
                              return (
                                  <>
                                    <AlarmClock className="inline-block w-4 h-4" />
                                    لا يمكن الاستلام قبل موعد الوصول
                                  </>
                              );
                            })()
                          : !orderData.destinations?.arrivalDateTime
                            ? '⚠️ يجب تحديد موعد الوصول أولاً'
                            : `يجب إكمال: ${getPreviousIncompleteStep('receipt')}`
                        }
                      </span>
                    )}
                    <div className="space-y-2 flex flex-row flex-wrap justify-center gap-4 sm:gap-6">
                      <div className={`flex items-center gap-2 text-right ${!canCompleteStep('receipt') ? 'opacity-50 pointer-events-none' : ''}`}>
                        <input
                          type="radio"
                          id="receipt-direct"
                          name="receipt-method"
                          value="direct"
                          className="ml-2"
                          checked={orderData.receipt.method === 'direct'}
                          disabled={!canCompleteStep('receipt')}
                          onChange={async (e) => {
                            if (e.target.checked && canCompleteStep('receipt')) {
                              // تأكيد الاستلام تلقائياً عند اختيار الطريقة
                              setUpdating(true);
                              try {
                                const res = await fetch(`/api/track_order/${id}`, {
                                  method: 'PATCH',
                                  headers: { 'Content-Type': 'application/json' },
                                  body: JSON.stringify({ 
                                    field: 'receipt', 
                                    value: true,
                                    section: 'receipt',
                                    updatedData: { method: 'direct' }
                                  }),
                                });
                                if (res.ok) {
                                  await fetchOrderData();
                                }
                              } catch (error) {
                                console.error('Error updating receipt:', error);
                              } finally {
                                setUpdating(false);
                              }
                            }
                          }}
                        />
                        <label htmlFor="receipt-direct" className="text-gray-700">مباشر</label>
                      </div>
                      <div className={`flex items-center gap-2 text-right ${!canCompleteStep('receipt') ? 'opacity-50 pointer-events-none' : ''}`}>
                        <input
                          type="radio"
                          id="receipt-indirect"
                          name="receipt-method"
                          value="indirect"
                          className="ml-2"
                          checked={orderData.receipt.method === 'indirect'}
                          disabled={!canCompleteStep('receipt')}
                          onChange={async (e) => {
                            if (e.target.checked && canCompleteStep('receipt')) {
                              // تأكيد الاستلام تلقائياً عند اختيار الطريقة
                              setUpdating(true);
                              try {
                                const res = await fetch(`/api/track_order/${id}`, {
                                  method: 'PATCH',
                                  headers: { 'Content-Type': 'application/json' },
                                  body: JSON.stringify({ 
                                    field: 'receipt', 
                                    value: true,
                                    section: 'receipt',
                                    updatedData: { method: 'indirect' }
                                  }),
                                });
                                if (res.ok) {
                                  await fetchOrderData();
                                }
                              } catch (error) {
                                console.error('Error updating receipt:', error);
                              } finally {
                                setUpdating(false);
                              }
                            }
                          }}
                        />
                        <label htmlFor="receipt-indirect" className="text-gray-700">غير مباشر</label>
                      </div>
                      <div className={`flex items-center gap-2 text-right ${!canCompleteStep('receipt') ? 'opacity-50 pointer-events-none' : ''}`}>
                        <input
                          type="radio"
                          id="receipt-intermediary"
                          name="receipt-method"
                          value="intermediary"
                          className="ml-2"
                          checked={orderData.receipt.method === 'intermediary'}
                          disabled={!canCompleteStep('receipt')}
                          onChange={async (e) => {
                            if (e.target.checked && canCompleteStep('receipt')) {
                              // تأكيد الاستلام تلقائياً عند اختيار الطريقة
                              setUpdating(true);
                              try {
                                const res = await fetch(`/api/track_order/${id}`, {
                                  method: 'PATCH',
                                  headers: { 'Content-Type': 'application/json' },
                                  body: JSON.stringify({ 
                                    field: 'receipt', 
                                    value: true,
                                    section: 'receipt',
                                    updatedData: { method: 'intermediary' }
                                  }),
                                });
                                if (res.ok) {
                                  await fetchOrderData();
                                }
                              } catch (error) {
                                console.error('Error updating receipt:', error);
                              } finally {
                                setUpdating(false);
                              }
                            }
                          }}
                        />
                        <label htmlFor="receipt-intermediary" className="text-gray-700">عن طريق وسيط</label>
                      </div>

                      <div className={`flex items-center gap-2 text-right ${!canCompleteStep('receipt') ? 'opacity-50 pointer-events-none' : ''}`}>
                        <input
                          type="radio"
                          id="receipt-airport-escape"
                          name="receipt-method"
                          value="airport_escape"
                          className="ml-2"
                          checked={orderData.receipt.method === 'airport_escape' || orderData.bookingStatus === 'مغلق لهروب العاملة من المطار'}
                          disabled={!canCompleteStep('receipt')}
                          onChange={(e) => {
                            if (e.target.checked && canCompleteStep('receipt')) {
                              handleOpenAirportEscapeModal();
                            }
                          }}
                        />
                        <label htmlFor="receipt-airport-escape" className="text-gray-700">تسجيل هروب من المطار</label>
                      </div>
                    </div>
                  </div>
                ),
              },
              // حقول deliveryDetails - تظهر عند اختيار أي طريقة استلام
              ...(orderData.receipt.received && orderData.receipt.method ? [
                {
                  label: 'تاريخ ووقت الاستلام',
                  value: isDeliveryDetailsEditMode ? (
                    // Editable mode - حقل إدخال
                    <div className="flex flex-col">
                      <div className="flex items-center gap-2">
                        <input
                          type="date"
                          value={deliveryDetails.deliveryDate}
                          onChange={(e) => {
                            setDeliveryDetails({ ...deliveryDetails, deliveryDate: e.target.value });
                            // مسح الخطأ عند تغيير القيمة
                            if (deliveryDetailsErrors.deliveryDate) {
                              setDeliveryDetailsErrors({ ...deliveryDetailsErrors, deliveryDate: '' });
                            }
                          }}
                          className={`flex-1 border rounded-md px-3 py-2 focus:outline-none focus:ring-2 text-right ${
                            deliveryDetailsErrors.deliveryDate 
                              ? 'border-red-500 focus:ring-red-500' 
                              : 'border-gray-300 focus:ring-teal-800'
                          }`}
                          required
                        />
                        <input
                          type="time"
                          value={deliveryDetails.deliveryTime}
                          onChange={(e) => {
                            setDeliveryDetails({ ...deliveryDetails, deliveryTime: e.target.value });
                            if (deliveryDetailsErrors.deliveryTime) {
                              setDeliveryDetailsErrors({ ...deliveryDetailsErrors, deliveryTime: '' });
                            }
                          }}
                          className={`flex-1 border rounded-md px-3 py-2 focus:outline-none focus:ring-2 text-right ${
                            deliveryDetailsErrors.deliveryTime
                              ? 'border-red-500 focus:ring-red-500'
                              : 'border-gray-300 focus:ring-teal-800'
                          }`}
                          required
                        />
                      </div>
                      {deliveryDetailsErrors.deliveryDate && (
                        <span className="text-red-600 text-sm text-right mt-1 block">
                          {deliveryDetailsErrors.deliveryDate}
                        </span>
                      )}
                      {deliveryDetailsErrors.deliveryTime && (
                        <span className="text-red-600 text-sm text-right mt-1 block">
                          {deliveryDetailsErrors.deliveryTime}
                        </span>
                      )}
                    </div>
                  ) : (
                    // Non-editable mode - عرض البيانات المحفوظة
                    <div className="flex items-center justify-start gap-2 text-right text-gray-700 border border-gray-300 rounded-md px-3 py-2 bg-gray-50">
                      <span>
                        {orderData.deliveryDetails?.deliveryDate && orderData.deliveryDetails?.deliveryTime
                          ? `${orderData.deliveryDetails.deliveryDate} - ${orderData.deliveryDetails.deliveryTime}`
                          : orderData.deliveryDetails?.deliveryDate || orderData.deliveryDetails?.deliveryTime || 'غير محدد'}
                      </span>
                    </div>
                  ),
                },
                {
                  label: 'التكلفة',
                  value: isDeliveryDetailsEditMode ? (
                    // Editable mode
                    <input
                      type="number"
                      step="0.01"
                      value={deliveryDetails.cost}
                      onChange={(e) => setDeliveryDetails({ ...deliveryDetails, cost: e.target.value })}
                      placeholder=""
                      className="w-full border border-gray-300 rounded-md px-3 py-2 focus:outline-none focus:ring-2 focus:ring-teal-800 text-right"
                    />
                  ) : (
                    // Non-editable mode
                    <div className="text-right text-gray-700 border border-gray-300 rounded-md px-3 py-2 bg-gray-50">
                      {orderData.deliveryDetails?.cost || 'غير محدد'}
                    </div>
                  ),
                },
                {
                  label: 'ملاحظات الاستلام',
                  value: isDeliveryDetailsEditMode ? (
                    // Editable mode
                    <textarea
                      value={deliveryDetails.deliveryNotes}
                      onChange={(e) => setDeliveryDetails({ ...deliveryDetails, deliveryNotes: e.target.value })}
                      rows={3}
                      placeholder="أدخل ملاحظات الاستلام..."
                      className="w-full border border-gray-300 rounded-md px-3 py-2 focus:outline-none focus:ring-2 focus:ring-teal-800 text-right"
                    />
                  ) : (
                    // Non-editable mode
                    <div className="text-right text-gray-700 border border-gray-300 rounded-md px-3 py-2 bg-gray-50 whitespace-pre-wrap min-h-[80px]">
                      {orderData.deliveryDetails?.deliveryNotes || 'لا توجد ملاحظات'}
                    </div>
                  ),
                },
                {
                  label: 'ملف الاستلام',
                  value: (
                    <div className="file-upload-display border border-none rounded-md p-1 flex justify-between items-center">
                      <span className="text-gray-500 text-md pr-2 flex items-center gap-2">
                        {(() => {
                          const deliveryFileToShow =
                            orderData.deliveryDetails?.deliveryFile ?? deliveryDetails.deliveryFile;

                          if (deliveryFileToShow) {
                            return (
                              <>
                                <a
                                  href={deliveryFileToShow}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-teal-800 hover:underline"
                                >
                                  {deliveryFileToShow.split('/').pop()}
                                </a>
                                <button
                                  aria-label="حذف ملف الاستلام"
                                  className="text-red-600 hover:text-red-700 text-lg font-bold disabled:opacity-50"
                                  onClick={handleDeleteDeliveryFile}
                                  disabled={updating}
                                >
                                  ×
                                </button>
                              </>
                            );
                          }

                          return isDeliveryDetailsEditMode ? 'إرفاق ملف الاستلام' : 'لا يوجد ملف';
                        })()}
                      </span>
                      {isDeliveryDetailsEditMode &&
                        !(orderData.deliveryDetails?.deliveryFile ?? deliveryDetails.deliveryFile) && (
                        // Editable mode - زر رفع الملف يظهر فقط في وضع التعديل
                        <>
                          <input
                            type="file"
                            id="file-upload-delivery"
                            className="hidden"
                            accept="application/pdf,image/*"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              if (file) {
                                setUpdating(true);
                                try {
                                  const res = await fetch(`/api/upload-presigned-url/${id}`);
                                  if (!res.ok) throw new Error('فشل في الحصول على رابط الرفع');
                                  const { url, filePath } = await res.json();

                                  const uploadRes = await fetch(url, {
                                    method: 'PUT',
                                    body: file,
                                    headers: {
                                      'Content-Type': file.type || 'application/octet-stream',
                                      'x-amz-acl': 'public-read',
                                    },
                                  });

                                  if (!uploadRes.ok) throw new Error('فشل في رفع الملف');

                                  setDeliveryDetails({ ...deliveryDetails, deliveryFile: filePath });
                                  await fetch(`/api/track_order/${id}`, {
                                    method: 'PATCH',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({
                                      section: 'deliveryDetails',
                                      updatedData: { ...deliveryDetails, deliveryFile: filePath },
                                    }),
                                  });

                                  await fetchOrderData();
                                  setShowAlertModal({ isOpen: true, message: 'تم رفع ملف الاستلام بنجاح' });
                                } catch (error: any) {
                                  console.error('Error uploading delivery file:', error);
                                  setShowErrorModal({
                                    isOpen: true,
                                    title: 'خطأ في رفع الملف',
                                    message: error.message || 'حدث خطأ أثناء رفع الملف',
                                  });
                                } finally {
                                  setUpdating(false);
                                }
                              }
                            }}
                          />
                          <label
                            htmlFor="file-upload-delivery"
                            className={`bg-teal-800 text-white px-3 py-1 rounded-md text-md cursor-pointer hover:bg-teal-900 ${updating ? 'opacity-50' : ''}`}
                          >
                            اختيار ملف
                          </label>
                        </>
                      )}
                    </div>
                  ),
                },
              ] : []),
            ]}
            actions={[
              // في وضع Non-editable - زر التعديل
              ...(orderData.receipt.received && orderData.receipt.method && !isDeliveryDetailsEditMode ? [
                {
                  label: 'تعديل',
                  type: 'primary' as const,
                  onClick: () => {
                    // تحديث deliveryDetails من orderData عند فتح وضع التعديل
                    if (orderData.deliveryDetails) {
                      setDeliveryDetails({
                        deliveryDate: orderData.deliveryDetails.deliveryDate || '',
                        deliveryTime: orderData.deliveryDetails.deliveryTime || '',
                        deliveryFile: orderData.deliveryDetails.deliveryFile || null,
                        deliveryNotes: orderData.deliveryDetails.deliveryNotes || '',
                        cost: orderData.deliveryDetails.cost?.toString() || '',
                      });
                    }
                    setIsDeliveryDetailsEditMode(true);
                  },
                  disabled: updating,
                },
                {
                  label: 'تسجيل هروب من المطار',
                  type: 'secondary' as const,
                  onClick: handleOpenAirportEscapeModal,
                  disabled: updating,
                },
              ] : []),
              // في وضع Editable - زر الحفظ
              ...(orderData.receipt.received && orderData.receipt.method && isDeliveryDetailsEditMode ? [
                {
                  label: 'حفظ بيانات الاستلام',
                  type: 'primary' as const,
                  onClick: handleSaveDeliveryDetails,
                  disabled: updating,
                },
                {
                  label: 'إلغاء',
                  type: 'secondary' as const,
                  onClick: () => {
                    setIsDeliveryDetailsEditMode(false);
                    // إعادة تعيين البيانات من orderData
                    if (orderData.deliveryDetails) {
                      setDeliveryDetails({
                        deliveryDate: orderData.deliveryDetails.deliveryDate || '',
                        deliveryTime: orderData.deliveryDetails.deliveryTime || '',
                        deliveryFile: orderData.deliveryDetails.deliveryFile || null,
                        deliveryNotes: orderData.deliveryDetails.deliveryNotes || '',
                        cost: orderData.deliveryDetails.cost?.toString() || '',
                      });
                    }
                    setDeliveryDetailsErrors({});
                  },
                  disabled: updating,
                },
              ] : []),
            ]}
          />

          <InfoCard
            title="12- رفع المستندات"
            data={[
              {
                label: 'ملفات أخرى',
                value: (
                  <div className="space-y-3">
                    {/* عرض الملفات الموجودة */}
                    {(() => {
                      const existingFiles = Array.isArray(orderData.documentUpload.files) 
                        ? orderData.documentUpload.files 
                        : orderData.documentUpload.files 
                          ? [orderData.documentUpload.files] 
                          : [];
                      
                      return existingFiles.length > 0 ? (
                        <div className="space-y-2">
                          {existingFiles.map((file, index) => (
                            <div key={index} className="file-upload-display border border-gray-300 rounded-md p-2 flex justify-between items-center bg-gray-50">
                              <span className="text-gray-700 text-sm pr-2 flex items-center gap-2">
                                <a
                                  href={file}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-teal-800 hover:underline"
                                >
                                  {file.split('/').pop() || `ملف ${index + 1}`}
                                </a>
                                <button
                                  aria-label="حذف الملف"
                                  className="text-red-600 hover:text-red-700 text-lg font-bold"
                                  onClick={async () => {
                                    setUpdating(true);
                                    try {
                                      const updatedFiles = existingFiles.filter((_, i) => i !== index);
                                      await fetch(`/api/track_order/${id}`, {
                                        method: 'PATCH',
                                        headers: { 'Content-Type': 'application/json' },
                                        body: JSON.stringify({
                                          section: 'documentUpload',
                                          updatedData: { files: updatedFiles.length > 0 ? updatedFiles : null },
                                        }),
                                      });
                                      await fetchOrderData();
                                      setShowAlertModal({
                                        isOpen: true,
                                        message: 'تم حذف الملف بنجاح',
                                      });
                                    } catch (error: any) {
                                      console.error('Error deleting file:', error);
                                      setShowErrorModal({
                                        isOpen: true,
                                        title: 'خطأ في حذف الملف',
                                        message: error.message || 'حدث خطأ أثناء حذف الملف',
                                      });
                                    } finally {
                                      setUpdating(false);
                                    }
                                  }}
                                >
                                  ×
                                </button>
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : null;
                    })()}
                    
                    {/* حقول الرفع */}
                    {documentUploadFields.map((fieldIndex, idx) => (
                      <div key={fieldIndex} className="file-upload-display border border-gray-300 rounded-md p-2 flex justify-between items-center">
                        <span className="text-gray-500 text-md pr-2">
                          إرفاق ملف {idx + 1}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            className="bg-teal-600 text-white px-3 py-1 rounded-md text-md cursor-pointer hover:bg-teal-700 disabled:opacity-50 flex items-center gap-1"
                            onClick={() => {
                              const newIndex = Math.max(...documentUploadFields, -1) + 1;
                              setDocumentUploadFields([...documentUploadFields, newIndex]);
                            }}
                            disabled={updating}
                            title="إضافة مستند آخر"
                          >
                            +
                          </button>
                          <input
                            type="file"
                            id={`file-upload-${fieldIndex}`}
                            className="hidden"
                            accept="application/pdf,image/*"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              if (file) {
                                setUpdating(true);
                                try {
                                  const res = await fetch(`/api/upload-presigned-url/${id}`);
                                  if (!res.ok) throw new Error('فشل في الحصول على رابط الرفع');
                                  const { url, filePath } = await res.json();

                                  const uploadRes = await fetch(url, {
                                    method: 'PUT',
                                    body: file,
                                    headers: {
                                      'Content-Type': file.type || 'application/octet-stream',
                                      'x-amz-acl': 'public-read',
                                    },
                                  });

                                  if (!uploadRes.ok) throw new Error('فشل في رفع الملف');
                                  
                                  // Get existing files
                                  const existingFiles = Array.isArray(orderData.documentUpload.files) 
                                    ? orderData.documentUpload.files 
                                    : orderData.documentUpload.files 
                                      ? [orderData.documentUpload.files] 
                                      : [];
                                  
                                  // Add new file
                                  const updatedFiles = [...existingFiles, filePath];
                                  
                                  await fetch(`/api/track_order/${id}`, {
                                    method: 'PATCH',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({
                                      section: 'documentUpload',
                                      updatedData: { files: updatedFiles },
                                    }),
                                  });

                                  await fetchOrderData();
                                  
                                  // Reset this input
                                  e.target.value = '';
                                  
                                  // Show success message
                                  setShowAlertModal({
                                    isOpen: true,
                                    message: 'تم رفع الملف بنجاح',
                                  });
                                } catch (error: any) {
                                  console.error('Error uploading file:', error);
                                  setShowErrorModal({
                                    isOpen: true,
                                    title: 'خطأ في رفع الملف',
                                    message: error.message || 'حدث خطأ أثناء رفع الملف',
                                  });
                                } finally {
                                  setUpdating(false);
                                }
                              }
                            }}
                          />
                          <label
                            htmlFor={`file-upload-${fieldIndex}`}
                            className="bg-teal-800 text-white px-3 py-1 rounded-md text-md cursor-pointer hover:bg-teal-900 disabled:opacity-50"
                          >
                            اختيار ملف
                          </label>
                          {documentUploadFields.length > 1 && (
                            <button
                              type="button"
                              className="bg-red-600 text-white px-3 py-1 rounded-md text-md cursor-pointer hover:bg-red-700 disabled:opacity-50"
                              onClick={() => {
                                setDocumentUploadFields(documentUploadFields.filter((_, i) => i !== idx));
                              }}
                              disabled={updating}
                              title="إزالة هذا الحقل"
                            >
                              حذف
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ),
              },
            ]}
            actions={[
              { label: 'تأكيد', type: 'primary', onClick: () => console.log('تأكيد رفع المستندات') },
              { label: 'إلغاء التعديل', type: 'secondary', onClick: () => console.log('إلغاء تعديل المستندات') },
            ]}
          />

          <InfoCard
            title="مرفقات الطلب"
            data={[
              {
                label: 'ملف سند الأمر',
                value: (
                  <div className="file-upload-display border border-none rounded-md p-1 flex justify-between items-center">
                    <span className="text-gray-700 text-sm pr-2 flex items-center gap-2">
                      {orderData.orderFiles?.orderDocument ? (
                        <>
                          <a
                            href={orderData.orderFiles.orderDocument}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-teal-800 hover:underline"
                          >
                            {orderData.orderFiles.orderDocument.split('/').pop() || 'فتح الملف'}
                          </a>
                          <button
                            aria-label="حذف ملف سند الأمر"
                            className="text-red-600 hover:text-red-700 text-lg font-bold"
                            disabled={updating}
                            onClick={() => {
                              setShowConfirmModal({
                                isOpen: true,
                                title: 'حذف ملف سند الأمر',
                                message: 'هل أنت متأكد من حذف ملف سند الأمر؟',
                                onConfirm: async () => {
                                  setUpdating(true);
                                  try {
                                    const res = await fetch(`/api/track_order/${id}`, {
                                      method: 'PATCH',
                                      headers: { 'Content-Type': 'application/json' },
                                      body: JSON.stringify({
                                        section: 'orderFiles',
                                        updatedData: { orderDocument: null },
                                      }),
                                    });
                                    if (!res.ok) {
                                      const errorData = await res.json();
                                      throw new Error((errorData as any)?.error || 'فشل في حذف الملف');
                                    }
                                    await fetchOrderData();
                                    setShowAlertModal({ isOpen: true, message: 'تم حذف الملف بنجاح' });
                                  } catch (error: any) {
                                    console.error('Error deleting orderDocument:', error);
                                    setShowErrorModal({
                                      isOpen: true,
                                      title: 'خطأ في حذف الملف',
                                      message: error.message || 'حدث خطأ أثناء حذف الملف',
                                    });
                                  } finally {
                                    setUpdating(false);
                                  }
                                },
                              });
                            }}
                          >
                            ×
                          </button>
                        </>
                      ) : (
                        <span className="text-gray-500">لا يوجد</span>
                      )}
                    </span>

                    <input
                      type="file"
                      id="file-upload-orderDocument"
                      className="hidden"
                      accept="application/pdf"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        setUpdating(true);
                        try {
                          const res = await fetch(`/api/upload-presigned-url/${id}`);
                          if (!res.ok) throw new Error('فشل في الحصول على رابط الرفع');
                          const { url, filePath } = await res.json();

                          const uploadRes = await fetch(url, {
                            method: 'PUT',
                            body: file,
                            headers: {
                              'Content-Type': file.type || 'application/pdf',
                              'x-amz-acl': 'public-read',
                            },
                          });
                          if (!uploadRes.ok) throw new Error('فشل في رفع الملف');

                          const saveRes = await fetch(`/api/track_order/${id}`, {
                            method: 'PATCH',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                              section: 'orderFiles',
                              updatedData: { orderDocument: filePath },
                            }),
                          });
                          if (!saveRes.ok) {
                            const errorData = await saveRes.json();
                            throw new Error((errorData as any)?.error || 'فشل في حفظ رابط الملف');
                          }

                          await fetchOrderData();
                          e.target.value = '';
                          setShowAlertModal({ isOpen: true, message: 'تم رفع ملف سند الأمر بنجاح' });
                        } catch (error: any) {
                          console.error('Error uploading orderDocument:', error);
                          setShowErrorModal({
                            isOpen: true,
                            title: 'خطأ في رفع الملف',
                            message: error.message || 'حدث خطأ أثناء رفع الملف',
                          });
                        } finally {
                          setUpdating(false);
                        }
                      }}
                    />
                    <label
                      htmlFor="file-upload-orderDocument"
                      className={`bg-teal-800 text-white px-3 py-1 rounded-md text-md cursor-pointer hover:bg-teal-900 ${updating ? 'opacity-50 pointer-events-none' : ''}`}
                    >
                      اختيار ملف
                    </label>
                  </div>
                ),
              },
              {
                label: 'ملف العقد',
                value: (
                  <div className="file-upload-display border border-none rounded-md p-1 flex justify-between items-center">
                    <span className="text-gray-700 text-sm pr-2 flex items-center gap-2">
                      {orderData.orderFiles?.contract ? (
                        <>
                          <a
                            href={orderData.orderFiles.contract}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-teal-800 hover:underline"
                          >
                            {orderData.orderFiles.contract.split('/').pop() || 'فتح الملف'}
                          </a>
                          <button
                            aria-label="حذف ملف العقد"
                            className="text-red-600 hover:text-red-700 text-lg font-bold"
                            disabled={updating}
                            onClick={() => {
                              setShowConfirmModal({
                                isOpen: true,
                                title: 'حذف ملف العقد',
                                message: 'هل أنت متأكد من حذف ملف العقد؟',
                                onConfirm: async () => {
                                  setUpdating(true);
                                  try {
                                    const res = await fetch(`/api/track_order/${id}`, {
                                      method: 'PATCH',
                                      headers: { 'Content-Type': 'application/json' },
                                      body: JSON.stringify({
                                        section: 'orderFiles',
                                        updatedData: { contract: null },
                                      }),
                                    });
                                    if (!res.ok) {
                                      const errorData = await res.json();
                                      throw new Error((errorData as any)?.error || 'فشل في حذف الملف');
                                    }
                                    await fetchOrderData();
                                    setShowAlertModal({ isOpen: true, message: 'تم حذف الملف بنجاح' });
                                  } catch (error: any) {
                                    console.error('Error deleting contract:', error);
                                    setShowErrorModal({
                                      isOpen: true,
                                      title: 'خطأ في حذف الملف',
                                      message: error.message || 'حدث خطأ أثناء حذف الملف',
                                    });
                                  } finally {
                                    setUpdating(false);
                                  }
                                },
                              });
                            }}
                          >
                            ×
                          </button>
                        </>
                      ) : (
                        <span className="text-gray-500">لا يوجد</span>
                      )}
                    </span>

                    <input
                      type="file"
                      id="file-upload-contract"
                      className="hidden"
                      accept="application/pdf"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        setUpdating(true);
                        try {
                          const res = await fetch(`/api/upload-presigned-url/${id}`);
                          if (!res.ok) throw new Error('فشل في الحصول على رابط الرفع');
                          const { url, filePath } = await res.json();

                          const uploadRes = await fetch(url, {
                            method: 'PUT',
                            body: file,
                            headers: {
                              'Content-Type': file.type || 'application/pdf',
                              'x-amz-acl': 'public-read',
                            },
                          });
                          if (!uploadRes.ok) throw new Error('فشل في رفع الملف');

                          const saveRes = await fetch(`/api/track_order/${id}`, {
                            method: 'PATCH',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                              section: 'orderFiles',
                              updatedData: { contract: filePath },
                            }),
                          });
                          if (!saveRes.ok) {
                            const errorData = await saveRes.json();
                            throw new Error((errorData as any)?.error || 'فشل في حفظ رابط الملف');
                          }

                          await fetchOrderData();
                          e.target.value = '';
                          setShowAlertModal({ isOpen: true, message: 'تم رفع ملف العقد بنجاح' });
                        } catch (error: any) {
                          console.error('Error uploading contract:', error);
                          setShowErrorModal({
                            isOpen: true,
                            title: 'خطأ في رفع الملف',
                            message: error.message || 'حدث خطأ أثناء رفع الملف',
                          });
                        } finally {
                          setUpdating(false);
                        }
                      }}
                    />
                    <label
                      htmlFor="file-upload-contract"
                      className={`bg-teal-800 text-white px-3 py-1 rounded-md text-md cursor-pointer hover:bg-teal-900 ${updating ? 'opacity-50 pointer-events-none' : ''}`}
                    >
                      اختيار ملف
                    </label>
                  </div>
                ),
              },
            ]}
            actions={[]}
          />

          <section id="tickets-details" className="mt-12 mb-10" dir="rtl">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4 border-b border-teal-200 pb-2">
              <h2 className="text-2xl font-bold text-teal-800 text-right">بيانات التذكرة</h2>
              <Link href="/admin/flights">
                <span className="text-sm text-teal-700 hover:text-teal-900 hover:underline font-medium cursor-pointer">
                  جدول كل الرحلات
                </span>
              </Link>
            </div>
            {!orderData.ticketsDetails?.length ? (
              <p className="text-gray-600 text-right bg-gray-50 border border-gray-200 rounded-lg p-4">
                لا توجد سجلات تذاكر مستخرجة لهذا الطلب بعد. يمكنك رفع ملف التذكرة في قسم الوجهات ثم اختيار استخراج البيانات.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-gray-200 shadow-sm bg-white">
                <table className="min-w-full text-sm text-right">
                  <thead className="bg-teal-900 text-white">
                    <tr>
                      <th className="px-3 py-2 font-semibold whitespace-nowrap">مرجع الحجز</th>
                      <th className="px-3 py-2 font-semibold whitespace-nowrap">الخطوط</th>
                      <th className="px-3 py-2 font-semibold whitespace-nowrap">رقم الرحلة</th>
                      <th className="px-3 py-2 font-semibold whitespace-nowrap">مغادرة</th>
                      <th className="px-3 py-2 font-semibold whitespace-nowrap">وقت المغادرة</th>
                      <th className="px-3 py-2 font-semibold whitespace-nowrap">وصول</th>
                      <th className="px-3 py-2 font-semibold whitespace-nowrap">وقت الوصول</th>
                      <th className="px-3 py-2 font-semibold whitespace-nowrap">من</th>
                      <th className="px-3 py-2 font-semibold whitespace-nowrap">إلى</th>
                      <th className="px-3 py-2 font-semibold whitespace-nowrap">ملف</th>
                      <th className="px-3 py-2 font-semibold whitespace-nowrap">تاريخ الاستخراج</th>
                      <th className="px-3 py-2 font-semibold whitespace-nowrap w-16">حذف</th>
                    </tr>
                  </thead>
                  <tbody>
                    {orderData.ticketsDetails.map((row) => (
                      <tr key={row.id} className="border-t border-gray-200 hover:bg-teal-50/40">
                        <td className="px-3 py-2">{row.reference_id ?? '—'}</td>
                        <td className="px-3 py-2">{row.airlines ?? '—'}</td>
                        <td className="px-3 py-2">{row.flight_number ?? '—'}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{row.departure_date ?? '—'}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{row.departure_time ?? '—'}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{row.arrival_date ?? '—'}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{row.arrival_time ?? '—'}</td>
                        <td className="px-3 py-2 font-mono text-xs">{row.departure_airport ?? '—'}</td>
                        <td className="px-3 py-2 font-mono text-xs">{row.arrival_airport ?? '—'}</td>
                        <td className="px-3 py-2">
                          {row.ticketFile ? (
                            <a
                              href={row.ticketFile}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-teal-800 hover:underline"
                            >
                              عرض
                            </a>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap text-xs text-gray-600">
                          {row.createdAt
                            ? new Date(row.createdAt).toLocaleString('ar-SA', {
                                dateStyle: 'short',
                                timeStyle: 'short',
                              })
                            : '—'}
                        </td>
                        <td className="px-3 py-2 text-center">
                          <button
                            type="button"
                            title="حذف السجل"
                            disabled={updating}
                            className="inline-flex items-center justify-center p-1.5 rounded-md text-red-600 hover:bg-red-50 disabled:opacity-50"
                            onClick={() => handleDeleteTicketRow(row.id)}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          </div>
          <div
            className={canFloatTimelineLeft ? '' : 'mt-6'}
            style={
              canFloatTimelineLeft
                ? {
                    position: 'absolute',
                    top: 0,
                    left: '-236px',
                    width: '224px',
                  }
                : undefined
            }
          >
            <OrderActivityTimeline
              logs={orderData.activityLogs || []}
              onAddNoteClick={() => setShowStickyNoteModal(true)}
              stickyNotesCount={stickyNotesCount}
              maxStickyNotes={MAX_STICKY_NOTES}
            />
          </div>
          </div>
        </main>

        {/* Feedback when order reaches receipt stage - يظهر فقط عند وجود ملف استلام */}
        {orderData.deliveryDetails?.deliveryFile && (
          <div className="fixed bottom-0 left-0 right-0 bg-teal-800 text-white py-4 px-6 shadow-lg z-40" dir="rtl">
            <div className="max-w-7xl mx-auto flex items-center justify-center gap-3">
              <CheckCircleIcon className="w-6 h-6 text-white" />
              <span className="text-lg font-medium">تم انهاء الطلب</span>
            </div>
          </div>
        )}

        {/* Modals */}
        <ConfirmModal />
        
        {/* Cancel Modal */}
        {showCancelModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50">
            <div
              className="bg-white rounded-lg shadow-lg w-11/12 md:w-1/2 p-6"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="text-lg font-bold text-gray-900 mb-4 text-right">إلغاء العقد</h3>
              <p className="text-gray-700 mb-4 text-right">هل أنت متأكد من إلغاء العقد؟ هذا الإجراء لا يمكن التراجع عنه.</p>
              <div className="mb-4">
                <label className="block text-right text-gray-700 mb-2 font-medium">
                  تاريخ ووقت الإلغاء <span className="text-red-500">*</span>
                </label>
                <input
                  type="datetime-local"
                  value={cancellationDateTime}
                  onChange={(e) => setCancellationDateTime(e.target.value)}
                  className="w-full px-4 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-500"
                  dir="ltr"
                  autoFocus
                />
              </div>
              <div className="mb-4">
                <label className="block text-right text-gray-700 mb-2 font-medium">
                  سبب الإلغاء <span className="text-red-500">*</span>
                </label>
                <textarea
                  value={cancellationReason}
                  onChange={(e) => setCancellationReason(e.target.value)}
                  placeholder="يرجى كتابة سبب الإلغاء..."
                  className="w-full px-4 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-500 text-right"
                  rows={4}
                  dir="rtl"
                />
              </div>
              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  className="px-4 py-2 border border-gray-300 text-gray-700 rounded-md hover:bg-gray-50"
                  onClick={() => {
                    setShowCancelModal(false);
                    setCancellationReason('');
                    setCancellationDateTime('');
                  }}
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  className="px-4 py-2 bg-teal-800 text-white rounded-md hover:bg-teal-900"
                  onClick={handleConfirmCancel}
                  disabled={updating}
                >
                  {updating ? 'جاري الإلغاء...' : 'تأكيد الإلغاء'}
                </button>
              </div>
            </div>
          </div>
        )}

        <AlertModal />
        <RejectedModal />
        <CancelledModal />
        <LoadingModal />

        {ticketExtractPromptOpen && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black bg-opacity-50">
            <div
              className="bg-white rounded-lg shadow-lg w-11/12 md:w-1/3 p-6"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="text-lg font-bold text-gray-900 mb-2 text-right">استخراج بيانات التذكرة</h3>
              <p className="text-gray-700 mb-6 text-right">
                هل تريد استخراج بيانات التذكرة؟ بعد الاستخراج الناجح سيتم حفظ النتيجة في قاعدة البيانات.
              </p>
              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  className="px-4 py-2 border border-gray-300 text-gray-700 rounded-md hover:bg-gray-50"
                  onClick={() => setTicketExtractPromptOpen(false)}
                >
                  لا
                </button>
                <button
                  type="button"
                  className="px-4 py-2 bg-teal-800 text-white rounded-md hover:bg-teal-900"
                  onClick={() => {
                    const f = destinationsPendingFile;
                    if (f) void runTicketDataExtraction(f);
                    else setTicketExtractPromptOpen(false);
                  }}
                >
                  نعم
                </button>
              </div>
            </div>
          </div>
        )}

        {ticketExtracting && (
          <div className="fixed inset-0 z-[65] flex items-center justify-center bg-black bg-opacity-50">
            <div
              className="bg-white rounded-lg shadow-lg w-11/12 md:w-1/3 p-8 text-center"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="animate-spin rounded-full h-16 w-16 border-b-2 border-teal-900 mx-auto mb-6" />
              <p className="text-gray-800 text-lg font-medium">جاري استخراج بيانات التذكرة...</p>
            </div>
          </div>
        )}

        {ticketExtractResultModal.open && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black bg-opacity-50 p-4">
            <div
              className="bg-white rounded-lg shadow-lg w-full max-w-2xl max-h-[90vh] flex flex-col p-6 overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="text-lg font-bold text-gray-900 mb-3 text-right shrink-0">
                نتيجة الاستخراج — تعديل البيانات
              </h3>
              {ticketExtractResultModal.saveError ? (
                <p className="text-sm text-red-600 mb-3 text-right border border-red-200 bg-red-50 rounded-md p-2">
                  تنبيه: {ticketExtractResultModal.saveError}
                </p>
              ) : (
                <p className="text-sm text-green-700 mb-3 text-right">
                  تم حفظ البيانات في قاعدة البيانات. يمكنك تعديل الحقول ثم حفظ التعديلات.
                </p>
              )}
              {ticketExtractResultModal.ticketFileUrl ? (
                <p className="text-sm text-right mb-4">
                  <span className="text-gray-600">ملف التذكرة المرفوع: </span>
                  <a
                    href={ticketExtractResultModal.ticketFileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-teal-800 hover:underline break-all"
                  >
                    عرض الملف
                  </a>
                </p>
              ) : null}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-right" dir="rtl">
                <label className="flex flex-col gap-1">
                  <span className="text-sm font-medium text-gray-700">مرجع الحجز (PNR)</span>
                  <input
                    type="text"
                    className="border border-gray-300 rounded-md px-3 py-2 text-right"
                    value={ticketExtractResultModal.form.reference_id}
                    onChange={(e) => updateTicketExtractForm('reference_id', e.target.value)}
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-sm font-medium text-gray-700">الخطوط</span>
                  <input
                    type="text"
                    className="border border-gray-300 rounded-md px-3 py-2 text-right"
                    value={ticketExtractResultModal.form.airlines}
                    onChange={(e) => updateTicketExtractForm('airlines', e.target.value)}
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-sm font-medium text-gray-700">رقم الرحلة</span>
                  <input
                    type="text"
                    className="border border-gray-300 rounded-md px-3 py-2 text-right"
                    value={ticketExtractResultModal.form.flight_number}
                    onChange={(e) => updateTicketExtractForm('flight_number', e.target.value)}
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-sm font-medium text-gray-700">تاريخ المغادرة</span>
                  <input
                    type="date"
                    className="border border-gray-300 rounded-md px-3 py-2 text-right"
                    value={ticketExtractResultModal.form.departure_date}
                    onChange={(e) => updateTicketExtractForm('departure_date', e.target.value)}
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-sm font-medium text-gray-700">وقت المغادرة</span>
                  <input
                    type="text"
                    className="border border-gray-300 rounded-md px-3 py-2 text-right"
                    placeholder="مثال: 10:40 PM"
                    value={ticketExtractResultModal.form.departure_time}
                    onChange={(e) => updateTicketExtractForm('departure_time', e.target.value)}
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-sm font-medium text-gray-700">تاريخ الوصول</span>
                  <input
                    type="date"
                    className="border border-gray-300 rounded-md px-3 py-2 text-right"
                    value={ticketExtractResultModal.form.arrival_date}
                    onChange={(e) => updateTicketExtractForm('arrival_date', e.target.value)}
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-sm font-medium text-gray-700">وقت الوصول</span>
                  <input
                    type="text"
                    className="border border-gray-300 rounded-md px-3 py-2 text-right"
                    placeholder="مثال: 03:45 PM"
                    value={ticketExtractResultModal.form.arrival_time}
                    onChange={(e) => updateTicketExtractForm('arrival_time', e.target.value)}
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-sm font-medium text-gray-700">مطار المغادرة</span>
                  <input
                    type="text"
                    className="border border-gray-300 rounded-md px-3 py-2 text-right font-mono"
                    value={ticketExtractResultModal.form.departure_airport}
                    onChange={(e) => updateTicketExtractForm('departure_airport', e.target.value)}
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-sm font-medium text-gray-700">مطار الوصول</span>
                  <input
                    type="text"
                    className="border border-gray-300 rounded-md px-3 py-2 text-right font-mono"
                    value={ticketExtractResultModal.form.arrival_airport}
                    onChange={(e) => updateTicketExtractForm('arrival_airport', e.target.value)}
                  />
                </label>
              </div>
              <div className="flex flex-wrap justify-end gap-2 mt-6 shrink-0">
                <button
                  type="button"
                  className="px-4 py-2 border border-gray-300 text-gray-700 rounded-md hover:bg-gray-50"
                  onClick={closeTicketExtractResultModal}
                  disabled={ticketExtractResultModal.savingEdit}
                >
                  إغلاق
                </button>
                <button
                  type="button"
                  className="px-6 py-2 bg-teal-800 text-white rounded-md hover:bg-teal-900 disabled:opacity-50"
                  onClick={() => void handleSaveTicketExtractEdits()}
                  disabled={ticketExtractResultModal.savingEdit}
                >
                  {ticketExtractResultModal.savingEdit ? 'جاري الحفظ...' : 'حفظ التعديلات'}
                </button>
              </div>
            </div>
          </div>
        )}
        {orderData?.clientInfo?.id && (
          <VisaModal
            isHidden={!showVisaModal}
            setIsHidden={(v) => setShowVisaModal(!v)}
            visaInfo={visaInfo}
            setVisaInfo={setVisaInfo}
            fetchVisas={() => setVisaRefetchTrigger((t) => t + 1)}
            setNotification={(n) => {
              if (n) {
                if (n.type === 'success') setShowAlertModal({ isOpen: true, message: n.message });
                else setShowErrorModal({ isOpen: true, title: 'حدث خطأ', message: n.message });
              }
            }}
            clientId={orderData.clientInfo.id}
            isEditMode={false}
            nationalities={nationalities}
            professions={professions}
          />
        )}
        {showCreateAccountingModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-3 sm:p-6 overflow-y-auto" dir="rtl">
            <div
              className="bg-white rounded-2xl shadow-2xl border border-gray-100 w-full max-w-5xl max-h-[92vh] overflow-y-auto p-5 sm:p-7 transition-all my-auto"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="flex items-center justify-between pb-4 mb-6 border-b border-gray-200">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-teal-900 text-white flex items-center justify-center shadow-sm">
                    <FaFileInvoiceDollar className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-lg sm:text-xl font-bold text-gray-900">
                      {isAccountingEditMode ? 'تعديل السجلات المحاسبية' : 'انشاء سجلات محاسبية'}
                    </h3>
                    <p className="text-xs text-gray-500 mt-0.5">طلب رقم #{id} - العميل: {orderData?.clientInfo?.name || '-'}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCreateAccountingModal(false)}
                  className="text-gray-400 hover:text-gray-600 p-1.5 rounded-lg hover:bg-gray-100 transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Smart Invoice Extraction Banner */}
              <div className="mb-6 p-4 rounded-xl border border-teal-200 bg-teal-50/70">
                <input
                  type="file"
                  ref={accountingContractInputRef}
                  className="hidden"
                  accept="application/pdf,image/jpeg,image/png"
                  onChange={(e) => handleAccountingModalFileUpload(e, 'contract')}
                />
                <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                  {accountingModalContract ? (
                    <>
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-teal-700 text-white flex items-center justify-center flex-shrink-0 shadow-sm">
                          <CheckCircle className="w-5 h-5" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <h4 className="text-sm font-bold text-teal-950">ملف الفاتورة مرفوع</h4>
                            {justExtractedAccountingContract && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-teal-100 text-teal-800 border border-teal-300 animate-pulse">
                                ✓ تم استخراج المبالغ بنجاح
                              </span>
                            )}
                          </div>
                          <p className="text-gray-600 text-xs mt-0.5">
                            تم ربط ملف الفاتورة بالطلب واستخراج المبالغ المالية تلقائياً.
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 w-full md:w-auto">
                        <a
                          href={accountingModalContract}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex-1 md:flex-none flex items-center justify-center gap-1.5 px-3.5 py-2 border border-teal-300 bg-white text-teal-900 rounded-lg text-xs font-medium hover:bg-teal-50 transition shadow-2xs"
                        >
                          <svg className="w-3.5 h-3.5 text-teal-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                          </svg>
                          <span>عرض ملف الفاتورة</span>
                        </a>
                        <button
                          type="button"
                          disabled={updating || isUploadingAccountingContract || isExtractingAccountingContract}
                          onClick={() => accountingContractInputRef.current?.click()}
                          className="flex items-center justify-center gap-1 px-3 py-2 border border-gray-300 bg-white text-gray-700 rounded-lg text-xs font-medium hover:bg-gray-50 hover:text-gray-900 transition"
                        >
                          <svg className="w-3.5 h-3.5 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                          </svg>
                          <span>تغيير الملف</span>
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-teal-900 text-white flex items-center justify-center flex-shrink-0 shadow-sm">
                          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" /></svg>
                        </div>
                        <div>
                          <h4 className="text-sm font-bold text-teal-950">استخراج ذكي لبيانات الفاتورة</h4>
                          <p className="text-gray-500 text-xs mt-0.5">
                            قم برفع ملف الفاتورة (PDF أو صورة) وسيقوم الذكاء الاصطناعي باستخراج المبالغ وتعبئة الفاتورة تلقائياً.
                          </p>
                        </div>
                      </div>
                      
                      <div className="w-full md:w-auto flex-shrink-0">
                        <button
                          type="button"
                          disabled={updating || isUploadingAccountingContract || isExtractingAccountingContract}
                          className={`w-full md:w-auto flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg text-xs sm:text-sm font-medium transition duration-200 ${
                            isUploadingAccountingContract || isExtractingAccountingContract
                              ? 'bg-gray-300 text-gray-500 cursor-wait'
                              : 'bg-teal-900 text-white hover:bg-teal-800 shadow-sm'
                          }`}
                          onClick={() => accountingContractInputRef.current?.click()}
                        >
                          {isUploadingAccountingContract || isExtractingAccountingContract ? (
                            <>
                              <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-current"></div>
                              <span>جاري استخراج بيانات الفاتورة...</span>
                            </>
                          ) : (
                            <>
                              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" /></svg>
                              <span>رفع ملف الفاتورة</span>
                            </>
                          )}
                        </button>
                        {accountingModalErrors['contract'] && <p className="text-red-500 text-xs mt-1 text-center font-medium">{accountingModalErrors['contract']}</p>}
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* Invoice Layout */}
              <div className="mb-6 bg-white border border-gray-200 rounded-xl shadow-2xs overflow-hidden">
                <div className="bg-gray-50 border-b border-gray-200 px-4 py-3">
                  <h3 className="text-sm sm:text-base font-bold text-gray-800 flex items-center gap-2">
                    <svg className="w-4 h-4 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                    تفاصيل الفاتورة والدفع
                  </h3>
                </div>

                <div className="p-4 sm:p-5">
                  <div className="flex flex-col lg:flex-row gap-6">
                    
                    {/* Right Side: Payment Methods */}
                    <div className="lg:w-1/3 flex flex-col gap-2.5">
                      <h4 className="text-xs font-bold text-gray-500 uppercase">اختر طريقة الدفع</h4>
                      {[
                        { option: 'دفعة واحدة', value: 'cash' as const, imgSrc: <CashIcon className="w-5 h-5" /> },
                        { option: 'دفعتين', value: 'two-installments' as const, imgSrc: <CreditCardIcon className="w-5 h-5" /> },
                        { option: 'ثلاث دفعات', value: 'three-installments' as const, imgSrc: <CurrencyDollarIcon className="w-5 h-5" /> },
                        { option: 'مخصص', value: 'custom' as const, imgSrc: <CurrencyDollarIcon className="w-5 h-5" /> },
                      ].map(({ option, value, imgSrc }, index) => (
                        <label key={index} className="payment-option block cursor-pointer">
                          <input
                            type="radio"
                            name="accountingPaymentMethod"
                            value={value}
                            checked={accountingModalPaymentMethod === value}
                            onChange={() => setAccountingModalPaymentMethod(value)}
                            className="hidden"
                          />
                          <div className={`payment-button flex items-center justify-between p-3 border rounded-xl transition-all ${
                            accountingModalPaymentMethod === value 
                              ? 'border-teal-800 bg-teal-900 text-white shadow-sm' 
                              : 'border-gray-200 bg-white text-gray-700 hover:border-teal-300 hover:bg-teal-50/30'
                          }`}>
                            <span className="text-sm font-semibold">{option}</span>
                            <div className={`p-1 rounded ${accountingModalPaymentMethod === value ? 'text-white' : 'text-gray-500'}`}>
                              {imgSrc}
                            </div>
                          </div>
                        </label>
                      ))}
                      
                      {/* Promissory Note Upload if not cash */}
                      {accountingModalPaymentMethod !== 'cash' && (
                        <div className="mt-2 p-3.5 bg-orange-50/80 border border-orange-200 rounded-xl">
                          <label className="text-xs font-bold text-orange-900 flex items-center gap-1 mb-2">
                            <span className="text-red-500">*</span>
                            رفع ملف سند الأمر
                          </label>
                          <input
                            type="file"
                            ref={accountingOrderDocInputRef}
                            className="hidden"
                            accept="application/pdf,image/jpeg,image/png"
                            onChange={(e) => handleAccountingModalFileUpload(e, 'orderDocument')}
                          />
                          <div className="flex flex-col gap-2">
                            <button
                              type="button"
                              disabled={updating || isUploadingAccountingOrderDoc}
                              className={`w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium transition duration-200 ${
                                isUploadingAccountingOrderDoc
                                  ? 'bg-gray-300 text-gray-500 cursor-wait'
                                  : 'bg-orange-600 text-white hover:bg-orange-700 shadow-xs'
                              }`}
                              onClick={() => accountingOrderDocInputRef.current?.click()}
                            >
                              {isUploadingAccountingOrderDoc ? (
                                <>
                                  <div className="animate-spin rounded-full h-3.5 w-3.5 border-b-2 border-white"></div>
                                  <span>جاري الرفع...</span>
                                </>
                              ) : (
                                <>
                                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" /></svg>
                                  <span>{accountingModalOrderDocument ? 'تغيير ملف سند الأمر' : 'اختر ملف سند الأمر'}</span>
                                </>
                              )}
                            </button>
                            {accountingModalOrderDocument && (
                              <div className="flex items-center justify-center gap-2 text-orange-800 text-xs font-medium mt-0.5">
                                <span>✓ تم رفع السند بنجاح</span>
                                <a href={accountingModalOrderDocument} target="_blank" rel="noopener noreferrer" className="underline text-orange-900 hover:text-orange-950 font-bold">معاينة</a>
                              </div>
                            )}
                            {accountingModalErrors['orderDocument'] && (
                              <p className="text-red-500 text-xs text-center font-medium">{accountingModalErrors['orderDocument']}</p>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Left Side: Invoice Amounts */}
                    <div className="lg:w-2/3 bg-gray-50/80 rounded-xl p-4 sm:p-5 border border-gray-200 flex flex-col justify-between">
                      <div>
                        <h4 className="text-xs font-bold text-gray-500 uppercase mb-4 pb-2 border-b border-gray-200">ملخص المبالغ</h4>
                        
                        <div className="flex flex-col gap-3.5">
                          {/* Amount without Tax */}
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <label className="text-xs sm:text-sm font-medium text-gray-700 sm:w-2/5">المبلغ (بدون ضريبة)</label>
                            <div className="sm:w-3/5">
                              <div className="relative">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={accountingModalAmountWithoutTax}
                                  onChange={(e) => {
                                    const val = e.target.value.replace(/[^0-9.]/g, '');
                                    const withoutTax = Number(val) || 0;
                                    const tax = Number(accountingModalTaxAmount) || 0;
                                    const total = withoutTax + tax;
                                    setAccountingModalAmountWithoutTax(val);
                                    setAccountingModalTotal(total > 0 ? String(total) : '');
                                  }}
                                  placeholder="0.00"
                                  className="w-full p-2.5 pl-12 border border-gray-300 bg-white rounded-lg text-left text-sm text-gray-800 focus:border-teal-500 focus:ring-1 focus:ring-teal-500 transition-colors"
                                  style={{ direction: 'ltr' }}
                                />
                                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 text-xs font-semibold">SAR</span>
                              </div>
                            </div>
                          </div>

                          {/* VAT Amount */}
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <label className="text-xs sm:text-sm font-medium text-gray-700 sm:w-2/5">قيمة الضريبة المضافة (VAT)</label>
                            <div className="sm:w-3/5">
                              <div className="relative">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={accountingModalTaxAmount}
                                  onChange={(e) => {
                                    const val = e.target.value.replace(/[^0-9.]/g, '');
                                    const withoutTax = Number(accountingModalAmountWithoutTax) || 0;
                                    const tax = Number(val) || 0;
                                    const total = withoutTax + tax;
                                    setAccountingModalTaxAmount(val);
                                    setAccountingModalTotal(total > 0 ? String(total) : '');
                                  }}
                                  placeholder="0.00"
                                  className="w-full p-2.5 pl-12 border border-gray-300 bg-white rounded-lg text-left text-sm text-gray-800 focus:border-teal-500 focus:ring-1 focus:ring-teal-500 transition-colors"
                                  style={{ direction: 'ltr' }}
                                />
                                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 text-xs font-semibold">SAR</span>
                              </div>
                            </div>
                          </div>

                          {/* Total Amount */}
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-3 border-t border-gray-200">
                            <label className="text-xs sm:text-sm font-bold text-teal-900 sm:w-2/5">المبلغ كامل (شامل الضريبة)</label>
                            <div className="sm:w-3/5">
                              <div className="relative">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={accountingModalTotal}
                                  onChange={(e) => {
                                    const val = e.target.value.replace(/[^0-9.]/g, '');
                                    setAccountingModalTotal(val);
                                    const total = Number(val) || 0;
                                    if (total > 0) {
                                      const net = Math.round((total / 1.15) * 100) / 100;
                                      const vat = Math.round((total - net) * 100) / 100;
                                      setAccountingModalAmountWithoutTax(String(net));
                                      setAccountingModalTaxAmount(String(vat));
                                    }
                                  }}
                                  placeholder="0.00"
                                  className="w-full p-2.5 pl-12 border border-teal-400 bg-teal-50/50 rounded-lg text-left text-sm font-bold text-teal-900 focus:border-teal-600 focus:ring-1 focus:ring-teal-600 transition-colors"
                                  style={{ direction: 'ltr' }}
                                />
                                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-teal-800 text-xs font-bold">SAR</span>
                              </div>
                            </div>
                          </div>

                          {/* Paid Amount */}
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <label className="text-xs sm:text-sm font-medium text-gray-700 sm:w-2/5">المبلغ المدفوع</label>
                            <div className="sm:w-3/5">
                              <div className="relative">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={accountingModalPaid}
                                  onChange={(e) => {
                                    const val = e.target.value.replace(/[^0-9.]/g, '');
                                    setAccountingModalPaid(val);
                                  }}
                                  placeholder="0.00"
                                  className="w-full p-2.5 pl-12 border border-gray-300 bg-white rounded-lg text-left text-sm text-gray-800 focus:border-teal-500 focus:ring-1 focus:ring-teal-500 transition-colors"
                                  style={{ direction: 'ltr' }}
                                />
                                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 text-xs font-semibold">SAR</span>
                              </div>
                            </div>
                          </div>

                          {/* Remaining Amount */}
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <label className="text-xs sm:text-sm font-medium text-gray-500 sm:w-2/5">المبلغ المتبقي</label>
                            <div className="sm:w-3/5">
                              <div className="relative">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={accountingModalRemaining.toFixed(2)}
                                  readOnly
                                  className="w-full p-2.5 pl-12 border border-gray-300 bg-gray-100 rounded-lg text-left text-sm text-gray-600 cursor-not-allowed font-medium"
                                  style={{ direction: 'ltr' }}
                                />
                                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 text-xs font-semibold">SAR</span>
                              </div>
                            </div>
                          </div>

                        </div>
                      </div>
                    </div>
                    
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  className="px-6 py-2.5 border border-gray-300 text-gray-700 bg-white rounded-xl hover:bg-gray-100 transition text-sm font-semibold"
                  onClick={() => setShowCreateAccountingModal(false)}
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  disabled={updating}
                  className="px-7 py-2.5 bg-teal-900 text-white rounded-xl hover:bg-teal-800 transition text-sm font-bold shadow-md hover:shadow-lg disabled:opacity-50"
                  onClick={handleCreateAccountingRecords}
                >
                  {updating ? 'جاري الحفظ...' : (isAccountingEditMode ? 'حفظ التعديلات' : 'حفظ')}
                </button>
              </div>

            </div>
          </div>
        )}
        <ErrorModal 
          isOpen={showErrorModal.isOpen}
          title={showErrorModal.title}
          message={showErrorModal.message}
          onClose={() => setShowErrorModal({ ...showErrorModal, isOpen: false })}
        />

        {/* Modal: Change Homemaid */}
        {showChangeHomemaidModal && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50"
            onClick={() => {
              if (orderData?.homemaidInfo?.id && orderData.homemaidInfo.id !== 'N/A') {
                setShowChangeHomemaidModal(false);
              }
            }}
          >
            <div
              className="bg-white rounded-lg shadow-lg w-11/12 md:w-1/3 max-h-[90vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="p-6">
                <h2 className="text-xl font-bold text-gray-900 mb-4 text-right">تغيير العاملة</h2>
                <p className="text-red-600 font-bold text-right mb-6">
                  يجب عليك اختيار العاملة الجديدة للعميل ({orderData?.clientInfo?.name || ''}) لإكمال الطلب، وفي حالة الإلغاء سوف تعود للصفحة السابقة.
                </p>

                <div className="space-y-4 text-right">

                  <div>
                    <label className="block text-md font-medium text-gray-700 mb-1">بحث عن عاملة</label>
                    <input
                      type="text"
                      placeholder="ابحث بالاسم أو الجواز أو رقم العاملة..."
                      value={homemaidSearchQuery}
                      onChange={(e) => setHomemaidSearchQuery(e.target.value)}
                      className="w-full border border-gray-300 rounded-md px-3 py-2 focus:outline-none focus:ring-2 focus:ring-teal-800 text-right"
                    />
                  </div>

                  {filteredHomemaids.length > 0 ? (
                    <div className="mt-6 border-t pt-4">
                      <p className="text-sm font-medium text-gray-700 mb-3 text-right">نتائج البحث ({filteredHomemaids.length}):</p>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 max-h-48 overflow-y-auto pl-2">
                        {filteredHomemaids.map((homemaid: any) => (
                          <div 
                            key={homemaid.id}
                            className={`p-3 border rounded-md cursor-pointer transition-colors ${selectedHomemaid?.value === homemaid.id ? 'bg-teal-50 border-teal-500' : 'bg-gray-50 border-gray-200 hover:bg-gray-100'}`}
                            onClick={() => handleHomemaidSelect({ value: homemaid.id, label: homemaid.Name || '' })}
                          >
                            <p className="font-semibold text-gray-800 text-right">{homemaid.Name}</p>
                            <p className="text-sm text-gray-500 text-right">رقم العاملة: {homemaid.id}</p>
                            <p className="text-sm text-gray-500 text-right">جواز السفر: {homemaid.Passportnumber || 'غير متوفر'}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="mt-6 border-t pt-4 text-center text-gray-500">
                      لا توجد نتائج مطابقة للبحث
                    </div>
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-3 p-6 pt-0">
                <button
                  type="button"
                  className="px-4 py-2 border border-teal-800 text-teal-800 rounded-md hover:bg-teal-50 disabled:opacity-50"
                  onClick={() => {
                    if (!orderData?.homemaidInfo?.id || orderData.homemaidInfo.id === 'N/A') {
                      router.push('/admin/currentorderstest');
                    } else {
                      setShowChangeHomemaidModal(false);
                    }
                  }}
                  disabled={updating}
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  className="px-4 py-2 bg-teal-800 text-white rounded-md hover:bg-teal-900 disabled:opacity-50"
                  onClick={handleSaveHomemaidChange}
                  disabled={updating}
                >
                  {updating ? 'جاري الحفظ...' : 'حفظ التغيير'}
                </button>
              </div>
            </div>
          </div>
        )}
        <UnfitChangeModal />

        {/* Airport Escape Modal */}
        {showAirportEscapeModal && (
          <div
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
            dir="rtl"
            onClick={() => setShowAirportEscapeModal(false)}
          >
            <div
              className="bg-white rounded-2xl w-full max-w-md p-5 space-y-4 shadow-2xl border border-gray-100 text-right animate-in zoom-in-95"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b pb-3 border-gray-100">
                <div className="flex items-center gap-2">
                  <div className="p-2 bg-teal-50 text-teal-800 rounded-lg">
                    <Plane className="w-5 h-5 text-teal-700" />
                  </div>
                  <div>
                    <h3 className="font-bold text-base text-gray-900">تسجيل هروب العاملة من المطار</h3>
                    <p className="text-[11px] text-gray-500">مرحلة الاستلام بعد الوصول</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAirportEscapeModal(false)}
                  className="text-gray-400 hover:text-gray-600 text-xl leading-none"
                >
                  &times;
                </button>
              </div>

              {/* Summary card of worker & client */}
              <div className="bg-gray-50 border border-gray-200 rounded-xl p-2.5 space-y-1 text-xs">
                <div className="flex justify-between items-center">
                  <span className="text-gray-500">العاملة:</span>
                  <span className="font-bold text-gray-900">{orderData?.homemaidInfo?.name || '—'}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-gray-500">رقم الجواز:</span>
                  <span className="font-mono text-gray-800 font-bold" dir="ltr">{orderData?.homemaidInfo?.passportNumber || '—'}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-gray-500">العميل:</span>
                  <span className="font-bold text-gray-900">{orderData?.clientInfo?.name || '—'}</span>
                </div>
              </div>

              <form onSubmit={handleSubmitAirportEscape} className="space-y-3 text-xs sm:text-sm">
                <div>
                  <DateInputField
                    label="تاريخ الهروب"
                    required
                    value={airportEscapeForm.escapeDate}
                    onChange={(val) =>
                      setAirportEscapeForm({
                        ...airportEscapeForm,
                        escapeDate: val,
                      })
                    }
                    accentColor="teal"
                  />
                  <span className="text-[11px] text-gray-400 mt-1 block">
                    يتم التعبئة تلقائياً بتاريخ الوصول ويمكنك تعديله بحسب وقت الواقعة
                  </span>
                </div>

                <TimeInputField
                  label="وقت الهروب"
                  value={airportEscapeForm.escapeTime}
                  onChange={(val) =>
                    setAirportEscapeForm({
                      ...airportEscapeForm,
                      escapeTime: val,
                    })
                  }
                  accentColor="teal"
                />

                {/* File Upload for Airport Escape Report */}
                <div>
                  <label className="block font-bold text-gray-700 mb-1">
                    مرفق بلاغ الهروب (PDF / صورة)
                  </label>
                  <input
                    type="file"
                    id="airport-escape-report-input"
                    accept=".pdf,image/jpeg,image/png,image/webp"
                    onChange={handleEscapeReportFileUpload}
                    disabled={isUploadingEscapeReport || isSubmittingAirportEscape}
                    className="hidden"
                  />

                  {airportEscapeForm.reportFile ? (
                    <div className="flex items-center justify-between bg-white border border-gray-300 rounded-lg p-2.5">
                      <div className="flex items-center gap-2 text-xs text-gray-800 font-medium truncate">
                        <FileText className="w-4 h-4 text-gray-500 shrink-0" />
                        <span className="truncate max-w-[240px]">{escapeReportFileName || 'تم رفع ملف بلاغ الهروب'}</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <a
                          href={airportEscapeForm.reportFile}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-teal-700 hover:text-teal-900 font-bold underline"
                        >
                          معاينة
                        </a>
                        <button
                          type="button"
                          onClick={() => {
                            setAirportEscapeForm((prev) => ({ ...prev, reportFile: '' }));
                            setEscapeReportFileName('');
                          }}
                          className="text-gray-400 hover:text-rose-600 p-1 cursor-pointer"
                          title="حذف المرفق"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <label
                      htmlFor="airport-escape-report-input"
                      className={`flex items-center justify-between w-full p-2.5 bg-white border border-gray-300 hover:border-gray-400 rounded-lg cursor-pointer transition-all text-xs text-gray-500 ${
                        isUploadingEscapeReport ? 'opacity-50 pointer-events-none' : ''
                      }`}
                    >
                      {isUploadingEscapeReport ? (
                        <div className="flex items-center gap-2 text-gray-600">
                          <div className="w-4 h-4 border-2 border-teal-600 border-t-transparent rounded-full animate-spin" />
                          <span>جاري رفع ملف البلاغ...</span>
                        </div>
                      ) : (
                        <>
                          <span className="text-gray-400">اختر ملف بلاغ الهروب (PDF أو صورة)...</span>
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-md font-bold text-xs border border-gray-200 transition-colors">
                            <Upload className="w-3.5 h-3.5 text-gray-500" />
                            <span>رفع ملف</span>
                          </span>
                        </>
                      )}
                    </label>
                  )}
                  {escapeReportUploadError && (
                    <p className="text-[11px] text-rose-600 font-medium mt-1">{escapeReportUploadError}</p>
                  )}
                </div>

                <div>
                  <label className="block font-bold text-gray-700 mb-1">
                    ملاحظات وتفاصيل الواقعة
                  </label>
                  <textarea
                    rows={2}
                    placeholder="اكتب تفاصيل واقعة هروب المطار..."
                    value={airportEscapeForm.notes}
                    onChange={(e) =>
                      setAirportEscapeForm({
                        ...airportEscapeForm,
                        notes: e.target.value,
                      })
                    }
                    className="w-full p-2.5 bg-white border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
                  <button
                    type="button"
                    onClick={() => setShowAirportEscapeModal(false)}
                    className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg text-xs font-bold"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingAirportEscape}
                    className="px-5 py-2 bg-teal-800 hover:bg-teal-900 text-white rounded-lg text-xs font-bold shadow-sm disabled:opacity-50 transition-colors"
                  >
                    {isSubmittingAirportEscape ? 'جاري الحفظ...' : 'تأكيد وحفظ البلاغ'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
        {/* نافذة إضافة ملاحظة لاصقة (Sticky Note) */}
        {showStickyNoteModal && (
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4" dir="rtl">
            <div className="bg-white rounded-xl shadow-2xl w-full max-w-md p-5 border border-gray-200">
              <div className="flex items-center justify-between mb-4 pb-3 border-b border-gray-100">
                <h3 className="text-lg font-bold text-gray-800">إضافة ملاحظة على الطلب #{orderData.orderId}</h3>
                <button
                  type="button"
                  onClick={() => setShowStickyNoteModal(false)}
                  className="text-gray-400 hover:text-gray-600 p-1"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <form onSubmit={handleAddStickyNote} className="space-y-4">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-sm font-medium text-gray-700">نص الملاحظة</label>
                    <span
                      dir="ltr"
                      className={`text-xs font-semibold ${
                        stickyNoteText.length >= MAX_STICKY_NOTE_LENGTH
                          ? 'text-red-600'
                          : stickyNoteText.length >= MAX_STICKY_NOTE_LENGTH - 15
                          ? 'text-amber-600'
                          : 'text-gray-400'
                      }`}
                    >
                      {stickyNoteText.length} / {MAX_STICKY_NOTE_LENGTH}
                    </span>
                  </div>
                  <textarea
                    rows={3}
                    required
                    maxLength={MAX_STICKY_NOTE_LENGTH}
                    value={stickyNoteText}
                    onChange={(e) => setStickyNoteText(e.target.value.slice(0, MAX_STICKY_NOTE_LENGTH))}
                    placeholder={`اكتب الملاحظة اللاصقة هنا (بحد أقصى ${MAX_STICKY_NOTE_LENGTH} حرف)...`}
                    className="w-full border border-gray-300 rounded-lg p-3 text-sm text-right bg-white focus:outline-none focus:border-teal-700"
                    autoFocus
                  />
                </div>
                <div className="flex justify-end gap-2 pt-3 border-t border-gray-100">
                  <button
                    type="button"
                    onClick={() => setShowStickyNoteModal(false)}
                    className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg text-xs font-bold"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    disabled={savingStickyNote || !stickyNoteText.trim()}
                    className="px-5 py-2 bg-teal-800 hover:bg-teal-900 text-white rounded-lg text-xs font-bold shadow-sm disabled:opacity-50"
                  >
                    {savingStickyNote ? 'جاري الحفظ...' : 'حفظ الملاحظة'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </Layout>
  );
}

export async function getServerSideProps ({ req }: { req: any }) {
  try {
    // 🔹 Extract cookies
    const cookieHeader = req.headers.cookie;
    let cookies: { [key: string]: string } = {};
    if (cookieHeader) {
      cookieHeader.split(";").forEach((cookie: string) => {
        const [key, value] = cookie.trim().split("=");
        cookies[key] = decodeURIComponent(value);
      });
    }

    // 🔹 Check for authToken
    if (!cookies.authToken) {
      return {
        redirect: { destination: "/admin/login", permanent: false },
      };
    }

    const token = jwtDecode(cookies.authToken) as any;

    // 🔹 Fetch user & role with Prisma
    const findUser = await prisma.user.findUnique({
      where: { id: token.id },
      include: { role: true },
    });
    if (
      !findUser ||
      !(findUser.role?.permissions as any)?.["إدارة الطلبات"]?.["إضافة"]
    ) {
      return {
        redirect: { destination: "/admin/home", permanent: false }, // or show 403
      };
    }

    return { props: {} };
  } catch (err) {
    console.error("Authorization error:", err);
    return {
      redirect: { destination: "/admin/home", permanent: false },
    };
  }
};