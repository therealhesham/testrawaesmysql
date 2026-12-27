import { useState, useRef, useEffect, useMemo } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import Layout from 'example/containers/Layout';
import { useToast } from '../../components/GlobalToast';
import { getCountryFlagUrl } from 'lib/flagHelper';
import { cleanArabicLabel, formatCleanSalary, printWorkerCvPdf } from 'lib/workerCvPdf';
import {
  ArrowRight,
  Upload,
  FileText,
  Image as ImageIcon,
  CheckCircle2,
  AlertCircle,
  RotateCcw,
  Edit3,
  X,
  Check,
  Save,
  ChevronDown,
} from 'lucide-react';

interface ExtractedData {
  jsonResponse: Record<string, string>;
}

interface ProcessingResult {
  extractedImages: string[];
  geminiData: ExtractedData;
  errors?: string[];
}

const PHONE_COUNTRY_PREFIXES: Array<{
  dial: string;
  country: string;
  label: string;
  aliases: string[];
}> = [
  { dial: '+254', country: 'Kenya', label: 'كينيا (+254)', aliases: ['kenya', 'كينيا'] },
  { dial: '+251', country: 'Ethiopia', label: 'إثيوبيا (+251)', aliases: ['ethiopia', 'إثيوبيا', 'اثيوبيا'] },
  { dial: '+256', country: 'Uganda', label: 'أوغندا (+256)', aliases: ['uganda', 'أوغندا', 'اوغندا'] },
  { dial: '+63', country: 'Philippines', label: 'الفلبين (+63)', aliases: ['philippines', 'الفلبين', 'فلبين'] },
  { dial: '+880', country: 'Bangladesh', label: 'بنجلاديش (+880)', aliases: ['bangladesh', 'بنجلاديش', 'بنغلاديش'] },
  { dial: '+91', country: 'India', label: 'الهند (+91)', aliases: ['india', 'الهند'] },
  { dial: '+92', country: 'Pakistan', label: 'باكستان (+92)', aliases: ['pakistan', 'باكستان'] },
  { dial: '+94', country: 'Sri Lanka', label: 'سريلانكا (+94)', aliases: ['sri lanka', 'srilanka', 'سريلانكا', 'سيريلانكا'] },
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
  { dial: '+966', country: 'Saudi Arabia', label: 'السعودية (+966)', aliases: ['saudi', 'السعودية'] },
];

const findDialEntryByNationality = (nationality?: string | null) => {
  if (!nationality) return null;
  const low = String(nationality).toLowerCase().trim();
  return (
    PHONE_COUNTRY_PREFIXES.find((p) =>
      p.aliases.some((a) => low.includes(a))
    ) || null
  );
};

const findDialEntryByPhone = (rawPhone?: string | null) => {
  if (!rawPhone) return null;
  const cleaned = String(rawPhone).trim().replace(/^00/, '+');
  // Sort longest dial code first so +966 matches before +96
  const sorted = [...PHONE_COUNTRY_PREFIXES].sort((a, b) => b.dial.length - a.dial.length);
  return sorted.find((p) => cleaned.startsWith(p.dial)) || null;
};

// Ensure all image URLs are HTTPS to avoid mixed-content issues when the app
// is served over HTTPS (e.g. https://wasl.rawaes.com)
const normalizeImageUrl = (url: string) => {
  if (typeof url !== 'string') return url;

  // Force HTTPS for any HTTP URLs returned by the extractor service
  if (url.startsWith('http://')) {
    return url.replace('http://', 'https://');
  }

  return url;
};

// Helper functions for height and weight validation and conversion
const detectHeightUnit = (value: string): 'cm' | 'feet' | 'unknown' => {
  const normalized = String(value).toLowerCase().trim();
  // Check for feet indicators
  if (normalized.includes('ft') || normalized.includes('feet') || normalized.includes("'") || normalized.includes('foot')) {
    return 'feet';
  }
  // Check for cm indicators
  if (normalized.includes('cm') || normalized.includes('centimeter')) {
    return 'cm';
  }
  // If it's a number, check if it's likely feet (typically 4-7 feet) or cm (typically 140-200)
  const numValue = parseFloat(normalized.replace(/[^0-9.]/g, ''));
  if (!isNaN(numValue)) {
    if (numValue >= 4 && numValue <= 7.5) {
      return 'feet';
    }
    if (numValue >= 140 && numValue <= 200) {
      return 'cm';
    }
  }
  return 'unknown';
};

const detectWeightUnit = (value: string): 'kg' | 'pounds' | 'unknown' => {
  const normalized = String(value).toLowerCase().trim();
  // Check for pounds indicators
  if (normalized.includes('lb') || normalized.includes('lbs') || normalized.includes('pound') || normalized.includes('pounds')) {
    return 'pounds';
  }
  // Check for kg indicators
  if (normalized.includes('kg') || normalized.includes('kilogram') || normalized.includes('kilo')) {
    return 'kg';
  }
  // If it's a number, check if it's likely pounds (typically 80-300) or kg (typically 30-150)
  const numValue = parseFloat(normalized.replace(/[^0-9.]/g, ''));
  if (!isNaN(numValue)) {
    if (numValue >= 80 && numValue <= 300) {
      return 'pounds';
    }
    if (numValue >= 30 && numValue <= 150) {
      return 'kg';
    }
  }
  return 'unknown';
};

const convertFeetToCm = (value: string): number => {
  const normalized = String(value).toLowerCase().trim();
  // Extract numbers (could be "5'6" or "5.5" or "5 6")
  const numbers = normalized.match(/[\d.]+/g) || [];
  if (numbers.length === 0) return 0;
  
  let feet = 0;
  let inches = 0;
  
  const firstNum = numbers[0] ? parseFloat(numbers[0]) : 0;
  const secondNum = numbers[1] ? parseFloat(numbers[1]) : 0;
  
  if (normalized.includes("'") || normalized.includes('ft')) {
    // Format like "5'6" or "5ft 6in"
    feet = firstNum || 0;
    inches = numbers.length > 1 ? secondNum : 0;
  } else if (numbers.length === 1) {
    // Single number, assume it's feet with decimal
    const num = firstNum;
    feet = Math.floor(num);
    inches = (num - feet) * 12;
  } else {
    feet = firstNum || 0;
    inches = secondNum || 0;
  }
  
  // Convert to cm: 1 foot = 30.48 cm, 1 inch = 2.54 cm
  return Math.round(feet * 30.48 + inches * 2.54);
};

const convertPoundsToKg = (value: string): number => {
  const normalized = String(value).toLowerCase().trim();
  const numValue = parseFloat(normalized.replace(/[^0-9.]/g, ''));
  if (isNaN(numValue)) return 0;
  // 1 pound = 0.453592 kg
  return Math.round(numValue * 0.453592);
};

const validateHeight = (value: string): { isValid: boolean; isFeet?: boolean } => {
  const numValue = parseFloat(String(value).replace(/[^0-9.]/g, ''));
  if (isNaN(numValue)) return { isValid: false };
  
  const unit = detectHeightUnit(value);
  let heightInCm = numValue;
  
  if (unit === 'feet') {
    heightInCm = convertFeetToCm(value);
    return { isValid: heightInCm >= 140 && heightInCm <= 175, isFeet: true };
  }
  
  // Assume cm if unknown
  return { isValid: heightInCm >= 140 && heightInCm <= 175 };
};

const validateWeight = (value: string): { isValid: boolean; isPounds?: boolean } => {
  const numValue = parseFloat(String(value).replace(/[^0-9.]/g, ''));
  if (isNaN(numValue)) return { isValid: false };
  
  const unit = detectWeightUnit(value);
  let weightInKg = numValue;
  
  if (unit === 'pounds') {
    weightInKg = convertPoundsToKg(value);
    return { isValid: weightInKg >= 50 && weightInKg <= 120, isPounds: true };
  }
  
  // Assume kg if unknown
  return { isValid: weightInKg >= 50 && weightInKg <= 120 };
};

// قوائم الخيارات الموحدة
const skillLevels = [
  "Expert - ممتاز",
  "Advanced - جيد جداً",
  "Intermediate - جيد",
  "Beginner - مبتدأ",
  "Non - لا تجيد"
];

const maritalStatusOptions = [
  "Single - عازبة",
  "Married - متزوجة",
  "Divorced - مطلقة"
];

const formatMaritalStatusLabel = (status: string, isMale: boolean): string => {
  if (!isMale) return status;
  const low = String(status || '').toLowerCase();
  if (low.includes('single') || low.includes('عازب') || low.includes('أعزب')) return 'Single - أعزب';
  if (low.includes('married') || low.includes('متزوج')) return 'Married - متزوج';
  if (low.includes('divorced') || low.includes('مطلق')) return 'Divorced - مطلق';
  return status;
};

const NATIONALITY_KEYWORDS: Array<{ canonical: string; aliases: string[] }> = [
  { canonical: 'pakistan', aliases: ['pakistan', 'pakistani', 'pakitan', 'pakitani', 'pakstan', 'pak', 'باكستان', 'باكستاني', 'باكستانية'] },
  { canonical: 'philippines', aliases: ['philippines', 'philippine', 'filipino', 'filipina', 'phillipines', 'philipines', 'phl', 'الفلبين', 'فلبين', 'فلبيني', 'فلبينية'] },
  { canonical: 'india', aliases: ['india', 'indian', 'ind', 'الهند', 'هند', 'هندي', 'هندية'] },
  { canonical: 'bangladesh', aliases: ['bangladesh', 'bangladeshi', 'bangladish', 'bgd', 'بنجلاديش', 'بنغلاديش', 'بنجلاديشي', 'بنغلاديشي'] },
  { canonical: 'ethiopia', aliases: ['ethiopia', 'ethiopian', 'ethopia', 'eth', 'إثيوبيا', 'اثيوبيا', 'إثيوبي', 'اثيوبي'] },
  { canonical: 'kenya', aliases: ['kenya', 'kenyan', 'ken', 'كينيا', 'كيني', 'كينية'] },
  { canonical: 'uganda', aliases: ['uganda', 'ugandan', 'uga', 'أوغندا', 'اوغندا', 'أوغندي', 'اوغندي'] },
  { canonical: 'indonesia', aliases: ['indonesia', 'indonesian', 'idn', 'إندونيسيا', 'اندونيسيا', 'إندونيسي', 'اندونيسي'] },
  { canonical: 'sri lanka', aliases: ['sri lanka', 'srilanka', 'sri lankan', 'srilankan', 'lka', 'سريلانكا', 'سيريلانكا', 'سيرلانكا', 'سريلانكي'] },
  { canonical: 'burundi', aliases: ['burundi', 'burundian', 'bdi', 'بوروندي', 'بروندي'] },
  { canonical: 'nepal', aliases: ['nepal', 'nepali', 'nepalese', 'npl', 'نيبال', 'نيبالي'] },
  { canonical: 'egypt', aliases: ['egypt', 'egyptian', 'egy', 'مصر', 'مصري', 'مصرية'] },
  { canonical: 'sudan', aliases: ['sudan', 'sudanese', 'sdn', 'السودان', 'سودان', 'سوداني'] },
  { canonical: 'yemen', aliases: ['yemen', 'yemeni', 'yem', 'اليمن', 'يمن', 'يمني'] },
  { canonical: 'morocco', aliases: ['morocco', 'moroccan', 'mar', 'المغرب', 'مغرب', 'مغربي'] },
  { canonical: 'nigeria', aliases: ['nigeria', 'nigerian', 'nga', 'نيجيريا', 'نيجيري'] },
  { canonical: 'ghana', aliases: ['ghana', 'ghanaian', 'gha', 'غانا', 'غاني'] },
  { canonical: 'tanzania', aliases: ['tanzania', 'tanzanian', 'tza', 'تنزانيا', 'تنزاني'] },
  { canonical: 'vietnam', aliases: ['vietnam', 'vietnamese', 'vnm', 'فيتنام', 'فيتنامي'] },
  { canonical: 'madagascar', aliases: ['madagascar', 'malagasy', 'mdg', 'مدغشقر'] },
  { canonical: 'sierra leone', aliases: ['sierra leone', 'sierraleone', 'sle', 'سيراليون'] },
  { canonical: 'rwanda', aliases: ['rwanda', 'rwandan', 'rwa', 'رواندا', 'رواندي'] },
];

const matchNationalitySmart = (
  raw: any,
  list: Array<{ id: number; Country: string | null }>,
  phoneFallback?: string | null
): { id: number; Country: string | null } | null => {
  if (!list || list.length === 0) return null;

  const tryMatchText = (text: string) => {
    const low = text.toLowerCase().trim();
    if (!low || low === 'null' || low === 'undefined') return null;

    // 1) Exact match
    const exact = list.find((n) => n.Country?.toLowerCase().trim() === low);
    if (exact) return exact;

    // 2) Substring match against Country string (e.g. "Pakistan" inside "Pakistan - باكستان")
    const sub = list.find((n) => {
      const c = n.Country?.toLowerCase().trim() || '';
      return c && (c.includes(low) || low.includes(c));
    });
    if (sub) return sub;

    // 3) Alias / demonyn / typo match (e.g. "PAKITAN", "PAKISTANI", "FILIPINO")
    const kwGroup = NATIONALITY_KEYWORDS.find((g) =>
      g.aliases.some((a) => low === a || low.includes(a))
    );
    if (kwGroup) {
      const byAlias = list.find((n) => {
        const c = n.Country?.toLowerCase().trim() || '';
        return c.includes(kwGroup.canonical) || kwGroup.aliases.some((a) => c.includes(a));
      });
      if (byAlias) return byAlias;
    }
    return null;
  };

  if (raw) {
    const direct = tryMatchText(String(raw));
    if (direct) return direct;
  }

  // 4) Fallback: infer from phone country dial code (e.g. +92 -> Pakistan)
  if (phoneFallback) {
    const dialEntry = findDialEntryByPhone(phoneFallback);
    if (dialEntry && dialEntry.country !== 'Saudi Arabia') {
      const byPhone = tryMatchText(dialEntry.country);
      if (byPhone) return byPhone;
    }
  }

  return null;
};

const religionOptions = [
  "Islam - الإسلام",
  "Non-Muslim - غير مسلم"
];

const experienceOptions = [
  "Novice | مدربة بدون خبرة",
  "Intermediate | مدربة بخبرة متوسطة",
  "Well-experienced | خبرة جيدة",
  "Expert | خبرة ممتازة"
];

const educationOptions = [
  "Diploma - دبلوم",
  "High school - ثانوي",
  "Illiterate - غير متعلم",
  "Literate - القراءة والكتابة",
  "Primary school - ابتدائي",
  "University level - جامعي"
];

const normalizeReligionValue = (raw: any): string => {
  if (!raw) return '';
  const str = String(raw).trim();
  const low = str.toLowerCase();
  if (!str || low === 'null' || low === 'undefined') return '';
  if (isValueInOptions(str, religionOptions)) return str;
  if (
    /non[-\s]?muslim|غير\s*مسلم|catholic|christian|protestant|orthodox|hindu|buddhist|born\s*again|iglesia|adventist|evangelical|baptist|methodist|pentecostal|jehovah|sikh|مسيح|كاثوليك|أرثوذكس|ارثوذكس|هندوس|بوذي/.test(
      low
    )
  ) {
    return 'Non-Muslim - غير مسلم';
  }
  if (/islam|muslim|sunni|shia|مسلم|إسلام|اسلام/.test(low)) {
    return 'Islam - الإسلام';
  }
  return '';
};

const normalizeEducationValue = (raw: any): string => {
  if (!raw) return '';
  const str = String(raw).trim();
  const low = str.toLowerCase();
  if (!str || low === 'null' || low === 'undefined') return '';
  if (isValueInOptions(str, educationOptions)) return str;
  if (/high\s*school|highschool|secondary|ثانوي|ثانوية/.test(low)) {
    return 'High school - ثانوي';
  }
  if (/diploma|vocational|technical|دبلوم|معهد/.test(low)) {
    return 'Diploma - دبلوم';
  }
  if (/university|college|bachelor|degree|master|phd|جامع|بكالوريوس|ليسانس/.test(low)) {
    return 'University level - جامعي';
  }
  if (/primary|elementary|middle\s*school|intermediate|ابتدائي|متوسط|إعدادي|اعدادي/.test(low)) {
    return 'Primary school - ابتدائي';
  }
  if (/illiterate|uneducated|غير\s*متعلم|أمي|امي/.test(low)) {
    return 'Illiterate - غير متعلم';
  }
  if (/literate|read\s*and\s*write|القراءة\s*والكتابة/.test(low)) {
    return 'Literate - القراءة والكتابة';
  }
  return '';
};

const normalizeHeightToCm = (raw: any): string => {
  if (raw === null || raw === undefined) return '';
  const str = String(raw).trim();
  if (!str || str.toLowerCase() === 'null' || str.toLowerCase() === 'undefined') return '';

  // Normalize curly quotes/primes to straight quotes
  const norm = str.replace(/[’‘′`]/g, "'").replace(/[”“″]/g, '"').replace(/''/g, '"').trim();

  // Pattern 1: 5'0", 5'4, 5' 2", 5ft 2in, 5 ft 0 in
  const ftInMatch = norm.match(/(\d+(?:\.\d+)?)\s*(?:'|ft\.?|feet|foot)\s*(\d+(?:\.\d+)?)?\s*(?:"|in\.?|inch|inches)?/i);
  if (ftInMatch) {
    const feet = parseFloat(ftInMatch[1]);
    const inches = ftInMatch[2] ? parseFloat(ftInMatch[2]) : 0;
    if (feet >= 3 && feet <= 8 && inches >= 0 && inches < 12) {
      return String(Math.round(feet * 30.48 + inches * 2.54));
    }
  }

  // Pattern 2: meters like 1.65 m or 1.65
  const mMatch = norm.match(/^(\d\.\d{1,2})\s*(?:m|meter|meters|متر)?$/i);
  if (mMatch) {
    const meters = parseFloat(mMatch[1]);
    if (meters >= 1.2 && meters <= 2.3) {
      return String(Math.round(meters * 100));
    }
  }

  // Pattern 3: centimeters with unit like 165 cm / 165 سم
  const cmMatch = norm.match(/(\d{2,3}(?:\.\d+)?)\s*(?:cm|سم|centimeters?)?/i);
  if (cmMatch) {
    const val = Math.round(parseFloat(cmMatch[1]));
    if (val >= 100 && val <= 230) {
      return String(val);
    }
  }

  return str;
};

const normalizeWeightToKg = (raw: any): string => {
  if (raw === null || raw === undefined) return '';
  const str = String(raw).trim();
  if (!str || str.toLowerCase() === 'null' || str.toLowerCase() === 'undefined') return '';
  const low = str.toLowerCase();

  const numMatch = low.match(/(\d+(?:\.\d+)?)/);
  if (!numMatch) return str;
  const num = parseFloat(numMatch[1]);
  if (isNaN(num) || num <= 0) return str;

  if (/lbs?|pounds?|رطل/.test(low)) {
    return String(Math.round(num * 0.453592));
  }
  return String(Math.round(num));
};

const matchProfessionBilingual = (
  raw: any,
  professionsList: Array<{ id: number; name: string }>
): { id: number; name: string } | null => {
  if (!raw || !professionsList || professionsList.length === 0) return null;
  const low = String(raw).toLowerCase().trim();
  if (!low || low === 'null' || low === 'undefined') return null;

  // 1. Direct exact or contains match against DB profession names
  const exact = professionsList.find((p) => p.name?.toLowerCase().trim() === low);
  if (exact) return exact;

  // 2. Bilingual English/Arabic synonym groups mapped to DB Arabic keywords
  const synonymGroups: Array<{ pattern: RegExp; dbKeywords: string[] }> = [
    {
      pattern: /domestic\s*helper|house\s*maid|housemaid|house\s*helper|housekeeper|house\s*keeper|maid|domestic\s*worker|^dh$|عاملة\s*منزلية|خادمة|شغالة/i,
      dbKeywords: ['عاملة منزلية', 'خادمة'],
    },
    {
      pattern: /private\s*driver|family\s*driver|chauffeur|driver|سائق\s*خاص|سائق/i,
      dbKeywords: ['سائق خاص', 'سائق'],
    },
    {
      pattern: /nanny|baby\s*sitter|babysitter|child\s*care|childcare|مربية|حاضنة/i,
      dbKeywords: ['مربية', 'حاضنة'],
    },
    {
      pattern: /female\s*cook|cook|chef|طباخة|طباخ|طاهي/i,
      dbKeywords: ['طباخة', 'طباخ'],
    },
    {
      pattern: /nurse|care\s*giver|caregiver|elder\s*care|ممرضة|ممرض|رعاية/i,
      dbKeywords: ['ممرضة', 'ممرض', 'رعاية'],
    },
    {
      pattern: /cleaner|janitor|عامل\s*نظافة|عاملة\s*نظافة/i,
      dbKeywords: ['عامل نظافة', 'عاملة نظافة', 'نظافة'],
    },
    {
      pattern: /guard|watchman|security|حارس/i,
      dbKeywords: ['حارس'],
    },
    {
      pattern: /farmer|gardener|agriculture|مزارع|بستاني/i,
      dbKeywords: ['مزارع', 'بستاني'],
    },
    {
      pattern: /tailor|seamstress|خياطة|خياط/i,
      dbKeywords: ['خياطة', 'خياط'],
    },
    {
      pattern: /male\s*domestic|house\s*boy|houseboy|عامل\s*منزلي/i,
      dbKeywords: ['عامل منزلي'],
    },
  ];

  for (const group of synonymGroups) {
    if (group.pattern.test(low)) {
      for (const kw of group.dbKeywords) {
        const hit = professionsList.find((p) => p.name?.toLowerCase().includes(kw.toLowerCase()));
        if (hit) return hit;
      }
    }
  }

  return null;
};

const matchOfficeSmart = (
  rawOffice: any,
  candidateOffices: Array<{ id: number; office: string | null; Country: string | null }>
): { id: number; office: string | null; Country: string | null } | null => {
  if (!rawOffice || !candidateOffices || candidateOffices.length === 0) return null;
  const cleanStr = (s: string) =>
    s
      .toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/[.,\-_/()'"`]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const target = cleanStr(String(rawOffice));
  if (!target) return null;

  // 1. Exact cleaned match (ignores punctuation, dots, commas, & vs and)
  const exact = candidateOffices.find((o) => o.office && cleanStr(o.office) === target);
  if (exact) return exact;

  // 2. Prefix / substring match (handles truncated DB names like "...Manpower S" vs "...Manpower Services Inc")
  const sub = candidateOffices.find((o) => {
    if (!o.office) return false;
    const cand = cleanStr(o.office);
    const minLen = Math.min(cand.length, target.length);
    return minLen >= 6 && (cand.includes(target) || target.includes(cand));
  });
  if (sub) return sub;

  // 3. Distinctive word overlap (>= 2 shared meaningful words & >= 55% overlap)
  const stopWords = new Set(['inc', 'ltd', 'llc', 'co', 'corp', 'company', 'agency', 'manpower', 'recruitment', 'international', 'services', 'service', 'group', 'the', 'and', 'of', 'for', 'limited', 'est', 'office', 'مكتب', 'شركة', 'للاستقدام']);
  const toTokens = (s: string) =>
    cleanStr(s)
      .split(' ')
      .filter((w) => w.length >= 2 && !stopWords.has(w));

  const targetTokens = toTokens(target);
  if (targetTokens.length > 0) {
    let best: { office: (typeof candidateOffices)[number]; score: number } | null = null;
    for (const o of candidateOffices) {
      if (!o.office) continue;
      const candTokens = toTokens(o.office);
      if (candTokens.length === 0) continue;
      const candSet = new Set(candTokens);
      let hits = 0;
      for (const t of targetTokens) {
        if (candSet.has(t) || candTokens.some((c) => c.startsWith(t) || t.startsWith(c))) {
          hits++;
        }
      }
      const ratio = hits / Math.min(targetTokens.length, candTokens.length);
      if (hits >= 1 && ratio >= 0.6 && (!best || ratio > best.score)) {
        best = { office: o, score: ratio };
      }
    }
    if (best) return best.office;
  }

  return null;
};

// دالة للتحقق من وجود القيمة في قائمة الخيارات
const isValueInOptions = (value: string, options: string[]): boolean => {
  if (!value || typeof value !== 'string') return false;
  const normalizedValue = value.trim();
  return options.some(option => option.trim() === normalizedValue);
};

const normalizeKey = (k: string) => String(k).toLowerCase().replace(/\s/g, '').replace(/_/g, '');

// البحث عن قيمة في البيانات (مطابق لمنطق findFieldValue في handleSave + مطابقة مرنة للمفاتيح)
function findFieldValueInData(keys: string[], data: any): any {
  if (!data) return null;
  const hasValue = (v: any) =>
    v !== undefined && v !== null && v !== '' &&
    v !== 'null' && v !== 'undefined' &&
    (typeof v !== 'string' || v.trim() !== '');

  for (const key of keys) {
    const value = data[key];
    if (hasValue(value)) return value;
  }
  if (data.skills) {
    let skillsObj = data.skills;
    if (typeof skillsObj === 'string') {
      try { skillsObj = JSON.parse(skillsObj); } catch { skillsObj = {}; }
    }
    if (typeof skillsObj === 'object' && skillsObj !== null) {
      for (const key of keys) {
        const value = skillsObj[key];
        if (hasValue(value)) return value;
      }
    }
  }
  if (data.languages_spoken) {
    let langsObj = data.languages_spoken;
    if (typeof langsObj === 'string') {
      try { langsObj = JSON.parse(langsObj); } catch { langsObj = {}; }
    }
    if (typeof langsObj === 'object' && langsObj !== null) {
      for (const key of keys) {
        const value = langsObj[key];
        if (hasValue(value)) return value;
      }
    }
  }
  const normalizedKeys = new Set(keys.map(normalizeKey));
  for (const dataKey of Object.keys(data)) {
    if (typeof dataKey !== 'string') continue;
    if (normalizedKeys.has(normalizeKey(dataKey))) {
      const value = data[dataKey];
      if (hasValue(value)) return value;
    }
  }
  return null;
}

// الحقول المطلوبة بمعرف واحد (setKey) لكل حقل — لضمان وجودها دائماً حتى لو Gemini لم يرسلها
const REQUIRED_KEYS_CONFIG: { setKey: string; keys: string[] }[] = [
  { setKey: 'Name', keys: ['Name', 'name', 'full_name', 'FullName'] },
  { setKey: 'Religion', keys: ['Religion', 'religion'] },
  { setKey: 'MaritalStatus', keys: ['MaritalStatus', 'marital_status', 'maritalStatus', 'maritalstatus'] },
  { setKey: 'dateofbirth', keys: ['BirthDate', 'birthDate', 'birth_date', 'date_of_birth', 'dateofbirth'] },
  { setKey: 'nationality', keys: ['nationality', 'Nationality'] },
  { setKey: 'company_name', keys: ['company_name', 'CompanyName', 'office_name', 'OfficeName'] },
  { setKey: 'job_title', keys: ['job_title', 'JobTitle', 'profession', 'Profession', 'job', 'Job'] },
  { setKey: 'Passportnumber', keys: ['PassportNumber', 'passport_number', 'passportNumber', 'passport', 'Passport', 'PASSPORT_NUMBER', 'Passportnumber'] },
  { setKey: 'PassportStart', keys: ['PassportStartDate', 'passportStartDate', 'PassportStart', 'passportStart', 'passport_issue_date', 'passport_issue', 'passport_start', 'issue_date', 'issueDate', 'IssueDate'] },
  { setKey: 'PassportEnd', keys: ['PassportEndDate', 'passportEndDate', 'PassportEnd', 'passportEnd', 'passport_expiration', 'passport_expiry', 'passport_end', 'expiration_date', 'expirationDate', 'ExpirationDate', 'expiry_date', 'expiryDate', 'ExpiryDate'] },
  { setKey: 'Education', keys: ['Education', 'education', 'EducationLevel', 'educationLevel', 'education_level'] },
  { setKey: 'Experience', keys: ['Experience', 'experience', 'ExperienceField', 'experienceField', 'experience_field'] },
  { setKey: 'ExperienceYears', keys: ['ExperienceYears', 'experienceYears', 'experience_years', 'years_of_experience'] },
  { setKey: 'Salary', keys: ['Salary', 'salary'] },
  { setKey: 'weight', keys: ['Weight', 'weight'] },
  { setKey: 'height', keys: ['Height', 'height'] },
  { setKey: 'children', keys: ['children', 'Children', 'children_count', 'ChildrenCount', 'childrenCount', 'childrencount'] },
  { setKey: 'EnglishLanguageLevel', keys: ['EnglishLanguageLevel', 'English', 'english', 'englishLevel', 'english_level'] },
  { setKey: 'ArabicLanguageLeveL', keys: ['ArabicLanguageLeveL', 'ArabicLanguageLevel', 'Arabic', 'arabic', 'arabicLevel', 'arabic_level'] },
  { setKey: 'washingLevel', keys: ['washingLevel', 'WashingLevel', 'WASHING', 'washing', 'Washing'] },
  { setKey: 'cookingLevel', keys: ['cookingLevel', 'CookingLevel', 'COOKING', 'cooking', 'Cooking'] },
  { setKey: 'childcareLevel', keys: ['childcareLevel', 'ChildcareLevel', 'babysitting', 'BABYSITTING', 'babysetting', 'BabySitter', 'childcare'] },
  { setKey: 'cleaningLevel', keys: ['cleaningLevel', 'CleaningLevel', 'CLEANING', 'cleaning', 'Cleaning'] },
  { setKey: 'ironingLevel', keys: ['ironingLevel', 'IroningLevel', 'IRONING', 'ironing', 'Ironing'] },
  { setKey: 'sewingLevel', keys: ['sewingLevel', 'SewingLevel', 'SEWING', 'sewing', 'Sewing'] },
  { setKey: 'elderlycareLevel', keys: ['elderlycareLevel', 'ElderlycareLevel', 'ELDERLYCARE', 'elderlycare', 'ElderlyCare', 'elderly_care'] },
  { setKey: 'BabySitterLevel', keys: ['BabySitterLevel', 'babySitterLevel', 'babysitterLevel', 'BABYSITTERLEVEL', 'baby_sitter_level', 'Baby_Sitter_Level'] },
];

// بناء كائن البيانات الفعّال: كل الحقول المطلوبة موجودة (بقيمة أو فارغة)، بدون تكرار مفاتيح
function buildEffectiveJsonResponse(jsonResponse: Record<string, string> | undefined): Record<string, string> {
  const j = jsonResponse || {};
  const result: Record<string, string> = {};
  for (const f of REQUIRED_KEYS_CONFIG) {
    const val = findFieldValueInData(f.keys, j);
    result[f.setKey] = val != null && val !== '' ? String(val) : '';
  }
  const requiredNormalized = new Set(REQUIRED_KEYS_CONFIG.flatMap((f) => f.keys.map(normalizeKey)));
  for (const [k, v] of Object.entries(j)) {
    if (typeof k !== 'string') continue;
    if (requiredNormalized.has(normalizeKey(k))) continue;
    result[k] = v;
  }
  return result;
}

export default function PDFProcessor() {
  const router = useRouter();
  const { showToast } = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingResult, setProcessingResult] = useState<ProcessingResult | null>(null);
  const [bgGeminiStatus, setBgGeminiStatus] = useState<'idle' | 'running' | 'done' | 'error'>('idle');
  const bgGeminiPromiseRef = useRef<Promise<boolean> | null>(null);
  const [selectedImages, setSelectedImages] = useState<string[]>([]);
  const [selectedProfileImage, setSelectedProfileImage] = useState<string>('');
  const [selectedFullImage, setSelectedFullImage] = useState<string>('');
  const [uploadedImageUrls, setUploadedImageUrls] = useState<string[]>([]);
  const [isUploadingImages, setIsUploadingImages] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');
  const [savedHomemaidId, setSavedHomemaidId] = useState<number | null>(null);
  const [duplicatePassportWorker, setDuplicatePassportWorker] = useState<{
    id: number;
    name: string;
    passport: string;
    officeName?: string;
  } | null>(null);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [currentStep, setCurrentStep] = useState<'upload' | 'select-images' | 'upload-images' | 'extract-data' | 'save'>('upload');
  const [currentModel, setCurrentModel] = useState('gemini-2.5-flash');
  const [isRetryingWithPro, setIsRetryingWithPro] = useState(false);
  const [editingField, setEditingField] = useState<{ key: string; value: string } | null>(null);
  const [phoneDialCode, setPhoneDialCode] = useState<string>('+966');
  const [phoneDialMenuOpen, setPhoneDialMenuOpen] = useState<boolean>(false);
  const [natEditMenuOpen, setNatEditMenuOpen] = useState<boolean>(false);
  const [offices, setOffices] = useState<{ id: number; office: string | null; Country: string | null }[]>([]);
  const [filteredOffices, setFilteredOffices] = useState<{ id: number; office: string | null; Country: string | null }[]>([]);
  const [selectedNationality, setSelectedNationality] = useState<string | null>(null);
  const [invalidOffice, setInvalidOffice] = useState<{ field: string; value: string } | null>(null);
  const [nationalities, setNationalities] = useState<{ id: number; Country: string | null }[]>([]);
  const [invalidNationality, setInvalidNationality] = useState<{ field: string; value: string } | null>(null);
  const [officeNationalities, setOfficeNationalities] = useState<string[]>([]);
  const [selectedOfficeNationality, setSelectedOfficeNationality] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const manualProfileInputRef = useRef<HTMLInputElement>(null);
  const manualFullInputRef = useRef<HTMLInputElement>(null);
  const [isUploadingManualPhoto, setIsUploadingManualPhoto] = useState<'profile' | 'full' | null>(null);
 const [professions, setProfessions] = useState<{ id: number; name: string; gender?: string | null }[]>([]);

  // الجنسيات المتوفرة فعلياً من جدول المكاتب الخارجية فقط
  const activeOfficeCountries = useMemo(() => {
    const map = new Map<string, number>();
    offices.forEach((o) => {
      const c = (o.Country || '').trim();
      if (c) map.set(c, (map.get(c) || 0) + 1);
    });
    if (map.size > 0) {
      return Array.from(map.entries())
        .map(([country, officeCount]) => ({ country, officeCount }))
        .sort((a, b) => a.country.localeCompare(b.country));
    }
    return nationalities
      .filter((n) => n.Country)
      .map((n) => ({ country: n.Country as string, officeCount: 0 }));
  }, [offices, nationalities]);

  // قائمة بادئات الجوال مقتصرة على السعودية + البلدان المتوفرة فعلياً في النظام فقط
  const activePhonePrefixes = useMemo(() => {
    if (activeOfficeCountries.length === 0) return PHONE_COUNTRY_PREFIXES;
    const countryNames = activeOfficeCountries.map((c) => c.country.toLowerCase());
    const filtered = PHONE_COUNTRY_PREFIXES.filter((p) => {
      if (p.dial === '+966' || p.dial === phoneDialCode) return true;
      return countryNames.some((cn) => p.aliases.some((a) => cn.includes(a)));
    });
    // وضع السعودية أولاً ثم باقي الدول المتوفرة
    return filtered.sort((a, b) => (a.dial === '+966' ? -1 : b.dial === '+966' ? 1 : 0));
  }, [activeOfficeCountries, phoneDialCode]);

  // عرض البيانات مع وجود كل الحقول المطلوبة (فارغة إن لم يرسلها Gemini) لملئها يدوياً بدون تكرار
  const displayJsonResponse = useMemo(
    () => buildEffectiveJsonResponse(processingResult?.geminiData?.jsonResponse),
    [processingResult?.geminiData?.jsonResponse]
  );

  // تحديد ما إذا كان الملف لعامل رجالي (من الحقل المستخرج أو من بارامتر الرابط ?gender=male)
  const isMaleMode = useMemo(() => {
    const rawG =
      displayJsonResponse?.gender ||
      displayJsonResponse?.Gender ||
      displayJsonResponse?.sex ||
      displayJsonResponse?.Sex ||
      '';
    const low = String(rawG).toLowerCase().trim();
    if (['male', 'm', 'ذكر', 'رجالي'].includes(low)) return true;
    if (['female', 'f', 'أنثى', 'انثى', 'نسائي'].includes(low)) return false;
    return String(router.query.gender || '').toLowerCase().trim() === 'male';
  }, [displayJsonResponse, router.query.gender]);

  const filteredProfessionsByGender = useMemo(() => {
    const target = isMaleMode ? 'male' : 'female';
    const matching = professions.filter((p) => {
      const g = String(p.gender || '').toLowerCase().trim();
      if (!g) return true;
      return g === target;
    });
    return matching.length > 0 ? matching : professions;
  }, [professions, isMaleMode]);

  // فحص مبكر وفوري لتكرار رقم الجواز بمجرد استخراجه من الذكاء الاصطناعي أو تعديله
  const extractedPassportForCheck = useMemo(() => {
    const raw =
      displayJsonResponse?.Passportnumber ||
      displayJsonResponse?.passport_number ||
      displayJsonResponse?.PassportNumber ||
      displayJsonResponse?.passport ||
      '';
    return String(raw).trim();
  }, [displayJsonResponse]);

  useEffect(() => {
    if (!extractedPassportForCheck || extractedPassportForCheck.length < 4 || savedHomemaidId) {
      setDuplicatePassportWorker(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/homemaid/check-passport?passport=${encodeURIComponent(extractedPassportForCheck)}`
        );
        if (!res.ok || cancelled) return;
        const json = await res.json();
        if (!cancelled) {
          setDuplicatePassportWorker(json.exists && json.worker ? json.worker : null);
        }
      } catch {
        if (!cancelled) setDuplicatePassportWorker(null);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [extractedPassportForCheck, savedHomemaidId]);

  useEffect(() => {
    const fetchOffices = async () => {
      try {
        const res = await fetch('/api/foreign-offices-financial/offices');
        if (!res.ok) {
          return;
        }
        const data = await res.json();
        if (data && Array.isArray(data.offices)) {
          setOffices(data.offices);
          // في البداية، عرض جميع المكاتب
          setFilteredOffices(data.offices);
        }
      } catch (e) {
        console.error('Error fetching offices list:', e);
      }
    };

    const fetchNationalities = async () => {
      try {
        const res = await fetch('/api/nationalities');
        if (!res.ok) {
          return;
        }
        const data = await res.json();
        if (data && Array.isArray(data.nationalities)) {
          setNationalities(data.nationalities);
        }
      } catch (e) {
        console.error('Error fetching nationalities list:', e);
      }
    };
    
   const fetchProfessions = async () => {
      console.log("🔵 Client: Starting fetch request..."); // تتبع 1
      
      try {
        const res = await fetch('/api/professions');
        console.log("🔵 Client: Response status:", res.status); // تتبع 2

        if (!res.ok) {
          console.error('Failed to fetch professions');
          return;
        }
        
        const data = await res.json();
        console.log("🔵 Client: Data received:", data); // تتبع 3: هذا أهم سطر لنعرف شكل البيانات

        // التحقق من نوع البيانات وتعيينها
        if (Array.isArray(data)) {
            console.log("✅ Data is Array, setting state...");
            setProfessions(data);
        } 
        else if (data && Array.isArray(data.professions)) {
            console.log("✅ Data is Object {professions: []}, setting state...");
            setProfessions(data.professions);
        } 
        else {
            console.error("⚠️ Data format is unknown:", data);
        }

      } catch (e) {
        console.error('Error fetching professions list:', e);
      }
    };

  
    fetchProfessions(); // استدعاء الدالة

    fetchOffices();
    fetchNationalities();
  }, []);

  // استخراج الجنسيات الفريدة من offices
  useEffect(() => {
    if (offices.length > 0) {
      const uniqueNationalities = Array.from(
        new Set(
          offices
            .map(office => office.Country)
            .filter((country): country is string => country !== null && country.trim() !== '')
        )
      ).sort();
      setOfficeNationalities(uniqueNationalities);
    }
  }, [offices]);

  // تصفية المكاتب بناءً على الجنسية المختارة
  useEffect(() => {
    if (selectedNationality) {
      const filtered = offices.filter(office => 
        office.Country?.toLowerCase().trim() === selectedNationality.toLowerCase().trim()
      );
      setFilteredOffices(filtered);
    } else {
      // إذا لم يتم اختيار جنسية، عرض جميع المكاتب
      setFilteredOffices(offices);
    }
  }, [selectedNationality, offices]);

  const applySelectedFile = (selectedFile?: File | null) => {
    if (!selectedFile) {
      setError('لم يتم اختيار أي ملف');
      setFile(null);
      return;
    }

    if (selectedFile.type !== 'application/pdf' && !selectedFile.type.startsWith('image/')) {
      setError('يرجى اختيار ملف PDF أو صورة صالحة (JPG, PNG, WEBP)');
      setFile(null);
      return;
    }

    setFile(selectedFile);
    setError('');
    setProcessingResult(null);
    setSelectedImages([]);
    setSelectedProfileImage('');
    setSelectedFullImage('');
    setUploadedImageUrls([]);
    setSaveMessage('');
    setBgGeminiStatus('idle');
    bgGeminiPromiseRef.current = null;

    // بدء استخراج الصور + تحليل الذكاء الاصطناعي تلقائياً وفوراً بالتوازي بدون أي ضغطة إضافية
    handleFileUpload(selectedFile);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    applySelectedFile(e.target.files?.[0]);
  };

  const handleDropFile = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) {
      applySelectedFile(dropped);
    }
  };

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const handleFileUpload = async (fileOverride?: File) => {
    const targetFile = fileOverride || file;
    if (!targetFile) {
      setError('يرجى اختيار ملف أولاً');
      return;
    }

    setIsProcessing(true);
    setError('');

    // تشغيل تحليل الذكاء الاصطناعي بالخلفية بالتوازي مع استخراج الصور لتقليص وقت الانتظار للنصف
    setBgGeminiStatus('running');
    bgGeminiPromiseRef.current = handleDataExtraction('gemini-2.5-flash', targetFile, false);

    try {
      const imageFormData = new FormData();
      imageFormData.append('file', targetFile);

      const imageResponse = await fetch('https://extract.rawaes.com/extract-images', {
        method: 'POST',
        body: imageFormData,
      });

      let extractedImages: string[] = [];
      if (imageResponse.ok) {
        const imageResult = await imageResponse.json();
        extractedImages = (imageResult.image_urls || []).map(normalizeImageUrl);
      }

      // حتى لو لم تُستخرج صور (مثلاً ملف PDF ممسوح ضوئياً)، ننتقل لمرحلة اختيار الصور لرفع/لصق الصورة يدوياً
      setProcessingResult((prev) => ({
        extractedImages,
        geminiData: prev?.geminiData || { jsonResponse: {} },
        errors: prev?.errors || [],
      }));
      setCurrentStep('select-images');
      if (extractedImages.length === 0) {
        showToast('لم يتم العثور على صور منفصلة داخل الملف — يمكنك رفع الصورة أو لصقها بـ Ctrl+V', 'info');
      }
    } catch (err) {
      // في حال فشل خدمة استخراج الصور لا نوقف التدفق — نفتح مرحلة الصور للرفع اليدوي
      setProcessingResult((prev) => ({
        extractedImages: prev?.extractedImages || [],
        geminiData: prev?.geminiData || { jsonResponse: {} },
        errors: prev?.errors || [],
      }));
      setCurrentStep('select-images');
      showToast('تعذّر استخراج الصور تلقائياً — يمكنك رفع الصورة من جهازك أو لصقها بـ Ctrl+V', 'info');
    } finally {
      setIsProcessing(false);
    }
  };

  // رفع صورة يدوياً (من الجهاز أو عبر Ctrl+V) إلى DigitalOcean Spaces مباشرة
  const handleManualImageUpload = async (imgFile: File, target: 'profile' | 'full') => {
    if (!imgFile || !imgFile.type.startsWith('image/')) {
      showToast('يرجى اختيار ملف صورة صالح (JPG, PNG, WEBP)', 'error');
      return;
    }

    setIsUploadingManualPhoto(target);
    setError('');
    try {
      const presignedResponse = await fetchWithTimeout(
        `/api/upload-image-presigned-url/manual-${target}-${Date.now()}`
      );
      if (!presignedResponse.ok) {
        throw new Error('فشل الحصول على رابط الرفع');
      }
      const { url, filePath } = await presignedResponse.json();

      const uploadResponse = await fetchWithTimeout(url, {
        method: 'PUT',
        body: imgFile,
        headers: {
          'Content-Type': imgFile.type || 'image/jpeg',
          'x-amz-acl': 'public-read',
        },
      });
      if (!uploadResponse.ok) {
        throw new Error('فشل رفع الصورة إلى الخادم');
      }

      const finalUrl = normalizeImageUrl(filePath as string);

      setProcessingResult((prev) => {
        const existing = prev?.extractedImages || [];
        const updated = existing.includes(finalUrl) ? existing : [finalUrl, ...existing];
        return {
          extractedImages: updated,
          geminiData: prev?.geminiData || { jsonResponse: {} },
          errors: prev?.errors || [],
        };
      });

      if (target === 'profile') {
        setSelectedProfileImage(finalUrl);
        setUploadedImageUrls((prev) => {
          const next = [...prev];
          next[0] = finalUrl;
          return next;
        });
        setSelectedImages((prev) => {
          const rest = prev.filter((_, idx) => idx !== 0);
          return [finalUrl, ...rest];
        });
        showToast('تم رفع الصورة الشخصية بنجاح', 'success');
      } else {
        setSelectedFullImage(finalUrl);
        setUploadedImageUrls((prev) => {
          const next = [...prev];
          if (!next[0] && selectedProfileImage) next[0] = selectedProfileImage;
          next[1] = finalUrl;
          return next;
        });
        setSelectedImages((prev) => {
          const first = prev[0] || selectedProfileImage;
          return first ? [first, finalUrl] : [finalUrl];
        });
        showToast('تم رفع الصورة بالطول بنجاح', 'success');
      }
    } catch (err: any) {
      const msg = err?.message || 'حدث خطأ أثناء رفع الصورة';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setIsUploadingManualPhoto(null);
    }
  };

  // دعم لصق لقطة شاشة مباشرة بـ Ctrl+V لتعيينها كصورة شخصية فوراً (مثالي للسيفيات الممسوحة ضوئياً)
  useEffect(() => {
    if (currentStep !== 'select-images' && currentStep !== 'save') return;
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.startsWith('image/')) {
          const pastedFile = items[i].getAsFile();
          if (pastedFile) {
            e.preventDefault();
            handleManualImageUpload(pastedFile, 'profile');
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [currentStep, selectedProfileImage]);

  const handleImageSelection = async () => {
    if (!selectedProfileImage) {
      setError('يرجى اختيار الصورة الشخصية على الأقل');
      return;
    }

    const imagesToUpload = [selectedProfileImage];
    if (selectedFullImage) {
      imagesToUpload.push(selectedFullImage);
    }

    setSelectedImages(imagesToUpload);
    setIsUploadingImages(true);
    setError('');

    try {
      // رفع الصور المختارة إلى DigitalOcean بالتوازي (Promise.all) بدلاً من التتابع
      const uploadResults = await Promise.all(
        imagesToUpload.map(async (imageUrl, i) => {
          try {
            // إذا كانت الصورة مرفوعة مسبقاً على DigitalOcean Spaces (مثلاً عبر الرفع اليدوي أو Ctrl+V) لا نعيد رفعها
            if (imageUrl.includes('digitaloceanspaces.com') || uploadedImageUrls.includes(imageUrl)) {
              return imageUrl;
            }
            const imageResponse = await fetchWithTimeout(imageUrl);
            if (!imageResponse.ok) return null;
            const imageBlob = await imageResponse.blob();

            const presignedResponse = await fetchWithTimeout(
              `/api/upload-image-presigned-url/image-${Date.now()}-${i}`
            );
            if (!presignedResponse.ok) return null;
            const { url, filePath } = await presignedResponse.json();

            const uploadResponse = await fetchWithTimeout(url, {
              method: 'PUT',
              body: imageBlob,
              headers: {
                'Content-Type': imageBlob.type || 'image/jpeg',
                'x-amz-acl': 'public-read',
              },
            });
            return uploadResponse.ok ? (filePath as string) : null;
          } catch (imageError) {
            console.error(`Error processing image ${i}:`, imageError);
            return null;
          }
        })
      );

      const uploadedUrls = uploadResults.filter((u): u is string => Boolean(u));

      if (uploadedUrls.length === 0) {
        throw new Error('فشل في رفع جميع الصور');
      }

      setUploadedImageUrls(uploadedUrls);
      setIsUploadingImages(false);

      // إذا كان الذكاء الاصطناعي قد أنهى استخراج البيانات بالخلفية ننتقل مباشرة لصفحة المراجعة فوراً (0 ثانية انتظار!)
      const hasExtractedData =
        processingResult?.geminiData?.jsonResponse &&
        Object.keys(processingResult.geminiData.jsonResponse).length > 0;

      if (hasExtractedData || bgGeminiStatus === 'done') {
        setCurrentStep('save');
        return;
      }

      // إذا كان لا يزال يعمل بالخلفية ننتظر نفس الطلب المفتوح بدون إرسال طلب جديد
      if (bgGeminiPromiseRef.current) {
        setCurrentStep('extract-data');
        const ok = await bgGeminiPromiseRef.current;
        if (ok) {
          setCurrentStep('save');
        }
        return;
      }

      // احتياطاً إذا لم يبدأ أو فشل سابقاً
      setCurrentStep('extract-data');
      if (file) {
        await handleDataExtraction('gemini-2.5-flash', file, true);
      }
    } catch (error: any) {
      console.error('Error uploading images:', error);
      setError(`فشل في رفع الصور المختارة: ${error.message}`);
      setIsUploadingImages(false);
    }
  };

  const uploadSelectedImages = async () => {
    if (selectedImages.length === 0) {
      setError('يرجى اختيار صورة واحدة على الأقل');
      return;
    }

    setIsUploadingImages(true);
    setError('');

    try {
      const uploadedUrls: string[] = [];

      for (let i = 0; i < selectedImages.length; i++) {
        const imageUrl = selectedImages[i];
        
        try {
          // Fetch the image from the extracted URL
          const imageResponse = await fetchWithTimeout(imageUrl);
          if (!imageResponse.ok) {
            console.error(`Failed to fetch image ${i}:`, imageResponse.status);
            continue;
          }

          const imageBlob = await imageResponse.blob();
          
          // Get presigned URL for Digital Ocean - استخدام API جديد
          const presignedResponse = await fetchWithTimeout(`/api/upload-image-presigned-url/image-${Date.now()}-${i}`);
          if (!presignedResponse.ok) {
            console.error(`Failed to get presigned URL for image ${i}:`, presignedResponse.status);
            continue;
          }

          const { url, filePath } = await presignedResponse.json();

          // Upload to Digital Ocean
          const uploadResponse = await fetchWithTimeout(url, {
            method: 'PUT',
            body: imageBlob,
            headers: {
              'Content-Type': imageBlob.type || 'image/jpeg',
              'x-amz-acl': 'public-read',
            },
          });

          if (uploadResponse.ok) {
            uploadedUrls.push(filePath);
            console.log(`Successfully uploaded image ${i}:`, filePath);
          } else {
            console.error(`Failed to upload image ${i}:`, uploadResponse.status);
          }
        } catch (imageError) {
          console.error(`Error processing image ${i}:`, imageError);
          continue;
        }
      }

      if (uploadedUrls.length === 0) {
        throw new Error('فشل في رفع جميع الصور');
      }

      setUploadedImageUrls(uploadedUrls);
      // الانتقال التلقائي لمرحلة استخراج البيانات
      setCurrentStep('extract-data');
    } catch (error: any) {
      console.error('Error uploading images:', error);
      setError(`فشل في رفع الصور المختارة: ${error.message}`);
    } finally {
      setIsUploadingImages(false);
    }
  };

  const handleDataExtraction = async (
    modelName: string = 'gemini-2.5-flash',
    fileOverride?: File,
    autoAdvance: boolean = true
  ): Promise<boolean> => {
    const targetFile = fileOverride || file;
    if (!targetFile) {
      setError('لا يوجد ملف متاح لاستخراج البيانات');
      setBgGeminiStatus('error');
      return false;
    }

    if (autoAdvance) setIsProcessing(true);
    setBgGeminiStatus('running');
    if (autoAdvance) setError('');

    try {
      const geminiFormData = new FormData();
      geminiFormData.append('image', targetFile);
      geminiFormData.append('model', modelName);

      const geminiResponse = await fetch('https://aidoc.rawaes.com/api/gemini', {
        method: 'POST',
        body: geminiFormData,
      });

      if (!geminiResponse.ok) {
        throw new Error('Failed to extract data using Gemini');
      }

      const geminiResult = await geminiResponse.json();
      let cleanedJsonResponse = { ...geminiResult.jsonResponse };

      // تنظيف الحقول المكررة - الاحتفاظ بالقيمة الممتلئة
      const removeDuplicateFields = (data: Record<string, any>) => {
        const cleaned: Record<string, any> = {};
        const processedKeys = new Set<string>();
        
        // قائمة الحقول المترادفة (الحقول التي تعبر عن نفس الشيء)
        const synonymGroups = [
          ['name', 'full_name', 'Name', 'FullName'],
          ['nationality', 'Nationality', 'nationalitycopy', 'Nationalitycopy', 'nationality', 'Nationality', 'nationalitycopy', 'Nationalitycopy'],
          ['religion', 'Religion', 'religion', 'Religion', 'religion', 'Religion', 'religion', 'Religion'],
          ['marital_status', 'MaritalStatus', 'maritalStatus', 'maritalstatus'],
          ['date_of_birth', 'birthDate', 'BirthDate', 'age', 'dateofbirth', 'DateOfBirth', 'birth_date', 'Birth_Date'],
          ['passport_number', 'passport', 'PassportNumber', 'Passportnumber', 'passportNumber', 'passportnumber'],
          ['office_name', 'company_name', 'OfficeName', 'CompanyName'],
          ['passport_issue_date', 'passportStart', 'passportStartDate', 'PassportStartDate'],
          ['passport_expiration', 'passportEnd', 'passportEndDate', 'PassportEndDate'],
          ['mobile', 'phone', 'Mobile', 'Phone'],
          ['weight', 'Weight'],
          ['height', 'Height'],
          ['children_count', 'children', 'Children'],
          ['job_title', 'jobTitle', 'JobTitle', 'profession', 'Profession', 'job', 'Job'],
          ['salary', 'Salary'],
          ['educationLevel', 'education_level', 'EducationLevel', 'education', 'Education'],
          ['arabicLevel', 'arabic_level', 'ArabicLevel', 'ArabicLanguageLeveL'],
          ['englishLevel', 'english_level', 'EnglishLevel', 'EnglishLanguageLevel'],
          ['experienceField', 'experience_field', 'ExperienceField', 'experience', 'Experience'],
          ['experienceYears', 'experience_years', 'ExperienceYears', 'years_of_experience'],
        ];

        // معالجة كل مجموعة مترادفة
        synonymGroups.forEach(group => {
          const values: Array<{ key: string; value: any }> = [];
          const allValues: Array<{ key: string; value: any }> = [];
          
          // جمع جميع القيم من الحقول المترادفة
          group.forEach(key => {
            if (data.hasOwnProperty(key)) {
              const value = data[key];
              allValues.push({ key, value });
              
              const normalizedValue = value !== null && value !== undefined 
                ? String(value).trim().toLowerCase() 
                : '';
              
              // التحقق من أن القيمة ليست فارغة
              const isEmpty = !normalizedValue || 
                              normalizedValue === 'null' || 
                              normalizedValue === 'undefined' || 
                              normalizedValue === '';
              
              if (!isEmpty) {
                values.push({ key, value: data[key] });
              }
            }
          });

          // إذا كانت هناك قيم متعددة ممتلئة
          if (values.length > 0) {
            // التحقق من التطابق: إذا كانت جميع القيم متطابقة، احتفظ بأول حقل في المجموعة
            const firstValue = String(values[0].value).trim().toLowerCase();
            const allMatch = values.every(v => String(v.value).trim().toLowerCase() === firstValue);
            
            if (allMatch) {
              // إذا كانت جميع القيم متطابقة، احتفظ بأول حقل في المجموعة
              const firstKeyInGroup = group.find(key => 
                values.some(v => v.key === key)
              );
              if (firstKeyInGroup) {
                const matchedValue = values.find(v => v.key === firstKeyInGroup);
                if (matchedValue) {
                  cleaned[matchedValue.key] = matchedValue.value;
                }
              }
            } else {
              // إذا كانت القيم مختلفة، اختر الأفضل (الأطول أولاً، ثم حسب ترتيب المجموعة)
              values.sort((a, b) => {
                const aStr = String(a.value).trim();
                const bStr = String(b.value).trim();
                
                // الأطول أولاً
                if (bStr.length !== aStr.length) {
                  return bStr.length - aStr.length;
                }
                
                // ثم حسب ترتيب المجموعة (الأول في القائمة له أولوية أعلى)
                const aIndex = group.indexOf(a.key);
                const bIndex = group.indexOf(b.key);
                return aIndex - bIndex;
              });

              // الاحتفاظ بأفضل قيمة فقط
              const bestValue = values[0];
              cleaned[bestValue.key] = bestValue.value;
            }
            
            // إضافة المفاتيح الأخرى للمعالجة لتجنب إضافتها مرة أخرى
            group.forEach(key => processedKeys.add(key));
          } else if (allValues.length > 0) {
            // إذا كانت جميع القيم فارغة، احتفظ بأول حقل في المجموعة
            const firstKey = group.find(key => data.hasOwnProperty(key));
            if (firstKey) {
              cleaned[firstKey] = data[firstKey];
              group.forEach(key => processedKeys.add(key));
            }
          }
        });

        // إضافة الحقول الأخرى التي لم يتم معالجتها
        Object.keys(data).forEach(key => {
          if (!processedKeys.has(key)) {
            cleaned[key] = data[key];
          }
        });

        return cleaned;
      };

      cleanedJsonResponse = removeDuplicateFields(cleanedJsonResponse);
      
      // حذف حقل display_order إذا تم استخراجه بالخطأ
      delete cleanedJsonResponse.display_order;
      delete cleanedJsonResponse.DisplayOrder;
      delete cleanedJsonResponse.displayOrder;
      
      // التحقق من religion وتطبيع الصيغ الإنجليزية والعربية (مثل Roman Catholic -> Non-Muslim - غير مسلم)
      const religionValue = cleanedJsonResponse.religion || cleanedJsonResponse.Religion;
      const normalizedRel = normalizeReligionValue(religionValue);
      cleanedJsonResponse.religion = normalizedRel;
      delete cleanedJsonResponse.Religion;

      // التحقق من educationLevel وتطبيع الصيغ الشائعة (مثل HIGH SCHOOL GRADUATE -> High school - ثانوي)
      const educationValue = cleanedJsonResponse.educationLevel || cleanedJsonResponse.EducationLevel || cleanedJsonResponse.education_level || cleanedJsonResponse.education || cleanedJsonResponse.Education;
      cleanedJsonResponse.educationLevel = normalizeEducationValue(educationValue);
      delete cleanedJsonResponse.EducationLevel;
      delete cleanedJsonResponse.education_level;
      delete cleanedJsonResponse.education;
      delete cleanedJsonResponse.Education;

      // تطبيع الطول (تحويل 5'0" / 5ft 2in / 1.65m إلى سنتيمتر صافي)
      const rawHeight = cleanedJsonResponse.height || cleanedJsonResponse.Height;
      if (rawHeight) {
        cleanedJsonResponse.height = normalizeHeightToCm(rawHeight);
        delete cleanedJsonResponse.Height;
      }

      // تطبيع الوزن (إزالة KG وتحويل lbs إلى كجم صافي)
      const rawWeight = cleanedJsonResponse.weight || cleanedJsonResponse.Weight;
      if (rawWeight) {
        cleanedJsonResponse.weight = normalizeWeightToKg(rawWeight);
        delete cleanedJsonResponse.Weight;
      }
      
      // التحقق من maritalStatus
      const maritalStatusValue = cleanedJsonResponse.maritalStatus || cleanedJsonResponse.marital_status || cleanedJsonResponse.MaritalStatus || cleanedJsonResponse.maritalstatus;
      if (maritalStatusValue && !isValueInOptions(String(maritalStatusValue), maritalStatusOptions)) {
        const msLow = String(maritalStatusValue).toLowerCase().trim();
        if (/single|unmarried|أعزب|عزباء|عازب/.test(msLow)) {
          cleanedJsonResponse.maritalStatus = 'Single - عازبة';
        } else if (/married|متزوج/.test(msLow)) {
          cleanedJsonResponse.maritalStatus = 'Married - متزوجة';
        } else if (/divorced|widow|مطلق|أرمل/.test(msLow)) {
          cleanedJsonResponse.maritalStatus = 'Divorced - مطلقة';
        } else {
          delete cleanedJsonResponse.maritalStatus;
        }
        delete cleanedJsonResponse.marital_status;
        delete cleanedJsonResponse.MaritalStatus;
        delete cleanedJsonResponse.maritalstatus;
      }
      
      // التحقق من skills object
      if (cleanedJsonResponse.skills) {
        try {
          const skills = typeof cleanedJsonResponse.skills === 'string' 
            ? JSON.parse(cleanedJsonResponse.skills) 
            : cleanedJsonResponse.skills;
          
          if (typeof skills === 'object' && skills !== null) {
            const validatedSkills: Record<string, any> = {};
            Object.entries(skills).forEach(([key, value]) => {
              if (value && isValueInOptions(String(value), skillLevels)) {
                validatedSkills[key] = value;
              }
            });
            
            if (Object.keys(validatedSkills).length > 0) {
              cleanedJsonResponse.skills = JSON.stringify(validatedSkills);
            } else {
              delete cleanedJsonResponse.skills;
            }
          }
        } catch {
          // إذا فشل التحليل، احذف الحقل
          delete cleanedJsonResponse.skills;
        }
      }
      
      // التحقق من languages_spoken object
      if (cleanedJsonResponse.languages_spoken) {
        try {
          const languages = typeof cleanedJsonResponse.languages_spoken === 'string' 
            ? JSON.parse(cleanedJsonResponse.languages_spoken) 
            : cleanedJsonResponse.languages_spoken;
          
          if (typeof languages === 'object' && languages !== null) {
            const validatedLanguages: Record<string, any> = {};
            Object.entries(languages).forEach(([key, value]) => {
              if (value && isValueInOptions(String(value), skillLevels)) {
                validatedLanguages[key] = value;
              }
            });
            
            if (Object.keys(validatedLanguages).length > 0) {
              cleanedJsonResponse.languages_spoken = JSON.stringify(validatedLanguages);
            } else {
              delete cleanedJsonResponse.languages_spoken;
            }
          }
        } catch {
          // إذا فشل التحليل، احذف الحقل
          delete cleanedJsonResponse.languages_spoken;
        }
      }
      
      // استبعاد اسم شركتنا (شركة روائس للاستقدام) إذا قرأه الذكاء الاصطناعي بالخطأ كمكتب خارجي لأننا وسيط ولسنا مكتباً خارجياً
      const rawExtractedOffice =
        cleanedJsonResponse.company_name ||
        cleanedJsonResponse.CompanyName ||
        cleanedJsonResponse.office_name ||
        cleanedJsonResponse.OfficeName;
      if (rawExtractedOffice && /روائس|rawaes/i.test(String(rawExtractedOffice))) {
        delete cleanedJsonResponse.company_name;
        delete cleanedJsonResponse.CompanyName;
        delete cleanedJsonResponse.office_name;
        delete cleanedJsonResponse.OfficeName;
      }

      // تعبئة الجنس تلقائياً من الصفحة التي دخل منها الموظف (?gender=female|male) إذا لم يستخرجه الذكاء الاصطناعي
      const existingGender =
        cleanedJsonResponse.gender ||
        cleanedJsonResponse.Gender ||
        cleanedJsonResponse.sex ||
        cleanedJsonResponse.Sex;
      const routeGender = String(router.query.gender || '').toLowerCase().trim();
      if (!existingGender && (routeGender === 'female' || routeGender === 'male')) {
        cleanedJsonResponse.gender = routeGender;
      }

      // تطبيع عدد الأطفال: إذا لم يُذكر في السيرة الذاتية نضع 0 افتراضياً لعدم تعطيل الحفظ
      const rawChildren =
        cleanedJsonResponse.children_count ??
        cleanedJsonResponse.children ??
        cleanedJsonResponse.Children;
      if (
        rawChildren === undefined ||
        rawChildren === null ||
        String(rawChildren).trim() === '' ||
        String(rawChildren).trim().toLowerCase() === 'null' ||
        String(rawChildren).trim().toLowerCase() === 'undefined'
      ) {
        cleanedJsonResponse.children_count = '0';
      }

      const geminiData = { jsonResponse: cleanedJsonResponse };

      // أولاً: التحقق من الجنسية والتعرف عليها بمطابقة ذكية (تتجاوز الأخطاء الإملائية مثل PAKITAN وتستنتج من بادئة الجوال +92)
      const extractedNationality = geminiData.jsonResponse.nationality || geminiData.jsonResponse.Nationality;
      const extractedPhoneForNat =
        geminiData.jsonResponse.mobile ||
        geminiData.jsonResponse.phone ||
        geminiData.jsonResponse.Mobile ||
        geminiData.jsonResponse.Phone;
      const matchedNationality = matchNationalitySmart(
        extractedNationality,
        nationalities,
        extractedPhoneForNat
      );

      if (matchedNationality && matchedNationality.Country) {
        // تم التعرف على الجنسية - تثبيت القيمة الرسمية وتصفية المكاتب بناءً عليها
        const nationalityCountry = matchedNationality.Country;
        geminiData.jsonResponse.nationality = nationalityCountry;
        delete geminiData.jsonResponse.Nationality;
        setSelectedNationality(nationalityCountry);
        setInvalidNationality(null);

        // تصفية المكاتب للجنسية المختارة
        const filtered = offices.filter(
          (office) =>
            office.Country?.toLowerCase().trim() === nationalityCountry.toLowerCase().trim()
        );
        setFilteredOffices(filtered);

        // التحقق من أن المكتب المستخرج ينتمي للجنسية المختارة (بمطابقة ذكية تتجاوز النقاط والفواصل والأسماء المختصرة)
        const extractedOfficeName =
          geminiData.jsonResponse.company_name ||
          geminiData.jsonResponse.CompanyName ||
          geminiData.jsonResponse.office_name ||
          geminiData.jsonResponse.OfficeName;

        if (extractedOfficeName) {
          const matchedOffice = matchOfficeSmart(extractedOfficeName, filtered);

          if (matchedOffice && matchedOffice.office) {
            // تثبيت الاسم الرسمي المطابق من قاعدة البيانات تلقائياً
            geminiData.jsonResponse.company_name = matchedOffice.office;
            geminiData.jsonResponse.office_name = matchedOffice.office;
            delete geminiData.jsonResponse.CompanyName;
            delete geminiData.jsonResponse.OfficeName;
            setInvalidOffice(null);
          } else {
            // المكتب غير موجود في قائمة مكاتب هذه الجنسية
            const officeField =
              geminiData.jsonResponse.company_name || geminiData.jsonResponse.CompanyName
                ? 'company_name'
                : 'office_name';
            setInvalidOffice({ field: officeField, value: String(extractedOfficeName) });
            setSelectedOfficeNationality(nationalityCountry);
          }
        } else {
          setInvalidOffice(null);
        }
      } else if (extractedNationality && nationalities.length > 0) {
        // الجنسية غير موجودة في القائمة
        setInvalidNationality({ field: 'nationality', value: String(extractedNationality) });
        setSelectedNationality(null);
        setFilteredOffices(offices);
        setInvalidOffice(null);
      } else {
        // لم يتم استخراج جنسية
        setSelectedNationality(null);
        setFilteredOffices(offices);
        setInvalidNationality({ field: 'nationality', value: 'غير متوفرة' });

        // التحقق من المكتب بدون تصفية بمطابقة ذكية
        const extractedOfficeName =
          geminiData.jsonResponse.company_name ||
          geminiData.jsonResponse.CompanyName ||
          geminiData.jsonResponse.office_name ||
          geminiData.jsonResponse.OfficeName;
        if (extractedOfficeName) {
          const matchedOffice = matchOfficeSmart(extractedOfficeName, offices);
          if (matchedOffice && matchedOffice.office) {
            geminiData.jsonResponse.company_name = matchedOffice.office;
            geminiData.jsonResponse.office_name = matchedOffice.office;
            delete geminiData.jsonResponse.CompanyName;
            delete geminiData.jsonResponse.OfficeName;
            setInvalidOffice(null);
          } else if (offices.length > 0) {
            const officeField =
              geminiData.jsonResponse.company_name || geminiData.jsonResponse.CompanyName
                ? 'company_name'
                : 'office_name';
            setInvalidOffice({ field: officeField, value: String(extractedOfficeName) });
          } else {
            setInvalidOffice(null);
          }
        } else {
          setInvalidOffice(null);
        }
      }

      // التحقق من المهنة بمطابقة عربي وإنجليزي ضد مهن النظام، وإذا لم تُطابق تبقى فارغة (غير محدد)
      const extractedProfession = geminiData.jsonResponse.job_title || 
                                   geminiData.jsonResponse.JobTitle || 
                                   geminiData.jsonResponse.profession || 
                                   geminiData.jsonResponse.Profession || 
                                   geminiData.jsonResponse.job || 
                                   geminiData.jsonResponse.Job;
      
      if (extractedProfession && professions.length > 0) {
        const matchedProfession = matchProfessionBilingual(extractedProfession, professions);
        if (matchedProfession) {
          geminiData.jsonResponse.job_title = matchedProfession.name;
          delete geminiData.jsonResponse.JobTitle;
          delete geminiData.jsonResponse.profession;
          delete geminiData.jsonResponse.Profession;
          delete geminiData.jsonResponse.job;
          delete geminiData.jsonResponse.Job;
        } else {
          // المهنة غير موجودة في قائمة مهن النظام - تبقى غير محددة
          delete geminiData.jsonResponse.job_title;
          delete geminiData.jsonResponse.JobTitle;
          delete geminiData.jsonResponse.profession;
          delete geminiData.jsonResponse.Profession;
          delete geminiData.jsonResponse.job;
          delete geminiData.jsonResponse.Job;
        }
      }

      setProcessingResult((prev) =>
        prev
          ? { ...prev, geminiData }
          : { extractedImages: [], geminiData, errors: [] }
      );
      setCurrentModel(modelName);
      setBgGeminiStatus('done');
      if (autoAdvance) {
        setCurrentStep('save');
      }
      return true;
    } catch (err) {
      setBgGeminiStatus('error');
      if (autoAdvance) {
        setError(err instanceof Error ? err.message : 'حدث خطأ أثناء استخراج البيانات');
      }
      return false;
    } finally {
      if (autoAdvance) setIsProcessing(false);
    }
  };

  const handleProfileImageSelect = (imageUrl: string) => {
    // Toggle selection: if already selected, unselect it
    if (selectedProfileImage === imageUrl) {
      setSelectedProfileImage('');
    } else {
      setSelectedProfileImage(imageUrl);
    }
  };

  const handleFullImageSelect = (imageUrl: string) => {
    // Toggle selection: if already selected, unselect it
    if (selectedFullImage === imageUrl) {
      setSelectedFullImage('');
    } else {
      setSelectedFullImage(imageUrl);
    }
  };

  const handleProModelRetry = async () => {
    setIsRetryingWithPro(true);
    setError('');
    
    try {
      await handleDataExtraction('gemini-2.0-flash-exp');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred during pro model extraction');
    } finally {
      setIsRetryingWithPro(false);
    }
  };

  const handleOfficeNationalityChange = (nationality: string) => {
    setSelectedOfficeNationality(nationality);
    // تصفية المكاتب بناءً على الجنسية المختارة
    if (nationality) {
      const filtered = offices.filter(office => 
        office.Country?.toLowerCase().trim() === nationality.toLowerCase().trim()
      );
      setFilteredOffices(filtered);
    } else {
      setFilteredOffices(offices);
    }
  };

  const handleOfficeSelection = (selectedOffice: string) => {
    if (!processingResult || !invalidOffice) return;
    
    // التحقق من أن المكتب ينتمي للجنسية المختارة (إن وجدت)
    const currentNationality = selectedOfficeNationality || selectedNationality;
    if (currentNationality) {
      const selectedOfficeObj = offices.find(o => o.office?.toLowerCase().trim() === selectedOffice.toLowerCase().trim());
      if (selectedOfficeObj && selectedOfficeObj.Country?.toLowerCase().trim() !== currentNationality.toLowerCase().trim()) {
        setError('المكتب المختار لا ينتمي للجنسية المحددة. يرجى اختيار مكتب صحيح.');
        return;
      }
    }
    
    const updatedData = { ...processingResult.geminiData.jsonResponse };
    
    // تحديث الحقل المناسب (office_name أو company_name)
    if (invalidOffice.field === 'office_name') {
      updatedData.office_name = selectedOffice;
      updatedData.OfficeName = selectedOffice;
    } else {
      updatedData.company_name = selectedOffice;
      updatedData.CompanyName = selectedOffice;
    }
    
    setProcessingResult({
      ...processingResult,
      geminiData: { jsonResponse: updatedData }
    });
    
    setInvalidOffice(null);
    setSelectedOfficeNationality(null);
  };

  const handleNationalitySelection = (selectedNationality: string) => {
    if (!processingResult) return;
    
    const updatedData = { ...processingResult.geminiData.jsonResponse };
    
    // تحديث الحقل nationality
    updatedData.nationality = selectedNationality;
    updatedData.Nationality = selectedNationality;
    
    setProcessingResult({
      ...processingResult,
      geminiData: { jsonResponse: updatedData }
    });
    
    // تصفية المكاتب بناءً على الجنسية المختارة
    setSelectedNationality(selectedNationality);
    const filtered = offices.filter(office => 
      office.Country?.toLowerCase().trim() === selectedNationality.toLowerCase().trim()
    );
    setFilteredOffices(filtered);
    
    // التحقق من المكتب المستخرج - إذا كان موجوداً، التحقق من أنه ينتمي للجنسية الجديدة
    const extractedOfficeName = updatedData.company_name || updatedData.CompanyName || updatedData.office_name || updatedData.OfficeName;
    if (extractedOfficeName) {
      const normalizedOffice = String(extractedOfficeName).toLowerCase().trim();
      const matchedOffice = filtered.find(o => o.office?.toLowerCase().trim() === normalizedOffice);
      
      if (!matchedOffice && filtered.length > 0) {
        // المكتب لا ينتمي للجنسية المختارة
        const officeField = updatedData.company_name || updatedData.CompanyName ? 'company_name' : 'office_name';
        setInvalidOffice({ field: officeField, value: String(extractedOfficeName) });
        setSelectedOfficeNationality(selectedNationality);
      } else if (!matchedOffice && filtered.length === 0) {
        // لا توجد مكاتب لهذه الجنسية
        const officeField = updatedData.company_name || updatedData.CompanyName ? 'company_name' : 'office_name';
        setInvalidOffice({ field: officeField, value: String(extractedOfficeName) });
        setSelectedOfficeNationality(selectedNationality);
      } else {
        setInvalidOffice(null);
      }
    }
    
    setInvalidNationality(null);
  };

  const startEditingField = (key: string, value: any) => {
    const kLow = key.toLowerCase();
    if (kLow === 'phone' || kLow === 'mobile' || kLow === 'phonenumber' || kLow === 'phone_number') {
      const raw = value && String(value) !== 'null' && String(value) !== 'undefined' ? String(value).trim() : '';
      const matchedFromPhone = findDialEntryByPhone(raw);
      const matchedFromNat = findDialEntryByNationality(selectedNationality);
      const chosenDial = matchedFromPhone?.dial || matchedFromNat?.dial || '+966';
      setPhoneDialCode(chosenDial);
      setPhoneDialMenuOpen(false);
      let localPart = raw;
      if (matchedFromPhone) {
        localPart = raw.replace(/^00/, '+').slice(matchedFromPhone.dial.length).trim();
      }
      setEditingField({ key, value: localPart });
      return;
    }

    // معالجة القيم الفارغة أو null أو undefined
    let baseVal = '';
    if (value !== null && value !== undefined) {
      const strVal = String(value);
      // إذا كانت القيمة 'null' أو 'undefined' أو فارغة، نتركها فارغة
      if (strVal !== 'null' && strVal !== 'undefined' && strVal.trim() !== '') {
        baseVal = strVal;
        
        // معالجة خاصة للحقول التي تحتوي على "Date" - تحويل إلى صيغة YYYY-MM-DD
        if (key.toLowerCase().includes('date') || key.toLowerCase().includes('birth') || 
            key.toLowerCase().includes('start') || key.toLowerCase().includes('end') || 
            key.toLowerCase().includes('expiration') || key.toLowerCase().includes('expiry')) {
          try {
            // محاولة تحويل التاريخ إلى صيغة YYYY-MM-DD
            const date = new Date(baseVal);
            if (!isNaN(date.getTime())) {
              // تحويل إلى صيغة YYYY-MM-DD
              const year = date.getFullYear();
              const month = String(date.getMonth() + 1).padStart(2, '0');
              const day = String(date.getDate()).padStart(2, '0');
              baseVal = `${year}-${month}-${day}`;
            } else if (baseVal.match(/^\d{4}-\d{2}-\d{2}$/)) {
              // إذا كانت بالفعل في صيغة YYYY-MM-DD، اتركها كما هي
              baseVal = baseVal;
            }
          } catch (e) {
            // في حالة الخطأ، اترك القيمة كما هي
            console.warn('Error parsing date:', e);
          }
        }
      }
    }
    // إذا كان الحقل هو office_name وكان company_name موجوداً، استخدم company_name للتعديل
    const editKey = (key === 'office_name' || key === 'OfficeName') && processingResult?.geminiData?.jsonResponse?.company_name
      ? 'company_name'
      : key;
    setEditingField({ key: editKey, value: baseVal });
  };

  const cancelEditingField = () => {
    setEditingField(null);
  };

  const saveOfficeFieldDirectly = (fieldKey: string, value: string) => {
    if (!processingResult || !value) return;
    
    // التحقق من المكتب
    const normalizedValue = String(value).toLowerCase().trim();
    
    // إذا كانت هناك جنسية مختارة، تحقق من أن المكتب ينتمي لها
    if (selectedNationality) {
      const filtered = offices.filter(office => 
        office.Country?.toLowerCase().trim() === selectedNationality.toLowerCase().trim()
      );
      const matchedOffice = filtered.find(o => o.office?.toLowerCase().trim() === normalizedValue);
      
      if (!matchedOffice && filtered.length > 0) {
        setError('المكتب المُدخل لا ينتمي للجنسية المحددة. يرجى اختيار مكتب صحيح.');
        return;
      } else if (!matchedOffice && filtered.length === 0) {
        setError('لا توجد مكاتب للجنسية المحددة.');
        return;
      }
    } else {
      // لا توجد جنسية مختارة - التحقق من وجود المكتب في القائمة العامة
      const officeNames = offices.map(o => o.office?.toLowerCase().trim()).filter(Boolean);
      const isValidOffice = officeNames.some(officeName => officeName === normalizedValue);
      
      if (!isValidOffice && offices.length > 0) {
        setError('المكتب المُدخل غير موجود في قائمة المكاتب. يرجى اختيار مكتب صحيح.');
        return;
      }
    }
    
    // حفظ القيمة
    setProcessingResult((prev) => {
      if (!prev) return prev;
      const updatedJson = { ...prev.geminiData.jsonResponse };
      
      // تحديث جميع حقول المكتب
      if (fieldKey === 'office_name' || fieldKey === 'OfficeName') {
        updatedJson.office_name = value;
        updatedJson.OfficeName = value;
        if (updatedJson.company_name || updatedJson.CompanyName) {
          updatedJson.company_name = value;
          updatedJson.CompanyName = value;
        }
      } else if (fieldKey === 'company_name' || fieldKey === 'CompanyName') {
        updatedJson.company_name = value;
        updatedJson.CompanyName = value;
        updatedJson.office_name = value;
        updatedJson.OfficeName = value;
      }
      
      return {
        ...prev,
        geminiData: {
          ...prev.geminiData,
          jsonResponse: updatedJson,
        },
      };
    });
    setInvalidOffice(null);
  };

  // دالة معالجة تغيير الخبرة (تلقائية السنوات)
  const handleExperienceChange = (selectedExperience: string) => {
    if (!processingResult) return;
    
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
    
    const updatedData = { ...processingResult.geminiData.jsonResponse };
    
    // تحديث experienceField
    updatedData.experienceField = selectedExperience;
    updatedData.experience_field = selectedExperience;
    updatedData.ExperienceField = selectedExperience;
    updatedData.experience = selectedExperience;
    updatedData.Experience = selectedExperience;
    
    // تحديث experienceYears تلقائياً
    if (autoYears) {
      updatedData.experienceYears = autoYears;
      updatedData.experience_years = autoYears;
      updatedData.ExperienceYears = autoYears;
      updatedData.years_of_experience = autoYears;
    }
    
    setProcessingResult({
      ...processingResult,
      geminiData: { jsonResponse: updatedData }
    });
    
    setEditingField(null);
  };

  const saveEditingField = () => {
    if (!editingField || !processingResult) return;

    const { key, value } = editingField;
    
    // التحقق من جواز السفر - يقبل أرقام وحروف فقط
    if ((key === 'passport_number' || key === 'passport' || key === 'PassportNumber' || key === 'Passportnumber' || key === 'passportNumber' || key === 'passportnumber') && value) {
      const passportValue = String(value).trim();
      // التحقق من أن القيمة تحتوي على أرقام وحروف فقط (لا رموز خاصة)
      if (!/^[a-zA-Z0-9]+$/.test(passportValue)) {
        setError('رقم جواز السفر يجب أن يحتوي على أرقام وحروف فقط (بدون رموز خاصة)');
        return;
      }
    }
    
    // التحقق من الراتب - يقبل أرقام فقط وليس أكثر من 5 خانات
    if ((key === 'salary' || key === 'Salary') && value) {
      const salaryValue = String(value).trim();
      // التحقق من أن القيمة أرقام فقط
      if (!/^\d+$/.test(salaryValue)) {
        setError('الراتب يجب أن يحتوي على أرقام فقط');
        return;
      }
      // التحقق من أن الراتب ليس أكثر من 5 خانات
      if (salaryValue.length > 5) {
        setError('الراتب يجب ألا يتجاوز 5 خانات');
        return;
      }
    }
    
    // التحقق من المهنة إذا كان الحقل المُعدل هو job_title أو profession
    if ((key === 'job_title' || key === 'profession' || key === 'job' || key === 'Job') && value) {
      const normalizedValue = String(value).toLowerCase().trim();
      const matchedProfession = professions.find(p => 
        p.name?.toLowerCase().trim() === normalizedValue
      );
      
      if (!matchedProfession && professions.length > 0) {
        setError('المهنة المُدخلة غير موجودة في قائمة المهن. يرجى اختيار مهنة صحيحة من القائمة.');
        setEditingField(null);
        return;
      }
    }

    // التحقق من الجنسية أولاً إذا كان الحقل المُعدل هو nationality
    if ((key === 'nationality' || key === 'Nationality') && value) {
      const nationalityNames = nationalities.map(n => n.Country?.toLowerCase().trim()).filter(Boolean);
      const normalizedValue = String(value).toLowerCase().trim();
      const matchedNationality = nationalities.find(n => 
        n.Country?.toLowerCase().trim() === normalizedValue
      );
      
      if (matchedNationality && matchedNationality.Country) {
        // تم التعرف على الجنسية - تصفية المكاتب بناءً عليها
        const nationalityCountry = matchedNationality.Country;
        setSelectedNationality(nationalityCountry);
        setInvalidNationality(null);
        
        // تصفية المكاتب للجنسية المختارة
        const filtered = offices.filter(office => 
          office.Country?.toLowerCase().trim() === nationalityCountry.toLowerCase().trim()
        );
        setFilteredOffices(filtered);
        
        // التحقق من المكتب الحالي - إذا كان موجوداً، التحقق من أنه ينتمي للجنسية الجديدة
        const currentOffice = processingResult.geminiData.jsonResponse.company_name || 
                             processingResult.geminiData.jsonResponse.CompanyName || 
                             processingResult.geminiData.jsonResponse.office_name || 
                             processingResult.geminiData.jsonResponse.OfficeName;
        if (currentOffice) {
          const normalizedOffice = String(currentOffice).toLowerCase().trim();
          const matchedOffice = filtered.find(o => o.office?.toLowerCase().trim() === normalizedOffice);
          
          if (!matchedOffice && filtered.length > 0) {
            // المكتب لا ينتمي للجنسية الجديدة
            const officeField = processingResult.geminiData.jsonResponse.company_name || processingResult.geminiData.jsonResponse.CompanyName ? 'company_name' : 'office_name';
            setInvalidOffice({ field: officeField, value: String(currentOffice) });
            setSelectedOfficeNationality(nationalityCountry);
          } else if (!matchedOffice && filtered.length === 0) {
            // لا توجد مكاتب لهذه الجنسية
            const officeField = processingResult.geminiData.jsonResponse.company_name || processingResult.geminiData.jsonResponse.CompanyName ? 'company_name' : 'office_name';
            setInvalidOffice({ field: officeField, value: String(currentOffice) });
            setSelectedOfficeNationality(nationalityCountry);
          } else {
            setInvalidOffice(null);
          }
        }
      } else if (nationalities.length > 0) {
        setError('الجنسية المُدخلة غير موجودة في قائمة الجنسيات. يرجى اختيار جنسية صحيحة.');
        setInvalidNationality({ field: 'nationality', value: String(value) });
        setEditingField(null);
        return;
      } else {
        setInvalidNationality(null);
      }
    }

    // التحقق من المكتب إذا كان الحقل المُعدل هو office_name أو company_name
    if ((key === 'office_name' || key === 'OfficeName' || key === 'company_name' || key === 'CompanyName') && value) {
      const normalizedValue = String(value).toLowerCase().trim();
      
      // إذا كانت هناك جنسية مختارة، تحقق من أن المكتب ينتمي لها
      if (selectedNationality) {
        const filtered = offices.filter(office => 
          office.Country?.toLowerCase().trim() === selectedNationality.toLowerCase().trim()
        );
        const matchedOffice = filtered.find(o => o.office?.toLowerCase().trim() === normalizedValue);
        
        if (!matchedOffice && filtered.length > 0) {
          setError('المكتب المُدخل لا ينتمي للجنسية المحددة. يرجى اختيار مكتب صحيح.');
          const officeField = (key === 'office_name' || key === 'OfficeName') ? 'office_name' : 'company_name';
          setInvalidOffice({ field: officeField, value: String(value) });
          setSelectedOfficeNationality(selectedNationality);
          setEditingField(null);
          return;
        } else if (!matchedOffice && filtered.length === 0) {
          setError('لا توجد مكاتب للجنسية المحددة.');
          const officeField = (key === 'office_name' || key === 'OfficeName') ? 'office_name' : 'company_name';
          setInvalidOffice({ field: officeField, value: String(value) });
          setSelectedOfficeNationality(selectedNationality);
          setEditingField(null);
          return;
        } else {
          setInvalidOffice(null);
        }
      } else {
        // لا توجد جنسية مختارة - التحقق من وجود المكتب في القائمة العامة
        const officeNames = offices.map(o => o.office?.toLowerCase().trim()).filter(Boolean);
        const isValidOffice = officeNames.some(officeName => officeName === normalizedValue);
        
        if (!isValidOffice && offices.length > 0) {
          setError('المكتب المُدخل غير موجود في قائمة المكاتب. يرجى اختيار مكتب صحيح.');
          const officeField = (key === 'office_name' || key === 'OfficeName') ? 'office_name' : 'company_name';
          setInvalidOffice({ field: officeField, value: String(value) });
          setEditingField(null);
          return;
        } else {
          setInvalidOffice(null);
        }
      }
    }
    
    setProcessingResult((prev) => {
      if (!prev) return prev;
      const updatedJson = { ...prev.geminiData.jsonResponse };
      
      // إذا تم تعديل office_name، قم بتحديث company_name أيضاً إذا كان موجوداً
      if (key === 'office_name' || key === 'OfficeName') {
        updatedJson[key] = value;
        updatedJson[key === 'office_name' ? 'OfficeName' : 'office_name'] = value;
        // إذا كان company_name موجوداً، قم بتحديثه أيضاً
        if (updatedJson.company_name || updatedJson.CompanyName) {
          updatedJson.company_name = value;
          updatedJson.CompanyName = value;
        }
      } else if (key === 'company_name' || key === 'CompanyName') {
        // إذا تم تعديل company_name، قم بتحديث office_name أيضاً
        updatedJson[key] = value;
        updatedJson[key === 'company_name' ? 'CompanyName' : 'company_name'] = value;
        updatedJson.office_name = value;
        updatedJson.OfficeName = value;
      } else if (key === 'nationality' || key === 'Nationality') {
        // إذا تم تعديل nationality، قم بتحديث Nationality أيضاً
        updatedJson[key] = value;
        updatedJson[key === 'nationality' ? 'Nationality' : 'nationality'] = value;
      } else if (key === 'passport_number' || key === 'passport' || key === 'PassportNumber' || key === 'Passportnumber' || key === 'passportNumber' || key === 'passportnumber') {
        // إذا تم تعديل جواز السفر، قم بتحديث جميع الاختلافات
        updatedJson.passport = value;
        updatedJson.passport_number = value;
        updatedJson.PassportNumber = value;
        updatedJson.Passportnumber = value;
        updatedJson.passportNumber = value;
        updatedJson.passportnumber = value;
      } else if (key === 'date_of_birth' || key === 'birthDate' || key === 'BirthDate' || key === 'dateofbirth' || key === 'DateOfBirth' || key === 'birth_date' || key === 'Birth_Date' || key === 'age') {
        // إذا تم تعديل تاريخ الميلاد، قم بتحديث جميع الاختلافات
        updatedJson.date_of_birth = value;
        updatedJson.birthDate = value;
        updatedJson.BirthDate = value;
        updatedJson.dateofbirth = value;
        updatedJson.DateOfBirth = value;
        updatedJson.birth_date = value;
        updatedJson.Birth_Date = value;
        updatedJson.age = value;
      } else if (key === 'marital_status' || key === 'MaritalStatus' || key === 'maritalStatus' || key === 'maritalstatus') {
        // إذا تم تعديل الحالة الاجتماعية، قم بتحديث جميع الاختلافات
        updatedJson.marital_status = value;
        updatedJson.MaritalStatus = value;
        updatedJson.maritalStatus = value;
        updatedJson.maritalstatus = value;
      } else if (key.startsWith('skill_')) {
        // تحديث مهارة محددة داخل كائن skills
        const skillName = key.replace('skill_', '').toUpperCase();
        try {
          const currentSkills = typeof updatedJson.skills === 'string' 
            ? JSON.parse(updatedJson.skills) 
            : (updatedJson.skills || {});
          currentSkills[skillName] = value;
          updatedJson.skills = JSON.stringify(currentSkills);
        } catch {
          updatedJson.skills = JSON.stringify({ [skillName]: value });
        }
      } else if (key.startsWith('lang_')) {
        // تحديث لغة محددة داخل كائن languages_spoken
        const langName = key.replace('lang_', '');
        const capitalizedLangName = langName.charAt(0).toUpperCase() + langName.slice(1);
        try {
          const currentLanguages = typeof updatedJson.languages_spoken === 'string' 
            ? JSON.parse(updatedJson.languages_spoken) 
            : (updatedJson.languages_spoken || {});
          currentLanguages[capitalizedLangName] = value;
          updatedJson.languages_spoken = JSON.stringify(currentLanguages);
        } catch {
          updatedJson.languages_spoken = JSON.stringify({ [capitalizedLangName]: value });
        }
      } else if (key === 'job_title' || key === 'JobTitle' || key === 'jobTitle' || 
                 key === 'profession' || key === 'Profession' || 
                 key === 'job' || key === 'Job') {
        // إذا تم تعديل المهنة، قم بتحديث جميع الاختلافات
        updatedJson.job_title = value;
        updatedJson.JobTitle = value;
        updatedJson.jobTitle = value;
        updatedJson.profession = value;
        updatedJson.Profession = value;
        updatedJson.job = value;
        updatedJson.Job = value;
      } else {
        updatedJson[key] = value;
      }
      
      return {
        ...prev,
        geminiData: {
          ...prev.geminiData,
          jsonResponse: updatedJson,
        },
      };
    });
    setEditingField(null);
  };

const handleSave = async () => {
    // التحقق من وجود البيانات
    if (!processingResult || !processingResult.geminiData) {
      setError('No data to save');
      return;
    }

    if (selectedImages.length === 0) {
      setError('Please select at least one image to save');
      return;
    }

    // --- 1. التحقق من الجنسية ---
    // استخدام البيانات الفعّالة (كل الحقول المطلوبة موجودة) للتحقق والحفظ
    const jsonResponse = buildEffectiveJsonResponse(processingResult.geminiData.jsonResponse || {});
    const extractedNationality = jsonResponse.nationality || jsonResponse.Nationality;
    
    let validNationality: string | null = null;
    if (extractedNationality && nationalities.length > 0) {
      const matchedNationality = matchNationalitySmart(extractedNationality, nationalities);
      
      if (matchedNationality && matchedNationality.Country) {
        validNationality = matchedNationality.Country;
      } else {
        setError('يجب اختيار جنسية صحيحة من قائمة الجنسيات قبل الحفظ');
        setInvalidNationality({ field: 'nationality', value: String(extractedNationality) });
        return;
      }
    } else if (!extractedNationality) {
      const msg = 'يجب اختيار الجنسية من القائمة قبل الحفظ (حقل إلزامي)';
      setError(msg);
      showToast(msg, 'error');
      setInvalidNationality({ field: 'nationality', value: 'غير متوفرة' });
      document.getElementById('required-nationality-row')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    // --- 2. التحقق من المكتب (إلزامي دائماً) ---
    const extractedOfficeName = jsonResponse.company_name || 
                                jsonResponse.CompanyName ||
                                jsonResponse.office_name || 
                                jsonResponse.OfficeName;
    
    if (!extractedOfficeName || !String(extractedOfficeName).trim()) {
      const msg = 'يجب اختيار المكتب الخارجي من القائمة قبل الحفظ (حقل إلزامي)';
      setError(msg);
      showToast(msg, 'error');
      setInvalidOffice({ field: 'office_name', value: 'غير محدد' });
      document.getElementById('required-office-row')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    if (extractedOfficeName) {
      const normalizedExtracted = String(extractedOfficeName).toLowerCase().trim();
      
      if (validNationality) {
        const filtered = offices.filter(office => 
          office.Country?.toLowerCase().trim() === validNationality!.toLowerCase().trim()
        );
        const matchedOffice = filtered.find(o => o.office?.toLowerCase().trim() === normalizedExtracted);
        
        if (!matchedOffice) {
          setError('المكتب المختار لا ينتمي للجنسية المحددة أو غير موجود.');
          const officeField = jsonResponse.company_name ? 'company_name' : 'office_name';
          setInvalidOffice({ field: officeField, value: String(extractedOfficeName) });
          return;
        }
      } else {
        const officeNames = offices.map(o => o.office?.toLowerCase().trim()).filter(Boolean);
        const isValidOffice = officeNames.some(officeName => officeName === normalizedExtracted);
        
        if (!isValidOffice && offices.length > 0) {
          setError('يجب اختيار مكتب صحيح من قائمة المكاتب قبل الحفظ');
          const officeField = jsonResponse.company_name ? 'company_name' : 'office_name';
          setInvalidOffice({ field: officeField, value: String(extractedOfficeName) });
          return;
        }
      }
    }

    // --- 3. التحقق من المهنة ---
    const extractedProfession = jsonResponse.job_title || 
                                jsonResponse.JobTitle || 
                                jsonResponse.profession || 
                                jsonResponse.Profession || 
                                jsonResponse.job || 
                                jsonResponse.Job;
    
    if (extractedProfession && professions.length > 0) {
      const normalizedExtracted = String(extractedProfession).toLowerCase().trim();
      const matchedProfession = professions.find(p => 
        p.name?.toLowerCase().trim() === normalizedExtracted
      );
      
      if (!matchedProfession) {
        setError('المهنة المستخرجة غير موجودة في قائمة المهن. يرجى اختيار مهنة صحيحة من القائمة قبل الحفظ.');
        return;
      }
    } else if (!extractedProfession && professions.length > 0) {
      // المهنة فارغة - السماح بالحفظ (المهنة اختيارية)
    }

    // --- 4. التحقق من جميع الحقول المطلوبة (Required Fields) ---
    const checkRequiredField = (value: any, fieldName: string, displayName: string): string | null => {
      if (value === null || value === undefined || value === '' || 
          (typeof value === 'string' && value.trim() === '') ||
          value === 'null' || value === 'undefined') {
        return displayName;
      }
      return null;
    };

    // دالة مساعدة للبحث عن قيمة في عدة مفاتيح (تشمل البحث في skills و languages_spoken)
    const findFieldValue = (keys: string[], data: any): any => {
      // البحث في البيانات الأساسية
      for (const key of keys) {
        const value = data[key];
        if (value !== undefined && value !== null && value !== '' && 
            value !== 'null' && value !== 'undefined' &&
            (typeof value !== 'string' || value.trim() !== '')) {
          return value;
        }
      }
      
      // البحث في كائن skills إذا كان موجوداً
      if (data.skills) {
        let skillsObj = data.skills;
        if (typeof skillsObj === 'string') {
          try { skillsObj = JSON.parse(skillsObj); } catch { skillsObj = {}; }
        }
        if (typeof skillsObj === 'object' && skillsObj !== null) {
          for (const key of keys) {
            const value = skillsObj[key];
            if (value !== undefined && value !== null && value !== '' && 
                value !== 'null' && value !== 'undefined' &&
                (typeof value !== 'string' || value.trim() !== '')) {
              return value;
            }
          }
        }
      }
      
      // البحث في كائن languages_spoken إذا كان موجوداً (لللغات)
      if (data.languages_spoken) {
        let langsObj = data.languages_spoken;
        if (typeof langsObj === 'string') {
          try { langsObj = JSON.parse(langsObj); } catch { langsObj = {}; }
        }
        if (typeof langsObj === 'object' && langsObj !== null) {
          for (const key of keys) {
            const value = langsObj[key];
            if (value !== undefined && value !== null && value !== '' && 
                value !== 'null' && value !== 'undefined' &&
                (typeof value !== 'string' || value.trim() !== '')) {
              return value;
            }
          }
        }
      }
      
      return null;
    };

    const missingFields: string[] = [];

    // التحقق من البيانات الأساسية
    const name = findFieldValue(['Name', 'name', 'full_name', 'FullName'], jsonResponse);
    if (checkRequiredField(name, 'name', 'الاسم')) missingFields.push('الاسم');

    const age = findFieldValue(['Age', 'age'], jsonResponse);
    // if (checkRequiredField(age, 'age', 'العمر')) missingFields.push('العمر');
// const 
    const religion = findFieldValue(['Religion', 'religion'], jsonResponse);
    if (checkRequiredField(religion, 'religion', 'الدين')) missingFields.push('الدين');

    const maritalStatus = findFieldValue(['MaritalStatus', 'marital_status', 'maritalStatus', 'maritalstatus'], jsonResponse);
    if (checkRequiredField(maritalStatus, 'maritalstatus', 'الحالة الاجتماعية')) missingFields.push('الحالة الاجتماعية');

    const birthDate = findFieldValue(['BirthDate', 'birthDate', 'birth_date', 'date_of_birth', 'dateofbirth'], jsonResponse);
    if (checkRequiredField(birthDate, 'dateofbirth', 'تاريخ الميلاد')) missingFields.push('تاريخ الميلاد');

    // التحقق من الجنسية
    if (!validNationality) {
      missingFields.push('الجنسية');
    }

    // التحقق من المكتب
    if (!extractedOfficeName || extractedOfficeName === 'null' || extractedOfficeName === 'undefined' || 
        (typeof extractedOfficeName === 'string' && extractedOfficeName.trim() === '')) {
      missingFields.push('المكتب');
    }

    // التحقق من المهنة
    if (!extractedProfession || extractedProfession === 'null' || extractedProfession === 'undefined' || 
        (typeof extractedProfession === 'string' && extractedProfession.trim() === '')) {
      missingFields.push('المهنة');
    }

    // التحقق من الجنس
    const extractedGender = findFieldValue(['gender', 'Gender', 'sex', 'Sex'], jsonResponse);
    const normalizedExtractedGender = String(extractedGender || '').trim().toLowerCase();
    if (!['male', 'female', 'm', 'f', 'ذكر', 'أنثى', 'انثى'].includes(normalizedExtractedGender)) {
      missingFields.push('الجنس');
    }

    // التحقق من بيانات الجواز
    const passportNumber = findFieldValue(['PassportNumber', 'passport_number', 'passportNumber', 'passport', 'Passport', 'PASSPORT_NUMBER', 'Passportnumber'], jsonResponse);
    if (checkRequiredField(passportNumber, 'Passportnumber', 'رقم الجواز')) missingFields.push('رقم الجواز');

    const passportStart = findFieldValue(['PassportStartDate', 'passportStartDate', 'PassportStart', 'passportStart', 'passport_issue_date', 'passport_issue', 'passport_start', 'issue_date', 'issueDate', 'IssueDate'], jsonResponse);
    if (checkRequiredField(passportStart, 'PassportStart', 'تاريخ إصدار الجواز')) missingFields.push('تاريخ إصدار الجواز');

    const passportEnd = findFieldValue(['PassportEndDate', 'passportEndDate', 'PassportEnd', 'passportEnd', 'passport_expiration', 'passport_expiry', 'passport_end', 'expiration_date', 'expirationDate', 'ExpirationDate', 'expiry_date', 'expiryDate', 'ExpiryDate'], jsonResponse);
    if (checkRequiredField(passportEnd, 'PassportEnd', 'تاريخ انتهاء الجواز')) missingFields.push('تاريخ انتهاء الجواز');

    // التحقق من التعليم والخبرة
    const education = findFieldValue(['Education', 'education', 'EducationLevel', 'educationLevel', 'education_level'], jsonResponse);
    if (checkRequiredField(education, 'Education', 'التعليم')) missingFields.push('التعليم');

    const experience = findFieldValue(['Experience', 'experience', 'ExperienceField', 'experienceField', 'experience_field'], jsonResponse);
    if (checkRequiredField(experience, 'Experience', 'الخبرة')) missingFields.push('الخبرة');

    const experienceYears = findFieldValue(['ExperienceYears', 'experienceYears', 'experience_years', 'years_of_experience'], jsonResponse);
    if (checkRequiredField(experienceYears, 'ExperienceYears', 'سنوات الخبرة')) missingFields.push('سنوات الخبرة');

    // التحقق من رقم الهاتف (اختياري)
    // const phone = findFieldValue(['phone', 'Phone', 'mobile', 'Mobile', 'phoneNumber', 'phone_number'], jsonResponse);
    // if (checkRequiredField(phone, 'phone', 'رقم الهاتف')) missingFields.push('رقم الهاتف');

    // التحقق من الراتب
    const salary = findFieldValue(['Salary', 'salary'], jsonResponse);
    if (checkRequiredField(salary, 'Salary', 'الراتب')) missingFields.push('الراتب');

    const isMaleRecord = ['male', 'm', 'ذكر', 'رجالي'].includes(normalizedExtractedGender);

    // التحقق من الطول والوزن (إجباري للنسائي فقط، اختياري للرجالي)
    if (!isMaleRecord) {
      const weight = findFieldValue(['Weight', 'weight'], jsonResponse);
      if (checkRequiredField(weight, 'weight', 'الوزن')) missingFields.push('الوزن');

      const height = findFieldValue(['Height', 'height'], jsonResponse);
      if (checkRequiredField(height, 'height', 'الطول')) missingFields.push('الطول');
    }

    // التحقق من عدد الأطفال
    const children = findFieldValue(['children', 'Children', 'children_count', 'ChildrenCount', 'childrenCount', 'childrencount'], jsonResponse);
    if (checkRequiredField(children, 'children', 'عدد الأطفال')) missingFields.push('عدد الأطفال');

    // التحقق من اللغات
    const englishLevel = findFieldValue(['EnglishLanguageLevel', 'English', 'english', 'englishLevel', 'english_level'], jsonResponse);
    if (checkRequiredField(englishLevel, 'EnglishLanguageLevel', 'مستوى اللغة الإنجليزية')) missingFields.push('مستوى اللغة الإنجليزية');

    const arabicLevel = findFieldValue(['ArabicLanguageLeveL', 'ArabicLanguageLevel', 'Arabic', 'arabic', 'arabicLevel', 'arabic_level'], jsonResponse);
    if (checkRequiredField(arabicLevel, 'ArabicLanguageLeveL', 'مستوى اللغة العربية')) missingFields.push('مستوى اللغة العربية');

    // التحقق من المهارات المنزلية (إجباري للنسائي فقط، غير مطلوبة للعمالة الرجالية)
    if (!isMaleRecord) {
      const washingLevel = findFieldValue(['washingLevel', 'WashingLevel', 'WASHING', 'washing', 'Washing'], jsonResponse);
      if (checkRequiredField(washingLevel, 'washingLevel', 'مستوى الغسيل')) missingFields.push('مستوى الغسيل');

      const cookingLevel = findFieldValue(['cookingLevel', 'CookingLevel', 'COOKING', 'cooking', 'Cooking'], jsonResponse);
      if (checkRequiredField(cookingLevel, 'cookingLevel', 'مستوى الطبخ')) missingFields.push('مستوى الطبخ');

      const childcareLevel = findFieldValue(['childcareLevel', 'ChildcareLevel', 'babysitting', 'BABYSITTING', 'babysetting', 'BabySitter', 'childcare'], jsonResponse);
      if (checkRequiredField(childcareLevel, 'childcareLevel', 'مستوى رعاية الأطفال')) missingFields.push('مستوى رعاية الأطفال');

      const cleaningLevel = findFieldValue(['cleaningLevel', 'CleaningLevel', 'CLEANING', 'cleaning', 'Cleaning'], jsonResponse);
      if (checkRequiredField(cleaningLevel, 'cleaningLevel', 'مستوى التنظيف')) missingFields.push('مستوى التنظيف');

      const ironingLevel = findFieldValue(['ironingLevel', 'IroningLevel', 'IRONING', 'ironing', 'Ironing'], jsonResponse);
      if (checkRequiredField(ironingLevel, 'ironingLevel', 'مستوى الكي')) missingFields.push('مستوى الكي');

      const sewingLevel = findFieldValue(['sewingLevel', 'SewingLevel', 'SEWING', 'sewing', 'Sewing'], jsonResponse);
      if (checkRequiredField(sewingLevel, 'sewingLevel', 'مستوى الخياطة')) missingFields.push('مستوى الخياطة');

      const elderlycareLevel = findFieldValue(['elderlycareLevel', 'ElderlycareLevel', 'ELDERLYCARE', 'elderlycare', 'ElderlyCare', 'elderly_care'], jsonResponse);
      if (checkRequiredField(elderlycareLevel, 'elderlycareLevel', 'مستوى رعاية كبار السن')) missingFields.push('مستوى رعاية كبار السن');

      const babySitterLevel = findFieldValue(['BabySitterLevel', 'babySitterLevel', 'babysitterLevel', 'BABYSITTERLEVEL', 'baby_sitter_level', 'Baby_Sitter_Level'], jsonResponse);
      if (checkRequiredField(babySitterLevel, 'BabySitterLevel', 'مستوى رعاية الرضع')) missingFields.push('مستوى رعاية الرضع');
    }

    // التحقق من الصور
    if (selectedImages.length === 0 && uploadedImageUrls.length === 0) {
      missingFields.push('الصور');
    }

    // إذا كانت هناك حقول مفقودة، إيقاف الحفظ وعرض رسالة خطأ
    if (missingFields.length > 0) {
      setError(`لا يمكن الحفظ! الحقول التالية مطلوبة ولكنها فارغة:\n${missingFields.join('\n')}`);
      showToast(`الحقول المطلوبة فارغة: ${missingFields.join('، ')}`, 'error');
      return;
    }

    setIsSaving(true);
    setError('');

    try {
      const sessionId = `pdf-session-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

      // ✨✨ الإصلاح الجذري: دالة تحليل آمنة جداً ✨✨
      // هذه الدالة تضمن إرجاع كائن {} دائماً حتى لو كان الدخل null أو "null" أو undefined
      const safeParseJson = (field: any): Record<string, any> => {
        if (!field) return {}; // undefined, null, "", 0
        
        let parsed = field;
        if (typeof field === 'string') {
          try {
            parsed = JSON.parse(field);
          } catch {
            return {}; // إذا فشل التحليل نرجع كائن فارغ
          }
        }
        
        // أهم خطوة: التأكد أن النتيجة كائن حقيقي وليست null (لأن JSON.parse("null") تعطي null)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed;
        }
        
        return {}; // في أي حالة أخرى نرجع كائن فارغ لتجنب انهيار التطبيق
      };

      const rawJson = jsonResponse; // تم التأكد منه في الأعلى
      const flattenedData: any = { ...rawJson };

      const skillsObj = safeParseJson(rawJson.skills);
      const langsObj = safeParseJson(rawJson.languages_spoken);

      console.log("🔍 Skills Parsed Safely:", skillsObj);

      // 1. توحيد المفاتيح (Normalization)
      const normalizedSkills: Record<string, string> = {};
      Object.keys(skillsObj).forEach(key => {
        if (key) normalizedSkills[key.toLowerCase().trim()] = String(skillsObj[key]);
      });

      const normalizedLangs: Record<string, string> = {};
      Object.keys(langsObj).forEach(key => {
        if (key) normalizedLangs[key.toLowerCase().trim()] = String(langsObj[key]);
      });

      // دالة البحث
      const getSkill = (keys: string[]) => {
        for (const key of keys) {
          if (normalizedSkills[key]) return normalizedSkills[key];
        }
        return "";
      };

      const getLang = (keys: string[]) => {
        for (const key of keys) {
          if (normalizedLangs[key]) return normalizedLangs[key];
        }
        return "";
      };

      // 2. تعبئة البيانات (الأولوية للمهارة المستخرجة من الكائن skills)
      // دالة مساعدة للحصول على المهارة من جميع الاختلافات الممكنة
      const getSkillValue = (skillKeys: string[], data: any): string => {
        // أولاً: البحث في كائن skills
        const fromSkills = getSkill(skillKeys);
        if (fromSkills) return fromSkills;
        
        // ثانياً: البحث في البيانات بجميع الاختلافات الممكنة
        for (const key of skillKeys) {
          const variations = [
            key,
            key.charAt(0).toUpperCase() + key.slice(1),
            key.toUpperCase(),
            key.toLowerCase(),
            key + 'Level',
            key.charAt(0).toUpperCase() + key.slice(1) + 'Level',
            key.toUpperCase() + 'LEVEL',
          ];
          
          for (const variation of variations) {
            if (data[variation] && data[variation] !== 'null' && data[variation] !== 'undefined' && String(data[variation]).trim() !== '') {
              return String(data[variation]);
            }
          }
        }
        
        return "";
      };

      // الغسيل
      const washing = getSkillValue(['washing', 'washinglevel'], flattenedData);
      if (washing) {
        flattenedData.washingLevel = washing;
        flattenedData.WashingLevel = washing;
      }

      // الطبخ
      const cooking = getSkillValue(['cooking', 'cookinglevel'], flattenedData);
      if (cooking) {
        flattenedData.cookingLevel = cooking;
        flattenedData.CookingLevel = cooking;
      }

      // التنظيف
      const cleaning = getSkillValue(['cleaning', 'cleaninglevel'], flattenedData);
      if (cleaning) {
        flattenedData.cleaningLevel = cleaning;
        flattenedData.CleaningLevel = cleaning;
      }

      // الكوي
      const ironing = getSkillValue(['ironing', 'ironinglevel'], flattenedData);
      if (ironing) {
        flattenedData.ironingLevel = ironing;
        flattenedData.IroningLevel = ironing;
      }

      // الخياطة
      const sewing = getSkillValue(['sewing', 'sewinglevel'], flattenedData);
      if (sewing) {
        flattenedData.sewingLevel = sewing;
        flattenedData.SewingLevel = sewing;
      }

      // رعاية الأطفال
      const childcare = getSkillValue(['babysitter', 'babysitting', 'childcare', 'child_care', 'childcarelevel'], flattenedData);
      if (childcare) {
        flattenedData.childcareLevel = childcare;
        flattenedData.ChildcareLevel = childcare;
      }

      // رعاية كبار السن
      const elderly = getSkillValue(['elderly_care', 'elderlycare', 'elderly', 'elderlycarelevel'], flattenedData);
      if (elderly) {
        flattenedData.elderlycareLevel = elderly;
        flattenedData.ElderlycareLevel = elderly;
      }


      // العناية بالرضع (BabySitterLevel) - البحث المباشر لأن الاسم يحتوي على S كبير في المنتصف
      let babySitter = getSkillValue(['babysitter', 'babysitterlevel'], flattenedData);
      // البحث المباشر عن BabySitterLevel بجميع الاختلافات
      if (!babySitter || babySitter === 'null' || babySitter === 'undefined') {
        const babySitterKeys = ['BabySitterLevel', 'babySitterLevel', 'babysitterLevel', 'BABYSITTERLEVEL', 'baby_sitter_level', 'Baby_Sitter_Level'];
        for (const key of babySitterKeys) {
          const value = flattenedData[key];
          if (value && value !== 'null' && value !== 'undefined' && String(value).trim() !== '') {
            babySitter = String(value);
            console.log(`🔍 Found BabySitterLevel as ${key}:`, babySitter);
            break;
          }
        }
      }
      if (babySitter && babySitter !== 'null' && babySitter !== 'undefined' && babySitter.trim() !== '') {
        flattenedData.babySitterLevel = babySitter;
        flattenedData.BabySitterLevel = babySitter;
        flattenedData.baby_sitter_level = babySitter;
        console.log("✅ BabySitterLevel saved:", babySitter);
      } else {
        console.log("⚠️ BabySitterLevel not found or is null");
      }

      // اللغات - دالة مساعدة للحصول على اللغة من جميع الاختلافات الممكنة
      const getLangValue = (langKeys: string[], data: any): string => {
        // أولاً: البحث في كائن languages_spoken
        const fromLangs = getLang(langKeys);
        if (fromLangs && fromLangs !== 'null' && fromLangs !== 'undefined') return fromLangs;
        
        // ثانياً: البحث في البيانات بجميع الاختلافات الممكنة
        const variations = [
          'EnglishLanguageLevel', 'englishLanguageLevel', 'englishLanguageLevel', 'englishlanguagelevel',
          'ArabicLanguageLeveL', 'arabicLanguageLevel', 'arabicLanguageLevel', 'arabiclanguagelevel',
          'ArabicLevel', 'arabicLevel', 'arabiclevel',
          'EnglishLevel', 'englishLevel', 'englishlevel',
        ];
        
        for (const variation of variations) {
          const value = data[variation];
          if (value && value !== 'null' && value !== 'undefined' && String(value).trim() !== '') {
            return String(value);
          }
        }
        
        return "";
      };

      const english = getLangValue(['english', 'englishlanguagelevel'], flattenedData);
      if (english) {
        flattenedData.EnglishLanguageLevel = english;
        flattenedData.englishLanguageLevel = english;
        flattenedData.EnglishLevel = english;
      }

      const arabic = getLangValue(['arabic', 'arabiclanguagelevel'], flattenedData);
      if (arabic) {
        flattenedData.ArabicLanguageLeveL = arabic;
        flattenedData.arabicLanguageLevel = arabic;
        flattenedData.ArabicLevel = arabic;
      }

      // 🔍 التأكد من إرسال بيانات الجواز بشكل صحيح
      // نسخ بيانات الجواز بجميع الاختلافات الممكنة
      if (flattenedData.passport || flattenedData.PassportNumber || flattenedData.passport_number || flattenedData.Passportnumber || flattenedData.passportNumber || flattenedData.passportnumber) {
        const passportValue = flattenedData.passport || flattenedData.PassportNumber || flattenedData.passport_number || flattenedData.Passportnumber || flattenedData.passportNumber || flattenedData.passportnumber;
        flattenedData.passport = passportValue;
        flattenedData.PassportNumber = passportValue;
        flattenedData.passport_number = passportValue;
        flattenedData.passportNumber = passportValue;
        flattenedData.Passportnumber = passportValue;
        flattenedData.passportnumber = passportValue;
      }

      if (flattenedData.passportStart || flattenedData.passportStartDate || flattenedData.passport_issue_date || flattenedData.PassportStartDate) {
        const passportStartValue = flattenedData.passportStart || flattenedData.passportStartDate || flattenedData.passport_issue_date || flattenedData.PassportStartDate;
        flattenedData.passportStart = passportStartValue;
        flattenedData.passportStartDate = passportStartValue;
        flattenedData.passport_issue_date = passportStartValue;
        flattenedData.PassportStartDate = passportStartValue;
        flattenedData.passport_start = passportStartValue;
      }

      if (flattenedData.passportEnd || flattenedData.passportEndDate || flattenedData.passport_expiration || flattenedData.PassportEndDate) {
        const passportEndValue = flattenedData.passportEnd || flattenedData.passportEndDate || flattenedData.passport_expiration || flattenedData.PassportEndDate;
        flattenedData.passportEnd = passportEndValue;
        flattenedData.passportEndDate = passportEndValue;
        flattenedData.passport_expiration = passportEndValue;
        flattenedData.PassportEndDate = passportEndValue;
        flattenedData.passport_end = passportEndValue;
        flattenedData.passport_expiry = passportEndValue;
      }

      // 🔍 التأكد من إرسال تاريخ الميلاد بشكل صحيح
      // نسخ تاريخ الميلاد بجميع الاختلافات الممكنة
      if (flattenedData.date_of_birth || flattenedData.birthDate || flattenedData.BirthDate || flattenedData.dateofbirth || flattenedData.DateOfBirth || flattenedData.birth_date || flattenedData.Birth_Date || flattenedData.age) {
        const birthDateValue = flattenedData.date_of_birth || flattenedData.birthDate || flattenedData.BirthDate || flattenedData.dateofbirth || flattenedData.DateOfBirth || flattenedData.birth_date || flattenedData.Birth_Date || flattenedData.age;
        flattenedData.date_of_birth = birthDateValue;
        flattenedData.birthDate = birthDateValue;
        flattenedData.BirthDate = birthDateValue;
        flattenedData.dateofbirth = birthDateValue;
        flattenedData.DateOfBirth = birthDateValue;
        flattenedData.birth_date = birthDateValue;
        flattenedData.Birth_Date = birthDateValue;
        flattenedData.age = birthDateValue;
      }

      // 🔍 التأكد من إرسال الحالة الاجتماعية بشكل صحيح
      // نسخ الحالة الاجتماعية بجميع الاختلافات الممكنة
      if (flattenedData.marital_status || flattenedData.MaritalStatus || flattenedData.maritalStatus || flattenedData.maritalstatus) {
        const maritalStatusValue = flattenedData.marital_status || flattenedData.MaritalStatus || flattenedData.maritalStatus || flattenedData.maritalstatus;
        flattenedData.marital_status = maritalStatusValue;
        flattenedData.MaritalStatus = maritalStatusValue;
        flattenedData.maritalStatus = maritalStatusValue;
        flattenedData.maritalstatus = maritalStatusValue;
      }

      // 🔍 تنظيف القيم 'null' و 'undefined' (كسلسلة نصية) قبل الإرسال
      Object.keys(flattenedData).forEach(key => {
        const value = flattenedData[key];
        if (value === 'null' || value === 'undefined' || (typeof value === 'string' && value.trim() === '')) {
          delete flattenedData[key];
        }
      });

      console.log("🚀 Data Sent to Server:", flattenedData);
      console.log("🔍 Passport Data Check:", {
        passport: flattenedData.passport || flattenedData.PassportNumber || flattenedData.passport_number || flattenedData.Passportnumber || flattenedData.passportNumber || flattenedData.passportnumber,
        passportStart: flattenedData.passportStart || flattenedData.passportStartDate || flattenedData.passport_issue_date,
        passportEnd: flattenedData.passportEnd || flattenedData.passportEndDate || flattenedData.passport_expiration,
      });
      console.log("🔍 BabySitterLevel Check:", {
        BabySitterLevel: flattenedData.BabySitterLevel,
        babySitterLevel: flattenedData.babySitterLevel,
        baby_sitter_level: flattenedData.baby_sitter_level,
      });

      const authToken = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
      const response = await fetch('/api/save-pdf-data', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({
          sessionId,
          selectedImages: uploadedImageUrls.length > 0 ? uploadedImageUrls : selectedImages,
          geminiData: { jsonResponse: flattenedData },
          originalFileName: file?.name || 'document.pdf',
          contractType: router.query.contractType === 'rental' ? 'rental' : 'recruitment',
        }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to save data');
      }

      const savedJson = await response.json();
      try {
        sessionStorage.removeItem(AI_DRAFT_STORAGE_KEY);
      } catch {}
      const successMessage = isMaleRecord ? 'تم حفظ ملف العامل في النظام بنجاح!' : 'تم حفظ ملف العاملة في النظام بنجاح!';
      setSavedHomemaidId(savedJson?.homemaidId ? Number(savedJson.homemaidId) : null);
      setSaveMessage(successMessage);
      setDuplicatePassportWorker(null);
      showToast(successMessage, 'success');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      console.error("Save Error:", err);
      const errorMessage = err instanceof Error ? err.message : 'حدث خطأ أثناء الحفظ';
      setError(errorMessage);
      showToast(errorMessage, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const AI_DRAFT_STORAGE_KEY = 'rawaes_ai_worker_draft_v1';
  const draftHydratedRef = useRef(false);

  // استعادة المسودة تلقائياً عند تحديث الصفحة (F5) حتى لا يضيع العمل
  useEffect(() => {
    if (draftHydratedRef.current) return;
    draftHydratedRef.current = true;
    try {
      const raw = sessionStorage.getItem(AI_DRAFT_STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (saved && saved.processingResult) {
        setProcessingResult(saved.processingResult);
        if (Array.isArray(saved.selectedImages)) setSelectedImages(saved.selectedImages);
        if (saved.selectedProfileImage) setSelectedProfileImage(saved.selectedProfileImage);
        if (saved.selectedFullImage) setSelectedFullImage(saved.selectedFullImage);
        if (Array.isArray(saved.uploadedImageUrls)) setUploadedImageUrls(saved.uploadedImageUrls);
        if (saved.selectedNationality) setSelectedNationality(saved.selectedNationality);
        if (saved.currentModel) setCurrentModel(saved.currentModel);
        if (saved.currentStep && ['upload', 'select-images', 'extract-data', 'save'].includes(saved.currentStep)) {
          setCurrentStep(saved.currentStep);
        }
      }
    } catch {}
  }, []);

  // حفظ المسودة تلقائياً في sessionStorage عند أي تعديل
  useEffect(() => {
    if (!draftHydratedRef.current) return;
    if (!processingResult) return;
    try {
      sessionStorage.setItem(
        AI_DRAFT_STORAGE_KEY,
        JSON.stringify({
          currentStep,
          processingResult,
          selectedImages,
          selectedProfileImage,
          selectedFullImage,
          uploadedImageUrls,
          selectedNationality,
          currentModel,
        })
      );
    } catch {}
  }, [
    currentStep,
    processingResult,
    selectedImages,
    selectedProfileImage,
    selectedFullImage,
    uploadedImageUrls,
    selectedNationality,
    currentModel,
  ]);

  const resetForm = () => {
    try {
      sessionStorage.removeItem(AI_DRAFT_STORAGE_KEY);
    } catch {}
    setFile(null);
    setProcessingResult(null);
    setSelectedImages([]);
    setSelectedProfileImage('');
    setSelectedFullImage('');
    setUploadedImageUrls([]);
    setSelectedNationality(null);
    setInvalidNationality(null);
    setInvalidOffice(null);
    setNotes('');
    setError('');
    setSaveMessage('');
    setSavedHomemaidId(null);
    setDuplicatePassportWorker(null);
    setCurrentStep('upload');
    setCurrentModel('gemini-2.5-flash');
    setIsRetryingWithPro(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const stepsConfig = [
    {
      step: 'select-images',
      label: '1. رفع السيرة الذاتية واختيار الصور',
      completed: currentStep === 'save' || uploadedImageUrls.length > 0,
      isActive: currentStep === 'upload' || currentStep === 'select-images' || currentStep === 'extract-data',
    },
    {
      step: 'save',
      label: '2. مراجعة البيانات وحفظ الملف',
      completed: !!saveMessage,
      isActive: currentStep === 'save',
    },
  ];

  return (
    <Layout>
      <Head>
        <title>{isMaleMode ? 'إضافة عامل بالذكاء الاصطناعي' : 'إضافة عاملة بالذكاء الاصطناعي'} | روائس للاستقدام</title>
        <meta name="description" content="استخراج بيانات وصور السيرة الذاتية بالذكاء الاصطناعي وإضافتها مباشرة للنظام" />
      </Head>

      <div className="w-full min-h-screen bg-[#F5F7F9] px-4 sm:px-6 py-5 font-tajawal" dir="rtl">
        <div className="w-full space-y-5">
          {/* Unified Top Header + Contextual Step Controls + Integrated Stepper */}
          <div className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden">
            <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 border-b border-gray-100">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => router.back()}
                  title="العودة للقائمة"
                  className="w-9 h-9 rounded-xl border border-gray-200 bg-white text-gray-600 hover:text-[#1A4D4F] hover:border-[#1A4D4F]/40 hover:bg-teal-50/50 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                >
                  <ArrowRight className="w-4 h-4" />
                </button>
                <div className="w-9 h-9 rounded-xl bg-[#1A4D4F]/10 border border-[#1A4D4F]/20 text-[#1A4D4F] flex items-center justify-center font-extrabold text-xs shrink-0">
                  AI
                </div>
                <div className="min-w-0">
                  <h1 className="text-base sm:text-lg font-bold text-gray-900 truncate">
                    {isMaleMode ? 'إضافة عامل بالذكاء الاصطناعي' : 'إضافة عاملة بالذكاء الاصطناعي'}
                  </h1>
                  <p className="text-[11px] text-gray-500 mt-0.5 truncate">
                    {currentStep === 'save'
                      ? 'جميع الحقول مطلوبة لإكمال الحفظ باستثناء رقم الجوال والصورة بالطول — اضغط على أي حقل لتعديله.'
                      : currentStep === 'select-images'
                        ? 'اختر الصورة الشخصية (إلزامي) والصورة بالطول (اختياري) ثم اضغط تأكيد للتحليل التلقائي.'
                        : 'ارفع ملف السيرة الذاتية (PDF أو صورة) ليتم استخراج الصور والبيانات وتجهيز الملف تلقائياً.'}
                  </p>
                </div>
              </div>

              {/* Minimal Utility Controls in Header (Navigation is via the steps below; primary Next/Save is at the bottom) */}
              <div className="flex flex-wrap items-center gap-2">
                {currentStep === 'save' && (
                  <button
                    type="button"
                    onClick={handleProModelRetry}
                    disabled={isRetryingWithPro || currentModel === 'gemini-2.0-flash-exp'}
                    title={`النموذج الحالي: ${currentModel}`}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-gray-200 bg-white text-gray-700 text-xs font-semibold hover:bg-gray-50 hover:text-[#1A4D4F] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    {isRetryingWithPro ? (
                      <>
                        <span className="w-3.5 h-3.5 rounded-full border-2 border-[#1A4D4F] border-t-transparent animate-spin" />
                        <span>إعادة التحليل...</span>
                      </>
                    ) : (
                      <span>إعادة التحليل</span>
                    )}
                  </button>
                )}
                {(file || processingResult) && (
                  <button
                    type="button"
                    onClick={resetForm}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-gray-200 bg-white text-xs font-semibold text-gray-600 hover:bg-gray-50 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>البدء من جديد</span>
                  </button>
                )}
                {currentStep === 'upload' && (
                  <button
                    type="button"
                    onClick={() => router.push(`/admin/newhomemaids?gender=${isMaleMode ? 'male' : 'female'}`)}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-gray-300 bg-white text-xs font-bold text-gray-700 hover:bg-gray-50 hover:text-[#1A4D4F] transition-colors cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>الإضافة يدوياً</span>
                  </button>
                )}
              </div>
            </div>

            {/* Integrated Compact 2-Stage Stepper (Click any unlocked stage to navigate) */}
            <div className="px-5 py-2.5 bg-gray-50/70">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {stepsConfig.map(({ step, label, completed, isActive }, index) => {
                  const canJump =
                    step === 'select-images' ||
                    (step === 'save' && !!processingResult?.geminiData?.jsonResponse && Object.keys(processingResult.geminiData.jsonResponse).length > 0);
                  const targetStep =
                    step === 'select-images'
                      ? processingResult?.extractedImages?.length
                        ? 'select-images'
                        : 'upload'
                      : 'save';
                  return (
                    <button
                      key={step}
                      type="button"
                      disabled={!canJump}
                      onClick={() => canJump && setCurrentStep(targetStep as any)}
                      title={canJump ? `الانتقال إلى: ${label}` : undefined}
                      className={`flex items-center gap-2.5 px-3.5 py-2 rounded-lg border text-right transition-all ${
                        isActive
                          ? 'bg-white border-[#1A4D4F]/40 shadow-2xs text-[#1A4D4F]'
                          : completed || canJump
                            ? 'bg-emerald-50/60 border-emerald-200/80 text-emerald-800 hover:bg-emerald-100/70 cursor-pointer'
                            : 'bg-transparent border-transparent text-gray-400 cursor-default'
                      }`}
                    >
                      <div
                        className={`w-6 h-6 rounded-md flex items-center justify-center text-[11px] font-bold shrink-0 transition-colors ${
                          isActive
                            ? 'bg-[#1A4D4F] text-white'
                            : completed
                              ? 'bg-emerald-600 text-white'
                              : 'bg-gray-200/80 text-gray-500'
                        }`}
                      >
                        {completed ? <Check className="w-3.5 h-3.5" /> : index + 1}
                      </div>
                      <span className={`text-xs truncate ${isActive || completed ? 'font-bold' : 'font-medium'}`}>
                        {label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Early Duplicate Passport Warning Banner (visible immediately on Step 1 & Step 2) */}
          {duplicatePassportWorker && !saveMessage && (
            <div className="p-4 bg-red-50 border border-red-300 rounded-2xl flex flex-wrap items-center justify-between gap-3 text-red-800 shadow-2xs">
              <div className="flex items-center gap-2.5 min-w-0">
                <AlertCircle className="w-5 h-5 text-red-600 shrink-0" />
                <div className="text-right">
                  <p className="text-sm font-bold text-red-900">
                    تنبيه: رقم الجواز ({duplicatePassportWorker.passport}) مسجّل مسبقاً في النظام!
                  </p>
                  <p className="text-xs text-red-700 mt-0.5">
                    {isMaleMode ? 'العامل المسجّل:' : 'العاملة المسجّلة:'} <strong>{duplicatePassportWorker.name}</strong> (#{duplicatePassportWorker.id})
                    {duplicatePassportWorker.officeName ? ` — المكتب: ${duplicatePassportWorker.officeName}` : ''}
                  </p>
                </div>
              </div>
              <a
                href={`/admin/homemaidinfo?id=${duplicatePassportWorker.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700 transition-colors shrink-0"
              >
                <span>{isMaleMode ? 'فتح ملف العامل' : 'فتح ملف العاملة'}</span>
              </a>
            </div>
          )}

          {/* Step 1: Smart Upload Studio */}
          {currentStep === 'upload' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Main Dropzone Card */}
              <div className="lg:col-span-8 bg-white rounded-2xl border border-gray-200 shadow-xs p-6">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h2 className="text-base font-bold text-gray-900">رفع ملف السيرة الذاتية</h2>
                    <p className="text-xs text-gray-500 mt-0.5">
                      يدعم ملفات PDF متعددة الصفحات أو صور السير الذاتية عالية الدقة
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {['PDF', 'JPG', 'PNG'].map((fmt) => (
                      <span
                        key={fmt}
                        className="px-2 py-0.5 rounded-md bg-gray-100 text-gray-600 text-[10px] font-bold tracking-wide"
                      >
                        {fmt}
                      </span>
                    ))}
                  </div>
                </div>

                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!isDragging) setIsDragging(true);
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setIsDragging(false);
                  }}
                  onDrop={handleDropFile}
                  onClick={() => !file && fileInputRef.current?.click()}
                  className={`relative border-2 border-dashed rounded-2xl p-8 sm:p-10 transition-all duration-200 ${
                    isDragging
                      ? 'border-[#1A4D4F] bg-teal-50/70 scale-[1.01]'
                      : file
                        ? 'border-emerald-300 bg-emerald-50/30'
                        : 'border-gray-300 bg-gray-50/70 hover:border-[#1A4D4F]/60 hover:bg-teal-50/30 cursor-pointer'
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    id="file-upload"
                    name="file-upload"
                    type="file"
                    accept=".pdf,image/*"
                    className="sr-only"
                    onChange={handleFileChange}
                    aria-label="Upload PDF or image file"
                  />

                  {!file ? (
                    <div className="flex flex-col items-center text-center">
                      <div
                        className={`w-16 h-16 rounded-2xl flex items-center justify-center mb-4 transition-colors ${
                          isDragging
                            ? 'bg-[#1A4D4F] text-white'
                            : 'bg-[#1A4D4F]/10 text-[#1A4D4F]'
                        }`}
                      >
                        <Upload className="w-8 h-8" />
                      </div>
                      <p className="text-base font-bold text-gray-900">
                        {isDragging ? 'أفلت الملف هنا للرفع الفوري' : 'اسحب ملف السيرة الذاتية هنا أو اضغط للاختيار'}
                      </p>
                      <p className="text-xs text-gray-500 mt-1.5 max-w-md">
                        {isMaleMode
                          ? 'سيقوم الذكاء الاصطناعي باستخراج الصور وقراءة كامل بيانات العامل والجواز والخبرة تلقائياً'
                          : 'سيقوم الذكاء الاصطناعي باستخراج الصور الشخصية والطولية وقراءة كامل بيانات العاملة والمهارات والجواز تلقائياً'}
                      </p>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          fileInputRef.current?.click();
                        }}
                        className="mt-5 inline-flex items-center gap-2 h-10 px-5 rounded-xl bg-[#1A4D4F] text-white text-xs font-bold hover:bg-[#164044] transition-colors shadow-xs cursor-pointer"
                      >
                        <Upload className="w-4 h-4" />
                        <span>اختيار ملف من الجهاز</span>
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-col sm:flex-row items-center justify-between gap-4 bg-white rounded-xl border border-emerald-200 p-4 shadow-2xs">
                      <div className="flex items-center gap-3.5 min-w-0 w-full sm:w-auto">
                        <div className="w-12 h-12 rounded-xl bg-[#1A4D4F]/10 text-[#1A4D4F] flex items-center justify-center shrink-0">
                          {file.type === 'application/pdf' ? (
                            <FileText className="w-6 h-6" />
                          ) : (
                            <ImageIcon className="w-6 h-6" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1 text-right">
                          <p className="text-sm font-bold text-gray-900 truncate" dir="ltr">
                            {file.name}
                          </p>
                          <div className="flex items-center gap-2 mt-1 text-xs text-gray-500">
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              جاهز للتحليل
                            </span>
                            <span>•</span>
                            <span className="tabular-nums">{formatFileSize(file.size)}</span>
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            fileInputRef.current?.click();
                          }}
                          className="h-9 px-3 rounded-lg border border-gray-200 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 transition-colors cursor-pointer"
                        >
                          تغيير الملف
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setFile(null);
                            setError('');
                            if (fileInputRef.current) fileInputRef.current.value = '';
                          }}
                          title="إزالة الملف"
                          className="w-9 h-9 rounded-lg border border-red-200 bg-red-50/50 text-red-600 hover:bg-red-100 flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {error && (
                  <div className="mt-4 p-3.5 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2.5 text-red-700">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <p className="text-xs font-semibold">{error}</p>
                  </div>
                )}

                  {file && isProcessing && (
                    <div className="mt-5 p-4 rounded-xl bg-teal-50/70 border border-teal-200 flex items-center justify-center gap-3 text-[#1A4D4F]">
                      <span className="w-5 h-5 rounded-full border-2 border-[#1A4D4F] border-t-transparent animate-spin shrink-0" />
                      <span className="text-sm font-bold">
                        جاري استخراج الصور وقراءة بيانات السيرة الذاتية بالتوازي...
                      </span>
                    </div>
                  )}

                  {file && !isProcessing && error && (
                    <div className="mt-5 flex items-center justify-end">
                      <button
                        type="button"
                        onClick={() => handleFileUpload()}
                        className="inline-flex items-center gap-2 h-11 px-6 rounded-xl bg-[#1A4D4F] text-white text-sm font-bold hover:bg-[#164044] transition-all shadow-sm cursor-pointer"
                      >
                        <span>إعادة المحاولة</span>
                      </button>
                    </div>
                  )}
              </div>

              {/* Left Compact Smart Guide Card */}
              <div className="lg:col-span-4 bg-white rounded-2xl border border-gray-200 shadow-xs p-5 space-y-4">
                <h3 className="text-sm font-bold text-gray-900 border-b border-gray-100 pb-3">
                  كيف تعمل الإضافة الذكية؟
                </h3>
                <div className="space-y-3.5">
                  {[
                    {
                      num: '1',
                      title: 'ارفع ملف السيرة الذاتية',
                      desc: 'ملف PDF أو صورة واضحة للسيرة الذاتية الواردة من المكتب الخارجي.',
                    },
                    {
                      num: '2',
                      title: 'اختر الصورة الشخصية والطولية',
                      desc: 'يعرض لك النظام الصور المستخرجة لتحديد صورة البروفايل وصورة الطول بضغطة.',
                    },
                    {
                      num: '3',
                      title: 'راجع البيانات واحفظ فوراً',
                      desc: 'يقرأ الذكاء الاصطناعي الاسم، الجواز، الجنسية، الراتب، والمهارات مع إمكانية تعديل أي حقل قبل الحفظ.',
                    },
                  ].map((item) => (
                    <div key={item.num} className="flex items-start gap-3">
                      <span className="w-6 h-6 rounded-lg bg-[#1A4D4F]/10 text-[#1A4D4F] text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                        {item.num}
                      </span>
                      <div>
                        <div className="text-xs font-bold text-gray-800">{item.title}</div>
                        <p className="text-[11px] text-gray-500 mt-0.5 leading-relaxed">{item.desc}</p>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="p-3 rounded-xl bg-teal-50/70 border border-teal-100 text-[11px] text-[#1A4D4F] leading-relaxed">
                  <strong>نصيحة:</strong> كلما كانت السيرة الذاتية بصيغة PDF أصلية (وليست صورة مشوّشة)، زادت دقة استخراج رقم الجواز وتواريخه إلى 99%.
                </div>
              </div>
            </div>
          )}

          {/* Step 2: Image Selection Studio */}
          {currentStep === 'select-images' && processingResult && (
            <div className="space-y-5">
              {/* Live Selected Preview Bar */}
              <div className="bg-white rounded-2xl border border-gray-200 shadow-xs p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2 className="text-base font-bold text-gray-900">
                      {isMaleMode ? 'اختيار صور العامل' : 'اختيار صور العاملة'} ({processingResult.extractedImages.length} صورة مستخرجة)
                    </h2>
                    {bgGeminiStatus === 'running' && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-teal-50 border border-teal-200 text-[#1A4D4F] text-[11px] font-bold">
                        <span className="w-2.5 h-2.5 rounded-full border-2 border-[#1A4D4F] border-t-transparent animate-spin" />
                        <span>جاري استخراج البيانات بالخلفية...</span>
                      </span>
                    )}
                    {bgGeminiStatus === 'done' && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold">
                        <Check className="w-3 h-3" />
                        <span>البيانات جاهزة للمراجعة</span>
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-gray-500 mt-0.5">
                    اختر الصورة الشخصية (إلزامي) والصورة بالطول (اختياري) ثم اضغط التالي للانتقال فوراً لمراجعة الملف
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-gray-50 border border-gray-200">
                    {selectedProfileImage ? (
                      <img src={selectedProfileImage} alt="الصورة الشخصية" className="w-9 h-9 rounded-lg object-cover border border-[#1A4D4F]/30" />
                    ) : (
                      <div className="w-9 h-9 rounded-lg bg-gray-200/70 flex items-center justify-center text-gray-400">
                        <ImageIcon className="w-4 h-4" />
                      </div>
                    )}
                    <div className="text-right">
                      <div className="text-[11px] font-bold text-gray-800">الشخصية</div>
                      <div className={`text-[10px] font-semibold ${selectedProfileImage ? 'text-emerald-600' : 'text-red-500'}`}>
                        {selectedProfileImage ? 'تم الاختيار' : 'مطلوبة'}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-gray-50 border border-gray-200">
                    {selectedFullImage ? (
                      <img src={selectedFullImage} alt="الصورة بالطول" className="w-9 h-9 rounded-lg object-cover border border-[#1A4D4F]/30" />
                    ) : (
                      <div className="w-9 h-9 rounded-lg bg-gray-200/70 flex items-center justify-center text-gray-400">
                        <ImageIcon className="w-4 h-4" />
                      </div>
                    )}
                    <div className="text-right">
                      <div className="text-[11px] font-bold text-gray-800">بالطول</div>
                      <div className={`text-[10px] font-semibold ${selectedFullImage ? 'text-emerald-600' : 'text-gray-400'}`}>
                        {selectedFullImage ? 'تم الاختيار' : 'اختيارية'}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* Profile Image Selection */}
                <div className="bg-white rounded-2xl border border-gray-200 shadow-xs p-5">
                  <input
                    ref={manualProfileInputRef}
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleManualImageUpload(f, 'profile');
                      e.target.value = '';
                    }}
                  />
                  <div className="flex items-center justify-between mb-4 pb-3 border-b border-gray-100 gap-2">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold text-gray-900">الصورة الشخصية</h3>
                      <span className="px-2 py-0.5 rounded-md bg-red-50 text-red-600 border border-red-200 text-[11px] font-bold">
                        إلزامي
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={isUploadingManualPhoto === 'profile'}
                      onClick={() => manualProfileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[#1A4D4F]/30 bg-teal-50/60 text-[#1A4D4F] text-xs font-bold hover:bg-teal-100/70 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>{isUploadingManualPhoto === 'profile' ? 'جاري الرفع...' : 'رفع من الجهاز'}</span>
                    </button>
                  </div>
                  <p className="text-[11px] text-gray-500 mb-3">
                    إذا لم تظهر الصورة المطلوبة في ملفات PDF الممسوحة ضوئياً، اضغط <strong>رفع من الجهاز</strong> أو التقط لقطة شاشة واضغط <kbd className="px-1.5 py-0.5 bg-gray-100 border border-gray-200 rounded text-[10px] font-mono">Ctrl+V</kbd> هنا مباشرة.
                  </p>
                  {processingResult.extractedImages.length === 0 ? (
                    <div
                      onClick={() => manualProfileInputRef.current?.click()}
                      className="border-2 border-dashed border-gray-300 rounded-xl p-8 text-center cursor-pointer hover:border-[#1A4D4F]/60 hover:bg-teal-50/30 transition-colors"
                    >
                      <Upload className="w-7 h-7 text-[#1A4D4F] mx-auto mb-2" />
                      <p className="text-xs font-bold text-gray-700">اضغط لرفع الصورة الشخصية أو الصقها بـ Ctrl+V</p>
                    </div>
                  ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {processingResult.extractedImages.map((imageUrl, index) => {
                      const active = selectedProfileImage === imageUrl;
                      return (
                        <div
                          key={`profile-${index}`}
                          className={`relative border-2 rounded-xl overflow-hidden cursor-pointer transition-all duration-200 bg-gray-50 ${
                            active
                              ? 'border-[#1A4D4F] ring-2 ring-[#1A4D4F]/25 shadow-sm'
                              : 'border-gray-200 hover:border-[#1A4D4F]/50'
                          }`}
                          onClick={() => handleProfileImageSelect(imageUrl)}
                          role="button"
                          aria-label={`Select profile image ${index + 1}`}
                        >
                          <img
                            src={imageUrl}
                            alt={`صورة شخصية ${index + 1}`}
                            className="w-full h-40 object-cover"
                          />
                          <div className="absolute top-2 right-2">
                            {active ? (
                              <div className="w-6 h-6 bg-[#1A4D4F] rounded-full flex items-center justify-center shadow-sm">
                                <Check className="w-3.5 h-3.5 text-white" />
                              </div>
                            ) : (
                              <div className="w-6 h-6 bg-white/90 rounded-full border border-gray-300 shadow-2xs" />
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  )}
                </div>

                {/* Full Image Selection */}
                <div className="bg-white rounded-2xl border border-gray-200 shadow-xs p-5">
                  <input
                    ref={manualFullInputRef}
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleManualImageUpload(f, 'full');
                      e.target.value = '';
                    }}
                  />
                  <div className="flex items-center justify-between mb-4 pb-3 border-b border-gray-100 gap-2">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold text-gray-900">الصورة بالطول</h3>
                      <span className="px-2 py-0.5 rounded-md bg-gray-100 text-gray-600 text-[11px] font-semibold">
                        اختياري
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={isUploadingManualPhoto === 'full'}
                      onClick={() => manualFullInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-gray-200 bg-white text-gray-700 text-xs font-semibold hover:bg-gray-50 hover:text-[#1A4D4F] transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>{isUploadingManualPhoto === 'full' ? 'جاري الرفع...' : 'رفع من الجهاز'}</span>
                    </button>
                  </div>
                  {processingResult.extractedImages.length === 0 ? (
                    <div
                      onClick={() => manualFullInputRef.current?.click()}
                      className="border-2 border-dashed border-gray-200 rounded-xl p-8 text-center cursor-pointer hover:border-[#1A4D4F]/50 hover:bg-gray-50 transition-colors"
                    >
                      <ImageIcon className="w-7 h-7 text-gray-400 mx-auto mb-2" />
                      <p className="text-xs font-semibold text-gray-500">اختياري — اضغط لرفع صورة بالطول</p>
                    </div>
                  ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {processingResult.extractedImages.map((imageUrl, index) => {
                      const active = selectedFullImage === imageUrl;
                      return (
                        <div
                          key={`full-${index}`}
                          className={`relative border-2 rounded-xl overflow-hidden cursor-pointer transition-all duration-200 bg-gray-50 ${
                            active
                              ? 'border-[#1A4D4F] ring-2 ring-[#1A4D4F]/25 shadow-sm'
                              : 'border-gray-200 hover:border-[#1A4D4F]/50'
                          }`}
                          onClick={() => handleFullImageSelect(imageUrl)}
                          role="button"
                          aria-label={`Select full image ${index + 1}`}
                        >
                          <img
                            src={imageUrl}
                            alt={`صورة بالطول ${index + 1}`}
                            className="w-full h-40 object-cover"
                          />
                          <div className="absolute top-2 right-2">
                            {active ? (
                              <div className="w-6 h-6 bg-[#1A4D4F] rounded-full flex items-center justify-center shadow-sm">
                                <Check className="w-3.5 h-3.5 text-white" />
                              </div>
                            ) : (
                              <div className="w-6 h-6 bg-white/90 rounded-full border border-gray-300 shadow-2xs" />
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  )}
                </div>
              </div>

              {error && (
                <div className="p-3.5 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2.5 text-red-700">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <p className="text-xs font-semibold">{error}</p>
                </div>
              )}

              <div className="flex items-center justify-end">
                <button
                  type="button"
                  onClick={handleImageSelection}
                  disabled={!selectedProfileImage || isUploadingImages}
                  className="inline-flex items-center gap-2 h-11 px-7 rounded-xl bg-[#1A4D4F] text-white text-sm font-bold hover:bg-[#164044] disabled:opacity-50 disabled:cursor-not-allowed transition-colors shadow-sm cursor-pointer"
                >
                  {isUploadingImages ? (
                    <>
                      <span className="w-4 h-4 rounded-full border-2 border-white border-t-transparent animate-spin" />
                      <span>جاري رفع الصور وبدء التحليل...</span>
                    </>
                  ) : (
                    <>
                      <span>التالي: تأكيد الصور واستخراج البيانات</span>
                      <ArrowRight className="w-4 h-4 rotate-180" />
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* Step 3: Live AI Data Extraction */}
          {currentStep === 'extract-data' && (
            <div className="bg-white rounded-2xl border border-gray-200 shadow-xs p-8 text-center">
              <div className="max-w-lg mx-auto">
                <div className="flex items-center justify-center gap-4 mb-6">
                  {selectedProfileImage && (
                    <div className="text-center">
                      <img
                        src={selectedProfileImage}
                        alt="الصورة الشخصية"
                        className="w-20 h-20 object-cover rounded-xl border-2 border-[#1A4D4F]/30 shadow-xs mx-auto"
                      />
                      <span className="text-[11px] text-gray-500 mt-1 block">الصورة الشخصية</span>
                    </div>
                  )}
                  {selectedFullImage && (
                    <div className="text-center">
                      <img
                        src={selectedFullImage}
                        alt="الصورة بالطول"
                        className="w-20 h-20 object-cover rounded-xl border-2 border-[#1A4D4F]/30 shadow-xs mx-auto"
                      />
                      <span className="text-[11px] text-gray-500 mt-1 block">الصورة بالطول</span>
                    </div>
                  )}
                </div>

                {isProcessing ? (
                  <div className="py-4">
                    <div className="w-12 h-12 rounded-full border-3 border-[#1A4D4F]/20 border-t-[#1A4D4F] animate-spin mx-auto mb-4" />
                    <h2 className="text-lg font-bold text-gray-900">
                      جاري تحليل السيرة الذاتية بالذكاء الاصطناعي...
                    </h2>
                    <p className="text-xs text-gray-500 mt-1.5">
                      يتم الآن قراءة البيانات الشخصية، الجواز، الجنسية، الراتب، والمهارات وتجهيزها للمراجعة
                    </p>
                  </div>
                ) : (
                  <div className="py-2">
                    <h2 className="text-lg font-bold text-gray-900">استخراج البيانات بالذكاء الاصطناعي</h2>
                    <p className="text-xs text-gray-500 mt-1">
                      تم رفع الصور بنجاح. اضغط أدناه لبدء أو إعادة استخراج البيانات من السيرة الذاتية.
                    </p>
                  </div>
                )}

                {error && (
                  <div className="mt-4 p-3.5 bg-red-50 border border-red-200 rounded-xl flex items-center justify-center gap-2 text-red-700">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <p className="text-xs font-semibold">{error}</p>
                  </div>
                )}

                <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => handleDataExtraction()}
                    disabled={isProcessing}
                    className="inline-flex items-center gap-2 h-10 px-6 rounded-xl bg-[#1A4D4F] text-white text-xs font-bold hover:bg-[#164044] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    {isProcessing ? 'جاري الاستخراج...' : 'استخراج البيانات الآن'}
                  </button>

                  {processingResult && processingResult.geminiData && Object.keys(processingResult.geminiData.jsonResponse || {}).length > 0 && (
                    <button
                      type="button"
                      onClick={() => setCurrentStep('save')}
                      className="inline-flex items-center gap-2 h-10 px-5 rounded-xl bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800 transition-colors cursor-pointer"
                    >
                      <span>التالي: مراجعة وحفظ البيانات</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setCurrentStep('select-images')}
                    className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl border border-gray-300 bg-white text-xs font-bold text-gray-700 hover:bg-gray-50 transition-colors cursor-pointer"
                  >
                    <span>السابق: اختيار الصور</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Step 4: Review & Save Studio */}
          {currentStep === 'save' && processingResult && processingResult.geminiData && processingResult.geminiData.jsonResponse && (
            <div className="space-y-4">
              {saveMessage && (
                <div className="p-5 bg-emerald-50 border border-emerald-300 rounded-2xl shadow-2xs flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                      <CheckCircle2 className="w-5 h-5" />
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-bold text-emerald-950">{saveMessage}</p>
                      <p className="text-xs text-emerald-700 mt-0.5">
                        تمت إضافتها وترتيبها تلقائياً بعد المعتمدات بانتظار الاعتماد.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    {savedHomemaidId && (
                      <button
                        type="button"
                        onClick={() => router.push(`/admin/homemaidinfo?id=${savedHomemaidId}`)}
                        className="inline-flex items-center gap-1.5 h-10 px-5 rounded-xl bg-[#1A4D4F] text-white text-xs font-bold hover:bg-[#164044] transition-colors shadow-xs cursor-pointer"
                      >
                        <span>{isMaleMode ? 'فتح ملف العامل الآن' : 'فتح ملف العاملة الآن'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={resetForm}
                      className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl border border-emerald-300 bg-white text-emerald-900 text-xs font-bold hover:bg-emerald-100/60 transition-colors cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>{isMaleMode ? 'إضافة عامل آخر' : 'إضافة عاملة أخرى'}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Top Error Banner (immediately visible & dismissible) */}
              {error && (
                <div className="p-3.5 bg-red-50 border border-red-200 rounded-xl flex items-center justify-between gap-3 text-red-700 shadow-2xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <p className="text-xs font-bold">{error}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setError('')}
                    title="إغلاق التنبيه"
                    className="p-1 rounded-md text-red-500 hover:bg-red-100 transition-colors cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* 2-Column Studio: Sticky Right Photos/Notes Sidebar + Left Grouped Cards */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* Right Sticky Sidebar: Photos & Notes */}
                <div className="lg:col-span-3 lg:sticky lg:top-5 space-y-4">
                  {/* Photos Card */}
                  <div className="bg-white rounded-2xl border border-gray-200 shadow-xs p-4 space-y-3.5">
                    <div className="flex items-center justify-between pb-2.5 border-b border-gray-100">
                      <h3 className="text-sm font-bold text-gray-900">{isMaleMode ? 'صور العامل' : 'صور العاملة'}</h3>
                      <div className="flex items-center gap-2">
                        <input
                          ref={manualProfileInputRef}
                          type="file"
                          accept="image/*"
                          className="sr-only"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleManualImageUpload(f, 'profile');
                            e.target.value = '';
                          }}
                        />
                        <button
                          type="button"
                          disabled={isUploadingManualPhoto === 'profile'}
                          onClick={() => manualProfileInputRef.current?.click()}
                          className="text-[11px] font-bold text-[#1A4D4F] hover:underline cursor-pointer disabled:opacity-50"
                        >
                          {isUploadingManualPhoto === 'profile' ? 'جاري الرفع...' : 'رفع صورة بديلة'}
                        </button>
                        <span className="text-gray-300">|</span>
                        <button
                          type="button"
                          onClick={() => setCurrentStep('select-images')}
                          className="text-[11px] font-semibold text-gray-500 hover:text-[#1A4D4F] hover:underline cursor-pointer"
                        >
                          تغيير
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 lg:grid-cols-1 gap-3">
                      <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-2.5">
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-xs font-bold text-gray-700">الصورة الشخصية</span>
                          {uploadedImageUrls[0] && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                              <Check className="w-2.5 h-2.5" /> مرفوعة
                            </span>
                          )}
                        </div>
                        <img
                          src={uploadedImageUrls[0] || selectedProfileImage}
                          alt="الصورة الشخصية"
                          className="w-full h-64 object-cover object-top rounded-lg border border-gray-200 bg-white"
                        />
                      </div>
                      {(uploadedImageUrls[1] || selectedFullImage) && (
                        <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-2.5">
                          <div className="flex items-center justify-between mb-2">
                            <span className="text-xs font-bold text-gray-700">الصورة بالطول</span>
                            {uploadedImageUrls[1] && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                                <Check className="w-2.5 h-2.5" /> مرفوعة
                              </span>
                            )}
                          </div>
                          <img
                            src={uploadedImageUrls[1] || selectedFullImage}
                            alt="الصورة بالطول"
                            className="w-full h-[420px] object-contain rounded-lg border border-gray-200 bg-white"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Left Main Workspace: 4 Grouped Field Cards */}
                <div className="lg:col-span-9 space-y-5">
                  {Object.keys(displayJsonResponse).length > 0 ? (
                    (() => {
                                // عرض البيانات الفعّالة (الحقول المطلوبة موجودة دائماً)
                                const allEntries = Object.entries(displayJsonResponse);
                                const expandedEntries: [string, any][] = [];
                                let experienceFieldEntry: [string, any] | null = null;
                                let experienceYearsEntry: [string, any] | null = null;

                                // مجموعات الحقول المرتبة
                                const personalInfo: [string, any][] = [];
                                const passportInfo: [string, any][] = [];
                                const educationInfo: [string, any][] = [];
                                const experienceInfo: [string, any][] = [];
                                const skillsInfo: [string, any][] = [];
                                const languagesInfo: [string, any][] = [];
                                const otherInfo: [string, any][] = [];
                                let jobFieldEntry: [string, any] | null = null;
                                let genderFieldEntry: [string, any] | null = null;

                                allEntries.forEach(([key, value]) => {
                                  // تخطي جميع حقول المكتب من العرض (يتم اختيارها من السكشن المخصص)
                                  const normalizedKey = key.toLowerCase().trim();
                                  // جميع الاحتمالات الممكنة لأسماء حقول المكتب
                                  if (
                                    normalizedKey === 'company_name' || 
                                    normalizedKey === 'companyname' ||
                                    normalizedKey === 'company_name' ||
                                    normalizedKey === 'office_name' || 
                                    normalizedKey === 'officename' ||
                                    normalizedKey === 'office_name' ||
                                    normalizedKey === 'office' ||
                                    normalizedKey === 'company' ||
                                    // التحقق من جميع الاختلافات في الأحرف
                                    key === 'company_name' || 
                                    key === 'CompanyName' || 
                                    key === 'Company_Name' ||
                                    key === 'companyName' ||
                                    key === 'COMPANY_NAME' ||
                                    key === 'office_name' || 
                                    key === 'OfficeName' || 
                                    key === 'Office_Name' ||
                                    key === 'officeName' ||
                                    key === 'OFFICE_NAME' ||
                                    key === 'officename' ||
                                    key === 'OfficeName ' ||
                                    key === 'company_name ' ||
                                    key === 'office_name ' ||
                                    key === 'CompanyName '
                                  ) {
                                    return;
                                  }

                                  // تخطي display_order
                                  if (normalizedKey === 'display_order' || normalizedKey === 'displayorder' || key === 'DisplayOrder') {
                                    return;
                                  }

                                  // تخطي جميع حقول الجنسية من العرض (يتم اختيارها من السكشن المخصص)
                                  if (
                                    normalizedKey === 'nationality' ||
                                    normalizedKey === 'nationalitycopy' ||
                                    key === 'nationality' ||
                                    key === 'Nationality' ||
                                    key === 'nationalitycopy' ||
                                    key === 'Nationalitycopy' ||
                                    key === 'NATIONALITY' ||
                                    key === 'Nationality ' ||
                                    key === 'nationality '
                                  ) {
                                    return;
                                  }

                                  // تخطي حقل نوع الخبرة (experienceType) من العرض
                                  if (
                                    normalizedKey === 'experiencetype' ||
                                    key === 'experienceType' ||
                                    key === 'experience_type' ||
                                    key === 'ExperienceType'
                                  ) {
                                    return;
                                  }

                                  // جمع حقل مستوى الخبرة (experienceField) - سنضيفه لاحقاً في الترتيب الصحيح
                                  if (
                                    key === 'experienceField' ||
                                    key === 'experience_field' || 
                                    key === 'ExperienceField' || 
                                    key === 'experience' || 
                                    key === 'Experience'
                                  ) {
                                    if (!experienceFieldEntry) {
                                      experienceFieldEntry = ['experienceField', value];
                                    }
                                    return;
                                  }

                                  // جمع حقل سنوات الخبرة (experienceYears) - سنضيفه لاحقاً في الترتيب الصحيح
                                  if (
                                    key === 'experienceYears' ||
                                    key === 'experience_years' || 
                                    key === 'ExperienceYears' || 
                                    key === 'years_of_experience'
                                  ) {
                                    if (!experienceYearsEntry) {
                                      experienceYearsEntry = ['experienceYears', value];
                                    }
                                    return;
                                  }

                                  // جمع حقل المهنة (job_title/profession/job) - سنضيفه لاحقاً في الترتيب الصحيح
                                  if (
                                    normalizedKey === 'job_title' ||
                                    normalizedKey === 'profession' ||
                                    normalizedKey === 'job' ||
                                    key === 'job_title' ||
                                    key === 'JobTitle' ||
                                    key === 'jobTitle' ||
                                    key === 'profession' ||
                                    key === 'Profession' ||
                                    key === 'job' ||
                                    key === 'Job'
                                  ) {
                                    // استخدام أول قيمة غير فارغة نجدها
                                    if (!jobFieldEntry) {
                                      jobFieldEntry = ['job_title', value];
                                    } else if (!jobFieldEntry[1] && value) {
                                      // إذا كان الحقل السابق فارغاً وهذه القيمة موجودة، استخدمها
                                      jobFieldEntry = ['job_title', value];
                                    }
                                    return;
                                  }

                                  // جمع حقل الجنس (gender/sex)
                                  if (normalizedKey === 'gender' || normalizedKey === 'sex') {
                                    if (!genderFieldEntry || (!genderFieldEntry[1] && value)) {
                                      const v = String(value || '').trim().toLowerCase();
                                      const normalizedG = (v === 'male' || v === 'm' || v === 'ذكر') ? 'male' : (v === 'female' || v === 'f' || v === 'أنثى' || v === 'انثى') ? 'female' : value;
                                      genderFieldEntry = ['gender', normalizedG];
                                    }
                                    return;
                                  }

                                  // توسيع المهارات إلى حقول منفصلة
                                  if (key === 'skills') {
                                    try {
                                      const skills = typeof value === 'string' ? JSON.parse(value) : value;
                                      if (typeof skills === 'object' && skills !== null) {
                                        Object.entries(skills).forEach(([skillKey, skillValue]) => {
                                          skillsInfo.push([`skill_${skillKey.toLowerCase()}`, skillValue]);
                                        });
                                        return;
                                      }
                                    } catch {
                                      // إذا فشل التحليل، أضف كما هو
                                    }
                                  }

                                  // توسيع اللغات إلى حقول منفصلة
                                  if (key === 'languages_spoken') {
                                    try {
                                      const languages = typeof value === 'string' ? JSON.parse(value) : value;
                                      if (typeof languages === 'object' && languages !== null) {
                                        Object.entries(languages).forEach(([langKey, langValue]) => {
                                          languagesInfo.push([`lang_${langKey.toLowerCase()}`, langValue]);
                                        });
                                        return;
                                      }
                                    } catch {
                                      // إذا فشل التحليل، أضف كما هو
                                    }
                                  }

                                  // تصنيف الحقول حسب النوع
                                  // بيانات الجواز - تجميعها معاً
                                  if (
                                    normalizedKey === 'passport_number' ||
                                    normalizedKey === 'passport' ||
                                    normalizedKey === 'passportnumber' ||
                                    normalizedKey === 'passport_issue_date' ||
                                    normalizedKey === 'passportstartdate' ||
                                    normalizedKey === 'passport_start' ||
                                    normalizedKey === 'passportstart' ||
                                    normalizedKey === 'passport_expiration' ||
                                    normalizedKey === 'passportenddate' ||
                                    normalizedKey === 'passport_end' ||
                                    normalizedKey === 'passportend' ||
                                    normalizedKey === 'passport_expiry' ||
                                    key === 'passport_number' ||
                                    key === 'passport' ||
                                    key === 'PassportNumber' ||
                                    key === 'Passportnumber' ||
                                    key === 'passportNumber' ||
                                    key === 'passportnumber' ||
                                    key === 'passportStart' ||
                                    key === 'passportStartDate' ||
                                    key === 'passport_issue_date' ||
                                    key === 'PassportStartDate' ||
                                    key === 'passport_start' ||
                                    key === 'passportEnd' ||
                                    key === 'passportEndDate' ||
                                    key === 'passport_expiration' ||
                                    key === 'PassportEndDate' ||
                                    key === 'passport_end' ||
                                    key === 'passport_expiry'
                                  ) {
                                    passportInfo.push([key, value]);
                                    return;
                                  }

                                  // المهارات المباشرة (CookingLevel, WashingLevel, إلخ)
                                  if (
                                    normalizedKey.includes('cookinglevel') ||
                                    normalizedKey.includes('washinglevel') ||
                                    normalizedKey.includes('ironinglevel') ||
                                    normalizedKey.includes('cleaninglevel') ||
                                    normalizedKey.includes('sewinglevel') ||
                                    normalizedKey.includes('childcarelevel') ||
                                    normalizedKey.includes('elderlycarelevel') ||
                                    normalizedKey.includes('babysitterlevel') ||
                                    key.startsWith('skill_')
                                  ) {
                                    skillsInfo.push([key, value]);
                                    return;
                                  }

                                  // اللغات المباشرة
                                  if (
                                    normalizedKey.includes('arabiclevel') ||
                                    normalizedKey.includes('arabiclanguagelevel') ||
                                    normalizedKey.includes('englishlevel') ||
                                    normalizedKey.includes('englishlanguagelevel') ||
                                    key.startsWith('lang_')
                                  ) {
                                    languagesInfo.push([key, value]);
                                    return;
                                  }

                                  // التعليم
                                  if (
                                    normalizedKey.includes('education') ||
                                    normalizedKey.includes('arabiclevel') ||
                                    normalizedKey.includes('englishlevel')
                                  ) {
                                    educationInfo.push([key, value]);
                                    return;
                                  }

                                  // المعلومات الشخصية الأساسية
                                  if (
                                    normalizedKey === 'name' ||
                                    normalizedKey === 'full_name' ||
                                    normalizedKey === 'fullname' ||
                                    normalizedKey === 'age' ||
                                    normalizedKey === 'date_of_birth' ||
                                    normalizedKey === 'birthdate' ||
                                    normalizedKey === 'dateofbirth' ||
                                    normalizedKey === 'birth_date' ||
                                    normalizedKey === 'religion' ||
                                    normalizedKey === 'marital_status' ||
                                    normalizedKey === 'maritalstatus' ||
                                    normalizedKey === 'weight' ||
                                    normalizedKey === 'height' ||
                                    normalizedKey === 'children' ||
                                    normalizedKey === 'children_count' ||
                                    normalizedKey === 'salary' ||
                                    normalizedKey === 'birth_place'
                                  ) {
                                    personalInfo.push([key, value]);
                                    return;
                                  }

                                  // باقي الحقول
                                  otherInfo.push([key, value]);
                                });

                                // ترتيب بيانات الجواز: رقم، تاريخ الإصدار، تاريخ الانتهاء
                                passportInfo.sort((a, b) => {
                                  const [keyA] = a;
                                  const [keyB] = b;
                                  const normalizedA = keyA.toLowerCase();
                                  const normalizedB = keyB.toLowerCase();
                                  
                                  // رقم الجواز أولاً
                                  if (normalizedA.includes('passport_number') || normalizedA === 'passport' || normalizedA === 'passportnumber') return -1;
                                  if (normalizedB.includes('passport_number') || normalizedB === 'passport' || normalizedB === 'passportnumber') return 1;
                                  
                                  // تاريخ الإصدار ثانياً
                                  if (normalizedA.includes('start') || normalizedA.includes('issue')) return -1;
                                  if (normalizedB.includes('start') || normalizedB.includes('issue')) return 1;
                                  
                                  // تاريخ الانتهاء ثالثاً
                                  if (normalizedA.includes('end') || normalizedA.includes('expiration') || normalizedA.includes('expiry')) return -1;
                                  if (normalizedB.includes('end') || normalizedB.includes('expiration') || normalizedB.includes('expiry')) return 1;
                                  
                                  return 0;
                                });

                                // ترتيب المهارات أبجدياً
                                skillsInfo.sort((a, b) => {
                                  const [keyA] = a;
                                  const [keyB] = b;
                                  return keyA.localeCompare(keyB);
                                });

                                // إضافة experienceField و experienceYears بعد التعليم
                                if (experienceFieldEntry) {
                                  experienceInfo.push(experienceFieldEntry);
                                }
                                if (experienceYearsEntry) {
                                  experienceInfo.push(experienceYearsEntry);
                                }

                                // إضافة حقل المهنة (jobFieldEntry) في personalInfo
                                if (jobFieldEntry) {
                                  personalInfo.push(jobFieldEntry);
                                } else {
                                  // إذا لم يكن موجوداً في البيانات، أضفه كحقل فارغ
                                  personalInfo.push(['job_title', '']);
                                }

                                // إضافة حقل الجنس (genderFieldEntry) في personalInfo
                                if (genderFieldEntry && genderFieldEntry[1]) {
                                  personalInfo.push(genderFieldEntry);
                                } else {
                                  personalInfo.push(['gender', '']);
                                }

                                // إدراج الجنسية والمكتب الخارجي بشكل دائم مباشرة بعد الاسم
                                const currentOfficeVal =
                                  processingResult?.geminiData?.jsonResponse?.company_name ||
                                  processingResult?.geminiData?.jsonResponse?.CompanyName ||
                                  processingResult?.geminiData?.jsonResponse?.office_name ||
                                  processingResult?.geminiData?.jsonResponse?.OfficeName ||
                                  '';
                                const nameIdx = personalInfo.findIndex(([k]) =>
                                  ['name', 'fullname', 'full_name', 'worker_name'].includes(k.toLowerCase())
                                );
                                const insertAt = nameIdx >= 0 ? nameIdx + 1 : 0;
                                personalInfo.splice(
                                  insertAt,
                                  0,
                                  ['__nationality__', selectedNationality || ''],
                                  ['__office__', currentOfficeVal]
                                );

                                const fieldGroups: Array<{
                                  id: string;
                                  title: string;
                                  colsClass: string;
                                  entries: [string, any][];
                                }> = [
                                  {
                                    id: 'personal',
                                    title: 'البيانات الشخصية والمواصفات',
                                    colsClass: 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3',
                                    entries: personalInfo,
                                  },
                                  {
                                    id: 'passport',
                                    title: 'الجواز والتواصل والتعاقد',
                                    colsClass: 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3',
                                    entries: [...passportInfo, ...otherInfo],
                                  },
                                  {
                                    id: 'education',
                                    title: 'التعليم واللغات والخبرة',
                                    colsClass: 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3',
                                    entries: [...educationInfo, ...languagesInfo, ...experienceInfo],
                                  },
                                  ...(!isMaleMode
                                    ? [
                                        {
                                          id: 'skills',
                                          title: 'المهارات',
                                          colsClass: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4',
                                          entries: skillsInfo,
                                        },
                                      ]
                                    : []),
                                ].filter((g) => g.entries.length > 0);

                                const renderFieldTile = ([key, value]: [string, any]) => {
                                // إذا كان الحقل هو office_name، استخدم company_name إذا كان موجوداً
                                const displayKey = key === 'office_name' || key === 'OfficeName' 
                                  ? (displayJsonResponse.company_name || displayJsonResponse.CompanyName 
                                      ? 'office_name' 
                                      : key)
                                  : key;
                                
                                // استخدام company_name كقيمة إذا كان موجوداً
                                const displayValue = (key === 'office_name' || key === 'OfficeName') 
                                  ? (displayJsonResponse.company_name || displayJsonResponse.CompanyName || value)
                                  : value;
                                
                                // التحقق من التعديل - إذا كان office_name وكان company_name موجوداً، استخدم company_name
                                const editKey = (key === 'office_name' || key === 'OfficeName') && displayJsonResponse.company_name
                                  ? 'company_name'
                                  : key;
                                const isEditing = editingField?.key === editKey;

                                // تحليل المهارات واللغات وعرضها كحقول منفصلة
                                const parseSkillsOrLanguages = (val: any) => {
                                  try {
                                    return typeof val === 'string' ? JSON.parse(val) : val;
                                  } catch {
                                    return val;
                                  }
                                };

                                const renderValue = (val: any, fieldKey?: string) => {
                                  if (val === null || val === undefined) return '';
                                  const strVal = String(val);
                                  if (strVal === 'null' || strVal === 'undefined' || strVal.trim() === '') return '';
                                  
                                  // معالجة أرقام التليفون
                                  const normalizedKey = fieldKey?.toLowerCase() || '';
                                  const isPhoneField = normalizedKey === 'phone' || 
                                                      normalizedKey === 'mobile' || 
                                                      normalizedKey === 'phonenumber' ||
                                                      normalizedKey === 'phone_number';
                                  
                                  if (isPhoneField && strVal.trim()) {
                                    let phoneValue = strVal.trim();
                                    
                                    // إذا كانت علامة الزائد في النهاية، ننقلها إلى البداية
                                    if (phoneValue.endsWith('+') && !phoneValue.startsWith('+')) {
                                      phoneValue = '+' + phoneValue.slice(0, -1);
                                    }
                                    
                                    // إذا كان الرقم يبدأ بصفر ولم تكن علامة الزائد موجودة، نحول الصفر إلى زائد
                                    if (phoneValue.startsWith('0') && !phoneValue.startsWith('+')) {
                                      phoneValue = '+' + phoneValue.substring(1);
                                    }
                                    
                                    return phoneValue;
                                  }
                                  
                                  // معالجة الرواتب - إزالة SAR و SR وتحويلها لأرقام فقط
                                  const isSalaryField = normalizedKey === 'salary';
                                  
                                  if (isSalaryField && strVal.trim()) {
                                    let salaryValue = strVal.trim();
                                    
                                    // إزالة الحروف SAR و SR (بجميع الحالات)
                                    salaryValue = salaryValue.replace(/\bSAR\b/gi, '').replace(/\bSR\b/gi, '');
                                    
                                    // إزالة المسافات الزائدة
                                    salaryValue = salaryValue.trim();
                                    
                                 
                                    return salaryValue;
                                  }
                                  
                                  return strVal;
                                };

                                // تحسين عرض أسماء الحقول - ترجمة شاملة لجميع المفاتيح
                                const getDisplayLabel = (fieldKey: string) => {
                                  const labelMap: Record<string, string> = {
                                    // المعلومات الشخصية
                                    'name': 'الاسم',
                                    'full_name': 'الاسم',
                                    'Name': 'الاسم',
                                    'age': 'العمر',
                                    'Age': 'العمر',
                                    'FullName': 'الاسم',
                                    "birth_place":'مكان الميلاد',
                                    'religion': 'الديانة',
                                    'Religion': 'الديانة',
                                    
                                    'nationality': 'الجنسية',
                                    'Nationality': 'الجنسية',
                                    'nationalitycopy': 'الجنسية',
                                    'Nationalitycopy': 'الجنسية',
                                    'marital_status': 'الحالة الاجتماعية',
                                    'MaritalStatus': 'الحالة الاجتماعية',
                                    'maritalStatus': 'الحالة الاجتماعية',
                                    'maritalstatus': 'الحالة الاجتماعية',
                                    
                                    // 'age': 'تاريخ الميلاد',
                                    // 'Age': 'تاريخ الميلاد',
                                    'dateofbirth': 'تاريخ الميلاد',
                                    'BirthDate': 'تاريخ الميلاد',
                                    'birthDate': 'تاريخ الميلاد',
                                    
                                    'passport': 'رقم جواز السفر',
                                    'passport_number': 'رقم جواز السفر',
                                    'PassportNumber': 'رقم جواز السفر',
                                    'passportNumber': 'رقم جواز السفر',
                                    
                                    'mobile': 'رقم الجوال',
                                    'phone': 'رقم الجوال',
                                    'Mobile': 'رقم الجوال',
                                    'Phone': 'رقم الجوال',
                                    
                                    'weight': 'الوزن (كجم)',
                                    'Weight': 'الوزن (كجم)',
                                    
                                    'height': 'الطول (سم)',
                                    'Height': 'الطول (سم)',
                                    
                                    'children': 'عدد الأطفال',
                                    'Children': 'عدد الأطفال',
                                    
                                    'passportStart': 'بداية الجواز',
                                    'passport_start': 'بداية الجواز',
                                    'passport_issue_date': 'بداية الجواز',
                                    'PassportStartDate': 'بداية الجواز',
                                    'passportStartDate': 'بداية الجواز',
                                    
                                    'passportEnd': 'نهاية الجواز',
                                    'passport_end': 'نهاية الجواز',
                                    'passport_expiration': 'نهاية الجواز',
                                    'passport_expiry': 'نهاية الجواز',
                                    'PassportEndDate': 'نهاية الجواز',
                                    'passportEndDate': 'نهاية الجواز',
                                    
                                    // التعليم
                                    'educationLevel': 'مستوى التعليم',
                                    'education_level': 'مستوى التعليم',
                                    'EducationLevel': 'مستوى التعليم',
                                    'education': 'مستوى التعليم',
                                    'Education': 'مستوى التعليم',
                                    
                                    'arabicLevel': 'اللغة العربية',
                                    'arabic_level': 'اللغة العربية',
                                    'ArabicLevel': 'اللغة العربية',
                                    'ArabicLanguageLeveL': 'اللغة العربية',
                                    'arabicLanguageLevel': 'اللغة العربية',
                                    
                                    'englishLevel': 'اللغة الإنجليزية',
                                    'english_level': 'اللغة الإنجليزية',
                                    'EnglishLevel': 'اللغة الإنجليزية',
                                    'EnglishLanguageLevel': 'اللغة الإنجليزية',
                                    'englishLanguageLevel': 'اللغة الإنجليزية',
                                    
                                    // الخبرة
                                    'experienceField': 'مستوى الخبرة',
                                    'experience_field': 'مستوى الخبرة',
                                    'ExperienceField': 'مستوى الخبرة',
                                    'experience': 'مستوى الخبرة',
                                    'Experience': 'مستوى الخبرة',
                                    
                                    'experienceYears': 'سنوات الخبرة',
                                    'experience_years': 'سنوات الخبرة',
                                    'ExperienceYears': 'سنوات الخبرة',
                                    'years_of_experience': 'سنوات الخبرة',
                                    
                                    // الراتب والمكتب
                                    'salary': 'الراتب',
                                    'Salary': 'الراتب',
                                    
                                    'officeName': 'اسم المكتب',
                                    'office_name': 'اسم المكتب',
                                    'OfficeName': 'اسم المكتب',
                                    'company_name': 'اسم المكتب',
                                    'CompanyName': 'اسم المكتب',
                                    
                                    // المهارات
                                    'cookingLevel': 'مهارة: الطبخ',
                                    'cooking_level': 'مهارة: الطبخ',
                                    'CookingLevel': 'مهارة: الطبخ',
                                    
                                    'washingLevel': 'مهارة: الغسيل',
                                    'washing_level': 'مهارة: الغسيل',
                                    'WashingLevel': 'مهارة: الغسيل',
                                    
                                    'ironingLevel': 'مهارة: الكوي',
                                    'ironing_level': 'مهارة: الكوي',
                                    'IroningLevel': 'مهارة: الكوي',
                                    
                                    'cleaningLevel': 'مهارة: التنظيف',
                                    'cleaning_level': 'مهارة: التنظيف',
                                    'CleaningLevel': 'مهارة: التنظيف',
                                    
                                    'sewingLevel': 'مهارة: الخياطة',
                                    'sewing_level': 'مهارة: الخياطة',
                                    'SewingLevel': 'مهارة: الخياطة',
                                    
                                    'childcareLevel': 'مهارة: العناية بالأطفال',
                                    'childcare_level': 'مهارة: العناية بالأطفال',
                                    'ChildcareLevel': 'مهارة: العناية بالأطفال',
                                    'babysitter': 'مهارة: العناية بالأطفال',
                                    'Babysitter': 'مهارة: العناية بالأطفال',
                                    'babysitting': 'مهارة: العناية بالأطفال',
                                    'Babysitting': 'مهارة: العناية بالأطفال',
                                    
                                    'elderlycareLevel': 'مهارة: رعاية كبار السن',
                                    'elderlycare_level': 'مهارة: رعاية كبار السن',
                                    'ElderlycareLevel': 'مهارة: رعاية كبار السن',
                                    'elderly_care': 'مهارة: رعاية كبار السن',
                                    'ElderlyCare': 'مهارة: رعاية كبار السن',
                                    

                                    'BabySitterLevel': 'مهارة: العناية بالرضع',
                                    'baby_sitter_level': 'مهارة: العناية بالرضع',
                                    'children_count': 'عدد الأطفال',
                                    'ChildrenCount': 'عدد الأطفال',
                                    'childrenCount': 'عدد الأطفال',
                                    // المهارات من كائن skills
                                    'skill_washing': 'مهارة: الغسيل',
                                    'skill_cooking': 'مهارة: الطبخ',
                                    'skill_babysitting': 'مهارة: رعاية الأطفال',
                                    'skill_cleaning': 'مهارة: التنظيف',
                                    'skill_ironing': 'مهارة: الكوي',
                                    'skill_sewing': 'مهارة: الخياطة',
                                    'skill_childcare': 'مهارة: العناية بالأطفال',
                                    'skill_elderlycare': 'مهارة: رعاية كبار السن',
                                    // اللغات من كائن languages_spoken
                                    'lang_english': 'لغة: الإنجليزية',
                                    'lang_arabic': 'لغة: العربية',
                                    // 'englishLanguageLevel': 'لغة: الإنجليزية',
                                    // حقول إضافية
                                    'contract_duration': 'مدة العقد',
                                    'Contract_duration': 'مدة العقد',
                                    'ContractDuration': 'مدة العقد',
                                    'contractDuration': 'مدة العقد',
                                    
                                    'job_title': 'المهنة',
                                    'jobTitle': 'المهنة',
                                    'JobTitle': 'المهنة',
                                    'profession': 'المهنة',
                                    'Profession': 'المهنة',
                                    'job': 'المهنة',
                                    'Job': 'المهنة',
                                    'gender': 'الجنس',
                                    'Gender': 'الجنس',
                                    'sex': 'الجنس',
                                    'Sex': 'الجنس',
                                    '__nationality__': 'الجنسية',
                                    '__office__': 'المكتب الخارجي',
                                  };
                                  
                                  // البحث عن الترجمة (مع مراعاة الحالة)
                                  const normalizedKey = fieldKey.toLowerCase();
                                  for (const [key, label] of Object.entries(labelMap)) {
                                    if (key.toLowerCase() === normalizedKey) {
                                      return label;
                                    }
                                  }
                                  
                                  // إذا لم يتم العثور على ترجمة، إرجاع المفتاح كما هو
                                  return fieldKey;
                                };

                                const isEmpty = !displayValue || displayValue === 'null' || displayValue === 'undefined' || String(displayValue).trim() === '';
                                const rowId =
                                  key === '__nationality__'
                                    ? 'required-nationality-row'
                                    : key === '__office__'
                                      ? 'required-office-row'
                                      : undefined;

                                return (
                                  <div
                                    key={key}
                                    id={rowId}
                                    className={`rounded-xl border p-3 transition-colors duration-200 flex flex-col justify-between gap-1.5 min-w-0 ${
                                      isEditing
                                        ? 'border-[#1A4D4F] bg-white ring-2 ring-[#1A4D4F]/15'
                                        : isEmpty
                                          ? 'border-amber-300 bg-amber-50/45 hover:border-amber-400'
                                          : 'border-gray-200 bg-gray-50/50 hover:bg-white hover:border-[#1A4D4F]/40'
                                    }`}
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-[11px] font-bold text-gray-500">
                                        {getDisplayLabel(displayKey)}
                                      </span>
                                    </div>
                                    <div className="text-sm font-semibold text-gray-900">
  {isEditing ? (
    key === '__nationality__' ? (
      <div className="space-y-2">
        <div className="relative w-full" dir="rtl">
          <button
            type="button"
            onClick={() => setNatEditMenuOpen((p) => !p)}
            className="w-full h-9 pr-3 pl-9 border border-gray-300 rounded-lg text-xs bg-white hover:border-[#1A4D4F]/60 focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/25 focus:border-[#1A4D4F] flex items-center gap-2 text-right cursor-pointer"
          >
            {editingField?.value ? (
              <>
                {getCountryFlagUrl(editingField.value) && (
                  <img
                    src={getCountryFlagUrl(editingField.value) || ''}
                    alt={editingField.value}
                    className="w-5 h-3.5 object-cover rounded-[2px] border border-gray-200 shrink-0"
                  />
                )}
                <span className="truncate font-semibold text-gray-900">{editingField.value}</span>
              </>
            ) : (
              <span className="text-gray-400">-- اختر الجنسية --</span>
            )}
            <ChevronDown
              className={`w-4 h-4 pointer-events-none text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2 transition-transform ${
                natEditMenuOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {natEditMenuOpen && (
            <div className="absolute right-0 top-full mt-1.5 w-full max-h-56 overflow-y-auto bg-white border border-gray-200 rounded-xl shadow-2xl py-1 z-50">
              {activeOfficeCountries.map(({ country, officeCount }) => {
                const flagUrl = getCountryFlagUrl(country);
                const active = editingField?.value === country;
                return (
                  <button
                    key={country}
                    type="button"
                    onClick={() => {
                      setEditingField({ key: '__nationality__', value: country });
                      setNatEditMenuOpen(false);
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
                    {officeCount > 0 && (
                      <span className="text-[10px] text-gray-400 shrink-0">
                        {officeCount} {officeCount === 1 ? 'مكتب' : 'مكاتب'}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <div className="flex items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={() => {
              handleNationalitySelection(editingField?.value || '');
              setError('');
              setNatEditMenuOpen(false);
              setEditingField(null);
            }}
            className="px-3 py-1 bg-[#1A4D4F] text-white rounded-lg hover:bg-[#164044] text-xs font-semibold transition-colors cursor-pointer"
          >
            حفظ
          </button>
          <button
            type="button"
            onClick={() => {
              setNatEditMenuOpen(false);
              setEditingField(null);
            }}
            className="px-3 py-1 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 text-xs font-semibold transition-colors cursor-pointer"
          >
            إلغاء
          </button>
        </div>
      </div>
    ) : key === '__office__' ? (
      <div className="space-y-2">
        <div className="relative w-full" dir="rtl">
          <select
            value={editingField?.value || ''}
            onChange={(e) => setEditingField({ key: '__office__', value: e.target.value })}
            className="w-full appearance-none pr-3 pl-9 py-1.5 border border-gray-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/25 focus:border-[#1A4D4F] text-right bg-white"
            autoFocus
          >
            <option value="">-- اختر المكتب الخارجي --</option>
            {(filteredOffices.length > 0 ? filteredOffices : offices).map((office) => (
              <option key={office.id} value={office.office || ''}>
                {office.office}
              </option>
            ))}
          </select>
          <ChevronDown className="w-4 h-4 pointer-events-none text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
        </div>
        <div className="flex items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={() => {
              if (processingResult) {
                const val = editingField?.value || '';
                const updatedData = { ...processingResult.geminiData.jsonResponse };
                updatedData.company_name = val;
                updatedData.CompanyName = val;
                updatedData.office_name = val;
                updatedData.OfficeName = val;
                setProcessingResult({
                  ...processingResult,
                  geminiData: { jsonResponse: updatedData },
                });
                if (val) {
                  setInvalidOffice(null);
                  setError('');
                }
              }
              setEditingField(null);
            }}
            className="px-3 py-1 bg-[#1A4D4F] text-white rounded-lg hover:bg-[#164044] text-xs font-semibold transition-colors cursor-pointer"
          >
            حفظ
          </button>
          <button
            type="button"
            onClick={() => setEditingField(null)}
            className="px-3 py-1 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 text-xs font-semibold transition-colors cursor-pointer"
          >
            إلغاء
          </button>
        </div>
      </div>
    ) : (key === 'phone' || key === 'mobile' || key === 'Phone' || key === 'Mobile') ? (
      (() => {
        const selectedPrefixEntry =
          PHONE_COUNTRY_PREFIXES.find((p) => p.dial === phoneDialCode) ||
          PHONE_COUNTRY_PREFIXES[0];
        const flagUrl = getCountryFlagUrl(selectedPrefixEntry.country);
        const savePhoneWithPrefix = () => {
          const digitsOnly = String(editingField?.value || '').replace(/[^\d]/g, '').replace(/^0+/, '');
          const combined = digitsOnly ? `${phoneDialCode}${digitsOnly}` : '';
          if (processingResult) {
            const updatedData = { ...processingResult.geminiData.jsonResponse };
            updatedData[key] = combined;
            setProcessingResult({
              ...processingResult,
              geminiData: { jsonResponse: updatedData },
            });
          }
          setError('');
          setPhoneDialMenuOpen(false);
          setEditingField(null);
        };
        return (
          <div className="space-y-2">
            <div
              className="relative flex items-center h-9 rounded-lg border border-gray-300 bg-white focus-within:ring-2 focus-within:ring-[#1A4D4F]/20 focus-within:border-[#1A4D4F]"
              dir="ltr"
            >
              <div className="relative h-full shrink-0">
                <button
                  type="button"
                  onClick={() => setPhoneDialMenuOpen((p) => !p)}
                  title="تغيير بادئة الدولة"
                  className="flex items-center gap-1.5 h-full px-2.5 bg-gray-50 hover:bg-gray-100 border-r border-gray-200 rounded-l-lg transition-colors cursor-pointer"
                >
                  {flagUrl && (
                    <img
                      src={flagUrl}
                      alt={selectedPrefixEntry.country}
                      className="w-5 h-3.5 object-cover rounded-[2px] border border-gray-200 shrink-0"
                    />
                  )}
                  <span className="text-xs font-bold text-gray-800 tabular-nums">{phoneDialCode}</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-gray-400 transition-transform ${
                      phoneDialMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {phoneDialMenuOpen && (
                  <div
                    dir="rtl"
                    className="absolute left-0 top-full mt-1.5 w-56 max-h-60 overflow-y-auto bg-white border border-gray-200 rounded-xl shadow-2xl py-1 z-50"
                  >
                    {activePhonePrefixes.map((p) => {
                      const optFlag = getCountryFlagUrl(p.country);
                      const isActive = p.dial === phoneDialCode;
                      return (
                        <button
                          key={p.dial}
                          type="button"
                          onClick={() => {
                            setPhoneDialCode(p.dial);
                            setPhoneDialMenuOpen(false);
                          }}
                          className={`w-full px-3 py-2 flex items-center justify-between gap-2 text-xs hover:bg-teal-50/70 transition-colors cursor-pointer ${
                            isActive ? 'bg-teal-50 text-[#1A4D4F] font-bold' : 'text-gray-700'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            {optFlag && (
                              <img
                                src={optFlag}
                                alt={p.country}
                                className="w-5 h-3.5 object-cover rounded-[2px] border border-gray-200 shrink-0"
                              />
                            )}
                            <span className="truncate">{p.label.split(' ')[0]}</span>
                          </span>
                          <span className="text-[11px] font-bold text-gray-500 tabular-nums shrink-0" dir="ltr">
                            {p.dial}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              <input
                type="tel"
                inputMode="numeric"
                dir="ltr"
                value={editingField?.value ?? ''}
                onChange={(e) => {
                  const cleaned = e.target.value.replace(/[^\d\s-]/g, '');
                  setEditingField((prev) => (prev ? { ...prev, value: cleaned } : prev));
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    savePhoneWithPrefix();
                  }
                }}
                placeholder="7XXXXXXXX"
                autoFocus
                style={{ border: 'none', boxShadow: 'none', outline: 'none' }}
                className="flex-1 min-w-0 h-full px-2.5 text-xs font-semibold tabular-nums bg-transparent text-gray-900 rounded-r-lg"
              />
            </div>
            <div className="flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={savePhoneWithPrefix}
                className="px-3 py-1 bg-[#1A4D4F] text-white rounded-lg hover:bg-[#164044] text-xs font-semibold transition-colors cursor-pointer"
              >
                حفظ
              </button>
              <button
                type="button"
                onClick={() => {
                  setPhoneDialMenuOpen(false);
                  setEditingField(null);
                }}
                className="px-3 py-1 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 text-xs font-semibold transition-colors cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </div>
        );
      })()
    ) :
    // ---------------------------------------------------------
    // 0. تعديل الجنس (Gender)
    // ---------------------------------------------------------
    (key === 'gender' || key === 'Gender' || key === 'sex' || key === 'Sex') ? (
      <div className="flex items-center gap-2">
        <div className="relative w-full" dir="rtl">
          <select
            style={{
              backgroundImage: 'none',
              WebkitAppearance: 'none',
              MozAppearance: 'none',
              appearance: 'none',
            }}
            className="w-full px-3 py-2 pr-3 pl-9 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/25 focus:border-[#1A4D4F] text-right bg-white"
            dir="rtl"
            value={editingField?.value ?? ''}
            onChange={(e) =>
              setEditingField((prev) =>
                prev ? { ...prev, value: e.target.value } : prev
              )
            }
          >
            <option value="">اختر الجنس</option>
            <option value="female">أنثى</option>
            <option value="male">ذكر</option>
          </select>
          <div className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-gray-400">
            <svg className="fill-current h-4 w-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">
              <path d="M9.293 12.95l.707.707L15.657 8l-1.414-1.414L10 10.828 5.757 6.586 4.343 8z"/>
            </svg>
          </div>
        </div>
        <button
          type="button"
          className="px-3 py-1 rounded-md bg-green-600 text-white text-xs hover:bg-green-700 flex-shrink-0"
          onClick={saveEditingField}
        >
          حفظ
        </button>
        <button
          type="button"
          className="px-2 py-1 rounded-md bg-gray-200 text-gray-800 text-xs hover:bg-gray-300 flex-shrink-0"
          onClick={cancelEditingField}
        >
          إلغاء
        </button>
      </div>
    ) :
    // ---------------------------------------------------------
    // 1. الحالة الأولى: تعديل المهنة (Job Title / Profession)
    // ---------------------------------------------------------
    (key === 'job_title' || key === 'profession' || key === 'job' || key === 'Job') ? (
      <div className="flex items-center gap-2">
        <div className="relative w-full">
          <select
            style={{ 
              backgroundImage: 'none', 
              WebkitAppearance: 'none', 
              MozAppearance: 'none', 
              appearance: 'none' 
            }}
            className="w-full px-3 py-2 pl-8 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/25 focus:border-[#1A4D4F] text-right bg-white"
            value={editingField?.value ?? ''}
            onChange={(e) =>
              setEditingField((prev) =>
                prev ? { ...prev, value: e.target.value } : prev
              )
            }
          >
            <option value="">اختر المهنة</option>
            {filteredProfessionsByGender.map((prof) => (
              <option key={prof.id} value={prof.name}>
                {prof.name}
              </option>
            ))}
          </select>
          <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center px-2 text-gray-700">
            <svg className="fill-current h-4 w-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">
              <path d="M9.293 12.95l.707.707L15.657 8l-1.414-1.414L10 10.828 5.757 6.586 4.343 8z"/>
            </svg>
          </div>
        </div>
        <button
          type="button"
          className="px-3 py-1 rounded-md bg-green-600 text-white text-xs hover:bg-green-700 flex-shrink-0"
          onClick={saveEditingField}
        >
          حفظ
        </button>
        <button
          type="button"
          className="px-2 py-1 rounded-md bg-gray-200 text-gray-800 text-xs hover:bg-gray-300 flex-shrink-0"
          onClick={cancelEditingField}
        >
          إلغاء
        </button>
      </div>
    ) :
    // ---------------------------------------------------------
    // 2. الحالة الثانية: تعديل الديانة (Religion)
    // ---------------------------------------------------------
    (key === 'religion' || key === 'Religion') ? (
      <div className="flex items-center gap-2">
        <div className="relative w-full">
          <select
            style={{ 
              backgroundImage: 'none', 
              WebkitAppearance: 'none', 
              MozAppearance: 'none', 
              appearance: 'none' 
            }}
            className="w-full px-3 py-2 pl-8 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/25 focus:border-[#1A4D4F] text-right bg-white"
            value={editingField?.value ?? ''}
            onChange={(e) =>
              setEditingField((prev) =>
                prev ? { ...prev, value: e.target.value } : prev
              )
            }
          >
            <option value="">اختر الديانة</option>
            {religionOptions.map((religion) => (
              <option key={religion} value={religion}>
                {religion}
              </option>
            ))}
          </select>
          <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center px-2 text-gray-700">
            <svg className="fill-current h-4 w-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">
              <path d="M9.293 12.95l.707.707L15.657 8l-1.414-1.414L10 10.828 5.757 6.586 4.343 8z"/>
            </svg>
          </div>
        </div>
        <button
          type="button"
          className="px-3 py-1 rounded-md bg-green-600 text-white text-xs hover:bg-green-700 flex-shrink-0"
          onClick={saveEditingField}
        >
          حفظ
        </button>
        <button
          type="button"
          className="px-2 py-1 rounded-md bg-gray-200 text-gray-800 text-xs hover:bg-gray-300 flex-shrink-0"
          onClick={cancelEditingField}
        >
          إلغاء
        </button>
      </div>
    ) :
    // ---------------------------------------------------------
    // 3. الحالة الثالثة: الحالة الاجتماعية (Marital Status) ✨
    // ---------------------------------------------------------
    (key === 'marital_status' || key === 'MaritalStatus' || key === 'maritalStatus' || key === 'maritalstatus') ? (
      <div className="flex items-center gap-2">
        <div className="relative w-full">
          <select
            style={{ 
              backgroundImage: 'none', 
              WebkitAppearance: 'none', 
              MozAppearance: 'none', 
              appearance: 'none' 
            }}
            className="w-full px-3 py-2 pl-8 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/25 focus:border-[#1A4D4F] text-right bg-white"
            value={editingField?.value ?? ''}
            onChange={(e) =>
              setEditingField((prev) =>
                prev ? { ...prev, value: e.target.value } : prev
              )
            }
          >
            <option value="">اختر الحالة الاجتماعية</option>
            {maritalStatusOptions.map((status) => (
              <option key={status} value={status}>
                {formatMaritalStatusLabel(status, isMaleMode)}
              </option>
            ))}
          </select>
          <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center px-2 text-gray-700">
            <svg className="fill-current h-4 w-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">
              <path d="M9.293 12.95l.707.707L15.657 8l-1.414-1.414L10 10.828 5.757 6.586 4.343 8z"/>
            </svg>
          </div>
        </div>
        <button
          type="button"
          className="px-3 py-1 rounded-md bg-green-600 text-white text-xs hover:bg-green-700 flex-shrink-0"
          onClick={saveEditingField}
        >
          حفظ
        </button>
        <button
          type="button"
          className="px-2 py-1 rounded-md bg-gray-200 text-gray-800 text-xs hover:bg-gray-300 flex-shrink-0"
          onClick={cancelEditingField}
        >
          إلغاء
        </button>
      </div>
    ) :
    // ---------------------------------------------------------
    // 3.4. الحالة الرابعة: تعديل مستوى التعليم (Education Level) ✨
    // ---------------------------------------------------------
    (key === 'educationLevel' || key === 'education_level' || key === 'EducationLevel' || key === 'education' || key === 'Education') ? (
      <div className="flex items-center gap-2">
        <div className="relative w-full">
          <select
            style={{ 
              backgroundImage: 'none', 
              WebkitAppearance: 'none', 
              MozAppearance: 'none', 
              appearance: 'none' 
            }}
            className="w-full px-3 py-2 pl-8 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/25 focus:border-[#1A4D4F] text-right bg-white"
            value={editingField?.value ?? ''}
            onChange={(e) =>
              setEditingField((prev) =>
                prev ? { ...prev, value: e.target.value } : prev
              )
            }
          >
            <option value="">اختر مستوى التعليم</option>
            {educationOptions.map((edu) => (
              <option key={edu} value={edu}>
                {edu}
              </option>
            ))}
          </select>
          <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center px-2 text-gray-700">
            <svg className="fill-current h-4 w-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">
              <path d="M9.293 12.95l.707.707L15.657 8l-1.414-1.414L10 10.828 5.757 6.586 4.343 8z"/>
            </svg>
          </div>
        </div>
        <button
          type="button"
          className="px-3 py-1 rounded-md bg-green-600 text-white text-xs hover:bg-green-700 flex-shrink-0"
          onClick={saveEditingField}
        >
          حفظ
        </button>
        <button
          type="button"
          className="px-2 py-1 rounded-md bg-gray-200 text-gray-800 text-xs hover:bg-gray-300 flex-shrink-0"
          onClick={cancelEditingField}
        >
          إلغاء
        </button>
      </div>
    ) :
    // ---------------------------------------------------------
    // 3.5. الحالة الخاصة: تعديل مستوى الخبرة (Experience Field)
    // ---------------------------------------------------------
    (key === 'experienceField' || key === 'experience_field' || key === 'ExperienceField' || key === 'experience' || key === 'Experience') ? (
      <div className="flex items-center gap-2">
        <div className="relative w-full">
          <select
            style={{ 
              backgroundImage: 'none', 
              WebkitAppearance: 'none', 
              MozAppearance: 'none', 
              appearance: 'none' 
            }}
            className="w-full px-3 py-2 pl-8 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/25 focus:border-[#1A4D4F] text-right bg-white"
            value={editingField?.value ?? ''}
            onChange={(e) => {
              setEditingField((prev) =>
                prev ? { ...prev, value: e.target.value } : prev
              );
            }}
          >
            <option value="">اختر مستوى الخبرة</option>
            {experienceOptions.map((exp) => (
              <option key={exp} value={exp}>
                {exp}
              </option>
            ))}
          </select>
          <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center px-2 text-gray-700">
            <svg className="fill-current h-4 w-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">
              <path d="M9.293 12.95l.707.707L15.657 8l-1.414-1.414L10 10.828 5.757 6.586 4.343 8z"/>
            </svg>
          </div>
        </div>
        <button
          type="button"
          className="px-3 py-1 rounded-md bg-green-600 text-white text-xs hover:bg-green-700 flex-shrink-0"
          onClick={() => {
            if (editingField?.value) {
              handleExperienceChange(editingField.value);
            }
          }}
        >
          حفظ
        </button>
        <button
          type="button"
          className="px-2 py-1 rounded-md bg-gray-200 text-gray-800 text-xs hover:bg-gray-300 flex-shrink-0"
          onClick={cancelEditingField}
        >
          إلغاء
        </button>
      </div>
    ) :
    // ---------------------------------------------------------
    // 3.6. الحالة الخاصة: سنوات الخبرة (Read-only)
    // ---------------------------------------------------------
    (key === 'experienceYears' || key === 'experience_years' || key === 'ExperienceYears' || key === 'years_of_experience') ? (
      <div className="flex items-center gap-2">
        <input
          type="text"
          className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-gray-100 text-right cursor-not-allowed"
          value={editingField?.value ?? ''}
          readOnly
          placeholder="يتم التعبئة تلقائياً"
        />
        <button
          type="button"
          className="px-2 py-1 rounded-md bg-gray-200 text-gray-800 text-xs hover:bg-gray-300 flex-shrink-0"
          onClick={cancelEditingField}
        >
          إلغاء
        </button>
      </div>
    ) :
    // ---------------------------------------------------------
    // 4. الحالة الرابعة: تعديل المهارات أو اللغات
    // ---------------------------------------------------------
    (key.startsWith('skill_') || key.startsWith('lang_')) ? (
      <div className="flex items-center gap-2">
        <div className="relative w-full">
          <select
            style={{ 
              backgroundImage: 'none', 
              WebkitAppearance: 'none', 
              MozAppearance: 'none', 
              appearance: 'none' 
            }}
            className="w-full px-3 py-2 pl-8 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/25 focus:border-[#1A4D4F] text-right bg-white"
            value={editingField?.value ?? ''}
            onChange={(e) =>
              setEditingField((prev) =>
                prev ? { ...prev, value: e.target.value } : prev
              )
            }
          >
            <option value="">اختر المستوى</option>
            {skillLevels.map((level) => (
              <option key={level} value={level}>
                {level}
              </option>
            ))}
          </select>
          <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center px-2 text-gray-700">
            <svg className="fill-current h-4 w-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">
              <path d="M9.293 12.95l.707.707L15.657 8l-1.414-1.414L10 10.828 5.757 6.586 4.343 8z"/>
            </svg>
          </div>
        </div>
        <button
          type="button"
          className="px-3 py-1 rounded-md bg-green-600 text-white text-xs hover:bg-green-700 flex-shrink-0"
          onClick={saveEditingField}
        >
          حفظ
        </button>
        <button
          type="button"
          className="px-2 py-1 rounded-md bg-gray-200 text-gray-800 text-xs hover:bg-gray-300 flex-shrink-0"
          onClick={cancelEditingField}
        >
          إلغاء
        </button>
      </div>
    ) :
    // ---------------------------------------------------------
    // 5.5. الحالة الخاصة: الحقول التي تحتوي على "Date" في الاسم
    // ---------------------------------------------------------
    (key.toLowerCase().includes('date') || key.toLowerCase().includes('birth') || key.toLowerCase().includes('start') || key.toLowerCase().includes('end') || key.toLowerCase().includes('expiration') || key.toLowerCase().includes('expiry')) ? (
      <div className="flex items-center gap-2">
        <input
          type="date"
          className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/25 focus:border-[#1A4D4F] text-right"
          value={editingField?.value ?? ''}
          onChange={(e) =>
            setEditingField((prev) =>
              prev ? { ...prev, value: e.target.value } : prev
            )
          }
        />
        <button
          type="button"
          className="px-3 py-1 rounded-md bg-green-600 text-white text-xs hover:bg-green-700 flex-shrink-0"
          onClick={saveEditingField}
        >
          حفظ
        </button>
        <button
          type="button"
          className="px-2 py-1 rounded-md bg-gray-200 text-gray-800 text-xs hover:bg-gray-300 flex-shrink-0"
          onClick={cancelEditingField}
        >
          إلغاء
        </button>
      </div>
    ) :
    // ---------------------------------------------------------
    // 5.6. الحالة الخاصة: حقل جواز السفر (أرقام وحروف فقط)
    // ---------------------------------------------------------
    (key === 'passport_number' || key === 'passport' || key === 'PassportNumber' || key === 'Passportnumber' || key === 'passportNumber' || key === 'passportnumber') ? (
      <div className="flex items-center gap-2">
        <input
          type="text"
          className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/25 focus:border-[#1A4D4F] text-right"
          value={editingField?.value ?? ''}
          onChange={(e) => {
            // السماح بأرقام وحروف فقط (لا رموز خاصة)
            const filteredValue = e.target.value.replace(/[^a-zA-Z0-9]/g, '');
            setEditingField((prev) =>
              prev ? { ...prev, value: filteredValue } : prev
            );
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              saveEditingField();
            }
          }}
          placeholder="أرقام وحروف فقط"
        />
        <button
          type="button"
          className="px-3 py-1 rounded-md bg-green-600 text-white text-xs hover:bg-green-700 flex-shrink-0"
          onClick={saveEditingField}
        >
          حفظ
        </button>
        <button
          type="button"
          className="px-2 py-1 rounded-md bg-gray-200 text-gray-800 text-xs hover:bg-gray-300 flex-shrink-0"
          onClick={cancelEditingField}
        >
          إلغاء
        </button>
      </div>
    ) :
    // ---------------------------------------------------------
    // 5.7. الحالة الخاصة: حقل الراتب (أرقام فقط، حد أقصى 5 خانات)
    // ---------------------------------------------------------
    (key === 'salary' || key === 'Salary') ? (
      <div className="flex items-center gap-2">
        <input
          type="text"
          className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/25 focus:border-[#1A4D4F] text-right"
          value={editingField?.value ?? ''}
          onChange={(e) => {
            // السماح بأرقام فقط
            let filteredValue = e.target.value.replace(/[^0-9]/g, '');
            // حد أقصى 5 خانات
            if (filteredValue.length > 5) {
              filteredValue = filteredValue.slice(0, 5);
            }
            setEditingField((prev) =>
              prev ? { ...prev, value: filteredValue } : prev
            );
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              saveEditingField();
            }
          }}
          placeholder="أرقام فقط (حد أقصى 5)"
          maxLength={5}
        />
        <button
          type="button"
          className="px-3 py-1 rounded-md bg-green-600 text-white text-xs hover:bg-green-700 flex-shrink-0"
          onClick={saveEditingField}
        >
          حفظ
        </button>
        <button
          type="button"
          className="px-2 py-1 rounded-md bg-gray-200 text-gray-800 text-xs hover:bg-gray-300 flex-shrink-0"
          onClick={cancelEditingField}
        >
          إلغاء
        </button>
      </div>
    ) :
    // ---------------------------------------------------------
    // 5.8. الحالة الخاصة: حقول المهارات المباشرة (CookingLevel, WashingLevel, إلخ)
    // ---------------------------------------------------------
    (key === 'CookingLevel' || key === 'cookingLevel' || key === 'cooking_level' ||
     key === 'WashingLevel' || key === 'washingLevel' || key === 'washing_level' ||
     key === 'IroningLevel' || key === 'ironingLevel' || key === 'ironing_level' ||
     key === 'CleaningLevel' || key === 'cleaningLevel' || key === 'cleaning_level' ||
     key === 'SewingLevel' || key === 'sewingLevel' || key === 'sewing_level' ||
     key === 'ChildcareLevel' || key === 'childcareLevel' || key === 'childcare_level' ||
     key === 'ElderlycareLevel' || key === 'elderlycareLevel' || key === 'elderlycare_level' ||
     key === 'BabySitterLevel' || key === 'babySitterLevel' || key === 'baby_sitter_level') ? (
      <div className="flex items-center gap-2">
        <div className="relative w-full">
          <select
            style={{ 
              backgroundImage: 'none', 
              WebkitAppearance: 'none', 
              MozAppearance: 'none', 
              appearance: 'none' 
            }}
            className="w-full px-3 py-2 pl-8 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/25 focus:border-[#1A4D4F] text-right bg-white"
            value={editingField?.value ?? ''}
            onChange={(e) =>
              setEditingField((prev) =>
                prev ? { ...prev, value: e.target.value } : prev
              )
            }
          >
            <option value="">اختر المستوى</option>
            {skillLevels.map((level) => (
              <option key={level} value={level}>
                {level}
              </option>
            ))}
          </select>
          <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center px-2 text-gray-700">
            <svg className="fill-current h-4 w-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">
              <path d="M9.293 12.95l.707.707L15.657 8l-1.414-1.414L10 10.828 5.757 6.586 4.343 8z"/>
            </svg>
          </div>
        </div>
        <button
          type="button"
          className="px-3 py-1 rounded-md bg-green-600 text-white text-xs hover:bg-green-700 flex-shrink-0"
          onClick={saveEditingField}
        >
          حفظ
        </button>
        <button
          type="button"
          className="px-2 py-1 rounded-md bg-gray-200 text-gray-800 text-xs hover:bg-gray-300 flex-shrink-0"
          onClick={cancelEditingField}
        >
          إلغاء
        </button>
      </div>
    ) :
    // ---------------------------------------------------------
    // 5.9. الحالة الخاصة: حقول اللغات (ArabicLevel, EnglishLevel)
    // ---------------------------------------------------------
    (key === 'arabicLevel' || key === 'arabic_level' || key === 'ArabicLevel' || 
     key === 'ArabicLanguageLeveL' || key === 'arabicLanguageLevel' ||
     key === 'englishLevel' || key === 'english_level' || key === 'EnglishLevel' || 
     key === 'EnglishLanguageLevel' || key === 'englishLanguageLevel') ? (
      <div className="flex items-center gap-2">
        <div className="relative w-full">
          <select
            style={{ 
              backgroundImage: 'none', 
              WebkitAppearance: 'none', 
              MozAppearance: 'none', 
              appearance: 'none' 
            }}
            className="w-full px-3 py-2 pl-8 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/25 focus:border-[#1A4D4F] text-right bg-white"
            value={editingField?.value ?? ''}
            onChange={(e) =>
              setEditingField((prev) =>
                prev ? { ...prev, value: e.target.value } : prev
              )
            }
          >
            <option value="">اختر المستوى</option>
            {skillLevels.map((level) => (
              <option key={level} value={level}>
                {level}
              </option>
            ))}
          </select>
          <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center px-2 text-gray-700">
            <svg className="fill-current h-4 w-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">
              <path d="M9.293 12.95l.707.707L15.657 8l-1.414-1.414L10 10.828 5.757 6.586 4.343 8z"/>
            </svg>
          </div>
        </div>
        <button
          type="button"
          className="px-3 py-1 rounded-md bg-green-600 text-white text-xs hover:bg-green-700 flex-shrink-0"
          onClick={saveEditingField}
        >
          حفظ
        </button>
        <button
          type="button"
          className="px-2 py-1 rounded-md bg-gray-200 text-gray-800 text-xs hover:bg-gray-300 flex-shrink-0"
          onClick={cancelEditingField}
        >
          إلغاء
        </button>
      </div>
    ) :
    // ---------------------------------------------------------
    // 5. الحالة الخامسة: باقي الحقول (مربع نص عادي)
    // ---------------------------------------------------------
    (
      <div className="flex items-center gap-2">
        <input
          type="text"
          className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#1A4D4F]/25 focus:border-[#1A4D4F] text-right"
          dir={(key === 'mobile' || key === 'phone' || key === 'Mobile' || key === 'Phone') ? 'ltr' : 'rtl'}
          value={editingField?.value ?? ''}
          onChange={(e) =>
            setEditingField((prev) =>
              prev ? { ...prev, value: e.target.value } : prev
            )
          }
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              saveEditingField();
            }
          }}
        />
        <button
          type="button"
          className="px-3 py-1 rounded-md bg-green-600 text-white text-xs hover:bg-green-700 flex-shrink-0"
          onClick={saveEditingField}
        >
          حفظ
        </button>
        <button
          type="button"
          className="px-2 py-1 rounded-md bg-gray-200 text-gray-800 text-xs hover:bg-gray-300 flex-shrink-0"
          onClick={cancelEditingField}
        >
          إلغاء
        </button>
      </div>
    )
  ) : (
    // ---------------------------------------------------------
    // وضع العرض (Display Mode)
    // ---------------------------------------------------------
    (() => {
      // التحقق من القيم المستخرجة للحقول التي يجب أن تكون قوائم اختيار
      let isValidValue = true;
      let shouldHideValue = false;
      
      // التحقق من religion
      if ((key === 'religion' || key === 'Religion') && displayValue) {
        isValidValue = isValueInOptions(String(displayValue), religionOptions);
        if (!isValidValue) {
          shouldHideValue = true;
        }
      }
      
      // التحقق من maritalStatus
      if ((key === 'maritalStatus' || key === 'marital_status' || key === 'MaritalStatus' || key === 'maritalstatus') && displayValue) {
        isValidValue = isValueInOptions(String(displayValue), maritalStatusOptions);
        if (!isValidValue) {
          shouldHideValue = true;
        }
      }
      
      // التحقق من educationLevel
      if ((key === 'educationLevel' || key === 'education_level' || key === 'EducationLevel' || key === 'education' || key === 'Education') && displayValue) {
        isValidValue = isValueInOptions(String(displayValue), educationOptions);
        if (!isValidValue) {
          shouldHideValue = true;
        }
      }
      
      // التحقق من skills (skill_*)
      if (key.startsWith('skill_') && displayValue) {
        isValidValue = isValueInOptions(String(displayValue), skillLevels);
        if (!isValidValue) {
          shouldHideValue = true;
        }
      }
      
      // التحقق من languages (lang_*)
      if (key.startsWith('lang_') && displayValue) {
        isValidValue = isValueInOptions(String(displayValue), skillLevels);
        if (!isValidValue) {
          shouldHideValue = true;
        }
      }
      
      // إذا كانت القيمة غير صحيحة، استبدل displayValue بقيمة فارغة للعرض
      let finalDisplayValue = shouldHideValue ? '' : displayValue;
      if (
        (key === 'maritalStatus' ||
          key === 'marital_status' ||
          key === 'MaritalStatus' ||
          key === 'maritalstatus') &&
        finalDisplayValue
      ) {
        finalDisplayValue = formatMaritalStatusLabel(String(finalDisplayValue), isMaleMode);
      }
      if (key === 'gender' || key === 'Gender' || key === 'sex' || key === 'Sex') {
        const g = String(finalDisplayValue || '').trim().toLowerCase();
        if (g === 'male' || g === 'm' || g === 'ذكر') finalDisplayValue = 'ذكر';
        else if (g === 'female' || g === 'f' || g === 'أنثى' || g === 'انثى') finalDisplayValue = 'أنثى';
      }
      
      // التحقق من الطول والوزن وإظهار التحذيرات
      const isHeightField = (key === 'height' || key === 'Height');
      const isWeightField = (key === 'weight' || key === 'Weight');
      
      let heightWarning: { show: boolean; isFeet?: boolean; convertedValue?: number } = { show: false };
      let weightWarning: { show: boolean; isPounds?: boolean; convertedValue?: number } = { show: false };
      
      if (isHeightField && finalDisplayValue) {
        const unit = detectHeightUnit(String(finalDisplayValue));
        const heightValidation = validateHeight(String(finalDisplayValue));
        
        // إظهار التحذير إذا كانت القيمة بالقدم أو خارج النطاق
        if (unit === 'feet' || !heightValidation.isValid) {
          const convertedCm = unit === 'feet' ? convertFeetToCm(String(finalDisplayValue)) : undefined;
          heightWarning = {
            show: true,
            isFeet: unit === 'feet',
            convertedValue: convertedCm
          };
        }
      }
      
      if (isWeightField && finalDisplayValue) {
        const unit = detectWeightUnit(String(finalDisplayValue));
        const weightValidation = validateWeight(String(finalDisplayValue));
        
        // إظهار التحذير إذا كانت القيمة بالرطل أو خارج النطاق
        if (unit === 'pounds' || !weightValidation.isValid) {
          const convertedKg = unit === 'pounds' ? convertPoundsToKg(String(finalDisplayValue)) : undefined;
          weightWarning = {
            show: true,
            isPounds: unit === 'pounds',
            convertedValue: convertedKg
          };
        }
      }
      
      const handleHeightConversion = () => {
        if (heightWarning.convertedValue && processingResult) {
          const updatedData = { ...processingResult.geminiData.jsonResponse };
          updatedData.height = String(heightWarning.convertedValue);
          updatedData.Height = String(heightWarning.convertedValue);
          setProcessingResult({
            ...processingResult,
            geminiData: { jsonResponse: updatedData }
          });
        }
      };
      
      const handleWeightConversion = () => {
        if (weightWarning.convertedValue && processingResult) {
          const updatedData = { ...processingResult.geminiData.jsonResponse };
          updatedData.weight = String(weightWarning.convertedValue);
          updatedData.Weight = String(weightWarning.convertedValue);
          setProcessingResult({
            ...processingResult,
            geminiData: { jsonResponse: updatedData }
          });
        }
      };
      
      return (
        <div className="flex flex-col gap-2">
          {/* التحذيرات */}
          {heightWarning.show && (
            <div className="bg-red-50 border border-red-200 rounded-lg p-2 text-right">
              <div className="flex items-center justify-between gap-2">
                <div className="flex-1">
                  {heightWarning.isFeet ? (
                    <p className="text-xs text-red-700">
                      ⚠️ القيمة مكتوبة بالقدم. القيمة المحولة: {heightWarning.convertedValue} سم
                    </p>
                  ) : (
                    <p className="text-xs text-red-700">
                      ⚠️ يرجى التحقق من قيمة الطول - قد تكون غير صحيحة
                    </p>
                  )}
                </div>
                {heightWarning.isFeet && heightWarning.convertedValue && (
                  <button
                    type="button"
                    onClick={handleHeightConversion}
                    className="px-2 py-1 text-xs bg-red-600 text-white rounded hover:bg-red-700 transition-colors flex-shrink-0"
                  >
                    تحويل للسم
                  </button>
                )}
              </div>
            </div>
          )}
          
          {weightWarning.show && (
            <div className="bg-red-50 border border-red-200 rounded-lg p-2 text-right">
              <div className="flex items-center justify-between gap-2">
                <div className="flex-1">
                  {weightWarning.isPounds ? (
                    <p className="text-xs text-red-700">
                      ⚠️ القيمة مكتوبة بالرطل. القيمة المحولة: {weightWarning.convertedValue} كجم
                    </p>
                  ) : (
                    <p className="text-xs text-red-700">
                      ⚠️ يرجى التحقق من قيمة الوزن - قد تكون غير صحيحة
                    </p>
                  )}
                </div>
                {weightWarning.isPounds && weightWarning.convertedValue && (
                  <button
                    type="button"
                    onClick={handleWeightConversion}
                    className="px-2 py-1 text-xs bg-red-600 text-white rounded hover:bg-red-700 transition-colors flex-shrink-0"
                  >
                    تحويل للكجم
                  </button>
                )}
              </div>
            </div>
          )}
          
          {/* عرض القيمة */}
          {key === 'office_name' || key === 'OfficeName' || key === 'company_name' || key === 'CompanyName' ||
           displayKey === 'office_name' || displayKey === 'OfficeName' || displayKey === 'company_name' || displayKey === 'CompanyName' ||
           key.toLowerCase().includes('office') || key.toLowerCase().includes('company') ||
           displayKey?.toLowerCase().includes('office') || displayKey?.toLowerCase().includes('company') ? (
            <div className="flex items-center justify-between gap-2">
              <span className={(!finalDisplayValue || finalDisplayValue === 'null' || finalDisplayValue === 'undefined' || String(finalDisplayValue).trim() === '') ? 'text-gray-400 italic text-sm' : ''}>
                {(!finalDisplayValue || finalDisplayValue === 'null' || finalDisplayValue === 'undefined' || String(finalDisplayValue).trim() === '') ? '(غير محدد)' : renderValue(finalDisplayValue, key)}
              </span>
              <button
                type="button"
                className="text-[#1A4D4F] hover:text-[#143c3e] flex items-center gap-1.5 text-xs font-medium transition-all duration-200 hover:scale-110"
                onClick={() => startEditingField(key, displayValue)}
                title={(!finalDisplayValue || finalDisplayValue === 'null' || finalDisplayValue === 'undefined' || String(finalDisplayValue).trim() === '') ? 'إضافة بيانات' : 'تعديل الحقل'}
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 20 20"
                  fill="currentColor"
                  className="w-5 h-5"
                >
                  <path d="M13.586 3.586a2 2 0 112.828 2.828l-.793.793-2.828-2.828.793-.793zM11.379 5.793L3 14.172V17h2.828l8.38-8.379-2.83-2.828z" />
                </svg>
                <span className="hidden sm:inline">{(!finalDisplayValue || finalDisplayValue === 'null' || finalDisplayValue === 'undefined' || String(finalDisplayValue).trim() === '') ? 'إضافة' : 'تعديل'}</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <span
                dir={(key === 'mobile' || key === 'phone' || key === 'Mobile' || key === 'Phone') ? 'ltr' : 'rtl'}
                className={`inline-flex items-center gap-1.5 ${(!finalDisplayValue || finalDisplayValue === 'null' || finalDisplayValue === 'undefined' || String(finalDisplayValue).trim() === '') ? 'text-gray-400 italic text-sm' : ''}`}
              >
                {(() => {
                  const isPhoneKey = key === 'mobile' || key === 'phone' || key === 'Mobile' || key === 'Phone';
                  const emptyVal = !finalDisplayValue || finalDisplayValue === 'null' || finalDisplayValue === 'undefined' || String(finalDisplayValue).trim() === '';
                  if (emptyVal) {
                    if (key === '__nationality__') {
                    const natFlag = getCountryFlagUrl(String(finalDisplayValue));
                    return (
                      <>
                        {natFlag && (
                          <img src={natFlag} alt={String(finalDisplayValue)} className="w-5 h-3.5 object-cover rounded-[2px] border border-gray-200 shrink-0" />
                        )}
                        <span>{renderValue(finalDisplayValue, key)}</span>
                      </>
                    );
                  }
                  if (isPhoneKey) {
                      const natDial = findDialEntryByNationality(selectedNationality);
                      const natFlag = natDial ? getCountryFlagUrl(natDial.country) : null;
                      return (
                        <span className="inline-flex items-center gap-1.5 text-gray-400 not-italic text-xs" dir="ltr">
                          {natFlag && (
                            <img src={natFlag} alt={natDial?.country} className="w-4 h-3 object-cover rounded-[2px] border border-gray-200" />
                          )}
                          <span>{natDial ? `${natDial.dial} ...` : '(غير محدد)'}</span>
                        </span>
                      );
                    }
                    return '(غير محدد)';
                  }
                  if (key === '__nationality__') {
                    const natFlag = getCountryFlagUrl(String(finalDisplayValue));
                    return (
                      <>
                        {natFlag && (
                          <img src={natFlag} alt={String(finalDisplayValue)} className="w-5 h-3.5 object-cover rounded-[2px] border border-gray-200 shrink-0" />
                        )}
                        <span>{renderValue(finalDisplayValue, key)}</span>
                      </>
                    );
                  }
                  if (isPhoneKey) {
                    const matched = findDialEntryByPhone(String(finalDisplayValue)) || findDialEntryByNationality(selectedNationality);
                    const flagUrl = matched ? getCountryFlagUrl(matched.country) : null;
                    return (
                      <>
                        {flagUrl && (
                          <img src={flagUrl} alt={matched?.country} className="w-4 h-3 object-cover rounded-[2px] border border-gray-200 shrink-0" />
                        )}
                        <span className="tabular-nums">{renderValue(finalDisplayValue, key)}</span>
                      </>
                    );
                  }
                  return renderValue(finalDisplayValue, key);
                })()}
              </span>
              {/* إخفاء زر التعديل لـ experienceYears لأنه read-only */}
              {!(key === 'experienceYears' || key === 'experience_years' || key === 'ExperienceYears' || key === 'years_of_experience') && (
                <button
                  type="button"
                  className="text-[#1A4D4F] hover:text-[#143c3e] flex items-center gap-1.5 text-xs font-medium transition-all duration-200 hover:scale-110"
                  onClick={() => startEditingField(key, displayValue)}
                  title={(!finalDisplayValue || finalDisplayValue === 'null' || finalDisplayValue === 'undefined' || String(finalDisplayValue).trim() === '') ? 'إضافة بيانات' : 'تعديل الحقل'}
                >
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 20 20"
                    fill="currentColor"
                    className="w-5 h-5"
                  >
                    <path d="M13.586 3.586a2 2 0 112.828 2.828l-.793.793-2.828-2.828.793-.793zM11.379 5.793L3 14.172V17h2.828l8.38-8.379-2.83-2.828z" />
                  </svg>
                  <span className="hidden sm:inline">{(!finalDisplayValue || finalDisplayValue === 'null' || finalDisplayValue === 'undefined' || String(finalDisplayValue).trim() === '') ? 'إضافة' : 'تعديل'}</span>
                </button>
              )}
              {/* عرض نص read-only لـ experienceYears */}
              {(key === 'experienceYears' || key === 'experience_years' || key === 'ExperienceYears' || key === 'years_of_experience') && (
                <span className="text-xs text-gray-500 italic">(يتم التعبئة تلقائياً)</span>
              )}
            </div>
          )}
        </div>
      );
    })()
  )}
                                    </div>
                                  </div>
                                );
                                };

                                return (
                                  <div className="space-y-5">
                                    {fieldGroups.map((group) => (
                                      <div
                                        key={group.id}
                                        className="bg-white rounded-2xl border border-gray-200 shadow-xs p-5"
                                      >
                                        <h3 className="text-sm font-bold text-gray-900 mb-3.5 pb-2.5 border-b border-gray-100 text-right">
                                          {group.title}
                                        </h3>
                                        <div className={`grid ${group.colsClass} gap-3`}>
                                          {group.entries.map(renderFieldTile)}
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                );
                              })()
                  ) : (
                    <div className="bg-white rounded-2xl border border-gray-200 p-8 text-center text-gray-500 text-sm">
                      لم يتم استخراج أي بيانات
                    </div>
                  )}

                  {/* Official Rawaes CV Live Preview (exact same template as exported PDF/Print) */}
                  <div className="bg-white rounded-2xl border border-gray-200 shadow-xs p-5">
                    <div className="flex items-center justify-between mb-4 pb-2.5 border-b border-gray-100">
                      <div>
                        <h3 className="text-sm font-bold text-gray-900">
                          معاينة السيرة الذاتية الرسمية
                        </h3>
                        <p className="text-[11px] text-gray-500 mt-0.5">
                          نفس نموذج السيرة الذاتية الرسمي الذي يصدره النظام (تتحدّث المعاينة تلقائياً مع كل تعديل)
                        </p>
                      </div>
                    </div>
                    <div className="w-full overflow-x-auto bg-gray-100/80 rounded-xl p-4 border border-gray-200 flex justify-center">
                      {(() => {
                        const jr = displayJsonResponse || {};
                        const jrLowerMap = new Map<string, any>();
                        Object.entries(jr).forEach(([k, v]) => {
                          if (v !== undefined && v !== null && String(v).trim() !== '' && String(v) !== 'null' && String(v) !== 'undefined') {
                            const kl = k.toLowerCase().trim();
                            if (!jrLowerMap.has(kl)) jrLowerMap.set(kl, v);
                          }
                        });
                        const pick = (...keys: string[]) => {
                          for (const k of keys) {
                            const found = jrLowerMap.get(k.toLowerCase().trim());
                            if (found !== undefined) return found;
                          }
                          return '';
                        };

                        let skillsObj: Record<string, any> = {};
                        try {
                          const rawSkills = jr.skills;
                          if (rawSkills) {
                            skillsObj = typeof rawSkills === 'string' ? JSON.parse(rawSkills) : rawSkills;
                          }
                        } catch {}
                        let langsObj: Record<string, any> = {};
                        try {
                          const rawLangs = jr.languages_spoken;
                          if (rawLangs) {
                            langsObj = typeof rawLangs === 'string' ? JSON.parse(rawLangs) : rawLangs;
                          }
                        } catch {}

                        const previewWorker = {
                          id: 0,
                          Name: pick('full_name', 'name', 'Name', 'fullname', 'FullName'),
                          Nationalitycopy: selectedNationality || pick('nationality', 'Nationality', 'Nationalitycopy'),
                          office: {
                            office: pick('company_name', 'CompanyName', 'office_name', 'OfficeName'),
                            Country: selectedNationality || pick('nationality', 'Nationality'),
                          },
                          Religion: pick('religion', 'Religion'),
                          maritalstatus: pick('marital_status', 'maritalStatus', 'MaritalStatus', 'maritalstatus'),
                          dateofbirth: pick('date_of_birth', 'birthDate', 'BirthDate', 'dateofbirth', 'birth_date'),
                          children: pick('children', 'children_count', 'ChildrenCount', 'childrenCount'),
                          height: pick('height', 'Height'),
                          weight: pick('weight', 'Weight'),
                          Salary: pick('salary', 'Salary'),
                          profession: {
                            name: pick('job_title', 'JobTitle', 'profession', 'Profession', 'job', 'Job') || (isMaleMode ? 'عامل منزلي' : 'عاملة منزلية'),
                          },
                          Education: pick('educationLevel', 'EducationLevel', 'education_level', 'education', 'Education'),
                          Experience: pick('experience', 'Experience', 'experience_level'),
                          ExperienceYears: pick('experienceYears', 'experience_years', 'ExperienceYears', 'years_of_experience'),
                          Passportnumber: pick('passport_number', 'passportNumber', 'PassportNumber', 'Passportnumber', 'passport'),
                          PassportStart: pick('passport_issue_date', 'passportStartDate', 'PassportStartDate', 'passportStart', 'passport_start'),
                          PassportEnd: pick('passport_expiration', 'passportEndDate', 'PassportEndDate', 'passportEnd', 'passport_end', 'passport_expiry'),
                          ArabicLanguageLeveL: pick('ArabicLanguageLeveL', 'arabicLanguageLevel', 'arabicLevel', 'ArabicLevel', 'lang_arabic') || langsObj.arabic || langsObj.Arabic || '',
                          EnglishLanguageLevel: pick('EnglishLanguageLevel', 'englishLanguageLevel', 'englishLevel', 'EnglishLevel', 'lang_english') || langsObj.english || langsObj.English || '',
                          CookingLevel: pick('CookingLevel', 'cookingLevel', 'cooking_level', 'skill_cooking') || skillsObj.cooking || skillsObj.Cooking || '',
                          CleaningLevel: pick('CleaningLevel', 'cleaningLevel', 'cleaning_level', 'skill_cleaning') || skillsObj.cleaning || skillsObj.Cleaning || '',
                          WashingLevel: pick('WashingLevel', 'washingLevel', 'washing_level', 'skill_washing') || skillsObj.washing || skillsObj.Washing || '',
                          IroningLevel: pick('IroningLevel', 'ironingLevel', 'ironing_level', 'skill_ironing') || skillsObj.ironing || skillsObj.Ironing || '',
                          ChildcareLevel: pick('ChildcareLevel', 'childcareLevel', 'childcare_level', 'skill_childcare', 'skill_babysitting') || skillsObj.childcare || skillsObj.Childcare || '',
                          BabySitterLevel: pick('BabySitterLevel', 'babySitterLevel', 'baby_sitter_level') || skillsObj.babysitting || skillsObj.BabySitter || '',
                          ElderlycareLevel: pick('ElderlycareLevel', 'elderlycareLevel', 'elderlycare_level', 'skill_elderlycare', 'elderly_care') || skillsObj.elderlycare || skillsObj.elderly_care || '',
                          SewingLevel: pick('SewingLevel', 'sewingLevel', 'sewing_level', 'skill_sewing') || skillsObj.sewing || skillsObj.Sewing || '',
                          Picture: uploadedImageUrls[0] || selectedProfileImage || '',
                          FullPicture: uploadedImageUrls[1] || selectedFullImage || '',
                        };

                        const renderPreviewStars = (rawLevel?: any) => {
                          const raw = String(rawLevel || '').trim();
                          const l = raw.toLowerCase();
                          if (!raw || l === 'غير محدد') return <span className="text-gray-400 text-[11px]">—</span>;
                          if (l.includes('لا تجيد') || l.includes('لا يجيد') || l === 'non' || l.startsWith('non ') || l.startsWith('non-') || l === 'none') {
                            return <span className="text-red-600 font-bold text-[11px]">{isMaleMode ? 'لا يجيد' : 'لا تجيد'}</span>;
                          }
                          let filled = 3;
                          if (l.includes('ممتاز') || l.includes('excellent') || l.includes('expert') || l.includes('fluent')) filled = 5;
                          else if (l.includes('جيد جداً') || l.includes('جيد جدا') || l.includes('very good')) filled = 4;
                          else if (l.includes('مقبول') || l.includes('مبتدئ') || l.includes('basic') || l.includes('beginner') || l.includes('ضعيف')) filled = 2;
                          return (
                            <span className="inline-flex items-center gap-1.5">
                              <span className="text-[11px] tracking-tighter" dir="ltr">
                                {[1, 2, 3, 4, 5].map((n) => (
                                  <span key={n} className={n <= filled ? 'text-amber-500' : 'text-gray-300'}>★</span>
                                ))}
                              </span>
                              <span className="text-[11px] font-bold text-gray-700">{cleanArabicLabel(raw)}</span>
                            </span>
                          );
                        };

                        const calcAgeStr = (dobVal?: any) => {
                          if (!dobVal) return '—';
                          const d = new Date(dobVal);
                          if (isNaN(d.getTime())) return '—';
                          const now = new Date();
                          let age = now.getFullYear() - d.getFullYear();
                          const mDiff = now.getMonth() - d.getMonth();
                          if (mDiff < 0 || (mDiff === 0 && now.getDate() < d.getDate())) age--;
                          return age > 0 && age < 100 ? `${age} سنة` : '—';
                        };

                        const fmtDatePreview = (v?: any) => {
                          if (!v) return '—';
                          const d = new Date(v);
                          if (isNaN(d.getTime())) return String(v);
                          return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
                        };

                        const salaryClean = formatCleanSalary(previewWorker.Salary);
                        const previewSkills = [
                          { label: 'الطبخ', val: previewWorker.CookingLevel },
                          { label: 'التنظيف', val: previewWorker.CleaningLevel },
                          { label: 'الغسيل', val: previewWorker.WashingLevel },
                          { label: 'الكوي', val: previewWorker.IroningLevel },
                          { label: 'رعاية الأطفال', val: previewWorker.ChildcareLevel },
                          { label: 'رعاية الرضع', val: previewWorker.BabySitterLevel },
                          { label: 'رعاية كبار السن', val: previewWorker.ElderlycareLevel },
                          { label: 'الخياطة', val: previewWorker.SewingLevel },
                        ];

                        return (
                          <div className="w-full max-w-[760px] bg-white rounded-xl border border-gray-200 shadow-sm p-5 sm:p-6 text-right" dir="rtl">
                            {/* Official CV Header: Logo RIGHT, Title CENTER, Meta LEFT */}
                            <div className="flex items-center justify-between gap-3 pb-3 mb-4 border-b-[3px] border-[#1A4D4F]">
                              <div className="w-28 flex items-center justify-start">
                                <img src="/coloredlogo.png" alt="روائس للاستقدام" className="h-11 w-auto object-contain" />
                              </div>
                              <div className="flex-1 text-center">
                                <h4 className="text-lg font-extrabold text-[#1A4D4F] leading-tight">السيرة الذاتية</h4>
                                <p className="text-[10px] font-bold text-gray-400 tracking-[2px] mt-0.5">CURRICULUM VITAE</p>
                              </div>
                              <div className="w-28 text-left">
                                <span className="inline-block px-2.5 py-1 rounded-md bg-teal-50 border border-teal-200 text-[#1A4D4F] text-[11px] font-bold">
                                  ملف جديد
                                </span>
                                <div className="text-[10px] text-gray-400 mt-1 tabular-nums" dir="ltr">
                                  {fmtDatePreview(new Date())}
                                </div>
                              </div>
                            </div>

                            {/* 2-Column CV Body */}
                            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                              {/* Right Sidebar (Photo + Name + Summary + Salary) */}
                              <div className="md:col-span-4 space-y-2.5">
                                <div className="w-full h-44 rounded-xl overflow-hidden border-2 border-gray-200 bg-gray-50 flex items-center justify-center">
                                  {previewWorker.Picture ? (
                                    <img
                                      src={previewWorker.Picture}
                                      alt={previewWorker.Name || 'العاملة'}
                                      className="w-full h-full object-cover object-top"
                                    />
                                  ) : (
                                    <span className="text-xs text-gray-400 font-semibold">لا توجد صورة</span>
                                  )}
                                </div>

                                <div className="rounded-xl bg-[#1A4D4F] text-white text-center py-2.5 px-3">
                                  <div className="text-sm font-extrabold truncate">{previewWorker.Name || 'غير متوفر'}</div>
                                  <div className="text-[11px] text-teal-200 font-semibold mt-0.5">
                                    {previewWorker.profession?.name || 'عاملة منزلية'}
                                  </div>
                                </div>

                                <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-2.5 divide-y divide-gray-200/80 text-xs">
                                  {[
                                    ['الجنسية', cleanArabicLabel(previewWorker.Nationalitycopy)],
                                    ['الديانة', cleanArabicLabel(previewWorker.Religion)],
                                    ['العمر', calcAgeStr(previewWorker.dateofbirth)],
                                    ['الحالة الاجتماعية', cleanArabicLabel(previewWorker.maritalstatus)],
                                    ['عدد الأطفال', previewWorker.children !== '' ? String(previewWorker.children) : '—'],
                                    ['الطول', previewWorker.height ? `${previewWorker.height} سم` : '—'],
                                    ['الوزن', previewWorker.weight ? `${previewWorker.weight} كجم` : '—'],
                                  ].map(([k, v]) => (
                                    <div key={k} className="flex items-center justify-between py-1.5 first:pt-0 last:pb-0">
                                      <span className="text-gray-500 font-semibold">{k}</span>
                                      <span className="text-gray-900 font-bold">{v}</span>
                                    </div>
                                  ))}
                                </div>

                                <div className="rounded-xl bg-teal-50 border border-teal-200 text-center py-2 px-3">
                                  <div className="text-[10px] font-bold text-[#1A4D4F]">الراتب الشهري</div>
                                  <div className="text-base font-extrabold text-[#1A4D4F] tabular-nums mt-0.5">
                                    <span dir="ltr">{salaryClean}</span> {salaryClean !== 'غير محدد' ? 'ريال' : ''}
                                  </div>
                                </div>
                              </div>

                              {/* Left Main Sections */}
                              <div className="md:col-span-8 space-y-3">
                                {/* Personal & Passport */}
                                <div className="rounded-xl border border-gray-200 overflow-hidden">
                                  <div className="bg-[#1A4D4F] text-white px-3 py-1.5 flex items-center justify-between text-xs font-bold">
                                    <span>المعلومات الشخصية والجواز</span>
                                    <span className="text-[10px] text-teal-200 font-semibold">Personal &amp; Passport</span>
                                  </div>
                                  <div className="grid grid-cols-2 divide-x divide-x-reverse divide-gray-100 text-xs">
                                    <div className="px-3 py-2 border-b border-gray-100 flex items-center justify-between">
                                      <span className="text-gray-500">تاريخ الميلاد</span>
                                      <span className="font-bold text-gray-900 tabular-nums" dir="ltr">{fmtDatePreview(previewWorker.dateofbirth)}</span>
                                    </div>
                                    <div className="px-3 py-2 border-b border-gray-100 flex items-center justify-between">
                                      <span className="text-gray-500">رقم الجواز</span>
                                      <span className="font-bold text-gray-900 tabular-nums" dir="ltr">{previewWorker.Passportnumber || '—'}</span>
                                    </div>
                                    <div className="px-3 py-2 flex items-center justify-between">
                                      <span className="text-gray-500">تاريخ الإصدار</span>
                                      <span className="font-bold text-gray-900 tabular-nums" dir="ltr">{fmtDatePreview(previewWorker.PassportStart)}</span>
                                    </div>
                                    <div className="px-3 py-2 flex items-center justify-between">
                                      <span className="text-gray-500">تاريخ الانتهاء</span>
                                      <span className="font-bold text-gray-900 tabular-nums" dir="ltr">{fmtDatePreview(previewWorker.PassportEnd)}</span>
                                    </div>
                                  </div>
                                </div>

                                {/* Education & Languages */}
                                <div className="rounded-xl border border-gray-200 overflow-hidden">
                                  <div className="bg-[#1A4D4F] text-white px-3 py-1.5 flex items-center justify-between text-xs font-bold">
                                    <span>التعليم واللغات</span>
                                    <span className="text-[10px] text-teal-200 font-semibold">Education &amp; Languages</span>
                                  </div>
                                  <div className="divide-y divide-gray-100 text-xs">
                                    <div className="px-3 py-2 flex items-center justify-between">
                                      <span className="text-gray-500">المستوى التعليمي</span>
                                      <span className="font-bold text-gray-900">{cleanArabicLabel(previewWorker.Education)}</span>
                                    </div>
                                    <div className="px-3 py-2 flex items-center justify-between">
                                      <span className="text-gray-500">اللغة العربية</span>
                                      {renderPreviewStars(previewWorker.ArabicLanguageLeveL)}
                                    </div>
                                    <div className="px-3 py-2 flex items-center justify-between">
                                      <span className="text-gray-500">اللغة الإنجليزية</span>
                                      {renderPreviewStars(previewWorker.EnglishLanguageLevel)}
                                    </div>
                                  </div>
                                </div>

                                {/* Work Experience */}
                                <div className="rounded-xl border border-gray-200 overflow-hidden">
                                  <div className="bg-[#1A4D4F] text-white px-3 py-1.5 flex items-center justify-between text-xs font-bold">
                                    <span>الخبرة العملية</span>
                                    <span className="text-[10px] text-teal-200 font-semibold">Work Experience</span>
                                  </div>
                                  <div className="grid grid-cols-2 divide-x divide-x-reverse divide-gray-100 text-xs">
                                    <div className="px-3 py-2 flex items-center justify-between">
                                      <span className="text-gray-500">مستوى الخبرة</span>
                                      <span className="font-bold text-gray-900">{cleanArabicLabel(previewWorker.Experience)}</span>
                                    </div>
                                    <div className="px-3 py-2 flex items-center justify-between">
                                      <span className="text-gray-500">سنوات الخبرة</span>
                                      <span className="font-bold text-gray-900">{cleanArabicLabel(previewWorker.ExperienceYears)}</span>
                                    </div>
                                  </div>
                                </div>

                                {/* Skills (Hidden for male workers) */}
                                {!isMaleMode && (
                                  <div className="rounded-xl border border-gray-200 overflow-hidden">
                                    <div className="bg-[#1A4D4F] text-white px-3 py-1.5 flex items-center justify-between text-xs font-bold">
                                      <span>المهارات</span>
                                      <span className="text-[10px] text-teal-200 font-semibold">Skills</span>
                                    </div>
                                    <div className="grid grid-cols-2 text-xs">
                                      {previewSkills.map((s, idx) => (
                                        <div
                                          key={s.label}
                                          className={`px-3 py-2 flex items-center justify-between gap-2 ${
                                            idx < previewSkills.length - 2 ? 'border-b border-gray-100' : ''
                                          } ${idx % 2 === 0 ? 'border-l border-gray-100' : ''}`}
                                        >
                                          <span className="text-gray-500">{s.label}</span>
                                          {renderPreviewStars(s.val)}
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                )}

                                {previewWorker.FullPicture && previewWorker.FullPicture !== previewWorker.Picture && (
                                  <div className="rounded-xl border border-gray-200 p-2.5 flex items-center gap-3 bg-gray-50/60">
                                    <img
                                      src={previewWorker.FullPicture}
                                      alt={previewWorker.Name || 'صورة كاملة'}
                                      className="w-20 h-28 object-cover object-top rounded-lg border border-gray-200 shrink-0"
                                    />
                                    <div className="text-xs text-gray-600">
                                      <div className="font-bold text-gray-800">الصورة الكاملة مرفقة</div>
                                      <p className="text-[11px] text-gray-500 mt-0.5">ستظهر تلقائياً في ملف السيرة الذاتية عند الطباعة أو التحميل</p>
                                    </div>
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* Footer */}
                            <div className="mt-4 pt-2.5 border-t border-gray-200 flex items-center justify-between text-[11px] text-gray-500">
                              <span className="font-extrabold text-[#1A4D4F]">شركة روائس للاستقدام</span>
                              <button
                                type="button"
                                onClick={() => printWorkerCvPdf(previewWorker)}
                                className="text-[#1A4D4F] font-bold hover:underline cursor-pointer"
                              >
                                طباعة / معاينة A4
                              </button>
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                </div>
              </div>

              {/* Single Primary Final Save Button at Bottom */}
              <div className="flex items-center justify-end pt-1">
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={isSaving}
                  className="inline-flex items-center gap-2 h-11 px-8 rounded-xl bg-[#1A4D4F] text-white text-sm font-bold hover:bg-[#164044] disabled:opacity-50 disabled:cursor-not-allowed transition-colors shadow-sm cursor-pointer"
                >
                  {isSaving ? (
                    <>
                      <span className="w-4 h-4 rounded-full border-2 border-white border-t-transparent animate-spin" />
                      <span>جاري حفظ الملف...</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-4 h-4" />
                      <span>{isMaleMode ? 'حفظ ملف العامل' : 'حفظ ملف العاملة'}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </Layout>
  );
}

// إضافة timeout للـ fetch requests
const fetchWithTimeout = async (url: string, options: RequestInit = {}, timeout = 30000) => {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeout);
  
  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal
    });
    clearTimeout(timeoutId);
    return response;
  } catch (error) {
    clearTimeout(timeoutId);
    throw error;
  }
};