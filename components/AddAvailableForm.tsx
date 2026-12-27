import { CashIcon, CreditCardIcon, CurrencyDollarIcon } from '@heroicons/react/outline';
import axios from 'axios';
import { Plus, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import GenderQuotaConfirmModal from 'components/GenderQuotaConfirmModal';
import VisaModal, { ProfessionOption, VisaData, VisaModalNotification } from 'components/VisaModal';
import { WORKER_FEE_CATEGORIES } from 'lib/officeFeeSettings';

interface Client {
  id: string;
  fullname: string;
  phonenumber: string;
  city?: string;
}

interface Homemaid {
  id: string;
  Name: string;
  office?: { Country: string };
  religion?: string;
}

interface Visa {
  id: number;
  visaNumber: string;
  nationality: string;
  gender?: string;
  profession?: string;
  visaFile?: string;
  createdAt?: string;
}

interface ApiOrderData {
  orderId: number;
  clientInfo: { name: string; phone: string; email: string };
  homemaidInfo: {
    religion: string; name: string; passportNumber: string; nationality: string; externalOffice: string 
};
  documentUpload: { files: string | null };
  ticketUpload: { files: string | null };
  nationality: string;
  // أضف باقي الحقول لو عايز (مثل payment info إذا أضفتها في API)
}

interface FormData {
  typeOfContract: string;
  City: string;
  clientID: string;  // Changed from number to string
  HomemaidId: string; // Ensure this is also string
  ClientName: string;
  PhoneNumber: string;
  Nationalitycopy: string;
  Religion: string;
  PaymentMethod: string;
  Total: number | string;
  Paid: number | string;
  Remaining: number | string;
  AmountWithoutTax?: number | string;
  TaxAmount?: number | string;
  InsuranceAmount?: number | string;
  PromissoryNoteAmount?: number | string;
  orderDocument: string;
  transferReceipt?: string;
  contract: string;
  visaId: string; // Added visa ID
  isNamedWorker?: boolean | null;
  workerFeeCategory?: string;
}
interface AddAvailableFormProps {
  clients: Client[];
  homemaids: Homemaid[];
  homemaidId?: string;
  orderId?: string;
  acceptOrderId?: string;
  preSelectedClient?: Client | null;
  onCancel: () => void;
  onSuccess: () => void;
}

export default function AddAvailableForm({ clients, homemaids, orderId, acceptOrderId, preSelectedClient, onCancel, onSuccess }: AddAvailableFormProps) {
const [formData, setFormData] = useState<FormData>({
  clientID: '',
  HomemaidId: '',
  ClientName: '',
  City: '',
  typeOfContract: "recruitment",
  PhoneNumber: '',
  Nationalitycopy: '',
  Religion: '',
  PaymentMethod: 'cash',
  Total: 0,
  Paid: 0,
  Remaining: 0,
  InsuranceAmount: '',
  PromissoryNoteAmount: 100,
  orderDocument: '',
  transferReceipt: '',
  contract: '',
  visaId: '',
  isNamedWorker: null,
  workerFeeCategory: '',
});
  const [selectedWorkerIsMale, setSelectedWorkerIsMale] = useState(false);
  const [selectedWorkerOfficeHasFemaleNamed, setSelectedWorkerOfficeHasFemaleNamed] = useState(false);
  const [selectedWorkerOfficeName, setSelectedWorkerOfficeName] = useState('');
  const [fileUploaded, setFileUploaded] = useState({
    orderDocument: false,
    transferReceipt: false,
    contract: false,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [modalMessage, setModalMessage] = useState('');
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [showErrorModal, setShowErrorModal] = useState(false);
  const [showGenderQuotaModal, setShowGenderQuotaModal] = useState(false);
  const [genderQuotaMessage, setGenderQuotaMessage] = useState('');
  const [genderQuotaResolving, setGenderQuotaResolving] = useState(false);
  const genderQuotaPendingRef = useRef<{
    method: string;
    url: string;
    submitData: Record<string, unknown>;
  } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
// أضف هذا state بعد الـ states الموجودة
const [uploadedFileNames, setUploadedFileNames] = useState<Record<string, string>>({
  orderDocument: '',
  transferReceipt: '',
  contract: '',
});
const [isUploading, setIsUploading] = useState<Record<string, boolean>>({
  orderDocument: false,
  transferReceipt: false,
  contract: false,
});
const [isExtractingAmount, setIsExtractingAmount] = useState(false);
const [justExtracted, setJustExtracted] = useState(false);
const [isExtractingReceipt, setIsExtractingReceipt] = useState(false);
const [justExtractedReceipt, setJustExtractedReceipt] = useState(false);
  // Auto search states for clients
  const [clientSuggestions, setClientSuggestions] = useState<any[]>([]);
  const [showClientSuggestions, setShowClientSuggestions] = useState(false);
  const [isSearchingClients, setIsSearchingClients] = useState(false);
  const [clientSearchTerm, setClientSearchTerm] = useState('');

  // Auto search states for homemaids
  const [homemaidSuggestions, setHomemaidSuggestions] = useState<any[]>([]);
  const [showHomemaidSuggestions, setShowHomemaidSuggestions] = useState(false);
  const [isSearchingHomemaids, setIsSearchingHomemaids] = useState(false);
  const [homemaidSearchTerm, setHomemaidSearchTerm] = useState('');

  // Available visas states
  const [availableVisas, setAvailableVisas] = useState<Visa[]>([]);
  const [isLoadingVisas, setIsLoadingVisas] = useState(false);
  const [selectedVisa, setSelectedVisa] = useState<Visa | null>(null);

  // Add Visa Modal states
  const [isVisaModalHidden, setIsVisaModalHidden] = useState(true);
  const [visaNationalities, setVisaNationalities] = useState<Array<{ value: string; label: string }>>([]);
  const [visaProfessions, setVisaProfessions] = useState<ProfessionOption[]>([]);
  const [visaNotification, setVisaNotification] = useState<VisaModalNotification | null>(null);
  const [newVisaInfo, setNewVisaInfo] = useState<VisaData>({
    id: 0,
    visaNumber: '',
    gender: '',
    profession: '',
    visaFile: '',
    nationality: '',
    createdAt: '',
  });

  // Unfit Homemaid Modal state
  const [showUnfitModal, setShowUnfitModal] = useState(false);
  const [unfitHomemaid, setUnfitHomemaid] = useState<any>(null);

  const fileInputRefs = {
    orderDocument: useRef<HTMLInputElement>(null),
    transferReceipt: useRef<HTMLInputElement>(null),
    contract: useRef<HTMLInputElement>(null),
  };

  const allowedFileTypes = ['application/pdf', 'image/jpeg', 'image/png'];

 const validateClientSelection = (): string | null => {
  const clientID = String(formData.clientID || '').trim(); // Convert to string first
  if (!clientID) {
    return 'اسم العميل مطلوب';
  }
  if (!formData.ClientName?.trim()) {
    return 'اسم العميل مطلوب';
  }
  if (!formData.PhoneNumber?.trim()) {
    return 'رقم الهاتف مطلوب';
  }
  // if (!/^\+?\d{10,15}$/.test(formData.PhoneNumber.replace(/\s/g, ''))) {
  //   return 'رقم الهاتف غير صحيح';
  // }
  return null;
};

  const validateHomemaidSelection = (): string | null => {
    if (!formData.HomemaidId?.trim()) {
      return 'اسم العاملة مطلوب';
    }
    if (!formData.Nationalitycopy?.trim()) {
      return 'جنسية العاملة مطلوبة';
    }
    if (!formData.Religion?.trim()) {
      return 'ديانة العاملة مطلوبة';
    }
    return null;
  };

  const validatePayment = (): string | null => {
    if (isNaN(Number(formData.Total)) || Number(formData.Total) <= 0) {
      return 'المبلغ الكامل يجب أن يكون رقمًا إيجابيًا';
    }
    
    if (isNaN(Number(formData.Paid)) || Number(formData.Paid) < 0) {
      return 'المبلغ المدفوع يجب أن يكون رقمًا غير سالب';
    }
    
    if (Number(formData.Paid) > Number(formData.Total)) {
      return 'المبلغ المدفوع لا يمكن أن يكون أكبر من المبلغ الكامل';
    }

    if (formData.PaymentMethod === 'cash' && Number(formData.Paid) !== Number(formData.Total)) {
      return 'في حالة الدفع دفعة واحدة، يجب أن يكون المبلغ المدفوع مساويًا للمبلغ الكامل ولا يوجد مبلغ متبقي';
    }
    
    return null;
  };

  const validateFiles = (): string | null => {
    // ملف سند الأمر وإيصال الحوالة غير مطلوبين للدفع كاش
    if (formData.PaymentMethod !== 'cash') {
      if (!fileUploaded.orderDocument && !formData.orderDocument) {
        return 'ملف سند الأمر مطلوب';
      }
      if (!fileUploaded.transferReceipt && !formData.transferReceipt) {
        return 'مرفق إيصال الحوالة مطلوب';
      }
    }
    if (!fileUploaded.contract && !formData.contract) {
      return 'ملف العقد مطلوب';
    }
    return null;
  };

  // Auto search functions for clients
  const searchClients = async (searchTerm: string) => {
    if (!searchTerm.trim()) {
      setClientSuggestions([]);
      setShowClientSuggestions(false);
      return;
    }
    
    setIsSearchingClients(true);
    try {
      const response = await fetch(`/api/clients/suggestions?q=${encodeURIComponent(searchTerm)}`);
      if (response.ok) {
        const data = await response.json();
        setClientSuggestions(data.suggestions || []);
        setShowClientSuggestions(true);
      } else {
        console.error('Error searching clients');
        setClientSuggestions([]);
        setShowClientSuggestions(false);
      }
    } catch (error) {
      console.error('Error searching clients:', error);
      setClientSuggestions([]);
      setShowClientSuggestions(false);
    } finally {
      setIsSearchingClients(false);
    }
  };

  // Auto search functions for homemaids
  const searchHomemaids = async (searchTerm: string) => {
    if (!searchTerm.trim()) {
      setHomemaidSuggestions([]);
      setShowHomemaidSuggestions(false);
      return;
    }
    
    setIsSearchingHomemaids(true);
    try {
      const response = await fetch(`/api/homemaids/suggestions?q=${encodeURIComponent(searchTerm)}`);
      if (response.ok) {
        const data = await response.json();
        setHomemaidSuggestions(data.suggestions || []);
        setShowHomemaidSuggestions(true);
      } else {
        console.error('Error searching homemaids');
        setHomemaidSuggestions([]);
        setShowHomemaidSuggestions(false);
      }
    } catch (error) {
      console.error('Error searching homemaids:', error);
      setHomemaidSuggestions([]);
      setShowHomemaidSuggestions(false);
    } finally {
      setIsSearchingHomemaids(false);
    }
  };

 const handleClientSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
  const value = e.target.value;
  setClientSearchTerm(value);
  
  if (value.trim()) {
    searchClients(value);
  } else {
    setClientSuggestions([]);
    setShowClientSuggestions(false);
    // Clear client data when search term is cleared
    setFormData((prev) => ({
      ...prev,
      clientID: '',
      ClientName: '',
      PhoneNumber: '',
      City: '',
    }));
    setErrors((prev) => {
      const newErrors = { ...prev };
      delete newErrors.clientID;
      delete newErrors.ClientName;
      delete newErrors.PhoneNumber;
      delete newErrors.City;
      return newErrors;
    });
  }
};
const handleHomemaidSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
  const value = e.target.value;
  setHomemaidSearchTerm(value);
  
  if (value.trim()) {
    searchHomemaids(value);
  } else {
    setHomemaidSuggestions([]);
    setShowHomemaidSuggestions(false);
    // Clear homemaid data when search term is cleared
    setSelectedWorkerIsMale(false);
    setSelectedWorkerOfficeHasFemaleNamed(false);
    setSelectedWorkerOfficeName('');
    setFormData((prev) => ({
      ...prev,
      HomemaidId: '',
      Nationalitycopy: '',
      Religion: '',
      isNamedWorker: null,
      workerFeeCategory: '',
    }));
    setErrors((prev) => {
      const newErrors = { ...prev };
      delete newErrors.HomemaidId;
      delete newErrors.Nationalitycopy;
      delete newErrors.Religion;
      delete newErrors.isNamedWorker;
      return newErrors;
    });
  }
};
  // Handle client suggestion click
  const handleClientSuggestionClick = (client: any) => {
    console.log('Selected client:', client); // Debug log
    setFormData((prev) => ({
      ...prev,
      City: client.city || '',
      clientID: client.id,
      ClientName: client.fullname,
      PhoneNumber: client.phonenumber,
      visaId: '', // Reset visa selection
    }));
    setClientSearchTerm(client.fullname);
    setShowClientSuggestions(false);
    setSelectedVisa(null);
    setAvailableVisas([]);
    
    // إذا كانت هناك جنسية محددة بالفعل، تحقق من توافق التأشيرات المتاحة
    fetchAvailableVisas(client.id, formData.Nationalitycopy || undefined, formData.HomemaidId ? selectedWorkerIsMale : undefined);
    
    // Clear client-related errors
    setErrors((prev) => {
      const newErrors = { ...prev };
      delete newErrors.clientID;
      delete newErrors.ClientName;
      delete newErrors.PhoneNumber;
      delete newErrors.City;
      return newErrors;
    });
  };

  // Helper: normalize gender to 'male' | 'female' | ''
  const normalizeGender = (g?: string | null): 'male' | 'female' | '' => {
    const s = String(g || '').trim().toLowerCase();
    if (!s) return '';
    if (s === 'male' || s === 'm' || s.includes('ذكر') || s.includes('رجالي')) return 'male';
    if (s === 'female' || s === 'f' || s.includes('أنث') || s.includes('انث') || s.includes('نسائ')) return 'female';
    return '';
  };

  // Helper: check if a visa matches a worker's nationality & gender
  const isVisaCompatibleWithWorker = (visa: Visa, workerNat?: string, workerIsMale?: boolean): boolean => {
    if (!workerNat) return true;
    const vNat = String(visa.nationality || '').trim().toLowerCase();
    const wNat = String(workerNat || '').trim().toLowerCase();
    if (!vNat || vNat !== wNat) return false;
    if (typeof workerIsMale === 'boolean') {
      const vGender = normalizeGender(visa.gender);
      if (vGender && ((workerIsMale && vGender !== 'male') || (!workerIsMale && vGender !== 'female'))) {
        return false;
      }
    }
    return true;
  };

  // Open inline Add Visa Modal pre-filled with the selected worker's nationality & gender
  const openAddVisaModal = () => {
    setNewVisaInfo({
      id: 0,
      visaNumber: '',
      gender: formData.HomemaidId ? (selectedWorkerIsMale ? 'male' : 'female') : '',
      profession: '',
      visaFile: '',
      nationality: formData.Nationalitycopy || '',
      createdAt: '',
    });
    setIsVisaModalHidden(false);
  };

  // Load nationalities & professions for inline Add Visa modal
  useEffect(() => {
    fetch('/api/nationalities')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.success && Array.isArray(data.nationalities)) {
          setVisaNationalities(
            data.nationalities.map((nat: any) => ({
              value: nat.Country || nat.value,
              label: nat.Country || nat.label,
            }))
          );
        }
      })
      .catch(() => {});

    fetch('/api/professions')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (Array.isArray(data)) setVisaProfessions(data);
      })
      .catch(() => {});
  }, []);

  // Fetch ALL available visas for client and auto-select the best match
  const fetchAvailableVisas = async (
    clientId: string,
    workerNationality?: string,
    workerIsMale?: boolean,
    preferLatest = false
  ) => {
    if (!clientId) {
      setAvailableVisas([]);
      return;
    }

    setIsLoadingVisas(true);
    try {
      const response = await fetch(`/api/clients/available-visas?clientId=${clientId}`);
      if (response.ok) {
        const data = await response.json();
        const visas: Visa[] = data.visas || [];
        setAvailableVisas(visas);

        if (visas.length === 0) {
          setFormData((prev) => ({ ...prev, visaId: '' }));
          setSelectedVisa(null);
          setErrors((prev) => ({
            ...prev,
            visaId: 'لا توجد تأشيرات متاحة لهذا العميل، يرجى إضافة تأشيرة جديدة',
          }));
          return;
        }

        if (workerNationality) {
          const matching = visas.filter((v) =>
            isVisaCompatibleWithWorker(v, workerNationality, workerIsMale)
          );
          if (matching.length > 0) {
            const pick = preferLatest
              ? matching[matching.length - 1]
              : matching.find((v) => String(v.id) === String(formData.visaId)) || matching[0];
            setFormData((prev) => ({ ...prev, visaId: String(pick.id) }));
            setSelectedVisa(pick);
            setErrors((prev) => {
              const next = { ...prev };
              delete next.visaId;
              return next;
            });
          } else {
            setFormData((prev) => ({ ...prev, visaId: '' }));
            setSelectedVisa(null);
            setErrors((prev) => ({
              ...prev,
              visaId: `التأشيرات المتاحة لا تناسب العاملة (${workerNationality}). يرجى إضافة تأشيرة مناسبة.`,
            }));
          }
        } else {
          const pick = preferLatest
            ? visas[visas.length - 1]
            : visas.find((v) => String(v.id) === String(formData.visaId)) || visas[0];
          setFormData((prev) => ({ ...prev, visaId: String(pick.id) }));
          setSelectedVisa(pick);
          setErrors((prev) => {
            const next = { ...prev };
            delete next.visaId;
            return next;
          });
        }
      } else {
        console.error('Error fetching available visas');
        setAvailableVisas([]);
        setErrors((prev) => ({
          ...prev,
          visaId: 'حدث خطأ أثناء جلب التأشيرات المتاحة',
        }));
      }
    } catch (error) {
      console.error('Error fetching available visas:', error);
      setAvailableVisas([]);
      setErrors((prev) => ({
        ...prev,
        visaId: 'حدث خطأ أثناء جلب التأشيرات المتاحة',
      }));
    } finally {
      setIsLoadingVisas(false);
    }
  };

  // Confirm homemaid selection logic
  const confirmHomemaidSelection = (homemaid: any) => {
    const nationality = homemaid.office?.Country || homemaid.Country || '';
    const rawGender = String(homemaid?.gender || '').trim().toLowerCase();
    const isMale =
      rawGender === 'male' ||
      rawGender === 'm' ||
      rawGender.includes('ذكر') ||
      rawGender.includes('رجالي');

    const officeNameResolved = homemaid.office?.office || homemaid.officeName || '';
    setSelectedWorkerIsMale(isMale);
    setSelectedWorkerOfficeHasFemaleNamed(false);
    setSelectedWorkerOfficeName(officeNameResolved);

    setFormData((prev) => ({
      ...prev,
      HomemaidId: homemaid.id,
      Nationalitycopy: nationality,
      Religion: homemaid.religion || '',
      visaId: '', // Reset visa selection
      isNamedWorker: null,
      workerFeeCategory: isMale ? '' : 'female_unnamed',
    }));
    setHomemaidSearchTerm(homemaid.Name);
    setShowHomemaidSuggestions(false);
    setSelectedVisa(null);

    // Check if the worker's office provides the 'female_named' category
    if (!isMale) {
      const officeId = homemaid.office?.id;
      const officeName = homemaid.office?.office || homemaid.officeName || '';
      const query = officeId
        ? `officeId=${encodeURIComponent(String(officeId))}`
        : officeName
          ? `officeName=${encodeURIComponent(String(officeName))}`
          : '';
      if (query) {
        fetch(`/api/offices/financial_settings?${query}`)
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            const hasFemaleNamed =
              data?.feeSettings?.categories?.female_named?.enabled === true;
            setSelectedWorkerOfficeHasFemaleNamed(hasFemaleNamed);
          })
          .catch(() => setSelectedWorkerOfficeHasFemaleNamed(false));
      }
    }
    
    // Auto-check compatibility against client's already-loaded visas
    if (formData.clientID) {
      if (availableVisas.length > 0) {
        const matching = availableVisas.filter((v) =>
          isVisaCompatibleWithWorker(v, nationality, isMale)
        );
        if (matching.length > 0) {
          const keepCurrent = matching.find((v) => String(v.id) === String(formData.visaId));
          const chosen = keepCurrent || matching[0];
          setFormData((prev) => ({ ...prev, visaId: String(chosen.id) }));
          setSelectedVisa(chosen);
          setErrors((prev) => {
            const next = { ...prev };
            delete next.visaId;
            return next;
          });
        } else {
          // Deselect incompatible visa and ask employee to add/select a compatible one
          setFormData((prev) => ({ ...prev, visaId: '' }));
          setSelectedVisa(null);
          setErrors((prev) => ({
            ...prev,
            visaId: `التأشيرة المحددة لا تناسب العاملة المختارة (${nationality}). يرجى اختيار تأشيرة مناسبة أو إضافة تأشيرة جديدة.`,
          }));
        }
      } else {
        fetchAvailableVisas(formData.clientID, nationality, isMale);
      }
    }
    
    // Clear homemaid-related errors
    setErrors((prev) => {
      const newErrors = { ...prev };
      delete newErrors.HomemaidId;
      delete newErrors.Nationalitycopy;
      delete newErrors.Religion;
      delete newErrors.isNamedWorker;
      return newErrors;
    });

    setShowUnfitModal(false);
    setUnfitHomemaid(null);
  };

  // Handle homemaid suggestion click
  const handleHomemaidSuggestionClick = (homemaid: any) => {
    if (homemaid.bookingstatus === 'غير لائقة طبيا' || homemaid.bookingstatus === 'غير لائقة طبياً') {
      setUnfitHomemaid(homemaid);
      setShowUnfitModal(true);
      return;
    }
    confirmHomemaidSelection(homemaid);
  };

  // Handle input blur for suggestions
  const handleClientInputBlur = () => {
    setTimeout(() => {
      setShowClientSuggestions(false);
    }, 200);
  };

  const handleHomemaidInputBlur = () => {
    setTimeout(() => {
      setShowHomemaidSuggestions(false);
    }, 200);
  };

  // Close search results when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (!target.closest('.client-search-container')) {
        setShowClientSuggestions(false);
      }
      if (!target.closest('.homemaid-search-container')) {
        setShowHomemaidSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  // تعبئة بيانات طلب الموقع تلقائياً عند القبول والاعتماد (نفس مسار إنشاء الطلب بالكامل)
  useEffect(() => {
    if (!acceptOrderId) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await axios.get(`/api/confirmrequest?id=${encodeURIComponent(String(acceptOrderId))}`);
        if (cancelled) return;
        const order = res.data?.order;
        if (!order) return;

        const cId = order.client?.id ? String(order.client.id) : order.clientID ? String(order.clientID) : '';
        const cName = order.client?.fullname || order.ClientName || '';
        const cPhone = order.client?.phonenumber || order.PhoneNumber || order.clientphonenumber || '';
        const cCity = order.client?.city || '';

        setClientSearchTerm(cName);
        setFormData((prev) => ({
          ...prev,
          clientID: cId,
          ClientName: cName,
          PhoneNumber: cPhone,
          City: cCity,
          typeOfContract: order.typeOfContract || 'recruitment',
          Total: order.Total ? Number(order.Total) : prev.Total,
          Paid: order.paid ? Number(order.paid) : prev.Paid,
          visaId: order.visaId ? String(order.visaId) : prev.visaId,
        }));

        if (order.HomeMaid) {
          const hm = {
            id: String(order.HomeMaid.id),
            Name: order.HomeMaid.Name || '',
            office: order.HomeMaid.office || undefined,
            officeName: order.HomeMaid.officeName || order.HomeMaid.office?.office || '',
            Country: order.HomeMaid.office?.Country || order.Nationality || '',
            religion: order.HomeMaid.Religion || order.Religion || '',
            gender: order.HomeMaid.gender || order.HomeMaid.profession?.gender || '',
          };
          confirmHomemaidSelection(hm);
          const rawG = String(hm.gender || '').trim().toLowerCase();
          const isMale = rawG === 'male' || rawG === 'm' || rawG.includes('ذكر') || rawG.includes('رجالي');
          if (cId) {
            fetchAvailableVisas(cId, hm.Country, isMale);
          }
        } else if (cId) {
          fetchAvailableVisas(cId, order.Nationality || '', false);
        }
      } catch (err) {
        console.error('Error loading website order for acceptance:', err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [acceptOrderId]);

  useEffect(() => {
    if (orderId) {
      const fetchOrder = async () => {
        try {
          const response = await axios.get(`/api/track_order/${orderId}`);
          const order: ApiOrderData = response.data;
          console.log(order)
          // Match client ID by name
          const matchedClient = clients.find(client => client.fullname === order.clientInfo.name);
          // Match homemaid ID by name
          const matchedHomemaid = homemaids.find(homemaid => homemaid.Name === order.homemaidInfo.name);
          
          const mappedFormData: FormData = {
            typeOfContract: "recruitment",
            clientID: matchedClient?.id || '',
            HomemaidId: matchedHomemaid?.id || order.homemaidInfo.name, // Fallback to name if no ID match
            ClientName: order.clientInfo.name,
            PhoneNumber: order.clientInfo.phone,
            Nationalitycopy: order.homemaidInfo.nationality || order.nationality,
            Religion: order.homemaidInfo.religion, // Not in API, default
            PaymentMethod: 'cash', // Default; add to API if needed
            Total: 0, // Default; add to API if needed
            Paid: 0,
            // religion:order.homemaidInfo.religion,
            Remaining: 0,
            orderDocument: order.documentUpload.files || '',
            transferReceipt: '',
            contract: order.ticketUpload.files || '',
            City: matchedClient?.city || '',
            visaId: '' // Added visa ID
          };
          
          setFormData(mappedFormData);
          setFileUploaded({
            orderDocument: !!order.documentUpload.files,
            transferReceipt: false,
            contract: !!order.ticketUpload.files,
          });
          
          // Set search terms for auto search
          setClientSearchTerm(order.clientInfo.name);
          setHomemaidSearchTerm(order.homemaidInfo.name);
        } catch (error) {
          console.error('Error fetching order:', error);
          setModalMessage('حدث خطأ أثناء جلب بيانات الطلب');
          setShowErrorModal(true);
        }
      };
      fetchOrder();
    }
  }, [orderId, clients, homemaids]);

  // Handle pre-selected client
  useEffect(() => {
    if (preSelectedClient) {
      setFormData((prev) => ({
        ...prev,
        clientID: preSelectedClient.id,
        ClientName: preSelectedClient.fullname,
        PhoneNumber: preSelectedClient.phonenumber,
        City: preSelectedClient.city || '',
      }));
      setClientSearchTerm(preSelectedClient.fullname);
      fetchAvailableVisas(preSelectedClient.id);
    }
  }, [preSelectedClient]);

const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>, fileId: string) => {
  const files = e.target.files;
  if (!files || files.length === 0) {
    setErrors((prev) => ({ ...prev, [fileId]: 'لم يتم اختيار ملف' }));
    setFileUploaded((prev) => ({ ...prev, [fileId]: false }));
    setUploadedFileNames((prev) => ({ ...prev, [fileId]: '' }));
    return;
  }

  const file = files[0];
  
  // **التغيير الجديد: حفظ اسم الملف**
  setUploadedFileNames((prev) => ({ ...prev, [fileId]: file.name }));
  
  // File size validation (max 10MB)
  if (file.size > 10 * 1024 * 1024) {
    setErrors((prev) => ({ ...prev, [fileId]: 'حجم الملف كبير جداً (الحد الأقصى 10 ميجابايت)' }));
    setFileUploaded((prev) => ({ ...prev, [fileId]: false }));
    setUploadedFileNames((prev) => ({ ...prev, [fileId]: '' }));
    return;
  }

  if (!allowedFileTypes.includes(file.type)) {
    setErrors((prev) => ({ ...prev, [fileId]: 'نوع الملف غير مدعوم (PDF، JPEG، PNG فقط)' }));
    setFileUploaded((prev) => ({ ...prev, [fileId]: false }));
    setUploadedFileNames((prev) => ({ ...prev, [fileId]: '' }));
    return;
  }

  setIsUploading((prev) => ({ ...prev, [fileId]: true }));
  try {
    const res = await fetch(`/api/upload-presigned-url/${fileId}`);
    if (!res.ok) {
      throw new Error('فشل في الحصول على رابط الرفع');
    }
    const { url, filePath } = await res.json();

    const uploadRes = await fetch(url, {
      method: 'PUT',
      body: file,
      headers: {
        'Content-Type': file.type,
        'x-amz-acl': 'public-read',
      },
    });

    if (!uploadRes.ok) {
      throw new Error('فشل في رفع الملف');
    }

    setFormData((prev) => ({ ...prev, [fileId]: filePath }));
    setErrors((prev) => ({ ...prev, [fileId]: '' }));
    setFileUploaded((prev) => ({ ...prev, [fileId]: true }));
    setUploadedFileNames((prev) => ({ ...prev, [fileId]: file.name }));

    const ref = fileInputRefs[fileId as keyof typeof fileInputRefs];
    if (ref && ref.current) {
      ref.current.value = '';
    }

    if (fileId === 'contract') {
      setIsExtractingAmount(true);
      try {
        const formDataUpload = new FormData();
        formDataUpload.append('image', file, file.name);

        const response = await fetch('https://aidoc.rawaes.com/api/extractcontract', {
          method: 'POST',
          body: formDataUpload,
        });

        if (!response.ok) {
           throw new Error('فشل الاستخراج من الذكاء الاصطناعي');
        }

        const aiRes = await response.json();
         console.log("AI Extraction Result:", aiRes);
         
         if (aiRes) {
           if (aiRes.amount_without_tax !== undefined && aiRes.tax_amount !== undefined) {
             const withoutTax = Number(aiRes.amount_without_tax);
             const tax = Number(aiRes.tax_amount);
             
             if (!isNaN(withoutTax) && !isNaN(tax)) {
               const extractedAmount = withoutTax + tax;
               if (extractedAmount > 0) {
                 setFormData(prev => {
                    const newData = { ...prev, Total: extractedAmount, AmountWithoutTax: withoutTax, TaxAmount: tax };
                    if (prev.PaymentMethod === 'cash') {
                      newData.Paid = extractedAmount;
                      newData.Remaining = 0;
                    } else {
                      newData.Remaining = extractedAmount - (Number(prev.Paid) || 0);
                    }
                    return newData;
                 });
                 setJustExtracted(true);
                 setTimeout(() => setJustExtracted(false), 5000);
               }
             }
           } else if (aiRes.amount !== undefined) {
             const extractedAmount = Number(aiRes.amount);
             if (!isNaN(extractedAmount) && extractedAmount > 0) {
               setFormData(prev => {
                  const newData = { ...prev, Total: extractedAmount };
                  if (prev.PaymentMethod === 'cash') {
                    newData.Paid = extractedAmount;
                    newData.Remaining = 0;
                  } else {
                    newData.Remaining = extractedAmount - (Number(prev.Paid) || 0);
                  }
                  return newData;
               });
               setJustExtracted(true);
               setTimeout(() => setJustExtracted(false), 5000);
             }
           }
         }
      } catch (err) {
         console.error('Error extracting amount from contract:', err);
         setErrors(prev => ({ ...prev, contract: 'تعذر استخراج المبالغ بالذكاء الاصطناعي، يرجى إدخالها يدوياً' }));
      } finally {
         setIsExtractingAmount(false);
      }
    }

    if (fileId === 'transferReceipt') {
      setIsExtractingReceipt(true);
      try {
        const formDataUpload = new FormData();
        formDataUpload.append('image', file, file.name);

        const response = await fetch('https://aidoc.rawaes.com/api/extractreceipt', {
          method: 'POST',
          body: formDataUpload,
        });

        if (!response.ok) {
          throw new Error('فشل استخراج مبلغ الحوالة');
        }

        const aiRes = await response.json();
        const extractedPaid = Number(aiRes?.amount);
        if (!isNaN(extractedPaid) && extractedPaid > 0) {
          setFormData((prev) => {
            const total = Number(prev.Total) || 0;
            return {
              ...prev,
              Paid: extractedPaid,
              Remaining: total - extractedPaid,
            };
          });
          setJustExtractedReceipt(true);
          setTimeout(() => setJustExtractedReceipt(false), 5000);
        }
      } catch (err) {
        console.error('Error extracting transfer receipt amount:', err);
        setErrors((prev) => ({
          ...prev,
          transferReceipt: 'تم رفع الإيصال لكن تعذر استخراج المبلغ تلقائياً، يرجى إدخال المبلغ المدفوع يدوياً',
        }));
      } finally {
        setIsExtractingReceipt(false);
      }
    }
  } catch (error: any) {
    console.error('Error uploading file:', error);
    setErrors((prev) => ({ ...prev, [fileId]: error.message || 'حدث خطأ أثناء رفع الملف' }));
    setFileUploaded((prev) => ({ ...prev, [fileId]: false }));
    setUploadedFileNames((prev) => ({ ...prev, [fileId]: '' }));
  } finally {
    setIsUploading((prev) => ({ ...prev, [fileId]: false }));
  }
};
  const handleButtonClick = (fileId: string) => {
    const ref = fileInputRefs[fileId as keyof typeof fileInputRefs];
    if (ref && ref.current) {
      ref.current.click();
    } else {
      console.error(`Reference for ${fileId} is not defined or has no current value`);
      setErrors((prev) => ({ ...prev, [fileId]: 'خطأ في تحديد حقل الملف' }));
    }
  };

  const sanitizeDecimalInput = (raw: string): string => {
    const normalized = raw
      .replace(/[٠-٩]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 1632 + 48))
      .replace(/[۰-۹]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 1776 + 48))
      .replace(/[^0-9.]/g, '');
    const dotIdx = normalized.indexOf('.');
    if (dotIdx === -1) return normalized;
    return normalized.slice(0, dotIdx + 1) + normalized.slice(dotIdx + 1).replace(/\./g, '');
  };

  const decimalNumericFields = new Set([
    'Total',
    'Paid',
    'AmountWithoutTax',
    'TaxAmount',
    'InsuranceAmount',
    'PromissoryNoteAmount',
  ]);

  const handleFormChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    const cleanValue = decimalNumericFields.has(name) ? sanitizeDecimalInput(value) : value;
    setFormData((prev) => {
      const updatedFormData = { ...prev, [name]: cleanValue };
      if (name === 'Total' || name === 'Paid') {
        const total = parseFloat(updatedFormData.Total as any) || 0;
        const paid = parseFloat(updatedFormData.Paid as any) || 0;
        updatedFormData.Remaining = total - paid;
      }
      // إذا تم تغيير طريقة الدفع إلى كاش، امسح ملف سند الأمر وإيصال الحوالة وحقول التقسيط
      if (name === 'PaymentMethod' && value === 'cash') {
        updatedFormData.orderDocument = '';
        updatedFormData.transferReceipt = '';
        updatedFormData.InsuranceAmount = '';
        setFileUploaded((prev) => ({ ...prev, orderDocument: false, transferReceipt: false }));
        setUploadedFileNames((prev) => ({ ...prev, orderDocument: '', transferReceipt: '' }));
      }
      // عند التبديل إلى دفعتين أو 3 دفعات أو مخصص، اجعل قيمة سند لأمر تلقائياً 100 ريال إذا لم تكن محددة
      if (name === 'PaymentMethod' && value !== 'cash') {
        if (prev.PaymentMethod === 'cash' || prev.PromissoryNoteAmount === '' || prev.PromissoryNoteAmount === undefined) {
          updatedFormData.PromissoryNoteAmount = 100;
        }
      }
      return updatedFormData;
    });
    
    // Clear error when user starts typing
    if (errors[name]) {
      setErrors((prev) => {
        const newErrors = { ...prev };
        delete newErrors[name];
        return newErrors;
      });
    }
    
    // إذا تم تغيير طريقة الدفع إلى كاش، امسح أخطاء ملف سند الأمر وإيصال الحوالة
    if (name === 'PaymentMethod' && value === 'cash') {
      setErrors((prev) => {
        const newErrors = { ...prev };
        delete newErrors.orderDocument;
        delete newErrors.transferReceipt;
        delete newErrors.InsuranceAmount;
        delete newErrors.PromissoryNoteAmount;
        return newErrors;
      });
    }
  };

  const handleClientSelect = (selectedOption: any) => {
    if (selectedOption) {
      const selectedClient = clients.find(client => client.id === selectedOption.value);
      setFormData((prev) => ({
        ...prev,
        clientID: selectedOption.value,
        ClientName: selectedClient?.fullname || '',
        PhoneNumber: selectedClient?.phonenumber || '',
      }));
      setClientSearchTerm(selectedClient?.fullname || '');
    } else {
      setFormData((prev) => ({
        ...prev,
        clientID: '',
        ClientName: '',
        PhoneNumber: '',
      }));
      setClientSearchTerm('');
    }
  };

  const handleHomemaidSelect = (selectedOption: any) => {
    if (selectedOption) {
      const selectedHomemaid = homemaids.find(homemaid => homemaid.id === selectedOption.value);
      setFormData((prev) => ({
        ...prev,
        HomemaidId: selectedOption.value,
        Nationalitycopy: selectedHomemaid?.office?.Country || '',
        Religion: selectedHomemaid?.religion || '',
      }));
      setHomemaidSearchTerm(selectedHomemaid?.Name || '');
    } else {
      setFormData((prev) => ({
        ...prev,
        HomemaidId: '',
        Religion:'',
        Nationalitycopy: '',
      }));
      setHomemaidSearchTerm('');
    }
  };

const validateForm = () => {
  const newErrors: Record<string, string> = {};
  
  // Client validation
  const clientError = validateClientSelection();
  if (clientError) {
    newErrors.clientID = clientError;
  }

  // Homemaid validation - also fix this one
  const homemaidID = String(formData.HomemaidId || '').trim();
  if (!homemaidID) {
    newErrors.HomemaidId = 'اسم العاملة مطلوب';
  } else {
    if (!formData.Nationalitycopy?.trim()) {
      newErrors.Nationalitycopy = 'جنسية العاملة مطلوبة';
    }
    if (!formData.Religion?.trim()) {
      newErrors.Religion = 'ديانة العاملة مطلوبة';
    }
  }

  // Mandatory named/unnamed check for female offices offering female_named
  if (
    homemaidID &&
    !selectedWorkerIsMale &&
    selectedWorkerOfficeHasFemaleNamed &&
    formData.isNamedWorker !== true &&
    formData.isNamedWorker !== false
  ) {
    newErrors.isNamedWorker = 'يرجى الإجابة على سؤال: هل العاملة معينة؟ (نعم أو لا)';
  }

  // Mandatory contract type check for ALL male workers
  if (
    homemaidID &&
    selectedWorkerIsMale &&
    !['male_named', 'male_unnamed', 'male_agency'].includes(String(formData.workerFeeCategory || ''))
  ) {
    newErrors.workerFeeCategory = 'يرجى اختيار نوع العقد الرجالي';
  }

  // Visa validation
  if (!formData.visaId?.trim()) {
    newErrors.visaId = 'يجب اختيار تأشيرة مناسبة للطلب';
  } else if (formData.HomemaidId && formData.Nationalitycopy) {
    const activeVisa = availableVisas.find((v) => String(v.id) === String(formData.visaId)) || selectedVisa;
    if (activeVisa && !isVisaCompatibleWithWorker(activeVisa, formData.Nationalitycopy, selectedWorkerIsMale)) {
      newErrors.visaId = `التأشيرة المحددة لا تناسب العاملة (${formData.Nationalitycopy}). يرجى اختيار أو إضافة تأشيرة مناسبة.`;
    }
  }

  // Payment validation
  const total = Number(formData.Total);
  const paid = Number(formData.Paid);
  const withoutTax = formData.AmountWithoutTax !== '' && formData.AmountWithoutTax !== undefined ? Number(formData.AmountWithoutTax) : null;
  const taxAmount = formData.TaxAmount !== '' && formData.TaxAmount !== undefined ? Number(formData.TaxAmount) : null;

  if (withoutTax !== null && (isNaN(withoutTax) || withoutTax < 0)) {
    newErrors.AmountWithoutTax = 'المبلغ بدون ضريبة يجب أن يكون رقمًا غير سالب';
  }

  if (taxAmount !== null && (isNaN(taxAmount) || taxAmount < 0)) {
    newErrors.TaxAmount = 'قيمة الضريبة المضافة يجب أن تكون رقمًا غير سالب';
  }
  
  if (isNaN(total) || total <= 0) {
    newErrors.Total = 'المبلغ الكامل يجب أن يكون رقمًا إيجابيًا';
  } else if (withoutTax !== null && !isNaN(withoutTax) && withoutTax > 0 && total < withoutTax) {
    newErrors.Total = 'المبلغ الكامل لا يمكن أن يكون أقل من المبلغ بدون ضريبة';
  }
  
  if (isNaN(paid) || paid < 0) {
    newErrors.Paid = 'المبلغ المدفوع يجب أن يكون رقمًا غير سالب';
  } else if (!isNaN(total) && paid > total) {
    newErrors.Paid = 'المبلغ المدفوع لا يمكن أن يكون أكبر من المبلغ الكامل';
  } else if (formData.PaymentMethod === 'cash' && !isNaN(total) && paid !== total) {
    newErrors.Paid = 'في حالة الدفع دفعة واحدة، يجب أن يكون المبلغ المدفوع مساويًا للمبلغ الكامل ولا يوجد مبلغ متبقي';
  } else if (formData.PaymentMethod !== 'cash') {
    if (paid <= 0) {
      newErrors.Paid = 'في حالة التقسيط، يجب أن يكون المبلغ المدفوع (الدفعة الأولى) أكبر من صفر';
    } else if (!isNaN(total) && total > 0 && paid >= total) {
      newErrors.Paid = 'في حالة التقسيط، يجب أن يكون المبلغ المدفوع أقل من المبلغ الكامل (اختر دفعة واحدة للسداد الكامل)';
    }
  }

  if (formData.PaymentMethod !== 'cash') {
    if (formData.InsuranceAmount === '' || formData.InsuranceAmount === undefined || formData.InsuranceAmount === null) {
      newErrors.InsuranceAmount = 'مبلغ التأمين إجباري في حالة التقسيط';
    } else {
      const ins = Number(formData.InsuranceAmount);
      if (isNaN(ins) || ins < 0) {
        newErrors.InsuranceAmount = 'مبلغ التأمين يجب أن يكون رقمًا غير سالب';
      } else if (!isNaN(total) && total > 0 && ins > total) {
        newErrors.InsuranceAmount = 'مبلغ التأمين لا يمكن أن يكون أكبر من المبلغ الكامل للعقد';
      }
    }
    if (formData.PromissoryNoteAmount !== '' && formData.PromissoryNoteAmount !== undefined) {
      const pna = Number(formData.PromissoryNoteAmount);
      if (isNaN(pna) || pna < 0) {
        newErrors.PromissoryNoteAmount = 'قيمة سند لأمر يجب أن تكون رقمًا غير سالب';
      } else if (!isNaN(total) && total > 0 && pna > total) {
        newErrors.PromissoryNoteAmount = 'قيمة سند لأمر لا يمكن أن تكون أكبر من المبلغ الكامل للعقد';
      }
    }
  }

  // File validation
  // ملف سند الأمر وإيصال الحوالة غير مطلوبين للدفع كاش
  if (formData.PaymentMethod !== 'cash') {
    if (!fileUploaded.orderDocument && !formData.orderDocument?.trim()) {
      newErrors.orderDocument = 'ملف سند الأمر مطلوب';
    }
    if (!fileUploaded.transferReceipt && !formData.transferReceipt?.trim()) {
      newErrors.transferReceipt = 'مرفق إيصال الحوالة مطلوب';
    }
  }


  setErrors(newErrors);
  return Object.keys(newErrors).length === 0;
};

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    // Run validation
    if (!validateForm()) {
      setModalMessage('يرجى تصحيح الأخطاء في النموذج قبل الإرسال');
      setShowErrorModal(true);
      return;
    }
    
    setIsSubmitting(true);
    try {
      const submitData: any = {
        ...formData,
        isNamedWorker: Boolean(formData.isNamedWorker),
        workerFeeCategory: !selectedWorkerIsMale
          ? formData.isNamedWorker
            ? 'female_named'
            : 'female_unnamed'
          : formData.workerFeeCategory || '',
        Nationality: formData.Nationalitycopy, // Map Nationalitycopy to Nationality for API
      };
      if (orderId) {
        submitData.orderId = orderId; // Add for edit
      }
      if (acceptOrderId) {
        submitData.id = Number(acceptOrderId);
        submitData.acceptOrderId = Number(acceptOrderId);
      }
      const url = acceptOrderId
        ? '/api/confirmrequest'
        : orderId
          ? `/api/track_order/${orderId}`
          : '/api/submitneworderprisma';
      const method = acceptOrderId ? 'POST' : orderId ? 'PATCH' : 'POST';

      const postOrder = async (withQuotaConfirm: boolean) =>
        axios({
          method,
          url,
          data: withQuotaConfirm ? { ...submitData, confirmGenderQuotaWarning: true } : submitData,
        });

      let response = await postOrder(false);
      if (response.data?.requiresGenderQuotaConfirmation === true) {
        genderQuotaPendingRef.current = {
          method,
          url,
          submitData: { ...submitData },
        };
        setGenderQuotaMessage(String(response.data.message ?? ''));
        setShowGenderQuotaModal(true);
        return;
      }

      setModalMessage(
        acceptOrderId
          ? 'تم قبول واعتماد الطلب بنجاح'
          : orderId
            ? 'تم تحديث الطلب بنجاح'
            : 'تم إضافة الطلب بنجاح'
      );
      setShowSuccessModal(true);
      setFileUploaded({ orderDocument: false, transferReceipt: false, contract: false });
      setErrors({});
      onSuccess();
      setFileUploaded({ orderDocument: false, transferReceipt: false, contract: false });
setUploadedFileNames({ orderDocument: '', transferReceipt: '', contract: '' }); 
    } catch (error: any) {
      setModalMessage(error.response?.data?.message || `حدث خطأ أثناء ${orderId ? 'تحديث' : 'إضافة'} الطلب`);
      setShowErrorModal(true);
    } finally {
      setIsSubmitting(false);
    }
  };

//   const saudiCitiesMap: { [key: string]: string } = {
 
// };

const arabicRegionMap: { [key: string]: string } = {
     // --- المنطقة الوسطى (الرياض) ---
    'Riyadh': 'الرياض',
    'Al-Kharj': 'الخرج',
    'Ad Diriyah': 'الدرعية',
    'Al Majma\'ah': 'المجمعة',
    'Al Zulfi': 'الزلفي',
    'Ad Dawadimi': 'الدوادمي',
    'Wadi Ad Dawasir': 'وادي الدواسر',
    'Afif': 'عفيف',
    'Al Quway\'iyah': 'القويعية',
    'Shaqra': 'شقراء',
    'Hotat Bani Tamim': 'حوطة بني تميم',

    // --- المنطقة الغربية (مكة المكرمة) ---
    'Makkah': 'مكة المكرمة',
    'Jeddah': 'جدة',
    'Taif': 'الطائف',
    'Rabigh': 'رابغ',
    'Al Qunfudhah': 'القنفذة',
    'Al Lith': 'الليث',
    'Khulais': 'خليص',
    'Ranyah': 'رنية',
    'Turabah': 'تربة',

    // --- المدينة المنورة ---
    'Madinah': 'المدينة المنورة',
    'Yanbu': 'ينبع',
    'Al Ula': 'العلا',
    'Badr': 'بدر',
    'Al Hinakiyah': 'الحناكية',
    'Mahd Al Dhahab': 'مهد الذهب',

    // --- المنطقة الشرقية ---
    'Dammam': 'الدمام',
    'Al Khobar': 'الخبر',
    'Dhahran': 'الظهران',
    'Al Ahsa': 'الأحساء',
    'Al Hufuf': 'الهفوف',
    'Al Mubarraz': 'المبرز',
    'Jubail': 'الجبيل',
    'Hafr Al Batin': 'حفر الباطن',
    'Al Khafji': 'الخفجي',
    'Ras Tanura': 'رأس تنورة',
    'Qatif': 'القطيف',
    'Abqaiq': 'بقيق',
    'Nairiyah': 'النعيرية',
    'Qaryat Al Ulya': 'قرية العليا',

    // --- القصيم ---
    'Buraydah': 'بريدة',
    'Unaizah': 'عنيزة',
    'Ar Rass': 'الرس',
    'Al Bukayriyah': 'البكيرية',
    'Al Badaye': 'البدائع',
    'Al Mithnab': 'المذنب',
    'Riyad Al Khabra': 'رياض الخبراء',

    // --- عسير ---
    'Abha': 'أبها',
    'Khamis Mushait': 'خميس مشيط',
    'Bisha': 'بيشة',
    'Mahayil': 'محايل عسير',
    'Al Namas': 'النماص',
    'Tanomah': 'تنومة',
    'Ahad Rafidah': 'أحد رفيدة',
    'Sarat Abidah': 'سراة عبيدة',
    'Balqarn': 'بلقرن',

    // --- تبوك ---
    'Tabuk': 'تبوك',
    'Duba': 'ضباء',
    'Al Wajh': 'الوجه',
    'Umluj': 'أملج',
    'Tayma': 'تيماء',
    'Haqi': 'حقل',

    // --- حائل ---
    'Hail': 'حائل',
    'Baqa': 'بقعاء',
    'Al Ghazalah': 'الغزالة',

    // --- الحدود الشمالية ---
    'Arar': 'عرعر',
    'Rafha': 'رفحاء',
    'Turaif': 'طريف',

    // --- جازان ---
    'Jazan': 'جازان',
    'Sabya': 'صبيا',
    'Abu Arish': 'أبو عريش',
    'Samtah': 'صامطة',
    'Baish': 'بيش',
    'Ad Darb': 'الدرب',
    'Al Aridah': 'العارضة',
    'Fifa': 'فيفاء',

    // --- نجران ---
    'Najran': 'نجران',
    'Sharurah': 'شرورة',
    'Hubuna': 'حبونا',

    // --- الباحة ---
    'Al Baha': 'الباحة',
    'Baljurashi': 'بلجرشي',
    'Al Mandq': 'المندق',
    'Al Makhwah': 'المخواة',
    'Qilwah': 'قلوة',

    // --- الجوف ---
    'Sakaka': 'سكاكا',
    'Dumat Al Jandal': 'دومة الجندل',
    'Al Qurayyat': 'القريات',
    'Tabarjal': 'طبرجل'
  };
  const closeModal = () => {
    setShowSuccessModal(false);
    setShowErrorModal(false);
    setModalMessage('');
  };

  const closeGenderQuotaModal = () => {
    setShowGenderQuotaModal(false);
    setGenderQuotaMessage('');
    genderQuotaPendingRef.current = null;
  };

  const handleGenderQuotaConfirm = async () => {
    const pending = genderQuotaPendingRef.current;
    if (!pending) return;
    setGenderQuotaResolving(true);
    try {
      const response = await axios({
        method: pending.method,
        url: pending.url,
        data: { ...pending.submitData, confirmGenderQuotaWarning: true },
      });
      if (response.data?.requiresGenderQuotaConfirmation === true) {
        setModalMessage('تعذر إتمام الطلب بعد التأكيد. حاول مرة أخرى.');
        setShowErrorModal(true);
        closeGenderQuotaModal();
        return;
      }
      closeGenderQuotaModal();
      setModalMessage(
        acceptOrderId
          ? 'تم قبول واعتماد الطلب بنجاح'
          : orderId
            ? 'تم تحديث الطلب بنجاح'
            : 'تم إضافة الطلب بنجاح'
      );
      setShowSuccessModal(true);
      setFileUploaded({ orderDocument: false, transferReceipt: false, contract: false });
      setErrors({});
      onSuccess();
      setFileUploaded({ orderDocument: false, transferReceipt: false, contract: false });
      setUploadedFileNames({ orderDocument: '', transferReceipt: '', contract: '' });
    } catch (error: any) {
      setModalMessage(
        error.response?.data?.message || `حدث خطأ أثناء ${orderId ? 'تحديث' : 'إضافة'} الطلب`
      );
      setShowErrorModal(true);
      closeGenderQuotaModal();
    } finally {
      setGenderQuotaResolving(false);
    }
  };

  return (
    <div className="p-6 bg-gray-100 min-h-screen">
      <div className="flex justify-between items-center mb-6">
        <h1 className="text-xl font-normal text-right">
          {orderId ? 'تعديل طلب حسب العاملات المتاحات' : 'طلب جديد حسب العاملات المتاحات'}
        </h1>
        <button className="p-2 text-gray-600 hover:text-gray-800" onClick={onCancel}>
          <X className="w-6 h-6" />
        </button>
      </div>
      <form onSubmit={handleSubmit} className="bg-white border border-gray-200 p-6 md:p-8 rounded-xl shadow-xs">
        {/* Section 1: بيانات العميل واختيار التأشيرة */}
        <div className="mb-6 rounded-xl border border-gray-200 bg-gray-50/40 p-5">
          <div className="flex items-center gap-2 mb-4 pb-3 border-b border-gray-200">
            <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-[#1A4D4F]/10 text-[#1A4D4F] text-sm font-bold">
              1
            </span>
            <h2 className="text-base font-bold text-gray-800">بيانات العميل</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium text-gray-700">اسم العميل</label>
              <div className="relative client-search-container">
                <input
                  type="text"
                  value={clientSearchTerm}
                  onChange={handleClientSearchChange}
                  onBlur={handleClientInputBlur}
                  onFocus={() => !formData.clientID && clientSearchTerm.length >= 1 && setShowClientSuggestions(true)}
                  placeholder="ابحث عن العميل بالاسم أو رقم الهاتف"
                  readOnly={!!formData.clientID}
                  disabled={isSubmitting}
                  className={`w-full h-11 px-3.5 text-sm border rounded-lg text-right transition-colors ${
                    errors.clientID ? 'border-red-500' : 'border-gray-300'
                  } ${
                    formData.clientID
                      ? 'bg-gray-100 text-gray-700 cursor-not-allowed'
                      : 'bg-white focus:border-teal-600 focus:ring-1 focus:ring-teal-600'
                  } ${isSubmitting ? 'bg-gray-200 cursor-not-allowed' : ''}`}
                />
                {isSearchingClients && !formData.clientID && (
                  <div className="absolute left-3 top-1/2 -translate-y-1/2">
                    <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-teal-600"></div>
                  </div>
                )}

                {/* Client Search Results Dropdown */}
                {!formData.clientID && showClientSuggestions && clientSuggestions.length > 0 && (
                  <div className="absolute z-10 w-full mt-1 bg-white border border-gray-300 rounded-lg shadow-lg max-h-60 overflow-y-auto">
                    {clientSuggestions.map((client, index) => (
                      <div
                        key={index}
                        onClick={() => handleClientSuggestionClick(client)}
                        className="p-3 hover:bg-gray-100 cursor-pointer border-b border-gray-200 last:border-b-0"
                      >
                        <div className="font-medium text-sm">{client.fullname}</div>
                        <div className="text-xs text-gray-500">{client.phonenumber} - {client.city}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              {errors.clientID && <p className="text-red-500 text-xs">{errors.clientID}</p>}
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium text-gray-700">رقم العميل</label>
              <input
                type="text"
                name="PhoneNumber"
                value={formData.PhoneNumber}
                placeholder="رقم جوال العميل"
                readOnly
                className={`w-full h-11 px-3.5 text-sm bg-gray-100 border rounded-lg text-gray-700 text-right ${
                  errors.PhoneNumber ? 'border-red-500' : 'border-gray-300'
                }`}
              />
              {errors.PhoneNumber && <p className="text-red-500 text-xs">{errors.PhoneNumber}</p>}
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium text-gray-700">مدينة العميل</label>
              <input
                type="text"
                name="City"
                placeholder="مدينة العميل"
                value={arabicRegionMap[formData.City as keyof typeof arabicRegionMap] || formData.City || ''}
                readOnly
                className="w-full h-11 px-3.5 text-sm bg-gray-100 border border-gray-300 rounded-lg text-gray-700 text-right"
              />
            </div>
          </div>

          {/* Visa Selection Subsection inside Client Card */}
          {formData.clientID && (
            <div className="mt-5 pt-5 border-t border-gray-200">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <h3 className="text-sm font-bold text-[#1A4D4F]">اختيار التأشيرة</h3>
                <button
                  type="button"
                  onClick={openAddVisaModal}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-[#1A4D4F] bg-white text-[#1A4D4F] text-xs font-bold hover:bg-[#1A4D4F] hover:text-white transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>إضافة تأشيرة جديدة</span>
                </button>
              </div>

              {isLoadingVisas ? (
                <div className="flex items-center justify-center gap-2 p-4 bg-white border border-gray-200 rounded-lg">
                  <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-teal-600"></div>
                  <span className="text-sm text-gray-600">جاري تحميل التأشيرات المتاحة...</span>
                </div>
              ) : availableVisas.length === 0 ? (
                <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg flex flex-col sm:flex-row items-center justify-between gap-3">
                  <div className="text-right">
                    <p className="text-sm text-amber-800 font-bold">
                      لا توجد تأشيرات متاحة لهذا العميل حالياً
                    </p>
                    <p className="text-xs text-amber-700 mt-0.5">
                      يمكنك إضافة تأشيرة جديدة مباشرة من هنا ومتابعة إنشاء الطلب.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={openAddVisaModal}
                    className="inline-flex items-center gap-1.5 h-10 px-4 rounded-lg bg-[#1A4D4F] text-white text-xs font-bold hover:bg-[#164044] transition-colors shrink-0 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>إضافة تأشيرة مناسبة</span>
                  </button>
                </div>
              ) : (
                <>
                  {formData.HomemaidId &&
                    !availableVisas.some((v) =>
                      isVisaCompatibleWithWorker(v, formData.Nationalitycopy, selectedWorkerIsMale)
                    ) && (
                      <div className="mb-3 p-3.5 bg-red-50 border border-red-200 rounded-lg flex flex-col sm:flex-row items-center justify-between gap-3">
                        <div className="text-right">
                          <p className="text-sm text-red-700 font-bold">
                            لا توجد تأشيرة متطابقة مع العاملة المختارة ({formData.Nationalitycopy})
                          </p>
                          <p className="text-xs text-red-600 mt-0.5">
                            تم إلغاء التحديد تلقائياً. يرجى إضافة تأشيرة جديدة مطابقة للعاملة.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={openAddVisaModal}
                          className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-red-600 text-white text-xs font-bold hover:bg-red-700 transition-colors shrink-0 cursor-pointer"
                        >
                          <Plus className="w-4 h-4" />
                          <span>إضافة تأشيرة مناسبة</span>
                        </button>
                      </div>
                    )}

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {availableVisas.map((visa) => {
                      const isCompatible = !formData.HomemaidId
                        ? true
                        : isVisaCompatibleWithWorker(visa, formData.Nationalitycopy, selectedWorkerIsMale);
                      const isSelected = formData.visaId === visa.id.toString();

                      return (
                        <div
                          key={visa.id}
                          onClick={() => {
                            if (!isCompatible) {
                              setErrors((prev) => ({
                                ...prev,
                                visaId: `هذه التأشيرة (${visa.nationality}) لا تطابق العاملة المختارة (${formData.Nationalitycopy}). يرجى اختيار أو إضافة تأشيرة مناسبة.`,
                              }));
                              return;
                            }
                            setFormData((prev) => ({ ...prev, visaId: visa.id.toString() }));
                            setSelectedVisa(visa);
                            setErrors((prev) => {
                              const newErrors = { ...prev };
                              delete newErrors.visaId;
                              return newErrors;
                            });
                          }}
                          className={`p-4 border-2 rounded-lg transition-all ${
                            !isCompatible
                              ? 'border-gray-200 bg-gray-100/70 opacity-70 cursor-not-allowed'
                              : isSelected
                                ? 'border-teal-600 bg-teal-50/70 shadow-xs cursor-pointer'
                                : 'border-gray-200 bg-white hover:border-teal-400 cursor-pointer'
                          }`}
                        >
                          <div className="flex items-start justify-between mb-1">
                            <div className="flex-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <h4 className="font-bold text-sm text-gray-800">
                                  رقم التأشيرة: {visa.visaNumber || 'غير محدد'}
                                </h4>
                                {!isCompatible && (
                                  <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200">
                                    غير مطابقة للعاملة
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-gray-600 mt-1">
                                الجنسية: <span className="font-medium text-gray-800">{visa.nationality}</span>
                              </p>
                              {visa.profession && (
                                <p className="text-xs text-gray-600 mt-0.5">
                                  المهنة: <span className="font-medium text-gray-800">{visa.profession}</span>
                                </p>
                              )}
                              {visa.gender && (
                                <p className="text-xs text-gray-600 mt-0.5">
                                  الجنس:{' '}
                                  <span className="font-medium text-gray-800">
                                    {normalizeGender(visa.gender) === 'male'
                                      ? 'ذكر'
                                      : normalizeGender(visa.gender) === 'female'
                                        ? 'أنثى'
                                        : visa.gender}
                                  </span>
                                </p>
                              )}
                            </div>
                            {isSelected && isCompatible && (
                              <div className="flex-shrink-0 mr-2">
                                <svg className="w-5 h-5 text-teal-600" fill="currentColor" viewBox="0 0 20 20">
                                  <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                                </svg>
                              </div>
                            )}
                          </div>
                          {visa.visaFile && (
                            <a
                              href={visa.visaFile}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="text-xs text-teal-600 hover:underline inline-block mt-2"
                            >
                              عرض ملف التأشيرة
                            </a>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </>
              )}

              {errors.visaId && (
                <p className="text-red-500 text-xs mt-3 text-center font-medium">{errors.visaId}</p>
              )}
            </div>
          )}

          {!formData.clientID && (
            <div className="mt-4 p-3 bg-amber-50 border border-amber-200 rounded-lg text-center">
              <p className="text-xs text-amber-800">اختر العميل أولاً لعرض تأشيراته المتاحة تلقائياً</p>
            </div>
          )}
        </div>

        {/* Section 2: بيانات العاملة والمكتب الخارجي */}
        <div className="mb-6 rounded-xl border border-gray-200 bg-gray-50/40 p-5">
          <div className="flex items-center gap-2 mb-4 pb-3 border-b border-gray-200">
            <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-[#1A4D4F]/10 text-[#1A4D4F] text-sm font-bold">
              2
            </span>
            <h2 className="text-base font-bold text-gray-800">بيانات العاملة</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium text-gray-700">اسم العاملة</label>
              <div className="relative homemaid-search-container">
                <input
                  type="text"
                  value={homemaidSearchTerm}
                  onChange={handleHomemaidSearchChange}
                  onBlur={handleHomemaidInputBlur}
                  onFocus={() => homemaidSearchTerm.length >= 1 && setShowHomemaidSuggestions(true)}
                  placeholder="ابحث عن العاملة بالاسم"
                  disabled={isSubmitting}
                  className={`w-full h-11 px-3.5 text-sm border rounded-lg text-right transition-colors focus:border-teal-600 focus:ring-1 focus:ring-teal-600 ${
                    errors.HomemaidId ? 'border-red-500' : 'border-gray-300'
                  } ${isSubmitting ? 'bg-gray-200 cursor-not-allowed' : 'bg-white'}`}
                />
                {isSearchingHomemaids && (
                  <div className="absolute left-3 top-1/2 -translate-y-1/2">
                    <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-teal-600"></div>
                  </div>
                )}

                {/* Homemaid Search Results Dropdown */}
                {showHomemaidSuggestions && homemaidSuggestions.length > 0 && (
                  <div className="absolute z-10 w-full mt-1 bg-white border border-gray-300 rounded-lg shadow-lg max-h-60 overflow-y-auto">
                    {homemaidSuggestions.map((homemaid, index) => (
                      <div
                        key={index}
                        onClick={() => handleHomemaidSuggestionClick(homemaid)}
                        className="p-3 hover:bg-gray-100 cursor-pointer border-b border-gray-200 last:border-b-0"
                      >
                        <div className="font-medium text-sm">{homemaid.Name}</div>
                        <div className="text-xs text-gray-500">{homemaid.Country} - {homemaid.religion}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              {errors.HomemaidId && <p className="text-red-500 text-xs">{errors.HomemaidId}</p>}
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium text-gray-700">رقم العاملة</label>
              <input
                type="text"
                value={formData.HomemaidId || ''}
                placeholder="رقم العاملة"
                readOnly
                className="w-full h-11 px-3.5 text-sm bg-gray-100 border border-gray-300 rounded-lg text-gray-700 text-right"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium text-gray-700">جنسية العاملة</label>
              <input
                type="text"
                name="Nationalitycopy"
                value={formData.Nationalitycopy}
                placeholder="جنسية العاملة"
                readOnly
                className={`w-full h-11 px-3.5 text-sm bg-gray-100 border rounded-lg text-gray-700 text-right ${
                  errors.Nationalitycopy ? 'border-red-500' : 'border-gray-300'
                }`}
              />
              {errors.Nationalitycopy && <p className="text-red-500 text-xs">{errors.Nationalitycopy}</p>}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium text-gray-700">ديانة العاملة</label>
              <input
                type="text"
                name="Religion"
                value={formData.Religion}
                placeholder="ديانة العاملة"
                readOnly
                className={`w-full h-11 px-3.5 text-sm bg-gray-100 border rounded-lg text-gray-700 text-right ${
                  errors.Religion ? 'border-red-500' : 'border-gray-300'
                }`}
              />
              {errors.Religion && <p className="text-red-500 text-xs">{errors.Religion}</p>}
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium text-gray-700">المكتب الخارجي</label>
              <input
                type="text"
                value={selectedWorkerOfficeName}
                placeholder="المكتب الخارجي التابع للعاملة"
                readOnly
                className="w-full h-11 px-3.5 text-sm bg-gray-100 border border-gray-300 rounded-lg text-gray-700 text-right"
              />
            </div>
          </div>

          {/* Mandatory Male Contract Type Question */}
          {formData.HomemaidId && selectedWorkerIsMale && (
            <div className="mt-5 pt-5 border-t border-gray-200">
              <div
                className={`rounded-xl border p-4 bg-white transition-colors ${
                  errors.workerFeeCategory ? 'border-red-400 bg-red-50/30' : 'border-gray-200'
                }`}
              >
                <div className="text-right mb-3">
                  <label className="text-sm font-bold text-gray-900 flex items-center gap-1">
                    <span>نوع العقد (رجالي)</span>
                    <span className="text-red-500">*</span>
                  </label>
                  <p className="text-xs text-gray-500 mt-0.5">
                    يرجى تحديد نوع التعاقد بدقة لتحديد آلية الرسوم والقيود المحاسبية للمكتب الخارجي.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {WORKER_FEE_CATEGORIES.filter((c) => c.gender === 'male').map((opt) => {
                    const active = formData.workerFeeCategory === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => {
                          setFormData((prev) => ({
                            ...prev,
                            isNamedWorker: opt.key === 'male_named',
                            workerFeeCategory: opt.key,
                          }));
                          setErrors((prev) => {
                            const next = { ...prev };
                            delete next.workerFeeCategory;
                            return next;
                          });
                        }}
                        className={`text-right p-3.5 rounded-lg border-2 transition-all cursor-pointer ${
                          active
                            ? 'border-[#1A4D4F] bg-[#1A4D4F]/5 shadow-xs'
                            : 'border-gray-200 bg-white hover:border-[#1A4D4F]/50 hover:bg-teal-50/30'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className={`text-sm font-bold ${active ? 'text-[#1A4D4F]' : 'text-gray-900'}`}>
                            {opt.label}
                          </span>
                          <span
                            className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                              active ? 'border-[#1A4D4F]' : 'border-gray-300'
                            }`}
                          >
                            {active && <span className="w-2 h-2 rounded-full bg-[#1A4D4F]" />}
                          </span>
                        </div>
                        <p className="text-xs text-gray-500 leading-relaxed">{opt.shortDesc}</p>
                      </button>
                    );
                  })}
                </div>

                {errors.workerFeeCategory && (
                  <p className="text-red-500 text-xs mt-2 font-medium text-right">{errors.workerFeeCategory}</p>
                )}
              </div>
            </div>
          )}

          {/* Mandatory Named/Unnamed Question */}
          {formData.HomemaidId && !selectedWorkerIsMale && selectedWorkerOfficeHasFemaleNamed && (
            <div
              className={`mt-5 pt-5 border-t border-gray-200`}
            >
              <div
                className={`rounded-xl border p-4 bg-white transition-colors ${
                  errors.isNamedWorker ? 'border-red-400 bg-red-50/30' : 'border-gray-200'
                }`}
              >
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                  <div className="text-right">
                    <label className="text-sm font-bold text-gray-900 flex items-center gap-1">
                      <span>هل العاملة معينة؟</span>
                      <span className="text-red-500">*</span>
                    </label>
                    <p className="text-xs text-gray-500 mt-0.5">
                      العاملة المعينة هي العاملة التي يطلبها العميل بالاسم مسبقاً.
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-3 w-full md:w-auto md:min-w-[300px]">
                    <button
                      type="button"
                      onClick={() => {
                        setFormData((prev) => ({
                          ...prev,
                          isNamedWorker: true,
                          workerFeeCategory: 'female_named',
                        }));
                        setErrors((prev) => {
                          const next = { ...prev };
                          delete next.isNamedWorker;
                          return next;
                        });
                      }}
                      className={`h-11 px-4 rounded-lg border-2 text-sm font-bold transition-all cursor-pointer ${
                        formData.isNamedWorker === true
                          ? 'border-[#1A4D4F] bg-[#1A4D4F] text-white shadow-xs'
                          : 'border-gray-300 bg-white text-gray-700 hover:border-[#1A4D4F]/60 hover:bg-teal-50/40'
                      }`}
                    >
                      نعم (معينة)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFormData((prev) => ({
                          ...prev,
                          isNamedWorker: false,
                          workerFeeCategory: 'female_unnamed',
                        }));
                        setErrors((prev) => {
                          const next = { ...prev };
                          delete next.isNamedWorker;
                          return next;
                        });
                      }}
                      className={`h-11 px-4 rounded-lg border-2 text-sm font-bold transition-all cursor-pointer ${
                        formData.isNamedWorker === false
                          ? 'border-[#1A4D4F] bg-[#1A4D4F] text-white shadow-xs'
                          : 'border-gray-300 bg-white text-gray-700 hover:border-[#1A4D4F]/60 hover:bg-teal-50/40'
                      }`}
                    >
                      لا (غير معينة)
                    </button>
                  </div>
                </div>
                {errors.isNamedWorker && (
                  <p className="text-red-500 text-xs mt-2 font-medium text-right">{errors.isNamedWorker}</p>
                )}
              </div>
            </div>
          )}
        </div>

      {/* Invoice Layout */}
      <div className="mb-8 bg-white border border-gray-200 rounded-lg shadow-sm overflow-hidden">
        <div className="bg-gray-50 border-b border-gray-200 px-4 py-2.5">
          <h2 className="text-sm sm:text-base font-semibold text-gray-800 flex items-center gap-2">
            <svg className="w-4 h-4 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
            تفاصيل الفاتورة والدفع
          </h2>
        </div>

        <div className="p-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            
            {/* Step 1 (Right): Payment Methods */}
            <div className="lg:col-span-3 flex flex-col gap-2.5">
              <h3 className="text-xs font-semibold text-gray-500 uppercase flex items-center gap-1.5">
                <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-teal-800 text-white text-[11px] font-bold">1</span>
                اختر طريقة الدفع
              </h3>
              {[
                { option: 'دفعة واحدة', value: 'cash', imgSrc: <CashIcon className="w-5 h-5" /> },
                { option: 'دفعتين', value: 'two-installments', imgSrc: <CreditCardIcon className="w-5 h-5" /> },
                { option: 'ثلاث دفعات', value: 'three-installments', imgSrc: <CurrencyDollarIcon className="w-5 h-5" /> },
                { option: 'مخصص', value: 'custom', imgSrc: <CurrencyDollarIcon className="w-5 h-5" /> },
              ].map(({ option, value, imgSrc }, index) => (
                <label key={index} className="payment-option block cursor-pointer">
                  <input
                    type="radio"
                    name="PaymentMethod"
                    value={value}
                    checked={formData.PaymentMethod === value}
                    onChange={handleFormChange}
                    className="hidden"
                  />
                  <div className={`payment-button flex items-center justify-between p-2.5 border rounded-lg transition-colors ${
                    formData.PaymentMethod === value 
                      ? 'border-teal-700 bg-teal-800 text-white shadow-sm' 
                      : 'border-gray-300 bg-white text-gray-700 hover:border-teal-400 hover:bg-teal-50/50'
                  }`}>
                    <span className="text-sm font-medium">{option}</span>
                    <div className={`p-1 rounded ${formData.PaymentMethod === value ? 'text-white' : 'text-gray-500'}`}>
                      {imgSrc}
                    </div>
                  </div>
                </label>
              ))}
            </div>

            {/* Step 2 (Middle): Attachments */}
            <div className="lg:col-span-4 flex flex-col gap-3">
              <h3 className="text-xs font-semibold text-gray-500 uppercase flex items-center gap-1.5">
                <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-teal-800 text-white text-[11px] font-bold">2</span>
                المرفقات
              </h3>

              {[
                {
                  key: 'contract' as const,
                  label: 'ملف الفاتورة',
                  required: true,
                  badge: 'استخراج ذكي AI',
                  subtext: 'اسحب الملف هنا أو اضغط للرفع (PDF, JPG, PNG)',
                  defaultFileName: 'invoice.pdf',
                  uploadedNote: justExtracted ? 'تم استخراج المبالغ بنجاح' : 'تم الاستخراج والحفظ',
                  show: true,
                },
                {
                  key: 'orderDocument' as const,
                  label: 'ملف سند الأمر',
                  required: true,
                  subtext: 'اسحب الملف هنا أو اضغط للرفع (PDF, JPG, PNG)',
                  defaultFileName: 'promissory-note.pdf',
                  uploadedNote: 'مرفق جاهز',
                  show: formData.PaymentMethod !== 'cash',
                },
                {
                  key: 'transferReceipt' as const,
                  label: 'إيصال الحوالة (المبلغ المدفوع)',
                  required: true,
                  badge: 'استخراج ذكي AI',
                  subtext: 'اسحب الإيصال هنا أو اضغط للرفع (PDF, JPG, PNG)',
                  defaultFileName: 'transfer-receipt.pdf',
                  uploadedNote: justExtractedReceipt ? 'تم استخراج المبلغ المدفوع بنجاح' : 'مرفق جاهز',
                  show: formData.PaymentMethod !== 'cash',
                },
              ]
                .filter((item) => item.show)
                .map((item) => {
                  const fileUrl = formData[item.key];
                  const isItemUploaded = !!fileUrl || fileUploaded[item.key];
                  const isBusy =
                    isUploading[item.key] ||
                    (item.key === 'contract' && isExtractingAmount) ||
                    (item.key === 'transferReceipt' && isExtractingReceipt);
                  const isHighlighted =
                    (item.key === 'contract' && justExtracted) ||
                    (item.key === 'transferReceipt' && justExtractedReceipt);

                  return (
                    <div key={item.key} className="flex flex-col gap-1">
                      <input
                        type="file"
                        id={item.key}
                        ref={fileInputRefs[item.key]}
                        className="hidden"
                        accept="application/pdf,image/jpeg,image/png"
                        onChange={(e) => handleFileChange(e, item.key)}
                      />

                      {isItemUploaded && !isBusy ? (
                        /* Modern Filled File Card */
                        <div
                          className={`group relative flex items-center gap-3 p-3 rounded-xl bg-white border transition-all duration-300 ${
                            isHighlighted
                              ? 'border-teal-500 ring-2 ring-teal-500/20 shadow-sm'
                              : 'border-gray-200 hover:border-teal-300 shadow-[0_1px_2px_rgba(0,0,0,0.03)]'
                          }`}
                        >
                          {/* File Icon */}
                          <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-100 text-teal-700 flex items-center justify-center shrink-0 relative">
                            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                            </svg>
                            <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-emerald-500 text-white flex items-center justify-center ring-2 ring-white">
                              <svg className="w-2.5 h-2.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                              </svg>
                            </span>
                          </div>

                          {/* Title & Filename */}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-bold text-gray-800">{item.label}</span>
                              {item.required && <span className="text-red-500 text-xs leading-none">*</span>}
                              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/70">
                                {item.uploadedNote}
                              </span>
                            </div>
                            <p
                              dir="ltr"
                              className="text-[11px] text-gray-500 truncate text-right mt-0.5 font-mono"
                              title={uploadedFileNames[item.key] || item.defaultFileName}
                            >
                              {uploadedFileNames[item.key] || item.defaultFileName}
                            </p>
                          </div>

                          {/* Compact Icon Actions */}
                          <div className="flex items-center gap-1.5 shrink-0">
                            {fileUrl && (
                              <a
                                href={fileUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="عرض الملف"
                                className="w-8 h-8 rounded-lg border border-gray-200 bg-gray-50/70 text-gray-600 hover:bg-teal-50 hover:text-teal-700 hover:border-teal-300 flex items-center justify-center transition-colors"
                              >
                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                                </svg>
                              </a>
                            )}
                            <button
                              type="button"
                              disabled={isSubmitting || isBusy}
                              onClick={() => handleButtonClick(item.key)}
                              title="تغيير الملف"
                              className="w-8 h-8 rounded-lg border border-gray-200 bg-gray-50/70 text-gray-600 hover:bg-teal-50 hover:text-teal-700 hover:border-teal-300 flex items-center justify-center transition-colors"
                            >
                              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                              </svg>
                            </button>
                          </div>
                        </div>
                      ) : (
                        /* Modern Empty Dropzone Card */
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() => !isSubmitting && !isBusy && handleButtonClick(item.key)}
                          onKeyDown={(e) => {
                            if ((e.key === 'Enter' || e.key === ' ') && !isSubmitting && !isBusy) {
                              e.preventDefault();
                              handleButtonClick(item.key);
                            }
                          }}
                          onDragOver={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            if (!isSubmitting && !isBusy && e.dataTransfer?.files?.length) {
                              handleFileChange({ target: { files: e.dataTransfer.files } } as any, item.key);
                            }
                          }}
                          className={`group flex items-center gap-3 p-3.5 rounded-xl border border-dashed transition-all duration-200 select-none ${
                            isBusy
                              ? 'bg-teal-50/50 border-teal-400 cursor-wait'
                              : errors[item.key]
                                ? 'bg-red-50/30 border-red-300 hover:border-red-400 cursor-pointer'
                                : 'bg-white border-gray-300 hover:border-teal-600 hover:bg-teal-50/30 cursor-pointer'
                          }`}
                        >
                          {/* Cloud Upload Icon Badge */}
                          <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                            isBusy
                              ? 'bg-teal-100 text-teal-700'
                              : 'bg-gray-100 text-gray-500 group-hover:bg-teal-100 group-hover:text-teal-700'
                          }`}>
                            {isBusy ? (
                              <div className="animate-spin rounded-full h-4 w-4 border-2 border-teal-700 border-t-transparent"></div>
                            ) : (
                              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                              </svg>
                            )}
                          </div>

                          {/* Label & Hint */}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-bold text-gray-800 group-hover:text-teal-900 transition-colors">
                                {item.label}
                              </span>
                              {item.required && <span className="text-red-500 text-xs leading-none">*</span>}
                              {item.badge && (
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-teal-50 text-teal-700 border border-teal-200/80">
                                  {item.badge}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-gray-400 mt-0.5 truncate">
                              {isBusy
                                ? (item.key === 'contract' && isExtractingAmount) ||
                                  (item.key === 'transferReceipt' && isExtractingReceipt)
                                  ? 'جاري قراءة واستخراج المبلغ بالذكاء الاصطناعي...'
                                  : 'جاري رفع الملف...'
                                : item.subtext}
                            </p>
                          </div>

                          {/* Subtle Upload Arrow Indicator */}
                          {!isBusy && (
                            <div className="text-gray-400 group-hover:text-teal-700 group-hover:-translate-y-0.5 transition-all shrink-0">
                              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                              </svg>
                            </div>
                          )}
                        </div>
                      )}

                      {errors[item.key] && (
                        <p className="text-red-500 text-[11px] font-medium px-1">{errors[item.key]}</p>
                      )}
                    </div>
                  );
                })}
            </div>

            {/* Step 3 (Left): Final Invoice Amounts */}
            <div className="lg:col-span-5 bg-gray-50/80 rounded-lg p-4 border border-gray-200">
              <h3 className="text-xs font-semibold text-gray-500 uppercase mb-3 pb-2 border-b border-gray-200 flex items-center gap-1.5">
                <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-teal-800 text-white text-[11px] font-bold">3</span>
                الفاتورة النهائية وملخص المبالغ
              </h3>
              
              <div className="flex flex-col gap-3">
                <p className="text-[11px] font-semibold text-gray-400">قيمة العقد (الفاتورة)</p>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <label className="text-xs sm:text-sm font-medium text-gray-700 sm:w-2/5">المبلغ (بدون ضريبة)</label>
                  <div className="sm:w-3/5">
                    <div className="relative">
                      <input
                        type="text"
                        inputMode="decimal"
                        name="AmountWithoutTax"
                        value={formData.AmountWithoutTax || ''}
                        onChange={(e) => {
                          const val = sanitizeDecimalInput(e.target.value);
                          const withoutTax = Number(val) || 0;
                          const tax = Number(formData.TaxAmount) || 0;
                          const total = withoutTax + tax;
                          setFormData(prev => ({ 
                            ...prev, 
                            AmountWithoutTax: val, 
                            Total: total > 0 ? total : '',
                            Remaining: (total > 0 ? total : 0) - (Number(prev.Paid) || 0),
                          }));
                        }}
                        placeholder="0.00"
                        className={`w-full p-2.5 pl-12 border ${
                          errors.AmountWithoutTax ? 'border-red-400 bg-red-50' : 'border-gray-300 bg-white'
                        } rounded-md text-left text-sm text-gray-800 focus:border-teal-500 focus:ring-1 focus:ring-teal-500 transition-colors`}
                        style={{direction: 'ltr'}}
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 text-xs font-semibold">SAR</span>
                    </div>
                    {errors.AmountWithoutTax && <p className="text-red-500 text-xs mt-1 font-medium">{errors.AmountWithoutTax}</p>}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <label className="text-xs sm:text-sm font-medium text-gray-700 sm:w-2/5">قيمة الضريبة المضافة (VAT)</label>
                  <div className="sm:w-3/5">
                    <div className="relative">
                      <input
                        type="text"
                        inputMode="decimal"
                        name="TaxAmount"
                        value={formData.TaxAmount || ''}
                        onChange={(e) => {
                          const val = sanitizeDecimalInput(e.target.value);
                          const withoutTax = Number(formData.AmountWithoutTax) || 0;
                          const tax = Number(val) || 0;
                          const total = withoutTax + tax;
                          setFormData(prev => ({ 
                            ...prev, 
                            TaxAmount: val, 
                            Total: total > 0 ? total : '',
                            Remaining: (total > 0 ? total : 0) - (Number(prev.Paid) || 0),
                          }));
                        }}
                        placeholder="0.00"
                        className={`w-full p-2.5 pl-12 border ${
                          errors.TaxAmount ? 'border-red-400 bg-red-50' : 'border-gray-300 bg-white'
                        } rounded-md text-left text-sm text-gray-800 focus:border-teal-500 focus:ring-1 focus:ring-teal-500 transition-colors`}
                        style={{direction: 'ltr'}}
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 text-xs font-semibold">SAR</span>
                    </div>
                    {errors.TaxAmount && <p className="text-red-500 text-xs mt-1 font-medium">{errors.TaxAmount}</p>}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-gray-200">
                  <label className="text-xs sm:text-sm font-bold text-teal-900 sm:w-2/5">المبلغ كامل (شامل الضريبة)</label>
                  <div className="sm:w-3/5">
                    <div className="relative">
                      <input
                        type="text"
                        inputMode="decimal"
                        name="Total"
                        value={formData.Total}
                        onChange={handleFormChange}
                        placeholder="0.00"
                        className={`w-full p-2.5 pl-12 border ${
                          errors.Total ? 'border-red-400 bg-red-50' : 'border-teal-400 bg-teal-50/50'
                        } rounded-md text-left text-sm font-bold text-teal-900 focus:border-teal-600 focus:ring-1 focus:ring-teal-600 transition-colors`}
                        style={{direction: 'ltr'}}
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-teal-800 text-xs font-bold">SAR</span>
                    </div>
                    {errors.Total && <p className="text-red-500 text-xs mt-1 font-medium">{errors.Total}</p>}
                  </div>
                </div>

                <div className="pt-3 mt-1 border-t border-gray-200 flex flex-col gap-3">
                  <p className="text-[11px] font-semibold text-gray-400">السداد والمتبقي</p>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <label className="text-xs sm:text-sm font-medium text-gray-700 sm:w-2/5">
                      {formData.PaymentMethod !== 'cash' ? 'المبلغ المدفوع (الدفعة الأولى)' : 'المبلغ المدفوع'}
                    </label>
                    <div className="sm:w-3/5">
                      <div className="relative">
                        <input
                          type="text"
                          inputMode="decimal"
                          name="Paid"
                          value={formData.Paid}
                          onChange={handleFormChange}
                          placeholder="0.00"
                          className={`w-full p-2.5 pl-12 border ${
                            errors.Paid ? 'border-red-400 bg-red-50' : 'border-gray-300 bg-white'
                          } rounded-md text-left text-sm text-gray-800 focus:border-teal-500 focus:ring-1 focus:ring-teal-500 transition-colors`}
                          style={{direction: 'ltr'}}
                        />
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 text-xs font-semibold">SAR</span>
                      </div>
                      {errors.Paid && <p className="text-red-500 text-xs mt-1 font-medium">{errors.Paid}</p>}
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <label className="text-xs sm:text-sm font-medium text-gray-500 sm:w-2/5">المبلغ المتبقي</label>
                    <div className="sm:w-3/5">
                      <div className="relative">
                        <input
                          type="text"
                          inputMode="decimal"
                          name="Remaining"
                          value={formData.Remaining}
                          readOnly
                          className="w-full p-2.5 pl-12 border border-gray-300 bg-gray-100 rounded-md text-left text-sm text-gray-600 cursor-not-allowed"
                          style={{direction: 'ltr'}}
                        />
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 text-xs font-semibold">SAR</span>
                      </div>
                    </div>
                  </div>
                </div>

                {formData.PaymentMethod !== 'cash' && (
                  <div className="pt-3 mt-1 border-t border-gray-200 flex flex-col gap-3">
                    <p className="text-[11px] font-semibold text-amber-700">الضمان ورسوم سند لأمر</p>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <label className="text-xs sm:text-sm font-medium text-gray-700 sm:w-2/5">
                        مبلغ التأمين <span className="text-red-500">*</span>
                      </label>
                      <div className="sm:w-3/5">
                        <div className="relative">
                          <input
                            type="text"
                            inputMode="decimal"
                            name="InsuranceAmount"
                            value={formData.InsuranceAmount ?? ''}
                            onChange={handleFormChange}
                            placeholder="0.00"
                            className={`w-full p-2.5 pl-12 border ${
                              errors.InsuranceAmount ? 'border-red-400 bg-red-50' : 'border-gray-300 bg-white'
                            } rounded-md text-left text-sm text-gray-800 focus:border-teal-500 focus:ring-1 focus:ring-teal-500 transition-colors`}
                            style={{direction: 'ltr'}}
                          />
                          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 text-xs font-semibold">SAR</span>
                        </div>
                        {errors.InsuranceAmount && <p className="text-red-500 text-xs mt-1 font-medium">{errors.InsuranceAmount}</p>}
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <label className="text-xs sm:text-sm font-medium text-gray-700 sm:w-2/5">قيمة سند لأمر</label>
                      <div className="sm:w-3/5">
                        <div className={`relative flex items-center bg-white border ${
                          errors.PromissoryNoteAmount ? 'border-red-400 bg-red-50' : 'border-gray-300'
                        } rounded-md h-[42px] overflow-hidden focus-within:ring-1 focus-within:ring-teal-500 focus-within:border-teal-500 transition-colors`}>
                          <div className="relative flex-1 min-w-0 h-full">
                            <input
                              type="text"
                              inputMode="decimal"
                              name="PromissoryNoteAmount"
                              value={formData.PromissoryNoteAmount ?? 100}
                              onChange={handleFormChange}
                              placeholder="100"
                              className="w-full h-full bg-transparent border-none px-3 pl-12 text-left text-sm text-gray-800 outline-none focus:ring-0"
                              style={{direction: 'ltr'}}
                            />
                            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 text-xs font-semibold pointer-events-none">SAR</span>
                          </div>
                          <div className="flex items-stretch h-full border-r border-gray-300 shrink-0 bg-gray-50/80">
                            {[
                              { val: 100, label: '100 ريال' },
                              { val: 0, label: '0 ريال' },
                            ].map((opt, idx) => {
                              const isActive =
                                formData.PromissoryNoteAmount !== '' &&
                                formData.PromissoryNoteAmount !== undefined &&
                                Number(formData.PromissoryNoteAmount) === opt.val;
                              return (
                                <button
                                  key={opt.val}
                                  type="button"
                                  onClick={() => {
                                    setFormData((prev) => ({ ...prev, PromissoryNoteAmount: opt.val }));
                                    if (errors.PromissoryNoteAmount) {
                                      setErrors((prev) => {
                                        const next = { ...prev };
                                        delete next.PromissoryNoteAmount;
                                        return next;
                                      });
                                    }
                                  }}
                                  className={`h-full px-3 shrink-0 flex items-center justify-center text-center text-xs font-bold transition-all cursor-pointer select-none whitespace-nowrap ${
                                    idx > 0 ? 'border-r border-gray-300' : ''
                                  } ${
                                    isActive
                                      ? 'bg-teal-700 text-white font-extrabold shadow-inner'
                                      : 'text-teal-800 hover:bg-teal-100/80 hover:text-teal-900'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                        {errors.PromissoryNoteAmount && <p className="text-red-500 text-xs mt-1 font-medium">{errors.PromissoryNoteAmount}</p>}
                      </div>
                    </div>
                  </div>
                )}

              </div>
            </div>
            
          </div>
        </div>
      </div>
        <div className="flex gap-6 flex-col sm:flex-row">
          <button 
            type="submit" 
            disabled={isSubmitting}
            className={`px-4 py-2 rounded w-full sm:w-40 transition duration-200 flex items-center justify-center gap-2 ${
              isSubmitting 
                ? 'bg-gray-400 cursor-not-allowed' 
                : 'bg-teal-900 text-white hover:bg-teal-800'
            }`}
          >
            {isSubmitting && (
              <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
            )}
            {isSubmitting ? 'جاري الحفظ...' : 'حفظ'}
          </button>
          <button 
            type="button" 
            onClick={onCancel} 
            disabled={isSubmitting}
            className={`px-4 py-2 rounded w-full sm:w-40 transition duration-200 ${
              isSubmitting 
                ? 'bg-gray-200 text-gray-400 cursor-not-allowed' 
                : 'bg-gray-100 text-gray-800 border-2 border-teal-800 hover:bg-gray-200'
            }`}
          >
            إلغاء
          </button>
        </div>
      </form>
      {(showSuccessModal || showErrorModal) && (
        <div className="fixed inset-0 bg-black bg-opacity-50 z-[1000] flex items-center justify-center">
          <div className="bg-white p-6 rounded-lg shadow-lg w-80 text-center relative">
            <button
              className="absolute top-2 right-2 text-gray-600 hover:text-gray-800"
              onClick={closeModal}
            >
              <X className="w-5 h-5" />
            </button>
            <p className={showSuccessModal ? "text-teal-900" : "text-red-600"}>{modalMessage}</p>
            <button
              className="bg-teal-900 text-white px-4 py-2 rounded mt-4 hover:bg-teal-800 transition duration-200"
              onClick={closeModal}
            >
              موافق
            </button>
          </div>
        </div>
      )}
      <GenderQuotaConfirmModal
        open={showGenderQuotaModal}
        message={genderQuotaMessage}
        isSubmitting={genderQuotaResolving}
        onConfirm={handleGenderQuotaConfirm}
        onCancel={closeGenderQuotaModal}
      />

      {/* Inline Add Visa Modal */}
      {formData.clientID && (
        <VisaModal
          isHidden={isVisaModalHidden}
          setIsHidden={setIsVisaModalHidden}
          visaInfo={newVisaInfo}
          setVisaInfo={setNewVisaInfo}
          fetchVisas={() => {
            fetchAvailableVisas(
              formData.clientID,
              formData.Nationalitycopy || undefined,
              formData.HomemaidId ? selectedWorkerIsMale : undefined,
              true
            );
          }}
          setNotification={(notif) => {
            setVisaNotification(notif);
            if (notif) {
              setTimeout(() => setVisaNotification(null), 4000);
            }
          }}
          clientId={String(formData.clientID)}
          nationalities={visaNationalities}
          professions={visaProfessions}
        />
      )}

      {visaNotification && (
        <div
          className={`fixed bottom-6 left-6 z-[1100] px-4 py-3 rounded-xl shadow-lg border text-sm font-bold ${
            visaNotification.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {visaNotification.message}
        </div>
      )}

      {/* Unfit Homemaid Confirmation Modal */}
      {showUnfitModal && unfitHomemaid && (
        <div className="fixed inset-0 bg-black bg-opacity-50 z-[1000] flex items-center justify-center p-4">
          <div className="bg-white p-6 rounded-lg shadow-xl w-full max-w-md text-center relative" style={{ direction: 'rtl' }}>
            <button
              className="absolute top-3 left-3 text-gray-500 hover:text-gray-700 p-1 rounded-full hover:bg-gray-100 transition-colors"
              onClick={() => { setShowUnfitModal(false); setUnfitHomemaid(null); }}
            >
              <X className="w-5 h-5" />
            </button>
            <div className="flex flex-col items-center gap-4 mb-6">
              <div className="w-16 h-16 rounded-full flex items-center justify-center" style={{ backgroundColor: '#FEF3C7' }}>
                <svg className="w-10 h-10" style={{ color: '#F59E0B' }} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4.5c-.77-.833-2.694-.833-3.464 0L3.34 16.5c-.77.833.192 2.5 1.732 2.5z" />
                </svg>
              </div>
              <p className="text-gray-800 text-lg font-semibold">هذه العاملة فشلت في الفحص الطبي. هل تود المتابعة واختيارها؟</p>
            </div>
            <div className="flex gap-3 justify-center">
              <button
                className="flex-1 bg-teal-600 text-white px-4 py-2.5 rounded-lg font-medium hover:bg-teal-700 transition-colors"
                onClick={() => confirmHomemaidSelection(unfitHomemaid)}
              >
                حسناً
              </button>
              <button
                className="flex-1 border-2 border-gray-300 text-gray-700 px-4 py-2.5 rounded-lg font-medium hover:bg-gray-100 transition-colors"
                onClick={() => { setShowUnfitModal(false); setUnfitHomemaid(null); }}
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}