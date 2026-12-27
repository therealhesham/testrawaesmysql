import Layout from "example/containers/Layout";
import { useRouter } from "next/router";
import { useEffect, useState, useRef } from "react";
import type { ChangeEvent } from "react";
import { FaFilePdf, FaPrint, FaSave, FaUser, FaGraduationCap, FaBriefcase, FaTools, FaDollarSign, FaFileAlt, FaMagic, FaArrowRight, FaCog, FaCheck, FaEdit, FaTimes, FaExchangeAlt, FaCrop, FaUndo } from "react-icons/fa";
import AlertModal from "components/AlertModal";
import Head from "next/head";
import { ScissorOutlined } from "@ant-design/icons";
import { downloadWorkerCvPdf, printWorkerCvPdf, formatCleanSalary } from "lib/workerCvPdf";
import { getCountryFlagUrl } from "lib/flagHelper";

function HomeMaidInfo() {
  const router = useRouter();
  const { id, autoPrint } = router.query;
  const autoPrintedRef = useRef(false);

  // --- دوال مساعدة للتاريخ ---
  
  // تنسيق للعرض في الجدول (DD/MM/YYYY)
  const getDate = (date: any) => {
    if (!date) return "غير متوفر";
    const currentDate = new Date(date);
    return `${currentDate.getDate()}/${currentDate.getMonth() + 1}/${currentDate.getFullYear()}`;
  };

  // تنسيق لمدخلات HTML (YYYY-MM-DD) ليظهر التاريخ داخل الحقل
  const formatToInputDate = (date: any) => {
    if (!date) return "";
    const d = new Date(date);
    if (isNaN(d.getTime())) return "";
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  // --- حالة البيانات (State) ---
  const [professions, setProfessions] = useState<Array<{ id: number; name: string }>>([]);
  const [worker360, setWorker360] = useState<any>(null);
  const [profileTab, setProfileTab] = useState<'details' | 'orders' | 'housing' | 'logs'>('details');
  const [downloadingProfileCv, setDownloadingProfileCv] = useState(false);
  const [profileCvMenuOpen, setProfileCvMenuOpen] = useState(false);

  // Sticky Notes (mirrors track_order/[id].tsx: max 2 notes, 180 chars)
  const MAX_STICKY_NOTES = 2;
  const MAX_STICKY_NOTE_LENGTH = 180;
  const [stickyNotes, setStickyNotes] = useState<Array<{ id: string; text: string; user: string; createdAt: string }>>([]);
  const [showStickyNoteModal, setShowStickyNoteModal] = useState(false);
  const [stickyNoteText, setStickyNoteText] = useState('');
  const [savingStickyNote, setSavingStickyNote] = useState(false);

  const parseStickyNotesFromRaw = (raw?: string | null) => {
    if (!raw || !String(raw).trim()) return [];
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((n: any) => n && typeof n.text === 'string');
      }
      return [{ id: 'legacy_1', text: String(raw).trim(), user: 'النظام', createdAt: '' }];
    } catch {
      return [{ id: 'legacy_1', text: String(raw).trim(), user: 'النظام', createdAt: '' }];
    }
  };

  const handleAddStickyNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = stickyNoteText.trim();
    if (!trimmed || !id) return;
    if (stickyNotes.length >= MAX_STICKY_NOTES) return;
    if (trimmed.length > MAX_STICKY_NOTE_LENGTH) return;
    setSavingStickyNote(true);
    try {
      const res = await fetch(`/api/hommeaidfind?id=${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ section: 'stickyNote', action: 'add', text: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر حفظ الملاحظة');
      setStickyNotes(Array.isArray(data.stickyNotes) ? data.stickyNotes : []);
      setStickyNoteText('');
      setShowStickyNoteModal(false);
      fetchPersonalInfo();
    } catch (err: any) {
      setAlertModal({
        isOpen: true,
        type: 'error',
        title: 'خطأ',
        message: err?.message || 'تعذر إضافة الملاحظة اللاصقة',
      });
    } finally {
      setSavingStickyNote(false);
    }
  };

  const handleDeleteStickyNote = async (noteId: string) => {
    if (!id) return;
    try {
      const res = await fetch(`/api/hommeaidfind?id=${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ section: 'stickyNote', action: 'delete', noteId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر حذف الملاحظة');
      setStickyNotes(Array.isArray(data.stickyNotes) ? data.stickyNotes : []);
      fetchPersonalInfo();
    } catch (err: any) {
      setAlertModal({
        isOpen: true,
        type: 'error',
        title: 'خطأ',
        message: err?.message || 'تعذر حذف الملاحظة اللاصقة',
      });
    }
  };
  const [formData, setFormData] = useState({
    Name: "",
    gender: "",
    Religion: "",
    professionId: "",
    Nationalitycopy: "",
    maritalstatus: "",

    // ✅ الصور
    Picture: "",
    FullPicture: "",
    
    // الحقول الجديدة
    childrenCount: "", 
    weight: "",
    height: "",
    passportStartDate: "",
    passportEndDate: "",

    dateofbirth: "",
    Passportnumber: "",
    phone: "",
    Education: "",
    ArabicLanguageLeveL: "",
    EnglishLanguageLevel: "",
    Experience: "",
    ExperienceYears: "",
    
    // المهارات (تم حذف laundryLevel)
    washingLevel: "",
    ironingLevel: "",
    cleaningLevel: "",
    cookingLevel: "",
    sewingLevel: "",
    childcareLevel: "", // العناية بالأطفال
    babySitterLevel: "", // العناية بالرضع
    elderlycareLevel: "",
    // laundryLevel: "", // ❌ تم الحذف

    officeName: "",
    salary: "",
    contractType: "recruitment" as "recruitment" | "rental",
    notes: "",
    logs: [] as any[],
    inHouse: [] as any[],
    bookingstatus: "",
    externaldeparatureDate: "",
    updatedAt: "",
  });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasExistingOrder, setHasExistingOrder] = useState(false);
  const [showBookingModal, setShowBookingModal] = useState(false);
  const [showSettingsMenu, setShowSettingsMenu] = useState(false);
  const [showConvertModal, setShowConvertModal] = useState(false);
  const [isConverting, setIsConverting] = useState(false);
  const [clients, setClients] = useState<any[]>([]);
  const [selectedClient, setSelectedClient] = useState("");
  const [isEditing, setIsEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [isApproved, setIsApproved] = useState<boolean>(false);
  const [errors, setErrors] = useState<{ [key: string]: string }>({});
  
  // حالة الـ modal للتنبيهات
  const [alertModal, setAlertModal] = useState({
    isOpen: false,
    type: 'info' as 'success' | 'error' | 'warning' | 'info',
    title: '',
    message: ''
  });

  // قوائم البيانات الخارجية
  const [nationalities, setNationalities] = useState<Array<{ id: number; Country: string }>>([]);
  const [allOffices, setAllOffices] = useState<Array<{ id: number; office: string; Country?: string }>>([]);
  const [filteredOffices, setFilteredOffices] = useState<Array<{ id: number; office: string; Country?: string }>>([]);
  
  // حالة الملفات
  const [fileNames, setFileNames] = useState<{ [key: string]: string }>({
    travelTicket: '',
    passportcopy: '',
  });

  const fileInputRefs = {
    travelTicket: useRef<HTMLInputElement>(null),
    passportcopy: useRef<HTMLInputElement>(null),
  };

  // ✅ صور العاملة (رفع/تعديل)
  const [imageUploading, setImageUploading] = useState<{ Picture: boolean; FullPicture: boolean }>({
    Picture: false,
    FullPicture: false,
  });
  const [imageErrors, setImageErrors] = useState<{ Picture: string; FullPicture: string }>({
    Picture: "",
    FullPicture: "",
  });
  const [imageFileNames, setImageFileNames] = useState<{ Picture: string; FullPicture: string }>({
    Picture: "",
    FullPicture: "",
  });
  const imageInputRefs = {
    Picture: useRef<HTMLInputElement>(null),
    FullPicture: useRef<HTMLInputElement>(null),
  };

  // Crop interface state - simplified version
  const [cropModal, setCropModal] = useState<{
    isOpen: boolean;
    imageSrc: string;
    fieldId: "Picture" | "FullPicture" | null;
    uploadType: "profile" | "full" | null;
    file: File | null;
  }>({
    isOpen: false,
    imageSrc: "",
    fieldId: null,
    uploadType: null,
    file: null,
  });

  // Simple crop state - just store percentage values
  const [cropBox, setCropBox] = useState({ x: 15, y: 15, size: 70 }); // percentage based
  const [naturalSize, setNaturalSize] = useState({ width: 0, height: 0 });
  const cropCanvasRef = useRef<HTMLCanvasElement>(null);
  const previewImageRef = useRef<HTMLImageElement>(null);

  // --- القوائم الثابتة الموحدة ---
  const skillLevels = [
    "Expert - ممتاز",
    "Advanced - جيد جداً",
    "Intermediate - جيد",
    "Beginner - مبتدأ",
    "Non - لا تجيد"
  ];

  const educationOptions = [
    "Diploma - دبلوم",
    "High school - ثانوي",
    "Illiterate - غير متعلم",
    "Literate - القراءة والكتابة",
    "Primary school - ابتدائي",
    "University level - جامعي"
  ];

  const experienceOptions = [
    "Novice | مدربة بدون خبرة",
    "Intermediate | مدربة بخبرة متوسطة",
    "Well-experienced | خبرة جيدة",
    "Expert | خبرة ممتازة"
  ];

  const maritalStatusOptions = [
    "Single - عازبة",
    "Married - متزوجة",
    "Divorced - مطلقة",
    "Widowed - أرملة"
  ];

  const religionOptions = [
    "Islam - الإسلام",
    "Non-Muslim - غير مسلم"
  ];

  // --- دوال المعالجة (Handlers) ---
  const extractImageUrl = (value: any): string => {
    if (!value) return "";
    if (typeof value === "string") return value;
    if (Array.isArray(value)) {
      const first = value?.[0];
      if (typeof first === "string") return first;
      if (first && typeof first === "object" && typeof first.url === "string") return first.url;
      return "";
    }
    if (typeof value === "object" && typeof value.url === "string") return value.url;
    return "";
  };

  const normalizeToWesternDigits = (value: string) => {
    if (!value) return "";
    // Arabic-Indic digits (٠-٩) + Eastern Arabic/Persian digits (۰-۹)
    const arabicIndic = "٠١٢٣٤٥٦٧٨٩";
    const easternArabic = "۰۱۲۳۴۵۶۷۸۹";
    return value
      .replace(/[٠-٩]/g, (d) => String(arabicIndic.indexOf(d)))
      .replace(/[۰-۹]/g, (d) => String(easternArabic.indexOf(d)));
  };

  const handleChange = (e: any) => {
    const { name, value } = e.target;

    // Salary: numbers only (prevent any text)
    if (name === "salary") {
      const normalized = normalizeToWesternDigits(String(value));
      const digitsOnly = normalized.replace(/[^\d]/g, "");
      setFormData((prev) => ({ ...prev, salary: digitsOnly }));
      setErrors((prev) => ({ ...prev, [name]: '' }));
      return;
    }

    // Name: filter to only allow letters (English and Arabic) and spaces
    if (name === "Name") {
      const filteredValue = value.replace(/[^a-zA-Z\u0600-\u06FF\s]/g, '');
      setFormData((prev) => ({ ...prev, [name]: filteredValue }));
      setErrors((prev) => ({ ...prev, [name]: '' }));
      return;
    }

    // إذا تم تغيير الجنسية، قم بتصفية المكاتب وإعادة تعيين المكتب المختار إذا لزم الأمر
    if (name === "Nationalitycopy") {
      const filtered = allOffices.filter(office => {
        if (!value) return true; // إذا لم يتم اختيار جنسية، اعرض كل المكاتب
        const officeCountry = office.Country?.toLowerCase().trim() || '';
        const selectedNationality = value.toLowerCase().trim();
        return officeCountry === selectedNationality;
      });
      setFilteredOffices(filtered);
      
      // إذا كان المكتب المختار حالياً لا ينتمي للجنسية الجديدة، قم بإعادة تعيينه
      const currentOffice = allOffices.find(off => off.office === formData.officeName);
      if (value && currentOffice) {
        const officeCountry = currentOffice.Country?.toLowerCase().trim() || '';
        const selectedNationality = value.toLowerCase().trim();
        if (officeCountry !== selectedNationality) {
          setFormData((prev) => ({ ...prev, [name]: value, officeName: '' }));
        } else {
          setFormData((prev) => ({ ...prev, [name]: value }));
        }
      } else {
        setFormData((prev) => ({ ...prev, [name]: value }));
      }
      setErrors((prev) => ({ ...prev, [name]: '' }));
      return;
    }

    setFormData({ ...formData, [name]: value });
    setErrors((prev) => ({ ...prev, [name]: '' }));
  };

  const handleChangeDate = (e: any) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleExperienceChange = (e: any) => {
    const selectedExperience = e.target.value;
    let autoYears = "";

    switch (selectedExperience) {
      case "Novice | مدربة بدون خبرة":
        autoYears = "مدربة-Training";
        break;
      case "Intermediate | مدربة بخبرة متوسطة":
        autoYears = "1-2 Years - سنوات";
        break;
      case "Well-experienced | خبرة جيدة":
        autoYears = "3-4 Years - سنوات";
        break;
      case "Expert | خبرة ممتازة":
        autoYears = "5 and More - وأكثر";
        break;
      default:
        autoYears = formData.ExperienceYears || "";
    }

    setFormData((prev) => ({
      ...prev,
      Experience: selectedExperience,
      ExperienceYears: autoYears,
    }));
    setErrors((prev) => ({ ...prev, Experience: '', ExperienceYears: '' }));
  };

  const handleExportPDF = () => {
    router.push(`/admin/homemaidinfo?id=${id}`);
  };

  const handlePrint = () => {
    window.print();
  };

  // دالة التحقق من صحة البيانات (مستعارة من newhomemaids)
  const validateForm = () => {
    const newErrors: { [key: string]: string } = {};
    const today = new Date();

    // الحقول المطلوبة
    const requiredFields: Array<{ name: keyof typeof formData; label: string }> = [
      { name: 'Name', label: 'الاسم' },
      { name: 'Religion', label: 'الديانة' },
      { name: 'Nationalitycopy', label: 'الجنسية' },
      { name: 'maritalstatus', label: 'الحالة الاجتماعية' },
      { name: 'dateofbirth', label: 'تاريخ الميلاد' },
      { name: 'Passportnumber', label: 'رقم جواز السفر' },
      { name: 'Passportnumber', label: 'رقم جواز السفر' },
      { name: 'weight', label: 'الوزن' },
      { name: 'height', label: 'الطول' },
      { name: 'passportStartDate', label: 'بداية الجواز' },
      { name: 'passportEndDate', label: 'نهاية الجواز' },
      { name: 'Education', label: 'مستوى التعليم' },
      { name: 'officeName', label: 'اسم المكتب' },
      { name: 'salary', label: 'الراتب' },
      { name: 'cookingLevel', label: 'الطبخ' },
      { name: 'washingLevel', label: 'الغسيل' },
      { name: 'ironingLevel', label: 'الكوي' },
      { name: 'cleaningLevel', label: 'التنظيف' },
      { name: 'sewingLevel', label: 'الخياطة' },
      { name: 'childcareLevel', label: 'العناية بالأطفال' },
      { name: 'elderlycareLevel', label: 'رعاية كبار السن' },
      { name: 'babySitterLevel', label: 'العناية بالرضع' },
    ];

    requiredFields.forEach((field) => {
      if (!formData[field.name] || String(formData[field.name]).trim() === '') {
        newErrors[field.name] = `${field.label} مطلوب`;
      }
    });

    // التحقق من الاسم
    if (formData.Name && !/^[a-zA-Z\s\u0600-\u06FF]{2,}$/.test(formData.Name)) {
      newErrors.Name = 'الاسم يجب أن يحتوي على حروف فقط وأكثر من حرفين';
    }

    // التحقق من الجنسية
    if (formData.Nationalitycopy && !/^[a-zA-Z\s\u0600-\u06FF-]+$/.test(formData.Nationalitycopy)) {
      newErrors.Nationalitycopy = 'الجنسية يجب أن تحتوي على حروف فقط';
    }

    // التحقق من جواز السفر
    if (formData.Passportnumber) {
      if (!/^[a-zA-Z0-9]{6,20}$/.test(formData.Passportnumber)) {
        newErrors.Passportnumber = 'رقم جواز السفر يجب أن يكون بين 6-20 حرفًا ورقمًا';
      } else if (!/[a-zA-Z]/.test(formData.Passportnumber)) {
        newErrors.Passportnumber = 'رقم جواز السفر يجب أن يحتوي على حرف واحد على الأقل';
      }
    }

    // التحقق من رقم الجوال
    if (formData.phone) {
      const cleanedPhone = formData.phone.replace(/\s/g, '');
      if (!/^\+\d{7,15}$/.test(cleanedPhone)) {
        newErrors.phone = 'رقم الجوال غير صحيح. يجب أن يحتوي على رمز الدولة والرقم';
      }
    }

    // التحقق من تاريخ الميلاد (العمر)
    if (formData.dateofbirth) {
      const ageDate = new Date(formData.dateofbirth);
      if (!isNaN(ageDate.getTime())) {
        let age = today.getFullYear() - ageDate.getFullYear();
        const monthDiff = today.getMonth() - ageDate.getMonth();
        if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < ageDate.getDate())) {
          age--;
        }
        if (age < 16 || age > 100) {
          newErrors.dateofbirth = 'العمر يجب أن يكون بين 16 و100 سنة';
        }
      }
    }

    // التحقق من تواريخ الجواز
    if (formData.passportStartDate && formData.passportEndDate) {
      const startDate = new Date(formData.passportStartDate);
      const endDate = new Date(formData.passportEndDate);
      if (!isNaN(startDate.getTime()) && !isNaN(endDate.getTime())) {
        if (startDate >= endDate) {
          newErrors.passportEndDate = 'تاريخ نهاية الجواز يجب أن يكون بعد تاريخ البداية';
        }
        if (endDate < today) {
          newErrors.passportEndDate = 'جواز السفر منتهي الصلاحية';
        }
      }
    }

    // التحقق من الراتب
    if (formData.salary) {
      const sanitizedSalary = normalizeToWesternDigits(String(formData.salary)).replace(/[^\d]/g, "");
      if (isNaN(Number(sanitizedSalary)) || Number(sanitizedSalary) <= 0) {
        newErrors.salary = 'الراتب يجب أن يكون رقمًا إيجابيًا';
      }
    }

    // التحقق من الوزن
    if (formData.weight && (isNaN(Number(formData.weight)) || Number(formData.weight) <= 0)) {
      newErrors.weight = 'الوزن يجب أن يكون رقمًا صحيحًا';
    }

    // التحقق من الطول
    if (formData.height && (isNaN(Number(formData.height)) || Number(formData.height) <= 0)) {
      newErrors.height = 'الطول يجب أن يكون رقمًا صحيحًا';
    }

    // التحقق من عدد الأطفال
    if (formData.childrenCount && isNaN(Number(formData.childrenCount))) {
      newErrors.childrenCount = 'عدد الأطفال يجب أن يكون رقمًا';
    }

    // التحقق من أن صورة الوجه مطلوبة
    if (!formData.Picture || formData.Picture.trim() === '') {
      newErrors.Picture = 'صورة الوجه إجبارية';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSave = async () => {
    // التحقق من صحة البيانات قبل الحفظ
    if (!validateForm()) {
      setAlertModal({
        isOpen: true,
        type: 'warning',
        title: 'تحذير',
        message: 'يرجى تصحيح الأخطاء في النموذج قبل الحفظ'
      });
      return;
    }

    setSaving(true);
    try {
      // Ensure salary is numeric-only before saving (extra guard)
      const sanitizedSalary = normalizeToWesternDigits(String(formData.salary || "")).replace(/[^\d]/g, "");

      const dataToSend = {
        ...formData,
        salary: sanitizedSalary,
        childrenCount: formData.childrenCount ? Number(formData.childrenCount) : null,
        height: formData.height ? Number(formData.height) : null,
        weight: formData.weight ? Number(formData.weight) : null,
        // الصور: نرسل null لو فاضية علشان نقدر نمسحها
        Picture: formData.Picture ? formData.Picture : null,
        FullPicture: formData.FullPicture ? formData.FullPicture : null,
      };
      
      const response = await fetch(`/api/hommeaidfind?id=${id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(dataToSend),
      });
      
      if (!response.ok) throw new Error('فشل في حفظ البيانات');
      
      // إعادة جلب البيانات لتحديث الـ logs
      await fetchPersonalInfo();
      
      setIsEditing(false);
      setErrors({});
      setAlertModal({
        isOpen: true,
        type: 'success',
        title: 'نجح',
        message: 'تم حفظ البيانات بنجاح'
      });
    } catch (error) {
      console.error('Error saving data:', error);
      setAlertModal({
        isOpen: true,
        type: 'error',
        title: 'خطأ',
        message: 'حدث خطأ أثناء حفظ البيانات'
      });
    } finally {
      setSaving(false);
    }
  };

  // --- دوال جلب البيانات ---

  const fetchClients = async () => {
    try {
      const response = await fetch('/api/clients');
      if (response.ok) {
        const data = await response.json();
        setClients(data?.data);
      }
    } catch (error) {
      console.error('Error fetching clients:', error);
    }
  };

  const checkExistingOrder = async () => {
    try {
      const response = await fetch(`/api/check-existing-order?workerId=${id}`);
      if (response.ok) {
        const data = await response.json();
        setHasExistingOrder(data.hasOrder);
      }
    } catch (error) {
      console.error('Error checking existing order:', error);
    }
  };

  const fetchofficesnames = async () => {
    try {
      const response = await fetch('/api/offices');
      if (response.ok) {
        const data = await response.json();
        setAllOffices(data.items);
        setFilteredOffices(data.items); // في البداية، اعرض كل المكاتب
      }
    } catch (error) {
      console.error('Error fetching offices:', error);
    }
  };

  const fetchNationalities = async () => {
    try {
      const res = await fetch('/api/nationalities');
      if (res.ok) {
        const data = await res.json();
        if (data && Array.isArray(data.nationalities)) {
          setNationalities(data.nationalities);
        }
      }
    } catch (e) {
      console.error('Error fetching nationalities:', e);
    }
  };

  const fetchProfessions = async () => {
    try {
      const res = await fetch('/api/professions');
      if (res.ok) {
        const data = await res.json();
        setProfessions(data);
      }
    } catch (error) {
      console.error('Error fetching professions:', error);
    }
  };

  const handleFileChange = async (e: any, fileId: any) => {};
  const handleButtonClick = (fileId: any) => {};

  const allowedHomemaidImageTypes = ['image/jpeg', 'image/png', 'image/jpg', 'image/webp'];
  const MAX_IMAGE_SIZE_BYTES = 2 * 1024 * 1024; // 2 MB

  const compressImageIfNeeded = (file: File, maxBytes: number): Promise<File> => {
    if (file.size <= maxBytes) return Promise.resolve(file);
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(url);
        const canvas = document.createElement("canvas");
        let { width, height } = img;
        const maxDim = 2048;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("No canvas context"));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const mime = "image/jpeg";
        let quality = 0.85;
        const tryBlob = () => {
          canvas.toBlob(
            (blob) => {
              if (!blob) {
                reject(new Error("toBlob failed"));
                return;
              }
              if (blob.size <= maxBytes || quality <= 0.2) {
                const name = file.name.replace(/\.[^.]+$/, ".jpg");
                resolve(new File([blob], name, { type: mime }));
                return;
              }
              quality -= 0.15;
              tryBlob();
            },
            mime,
            quality
          );
        };
        tryBlob();
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("Failed to load image"));
      };
      img.src = url;
    });
  };

  const handleHomemaidImageChange = async (
    e: ChangeEvent<HTMLInputElement>,
    fieldId: "Picture" | "FullPicture",
    type: "profile" | "full"
  ) => {
    const files = e.target.files;
    if (!files || files.length === 0) {
      setImageErrors((prev) => ({ ...prev, [fieldId]: "لم يتم اختيار صورة" }));
      setImageFileNames((prev) => ({ ...prev, [fieldId]: "" }));
      setErrors((prev) => ({ ...prev, [fieldId]: "" }));
      return;
    }

    const file = files[0];
    if (!allowedHomemaidImageTypes.includes(file.type)) {
      setImageErrors((prev) => ({ ...prev, [fieldId]: "نوع الصورة غير مدعوم (JPEG, PNG, JPG, WEBP فقط)" }));
      setImageFileNames((prev) => ({ ...prev, [fieldId]: "" }));
      setErrors((prev) => ({ ...prev, [fieldId]: "" }));
      return;
    }

    // Open crop modal instead of uploading directly
    const previewUrl = URL.createObjectURL(file);
    setCropModal({
      isOpen: true,
      imageSrc: previewUrl,
      fieldId: fieldId,
      uploadType: type,
      file: file,
    });
    setImageFileNames((prev) => ({ ...prev, [fieldId]: file.name }));
    // Reset crop box to defaults
    setCropBox({ x: 15, y: 15, size: 70 });

    // Reset input
    const ref = imageInputRefs[fieldId];
    if (ref?.current) ref.current.value = "";
  };

  // Simple image load handler
  const handlePreviewImageLoad = () => {
    const img = previewImageRef.current;
    if (img) {
      setNaturalSize({ width: img.naturalWidth, height: img.naturalHeight });
    }
  };

  // Crop and upload image using canvas - SIMPLE VERSION
  const handleCropAndUpload = async () => {
    if (!previewImageRef.current || !cropModal.fieldId || !cropModal.uploadType) return;

    try {
      setImageUploading((prev) => ({ ...prev, [cropModal.fieldId!]: true }));
      setImageErrors((prev) => ({ ...prev, [cropModal.fieldId!]: "" }));
      setErrors((prev) => ({ ...prev, [cropModal.fieldId!]: "" }));

      const img = previewImageRef.current;
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      
      if (!ctx) throw new Error("فشل في إنشاء canvas");

      // Calculate crop coordinates from percentage values
      const cropX = (cropBox.x / 100) * naturalSize.width;
      const cropY = (cropBox.y / 100) * naturalSize.height;
      const cropW = (cropBox.size / 100) * naturalSize.width;
      const cropH = (cropBox.size / 100) * naturalSize.height;
      
      canvas.width = cropW;
      canvas.height = cropH;
      
      ctx.drawImage(img, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);

      // Convert canvas to blob
      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob(resolve, 'image/jpeg', 0.9);
      });
      
      if (!blob) throw new Error("فشل في تحويل الصورة");

      // Compress if needed
      let fileToUpload = new File([blob], `cropped-${Date.now()}.jpg`, { type: 'image/jpeg' });
      try {
        fileToUpload = await compressImageIfNeeded(fileToUpload, MAX_IMAGE_SIZE_BYTES);
      } catch (compressErr) {
        console.warn("Compression failed, using original:", compressErr);
      }

      // Get upload URL
      const res = await fetch(`/api/upload-homemaid-image?type=${cropModal.uploadType}`);
      if (!res.ok) throw new Error("فشل في الحصول على رابط الرفع");
      const { url, filePath } = await res.json();

      // Upload cropped image
      const uploadRes = await fetch(url, {
        method: "PUT",
        body: fileToUpload,
        headers: {
          "Content-Type": fileToUpload.type,
          "x-amz-acl": "public-read",
        },
      });

      if (!uploadRes.ok) throw new Error("فشل في رفع الصورة");

      // Update form data
      URL.revokeObjectURL(cropModal.imageSrc);
      setFormData((prev) => ({ ...prev, [cropModal.fieldId!]: filePath }));
      setImageErrors((prev) => ({ ...prev, [cropModal.fieldId!]: "" }));
      setErrors((prev) => ({ ...prev, [cropModal.fieldId!]: "" }));

      // Close crop modal and reset
      setCropModal({ isOpen: false, imageSrc: "", fieldId: null, uploadType: null, file: null });
      setCropBox({ x: 15, y: 15, size: 70 });
      setNaturalSize({ width: 0, height: 0 });
    } catch (err: any) {
      console.error("Error cropping and uploading image:", err);
      setImageErrors((prev) => ({ ...prev, [cropModal.fieldId!]: err?.message || "حدث خطأ أثناء قص ورفع الصورة" }));
    } finally {
      setImageUploading((prev) => ({ ...prev, [cropModal.fieldId!]: false }));
    }
  };

  const handleCloseCropModal = () => {
    URL.revokeObjectURL(cropModal.imageSrc);
    setCropModal({ isOpen: false, imageSrc: "", fieldId: null, uploadType: null, file: null });
    setCropBox({ x: 15, y: 15, size: 70 });
    setNaturalSize({ width: 0, height: 0 });
    if (cropModal.fieldId) {
      setImageFileNames((prev) => ({ ...prev, [cropModal.fieldId!]: "" }));
    }
  };

  const handleImageButtonClick = (fieldId: "Picture" | "FullPicture") => {
    const ref = imageInputRefs[fieldId];
    if (ref?.current) ref.current.click();
  };

  // --- دالة جلب بيانات العاملة ---
  const fetchPersonalInfo = async () => {
    if (!id) return;
    setLoading(true);
    try {
      const response = await fetch(`/api/hommeaidfind?id=${id}`);
      if (!response.ok) throw new Error("فشل في جلب البيانات");
      const data = await response.json();
      
      const birthInput = formatToInputDate(data.dateofbirth);
      const passportStartInput = formatToInputDate(data.passportStartDate || data.PassportStart || data.PassportStartDate);
      const passportEndInput = formatToInputDate(data.passportEndDate || data.PassportEnd || data.PassportEndDate);

      let externalDepDate = "";
      if (data.NewOrder && data.NewOrder.length > 0) {
        const sortedOrders = [...data.NewOrder].sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        for (const order of sortedOrders) {
           if (order.arrivals && order.arrivals.length > 0) {
              const arrivalWithDate = order.arrivals.find((a: any) => a.externaldeparatureDate);
              if (arrivalWithDate) {
                 externalDepDate = arrivalWithDate.externaldeparatureDate;
                 break;
              }
           }
        }
      }
      if (!externalDepDate && data.inHouse && data.inHouse.length > 0) {
        for (const h of data.inHouse) {
          if (h.deportationData?.externaldeparatureDate) {
            externalDepDate = h.deportationData.externaldeparatureDate;
            break;
          }
          if (h.deparatureHousingDate) {
            externalDepDate = h.deparatureHousingDate;
            break;
          }
        }
      }
      if (!externalDepDate && ((data.bookingstatus === 'مغادرة خارجية' || data.bookingstatus === 'مرحلة' || data.bookingstatus === 'ترحيل')) && data.updatedAt) {
        externalDepDate = data.updatedAt;
      }

      setFormData({
        Name: data.Name || "",
        gender: data.gender || "",
        Religion: data.Religion || "",
        Nationalitycopy: data.Nationalitycopy || "",
        professionId: data.professionId || "",
        maritalstatus: data.maritalstatus || "",
        childrenCount: data.childrenCount || data.ChildrenCount || data.children || "", 
        height: data.height || data.Height || "", 
        weight: data.weight || data.Weight || "",
        
        Picture: extractImageUrl(data.Picture) || "",
        FullPicture: extractImageUrl(data.FullPicture) || "",

        dateofbirth: birthInput,
        Passportnumber: data.Passportnumber || "",
        passportStartDate: passportStartInput,
        passportEndDate: passportEndInput,
        phone: data.phone || "",

        Education: data.Education || "",
        ArabicLanguageLeveL: data.ArabicLanguageLeveL || data.arabicLanguageLeveL || "",
        EnglishLanguageLevel: data.EnglishLanguageLevel || data.englishLanguageLevel || "",

        Experience: data.Experience || "",
        ExperienceYears: data.ExperienceYears || "",

        // المهارات
        washingLevel: data.washingLevel || data.WashingLevel || "",
        ironingLevel: data.ironingLevel || data.IroningLevel || "",
        cleaningLevel: data.cleaningLevel || data.CleaningLevel || "",
        cookingLevel: data.cookingLevel || data.CookingLevel || "",
        sewingLevel: data.sewingLevel || data.SewingLevel || "",
        childcareLevel: data.childcareLevel || data.ChildcareLevel || "", 
        babySitterLevel: data.babySitterLevel || data.BabySitterLevel || "", 
        elderlycareLevel: data.elderlycareLevel || data.ElderlycareLevel || "",
        // laundryLevel تم حذفه من هنا

        officeName: data.office?.office || "",
        salary: data.Salary || "",
        contractType: data.contractType || "recruitment",
        notes: data.notes || "",
        logs: data.logs || [],
        inHouse: data.inHouse || [],
        bookingstatus: data.bookingstatus || "",
        externaldeparatureDate: externalDepDate,
        updatedAt: data.updatedAt || "",
      });
      
      // تحديث حالة الاعتماد وبيانات 360° والملاحظات اللاصقة
      setIsApproved(data.isApproved || false);
      setWorker360(data);
      setStickyNotes(parseStickyNotesFromRaw(data.notes));

      if (autoPrint === '1' && !autoPrintedRef.current) {
        autoPrintedRef.current = true;
        setTimeout(() => {
          window.print();
        }, 650);
      }
    } catch (error) {
      setError("حدث خطأ أثناء جلب البيانات");
      console.error("Error fetching data:", error);
    } finally {
      setLoading(false);
    }
  };

  // --- التأثير الرئيسي (Effect) لجلب بيانات العاملة ---
  useEffect(() => {
    if (id) {
      fetchPersonalInfo();
      checkExistingOrder();
      fetchClients();
      fetchofficesnames();
      fetchNationalities();
      fetchProfessions();
    }
  }, [id]);

  // تصفية المكاتب بناءً على الجنسية المختارة
  useEffect(() => {
    if (formData.Nationalitycopy && allOffices.length > 0) {
      const filtered = allOffices.filter(office => {
        const officeCountry = office.Country?.toLowerCase().trim() || '';
        const selectedNationality = formData.Nationalitycopy.toLowerCase().trim();
        return officeCountry === selectedNationality;
      });
      setFilteredOffices(filtered);
    } else if (allOffices.length > 0 && !formData.Nationalitycopy) {
      // إذا لم يكن هناك جنسية محددة، اعرض كل المكاتب
      setFilteredOffices(allOffices);
    }
  }, [formData.Nationalitycopy, allOffices]);

  const handleApprove = async () => {
    try {
      const response = await fetch(`/api/hommeaidfind?id=${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isApproved: true }),
      });
      if (!response.ok) throw new Error(isMaleProfile ? 'فشل في اعتماد العامل' : 'فشل في اعتماد العاملة');
      setIsApproved(true);
      setAlertModal({
        isOpen: true,
        type: 'success',
        title: 'نجح',
        message: isMaleProfile ? 'تم اعتماد العامل بنجاح' : 'تم اعتماد العاملة بنجاح'
      });
      // إعادة جلب البيانات لتحديث الـ logs
      await fetchPersonalInfo();
    } catch (error) {
      console.error('Error approving worker:', error);
      setAlertModal({
        isOpen: true,
        type: 'error',
        title: 'خطأ',
        message: isMaleProfile ? 'حدث خطأ أثناء اعتماد العامل' : 'حدث خطأ أثناء اعتماد العاملة'
      });
    }
  };

  const handleUnapprove = async () => {
    try {
      const response = await fetch(`/api/hommeaidfind?id=${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isApproved: false }),
      });
      if (!response.ok) throw new Error(isMaleProfile ? 'فشل في إلغاء اعتماد العامل' : 'فشل في إلغاء اعتماد العاملة');
      setIsApproved(false);
      setAlertModal({
        isOpen: true,
        type: 'success',
        title: 'نجح',
        message: isMaleProfile ? 'تم إلغاء اعتماد العامل بنجاح' : 'تم إلغاء اعتماد العاملة بنجاح'
      });
      // إعادة جلب البيانات لتحديث الـ logs
      await fetchPersonalInfo();
    } catch (error) {
      console.error('Error unapproving worker:', error);
      setAlertModal({
        isOpen: true,
        type: 'error',
        title: 'خطأ',
        message: isMaleProfile ? 'حدث خطأ أثناء إلغاء اعتماد العامل' : 'حدث خطأ أثناء إلغاء اعتماد العاملة'
      });
    }
  };

  const handleReactivate = async () => {
    if (!window.confirm("هل أنت متأكد من رغبتك في إعادة تنشيط العاملة؟ ستصبح العاملة متاحة ومعروضة مرة أخرى.")) return;
    
    try {
      const response = await fetch('/api/reactivatehomemaid', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      if (!response.ok) throw new Error('فشل في إعادة تنشيط العاملة');
      
      setAlertModal({
        isOpen: true,
        type: 'success',
        title: 'نجح',
        message: 'تم إعادة تنشيط العاملة بنجاح'
      });
      
      await fetchPersonalInfo();
      checkExistingOrder();
    } catch (error) {
      console.error('Error reactivating worker:', error);
      setAlertModal({
        isOpen: true,
        type: 'error',
        title: 'خطأ',
        message: 'حدث خطأ أثناء إعادة التنشيط'
      });
    }
  };

  const handleBooking = async () => {
    if (!selectedClient) {
      setAlertModal({
        isOpen: true,
        type: 'warning',
        title: 'تحذير',
        message: 'يرجى اختيار عميل'
      });
      return;
    }
    try {
      const response = await fetch('/api/create-booking', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workerId: id, clientId: selectedClient }),
      });
      if (!response.ok) throw new Error('فشل في إنشاء الحجز');
      setAlertModal({
        isOpen: true,
        type: 'success',
        title: 'نجح',
        message: isMaleProfile ? 'تم حجز العامل بنجاح' : 'تم حجز العاملة بنجاح'
      });
      setShowBookingModal(false);
      setSelectedClient('');
      checkExistingOrder();
    } catch (error) {
      console.error('Error creating booking:', error);
      setAlertModal({
        isOpen: true,
        type: 'error',
        title: 'خطأ',
        message: 'حدث خطأ أثناء إنشاء الحجز'
      });
    }
  };

  // تحويل نوع التعاقد
  const handleConvertContractType = async () => {
    setIsConverting(true);
    try {
      // alert(formData.contractType);
      const newContractType = formData.contractType === "recruitment" ? "rental" : "recruitment"  ;// if(formData.contractType === "recruitment") will become rental because recruitment means recruitment and not rental means rental
      ;// if("empty") will become rental because empty means recruitment and not empty means rental
      
      const response = await fetch(`/api/hommeaidfind?id=${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contractType: newContractType }),
      });
      
      if (!response.ok) throw new Error('فشل في تحويل نوع التعاقد');
      
      setFormData(prev => ({ ...prev, contractType: newContractType }));
      setShowConvertModal(false);
      setAlertModal({
        isOpen: true,
        type: 'success',
        title: 'نجح',
        message: `تم التحويل بنجاح إلى ${newContractType === "recruitment" ? "استقدام" : "تأجير"}`
      });
      
      // إعادة جلب البيانات لتحديث الـ logs
      await fetchPersonalInfo();
    } catch (error) {
      console.error('Error converting contract type:', error);
      setAlertModal({
        isOpen: true,
        type: 'error',
        title: 'خطأ',
        message: 'حدث خطأ أثناء تحويل نوع التعاقد'
      });
    } finally {
      setIsConverting(false);
    }
  };

  // حساب العمر
  const calculateAge = (birthDate: string) => {
    if (!birthDate) return "";
    const birth = new Date(birthDate);
    const today = new Date();
    let age = today.getFullYear() - birth.getFullYear();
    const monthDiff = today.getMonth() - birth.getMonth();
    if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) {
      age--;
    }
    return age.toString();
  };

  // تحويل المستوى إلى نجوم
  const getStars = (level: string) => {
    const levelMap: { [key: string]: number } = {
      "Expert - ممتاز": 5,
      "Advanced - جيد جداً": 4,
      "Intermediate - جيد": 3,
      "Beginner - مبتدأ": 2,
      "Non - لا تجيد": 1,
    };
    const stars = levelMap[level] || 0;
    return { filled: stars, empty: 5 - stars };
  };

  return (
    <Layout>
      {/* Print Styles */}
      <Head>
        <style>{`
          /* Hide print CV on screen */
          .print-cv-container {
            display: none;
          }
          
          @media print {
            /* Hide everything except print CV */
            body * {
              visibility: hidden;
            }
            .print-cv-container {
              display: block !important;
              visibility: visible !important;
              position: absolute;
              left: 0;
              top: 0;
              width: 210mm;
              min-height: 297mm;
              margin: 0;
              padding: 0;
              background: white !important;
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
            }
            .print-cv-container * {
              visibility: visible !important;
            }
            .no-print {
              display: none !important;
            }
            @page {
              size: A4;
              margin: 0;
            }
          }
        `}</style>
      </Head>

      {/* ===== Print-Only CV Layout ===== */}
      <div className="print-cv-container" dir="rtl" style={{ fontFamily: "'Tajawal', sans-serif" }}>
        <div style={{ 
          width: '210mm', 
          minHeight: '297mm', 
          margin: '0 auto', 
          background: 'white',
          padding: '8mm 10mm'
        }}>
          {/* Header with Logo and Title */}
          <div style={{ 
            display: 'flex', 
            justifyContent: 'space-between', 
            alignItems: 'center',
            borderBottom: '3px solid #0d4f4f',
            paddingBottom: '10px',
            marginBottom: '15px'
          }}>
            <div style={{ textAlign: 'right' }}>
              <h1 style={{ 
                fontSize: '24px', 
                fontWeight: 'bold', 
                color: '#0d4f4f',
                margin: 0 
              }}>
                السيرة الذاتية
              </h1>
              <p style={{ fontSize: '14px', color: '#666', margin: '4px 0 0' }}>CURRICULUM VITAE</p>
            </div>
            <div style={{ textAlign: 'left' }}>
              <img src="/coloredlogo.png" alt="Logo" style={{ height: '50px' }} onError={(e) => e.currentTarget.style.display = 'none'} />
            </div>
          </div>

          {/* Main Content Grid */}
          <div style={{ display: 'flex', gap: '15px' }}>
            {/* Right Side - Photo and Basic Info */}
            <div style={{ width: '35%' }}>
              {/* Photo */}
              <div style={{ 
                width: '100%',
                aspectRatio: '3/4',
                border: '2px solid #0d4f4f',
                borderRadius: '8px',
                overflow: 'hidden',
                marginBottom: '12px',
                background: '#f5f5f5'
              }}>
                {formData.Picture ? (
                  <img 
                    src={formData.Picture} 
                    alt="صورة العاملة" 
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    onError={(e) => e.currentTarget.src = '/images/img.jpeg'}
                  />
                ) : (
                  <div style={{ 
                    width: '100%', 
                    height: '100%', 
                    display: 'flex', 
                    alignItems: 'center', 
                    justifyContent: 'center',
                    color: '#999',
                    fontSize: '12px'
                  }}>
                    لا توجد صورة
                  </div>
                )}
              </div>

              {/* Name */}
              <div style={{ 
                background: '#0d4f4f', 
                color: 'white', 
                padding: '8px 12px',
                borderRadius: '6px',
                textAlign: 'center',
                marginBottom: '10px'
              }}>
                <p style={{ fontSize: '16px', fontWeight: 'bold', margin: 0 }}>{formData.Name || 'الاسم'}</p>
              </div>

              {/* Quick Info */}
              <div style={{ 
                background: '#f8f9fa', 
                borderRadius: '6px', 
                padding: '10px',
                fontSize: '11px'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px', borderBottom: '1px solid #eee', paddingBottom: '4px' }}>
                  <span style={{ color: '#666' }}>العمر:</span>
                  <span style={{ fontWeight: 'bold' }}>{calculateAge(formData.dateofbirth)} سنة</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px', borderBottom: '1px solid #eee', paddingBottom: '4px' }}>
                  <span style={{ color: '#666' }}>الديانة:</span>
                  <span style={{ fontWeight: 'bold' }}>{formData.Religion?.split(' - ')[1] || formData.Religion || '-'}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px', borderBottom: '1px solid #eee', paddingBottom: '4px' }}>
                  <span style={{ color: '#666' }}>الجنسية:</span>
                  <span style={{ fontWeight: 'bold' }}>{formData.Nationalitycopy || '-'}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px', borderBottom: '1px solid #eee', paddingBottom: '4px' }}>
                  <span style={{ color: '#666' }}>الحالة:</span>
                  <span style={{ fontWeight: 'bold' }}>{formData.maritalstatus?.split(' - ')[1] || formData.maritalstatus || '-'}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px', borderBottom: '1px solid #eee', paddingBottom: '4px' }}>
                  <span style={{ color: '#666' }}>عدد الأطفال:</span>
                  <span style={{ fontWeight: 'bold' }}>{formData.childrenCount || '0'}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px', borderBottom: '1px solid #eee', paddingBottom: '4px' }}>
                  <span style={{ color: '#666' }}>الطول:</span>
                  <span style={{ fontWeight: 'bold' }}>{formData.height ? `${formData.height} سم` : '-'}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: '#666' }}>الوزن:</span>
                  <span style={{ fontWeight: 'bold' }}>{formData.weight ? `${formData.weight} كجم` : '-'}</span>
                </div>
              </div>

              {/* Salary Box */}
              <div style={{ 
                background: '#0d4f4f', 
                color: 'white', 
                padding: '10px',
                borderRadius: '6px',
                textAlign: 'center',
                marginTop: '10px'
              }}>
                <p style={{ fontSize: '10px', margin: '0 0 4px', opacity: 0.8 }}>الراتب الشهري</p>
                <p style={{ fontSize: '18px', fontWeight: 'bold', margin: 0 }}>{formData.salary || '-'} ريال</p>
              </div>
            </div>

            {/* Left Side - Details */}
            <div style={{ width: '65%' }}>
              {/* Personal Information */}
              <div style={{ marginBottom: '12px' }}>
                <div style={{ 
                  background: '#0d4f4f', 
                  color: 'white', 
                  padding: '6px 12px',
                  borderRadius: '4px 4px 0 0',
                  fontSize: '13px',
                  fontWeight: 'bold'
                }}>
                  المعلومات الشخصية | Personal Information
                </div>
                <div style={{ 
                  border: '1px solid #ddd', 
                  borderTop: 'none',
                  borderRadius: '0 0 4px 4px',
                  padding: '10px',
                  fontSize: '11px'
                }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <tbody>
                      <tr>
                        <td style={{ padding: '4px 8px', color: '#666', width: '30%' }}>تاريخ الميلاد:</td>
                        <td style={{ padding: '4px 8px', fontWeight: 'bold' }}>{getDate(formData.dateofbirth)}</td>
                        <td style={{ padding: '4px 8px', color: '#666', width: '25%' }}>رقم الجواز:</td>
                        <td style={{ padding: '4px 8px', fontWeight: 'bold' }}>{formData.Passportnumber || '-'}</td>
                      </tr>
                      <tr style={{ background: '#f9f9f9' }}>
                        <td style={{ padding: '4px 8px', color: '#666' }}>بداية الجواز:</td>
                        <td style={{ padding: '4px 8px', fontWeight: 'bold' }}>{getDate(formData.passportStartDate)}</td>
                        <td style={{ padding: '4px 8px', color: '#666' }}>نهاية الجواز:</td>
                        <td style={{ padding: '4px 8px', fontWeight: 'bold' }}>{getDate(formData.passportEndDate)}</td>
                      </tr>
                      <tr>
                        <td style={{ padding: '4px 8px', color: '#666' }}>رقم الجوال:</td>
                        <td style={{ padding: '4px 8px', fontWeight: 'bold' }} colSpan={3}>{formData.phone || '-'}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Education & Languages */}
              <div style={{ marginBottom: '12px' }}>
                <div style={{ 
                  background: '#0d4f4f', 
                  color: 'white', 
                  padding: '6px 12px',
                  borderRadius: '4px 4px 0 0',
                  fontSize: '13px',
                  fontWeight: 'bold'
                }}>
                  التعليم واللغات | Education & Languages
                </div>
                <div style={{ 
                  border: '1px solid #ddd', 
                  borderTop: 'none',
                  borderRadius: '0 0 4px 4px',
                  padding: '10px',
                  fontSize: '11px'
                }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <tbody>
                      <tr>
                        <td style={{ padding: '4px 8px', color: '#666', width: '25%' }}>التعليم:</td>
                        <td style={{ padding: '4px 8px', fontWeight: 'bold' }}>{formData.Education?.split(' - ')[1] || formData.Education || '-'}</td>
                      </tr>
                      <tr style={{ background: '#f9f9f9' }}>
                        <td style={{ padding: '4px 8px', color: '#666' }}>اللغة العربية:</td>
                        <td style={{ padding: '4px 8px' }}>
                          <span style={{ color: '#0d4f4f' }}>
                            {'★'.repeat(getStars(formData.ArabicLanguageLeveL).filled)}
                            {'☆'.repeat(getStars(formData.ArabicLanguageLeveL).empty)}
                          </span>
                          <span style={{ marginRight: '8px', fontSize: '10px', color: '#666' }}>
                            ({formData.ArabicLanguageLeveL?.split(' - ')[1] || formData.ArabicLanguageLeveL || '-'})
                          </span>
                        </td>
                      </tr>
                      <tr>
                        <td style={{ padding: '4px 8px', color: '#666' }}>اللغة الإنجليزية:</td>
                        <td style={{ padding: '4px 8px' }}>
                          <span style={{ color: '#0d4f4f' }}>
                            {'★'.repeat(getStars(formData.EnglishLanguageLevel).filled)}
                            {'☆'.repeat(getStars(formData.EnglishLanguageLevel).empty)}
                          </span>
                          <span style={{ marginRight: '8px', fontSize: '10px', color: '#666' }}>
                            ({formData.EnglishLanguageLevel?.split(' - ')[1] || formData.EnglishLanguageLevel || '-'})
                          </span>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Experience */}
              <div style={{ marginBottom: '12px' }}>
                <div style={{ 
                  background: '#0d4f4f', 
                  color: 'white', 
                  padding: '6px 12px',
                  borderRadius: '4px 4px 0 0',
                  fontSize: '13px',
                  fontWeight: 'bold'
                }}>
                  الخبرة | Experience
                </div>
                <div style={{ 
                  border: '1px solid #ddd', 
                  borderTop: 'none',
                  borderRadius: '0 0 4px 4px',
                  padding: '10px',
                  fontSize: '11px'
                }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <tbody>
                      <tr>
                        <td style={{ padding: '4px 8px', color: '#666', width: '25%' }}>مستوى الخبرة:</td>
                        <td style={{ padding: '4px 8px', fontWeight: 'bold' }}>{formData.Experience?.split(' | ')[1] || formData.Experience || '-'}</td>
                      </tr>
                      <tr style={{ background: '#f9f9f9' }}>
                        <td style={{ padding: '4px 8px', color: '#666' }}>سنوات الخبرة:</td>
                        <td style={{ padding: '4px 8px', fontWeight: 'bold' }}>{formData.ExperienceYears || '-'}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Skills */}
              <div style={{ marginBottom: '12px' }}>
                <div style={{ 
                  background: '#0d4f4f', 
                  color: 'white', 
                  padding: '6px 12px',
                  borderRadius: '4px 4px 0 0',
                  fontSize: '13px',
                  fontWeight: 'bold'
                }}>
                  المهارات | Skills
                </div>
                <div style={{ 
                  border: '1px solid #ddd', 
                  borderTop: 'none',
                  borderRadius: '0 0 4px 4px',
                  padding: '10px',
                  fontSize: '11px'
                }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '6px' }}>
                    {[
                      { label: 'الطبخ', value: formData.cookingLevel, en: 'Cooking' },
                      { label: 'التنظيف', value: formData.cleaningLevel, en: 'Cleaning' },
                      { label: 'الغسيل', value: formData.washingLevel, en: 'Washing' },
                      { label: 'الكوي', value: formData.ironingLevel, en: 'Ironing' },
                      { label: 'الخياطة', value: formData.sewingLevel, en: 'Sewing' },
                      { label: 'رعاية الأطفال', value: formData.childcareLevel, en: 'Child Care' },
                      { label: 'رعاية الرضع', value: formData.babySitterLevel, en: 'Baby Sitting' },
                      { label: 'رعاية كبار السن', value: formData.elderlycareLevel, en: 'Elderly Care' },
                    ].map((skill, idx) => (
                      <div key={idx} style={{ 
                        display: 'flex', 
                        justifyContent: 'space-between', 
                        alignItems: 'center',
                        padding: '4px 8px',
                        background: idx % 2 === 0 ? '#f9f9f9' : 'white',
                        borderRadius: '3px'
                      }}>
                        <span style={{ color: '#666', fontSize: '10px' }}>{skill.label}</span>
                        <span style={{ color: '#0d4f4f', fontSize: '12px' }}>
                          {'★'.repeat(getStars(skill.value).filled)}
                          {'☆'.repeat(getStars(skill.value).empty)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Office Info */}
              <div style={{ 
                background: '#f0f7f7', 
                borderRadius: '6px', 
                padding: '10px',
                border: '1px solid #0d4f4f',
                fontSize: '11px'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ color: '#666' }}>مكتب الاستقدام:</span>
                  <span style={{ fontWeight: 'bold', color: '#0d4f4f' }}>{formData.officeName || '-'}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Footer */}
          <div style={{ 
            borderTop: '2px solid #0d4f4f',
            marginTop: '15px',
            paddingTop: '8px',
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: '10px',
            color: '#666'
          }}>
            <span>تاريخ الطباعة: {new Date().toLocaleDateString('ar-SA')}</span>
            <span>رقم الهوية: {id}</span>
          </div>
        </div>
      </div>

      {/* ===== Regular Web View (Hidden when printing) ===== */}
      <div className="p-6 bg-gray-50 min-h-screen font-tajawal relative no-print">
        {error && <div className="text-center text-red-500 mb-4">{error}</div>}
        
        {/* Spinner overlay عند الحفظ */}
        {saving && (
          <div className="fixed inset-0 bg-black bg-opacity-30 flex items-center justify-center z-[9999]">
            <div className="bg-white rounded-lg p-6 shadow-xl">
              <div className="flex flex-col items-center justify-center">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-teal-800"></div>
              </div>
            </div>
          </div>
        )}

        {/* ===== Clean Minimal 360° Header + Integrated Underline Tabs ===== */}
        {(() => {
          const allOrders: any[] = Array.isArray(worker360?.NewOrder) ? worker360.NewOrder : [];
          const activeOrd = allOrders.find((o: any) => {
            const st = String(o.bookingstatus || '').toLowerCase();
            return st !== 'cancelled' && st !== 'rejected';
          });
          const flagUrl = getCountryFlagUrl(formData.Nationalitycopy || worker360?.office?.Country || '');
          const completionChecks = [
            { label: 'الاسم', ok: Boolean(formData.Name?.trim()) },
            { label: 'الجنس', ok: Boolean(formData.gender) },
            { label: 'الجنسية', ok: Boolean(formData.Nationalitycopy) },
            { label: 'الديانة', ok: Boolean(formData.Religion) },
            { label: 'المهنة', ok: Boolean(formData.professionId) },
            { label: 'المكتب الخارجي', ok: Boolean(formData.officeName) },
            { label: 'رقم الجواز', ok: Boolean(formData.Passportnumber) },
            { label: 'تاريخ انتهاء الجواز', ok: Boolean(formData.passportEndDate) },
            { label: 'تاريخ الميلاد', ok: Boolean(formData.dateofbirth) },
            { label: 'الراتب', ok: Boolean(formData.salary) },
            { label: 'الصورة الشخصية', ok: Boolean(formData.Picture) },
          ];
          const doneCount = completionChecks.filter((c) => c.ok).length;
          const completionPct = Math.round((doneCount / completionChecks.length) * 100);
          const missingLabels = completionChecks.filter((c) => !c.ok).map((c) => c.label);

          let passportAlert: { text: string; color: string } | null = null;
          if (formData.passportEndDate) {
            const endDt = new Date(formData.passportEndDate);
            if (!isNaN(endDt.getTime())) {
              const diffDays = Math.ceil((endDt.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
              if (diffDays < 0) {
                passportAlert = { text: 'الجواز منتهي', color: '#DC2626' };
              } else if (diffDays <= 180) {
                passportAlert = { text: `الجواز ينتهي خلال ${diffDays} يوم`, color: '#D97706' };
              }
            }
          }

          const housingCount =
            (Array.isArray(worker360?.inHouse) ? worker360.inHouse.length : 0) +
            (Array.isArray(worker360?.workerEscapes) ? worker360.workerEscapes.length : 0) +
            (worker360?.transferSponsorShips ? 1 : 0);
          const logsAndFinCount =
            (formData.logs?.length || 0) +
            (Array.isArray(worker360?.officeFinancialFees) ? worker360.officeFinancialFees.length : 0);

          return (
            <div className="bg-white rounded-2xl border border-gray-200 shadow-xs mb-6" dir="rtl">
              {/* Top Row: Identity (Right) + 3 Calm Actions (Left) */}
              <div className="px-6 py-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="flex items-center gap-4 min-w-0">
                  <button
                    type="button"
                    onClick={() => router.back()}
                    className="w-9 h-9 rounded-xl border border-gray-200 text-gray-600 hover:text-[#1A4D4F] hover:bg-gray-50 flex items-center justify-center transition shrink-0 cursor-pointer"
                    title="العودة"
                  >
                    <FaArrowRight className="w-4 h-4" />
                  </button>

                  <div className="w-14 h-14 rounded-xl overflow-hidden border border-gray-200 bg-gray-100 shrink-0 flex items-center justify-center font-bold text-gray-500">
                    {formData.Picture ? (
                      <img src={formData.Picture} alt={formData.Name} className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-base">{(formData.Name || '?').charAt(0).toUpperCase()}</span>
                    )}
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <h1 className="text-lg font-bold text-gray-900 truncate">
                        {formData.Name || 'ملف العامل / العاملة'}
                      </h1>
                      <span className="text-xs font-mono font-semibold text-gray-400">#{id}</span>
                      <span className="text-gray-300">•</span>
                      {(() => {
                        const isMaleProfile = ['male', 'm', 'ذكر', 'رجالي'].includes(
                          String(formData.gender || '').toLowerCase().trim()
                        );
                        return activeOrd ? (
                          <button
                            type="button"
                            onClick={() => router.push(`/admin/track_order/${activeOrd.id}`)}
                            className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-700 hover:underline cursor-pointer"
                            title="اضغط لفتح صفحة تتبع الطلب"
                          >
                            <span className="w-2 h-2 rounded-full bg-amber-500" />
                            <span>{isMaleProfile ? 'محجوز' : 'محجوزة'} (طلب #{activeOrd.id})</span>
                          </button>
                        ) : (
                          <span
                            className="inline-flex items-center gap-1.5 text-xs font-bold"
                            style={{ color: isApproved ? '#047857' : '#DC2626' }}
                          >
                            <span
                              className="w-2 h-2 rounded-full"
                              style={{ backgroundColor: isApproved ? '#10B981' : '#EF4444' }}
                            />
                            <span>
                              {isApproved
                                ? isMaleProfile
                                  ? 'متاح ومعتمد'
                                  : 'متاحة ومعتمدة'
                                : 'بانتظار الاعتماد'}
                            </span>
                          </span>
                        );
                      })()}
                      {passportAlert && (
                        <>
                          <span className="text-gray-300">•</span>
                          <span className="text-xs font-bold" style={{ color: passportAlert.color }}>
                            {passportAlert.text}
                          </span>
                        </>
                      )}
                    </div>

                    <div className="mt-1.5 flex items-center gap-2.5 flex-wrap text-xs text-gray-500">
                      {flagUrl && (
                        <img
                          src={flagUrl}
                          alt={formData.Nationalitycopy}
                          title={formData.Nationalitycopy}
                          className="w-5 h-3.5 object-cover rounded-[2px] border border-gray-200"
                        />
                      )}
                      <span className="text-gray-700 font-medium">
                        {formData.officeName || 'بدون مكتب خارجي'}
                      </span>
                      <span className="text-gray-300">|</span>
                      <span>{formData.contractType === 'rental' ? 'تأجير' : 'استقدام'}</span>
                    </div>
                  </div>
                </div>

                {/* Center Area: Sticky Note #1 (Right) + Official Stamp (Center) + Sticky Note #2 (Left) */}
                {(stickyNotes.length > 0 ||
                  (formData as any).bookingstatus === 'مغادرة خارجية' ||
                  (formData as any).bookingstatus === 'مرحلة' ||
                  (formData as any).bookingstatus === 'ترحيل' ||
                  (formData as any).bookingstatus === 'غير لائقة طبيا' ||
                  (formData as any).bookingstatus === 'غير لائقة طبياً') && (() => {
                  const renderStickyCard = (
                    note: { id: string; text: string; user: string; createdAt: string },
                    idx: number
                  ) => {
                    const dateStr = note.createdAt ? new Date(note.createdAt).toLocaleDateString('en-CA') : '';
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
                        className={`relative group border rounded-md p-2.5 pt-3 shadow-md transition-transform duration-200 hover:rotate-0 w-64 bg-amber-100 border-amber-300 text-amber-950 shrink-0 ${
                          idx % 2 === 0 ? '-rotate-1' : 'rotate-1'
                        }`}
                      >
                        <span className="absolute -top-1.5 left-1/2 -translate-x-1/2 w-9 h-2 rounded-sm bg-amber-300/70" />
                        <button
                          type="button"
                          onClick={() => handleDeleteStickyNote(note.id)}
                          title="حذف الملاحظة"
                          className="opacity-0 group-hover:opacity-100 transition-opacity absolute top-1 left-1 w-4 h-4 rounded-full bg-white/75 hover:bg-red-500 hover:text-white text-gray-600 flex items-center justify-center text-[11px] font-bold cursor-pointer"
                        >
                          ×
                        </button>
                        <p className={`${textSizeClass} font-medium break-words whitespace-pre-wrap`}>
                          {note.text}
                        </p>
                        <div className="flex items-center justify-between gap-2 mt-1.5 pt-1 border-t border-black/10 text-[10px] opacity-75">
                          <span className="truncate">{note.user || 'موظف'}</span>
                          <span dir="ltr">{dateStr}</span>
                        </div>
                      </div>
                    );
                  };

                  const note1 = stickyNotes[0];
                  const note2 = stickyNotes[1];
                  const isExitStamp =
                    (formData as any).bookingstatus === 'مغادرة خارجية' ||
                    (formData as any).bookingstatus === 'مرحلة' ||
                    (formData as any).bookingstatus === 'ترحيل';
                  const isUnfitStamp =
                    (formData as any).bookingstatus === 'غير لائقة طبيا' ||
                    (formData as any).bookingstatus === 'غير لائقة طبياً';

                  return (
                    <div className="flex-1 flex flex-wrap justify-center items-center gap-4 py-1 no-print">
                      {note1 && renderStickyCard(note1, 0)}

                      {isExitStamp && (
                        <div className="border-4 border-red-600 rounded-xl p-1.5 opacity-85 transform -rotate-6 select-none pointer-events-none shadow-sm inline-block bg-white/95 shrink-0">
                          <div className="border-2 border-red-600 px-7 py-1.5 rounded-lg min-w-[205px]">
                            <p className="text-red-600 font-extrabold text-xl tracking-wider text-center leading-tight">
                              مغادرة خارجية
                            </p>
                            <div className="flex items-center justify-center gap-2.5 mt-1 pt-1 border-t border-red-200">
                              <span className="text-red-600 font-bold text-xs tracking-widest font-sans">FINAL EXIT</span>
                              {(formData as any).externaldeparatureDate && (
                                <>
                                  <span className="text-red-300">•</span>
                                  <span className="text-red-600 font-bold text-xs font-mono" dir="ltr">
                                    {getDate((formData as any).externaldeparatureDate)}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      )}

                      {isUnfitStamp && (
                        <div className="border-4 border-red-600 rounded-xl p-1.5 opacity-85 transform -rotate-6 select-none pointer-events-none shadow-sm inline-block bg-white/95 shrink-0">
                          <div className="border-2 border-red-600 px-7 py-1.5 rounded-lg min-w-[205px]">
                            <p className="text-red-600 font-extrabold text-xl tracking-wider text-center leading-tight">
                              {['male', 'm', 'ذكر', 'رجالي'].includes(String(formData.gender || '').toLowerCase().trim())
                                ? 'غير لائق طبياً'
                                : 'غير لائقة طبياً'}
                            </p>
                            <div className="flex items-center justify-center gap-2.5 mt-1 pt-1 border-t border-red-200">
                              <span className="text-red-600 font-bold text-xs tracking-widest font-sans">MEDICALLY UNFIT</span>
                              {(formData as any).updatedAt && (
                                <>
                                  <span className="text-red-300">•</span>
                                  <span className="text-red-600 font-bold text-xs font-mono" dir="ltr">
                                    {getDate((formData as any).updatedAt)}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      )}

                      {note2 && renderStickyCard(note2, 1)}
                    </div>
                  );
                })()}

                {/* Clean 3-Button Action Cluster */}
                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  {isEditing ? (
                    <>
                      <button
                        type="button"
                        onClick={handleSave}
                        disabled={saving}
                        className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-[#1A4D4F] text-white text-xs font-bold hover:bg-[#153e40] transition cursor-pointer disabled:opacity-50"
                      >
                        <FaSave /> <span>حفظ التغييرات</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (id) {
                            setErrors({});
                            fetchPersonalInfo();
                          }
                          setIsEditing(false);
                        }}
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-gray-300 bg-white text-gray-700 text-xs font-bold hover:bg-gray-50 transition cursor-pointer"
                      >
                        <FaTimes /> <span>إلغاء</span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setProfileTab('details');
                        setIsEditing(true);
                      }}
                      className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-[#1A4D4F] text-white text-xs font-bold hover:bg-[#153e40] transition cursor-pointer"
                    >
                      <FaEdit /> <span>تعديل البيانات</span>
                    </button>
                  )}

                  {/* Split CV PDF Button */}
                  <div className="relative flex">
                    <button
                      type="button"
                      disabled={downloadingProfileCv}
                      onClick={async () => {
                        setProfileCvMenuOpen(false);
                        setDownloadingProfileCv(true);
                        try {
                          await downloadWorkerCvPdf(worker360 || formData);
                        } finally {
                          setDownloadingProfileCv(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-r-xl border border-gray-300 bg-white text-gray-700 text-xs font-bold hover:bg-gray-50 transition cursor-pointer disabled:opacity-50"
                    >
                      <FaFilePdf className="text-[#1A4D4F]" />
                      <span>{downloadingProfileCv ? 'جاري التجهيز...' : 'السيرة (PDF)'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={downloadingProfileCv}
                      onClick={() => {
                        setShowSettingsMenu(false);
                        setProfileCvMenuOpen((p) => !p);
                      }}
                      className="h-9 px-2 rounded-l-xl border border-r-0 border-gray-300 bg-gray-50 text-gray-600 hover:bg-gray-100 transition cursor-pointer text-xs"
                      title="خيارات السيرة الذاتية"
                    >
                      ▾
                    </button>
                    {profileCvMenuOpen && (
                      <>
                        <div className="fixed inset-0 z-40" onClick={() => setProfileCvMenuOpen(false)} />
                        <div className="absolute left-0 top-full mt-1.5 w-44 bg-white border border-gray-200 rounded-xl shadow-xl z-50 overflow-hidden py-1 text-right">
                          <button
                            type="button"
                            onClick={async () => {
                              setProfileCvMenuOpen(false);
                              setDownloadingProfileCv(true);
                              try {
                                await downloadWorkerCvPdf(worker360 || formData);
                              } finally {
                                setDownloadingProfileCv(false);
                              }
                            }}
                            className="w-full px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-teal-50 hover:text-[#1A4D4F] flex items-center gap-2 cursor-pointer"
                          >
                            <FaFilePdf className="text-[#1A4D4F]" />
                            <span>تحميل مباشر (PDF)</span>
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              setProfileCvMenuOpen(false);
                              await printWorkerCvPdf(worker360 || formData);
                            }}
                            className="w-full px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-teal-50 hover:text-[#1A4D4F] flex items-center gap-2 cursor-pointer"
                          >
                            <FaPrint className="text-[#1A4D4F]" />
                            <span>طباعة / معاينة</span>
                          </button>
                        </div>
                      </>
                    )}
                  </div>

                  {/* Clean Secondary Actions Menu */}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        setProfileCvMenuOpen(false);
                        setShowSettingsMenu((p) => !p);
                      }}
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-gray-300 bg-white text-gray-700 text-xs font-bold hover:bg-gray-50 transition cursor-pointer"
                    >
                      <span>إجراءات</span>
                      <span className="text-[10px]">▾</span>
                    </button>

                    {showSettingsMenu && (
                      <>
                        <div className="fixed inset-0 z-40" onClick={() => setShowSettingsMenu(false)} />
                        <div className="absolute left-0 top-full mt-1.5 w-52 bg-white border border-gray-200 rounded-xl shadow-xl z-50 overflow-hidden py-1 text-right">
                          {!hasExistingOrder && !activeOrd && (
                            <button
                              type="button"
                              disabled={!isApproved}
                              onClick={() => {
                                setShowSettingsMenu(false);
                                if (!isApproved) return;
                                router.push(`/admin/order-form?type=add-available&homemaidId=${id}`);
                              }}
                              className={`w-full px-3.5 py-2.5 text-xs font-semibold flex items-center gap-2.5 transition ${
                                isApproved
                                  ? 'text-gray-700 hover:bg-teal-50 hover:text-[#1A4D4F] cursor-pointer'
                                  : 'text-gray-400 cursor-not-allowed'
                              }`}
                            >
                              <FaCheck className={isApproved ? 'text-emerald-600' : 'text-gray-300'} />
                              <span>إنشاء طلب مباشر</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              setShowSettingsMenu(false);
                              if (isApproved) handleUnapprove();
                              else handleApprove();
                            }}
                            className="w-full px-3.5 py-2.5 text-xs font-semibold text-gray-700 hover:bg-teal-50 hover:text-[#1A4D4F] flex items-center gap-2.5 transition cursor-pointer"
                          >
                            {isApproved ? (
                              <>
                                <FaTimes className="text-amber-600" />
                                <span>إلغاء الاعتماد</span>
                              </>
                            ) : (
                              <>
                                <FaCheck className="text-emerald-600" />
                                <span>اعتماد الملف</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            disabled={stickyNotes.length >= MAX_STICKY_NOTES}
                            onClick={() => {
                              setShowSettingsMenu(false);
                              if (stickyNotes.length < MAX_STICKY_NOTES) setShowStickyNoteModal(true);
                            }}
                            className={`w-full px-3.5 py-2.5 text-xs font-semibold flex items-center gap-2.5 border-t border-gray-100 transition ${
                              stickyNotes.length >= MAX_STICKY_NOTES
                                ? 'text-gray-400 cursor-not-allowed'
                                : 'text-gray-700 hover:bg-amber-50 hover:text-amber-900 cursor-pointer'
                            }`}
                          >
                            <FaFileAlt className={stickyNotes.length >= MAX_STICKY_NOTES ? 'text-gray-300' : 'text-amber-500'} />
                            <span>
                              إضافة ملاحظة لاصقة ({stickyNotes.length}/{MAX_STICKY_NOTES})
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setShowSettingsMenu(false);
                              setShowConvertModal(true);
                            }}
                            className="w-full px-3.5 py-2.5 text-xs font-semibold text-gray-700 hover:bg-teal-50 hover:text-[#1A4D4F] flex items-center gap-2.5 border-t border-gray-100 transition cursor-pointer"
                          >
                            <FaExchangeAlt className="text-[#1A4D4F]" />
                            <span>تحويل ({formData.contractType === 'recruitment' ? 'إلى تأجير' : 'إلى استقدام'})</span>
                          </button>

                          {((formData as any).bookingstatus === 'مغادرة خارجية' ||
                            (formData as any).bookingstatus === 'مرحلة' ||
                            (formData as any).bookingstatus === 'ترحيل' ||
                            (formData as any).bookingstatus === 'غير لائقة طبيا' ||
                            (formData as any).bookingstatus === 'غير لائقة طبياً') && (
                            <button
                              type="button"
                              onClick={() => {
                                setShowSettingsMenu(false);
                                handleReactivate();
                              }}
                              className="w-full px-3.5 py-2.5 text-xs font-semibold text-orange-600 hover:bg-orange-50 flex items-center gap-2.5 border-t border-gray-100 transition cursor-pointer"
                            >
                              <FaUndo />
                              <span>{isMaleProfile ? 'إعادة تنشيط العامل' : 'إعادة تنشيط العاملة'}</span>
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Integrated Underline Tabs + Subtle Completion Indicator */}
              <div className="px-6 border-t border-gray-100 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1 overflow-x-auto">
                  {[
                    {
                      id: 'details' as const,
                      label: ['male', 'm', 'ذكر', 'رجالي'].includes(String(formData.gender || '').toLowerCase().trim())
                        ? 'البيانات الأساسية'
                        : 'البيانات والمهارات',
                      count: null,
                    },
                    { id: 'orders' as const, label: 'الطلبات والعقود', count: allOrders.length },
                    { id: 'housing' as const, label: 'السكن والهروب', count: housingCount },
                    { id: 'logs' as const, label: 'السجل والمالية', count: logsAndFinCount },
                  ].map((tab) => {
                    const active = profileTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setProfileTab(tab.id)}
                        className={`relative py-3 px-3.5 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 transition cursor-pointer ${
                          active
                            ? 'border-[#1A4D4F] text-[#1A4D4F]'
                            : 'border-transparent text-gray-500 hover:text-gray-800'
                        }`}
                      >
                        <span>{tab.label}</span>
                        {tab.count !== null && tab.count > 0 && (
                          <span
                            className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                              active ? 'bg-[#1A4D4F]/10 text-[#1A4D4F]' : 'bg-gray-100 text-gray-500'
                            }`}
                          >
                            {tab.count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                <div
                  className="hidden sm:flex items-center gap-2 py-2"
                  title={missingLabels.length > 0 ? `ينقص: ${missingLabels.join('، ')}` : 'الملف مكتمل'}
                >
                  <span className="text-[11px] text-gray-400 font-medium">اكتمال الملف</span>
                  <div className="w-20 h-1.5 rounded-full bg-gray-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        completionPct === 100 ? 'bg-emerald-500' : completionPct >= 75 ? 'bg-[#1A4D4F]' : 'bg-amber-500'
                      }`}
                      style={{ width: `${completionPct}%` }}
                    />
                  </div>
                  <span className="text-[11px] font-mono font-bold text-gray-700">{completionPct}%</span>
                </div>
              </div>
            </div>
          );
        })()}

        {profileTab === 'details' && (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start" dir="rtl">
            {/* Right Sidebar: Sticky Note Top Button + Compact Photos Card */}
            <aside className="xl:col-span-3 space-y-4 xl:sticky xl:top-6">
              <div className="bg-white rounded-2xl border border-gray-200 shadow-2xs overflow-hidden">
                {/* زر إضافة ملاحظة بنفس الشكل والأسلوب في تتبع الطلب */}
                <button
                  type="button"
                  onClick={() => setShowStickyNoteModal(true)}
                  disabled={stickyNotes.length >= MAX_STICKY_NOTES}
                  title={
                    stickyNotes.length >= MAX_STICKY_NOTES
                      ? 'تم الوصول للحد الأقصى (ملاحظتين)'
                      : 'إضافة ملاحظة لاصقة على الملف'
                  }
                  className={`w-full flex items-center justify-center gap-1.5 py-2.5 px-3 text-xs font-bold transition-colors border-b border-teal-900/20 ${
                    stickyNotes.length >= MAX_STICKY_NOTES
                      ? 'bg-gray-200 text-gray-500 cursor-not-allowed'
                      : 'bg-teal-800 hover:bg-teal-900 text-white cursor-pointer'
                  }`}
                >
                  <svg
                    className="w-4 h-4 shrink-0"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <circle cx="12" cy="12" r="10" />
                    <path d="M8 12h8" />
                    <path d="M12 8v8" />
                  </svg>
                  <span>
                    {stickyNotes.length >= MAX_STICKY_NOTES
                      ? `الحد الأقصى للملاحظات (${stickyNotes.length}/${MAX_STICKY_NOTES})`
                      : `إضافة ملاحظة (${stickyNotes.length}/${MAX_STICKY_NOTES})`}
                  </span>
                </button>

                <div className="p-4 space-y-4">

                {[
                  { id: 'Picture' as const, label: 'الصورة الشخصية', uploadType: 'profile' as const, required: true },
                  { id: 'FullPicture' as const, label: 'صورة بالطول', uploadType: 'full' as const, required: false },
                ].map((img) => {
                  const url = (formData as any)[img.id] as string;
                  const hasError = errors[img.id];
                  return (
                    <div
                      key={img.id}
                      className={`rounded-xl border ${hasError ? 'border-red-400' : 'border-gray-200'} bg-gray-50/60 p-3 space-y-2.5`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-gray-700">
                          {img.label}
                          {img.required && isEditing && <span className="text-red-500 mr-1">*</span>}
                        </span>
                        {url && (
                          <a
                            href={url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[11px] font-semibold text-[#1A4D4F] hover:underline"
                          >
                            عرض بالحجم الكامل
                          </a>
                        )}
                      </div>

                      <div className="w-full flex justify-center">
                        {url ? (
                          <img
                            src={url}
                            alt={img.label}
                            className={`w-full rounded-lg border border-gray-200 bg-white ${
                              img.id === 'Picture' ? 'aspect-square object-cover object-top' : 'max-h-64 object-contain'
                            }`}
                            onError={(e) => {
                              e.currentTarget.src = '/images/img.jpeg';
                            }}
                          />
                        ) : (
                          <div className="w-full h-36 rounded-lg border border-dashed border-gray-300 bg-white flex items-center justify-center text-gray-400 text-xs">
                            لا توجد صورة
                          </div>
                        )}
                      </div>

                      {isEditing && (
                        <div className="pt-1">
                          <input
                            type="file"
                            accept="image/jpeg,image/jpg,image/png,image/webp"
                            ref={imageInputRefs[img.id]}
                            className="hidden"
                            onChange={(e) => handleHomemaidImageChange(e, img.id, img.uploadType)}
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              className="flex-1 h-8 text-xs font-bold bg-[#1A4D4F] text-white rounded-lg hover:bg-[#153e40] disabled:opacity-60 cursor-pointer"
                              onClick={() => handleImageButtonClick(img.id)}
                              disabled={imageUploading[img.id]}
                            >
                              {imageUploading[img.id] ? 'جاري الرفع...' : url ? 'تغيير الصورة' : 'رفع صورة'}
                            </button>
                            {url && (
                              <button
                                type="button"
                                className="h-8 px-2.5 text-xs font-semibold bg-white text-red-600 rounded-lg border border-red-200 hover:bg-red-50 cursor-pointer"
                                onClick={() => {
                                  setFormData((prev) => ({ ...prev, [img.id]: '' }));
                                  setImageFileNames((prev) => ({ ...prev, [img.id]: '' }));
                                  setImageErrors((prev) => ({ ...prev, [img.id]: '' }));
                                  setErrors((prev) => ({ ...prev, [img.id]: '' }));
                                }}
                              >
                                إزالة
                              </button>
                            )}
                          </div>
                          {imageFileNames[img.id] && (
                            <div className="mt-1.5 text-[11px] text-gray-500 truncate">{imageFileNames[img.id]}</div>
                          )}
                          {(imageErrors[img.id] || errors[img.id]) && (
                            <div className="mt-1 text-[11px] text-red-600">
                              {imageErrors[img.id] || errors[img.id]}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
                </div>
              </div>
            </aside>

            {/* Left Main Area: 4 Logically Grouped Cards */}
            <div className="xl:col-span-9 space-y-5">
              {/* Card 1: البيانات الشخصية والمواصفات */}
              <section className="bg-white rounded-2xl border border-gray-200 shadow-2xs p-5">
                <h2 className="text-sm font-bold text-[#1A4D4F] pb-3 mb-4 border-b border-gray-100">
                  البيانات الشخصية والمواصفات
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {[
                    { label: 'الاسم الكامل', name: 'Name', value: formData.Name, type: 'text' },
                    { label: 'الجنس', name: 'gender', value: formData.gender, type: 'select', isGender: true },
                    { label: 'الديانة', name: 'Religion', value: formData.Religion, type: 'select', options: religionOptions },
                    { label: 'المهنة', name: 'professionId', value: formData.professionId, type: 'select', isProfession: true },
                    { label: 'الجنسية', name: 'Nationalitycopy', value: formData.Nationalitycopy, type: 'select', isNationality: true },
                    { label: 'الحالة الاجتماعية', name: 'maritalstatus', value: formData.maritalstatus, type: 'select', options: maritalStatusOptions },
                    { label: 'تاريخ الميلاد', name: 'dateofbirth', value: formData.dateofbirth, type: isEditing ? 'date' : 'text', isLtr: true },
                    { label: 'عدد الأطفال', name: 'childrenCount', value: formData.childrenCount, type: 'text', isLtr: true },
                    { label: 'الطول (سم)', name: 'height', value: formData.height, type: 'text', isLtr: true },
                    { label: 'الوزن (كجم)', name: 'weight', value: formData.weight, type: 'text', isLtr: true },
                  ].map((field: any) => (
                    <div key={field.name}>
                      <label className="block text-xs font-semibold text-gray-500 mb-1.5">{field.label}</label>
                      {isEditing && field.type === 'select' ? (
                        <div className="relative w-full">
                          <select
                            name={field.name}
                            value={field.value || ''}
                            onChange={handleChange}
                            style={{ backgroundImage: 'none', WebkitAppearance: 'none', MozAppearance: 'none', appearance: 'none' }}
                            className={`w-full h-10 border ${errors[field.name] ? 'border-red-500' : 'border-gray-300'} rounded-xl pr-3 pl-9 text-sm text-gray-800 text-right focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-[#1A4D4F] bg-white cursor-pointer`}
                          >
                            <option value="" disabled>اختر {field.label}</option>
                            {field.isNationality
                              ? nationalities.map((nat) => <option key={nat.id} value={nat.Country}>{nat.Country}</option>)
                              : field.isProfession
                              ? professions.map((prof) => <option key={prof.id} value={prof.id}>{prof.name}</option>)
                              : field.isGender
                              ? [
                                  { value: 'female', label: 'أنثى' },
                                  { value: 'male', label: 'ذكر' },
                                ].map((g) => <option key={g.value} value={g.value}>{g.label}</option>)
                              : field.options?.map((option: string) => <option key={option} value={option}>{option}</option>)}
                          </select>
                          <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center px-3 text-gray-400">
                            <svg className="fill-current h-4 w-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><path d="M9.293 12.95l.707.707L15.657 8l-1.414-1.414L10 10.828 5.757 6.586 4.343 8z"/></svg>
                          </div>
                        </div>
                      ) : (
                        <input
                          type={field.type === 'date' ? 'date' : 'text'}
                          name={field.name}
                          value={
                            field.isProfession
                              ? professions.find((p) => p.id === Number(field.value))?.name || ''
                              : field.isGender
                              ? field.value === 'male' ? 'ذكر' : field.value === 'female' ? 'أنثى' : 'غير محدد'
                              : field.value || ''
                          }
                          onChange={field.type === 'date' ? handleChangeDate : handleChange}
                          readOnly={!isEditing}
                          dir={field.isLtr ? 'ltr' : undefined}
                          className={`w-full h-10 border ${errors[field.name] ? 'border-red-500' : 'border-gray-200'} rounded-xl px-3 text-sm text-gray-800 ${field.isLtr ? 'text-right font-mono' : 'text-right'} focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-[#1A4D4F] ${isEditing ? 'bg-white border-gray-300' : 'bg-gray-50/80'}`}
                        />
                      )}
                      {errors[field.name] && <p className="text-red-500 text-xs mt-1">{errors[field.name]}</p>}
                    </div>
                  ))}
                </div>
              </section>

              {/* Card 2: الجواز والتواصل والتعاقد (grouped together!) */}
              <section className="bg-white rounded-2xl border border-gray-200 shadow-2xs p-5">
                <h2 className="text-sm font-bold text-[#1A4D4F] pb-3 mb-4 border-b border-gray-100">
                  الجواز والتواصل والتعاقد
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-1.5">رقم جواز السفر</label>
                    <input
                      type="text"
                      name="Passportnumber"
                      value={formData.Passportnumber || ''}
                      onChange={handleChange}
                      readOnly={!isEditing}
                      dir="ltr"
                      className={`w-full h-10 border ${errors.Passportnumber ? 'border-red-500' : 'border-gray-200'} rounded-xl px-3 text-sm font-mono text-gray-800 text-right focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-[#1A4D4F] ${isEditing ? 'bg-white border-gray-300' : 'bg-gray-50/80'}`}
                    />
                    {errors.Passportnumber && <p className="text-red-500 text-xs mt-1">{errors.Passportnumber}</p>}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-1.5">بداية الجواز</label>
                    <input
                      type={isEditing ? 'date' : 'text'}
                      name="passportStartDate"
                      value={formData.passportStartDate || ''}
                      onChange={handleChangeDate}
                      readOnly={!isEditing}
                      dir="ltr"
                      className={`w-full h-10 border ${errors.passportStartDate ? 'border-red-500' : 'border-gray-200'} rounded-xl px-3 text-sm font-mono text-gray-800 text-right focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-[#1A4D4F] ${isEditing ? 'bg-white border-gray-300' : 'bg-gray-50/80'}`}
                    />
                    {errors.passportStartDate && <p className="text-red-500 text-xs mt-1">{errors.passportStartDate}</p>}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-1.5">نهاية الجواز</label>
                    <input
                      type={isEditing ? 'date' : 'text'}
                      name="passportEndDate"
                      value={formData.passportEndDate || ''}
                      onChange={handleChangeDate}
                      readOnly={!isEditing}
                      dir="ltr"
                      className={`w-full h-10 border ${errors.passportEndDate ? 'border-red-500' : 'border-gray-200'} rounded-xl px-3 text-sm font-mono text-gray-800 text-right focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-[#1A4D4F] ${isEditing ? 'bg-white border-gray-300' : 'bg-gray-50/80'}`}
                    />
                    {errors.passportEndDate && <p className="text-red-500 text-xs mt-1">{errors.passportEndDate}</p>}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-1.5">رقم الجوال</label>
                    <input
                      type="text"
                      name="phone"
                      value={formData.phone || ''}
                      onChange={handleChange}
                      readOnly={!isEditing}
                      dir="ltr"
                      className={`w-full h-10 border ${errors.phone ? 'border-red-500' : 'border-gray-200'} rounded-xl px-3 text-sm font-mono text-gray-800 text-right focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-[#1A4D4F] ${isEditing ? 'bg-white border-gray-300' : 'bg-gray-50/80'}`}
                    />
                    {errors.phone && <p className="text-red-500 text-xs mt-1">{errors.phone}</p>}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-1.5">المكتب الخارجي</label>
                    {isEditing ? (
                      <div className="relative w-full">
                        <select
                          name="officeName"
                          value={formData.officeName || ''}
                          onChange={handleChange}
                          disabled={!formData.Nationalitycopy}
                          style={{ backgroundImage: 'none', WebkitAppearance: 'none', MozAppearance: 'none', appearance: 'none' }}
                          className="w-full h-10 border border-gray-300 rounded-xl pr-3 pl-9 text-sm text-gray-800 text-right focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-[#1A4D4F] bg-white disabled:bg-gray-100 disabled:cursor-not-allowed cursor-pointer"
                        >
                          <option value="" disabled>
                            {formData.Nationalitycopy ? 'اختر المكتب' : 'يرجى اختيار الجنسية أولاً'}
                          </option>
                          {filteredOffices.map((office) => (
                            <option key={office.id} value={office.office}>{office.office}</option>
                          ))}
                        </select>
                        <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center px-3 text-gray-400">
                          <svg className="fill-current h-4 w-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><path d="M9.293 12.95l.707.707L15.657 8l-1.414-1.414L10 10.828 5.757 6.586 4.343 8z"/></svg>
                        </div>
                      </div>
                    ) : (
                      <input
                        type="text"
                        value={formData.officeName || ''}
                        readOnly
                        className="w-full h-10 border border-gray-200 rounded-xl px-3 text-sm text-gray-800 text-right bg-gray-50/80 focus:outline-none"
                      />
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-1.5">الراتب الشهري (ر.س)</label>
                    <input
                      type="text"
                      name="salary"
                      value={isEditing ? formData.salary || '' : formData.salary ? formatCleanSalary(formData.salary) : ''}
                      onChange={handleChange}
                      readOnly={!isEditing}
                      dir="ltr"
                      inputMode="numeric"
                      className={`w-full h-10 border ${errors.salary ? 'border-red-500' : 'border-gray-200'} rounded-xl px-3 text-sm font-mono font-bold text-[#1A4D4F] text-right focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-[#1A4D4F] ${isEditing ? 'bg-white border-gray-300' : 'bg-gray-50/80'}`}
                    />
                    {errors.salary && <p className="text-red-500 text-xs mt-1">{errors.salary}</p>}
                  </div>
                </div>
              </section>

              {/* Card 3: التعليم واللغات والخبرة (combined cleanly!) */}
              <section className="bg-white rounded-2xl border border-gray-200 shadow-2xs p-5">
                <h2 className="text-sm font-bold text-[#1A4D4F] pb-3 mb-4 border-b border-gray-100">
                  التعليم واللغات والخبرة
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {[
                    { label: 'المستوى التعليمي', name: 'Education', value: formData.Education, options: educationOptions },
                    { label: 'اللغة العربية', name: 'ArabicLanguageLeveL', value: formData.ArabicLanguageLeveL, options: skillLevels },
                    { label: 'اللغة الإنجليزية', name: 'EnglishLanguageLevel', value: formData.EnglishLanguageLevel, options: skillLevels },
                  ].map((field) => (
                    <div key={field.name}>
                      <label className="block text-xs font-semibold text-gray-500 mb-1.5">{field.label}</label>
                      {isEditing ? (
                        <div className="relative w-full">
                          <select
                            name={field.name}
                            value={field.value || ''}
                            onChange={handleChange}
                            style={{ backgroundImage: 'none', WebkitAppearance: 'none', MozAppearance: 'none', appearance: 'none' }}
                            className={`w-full h-10 border ${errors[field.name] ? 'border-red-500' : 'border-gray-300'} rounded-xl pr-3 pl-9 text-sm text-gray-800 text-right focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-[#1A4D4F] bg-white cursor-pointer`}
                          >
                            <option value="" disabled>اختر {field.label}</option>
                            {field.options?.map((option) => <option key={option} value={option}>{option}</option>)}
                          </select>
                          <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center px-3 text-gray-400">
                            <svg className="fill-current h-4 w-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><path d="M9.293 12.95l.707.707L15.657 8l-1.414-1.414L10 10.828 5.757 6.586 4.343 8z"/></svg>
                          </div>
                        </div>
                      ) : (
                        <input
                          type="text"
                          value={field.value || ''}
                          readOnly
                          className="w-full h-10 border border-gray-200 rounded-xl px-3 text-sm text-gray-800 text-right bg-gray-50/80 focus:outline-none"
                        />
                      )}
                      {errors[field.name] && <p className="text-red-500 text-xs mt-1">{errors[field.name]}</p>}
                    </div>
                  ))}

                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-1.5">مستوى الخبرة</label>
                    {isEditing ? (
                      <div className="relative w-full">
                        <select
                          name="Experience"
                          value={formData.Experience || ''}
                          onChange={handleExperienceChange}
                          style={{ backgroundImage: 'none', WebkitAppearance: 'none', MozAppearance: 'none', appearance: 'none' }}
                          className={`w-full h-10 border ${errors.Experience ? 'border-red-500' : 'border-gray-300'} rounded-xl pr-3 pl-9 text-sm text-gray-800 text-right focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-[#1A4D4F] bg-white cursor-pointer`}
                        >
                          <option value="">اختر الخبرة</option>
                          {experienceOptions.map((exp) => <option key={exp} value={exp}>{exp}</option>)}
                        </select>
                        <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center px-3 text-gray-400">
                          <svg className="fill-current h-4 w-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><path d="M9.293 12.95l.707.707L15.657 8l-1.414-1.414L10 10.828 5.757 6.586 4.343 8z"/></svg>
                        </div>
                      </div>
                    ) : (
                      <input
                        type="text"
                        value={formData.Experience || ''}
                        readOnly
                        className="w-full h-10 border border-gray-200 rounded-xl px-3 text-sm text-gray-800 text-right bg-gray-50/80 focus:outline-none"
                      />
                    )}
                    {errors.Experience && <p className="text-red-500 text-xs mt-1">{errors.Experience}</p>}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-1.5">سنوات الخبرة</label>
                    <input
                      type="text"
                      name="ExperienceYears"
                      value={formData.ExperienceYears || ''}
                      readOnly
                      className="w-full h-10 border border-gray-200 rounded-xl px-3 text-sm text-gray-800 text-right bg-gray-50/80 focus:outline-none cursor-not-allowed"
                    />
                  </div>
                </div>
              </section>

              {/* Card 4: المهارات (مخفية للعمالة الرجالية) */}
              {!['male', 'm', 'ذكر', 'رجالي'].includes(String(formData.gender || '').toLowerCase().trim()) && (
                <section className="bg-white rounded-2xl border border-gray-200 shadow-2xs p-5 space-y-5">
                  <div>
                    <h2 className="text-sm font-bold text-[#1A4D4F] pb-3 mb-4 border-b border-gray-100">
                      المهارات
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                      {[
                        { label: 'الغسيل', name: 'washingLevel', value: formData.washingLevel },
                        { label: 'الكوي', name: 'ironingLevel', value: formData.ironingLevel },
                        { label: 'التنظيف', name: 'cleaningLevel', value: formData.cleaningLevel },
                        { label: 'الطبخ', name: 'cookingLevel', value: formData.cookingLevel },
                        { label: 'الخياطة', name: 'sewingLevel', value: formData.sewingLevel },
                        { label: 'العناية بالأطفال', name: 'childcareLevel', value: formData.childcareLevel },
                        { label: 'العناية بالرضع', name: 'babySitterLevel', value: formData.babySitterLevel },
                        { label: 'رعاية كبار السن', name: 'elderlycareLevel', value: formData.elderlycareLevel },
                      ].map((field) => (
                        <div key={field.name}>
                          <label className="block text-xs font-semibold text-gray-500 mb-1.5">{field.label}</label>
                          {isEditing ? (
                            <div className="relative w-full">
                              <select
                                name={field.name}
                                value={field.value || ''}
                                onChange={handleChange}
                                style={{ backgroundImage: 'none', WebkitAppearance: 'none', MozAppearance: 'none', appearance: 'none' }}
                                className={`w-full h-10 border ${errors[field.name] ? 'border-red-500' : 'border-gray-300'} rounded-xl pr-3 pl-9 text-xs text-gray-800 text-right focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-[#1A4D4F] bg-white cursor-pointer`}
                              >
                                <option value="">اختر المستوى</option>
                                {skillLevels.map((level) => <option key={level} value={level}>{level}</option>)}
                              </select>
                              <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center px-3 text-gray-400">
                                <svg className="fill-current h-4 w-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><path d="M9.293 12.95l.707.707L15.657 8l-1.414-1.414L10 10.828 5.757 6.586 4.343 8z"/></svg>
                              </div>
                            </div>
                          ) : (
                            <input
                              type="text"
                              value={field.value || ''}
                              readOnly
                              className="w-full h-10 border border-gray-200 rounded-xl px-3 text-xs text-gray-800 text-right bg-gray-50/80 focus:outline-none"
                            />
                          )}
                          {errors[field.name] && <p className="text-red-500 text-xs mt-1">{errors[field.name]}</p>}
                        </div>
                      ))}
                    </div>
                  </div>
                </section>
              )}
            </div>
          </div>
        )}

        {/* ===== Tab 2: الطلبات والعقود ===== */}
        {profileTab === 'orders' && (
          <div className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden" dir="rtl">
            <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
              <h2 className="text-base font-bold text-gray-900">الطلبات والعقود المرتبطة</h2>
              <span className="text-xs font-semibold text-gray-500">
                الإجمالي: {(worker360?.NewOrder || []).length}
              </span>
            </div>
            {(worker360?.NewOrder || []).length === 0 ? (
              <div className="p-12 text-center text-sm text-gray-500">
                لا توجد طلبات أو عقود مسجّلة لهذا الملف حتى الآن.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-right text-sm">
                  <thead>
                    <tr className="bg-[#1A4D4F] text-white text-xs">
                      <th className="px-4 py-3">رقم الطلب</th>
                      <th className="px-4 py-3">رقم العقد</th>
                      <th className="px-4 py-3">العميل</th>
                      <th className="px-4 py-3">تاريخ العقد</th>
                      <th className="px-4 py-3">الحالة</th>
                      <th className="px-4 py-3 text-center">تتبع</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {(worker360?.NewOrder || []).map((ord: any) => {
                      const st = String(ord.bookingstatus || '').toLowerCase();
                      const isCancelled = st === 'cancelled' || st === 'rejected';
                      return (
                        <tr key={ord.id} className="hover:bg-gray-50">
                          <td className="px-4 py-3 font-mono font-bold text-teal-800">#{ord.id}</td>
                          <td className="px-4 py-3 font-mono text-gray-800">
                            {ord.arrivals?.[0]?.InternalmusanedContract || '—'}
                          </td>
                          <td className="px-4 py-3 font-semibold text-gray-900">
                            {ord.client?.fullname || ord.ClientName || 'غير محدد'}
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-gray-600" dir="ltr">
                            {ord.arrivals?.[0]?.DateOfApplication
                              ? formatToInputDate(ord.arrivals[0].DateOfApplication)
                              : ord.createdAt
                                ? formatToInputDate(ord.createdAt)
                                : '—'}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                                isCancelled
                                  ? 'bg-red-50 text-red-700'
                                  : 'bg-teal-50 text-teal-800'
                              }`}
                            >
                              {ord.bookingstatus || 'تحت الإجراء'}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-center">
                            <button
                              type="button"
                              onClick={() => router.push(`/admin/track_order/${ord.id}`)}
                              className="px-3 py-1 rounded-lg bg-teal-50 text-teal-800 border border-teal-200 hover:bg-teal-100 text-xs font-bold cursor-pointer"
                            >
                              فتح التتبع
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* ===== Tab 3: السكن والهروب ونقل الكفالة ===== */}
        {profileTab === 'housing' && (
          <div className="space-y-4" dir="rtl">
            {/* Housing records */}
            <div className="bg-white rounded-2xl border border-gray-200 shadow-xs p-5">
              <h2 className="text-base font-bold text-gray-900 mb-3">سجلات السكن والمغادرة</h2>
              {(worker360?.inHouse || []).length === 0 ? (
                <p className="text-sm text-gray-500">لا توجد سجلات تسكين لهذا الملف.</p>
              ) : (
                <div className="space-y-2.5">
                  {(worker360?.inHouse || []).map((h: any, idx: number) => (
                    <div key={h.id || idx} className="p-3.5 rounded-xl bg-gray-50 border border-gray-200 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-teal-900">السبب: {h.Reason || 'غير محدد'}</span>
                        <span className="font-mono text-gray-500" dir="ltr">
                          {h.houseentrydate ? formatToInputDate(h.houseentrydate) : '—'}
                        </span>
                      </div>
                      {h.Details && <p className="text-gray-700">{h.Details}</p>}
                      {h.deparatureHousingDate && (
                        <p className="text-amber-700 font-semibold">
                          تاريخ مغادرة السكن: {formatToInputDate(h.deparatureHousingDate)}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Escape reports */}
            <div className="bg-white rounded-2xl border border-gray-200 shadow-xs p-5">
              <h2 className="text-base font-bold text-gray-900 mb-3">بلاغات الهروب</h2>
              {(worker360?.workerEscapes || []).length === 0 ? (
                <p className="text-sm text-gray-500">لا توجد بلاغات هروب مسجّلة.</p>
              ) : (
                <div className="space-y-2.5">
                  {(worker360?.workerEscapes || []).map((esc: any) => (
                    <div key={esc.id} className="p-3.5 rounded-xl bg-red-50/50 border border-red-200 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-red-800">
                          بلاغ #{esc.id} — {esc.escapeType}
                        </span>
                        <span className="font-mono text-gray-600" dir="ltr">
                          {esc.escapeDate ? formatToInputDate(esc.escapeDate) : '—'}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 text-gray-700">
                        <span>العميل: {esc.client?.fullname || '—'}</span>
                        <span>•</span>
                        <span>{esc.isWithinWarranty ? 'ضمن الضمان' : 'خارج الضمان'}</span>
                      </div>
                      {esc.notes && <p className="text-gray-600">{esc.notes}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Transfer Sponsorship */}
            <div className="bg-white rounded-2xl border border-gray-200 shadow-xs p-5">
              <h2 className="text-base font-bold text-gray-900 mb-3">نقل الكفالة</h2>
              {!worker360?.transferSponsorShips ? (
                <p className="text-sm text-gray-500">لا توجد معاملات نقل كفالة مسجّلة.</p>
              ) : (
                <div className="p-3.5 rounded-xl bg-teal-50/50 border border-teal-200 text-xs grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <span className="text-gray-500">الكفيل السابق: </span>
                    <strong className="text-gray-900">{worker360.transferSponsorShips.OldClient?.fullname || '—'}</strong>
                  </div>
                  <div>
                    <span className="text-gray-500">الكفيل الجديد: </span>
                    <strong className="text-gray-900">{worker360.transferSponsorShips.NewClient?.fullname || '—'}</strong>
                  </div>
                  <div>
                    <span className="text-gray-500">الحالة: </span>
                    <strong className="text-teal-800">{worker360.transferSponsorShips.TransferingDate ? 'مكتمل' : 'قيد الإجراء'}</strong>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ===== Tab 4: السجل الزمني والموقف المالي ===== */}
        {profileTab === 'logs' && (
          <div className="space-y-5" dir="rtl">
            <section className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden">
              <div className="px-5 py-4 border-b border-gray-100">
                <h2 className="text-base font-bold text-gray-900">سجل الأنشطة والتعديلات</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="bg-[#1A4D4F] text-white text-xs">
                      <th className="px-4 py-3 text-right">التاريخ</th>
                      <th className="px-4 py-3 text-right">الحالة</th>
                      <th className="px-4 py-3 text-right">التفاصيل</th>
                      <th className="px-4 py-3 text-right">المستخدم</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {formData.logs.length > 0 ? (
                      formData.logs.map((log) => (
                        <tr key={log.id} className="hover:bg-gray-50">
                          <td className="px-4 py-3 text-right font-mono text-xs">{getDate(log.createdAt)}</td>
                          <td className="px-4 py-3 text-right font-semibold text-gray-900">{log?.Status}</td>
                          <td className="px-4 py-3 text-right text-gray-700">{log?.Details || 'غير متوفر'}</td>
                          <td className="px-4 py-3 text-right text-gray-600">{log.user?.username || log.userId || 'غير متوفر'}</td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={4} className="text-center p-6 text-gray-500">لا توجد سجلات متاحة</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {worker360?.canViewFinancials && (
              <div className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden">
                <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
                  <h2 className="text-base font-bold text-gray-900">قيود رسوم المكتب الخارجي</h2>
                  <span className="text-xs text-gray-500">
                    {(worker360?.officeFinancialFees || []).length} حركة
                  </span>
                </div>
                {(worker360?.officeFinancialFees || []).length === 0 ? (
                  <div className="p-8 text-center text-sm text-gray-500">
                    لا توجد قيود رسوم مكتب خارجي مسجّلة لهذا الملف.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-right text-xs">
                      <thead>
                        <tr className="bg-[#1A4D4F] text-white">
                          <th className="px-4 py-3">التاريخ</th>
                          <th className="px-4 py-3">العقد / العميل</th>
                          <th className="px-4 py-3">البيان</th>
                          <th className="px-4 py-3">المبلغ ($)</th>
                          <th className="px-4 py-3">المبلغ (ر.س)</th>
                          <th className="px-4 py-3">الترحيل لدفترة</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {(worker360?.officeFinancialFees || []).map((f: any) => {
                          const isDebit = Number(f.debit || 0) > 0 && Number(f.credit || 0) === 0;
                          const usd = isDebit ? Number(f.debit || 0) : Number(f.credit || 0);
                          const sar = Math.round(usd * 3.75 * 100) / 100;
                          return (
                            <tr key={f.id} className="hover:bg-gray-50">
                              <td className="px-4 py-3 font-mono" dir="ltr">
                                {f.date ? formatToInputDate(f.date) : '—'}
                              </td>
                              <td className="px-4 py-3">
                                <div className="font-bold text-gray-900">{f.contractNumber || `#${f.orderId || ''}`}</div>
                                <div className="text-gray-500">{f.clientName || '—'}</div>
                              </td>
                              <td className="px-4 py-3 text-gray-700 whitespace-pre-line">{f.description || f.payment}</td>
                              <td className="px-4 py-3 font-mono font-bold text-gray-800" dir="ltr">
                                ${usd.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                              </td>
                              <td className="px-4 py-3 font-mono font-bold text-teal-800" dir="ltr">
                                {sar.toLocaleString('en-US', { maximumFractionDigits: 2 })} SAR
                              </td>
                              <td className="px-4 py-3">
                                <span
                                  className={`px-2 py-0.5 rounded-full font-bold ${
                                    f.isJournalPosted
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : 'bg-amber-50 text-amber-800'
                                  }`}
                                >
                                  {f.isJournalPosted ? `مرحّل (#${f.daftraJournalId || ''})` : 'بانتظار الترحيل'}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* مودال الحجز */}
        {showBookingModal && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
            <div className="bg-white rounded-lg p-6 w-96 max-w-md mx-4">
              <h3 className="text-xl font-bold text-teal-800 mb-4 text-right">{isMaleProfile ? 'حجز العامل' : 'حجز العاملة'}</h3>
              <div className="mb-4">
                <label className="block text-gray-700 text-right mb-2">اختر العميل</label>
                <select
                  value={selectedClient}
                  onChange={(e) => setSelectedClient(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg  text-gray-700 text-right focus:outline-none focus:ring-2 focus:ring-teal-200"
                >
                  <option value="">اختر عميل</option>
                  {clients.map((client) => (
                    <option key={client.id} value={client.id}>
                      {client?.fullname}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex gap-3 justify-end">
                <button onClick={() => setShowBookingModal(false)} className="px-4 py-2 bg-gray-500 text-white rounded-lg hover:bg-gray-600 transition">إلغاء</button>
                <button onClick={handleBooking} className="px-4 py-2 bg-teal-800 text-white rounded-lg hover:bg-teal-900 transition">تأكيد الحجز</button>
              </div>
            </div>
          </div>
        )}

        {/* مودال تحويل نوع التعاقد */}
        {showConvertModal && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
            <div className="bg-white rounded-lg p-6 w-[450px] max-w-md mx-4" dir="rtl">
              {/* Header */}
              <div className="flex items-center gap-3 mb-6">
                <div className="w-12 h-12 bg-teal-100 rounded-full flex items-center justify-center">
                  <FaExchangeAlt className="w-6 h-6 text-teal-600" />
                </div>
                <div>
                  <h3 className="text-xl font-bold text-teal-800">تحويل نوع التعاقد</h3>
                  <p className="text-sm text-gray-500">{isMaleProfile ? 'تغيير نوع التعاقد للعامل' : 'تغيير نوع التعاقد للعاملة'}</p>
                </div>
              </div>

              {/* Current Status */}
              <div className="bg-gray-50 rounded-lg p-4 mb-4">
                <p className="text-sm text-gray-600 mb-2">النوع الحالي:</p>
                <div className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-sm font-medium ${
                  formData.contractType === "recruitment" 
                    ? "bg-blue-100 text-blue-700" 
                    : "bg-orange-100 text-orange-700"
                }`}>
                  {formData.contractType === "recruitment" ? "استقدام" : "تأجير"}
                </div>
              </div>

              {/* Arrow and New Status */}
              <div className="flex items-center justify-center gap-4 mb-4">
                <div className={`flex-1 text-center p-3 rounded-lg border-2 ${
                  formData.contractType === "recruitment" 
                    ? "border-blue-200 bg-blue-50" 
                    : "border-orange-200 bg-orange-50"
                }`}>
                  <p className="text-xs text-gray-500 mb-1">من</p>
                  <p className={`font-bold ${
                    formData.contractType === "recruitment" ? "text-blue-700" : "text-orange-700"
                  }`}>
                    {formData.contractType === "recruitment" ? "استقدام" : "تأجير"}
                  </p>
                </div>
                
                <FaArrowRight className="w-5 h-5 text-gray-400 transform rotate-180" />
                
                <div className={`flex-1 text-center p-3 rounded-lg border-2 ${
                  formData.contractType === "recruitment" 
                    ? "border-orange-200 bg-orange-50" 
                    : "border-blue-200 bg-blue-50"
                }`}>
                  <p className="text-xs text-gray-500 mb-1">إلى</p>
                  <p className={`font-bold ${
                    formData.contractType === "recruitment" ? "text-orange-700" : "text-blue-700"
                  }`}>
                    {formData.contractType === "recruitment" ? "تأجير" : "استقدام"}
                  </p>
                </div>
              </div>

              {/* Warning */}
              <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-3 mb-6">
                <p className="text-sm text-yellow-800 text-center">
                  هل أنت متأكد من تحويل نوع التعاقد؟
                </p>
              </div>

              {/* Buttons */}
              <div className="flex gap-3 justify-end">
                <button 
                  onClick={() => setShowConvertModal(false)} 
                  className="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition"
                  disabled={isConverting}
                >
                  إلغاء
                </button>
                <button 
                  onClick={handleConvertContractType} 
                  className="px-4 py-2 bg-teal-800 text-white rounded-lg hover:bg-teal-900 transition flex items-center gap-2"
                  disabled={isConverting}
                >
                  {isConverting ? (
                    <>
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
                      <span>جاري التحويل...</span>
                    </>
                  ) : (
                    <>
                      <FaExchangeAlt className="w-4 h-4" />
                      <span>تأكيد التحويل</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* مودال التنبيهات */}
        <AlertModal
          isOpen={alertModal.isOpen}
          onClose={() => setAlertModal({ ...alertModal, isOpen: false })}
          type={alertModal.type}
          title={alertModal.title}
          message={alertModal.message}
        />

        {/* مودال إضافة ملاحظة لاصقة */}
        {showStickyNoteModal && (
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-[1px] z-[9999] flex items-center justify-center p-4"
            dir="rtl"
            onClick={() => setShowStickyNoteModal(false)}
          >
            <div
              className="bg-white rounded-2xl shadow-2xl border border-gray-200 max-w-md w-full p-6 text-right"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-4 pb-3 border-b border-gray-100">
                <div className="flex items-center gap-2">
                  <span className="w-8 h-8 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center">
                    <FaFileAlt className="w-4 h-4" />
                  </span>
                  <div>
                    <h3 className="text-base font-bold text-gray-900">إضافة ملاحظة لاصقة</h3>
                    <p className="text-[11px] text-gray-500">
                      تظهر في أعلى ملف {isMaleProfile ? 'العامل' : 'العاملة'} بحد أقصى ملاحظتين ({stickyNotes.length}/{MAX_STICKY_NOTES})
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowStickyNoteModal(false)}
                  className="p-1 text-gray-400 hover:text-gray-700 cursor-pointer"
                >
                  <FaTimes />
                </button>
              </div>

              <form onSubmit={handleAddStickyNote} className="space-y-4">
                <div>
                  <textarea
                    value={stickyNoteText}
                    onChange={(e) => setStickyNoteText(e.target.value.slice(0, MAX_STICKY_NOTE_LENGTH))}
                    rows={4}
                    required
                    placeholder="اكتب الملاحظة اللاصقة هنا..."
                    className="w-full rounded-xl border border-amber-300 bg-amber-50/70 p-3 text-sm text-amber-950 focus:outline-none focus:ring-2 focus:ring-amber-400 resize-none"
                  />
                  <div className="mt-1 flex items-center justify-between text-[11px] text-gray-500">
                    <span>تُوثَّق تلقائياً في سجل الأنشطة</span>
                    <span dir="ltr" className="font-mono">
                      {stickyNoteText.length} / {MAX_STICKY_NOTE_LENGTH}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowStickyNoteModal(false)}
                    className="px-4 py-2 rounded-xl border border-gray-300 text-xs font-bold text-gray-700 hover:bg-gray-50 cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    disabled={savingStickyNote || !stickyNoteText.trim()}
                    className="px-4 py-2 rounded-xl bg-[#1A4D4F] text-white text-xs font-bold hover:bg-[#153e40] disabled:opacity-50 cursor-pointer"
                  >
                    {savingStickyNote ? 'جاري الحفظ...' : 'إضافة الملاحظة'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
      {/* Crop Modal - Simple Version with Sliders */}
      {cropModal.isOpen && (
        <div className="fixed inset-0 bg-black bg-opacity-80 flex items-center justify-center z-50" dir="rtl">
          <div className="bg-white rounded-xl shadow-2xl max-w-3xl w-full mx-4 overflow-hidden">
            {/* Header */}
            <div className="flex items-center justify-between p-4 bg-teal-800 text-white">
              <h2 className="text-xl font-bold inline-flex ">
                <ScissorOutlined/>
                {cropModal.fieldId === "Picture" ?  " قص الصورة الشخصية" : " قص صورة بالطول"}
              </h2>
              <button
                onClick={handleCloseCropModal}
                className="text-white hover:bg-teal-700 p-2 rounded-full transition-colors"
              >
                <FaTimes className="w-5 h-5" />
              </button>
            </div>

            {/* Image Preview with Crop Box */}
            <div className="p-6 bg-gray-900 flex justify-center items-center min-h-[350px]">
              <div className="relative inline-block">
                {/* The image */}
                <img
                  ref={previewImageRef}
                  src={cropModal.imageSrc}
                  alt="صورة للقص"
                  onLoad={handlePreviewImageLoad}
                  className="max-w-full max-h-[300px] block"
                  style={{ display: naturalSize.width > 0 ? 'block' : 'none' }}
                />
                
                {/* Dark overlay */}
                {naturalSize.width > 0 && (
                  <div 
                    className="absolute inset-0 bg-black bg-opacity-60 pointer-events-none"
                    style={{
                      clipPath: `polygon(
                        0% 0%, 0% 100%, 
                        ${cropBox.x}% 100%, 
                        ${cropBox.x}% ${cropBox.y}%, 
                        ${cropBox.x + cropBox.size}% ${cropBox.y}%, 
                        ${cropBox.x + cropBox.size}% ${cropBox.y + cropBox.size}%, 
                        ${cropBox.x}% ${cropBox.y + cropBox.size}%, 
                        ${cropBox.x}% 100%, 
                        100% 100%, 100% 0%
                      )`
                    }}
                  />
                )}
                
                {/* Crop box indicator */}
                {naturalSize.width > 0 && (
                  <div 
                    className="absolute border-4 border-white pointer-events-none"
                    style={{
                      left: `${cropBox.x}%`,
                      top: `${cropBox.y}%`,
                      width: `${cropBox.size}%`,
                      height: `${cropBox.size}%`,
                      boxShadow: '0 0 0 2px rgba(0,150,150,0.8), inset 0 0 20px rgba(255,255,255,0.1)'
                    }}
                  >
                    {/* Grid lines */}
                    <div className="absolute inset-0">
                      <div className="absolute top-1/3 left-0 right-0 border-t border-white border-dashed opacity-50"></div>
                      <div className="absolute top-2/3 left-0 right-0 border-t border-white border-dashed opacity-50"></div>
                      <div className="absolute left-1/3 top-0 bottom-0 border-r border-white border-dashed opacity-50"></div>
                      <div className="absolute left-2/3 top-0 bottom-0 border-r border-white border-dashed opacity-50"></div>
                    </div>
                  </div>
                )}
                
                {/* Loading state */}
                {naturalSize.width === 0 && (
                  <div className="flex flex-col items-center justify-center p-10 text-white">
                    <div className="w-12 h-12 border-4 border-white border-t-transparent rounded-full animate-spin mb-4"></div>
                    <p className="text-lg">جاري تحميل الصورة...</p>
                  </div>
                )}
              </div>
            </div>

            {/* Controls */}
            {naturalSize.width > 0 && (
              <div className="p-6 bg-gray-100 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {/* X Position - ltr so horizontal slider drags correctly in RTL page */}
                  <div dir="ltr" className="text-right">
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      الموضع الأفقي: {cropBox.x}%
                    </label>
                    <input
                      type="range"
                      min="0"
                      max={Math.max(0, 100 - cropBox.size)}
                      value={cropBox.x}
                      onChange={(e) => setCropBox(prev => ({ ...prev, x: Number(e.target.value) }))}
                      className="w-full h-2 bg-gray-300 rounded-lg appearance-none cursor-pointer accent-teal-600"
                    />
                  </div>
                  
                  {/* Y Position */}
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      الموضع الرأسي: {cropBox.y}%
                    </label>
                    <input
                      type="range"
                      min="0"
                      max={Math.max(0, 100 - cropBox.size)}
                      value={cropBox.y}
                      onChange={(e) => setCropBox(prev => ({ ...prev, y: Number(e.target.value) }))}
                      className="w-full h-2 bg-gray-300 rounded-lg appearance-none cursor-pointer accent-teal-600"
                    />
                  </div>
                  
                  {/* Size */}
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      حجم القص: {cropBox.size}%
                    </label>
                    <input
                      type="range"
                      min="20"
                      max="100"
                      value={cropBox.size}
                      onChange={(e) => {
                        const newSize = Number(e.target.value);
                        setCropBox(prev => ({
                          x: Math.min(prev.x, 100 - newSize),
                          y: Math.min(prev.y, 100 - newSize),
                          size: newSize
                        }));
                      }}
                      className="w-full h-2 bg-gray-300 rounded-lg appearance-none cursor-pointer accent-teal-600"
                    />
                  </div>
                </div>
                
                {/* Quick presets */}
                <div className="flex flex-wrap gap-2 justify-center pt-2">
                  <button
                    type="button"
                    onClick={() => setCropBox({ x: 0, y: 0, size: 100 })}
                    className="px-3 py-1 text-sm bg-gray-200 hover:bg-gray-300 rounded-lg transition-colors"
                  >
                    كامل الصورة
                  </button>
                  <button
                    type="button"
                    onClick={() => setCropBox({ x: 25, y: 25, size: 50 })}
                    className="px-3 py-1 text-sm bg-gray-200 hover:bg-gray-300 rounded-lg transition-colors"
                  >
                    وسط 50%
                  </button>
                  <button
                    type="button"
                    onClick={() => setCropBox({ x: 15, y: 15, size: 70 })}
                    className="px-3 py-1 text-sm bg-gray-200 hover:bg-gray-300 rounded-lg transition-colors"
                  >
                    وسط 70%
                  </button>
                  <button
                    type="button"
                    onClick={() => setCropBox({ x: 0, y: 0, size: 50 })}
                    className="px-3 py-1 text-sm bg-gray-200 hover:bg-gray-300 rounded-lg transition-colors"
                  >
                    أعلى يمين
                  </button>
                </div>
              </div>
            )}

            {/* Footer */}
            <div className="flex items-center justify-between gap-3 p-4 border-t border-gray-200 bg-white">
              <button
                onClick={handleCloseCropModal}
                className="px-6 py-2 text-gray-700 bg-gray-200 rounded-lg hover:bg-gray-300 transition-colors font-medium"
              >
                إلغاء
              </button>
              <button
                onClick={handleCropAndUpload}
                disabled={imageUploading[cropModal.fieldId!] || naturalSize.width === 0}
                className="px-8 py-2 bg-teal-600 text-white rounded-lg hover:bg-teal-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center gap-2 font-medium"
              >
                {imageUploading[cropModal.fieldId!] ? (
                  <>
                    <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    جاري الرفع...
                  </>
                ) : (
                  <>
                    <FaCheck className="w-4 h-4" />
                    قص وحفظ
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </Layout>
  );
}

export default HomeMaidInfo;