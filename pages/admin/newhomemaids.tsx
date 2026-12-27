import React, { useState, useRef, useEffect } from 'react';
import type { GetServerSideProps } from 'next';
import Head from 'next/head';
import { useRouter } from 'next/router';
import { FaUser, FaGraduationCap, FaBriefcase, FaTools, FaDollarSign, FaFileAlt, FaMagic } from 'react-icons/fa';
import { ArrowRight, Calendar, ChevronDown, RotateCcw, Save, Upload, Image as ImageIcon, Check } from 'lucide-react';
import { getCountryFlagUrl } from 'lib/flagHelper';
import Layout from 'example/containers/Layout';
import Style from 'styles/Home.module.css';
import { jwtDecode } from 'jwt-decode';
import prisma from 'pages/api/globalprisma';
import jsPDF from 'jspdf';

const PHONE_COUNTRY_PREFIXES: Array<{
  dial: string;
  country: string;
  label: string;
  aliases: string[];
}> = [
  { dial: '+966', country: 'Saudi Arabia', label: 'السعودية (+966)', aliases: ['saudi', 'السعودية'] },
  { dial: '+92', country: 'Pakistan', label: 'باكستان (+92)', aliases: ['pakistan', 'باكستان'] },
  { dial: '+91', country: 'India', label: 'الهند (+91)', aliases: ['india', 'الهند'] },
  { dial: '+63', country: 'Philippines', label: 'الفلبين (+63)', aliases: ['philippines', 'الفلبين', 'فلبين'] },
  { dial: '+880', country: 'Bangladesh', label: 'بنغلاديش (+880)', aliases: ['bangladesh', 'بنجلاديش', 'بنغلاديش'] },
  { dial: '+254', country: 'Kenya', label: 'كينيا (+254)', aliases: ['kenya', 'كينيا'] },
  { dial: '+251', country: 'Ethiopia', label: 'إثيوبيا (+251)', aliases: ['ethiopia', 'إثيوبيا', 'اثيوبيا'] },
  { dial: '+256', country: 'Uganda', label: 'أوغندا (+256)', aliases: ['uganda', 'أوغندا', 'اوغندا'] },
  { dial: '+94', country: 'Sri Lanka', label: 'سريلانكا (+94)', aliases: ['sri lanka', 'srilanka', 'سريلانكا', 'سيرلانكا'] },
  { dial: '+62', country: 'Indonesia', label: 'إندونيسيا (+62)', aliases: ['indonesia', 'إندونيسيا', 'اندونيسيا'] },
  { dial: '+977', country: 'Nepal', label: 'نيبال (+977)', aliases: ['nepal', 'نيبال'] },
  { dial: '+257', country: 'Burundi', label: 'بوروندي (+257)', aliases: ['burundi', 'بوروندي'] },
  { dial: '+255', country: 'Tanzania', label: 'تنزانيا (+255)', aliases: ['tanzania', 'تنزانيا'] },
  { dial: '+249', country: 'Sudan', label: 'السودان (+249)', aliases: ['sudan', 'السودان'] },
  { dial: '+20', country: 'Egypt', label: 'مصر (+20)', aliases: ['egypt', 'مصر'] },
  { dial: '+212', country: 'Morocco', label: 'المغرب (+212)', aliases: ['morocco', 'المغرب'] },
  { dial: '+967', country: 'Yemen', label: 'اليمن (+967)', aliases: ['yemen', 'اليمن'] },
  { dial: '+233', country: 'Ghana', label: 'غانا (+233)', aliases: ['ghana', 'غانا'] },
  { dial: '+234', country: 'Nigeria', label: 'نيجيريا (+234)', aliases: ['nigeria', 'نيجيريا'] },
  { dial: '+232', country: 'Sierra Leone', label: 'سيراليون (+232)', aliases: ['sierra leone', 'سيراليون'] },
  { dial: '+261', country: 'Madagascar', label: 'مدغشقر (+261)', aliases: ['madagascar', 'مدغشقر'] },
  { dial: '+84', country: 'Vietnam', label: 'فيتنام (+84)', aliases: ['vietnam', 'فيتنام'] },
];

interface Props {
  error?: string;
}

const AddWorkerForm: React.FC<Props> = ({ error }) => {
  const router = useRouter();

  // Pre-select gender when navigated from Male/Female workers directory (?gender=male|female)
  useEffect(() => {
    if (!router.isReady) return;
    const g = String(router.query.gender || '').toLowerCase();
    if (g === 'male' || g === 'female') {
      setFormData((prev) => ({ ...prev, gender: g }));
    }
  }, [router.isReady, router.query.gender]);
  const [allOffices, setAllOffices] = useState<Array<{ office: string; Country?: string }>>([]);
  const [filteredOffices, setFilteredOffices] = useState<Array<{ office: string; Country?: string }>>([]);
  const [fileNames, setFileNames] = useState<{ [key: string]: string }>({
  Picture: '',
  FullPicture: '',
});
const [professions, setProfessions] = useState<Array<{ id: number; name: string; gender?: string | null }>>([]);

  const [formData, setFormData] = useState({
    name: '',
    gender: 'female',
    religion: '',
    professionId: '', // Added professionId here
    nationality: '',
    maritalStatus: '',
    age: '',
    passport: '',
    mobile: '',
    weight: '',
    height: '',
    children: '', 
    BabySitterLevel: '',
    passportStart: '',
    passportEnd: '',
    educationLevel: '',
    arabicLevel: '',
    englishLevel: '',
    experienceField: '',
    experienceYears: '',
    salary: '',
    officeName: '',
    cookingLevel: '',
    washingLevel: '',
    ironingLevel: '',
    cleaningLevel: '',
    sewingLevel: '',
    childcareLevel: '',
    elderlycareLevel: '',
    skills: {
      washing: '',
      ironing: '',
      cleaning: '',
      cooking: '',
      sewing: '',
      childcare: '',
      elderlycare: '',
    },
    Picture: '',
    FullPicture: '',
  });
  const [errors, setErrors] = useState<{ [key: string]: string }>({});
  const [fileUploaded, setFileUploaded] = useState<{ [key: string]: boolean }>({
    Picture: false,
    FullPicture: false,
  });
  const [showModal, setShowModal] = useState(!!error);
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [showErrorModal, setShowErrorModal] = useState(false);
  const [modalMessage, setModalMessage] = useState('');
  const [createdWorkerId, setCreatedWorkerId] = useState<number | null>(null);
  const [duplicatePassportWorker, setDuplicatePassportWorker] = useState<{
    id: number;
    name: string;
    passport: string;
  } | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [nationalities, setNationalities] = useState<Array<{ id: number; Country: string }>>([]);
  const [nationalityMenuOpen, setNationalityMenuOpen] = useState(false);
  const nationalityMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!nationalityMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (nationalityMenuRef.current && !nationalityMenuRef.current.contains(e.target as Node)) {
        setNationalityMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [nationalityMenuOpen]);

  // الجنسيات التي لها مكاتب خارجية فعلية فقط
  const activeOfficeCountries = React.useMemo(() => {
    const map = new Map<string, number>();
    allOffices.forEach((o) => {
      const c = (o.Country || '').trim();
      if (c) map.set(c, (map.get(c) || 0) + 1);
    });
    return Array.from(map.entries())
      .map(([country, officeCount]) => ({ country, officeCount }))
      .sort((a, b) => a.country.localeCompare(b.country));
  }, [allOffices]);

  // تحديد كود الدولة الافتراضي لرقم الجوال تلقائياً حسب الجنسية المختارة
  const [phoneDialCode, setPhoneDialCode] = useState<string>('+966');
  const [phoneLocalNumber, setPhoneLocalNumber] = useState<string>('');
  const [phoneDialMenuOpen, setPhoneDialMenuOpen] = useState<boolean>(false);
  const phoneDialDropdownRef = useRef<HTMLDivElement>(null);

  // قائمة بادئات الجوال مقتصرة على السعودية + البلدان المتوفرة فعلياً في النظام فقط
  const activePhonePrefixes = React.useMemo(() => {
    if (activeOfficeCountries.length === 0) return PHONE_COUNTRY_PREFIXES;
    const countryNames = activeOfficeCountries.map((c) => c.country.toLowerCase());
    return PHONE_COUNTRY_PREFIXES.filter((p) => {
      if (p.dial === '+966' || p.dial === phoneDialCode) return true;
      return countryNames.some((cn) => p.aliases.some((a) => cn.includes(a)));
    });
  }, [activeOfficeCountries, phoneDialCode]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (phoneDialDropdownRef.current && !phoneDialDropdownRef.current.contains(e.target as Node)) {
        setPhoneDialMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    const low = String(formData.nationality || '').toLowerCase().trim();
    if (!low) return;
    const matched = PHONE_COUNTRY_PREFIXES.find((p) => p.aliases.some((a) => low.includes(a)));
    if (matched) {
      setPhoneDialCode(matched.dial);
      if (phoneLocalNumber.trim()) {
        setFormData((prev) => ({ ...prev, mobile: `${matched.dial}${phoneLocalNumber.trim()}` }));
      }
    }
  }, [formData.nationality]);

  // فحص مبكر لتكرار رقم الجواز أثناء الإدخال
  useEffect(() => {
    const cleaned = (formData.passport || '').trim();
    if (cleaned.length < 4) {
      setDuplicatePassportWorker(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/homemaid/check-passport?passport=${encodeURIComponent(cleaned)}`);
        if (!res.ok || cancelled) return;
        const json = await res.json();
        if (!cancelled) {
          setDuplicatePassportWorker(json.exists && json.worker ? json.worker : null);
        }
      } catch {
        if (!cancelled) setDuplicatePassportWorker(null);
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [formData.passport]);

  const handleSelectNationality = (countryVal: string) => {
    const filtered = allOffices.filter((office) => {
      if (!countryVal) return true;
      return (office.Country || '').toLowerCase().trim() === countryVal.toLowerCase().trim();
    });
    setFilteredOffices(filtered);

    const currentOffice = allOffices.find((off) => off.office === formData.officeName);
    const keepOffice =
      currentOffice &&
      (currentOffice.Country || '').toLowerCase().trim() === countryVal.toLowerCase().trim();

    // تحديث بادئة وعلم رقم الجوال فوراً لتطابق الدولة المختارة
    const lowCountry = String(countryVal || '').toLowerCase().trim();
    const matchedDial = PHONE_COUNTRY_PREFIXES.find((p) =>
      p.aliases.some((a) => lowCountry.includes(a))
    );
    if (matchedDial) {
      setPhoneDialCode(matchedDial.dial);
    }

    setFormData((prev) => ({
      ...prev,
      nationality: countryVal,
      officeName: keepOffice ? prev.officeName : '',
      ...(matchedDial && phoneLocalNumber.trim()
        ? { mobile: `${matchedDial.dial}${phoneLocalNumber.trim()}` }
        : {}),
    }));
    setErrors((prev) => ({ ...prev, nationality: '' }));
    setNationalityMenuOpen(false);
  };

  const isMale = formData.gender === 'male';

  const filteredProfessions = React.useMemo(() => {
    const target = isMale ? 'male' : 'female';
    const matching = professions.filter((p) => {
      const g = String(p.gender || '').toLowerCase().trim();
      if (!g) return true;
      return g === target;
    });
    return matching.length > 0 ? matching : professions;
  }, [professions, isMale]);

  const maritalStatusOptionsForGender = isMale
    ? ['Single - أعزب', 'Married - متزوج', 'Divorced - مطلق']
    : ['Single - عازبة', 'Married - متزوجة', 'Divorced - مطلقة'];

  const fileInputRefs = {
    Picture: useRef<HTMLInputElement>(null),
    FullPicture: useRef<HTMLInputElement>(null),
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { id, value } = e.target;
    // Filter to only allow letters (English and Arabic) and spaces for name field
    let filteredValue = value;
    if (id === 'name') {
      filteredValue = value.replace(/[^a-zA-Z\u0600-\u06FF\s]/g, '');
    }
    // Filter to only allow letters (English) and numbers for passport field - no symbols
    if (id === 'passport') {
      filteredValue = value.replace(/[^a-zA-Z0-9]/g, '');
    }
    
    // إذا تم تغيير الجنسية، قم بتصفية المكاتب وإعادة تعيين المكتب المختار إذا لزم الأمر
    if (id === 'nationality') {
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
          setFormData((prev) => ({ ...prev, [id]: filteredValue, officeName: '' }));
        } else {
          setFormData((prev) => ({ ...prev, [id]: filteredValue }));
        }
      } else {
        setFormData((prev) => ({ ...prev, [id]: filteredValue }));
      }
    } else if (id === 'gender') {
      const nextIsMale = filteredValue === 'male';
      const currentProf = professions.find((p) => String(p.id) === String(formData.professionId));
      const keepProf = !currentProf?.gender || currentProf.gender === filteredValue;
      const ms = formData.maritalStatus;
      let nextMarital = ms;
      if (ms.startsWith('Single')) nextMarital = nextIsMale ? 'Single - أعزب' : 'Single - عازبة';
      else if (ms.startsWith('Married')) nextMarital = nextIsMale ? 'Married - متزوج' : 'Married - متزوجة';
      else if (ms.startsWith('Divorced')) nextMarital = nextIsMale ? 'Divorced - مطلق' : 'Divorced - مطلقة';
      setFormData((prev) => ({
        ...prev,
        gender: filteredValue,
        professionId: keepProf ? prev.professionId : '',
        maritalStatus: nextMarital,
      }));
    } else if (id === 'professionId') {
      const selectedProf = professions.find(p => p.id === parseInt(value));
      const profGender = selectedProf?.gender === 'male' || selectedProf?.gender === 'female' ? selectedProf.gender : null;
      setFormData((prev) => ({
        ...prev,
        professionId: filteredValue,
        ...(profGender ? { gender: profGender } : {}),
      }));
      if (profGender) {
        setErrors((prev) => ({ ...prev, gender: '' }));
      }
    } else {
      setFormData((prev) => ({ ...prev, [id]: filteredValue }));
    }
    setErrors((prev) => ({ ...prev, [id]: '' }));
  };

  const handlePhoneLocalChange = (raw: string) => {
    const digits = raw.replace(/[^0-9]/g, '');
    setPhoneLocalNumber(digits);
    setFormData((prev) => ({ ...prev, mobile: digits ? `${phoneDialCode}${digits}` : '' }));
    setErrors((prev) => ({ ...prev, mobile: '' }));
  };

  const handleSelectDialCode = (dial: string) => {
    setPhoneDialCode(dial);
    setPhoneDialMenuOpen(false);
    setFormData((prev) => ({
      ...prev,
      mobile: phoneLocalNumber ? `${dial}${phoneLocalNumber}` : '',
    }));
    setErrors((prev) => ({ ...prev, mobile: '' }));
  };

  const handleSkillChange = (skill: string, value: string) => {
    setFormData((prev) => ({
      ...prev,
      skills: { ...prev.skills, [skill]: value },
    }));
    setErrors((prev) => ({ ...prev, [`skill-${skill}`]: '' }));
  };

  const allowedHomemaidImageTypes = ['image/jpeg', 'image/png', 'image/webp'];

const uploadHomemaidImageFile = async (
  file: File,
  fieldId: 'Picture' | 'FullPicture',
  type: 'profile' | 'full'
) => {
  if (!allowedHomemaidImageTypes.includes(file.type)) {
    setErrors((prev) => ({ ...prev, [fieldId]: 'نوع الصورة غير مدعوم (JPEG و PNG و WEBP فقط)' }));
    setFileUploaded((prev) => ({ ...prev, [fieldId]: false }));
    setFileNames((prev) => ({ ...prev, [fieldId]: '' }));
    setFormData((prev) => ({ ...prev, [fieldId]: '' }));
    return;
  }

  // عرض معاينة فورية للصورة قبل الرفع
  const previewUrl = URL.createObjectURL(file);
  setFormData((prev) => ({ ...prev, [fieldId]: previewUrl }));
  setFileNames((prev) => ({ ...prev, [fieldId]: file.name || `pasted-${type}.png` }));
  setErrors((prev) => ({ ...prev, [fieldId]: '' }));

  try {
    const res = await fetch(`/api/upload-homemaid-image?type=${type}`);
    if (!res.ok) {
      throw new Error('فشل في الحصول على رابط رفع الصورة');
    }

    const { url, filePath } = await res.json();

    const uploadRes = await fetch(url, {
      method: 'PUT',
      body: file,
      headers: {
        'Content-Type': file.type || 'image/png',
        'x-amz-acl': 'public-read',
      },
    });

    if (!uploadRes.ok) {
      throw new Error('فشل في رفع الصورة');
    }

    // تحديث الرابط بعد الرفع الناجح
    URL.revokeObjectURL(previewUrl);
    setFormData((prev) => ({ ...prev, [fieldId]: filePath }));
    setErrors((prev) => ({ ...prev, [fieldId]: '' }));
    setFileUploaded((prev) => ({ ...prev, [fieldId]: true }));

    const ref = fileInputRefs[fieldId];
    if (ref?.current) {
      ref.current.value = '';
    }
  } catch (error: any) {
    console.error('Error uploading homemaid image:', error);
    URL.revokeObjectURL(previewUrl);
    setErrors((prev) => ({ ...prev, [fieldId]: error.message || 'حدث خطأ أثناء رفع الصورة' }));
    setFileUploaded((prev) => ({ ...prev, [fieldId]: false }));
    setFileNames((prev) => ({ ...prev, [fieldId]: '' }));
    setFormData((prev) => ({ ...prev, [fieldId]: '' }));
  }
};

const handleHomemaidImageChange = async (
  e: React.ChangeEvent<HTMLInputElement>,
  fieldId: 'Picture' | 'FullPicture',
  type: 'profile' | 'full'
) => {
  const files = e.target.files;
  if (!files || files.length === 0) {
    setErrors((prev) => ({ ...prev, [fieldId]: 'لم يتم اختيار صورة' }));
    setFileUploaded((prev) => ({ ...prev, [fieldId]: false }));
    setFileNames((prev) => ({ ...prev, [fieldId]: '' }));
    setFormData((prev) => ({ ...prev, [fieldId]: '' }));
    return;
  }
  await uploadHomemaidImageFile(files[0], fieldId, type);
};

// لصق صورة مباشرة من الحافظة عند الضغط على زر "لصق صورة"
const handlePasteImageFromClipboard = async (
  fieldId: 'Picture' | 'FullPicture',
  type: 'profile' | 'full'
) => {
  try {
    if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
      setErrors((prev) => ({
        ...prev,
        [fieldId]: 'المتصفح لا يدعم القراءة المباشرة — اضغط Ctrl+V للصق الصورة مباشرة',
      }));
      return;
    }
    const items = await navigator.clipboard.read();
    for (const item of items) {
      const imgType = item.types.find((t) => t.startsWith('image/'));
      if (imgType) {
        const blob = await item.getType(imgType);
        const ext = imgType.includes('jpeg') ? 'jpg' : imgType.includes('webp') ? 'webp' : 'png';
        const pastedFile = new File([blob], `pasted-${type}-${Date.now()}.${ext}`, {
          type: imgType,
        });
        await uploadHomemaidImageFile(pastedFile, fieldId, type);
        return;
      }
    }
    setErrors((prev) => ({ ...prev, [fieldId]: 'لا توجد صورة منسوخة في الحافظة حالياً' }));
  } catch {
    setErrors((prev) => ({
      ...prev,
      [fieldId]: 'يرجى السماح بالوصول للحافظة أو الضغط على Ctrl+V للصق الصورة مباشرة',
    }));
  }
};

// دعم اللصق السريع بـ Ctrl+V في أي مكان داخل الصفحة لرفع الصورة الشخصية (أو الطولية إن كانت الشخصية مرفوعة)
useEffect(() => {
  const onPaste = (e: ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith('image/')) {
        const pastedFile = items[i].getAsFile();
        if (pastedFile) {
          e.preventDefault();
          const targetField: 'Picture' | 'FullPicture' =
            formData.Picture && !formData.FullPicture ? 'FullPicture' : 'Picture';
          const targetType: 'profile' | 'full' = targetField === 'Picture' ? 'profile' : 'full';
          uploadHomemaidImageFile(pastedFile, targetField, targetType);
          break;
        }
      }
    }
  };
  window.addEventListener('paste', onPaste);
  return () => window.removeEventListener('paste', onPaste);
}, [formData.Picture, formData.FullPicture]);
  const handleButtonClick = (fileId: string) => {
    const ref = fileInputRefs[fileId as keyof typeof fileInputRefs];
    if (ref && ref.current) {
      ref.current.click();
    } else {
      console.error(`Reference for ${fileId} is not defined or has no current value`);
      setErrors((prev) => ({ ...prev, [fileId]: 'خطأ في تحديد حقل الملف' }));
    }
  };

  const generatePDF = async () => {
    const doc = new jsPDF();
    try {
          // تحميل خط Amiri بشكل صحيح
      const response = await fetch('/fonts/Amiri-Regular.ttf');
      if (!response.ok) throw new Error('Failed to fetch font');
      const fontBuffer = await response.arrayBuffer();
      const fontBytes = new Uint8Array(fontBuffer);
      const fontBase64 = Buffer.from(fontBytes).toString('base64');
      doc.addFileToVFS('Amiri-Regular.ttf', fontBase64);
      doc.addFont('Amiri-Regular.ttf', 'Amiri', 'normal');
      doc.setFont('Amiri', 'normal');
    } catch (error) {
      console.error('Error loading Amiri font:', error);
      setModalMessage('خطأ في تحميل الخط العربي');
      setShowErrorModal(true);
      return;
    }
    doc.setFontSize(12);
    
    doc.text('بيانات العاملة', 190, 10, { align: 'right' });
    doc.text(`الاسم: ${formData.name}`, 190, 20, { align: 'right' });
    doc.text(`الجنسية: ${formData.nationality}`, 190, 30, { align: 'right' });
    doc.text(`الديانة: ${formData.religion}`, 190, 40, { align: 'right' });
    doc.text(`الحالة الاجتماعية: ${formData.maritalStatus}`, 190, 50, { align: 'right' });
    doc.text(`تاريخ الميلاد: ${formData.age}`, 190, 60, { align: 'right' });
    doc.text(`رقم الجواز: ${formData.passport}`, 190, 70, { align: 'right' });
    doc.text(`رقم الجوال: ${formData.mobile}`, 190, 80, { align: 'right' });
    doc.text(`بداية الجواز: ${formData.passportStart}`, 190, 90, { align: 'right' });
    doc.text(`نهاية الجواز: ${formData.passportEnd}`, 190, 100, { align: 'right' });
    doc.text(`مستوى التعليم: ${formData.educationLevel}`, 190, 110, { align: 'right' });
    doc.text(`اللغة العربية: ${formData.arabicLevel}`, 190, 120, { align: 'right' });
    doc.text(`اللغة الإنجليزية: ${formData.englishLevel}`, 190, 130, { align: 'right' });
    doc.text(`الخبرة: ${formData.experienceField}`, 190, 140, { align: 'right' });
    doc.text(`سنوات الخبرة: ${formData.experienceYears}`, 190, 150, { align: 'right' });
    doc.text(`الراتب: ${formData.salary}`, 190, 160, { align: 'right' });
    doc.text(`اسم المكتب: ${formData.officeName}`, 190, 170, { align: 'right' });
    doc.text(`مهارات الطبخ: ${formData.cookingLevel}`, 190, 180, { align: 'right' });
    doc.text(`مهارات الغسيل: ${formData.washingLevel}`, 190, 190, { align: 'right' });
    doc.text(`مهارات الكوي: ${formData.ironingLevel}`, 190, 200, { align: 'right' });
    doc.text(`مهارات التنظيف: ${formData.cleaningLevel}`, 190, 210, { align: 'right' });
    doc.text(`مهارات الخياطة: ${formData.sewingLevel}`, 190, 220, { align: 'right' });
    doc.text(`مهارات العناية بالأطفال: ${formData.childcareLevel}`, 190, 230, { align: 'right' });
    doc.text(`مهارات رعاية كبار السن: ${formData.elderlycareLevel}`, 190, 240, { align: 'right' });

    doc.save('worker_details.pdf');
  };

  const validateForm = () => {
    const newErrors: { [key: string]: string } = {};
    const today = new Date();

    const requiredFields: Array<{ id: keyof typeof formData; label: string }> = [
      { id: 'name', label: 'الاسم' },
      { id: 'gender', label: 'الجنس' },
      { id: 'religion', label: 'الديانة' },
      { id: 'professionId', label: 'المهنة' },
      { id: 'nationality', label: 'الجنسية' },
      { id: 'maritalStatus', label: 'الحالة الاجتماعية' },
      { id: 'age', label: 'العمر' },
      { id: 'passport', label: 'رقم جواز السفر' },
      { id: 'passportStart', label: 'بداية الجواز' },
      { id: 'passportEnd', label: 'نهاية الجواز' },
      { id: 'educationLevel', label: 'مستوى التعليم' },
      { id: 'officeName', label: 'اسم المكتب' },
      { id: 'salary', label: 'الراتب' },
    ];

    if (!isMale) {
      requiredFields.push(
        { id: 'weight', label: 'الوزن' },
        { id: 'height', label: 'الطول' },
        { id: 'cookingLevel', label: 'الطبخ' },
        { id: 'washingLevel', label: 'الغسيل' },
        { id: 'ironingLevel', label: 'الكوي' },
        { id: 'cleaningLevel', label: 'التنظيف' },
        { id: 'sewingLevel', label: 'الخياطة' },
        { id: 'childcareLevel', label: 'العناية بالأطفال' },
        { id: 'elderlycareLevel', label: 'رعاية كبار السن' },
        { id: 'BabySitterLevel', label: 'العناية بالرضع' }
      );
    }

    requiredFields.forEach((field) => {
      if (!formData[field.id]) {
        newErrors[field.id] = `${field.label} مطلوب`;
      }
    });

    if (formData.name && !/^[a-zA-Z\s\u0600-\u06FF]{2,}$/.test(formData.name)) {
      newErrors.name = 'الاسم يجب أن يحتوي على حروف فقط وأكثر من حرفين';
    }

   // السماح بالحروف العربية والإنجليزية والمسافات والشرطة (-)
    if (formData.nationality && !/^[a-zA-Z\s\u0600-\u06FF-]+$/.test(formData.nationality)) {
      newErrors.nationality = 'الجنسية يجب أن تحتوي على حروف فقط';
    }

    if (formData.passport) {
      if (!/^[a-zA-Z0-9]{6,20}$/.test(formData.passport)) {
        newErrors.passport = 'رقم جواز السفر يجب أن يكون بين 6-20 حرفًا ورقمًا';
      } else if (!/[a-zA-Z]/.test(formData.passport)) {
        newErrors.passport = 'رقم جواز السفر يجب أن يحتوي على حرف واحد على الأقل';
      }
    }

    if (formData.mobile) {
      const localDigits = phoneLocalNumber.replace(/[^0-9]/g, '');
      if (localDigits.length < 7 || localDigits.length > 12) {
        newErrors.mobile = 'رقم الجوال يجب أن يتكون من 7 إلى 12 رقماً (بدون كود الدولة)';
      }
    }

    if (formData.age) {
      const ageDate = new Date(formData.age);
      let age = today.getFullYear() - ageDate.getFullYear();
      const monthDiff = today.getMonth() - ageDate.getMonth();
      if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < ageDate.getDate())) {
        age--;
      }
      if (age < 16 || age > 100) {
        newErrors.age = 'العمر يجب أن يكون بين 16 و100 سنة';
      }
    }

    if (formData.passportStart && formData.passportEnd) {
      const startDate = new Date(formData.passportStart);
      const endDate = new Date(formData.passportEnd);
      if (startDate >= endDate) {
        newErrors.passportEnd = 'تاريخ نهاية الجواز يجب أن يكون بعد تاريخ البداية';
      }
      if (endDate < today) {
        newErrors.passportEnd = 'جواز السفر منتهي الصلاحية';
      }
    }

    if (formData.salary && (isNaN(Number(formData.salary)) || Number(formData.salary) <= 0)) {
      newErrors.salary = 'الراتب يجب أن يكون رقمًا إيجابيًا';
    }
    // ✨ الإضافات الجديدة للتحقق:
    if (formData.weight && (isNaN(Number(formData.weight)) || Number(formData.weight) <= 0)) {
      newErrors.weight = 'الوزن يجب أن يكون رقمًا صحيحًا';
    }
    if (formData.height && (isNaN(Number(formData.height)) || Number(formData.height) <= 0)) {
      newErrors.height = 'الطول يجب أن يكون رقمًا صحيحًا';
    }
    if (formData.children && isNaN(Number(formData.children))) {
      newErrors.children = 'عدد الأطفال يجب أن يكون رقمًا';
    }

    // التحقق من أن صورة الوجه مطلوبة
    if (!formData.Picture || !fileUploaded.Picture) {
      newErrors.Picture = 'صورة الوجه إجبارية';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const fetchOffices = async () => {
    try {
      const response = await fetch('/api/office_list');
      const data = await response.json();
      const officesList = data.finder || [];
      setAllOffices(officesList);
      setFilteredOffices(officesList); // في البداية، اعرض كل المكاتب
    } catch (error) {
      console.error('Error fetching offices:', error);
    }
  };
      // دالة جلب الجنسيات من الـ API
  const fetchNationalities = async () => {
    try {
      const res = await fetch('/api/nationalities');
      if (res.ok) {
        const data = await res.json();
        // التأكد من وجود المصفوفة في الاستجابة
        if (data && Array.isArray(data.nationalities)) {
          setNationalities(data.nationalities);
        }
      }
    } catch (error) {
      console.error('Error fetching nationalities:', error);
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

  const handleSubmit = async () => {
    if (!validateForm()) {
      setModalMessage('يرجى تصحيح الأخطاء في النموذج قبل الإرسال');
      setShowErrorModal(true);
      return;
    }

    setIsLoading(true);
    try {
      const payload = {
        ...formData,
        weight: formData.weight ? parseInt(formData.weight) : null,
        height: formData.height ? parseInt(formData.height) : null,
        children: formData.children ? parseInt(formData.children) : null,
        professionId: formData.professionId ? parseInt(formData.professionId) : null,
      };
      const response = await fetch('/api/newhomemaids', {
        method: 'POST',
        body: JSON.stringify(payload),
        headers: { 'Content-Type': 'application/json' },
      });

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      const result = await response.json();
      console.log('API response:', result);
      const newId = result?.id || result?.homemaid?.id || result?.data?.id || null;
      setCreatedWorkerId(newId ? Number(newId) : null);
      setDuplicatePassportWorker(null);
      setFormData({
        name: '',
        gender: 'female',
        religion: '',
        nationality: '',
        maritalStatus: '',
        age: '',
        passport: '',
        mobile: '',
        weight: '',
         height: '',
         children: '',
         BabySitterLevel: '',
        passportStart: '',
        passportEnd: '',
        educationLevel: '',
        arabicLevel: '',
        englishLevel: '',
        experienceField: '',
        experienceYears: '',
        salary: '',
        officeName: '',
        cookingLevel: '',
        washingLevel: '',
        ironingLevel: '',
        cleaningLevel: '',
        sewingLevel: '',
        childcareLevel: '',
        elderlycareLevel: '',
        skills: {
          washing: '',
          ironing: '',
          cleaning: '',
          cooking: '',
          sewing: '',
          childcare: '',
          elderlycare: '',
        },
        Picture: '',
        FullPicture: '',
        professionId: '',
      });
      setPhoneLocalNumber('');
      setPhoneDialCode('+966');
      setFileUploaded({
        Picture: false,
        FullPicture: false,
      });
      if (fileInputRefs.Picture.current) fileInputRefs.Picture.current.value = '';
      if (fileInputRefs.FullPicture.current) fileInputRefs.FullPicture.current.value = '';
      setFileNames({
        Picture: '',
        FullPicture: '',
      });
      setErrors({});
      setModalMessage(isMale ? 'تمت إضافة العامل بنجاح!' : 'تمت إضافة العاملة بنجاح!');
      setShowSuccessModal(true);
    } catch (error) {
      console.error('Error submitting form:', error);
      setModalMessage('حدث خطأ أثناء إرسال البيانات. حاول مرة أخرى.');
      setShowErrorModal(true);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!error) {
      fetchOffices();
      fetchNationalities();
      fetchProfessions();
    }
  }, [error]);

  // --- قوائم الخيارات الموحدة ---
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
    "Divorced - مطلقة"
  ];

  const religionOptions = [
    "Islam - الإسلام",
    "Non-Muslim - غير مسلم"
  ];

  // --- دالة معالجة تغيير الخبرة (تلقائية السنوات) ---
  const handleExperienceChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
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
        autoYears = "";
    }

    setFormData((prev) => ({
      ...prev,
      experienceField: selectedExperience, // تخزين مستوى الخبرة
      experienceYears: autoYears,          // تخزين السنوات تلقائياً
    }));
    setErrors((prev) => ({ ...prev, experienceField: '' }));
  };

  return (
    <Layout>
      <div className={`min-h-screen ${Style['tajawal-regular']}`}>
        <Head>
          <title>إضافة عاملة</title>
          <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        </Head>
        {/* Loading Modal */}
        {isLoading && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
            <div className="bg-white p-6 rounded-lg shadow-lg flex items-center">
              <svg
                className="animate-spin h-8 w-8 text-teal-800"
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
              >
                <circle
                  className="opacity-25"
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  strokeWidth="4"
                  fill="none"
                ></circle>
                <path
                  className="opacity-75"
                  fill="currentColor"
                  d="M4 12a8 8 0 1 1 8 8 8 8 0 0 1-8-8z"
                ></path>
              </svg>
              <span className="mr-4 text-lg font-semibold text-teal-800">
                جاري الإرسال...
              </span>
            </div>
          </div>
        )}

        {showModal && error && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
            <div className="bg-white rounded-lg p-6 max-w-md w-full text-center">
              <h2 className="text-xl font-semibold text-red-600 mb-4">خطأ</h2>
              <p className="text-gray-700 mb-6">{error}</p>
              <button
                className="bg-teal-800 text-white px-4 py-2 rounded-md"
                onClick={() => (window.location.href = '/admin/home')}
              >
                العودة إلى الصفحة الرئيسية
              </button>
            </div>
          </div>
        )}
   
        {/* Success Modal */}
        {showSuccessModal && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
            <div className="bg-white rounded-lg p-6 max-w-md w-full text-center">
              <div className="mb-4">
                <div className="mx-auto flex items-center justify-center h-12 w-12 rounded-full bg-green-100">
                  <svg className="h-6 w-6 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7"></path>
                  </svg>
                </div>
              </div>
              <h2 className="text-xl font-semibold text-green-600 mb-4">نجح!</h2>
              <p className="text-gray-700 mb-6">{modalMessage}</p>
              <div className="flex items-center justify-center gap-2.5">
                {createdWorkerId && (
                  <button
                    type="button"
                    className="bg-[#1A4D4F] text-white px-4 py-2 rounded-lg text-sm font-bold hover:bg-[#164044] transition-colors cursor-pointer"
                    onClick={() => router.push(`/admin/homemaidinfo?id=${createdWorkerId}`)}
                  >
                    {isMale ? 'فتح ملف العامل الآن' : 'فتح ملف العاملة الآن'}
                  </button>
                )}
                <button
                  type="button"
                  className="border border-gray-300 bg-white text-gray-700 px-4 py-2 rounded-lg text-sm font-semibold hover:bg-gray-50 transition-colors cursor-pointer"
                  onClick={() => {
                    setShowSuccessModal(false);
                    setCreatedWorkerId(null);
                  }}
                >
                  {isMale ? 'إضافة عامل آخر' : 'إضافة عاملة أخرى'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Error Modal */}
        {showErrorModal && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
            <div className="bg-white rounded-lg p-6 max-w-md w-full text-center">
              <div className="mb-4">
                <div className="mx-auto flex items-center justify-center h-12 w-12 rounded-full bg-red-100">
                  <svg className="h-6 w-6 text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12"></path>
                  </svg>
                </div>
              </div>
              <h2 className="text-xl font-semibold text-red-600 mb-4">خطأ</h2>
              <p className="text-gray-700 mb-6">{modalMessage}</p>
              <button
                className="bg-teal-800 text-white px-4 py-2 rounded-md hover:bg-teal-900"
                onClick={() => setShowErrorModal(false)}
              >
                موافق
              </button>
            </div>
          </div>
        )}
        {!error && (
          <main className="w-full min-h-screen bg-[#F5F7F9] px-4 sm:px-6 py-5 font-tajawal" dir="rtl">
            <div className="w-full space-y-5">
              {/* Unified Branded Top Header */}
              <div className="bg-white rounded-2xl border border-gray-200 shadow-xs px-5 py-4 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => router.back()}
                    title="العودة للقائمة"
                    className="w-9 h-9 rounded-xl border border-gray-200 bg-white text-gray-600 hover:text-[#1A4D4F] hover:border-[#1A4D4F]/40 hover:bg-teal-50/50 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                  >
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <div className="w-10 h-10 rounded-xl bg-[#1A4D4F]/10 border border-[#1A4D4F]/20 text-[#1A4D4F] flex items-center justify-center shrink-0">
                    <FaUser className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h1 className="text-lg sm:text-xl font-bold text-gray-900 truncate">
                      {isMale ? 'إضافة عامل استقدام يدوياً' : 'إضافة عاملة استقدام يدوياً'}
                    </h1>
                    <p className="text-xs text-gray-500 mt-0.5 truncate">
                      أدخل البيانات في البطاقات أدناه — الحقول المميزة بعلامة <span className="text-red-500 font-bold">*</span> مطلوبة للحفظ.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setFormData({
                        name: '',
                        gender: isMale ? 'male' : 'female',
                        religion: '',
                        nationality: '',
                        maritalStatus: '',
                        age: '',
                        passport: '',
                        mobile: '',
                        weight: '',
                        height: '',
                        children: '',
                        BabySitterLevel: '',
                        passportStart: '',
                        passportEnd: '',
                        educationLevel: '',
                        arabicLevel: '',
                        englishLevel: '',
                        experienceField: '',
                        experienceYears: '',
                        salary: '',
                        officeName: '',
                        cookingLevel: '',
                        washingLevel: '',
                        ironingLevel: '',
                        cleaningLevel: '',
                        sewingLevel: '',
                        childcareLevel: '',
                        elderlycareLevel: '',
                        skills: {
                          washing: '',
                          ironing: '',
                          cleaning: '',
                          cooking: '',
                          sewing: '',
                          childcare: '',
                          elderlycare: '',
                        },
                        Picture: '',
                        FullPicture: '',
                        professionId: '',
                      });
                      setFileUploaded({ Picture: false, FullPicture: false });
                      setFileNames({ Picture: '', FullPicture: '' });
                      setPhoneLocalNumber('');
                      setPhoneDialCode('+966');
                      if (fileInputRefs.Picture.current) fileInputRefs.Picture.current.value = '';
                      if (fileInputRefs.FullPicture.current) fileInputRefs.FullPicture.current.value = '';
                      setErrors({});
                    }}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-gray-200 bg-white text-xs font-semibold text-gray-600 hover:bg-gray-50 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>إعادة ضبط</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => router.push(`/admin/pdf-processor?gender=${formData.gender}&contractType=recruitment`)}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-[#1A4D4F]/30 bg-teal-50/70 text-[#1A4D4F] text-xs font-bold hover:bg-teal-100/70 transition-colors cursor-pointer"
                  >
                    <span className="px-1.5 py-0.5 rounded bg-[#1A4D4F] text-white text-[10px] font-extrabold">AI</span>
                    <span>الإضافة بالذكاء الاصطناعي</span>
                  </button>
                </div>
              </div>

              {/* 2-Column Studio Form */}
              <form dir="rtl" onSubmit={(e) => e.preventDefault()} className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* Right Sticky Sidebar: Worker Photos */}
                <div className="lg:col-span-3 lg:sticky lg:top-5 space-y-4">
                  <div className="bg-white rounded-2xl border border-gray-200 shadow-xs p-4 space-y-4">
                    <div className="pb-2.5 border-b border-gray-100">
                      <h2 className="text-sm font-bold text-gray-900">صور {isMale ? 'العامل' : 'العاملة'}</h2>
                      <p className="text-[11px] text-gray-500 mt-0.5">الصورة الشخصية إلزامية بصيغة JPG أو PNG</p>
                    </div>

                    {[
                      { id: 'Picture' as const, label: 'الصورة الشخصية', required: true, heightClass: 'h-60 object-cover object-top' },
                      { id: 'FullPicture' as const, label: 'الصورة بالطول', required: false, heightClass: 'h-80 object-contain' },
                    ].map((file) => {
                      const previewUrl = formData[file.id];
                      return (
                        <div key={file.id} className="rounded-xl border border-gray-200 bg-gray-50/70 p-3 space-y-2.5">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-gray-800">
                              {file.label}
                              {file.required ? (
                                <span className="text-red-500 mr-1">*</span>
                              ) : (
                                <span className="text-[10px] font-normal text-gray-400 mr-1">(اختياري)</span>
                              )}
                            </span>
                            {previewUrl && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                                <Check className="w-2.5 h-2.5" /> مرفوعة
                              </span>
                            )}
                          </div>

                          <input
                            type="file"
                            id={file.id}
                            ref={fileInputRefs[file.id]}
                            className="hidden"
                            accept="image/jpeg, image/png"
                            onChange={(e) => {
                              if (file.id === 'Picture') return handleHomemaidImageChange(e, 'Picture', 'profile');
                              return handleHomemaidImageChange(e, 'FullPicture', 'full');
                            }}
                          />

                          {previewUrl ? (
                            <div className="space-y-2">
                              <img
                                src={previewUrl}
                                alt={file.label}
                                className={`w-full ${file.heightClass} rounded-lg border border-gray-200 bg-white`}
                              />
                              <div className="grid grid-cols-2 gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleButtonClick(file.id)}
                                  className="h-8 rounded-lg border border-gray-300 bg-white text-xs font-bold text-gray-700 hover:bg-gray-50 hover:text-[#1A4D4F] transition-colors cursor-pointer"
                                >
                                  تغيير الصورة
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handlePasteImageFromClipboard(
                                      file.id,
                                      file.id === 'Picture' ? 'profile' : 'full'
                                    )
                                  }
                                  className="h-8 rounded-lg border border-[#1A4D4F]/30 bg-teal-50/70 text-xs font-bold text-[#1A4D4F] hover:bg-teal-100/70 transition-colors cursor-pointer"
                                >
                                  لصق بديلة
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="space-y-2">
                              <button
                                type="button"
                                onClick={() => handleButtonClick(file.id)}
                                className={`w-full py-6 px-3 rounded-xl border-2 border-dashed flex flex-col items-center justify-center gap-2 transition-colors cursor-pointer ${
                                  errors[file.id]
                                    ? 'border-red-400 bg-red-50/40 text-red-600'
                                    : 'border-gray-300 bg-white hover:border-[#1A4D4F]/60 hover:bg-teal-50/30 text-gray-500'
                                }`}
                              >
                                <div className="w-10 h-10 rounded-xl bg-[#1A4D4F]/10 text-[#1A4D4F] flex items-center justify-center">
                                  <Upload className="w-5 h-5" />
                                </div>
                                <span className="text-xs font-bold text-gray-700">اضغط لاختيار {file.label}</span>
                                <span className="text-[10px] text-gray-400">أو الصق مباشرة بـ Ctrl+V</span>
                                {fileNames[file.id] && (
                                  <span className="text-[11px] text-[#1A4D4F] truncate max-w-full">{fileNames[file.id]}</span>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handlePasteImageFromClipboard(
                                    file.id,
                                    file.id === 'Picture' ? 'profile' : 'full'
                                  )
                                }
                                className="w-full h-8 rounded-lg border border-[#1A4D4F]/30 bg-teal-50/60 hover:bg-teal-100/70 text-[#1A4D4F] text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                              >
                                <span>لصق صورة من الحافظة</span>
                              </button>
                            </div>
                          )}
                          {errors[file.id] && <p className="text-red-500 text-xs font-medium">{errors[file.id]}</p>}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Left Main Form Cards */}
                <div className="lg:col-span-9 space-y-5">
                  {/* Card 1: Personal Information & Specifications */}
                  <div className="bg-white rounded-2xl border border-gray-200 shadow-xs p-5">
                    <h2 className="text-sm font-bold text-gray-900 mb-4 pb-2.5 border-b border-gray-100">
                      البيانات الشخصية والمواصفات
                    </h2>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      {/* Name */}
                      <div className="flex flex-col">
                        <label htmlFor="name" className="text-xs font-bold text-gray-600 mb-1.5">
                          الاسم <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="text"
                          id="name"
                          value={formData.name}
                          onChange={handleChange}
                          placeholder="أدخل الاسم الكامل"
                          className={`h-10 px-3 rounded-lg border text-sm bg-gray-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F] text-right ${
                            errors.name ? 'border-red-500' : 'border-gray-300'
                          }`}
                        />
                        {errors.name && <p className="text-red-500 text-xs mt-1">{errors.name}</p>}
                      </div>

                      {/* Nationality (Active office countries only + Country Flags) */}
                      <div className="flex flex-col" ref={nationalityMenuRef}>
                        <label className="text-xs font-bold text-gray-600 mb-1.5">
                          الجنسية <span className="text-red-500">*</span>
                        </label>
                        <div className="relative" dir="rtl">
                          <button
                            type="button"
                            onClick={() => setNationalityMenuOpen((p) => !p)}
                            className={`w-full h-10 pr-3 pl-9 rounded-lg border text-sm bg-gray-50/70 hover:bg-white focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F] flex items-center gap-2 text-right transition-colors cursor-pointer ${
                              errors.nationality ? 'border-red-500' : 'border-gray-300'
                            }`}
                          >
                            {formData.nationality ? (
                              <>
                                {getCountryFlagUrl(formData.nationality) && (
                                  <img
                                    src={getCountryFlagUrl(formData.nationality) || ''}
                                    alt={formData.nationality}
                                    className="w-5 h-3.5 object-cover rounded-[2px] border border-gray-200 shrink-0"
                                  />
                                )}
                                <span className="truncate text-gray-900 font-medium">{formData.nationality}</span>
                              </>
                            ) : (
                              <span className="text-gray-400">اختر الجنسية</span>
                            )}
                            <ChevronDown
                              className={`w-4 h-4 pointer-events-none text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 transition-transform ${
                                nationalityMenuOpen ? 'rotate-180' : ''
                              }`}
                            />
                          </button>

                          {nationalityMenuOpen && (
                            <div
                              style={{ zIndex: 9999 }}
                              className="absolute right-0 top-full mt-1.5 w-full max-h-64 overflow-y-auto bg-white border border-gray-200 rounded-xl shadow-2xl py-1"
                            >
                              {activeOfficeCountries.length === 0 ? (
                                <div className="px-3 py-2.5 text-xs text-gray-400 text-center">
                                  لا توجد دول لها مكاتب خارجية مضافة
                                </div>
                              ) : (
                                activeOfficeCountries.map(({ country, officeCount }) => {
                                  const flagUrl = getCountryFlagUrl(country);
                                  const active = formData.nationality === country;
                                  return (
                                    <button
                                      key={country}
                                      type="button"
                                      onMouseDown={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        handleSelectNationality(country);
                                      }}
                                      onClick={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        handleSelectNationality(country);
                                      }}
                                      className={`w-full px-3 py-2 flex items-center justify-between gap-2 text-xs hover:bg-teal-50/70 transition-colors cursor-pointer ${
                                        active ? 'bg-teal-50 text-[#1A4D4F] font-bold' : 'text-gray-700'
                                      }`}
                                    >
                                      <span className="flex items-center gap-2 min-w-0">
                                        {flagUrl && (
                                          <img
                                            src={flagUrl}
                                            alt={country}
                                            className="w-5 h-3.5 object-cover rounded-[2px] border border-gray-200 shrink-0"
                                          />
                                        )}
                                        <span className="truncate">{country}</span>
                                      </span>
                                      <span className="text-[10px] text-gray-400 shrink-0">
                                        {officeCount} {officeCount === 1 ? 'مكتب' : 'مكاتب'}
                                      </span>
                                    </button>
                                  );
                                })
                              )}
                            </div>
                          )}
                        </div>
                        {errors.nationality && <p className="text-red-500 text-xs mt-1">{errors.nationality}</p>}
                      </div>

                      {/* External Office */}
                      <div className="flex flex-col">
                        <label htmlFor="officeName" className="text-xs font-bold text-gray-600 mb-1.5">
                          المكتب الخارجي <span className="text-red-500">*</span>
                        </label>
                        <div className="relative" dir="rtl">
                          <select
                            id="officeName"
                            value={formData.officeName}
                            onChange={handleChange}
                            disabled={!formData.nationality}
                            className={`w-full h-10 appearance-none pr-3 pl-9 rounded-lg border text-sm bg-gray-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F] text-right disabled:opacity-60 cursor-pointer ${
                              errors.officeName ? 'border-red-500' : 'border-gray-300'
                            }`}
                          >
                            <option value="" disabled>
                              {formData.nationality ? 'اختر المكتب الخارجي' : 'اختر الجنسية أولاً'}
                            </option>
                            {filteredOffices.map((e, index) => (
                              <option key={index} value={e.office}>{e.office}</option>
                            ))}
                          </select>
                          <ChevronDown className="w-4 h-4 pointer-events-none text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        </div>
                        {errors.officeName && <p className="text-red-500 text-xs mt-1">{errors.officeName}</p>}
                        {formData.nationality && filteredOffices.length === 0 && (
                          <p className="text-amber-600 text-xs mt-1">لا توجد مكاتب متاحة للجنسية المختارة</p>
                        )}
                      </div>

                      {/* Religion */}
                      <div className="flex flex-col">
                        <label htmlFor="religion" className="text-xs font-bold text-gray-600 mb-1.5">
                          الديانة <span className="text-red-500">*</span>
                        </label>
                        <div className="relative" dir="rtl">
                          <select
                            id="religion"
                            value={formData.religion}
                            onChange={handleChange}
                            className={`w-full h-10 appearance-none pr-3 pl-9 rounded-lg border text-sm bg-gray-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F] text-right cursor-pointer ${
                              errors.religion ? 'border-red-500' : 'border-gray-300'
                            }`}
                          >
                            <option value="" disabled>اختر الديانة</option>
                            {religionOptions.map((rel) => (
                              <option key={rel} value={rel}>{rel}</option>
                            ))}
                          </select>
                          <ChevronDown className="w-4 h-4 pointer-events-none text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        </div>
                        {errors.religion && <p className="text-red-500 text-xs mt-1">{errors.religion}</p>}
                      </div>

                      {/* Marital Status */}
                      <div className="flex flex-col">
                        <label htmlFor="maritalStatus" className="text-xs font-bold text-gray-600 mb-1.5">
                          الحالة الاجتماعية <span className="text-red-500">*</span>
                        </label>
                        <div className="relative" dir="rtl">
                          <select
                            id="maritalStatus"
                            value={formData.maritalStatus}
                            onChange={handleChange}
                            className={`w-full h-10 appearance-none pr-3 pl-9 rounded-lg border text-sm bg-gray-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F] text-right cursor-pointer ${
                              errors.maritalStatus ? 'border-red-500' : 'border-gray-300'
                            }`}
                          >
                            <option value="" disabled>اختر الحالة</option>
                            {maritalStatusOptionsForGender.map((status) => (
                              <option key={status} value={status}>{status}</option>
                            ))}
                          </select>
                          <ChevronDown className="w-4 h-4 pointer-events-none text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        </div>
                        {errors.maritalStatus && <p className="text-red-500 text-xs mt-1">{errors.maritalStatus}</p>}
                      </div>

                      {/* DOB */}
                      <div className="flex flex-col">
                        <label htmlFor="age" className="text-xs font-bold text-gray-600 mb-1.5">
                          تاريخ الميلاد <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="date"
                          id="age"
                          value={formData.age}
                          onChange={handleChange}
                          className={`h-10 px-3 rounded-lg border text-sm bg-gray-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F] text-right ${
                            errors.age ? 'border-red-500' : 'border-gray-300'
                          }`}
                        />
                        {errors.age && <p className="text-red-500 text-xs mt-1">{errors.age}</p>}
                      </div>

                      {/* Salary */}
                      <div className="flex flex-col">
                        <label htmlFor="salary" className="text-xs font-bold text-gray-600 mb-1.5">
                          الراتب (ريال) <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="number"
                          id="salary"
                          value={formData.salary}
                          onChange={handleChange}
                          placeholder="مثال: 1200"
                          className={`h-10 px-3 rounded-lg border text-sm bg-gray-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F] text-right ${
                            errors.salary ? 'border-red-500' : 'border-gray-300'
                          }`}
                        />
                        {errors.salary && <p className="text-red-500 text-xs mt-1">{errors.salary}</p>}
                      </div>

                      {/* Weight */}
                      <div className="flex flex-col">
                        <label htmlFor="weight" className="text-xs font-bold text-gray-600 mb-1.5">
                          الوزن (كجم) {!isMale && <span className="text-red-500">*</span>}
                        </label>
                        <input
                          type="number"
                          id="weight"
                          value={formData.weight}
                          onChange={handleChange}
                          placeholder="مثال: 60"
                          className={`h-10 px-3 rounded-lg border text-sm bg-gray-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F] text-right ${
                            errors.weight ? 'border-red-500' : 'border-gray-300'
                          }`}
                        />
                        {errors.weight && <p className="text-red-500 text-xs mt-1">{errors.weight}</p>}
                      </div>

                      {/* Height */}
                      <div className="flex flex-col">
                        <label htmlFor="height" className="text-xs font-bold text-gray-600 mb-1.5">
                          الطول (سم) {!isMale && <span className="text-red-500">*</span>}
                        </label>
                        <input
                          type="number"
                          id="height"
                          value={formData.height}
                          onChange={handleChange}
                          placeholder="مثال: 160"
                          className={`h-10 px-3 rounded-lg border text-sm bg-gray-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F] text-right ${
                            errors.height ? 'border-red-500' : 'border-gray-300'
                          }`}
                        />
                        {errors.height && <p className="text-red-500 text-xs mt-1">{errors.height}</p>}
                      </div>

                      {/* Children */}
                      <div className="flex flex-col">
                        <label htmlFor="children" className="text-xs font-bold text-gray-600 mb-1.5">
                          عدد الأطفال
                        </label>
                        <input
                          type="number"
                          id="children"
                          value={formData.children}
                          onChange={handleChange}
                          placeholder="0"
                          className={`h-10 px-3 rounded-lg border text-sm bg-gray-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F] text-right ${
                            errors.children ? 'border-red-500' : 'border-gray-300'
                          }`}
                        />
                        {errors.children && <p className="text-red-500 text-xs mt-1">{errors.children}</p>}
                      </div>

                      {/* Profession */}
                      <div className="flex flex-col">
                        <label htmlFor="professionId" className="text-xs font-bold text-gray-600 mb-1.5">
                          المهنة <span className="text-red-500">*</span>
                        </label>
                        <div className="relative" dir="rtl">
                          <select
                            id="professionId"
                            value={formData.professionId}
                            onChange={handleChange}
                            className={`w-full h-10 appearance-none pr-3 pl-9 rounded-lg border text-sm bg-gray-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F] text-right cursor-pointer ${
                              errors.professionId ? 'border-red-500' : 'border-gray-300'
                            }`}
                          >
                            <option value="" disabled>اختر المهنة</option>
                            {filteredProfessions.map((prof) => (
                              <option key={prof.id} value={prof.id}>{prof.name}</option>
                            ))}
                          </select>
                          <ChevronDown className="w-4 h-4 pointer-events-none text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        </div>
                        {errors.professionId && <p className="text-red-500 text-xs mt-1">{errors.professionId}</p>}
                      </div>

                      {/* Gender */}
                      <div className="flex flex-col">
                        <label htmlFor="gender" className="text-xs font-bold text-gray-600 mb-1.5">
                          الجنس <span className="text-red-500">*</span>
                        </label>
                        <div className="relative" dir="rtl">
                          <select
                            id="gender"
                            value={formData.gender}
                            onChange={handleChange}
                            className={`w-full h-10 appearance-none pr-3 pl-9 rounded-lg border text-sm bg-gray-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F] text-right cursor-pointer ${
                              errors.gender ? 'border-red-500' : 'border-gray-300'
                            }`}
                          >
                            <option value="female">أنثى</option>
                            <option value="male">ذكر</option>
                          </select>
                          <ChevronDown className="w-4 h-4 pointer-events-none text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        </div>
                        {errors.gender && <p className="text-red-500 text-xs mt-1">{errors.gender}</p>}
                      </div>
                    </div>
                  </div>

                  {/* Card 2: Passport & Contact */}
                  <div className="bg-white rounded-2xl border border-gray-200 shadow-xs p-5">
                    <h2 className="text-sm font-bold text-gray-900 mb-4 pb-2.5 border-b border-gray-100">
                      الجواز والتواصل
                    </h2>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                      <div className="flex flex-col">
                        <label htmlFor="passport" className="text-xs font-bold text-gray-600 mb-1.5">
                          رقم جواز السفر <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="text"
                          id="passport"
                          value={formData.passport}
                          onChange={handleChange}
                          placeholder="أدخل رقم الجواز"
                          dir="ltr"
                          className={`h-10 px-3 rounded-lg border text-sm bg-gray-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F] text-right font-mono ${
                            errors.passport ? 'border-red-500' : 'border-gray-300'
                          }`}
                        />
                        {errors.passport && <p className="text-red-500 text-xs mt-1">{errors.passport}</p>}
                        {duplicatePassportWorker && (
                          <div className="mt-1.5 p-2 rounded-lg bg-red-50 border border-red-200 text-[11px] text-red-700 flex items-center justify-between gap-2">
                            <span>
                              مكرر: مسجّل لـ <strong>{duplicatePassportWorker.name}</strong> (#{duplicatePassportWorker.id})
                            </span>
                            <a
                              href={`/admin/homemaidinfo?id=${duplicatePassportWorker.id}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-bold underline shrink-0"
                            >
                              فتح الملف
                            </a>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-col">
                        <label htmlFor="passportStart" className="text-xs font-bold text-gray-600 mb-1.5">
                          بداية الجواز <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="date"
                          id="passportStart"
                          value={formData.passportStart}
                          onChange={handleChange}
                          className={`h-10 px-3 rounded-lg border text-sm bg-gray-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F] text-right w-full ${
                            errors.passportStart ? 'border-red-500' : 'border-gray-300'
                          }`}
                        />
                        {errors.passportStart && <p className="text-red-500 text-xs mt-1">{errors.passportStart}</p>}
                      </div>

                      <div className="flex flex-col">
                        <label htmlFor="passportEnd" className="text-xs font-bold text-gray-600 mb-1.5">
                          نهاية الجواز <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="date"
                          id="passportEnd"
                          value={formData.passportEnd}
                          onChange={handleChange}
                          className={`h-10 px-3 rounded-lg border text-sm bg-gray-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F] text-right w-full ${
                            errors.passportEnd ? 'border-red-500' : 'border-gray-300'
                          }`}
                        />
                        {errors.passportEnd && <p className="text-red-500 text-xs mt-1">{errors.passportEnd}</p>}
                      </div>

                      <div className="flex flex-col">
                        <label htmlFor="mobile" className="text-xs font-bold text-gray-600 mb-1.5">
                          رقم الجوال <span className="text-[10px] font-normal text-gray-400">(اختياري)</span>
                        </label>
                        {(() => {
                          const currentDialObj =
                            PHONE_COUNTRY_PREFIXES.find((p) => p.dial === phoneDialCode) ||
                            PHONE_COUNTRY_PREFIXES[0];
                          const flagUrl = getCountryFlagUrl(currentDialObj.country);
                          return (
                            <div className="flex items-stretch gap-2" dir="ltr">
                              <div className="relative shrink-0" ref={phoneDialDropdownRef}>
                                <button
                                  type="button"
                                  onClick={() => setPhoneDialMenuOpen((prev) => !prev)}
                                  className="h-10 px-2.5 rounded-lg border border-gray-300 bg-gray-50/70 hover:bg-white hover:border-[#1A4D4F]/50 flex items-center gap-1.5 text-xs font-bold text-gray-800 transition-colors cursor-pointer"
                                >
                                  {flagUrl && (
                                    <img
                                      src={flagUrl}
                                      alt={currentDialObj.country}
                                      className="w-5 h-3.5 object-cover rounded-[2px] border border-gray-200 shrink-0"
                                    />
                                  )}
                                  <span className="tabular-nums">{currentDialObj.dial}</span>
                                  <ChevronDown className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                                </button>
                                {phoneDialMenuOpen && (
                                  <div
                                    dir="rtl"
                                    style={{ zIndex: 9999 }}
                                    className="absolute left-0 top-full mt-1 w-56 max-h-60 overflow-y-auto bg-white rounded-xl border border-gray-200 shadow-lg py-1"
                                  >
                                    {activePhonePrefixes.map((item) => {
                                      const itemFlag = getCountryFlagUrl(item.country);
                                      const active = item.dial === phoneDialCode;
                                      return (
                                        <button
                                          key={`${item.dial}-${item.country}`}
                                          type="button"
                                          onMouseDown={(e) => {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            handleSelectDialCode(item.dial);
                                          }}
                                          onClick={(e) => {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            handleSelectDialCode(item.dial);
                                          }}
                                          className={`w-full px-3 py-2 flex items-center justify-between gap-2 text-xs text-right transition-colors cursor-pointer ${
                                            active
                                              ? 'bg-teal-50 text-[#1A4D4F] font-bold'
                                              : 'text-gray-700 hover:bg-gray-50'
                                          }`}
                                        >
                                          <div className="flex items-center gap-2 min-w-0">
                                            {itemFlag && (
                                              <img
                                                src={itemFlag}
                                                alt={item.country}
                                                className="w-5 h-3.5 object-cover rounded-[2px] border border-gray-200 shrink-0"
                                              />
                                            )}
                                            <span className="truncate">{item.label}</span>
                                          </div>
                                          {active && <Check className="w-3.5 h-3.5 text-[#1A4D4F] shrink-0" />}
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                              <input
                                id="mobile"
                                type="tel"
                                inputMode="numeric"
                                dir="ltr"
                                value={phoneLocalNumber}
                                onChange={(e) => handlePhoneLocalChange(e.target.value)}
                                placeholder="5xxxxxxxx"
                                className={`flex-1 min-w-0 h-10 px-3 rounded-lg border text-sm bg-gray-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F] text-left tabular-nums ${
                                  errors.mobile ? 'border-red-500' : 'border-gray-300'
                                }`}
                              />
                            </div>
                          );
                        })()}
                        {errors.mobile && <p className="text-red-500 text-xs mt-1">{errors.mobile}</p>}
                      </div>
                    </div>
                  </div>

                  {/* Card 3: Education, Languages & Experience */}
                  <div className="bg-white rounded-2xl border border-gray-200 shadow-xs p-5">
                    <h2 className="text-sm font-bold text-gray-900 mb-4 pb-2.5 border-b border-gray-100">
                      التعليم واللغات والخبرة
                    </h2>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      <div className="flex flex-col">
                        <label htmlFor="educationLevel" className="text-xs font-bold text-gray-600 mb-1.5">
                          مستوى التعليم <span className="text-red-500">*</span>
                        </label>
                        <div className="relative" dir="rtl">
                          <select
                            id="educationLevel"
                            value={formData.educationLevel}
                            onChange={handleChange}
                            className={`w-full h-10 appearance-none pr-3 pl-9 rounded-lg border text-sm bg-gray-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F] text-right cursor-pointer ${
                              errors.educationLevel ? 'border-red-500' : 'border-gray-300'
                            }`}
                          >
                            <option value="" disabled>اختر مستوى التعليم</option>
                            {educationOptions.map((edu) => (
                              <option key={edu} value={edu}>{edu}</option>
                            ))}
                          </select>
                          <ChevronDown className="w-4 h-4 pointer-events-none text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        </div>
                        {errors.educationLevel && <p className="text-red-500 text-xs mt-1">{errors.educationLevel}</p>}
                      </div>

                      <div className="flex flex-col">
                        <label htmlFor="arabicLevel" className="text-xs font-bold text-gray-600 mb-1.5">
                          اللغة العربية
                        </label>
                        <div className="relative" dir="rtl">
                          <select
                            id="arabicLevel"
                            value={formData.arabicLevel}
                            onChange={handleChange}
                            className={`w-full h-10 appearance-none pr-3 pl-9 rounded-lg border text-sm bg-gray-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F] text-right cursor-pointer ${
                              errors.arabicLevel ? 'border-red-500' : 'border-gray-300'
                            }`}
                          >
                            <option value="" disabled>اختر المستوى</option>
                            {skillLevels.map((level) => (
                              <option key={level} value={level}>{level}</option>
                            ))}
                          </select>
                          <ChevronDown className="w-4 h-4 pointer-events-none text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        </div>
                        {errors.arabicLevel && <p className="text-red-500 text-xs mt-1">{errors.arabicLevel}</p>}
                      </div>

                      <div className="flex flex-col">
                        <label htmlFor="englishLevel" className="text-xs font-bold text-gray-600 mb-1.5">
                          اللغة الإنجليزية
                        </label>
                        <div className="relative" dir="rtl">
                          <select
                            id="englishLevel"
                            value={formData.englishLevel}
                            onChange={handleChange}
                            className={`w-full h-10 appearance-none pr-3 pl-9 rounded-lg border text-sm bg-gray-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F] text-right cursor-pointer ${
                              errors.englishLevel ? 'border-red-500' : 'border-gray-300'
                            }`}
                          >
                            <option value="" disabled>اختر المستوى</option>
                            {skillLevels.map((level) => (
                              <option key={level} value={level}>{level}</option>
                            ))}
                          </select>
                          <ChevronDown className="w-4 h-4 pointer-events-none text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        </div>
                        {errors.englishLevel && <p className="text-red-500 text-xs mt-1">{errors.englishLevel}</p>}
                      </div>

                      <div className="flex flex-col md:col-span-2">
                        <label htmlFor="experienceField" className="text-xs font-bold text-gray-600 mb-1.5">
                          مستوى الخبرة
                        </label>
                        <div className="relative" dir="rtl">
                          <select
                            id="experienceField"
                            value={formData.experienceField}
                            onChange={handleExperienceChange}
                            className={`w-full h-10 appearance-none pr-3 pl-9 rounded-lg border text-sm bg-gray-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F] text-right cursor-pointer ${
                              errors.experienceField ? 'border-red-500' : 'border-gray-300'
                            }`}
                          >
                            <option value="" disabled>اختر الخبرة</option>
                            {experienceOptions.map((exp) => (
                              <option key={exp} value={exp}>{exp}</option>
                            ))}
                          </select>
                          <ChevronDown className="w-4 h-4 pointer-events-none text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        </div>
                        {errors.experienceField && <p className="text-red-500 text-xs mt-1">{errors.experienceField}</p>}
                      </div>

                      <div className="flex flex-col">
                        <label htmlFor="experienceYears" className="text-xs font-bold text-gray-600 mb-1.5">
                          سنوات الخبرة (تلقائي)
                        </label>
                        <input
                          type="text"
                          id="experienceYears"
                          value={formData.experienceYears}
                          onChange={handleChange}
                          placeholder="يتم التعبئة تلقائياً"
                          className={`h-10 px-3 rounded-lg border text-sm bg-gray-100/80 text-gray-700 text-right ${
                            errors.experienceYears ? 'border-red-500' : 'border-gray-200'
                          }`}
                        />
                        {errors.experienceYears && <p className="text-red-500 text-xs mt-1">{errors.experienceYears}</p>}
                      </div>
                    </div>
                  </div>

                  {/* Card 4: Skills (Hidden for male workers) */}
                  {!isMale && (
                    <div className="bg-white rounded-2xl border border-gray-200 shadow-xs p-5">
                      <h2 className="text-sm font-bold text-gray-900 mb-4 pb-2.5 border-b border-gray-100">
                        المهارات
                      </h2>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        {[
                          { id: 'cookingLevel', label: 'الطبخ', required: true },
                          { id: 'washingLevel', label: 'الغسيل', required: true },
                          { id: 'ironingLevel', label: 'الكوي', required: true },
                          { id: 'cleaningLevel', label: 'التنظيف', required: true },
                          { id: 'sewingLevel', label: 'الخياطة', required: true },
                          { id: 'elderlycareLevel', label: 'رعاية كبار السن', required: true },
                          { id: 'childcareLevel', label: 'العناية بالأطفال', required: true },
                          { id: 'BabySitterLevel', label: 'العناية بالرضع', required: true },
                        ].map((skill) => (
                          <div className="flex flex-col" key={skill.id}>
                            <label htmlFor={skill.id} className="text-xs font-bold text-gray-600 mb-1.5">
                              {skill.label} {skill.required && <span className="text-red-500">*</span>}
                            </label>
                            <div className="relative" dir="rtl">
                              <select
                                id={skill.id}
                                value={formData[skill.id as keyof typeof formData] as string}
                                onChange={handleChange}
                                className={`w-full h-10 appearance-none pr-3 pl-9 rounded-lg border text-sm bg-gray-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/20 focus:border-[#1A4D4F] text-right cursor-pointer ${
                                  errors[skill.id] ? 'border-red-500' : 'border-gray-300'
                                }`}
                              >
                                <option value="" disabled>اختر المستوى</option>
                                {skillLevels.map((level) => (
                                  <option key={level} value={level}>{level}</option>
                                ))}
                              </select>
                              <ChevronDown className="w-4 h-4 pointer-events-none text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                            </div>
                            {errors[skill.id] && <p className="text-red-500 text-xs mt-1">{errors[skill.id]}</p>}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Single Primary Save Button at Bottom */}
                  <div className="flex items-center justify-end pt-1">
                    <button
                      type="button"
                      onClick={handleSubmit}
                      disabled={isLoading}
                      className="inline-flex items-center gap-2 h-11 px-8 rounded-xl bg-[#1A4D4F] text-white text-sm font-bold hover:bg-[#164044] disabled:opacity-50 disabled:cursor-not-allowed transition-colors shadow-sm cursor-pointer"
                    >
                      {isLoading ? (
                        <>
                          <span className="w-4 h-4 rounded-full border-2 border-white border-t-transparent animate-spin" />
                          <span>جاري حفظ الملف...</span>
                        </>
                      ) : (
                        <>
                          <Save className="w-4 h-4" />
                          <span>{isMale ? 'حفظ وإضافة العامل' : 'حفظ وإضافة العاملة'}</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </main>
        )}
      </div>
    </Layout>
  );
};

export const getServerSideProps: GetServerSideProps<Props> = async ({ req }) => {
  try {
    const cookieHeader = req.headers.cookie;
    let cookies: { [key: string]: string } = {};
    if (cookieHeader) {
      cookieHeader.split(';').forEach((cookie: string) => {
        const [key, value] = cookie.trim().split('=');
        cookies[key] = decodeURIComponent(value);
      });
    }

    if (!cookies.authToken) {
      return {
        props: { error: 'لا يوجد رمز مصادقة. يرجى تسجيل الدخول.' },
      };
    }

    const token = jwtDecode<{ id: number | string }>(cookies.authToken);
    const userId = typeof token.id === 'string' ? parseInt(token.id, 10) : token.id;
    if (!userId || Number.isNaN(userId as number)) {
      return { props: { error: 'رمز مصادقة غير صالح.' } };
    }

    const findUser = await prisma.user.findUnique({
      where: { id: userId as number },
      include: { role: true },
    });

    const canAdd = (findUser as any)?.role?.permissions?.['إدارة العاملات']?.['إضافة'];
    if (!findUser || !canAdd) {
      return {
        props: { error: 'غير مصرح لك بإضافة العاملات.' },
      };
    }

    return { props: {} };
  } catch (err) {
    console.error('Authorization error:', err);
    return {
      props: { error: 'حدث خطأ أثناء التحقق من الصلاحيات.' },
    };
  }
};

export default AddWorkerForm;