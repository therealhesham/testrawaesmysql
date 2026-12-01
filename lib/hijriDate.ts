export interface HijriDateParts {
  year: number;
  month: number; // 1..12
  day: number;   // 1..30
}

export const HIJRI_MONTHS_AR: string[] = [
  'محرم',
  'صفر',
  'ربيع الأول',
  'ربيع الآخر',
  'جمادى الأولى',
  'جمادى الآخرة',
  'رجب',
  'شعبان',
  'رمضان',
  'شوال',
  'ذو القعدة',
  'ذو الحجة',
];

const umAlQuraFormatter = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', {
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  timeZone: 'UTC',
});

/**
 * استخراج أجزاء التاريخ الهجري (أم القرى) من كائن Date بتوقيت UTC
 */
function dateUtcToHijriParts(utcDate: Date): HijriDateParts | null {
  if (isNaN(utcDate.getTime())) return null;
  const parts = umAlQuraFormatter.formatToParts(utcDate);
  let year = 0;
  let month = 0;
  let day = 0;
  for (const p of parts) {
    if (p.type === 'year') year = parseInt(p.value, 10);
    if (p.type === 'month') month = parseInt(p.value, 10);
    if (p.type === 'day') day = parseInt(p.value, 10);
  }
  if (!year || !month || !day) return null;
  return { year, month, day };
}

/**
 * تحويل تاريخ ميلادي (YYYY-MM-DD أو ISO string) إلى تاريخ هجري (أم القرى)
 */
export function gregorianToHijri(gregorianInput: string | Date | null | undefined): HijriDateParts | null {
  if (!gregorianInput) return null;
  let y = 0;
  let m = 0;
  let d = 0;

  if (gregorianInput instanceof Date) {
    if (isNaN(gregorianInput.getTime())) return null;
    y = gregorianInput.getUTCFullYear();
    m = gregorianInput.getUTCMonth() + 1;
    d = gregorianInput.getUTCDate();
  } else {
    const str = String(gregorianInput).trim();
    const match = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (match) {
      y = parseInt(match[1], 10);
      m = parseInt(match[2], 10);
      d = parseInt(match[3], 10);
    } else {
      const parsed = new Date(str);
      if (isNaN(parsed.getTime())) return null;
      y = parsed.getUTCFullYear();
      m = parsed.getUTCMonth() + 1;
      d = parsed.getUTCDate();
    }
  }

  if (!y || !m || !d) return null;
  return dateUtcToHijriParts(new Date(Date.UTC(y, m - 1, d)));
}

/**
 * تحويل تاريخ هجري (أم القرى) إلى ميلادي بصيغة YYYY-MM-DD
 */
export function hijriToGregorian(hYear: number, hMonth: number, hDay: number): string | null {
  if (!hYear || !hMonth || !hDay) return null;
  if (hMonth < 1 || hMonth > 12 || hDay < 1 || hDay > 30) return null;

  // تقدير أولي لعدد الأيام منذ عصر الهجرة
  // 1 سنة هجرية ≈ 354.36667 يوماً، و1 محرم 1 هـ ≈ 622-07-19 ميلادي
  const approxDaysFromEpoch =
    Math.floor((hYear - 1) * 354.36667 + (hMonth - 1) * 29.530588 + (hDay - 1)) -
    492149; // فرق الأيام بين 1970-01-01 و 0622-07-19

  const baseMs = approxDaysFromEpoch * 86400000;

  // بحث دقيق ضمن ±10 أيام لإيجاد التطابق الدقيق في تقويم أم القرى
  for (let offset = -10; offset <= 10; offset++) {
    const candidate = new Date(baseMs + offset * 86400000);
    const hijri = dateUtcToHijriParts(candidate);
    if (hijri && hijri.year === hYear && hijri.month === hMonth && hijri.day === hDay) {
      const gy = candidate.getUTCFullYear();
      const gm = String(candidate.getUTCMonth() + 1).padStart(2, '0');
      const gd = String(candidate.getUTCDate()).padStart(2, '0');
      return `${gy}-${gm}-${gd}`;
    }
  }

  // في حال كان الشهر الهجري 29 يوماً وتم اختيار يوم 30، نعيد آخر يوم في الشهر
  if (hDay === 30) {
    return hijriToGregorian(hYear, hMonth, 29);
  }

  return null;
}

/**
 * استخراج صيغة YYYY-MM-DD ميلادية نظيفة
 */
export function toGregorianYmd(input: string | Date | null | undefined): string {
  if (!input) return '';
  if (input instanceof Date) {
    if (isNaN(input.getTime())) return '';
    return input.toISOString().split('T')[0];
  }
  const str = String(input).trim();
  const match = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (match) {
    return `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
  }
  const d = new Date(str);
  if (isNaN(d.getTime())) return '';
  return d.toISOString().split('T')[0];
}

/**
 * تنسيق التاريخ الهجري للعرض (مثال: 15 جمادى الآخرة 1415 هـ (1415/06/15 هـ))
 */
export function formatHijriDisplay(gregorianInput: string | Date | null | undefined): string {
  const h = gregorianToHijri(gregorianInput);
  if (!h) return '';
  const monthName = HIJRI_MONTHS_AR[h.month - 1] || String(h.month);
  const mm = String(h.month).padStart(2, '0');
  const dd = String(h.day).padStart(2, '0');
  return `${h.day} ${monthName} ${h.year} هـ (${h.year}/${mm}/${dd})`;
}

/**
 * السنة الهجرية الحالية
 */
export function getCurrentHijriYear(): number {
  const h = dateUtcToHijriParts(new Date());
  return h?.year || 1448;
}
