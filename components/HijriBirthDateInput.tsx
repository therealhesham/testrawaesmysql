import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  HIJRI_MONTHS_AR,
  getCurrentHijriYear,
  gregorianToHijri,
  hijriToGregorian,
  toGregorianYmd,
} from '../lib/hijriDate';

interface HijriBirthDateInputProps {
  value: string | null | undefined;
  onChange: (gregorianYmd: string) => void;
  readOnly?: boolean;
  className?: string;
}

function formatHijriSlash(year: number, month: number, day: number): string {
  return `${year}/${String(month).padStart(2, '0')}/${String(day).padStart(2, '0')}`;
}

export default function HijriBirthDateInput({
  value,
  onChange,
  readOnly = false,
  className = '',
}: HijriBirthDateInputProps) {
  const gregorianYmd = useMemo(() => toGregorianYmd(value), [value]);
  const derivedHijri = useMemo(() => gregorianToHijri(gregorianYmd), [gregorianYmd]);

  const [textValue, setTextValue] = useState<string>(
    derivedHijri ? formatHijriSlash(derivedHijri.year, derivedHijri.month, derivedHijri.day) : ''
  );
  const [isOpen, setIsOpen] = useState(false);

  const currentHYear = useMemo(() => getCurrentHijriYear(), []);
  const [pickerYear, setPickerYear] = useState<number>(derivedHijri?.year || 1415);
  const [pickerMonth, setPickerMonth] = useState<number>(derivedHijri?.month || 1);

  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (derivedHijri) {
      setTextValue(formatHijriSlash(derivedHijri.year, derivedHijri.month, derivedHijri.day));
      setPickerYear(derivedHijri.year);
      setPickerMonth(derivedHijri.month);
    } else if (!gregorianYmd) {
      setTextValue('');
    }
  }, [derivedHijri, gregorianYmd]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  const hijriYears = useMemo(() => {
    const list: number[] = [];
    for (let y = currentHYear; y >= 1330; y--) {
      list.push(y);
    }
    return list;
  }, [currentHYear]);

  const handleTextChange = (raw: string) => {
    // السماح فقط بالأرقام والشرطة المائلة
    const cleaned = raw.replace(/[^\d/-]/g, '');
    setTextValue(cleaned);

    if (!cleaned.trim()) {
      onChange('');
      return;
    }

    const parts = cleaned.split(/[/-]/).filter(Boolean);
    if (parts.length === 3) {
      let y = 0;
      let m = 0;
      let d = 0;

      if (parts[0].length === 4) {
        // YYYY/MM/DD
        y = parseInt(parts[0], 10);
        m = parseInt(parts[1], 10);
        d = parseInt(parts[2], 10);
      } else if (parts[2].length === 4) {
        // DD/MM/YYYY
        d = parseInt(parts[0], 10);
        m = parseInt(parts[1], 10);
        y = parseInt(parts[2], 10);
      }

      if (y >= 1300 && y <= currentHYear + 1 && m >= 1 && m <= 12 && d >= 1 && d <= 30) {
        const g = hijriToGregorian(y, m, d);
        if (g) {
          setPickerYear(y);
          setPickerMonth(m);
          onChange(g);
        }
      }
    }
  };

  const handleSelectDay = (day: number) => {
    const g = hijriToGregorian(pickerYear, pickerMonth, day);
    if (g) {
      setTextValue(formatHijriSlash(pickerYear, pickerMonth, day));
      onChange(g);
      setIsOpen(false);
    }
  };

  const applyPickerYearMonth = (nextYear: number, nextMonth: number) => {
    setPickerYear(nextYear);
    setPickerMonth(nextMonth);
    if (derivedHijri?.day) {
      const g = hijriToGregorian(nextYear, nextMonth, derivedHijri.day);
      if (g) {
        const updatedHijri = gregorianToHijri(g);
        if (updatedHijri) {
          setTextValue(formatHijriSlash(updatedHijri.year, updatedHijri.month, updatedHijri.day));
        }
        onChange(g);
      }
    }
  };

  const handlePrevMonth = () => {
    if (pickerMonth === 1) {
      applyPickerYearMonth(Math.max(1330, pickerYear - 1), 12);
    } else {
      applyPickerYearMonth(pickerYear, pickerMonth - 1);
    }
  };

  const handleNextMonth = () => {
    if (pickerMonth === 12) {
      applyPickerYearMonth(Math.min(currentHYear, pickerYear + 1), 1);
    } else {
      applyPickerYearMonth(pickerYear, pickerMonth + 1);
    }
  };

  if (readOnly) {
    const hijriStr = derivedHijri
      ? `${formatHijriSlash(derivedHijri.year, derivedHijri.month, derivedHijri.day)} هـ`
      : '';
    return (
      <div
        dir="rtl"
        className={`border border-gray-300 rounded-md p-2 text-base text-right min-h-[42px] flex items-center justify-between gap-2 ${className}`}
      >
        {hijriStr ? (
          <>
            <span className="text-gray-900 font-medium">{hijriStr}</span>
            <span dir="ltr" className="text-xs text-gray-500">
              ({gregorianYmd} م)
            </span>
          </>
        ) : (
          <span>{'\u00A0'}</span>
        )}
      </div>
    );
  }

  return (
    <div ref={containerRef} className={`relative flex flex-col ${className}`} dir="rtl">
      <div className="relative flex items-center">
        <input
          type="text"
          value={textValue}
          onChange={(e) => handleTextChange(e.target.value)}
          placeholder="YYYY/MM/DD هـ (مثال: 1415/06/14)"
          dir="rtl"
          className="w-full border border-gray-300 rounded-md py-2 pr-3 pl-9 text-base text-right bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
        />
        <button
          type="button"
          onClick={() => setIsOpen((o) => !o)}
          className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-500 hover:text-teal-700 p-0.5"
          title="اختيار من التقويم الهجري"
        >
          <Calendar className="w-4 h-4" />
        </button>
      </div>

      {gregorianYmd && (
        <span className="text-[11px] text-gray-500 mt-1 text-right">
          الموافق ميلادي: <span dir="ltr">{gregorianYmd}</span> م
        </span>
      )}

      {isOpen && (
        <div
          dir="rtl"
          className="absolute top-full right-0 mt-1 z-50 w-72 bg-white border border-gray-200 rounded-lg shadow-lg p-3"
        >
          {/* شريط الشهر والسنة الهجرية */}
          <div className="flex items-center justify-between gap-1.5 mb-2.5">
            <button
              type="button"
              onClick={handlePrevMonth}
              className="p-1 rounded hover:bg-gray-100 text-gray-600"
              title="الشهر السابق"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-1 flex-1 justify-center">
              <select
                value={pickerMonth}
                onChange={(e) => applyPickerYearMonth(pickerYear, Number(e.target.value))}
                className="border border-gray-200 rounded px-1.5 py-1 text-xs bg-gray-50 text-gray-800 focus:outline-none"
              >
                {HIJRI_MONTHS_AR.map((name, idx) => (
                  <option key={idx + 1} value={idx + 1}>
                    {name}
                  </option>
                ))}
              </select>
              <select
                value={pickerYear}
                onChange={(e) => applyPickerYearMonth(Number(e.target.value), pickerMonth)}
                className="border border-gray-200 rounded px-1.5 py-1 text-xs bg-gray-50 text-gray-800 focus:outline-none"
              >
                {hijriYears.map((y) => (
                  <option key={y} value={y}>
                    {y} هـ
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={handleNextMonth}
              className="p-1 rounded hover:bg-gray-100 text-gray-600"
              title="الشهر التالي"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>

          {/* شبكة الأيام الهجرية (1..30) */}
          <div className="grid grid-cols-7 gap-1 text-center">
            {Array.from({ length: 30 }, (_, i) => i + 1).map((day) => {
              const isSelected =
                derivedHijri?.year === pickerYear &&
                derivedHijri?.month === pickerMonth &&
                derivedHijri?.day === day;
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => handleSelectDay(day)}
                  className={`py-1.5 rounded text-xs font-medium transition-colors ${
                    isSelected
                      ? 'bg-teal-800 text-white'
                      : 'hover:bg-teal-50 text-gray-700'
                  }`}
                >
                  {day}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
