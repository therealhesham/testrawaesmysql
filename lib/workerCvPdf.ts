import jsPDF from 'jspdf';

export function formatCleanSalary(raw?: string | number | null): string {
  if (raw === null || raw === undefined || raw === '') return 'غير محدد';
  const str = String(raw).trim();
  const num = parseFloat(str.replace(/,/g, ''));
  if (!Number.isFinite(num) || num <= 0) return str || 'غير محدد';
  return num.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: num % 1 === 0 ? 0 : 2,
  });
}

function formatDateEn(val?: string | Date | null): string {
  if (!val) return '—';
  const d = new Date(val);
  if (isNaN(d.getTime())) return '—';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}/${m}/${day}`;
}

function calcAgeLabel(dob?: string | Date | null): string {
  if (!dob) return '—';
  const d = new Date(dob);
  if (isNaN(d.getTime())) return '—';
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const mDiff = now.getMonth() - d.getMonth();
  if (mDiff < 0 || (mDiff === 0 && now.getDate() < d.getDate())) age--;
  return age > 0 && age < 100 ? `${age} سنة` : '—';
}

function escapeHtml(str: any): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Extracts clean Arabic text from bilingual DB strings like "Non-Muslim - غير مسلم" or "High school ثانوي" */
export function cleanArabicLabel(val?: string | null): string {
  if (!val) return '—';
  const raw = String(val).trim();
  if (!raw) return '—';

  // Special common patterns
  const lower = raw.toLowerCase();
  if (lower.includes('5 and more') || raw.includes('وأكثر')) return '5 سنوات فأكثر';
  if (lower.includes('لا تجيد') || lower.includes('لا يجيد') || lower === 'non' || lower.startsWith('non -') || lower.startsWith('none')) {
    return 'لا تجيد';
  }

  // If string contains Arabic characters mixed with English separated by - or | or spaces, prefer the Arabic part
  const hasArabic = /[\u0600-\u06FF]/.test(raw);
  if (hasArabic) {
    const parts = raw.split(/\s*[-|–—]\s*/).map((p) => p.trim()).filter(Boolean);
    const arabicParts = parts.filter((p) => /[\u0600-\u06FF]/.test(p));
    if (arabicParts.length > 0) {
      // Strip any leading/trailing Latin words inside the Arabic part (e.g. "High school ثانوي" -> "ثانوي")
      const cleaned = arabicParts
        .join(' - ')
        .replace(/[A-Za-z]+(?:\s+[A-Za-z]+)*/g, '')
        .replace(/\s{2,}/g, ' ')
        .replace(/^[-|–—\s]+|[-|–—\s]+$/g, '')
        .trim();
      if (cleaned) return cleaned;
    }
  }

  // English-only fallbacks
  if (lower === 'single') return 'أعزب / عزباء';
  if (lower === 'married') return 'متزوج / متزوجة';
  if (lower === 'divorced') return 'مطلق / مطلقة';
  if (lower === 'widowed') return 'أرمل / أرملة';
  if (lower === 'muslim' || lower === 'islam') return 'مسلم / مسلمة';
  if (lower === 'non-muslim' || lower === 'non muslim') return 'غير مسلم / غير مسلمة';

  return raw;
}

function isMaleWorkerRecord(worker: any): boolean {
  const g = String(worker?.gender || worker?.profession?.gender || '').toLowerCase().trim();
  return ['male', 'm', 'ذكر', 'رجالي'].includes(g);
}

function levelToStars(level?: string | null, isMale: boolean = false): { filled: number; label: string; isNone: boolean } {
  const raw = String(level || '').trim();
  const l = raw.toLowerCase();
  if (!raw || l === 'غير محدد') {
    return { filled: 0, label: '—', isNone: false };
  }
  if (
    l.includes('لا تجيد') ||
    l.includes('لا يجيد') ||
    l.includes('لا يوجد') ||
    l === 'non' ||
    l.startsWith('non ') ||
    l.startsWith('non-') ||
    l === 'none' ||
    l === 'no'
  ) {
    return { filled: 0, label: isMale ? 'لا يجيد' : 'لا تجيد', isNone: true };
  }

  const label = cleanArabicLabel(raw);
  if (l.includes('ممتاز') || l.includes('excellent') || l.includes('expert') || l.includes('fluent')) {
    return { filled: 5, label, isNone: false };
  }
  if (l.includes('جيد جداً') || l.includes('جيد جدا') || l.includes('very good')) {
    return { filled: 4, label, isNone: false };
  }
  if (l.includes('جيد') || l.includes('good') || l.includes('intermediate') || l.includes('متوسط') || l.includes('fair') || l.includes('average')) {
    return { filled: 3, label, isNone: false };
  }
  if (l.includes('مقبول') || l.includes('مبتدئ') || l.includes('basic') || l.includes('beginner') || l.includes('قليل') || l.includes('ضعيف') || l.includes('poor')) {
    return { filled: 2, label, isNone: false };
  }
  return { filled: 3, label, isNone: false };
}

function renderStarsHtml(level?: string | null, isMale: boolean = false): string {
  const { filled, label, isNone } = levelToStars(level, isMale);
  if (isNone) {
    return `<span class="skill-none">${isMale ? 'لا يجيد' : 'لا تجيد'}</span>`;
  }
  if (filled === 0) {
    return `<span class="skill-empty">—</span>`;
  }
  let stars = '';
  for (let i = 1; i <= 5; i++) {
    stars += `<span class="${i <= filled ? 'star-on' : 'star-off'}">★</span>`;
  }
  return `<span class="skill-val"><span class="stars" dir="ltr">${stars}</span><span class="skill-lbl">${escapeHtml(label)}</span></span>`;
}

/**
 * Builds the official Rawaes A4 RTL HTML CV template (shared by live preview and print).
 */
export function buildWorkerCvHtml(worker: any): string {
  const extractPic = (p: any) =>
    p && typeof p === 'object' && 'url' in p ? p.url : typeof p === 'string' ? p : '';

  const isMale = isMaleWorkerRecord(worker);
  const portraitUrl = extractPic(worker?.Picture) || extractPic(worker?.FullPicture) || '';
  const fullUrlRaw = extractPic(worker?.FullPicture) || '';
  const fullUrl = fullUrlRaw && fullUrlRaw !== portraitUrl ? fullUrlRaw : '';

  const todayStr = formatDateEn(new Date());
  const salaryClean = formatCleanSalary(worker?.Salary || worker?.salary);
  const workerName = escapeHtml(worker?.Name || 'غير متوفر');
  const country = escapeHtml(cleanArabicLabel(worker?.office?.Country || worker?.Nationalitycopy));
  const religion = escapeHtml(cleanArabicLabel(worker?.Religion));
  const marital = escapeHtml(cleanArabicLabel(worker?.maritalstatus));
  const ageStr = escapeHtml(calcAgeLabel(worker?.dateofbirth));
  const children = worker?.children != null && worker?.children !== '' ? escapeHtml(worker.children) : '—';
  const height = worker?.height ? `${escapeHtml(worker.height)} سم` : '—';
  const weight = worker?.weight ? `${escapeHtml(worker.weight)} كجم` : '—';
  const profession = escapeHtml(worker?.profession?.name || (isMale ? 'عامل منزلي' : 'عاملة منزلية'));
  const education = escapeHtml(cleanArabicLabel(worker?.Education));
  const exp = escapeHtml(cleanArabicLabel(worker?.Experience));
  const expYears = escapeHtml(cleanArabicLabel(worker?.ExperienceYears));
  const passport = escapeHtml(worker?.Passportnumber || '—');
  const passportStart = escapeHtml(formatDateEn(worker?.PassportStart));
  const passportEnd = escapeHtml(formatDateEn(worker?.PassportEnd));
  const dobStr = escapeHtml(formatDateEn(worker?.dateofbirth));

  const skills = [
    { label: 'الطبخ', val: worker?.cookingLevel || worker?.CookingLevel },
    { label: 'التنظيف', val: worker?.cleaningLevel || worker?.CleaningLevel },
    { label: 'الغسيل', val: worker?.washingLevel || worker?.WashingLevel },
    { label: 'الكوي', val: worker?.ironingLevel || worker?.IroningLevel },
    { label: 'رعاية الأطفال', val: worker?.childcareLevel || worker?.ChildcareLevel },
    { label: 'رعاية الرضع', val: worker?.BabySitterLevel },
    { label: 'رعاية كبار السن', val: worker?.elderlycareLevel || worker?.ElderlycareLevel },
    { label: 'الخياطة', val: worker?.sewingLevel || worker?.SewingLevel },
  ];

  const safeTitle = `CV_${String(worker?.Name || 'Worker').trim().replace(/\s+/g, '_')}_${worker?.id || ''}`;

  const docHtml = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(safeTitle)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Tajawal:wght@400;500;700;800&display=swap" rel="stylesheet" />
  <style>
    @page {
      size: A4 portrait;
      margin: 0;
    }
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    html, body {
      width: 210mm;
      min-height: 297mm;
      background: #ffffff;
      color: #0f172a;
      font-family: 'Tajawal', 'Segoe UI', Tahoma, Arial, sans-serif;
      direction: rtl;
    }
    .page {
      width: 210mm;
      min-height: 297mm;
      padding: 11mm 12mm;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      background: #ffffff;
    }
    /* Header: Logo RIGHT, Title CENTER, File # LEFT */
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-bottom: 12px;
      border-bottom: 3px solid #1A4D4F;
      margin-bottom: 16px;
    }
    .header-logo {
      width: 150px;
      display: flex;
      align-items: center;
      justify-content: flex-start;
    }
    .header-logo img {
      height: 54px;
      width: auto;
      object-fit: contain;
    }
    .header-title {
      flex: 1;
      text-align: center;
    }
    .header-title h1 {
      font-size: 24px;
      font-weight: 800;
      color: #1A4D4F;
      line-height: 1.25;
    }
    .header-title p {
      font-size: 11px;
      font-weight: 700;
      color: #64748b;
      letter-spacing: 2px;
      margin-top: 2px;
    }
    .header-meta {
      width: 150px;
      text-align: left;
    }
    .file-pill {
      display: inline-block;
      background: #f0fdfa;
      border: 1px solid #99f6e4;
      color: #1A4D4F;
      padding: 5px 11px;
      border-radius: 8px;
      font-size: 12px;
      font-weight: 800;
    }
    .date-sub {
      font-size: 10.5px;
      color: #64748b;
      margin-top: 5px;
      font-weight: 600;
    }
    /* Body Grid */
    .grid {
      display: flex;
      gap: 16px;
      align-items: flex-start;
    }
    .sidebar {
      width: 64mm;
      flex-shrink: 0;
      display: flex;
      flex-direction: column;
      gap: 11px;
    }
    .photo-box {
      width: 100%;
      height: 68mm;
      border: 2px solid #1A4D4F;
      border-radius: 12px;
      overflow: hidden;
      background: #f8fafc;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .photo-box img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      object-position: top center;
    }
    .name-card {
      background: #1A4D4F;
      color: #ffffff;
      padding: 9px 10px;
      border-radius: 10px;
      text-align: center;
    }
    .name-card .name {
      font-size: 14.5px;
      font-weight: 800;
      line-height: 1.35;
    }
    .name-card .prof {
      font-size: 11px;
      color: #ccfbf1;
      margin-top: 2px;
      font-weight: 500;
    }
    .summary-card {
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      overflow: hidden;
      font-size: 12px;
    }
    .summary-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 6.5px 11px;
      border-bottom: 1px solid #f1f5f9;
    }
    .summary-row:last-child { border-bottom: none; }
    .summary-row:nth-child(odd) { background: #f8fafc; }
    .summary-row .k { color: #64748b; font-weight: 600; }
    .summary-row .v { color: #0f172a; font-weight: 700; }
    .salary-card {
      background: #1A4D4F;
      color: #ffffff;
      padding: 11px 12px;
      border-radius: 10px;
      text-align: center;
    }
    .salary-card .lbl {
      font-size: 11px;
      color: #ccfbf1;
      font-weight: 600;
    }
    .salary-card .amt {
      font-size: 20px;
      font-weight: 800;
      margin-top: 2px;
    }
    /* Main Content */
    .main {
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .section {
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      overflow: hidden;
    }
    .section-head {
      background: #1A4D4F;
      color: #ffffff;
      padding: 7px 13px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 12.5px;
      font-weight: 700;
    }
    .section-head .en {
      font-size: 10.5px;
      color: #ccfbf1;
      font-weight: 600;
    }
    .two-col {
      display: grid;
      grid-template-columns: 1fr 1fr;
      font-size: 12px;
    }
    .cell {
      padding: 8px 11px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 6px;
      border-bottom: 1px solid #f1f5f9;
    }
    .two-col .cell:nth-child(odd) {
      border-left: 1px solid #f1f5f9;
    }
    .cell .k { color: #64748b; font-weight: 600; white-space: nowrap; }
    .cell .v { color: #0f172a; font-weight: 700; }
    .list-row {
      padding: 8px 13px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 12px;
      border-bottom: 1px solid #f1f5f9;
    }
    .list-row:last-child { border-bottom: none; }
    .list-row .k { color: #64748b; font-weight: 600; }
    .list-row .v { color: #0f172a; font-weight: 700; }
    .skill-val {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .stars {
      font-size: 12px;
      letter-spacing: 1px;
      line-height: 1;
    }
    .star-on { color: #1A4D4F; }
    .star-off { color: #cbd5e1; }
    .skill-lbl {
      font-size: 11px;
      color: #334155;
      font-weight: 600;
    }
    .skill-none {
      font-size: 11px;
      color: #94a3b8;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      padding: 1.5px 8px;
      border-radius: 6px;
      font-weight: 600;
    }
    .skill-empty { color: #94a3b8; font-size: 11px; }
    .full-pic-box {
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 10px;
      background: #f8fafc;
      text-align: center;
    }
    .full-pic-box .lbl {
      font-size: 11px;
      font-weight: 700;
      color: #64748b;
      margin-bottom: 6px;
    }
    .full-pic-box img {
      max-height: 54mm;
      width: auto;
      max-width: 100%;
      object-fit: contain;
      border-radius: 8px;
    }
    .footer {
      margin-top: 14px;
      padding-top: 9px;
      border-top: 2px solid #1A4D4F;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 11px;
      color: #64748b;
    }
    .footer .brand {
      font-weight: 800;
      color: #1A4D4F;
    }
  </style>
</head>
<body>
  <div class="page">
    <div>
      <!-- Header -->
      <div class="header">
        <div class="header-logo">
          <img src="${window.location.origin}/coloredlogo.png" alt="روائس للاستقدام" />
        </div>
        <div class="header-title">
          <h1>السيرة الذاتية</h1>
          <p>CURRICULUM VITAE</p>
        </div>
        <div class="header-meta">
          <div class="file-pill">رقم الملف: <span dir="ltr">#${escapeHtml(worker?.id || '')}</span></div>
          <div class="date-sub" dir="ltr">${todayStr}</div>
        </div>
      </div>

      <!-- 2-Column Body -->
      <div class="grid">
        <!-- Right Sidebar -->
        <div class="sidebar">
          <div class="photo-box">
            ${
              portraitUrl
                ? `<img src="${escapeHtml(portraitUrl)}" alt="${workerName}" />`
                : `<span style="color:#94a3b8;font-size:12px;font-weight:700;">لا توجد صورة</span>`
            }
          </div>

          <div class="name-card">
            <div class="name">${workerName}</div>
            <div class="prof">${profession}</div>
          </div>

          <div class="summary-card">
            <div class="summary-row"><span class="k">الجنسية</span><span class="v">${country}</span></div>
            <div class="summary-row"><span class="k">الديانة</span><span class="v">${religion}</span></div>
            <div class="summary-row"><span class="k">العمر</span><span class="v">${ageStr}</span></div>
            <div class="summary-row"><span class="k">الحالة الاجتماعية</span><span class="v">${marital}</span></div>
            <div class="summary-row"><span class="k">عدد الأطفال</span><span class="v">${children}</span></div>
            <div class="summary-row"><span class="k">الطول</span><span class="v">${height}</span></div>
            <div class="summary-row"><span class="k">الوزن</span><span class="v">${weight}</span></div>
          </div>

          <div class="salary-card">
            <div class="lbl">الراتب الشهري</div>
            <div class="amt"><span dir="ltr">${salaryClean}</span> ${salaryClean !== 'غير محدد' ? 'ريال' : ''}</div>
          </div>
        </div>

        <!-- Left Main Sections -->
        <div class="main">
          <!-- Personal & Passport -->
          <div class="section">
            <div class="section-head">
              <span>المعلومات الشخصية والجواز</span>
              <span class="en">Personal &amp; Passport</span>
            </div>
            <div class="two-col">
              <div class="cell"><span class="k">تاريخ الميلاد</span><span class="v" dir="ltr">${dobStr}</span></div>
              <div class="cell"><span class="k">رقم الجواز</span><span class="v" dir="ltr">${passport}</span></div>
              <div class="cell" style="border-bottom:none;"><span class="k">تاريخ الإصدار</span><span class="v" dir="ltr">${passportStart}</span></div>
              <div class="cell" style="border-bottom:none;"><span class="k">تاريخ الانتهاء</span><span class="v" dir="ltr">${passportEnd}</span></div>
            </div>
          </div>

          <!-- Education & Languages -->
          <div class="section">
            <div class="section-head">
              <span>التعليم واللغات</span>
              <span class="en">Education &amp; Languages</span>
            </div>
            <div class="list-row"><span class="k">المستوى التعليمي</span><span class="v">${education}</span></div>
            <div class="list-row"><span class="k">اللغة العربية</span><span>${renderStarsHtml(worker?.ArabicLanguageLeveL, isMale)}</span></div>
            <div class="list-row"><span class="k">اللغة الإنجليزية</span><span>${renderStarsHtml(worker?.EnglishLanguageLevel, isMale)}</span></div>
          </div>

          <!-- Work Experience -->
          <div class="section">
            <div class="section-head">
              <span>الخبرة العملية</span>
              <span class="en">Work Experience</span>
            </div>
            <div class="two-col">
              <div class="cell" style="border-bottom:none;"><span class="k">مستوى الخبرة</span><span class="v">${exp}</span></div>
              <div class="cell" style="border-bottom:none;"><span class="k">سنوات الخبرة</span><span class="v">${expYears}</span></div>
            </div>
          </div>

          <!-- Skills (hidden for male workers) -->
          ${
            !isMale
              ? `
          <div class="section">
            <div class="section-head">
              <span>المهارات</span>
              <span class="en">Skills</span>
            </div>
            <div class="two-col">
              ${skills
                .map(
                  (s, idx) => `
                  <div class="cell" style="${idx >= skills.length - 2 ? 'border-bottom:none;' : ''}">
                    <span class="k">${s.label}</span>
                    <span>${renderStarsHtml(s.val, isMale)}</span>
                  </div>`
                )
                .join('')}
            </div>
          </div>`
              : ''
          }

          ${
            fullUrl
              ? `
              <div class="full-pic-box">
                <div class="lbl">صورة كاملة</div>
                <img src="${escapeHtml(fullUrl)}" alt="${workerName}" />
              </div>`
              : ''
          }
        </div>
      </div>
    </div>

    <!-- Footer -->
    <div class="footer">
      <span class="brand">شركة روائس للاستقدام</span>
      <span>رقم الملف: <strong dir="ltr">${worker?.id ? `#${escapeHtml(worker.id)}` : 'جديد'}</strong></span>
      <span>تاريخ الإصدار: <strong dir="ltr">${todayStr}</strong></span>
    </div>
  </div>
</body>
</html>`;

  return docHtml;
}

/**
 * Opens a crisp, native-vector A4 RTL CV print dialog via a hidden iframe (no new tab, no admin page shown).
 */
export async function printWorkerCvPdf(worker: any): Promise<void> {
  const docHtml = buildWorkerCvHtml(worker);

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';
  document.body.appendChild(iframe);

  const win = iframe.contentWindow;
  const doc = iframe.contentDocument;
  if (!win || !doc) {
    document.body.removeChild(iframe);
    throw new Error('Unable to initialize print frame');
  }

  doc.open();
  doc.write(docHtml);
  doc.close();

  // Wait for fonts & images to finish loading (capped at 2.5s)
  await Promise.race([
    (async () => {
      try {
        if ((doc as any).fonts?.ready) {
          await (doc as any).fonts.ready;
        }
      } catch {}
      const imgs = Array.from(doc.querySelectorAll('img'));
      await Promise.all(
        imgs.map(
          (img) =>
            new Promise<void>((resolve) => {
              if (img.complete) return resolve();
              img.onload = () => resolve();
              img.onerror = () => resolve();
            })
        )
      );
    })(),
    new Promise<void>((resolve) => setTimeout(resolve, 2500)),
  ]);

  const cleanup = () => {
    setTimeout(() => {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }, 1000);
  };

  win.onafterprint = cleanup;
  win.focus();
  win.print();

  // Fallback cleanup in case onafterprint doesn't fire
  setTimeout(() => {
    if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
  }, 60000);
}

async function fetchAsBase64(url: string): Promise<string> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return '';
    const buf = await res.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...Array.from(bytes.subarray(i, i + chunk)));
    }
    return btoa(binary);
  } catch {
    return '';
  }
}

async function loadImageForPdf(url?: string | null): Promise<{ dataUrl: string; w: number; h: number } | null> {
  if (!url) return null;
  let dataUrl = '';
  if (url.startsWith('data:')) {
    dataUrl = url;
  } else if (url.startsWith('/')) {
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const blob = await res.blob();
      dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : '');
        reader.onerror = () => resolve('');
        reader.readAsDataURL(blob);
      });
    } catch {
      return null;
    }
  } else {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(`/api/homemaid/proxy-image?url=${encodeURIComponent(url)}`, {
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) return null;
      const json = await res.json();
      dataUrl = json.dataUrl || '';
    } catch {
      return null;
    }
  }

  if (!dataUrl) return null;
  return await new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ dataUrl, w: img.naturalWidth || 1, h: img.naturalHeight || 1 });
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

function drawFittedImage(
  doc: jsPDF,
  img: { dataUrl: string; w: number; h: number },
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number
) {
  const fmt = img.dataUrl.includes('image/png') ? 'PNG' : 'JPEG';
  const ratio = Math.min(boxW / img.w, boxH / img.h);
  const drawW = img.w * ratio;
  const drawH = img.h * ratio;
  const dx = boxX + (boxW - drawW) / 2;
  const dy = boxY + (boxH - drawH) / 2;
  doc.addImage(img.dataUrl, fmt, dx, dy, drawW, drawH);
}

/**
 * Directly downloads a clean, native-vector A4 RTL Arabic PDF using jsPDF + Amiri TTF (zero html2canvas artifacts).
 */
export async function downloadWorkerCvPdf(worker: any): Promise<void> {
  const extractPic = (p: any) =>
    p && typeof p === 'object' && 'url' in p ? p.url : typeof p === 'string' ? p : '';

  const portraitUrl = extractPic(worker?.Picture) || extractPic(worker?.FullPicture) || '';
  const fullUrlRaw = extractPic(worker?.FullPicture) || '';
  const fullUrl = fullUrlRaw && fullUrlRaw !== portraitUrl ? fullUrlRaw : '';

  const [amiriReg, amiriBold, logoImg, portraitImg, fullImg] = await Promise.all([
    fetchAsBase64('/fonts/Amiri-Regular.ttf'),
    fetchAsBase64('/fonts/Amiri-Bold.ttf'),
    loadImageForPdf('/coloredlogo.png'),
    loadImageForPdf(portraitUrl),
    fullUrl ? loadImageForPdf(fullUrl) : Promise.resolve(null),
  ]);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const W = 210;
  const H = 297;
  const M = 12;

  if (amiriReg) {
    doc.addFileToVFS('Amiri-Regular.ttf', amiriReg);
    doc.addFont('Amiri-Regular.ttf', 'Amiri', 'normal');
  }
  if (amiriBold) {
    doc.addFileToVFS('Amiri-Bold.ttf', amiriBold);
    doc.addFont('Amiri-Bold.ttf', 'Amiri', 'bold');
  }
  const setFont = (bold = false, size = 10) => {
    doc.setFont(amiriReg ? 'Amiri' : 'helvetica', bold && amiriBold ? 'bold' : 'normal');
    doc.setFontSize(size);
  };

  const todayStr = formatDateEn(new Date());
  const salaryClean = formatCleanSalary(worker?.Salary || worker?.salary);
  const workerName = String(worker?.Name || 'غير متوفر');
  const country = cleanArabicLabel(worker?.office?.Country || worker?.Nationalitycopy);
  const religion = cleanArabicLabel(worker?.Religion);
  const marital = cleanArabicLabel(worker?.maritalstatus);
  const ageStr = calcAgeLabel(worker?.dateofbirth);
  const children = worker?.children != null && worker?.children !== '' ? String(worker.children) : '—';
  const height = worker?.height ? `${worker.height} سم` : '—';
  const weight = worker?.weight ? `${worker.weight} كجم` : '—';
  const profession = String(worker?.profession?.name || (isMaleWorkerRecord(worker) ? 'عامل منزلي' : 'عاملة منزلية'));
  const education = cleanArabicLabel(worker?.Education);
  const exp = cleanArabicLabel(worker?.Experience);
  const expYears = cleanArabicLabel(worker?.ExperienceYears);
  const passport = String(worker?.Passportnumber || '—');
  const passportStart = formatDateEn(worker?.PassportStart);
  const passportEnd = formatDateEn(worker?.PassportEnd);
  const dobStr = formatDateEn(worker?.dateofbirth);

  const TEAL: [number, number, number] = [26, 77, 79];
  const DARK: [number, number, number] = [15, 23, 42];
  const MUTED: [number, number, number] = [100, 116, 139];
  const BORDER: [number, number, number] = [226, 232, 240];
  const SOFT: [number, number, number] = [248, 250, 252];

  // ===== HEADER: Logo RIGHT, Title CENTER, File # LEFT =====
  const headerTop = 10;
  if (logoImg) {
    drawFittedImage(doc, logoImg, W - M - 36, headerTop, 36, 17);
  }
  setFont(true, 18);
  doc.setTextColor(...TEAL);
  doc.text('السيرة الذاتية', W / 2, headerTop + 7.5, { align: 'center' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...MUTED);
  doc.text('CURRICULUM VITAE', W / 2, headerTop + 13, { align: 'center' });

  // File # pill (LEFT)
  doc.setFillColor(240, 253, 250);
  doc.setDrawColor(153, 246, 228);
  doc.roundedRect(M, headerTop + 1, 38, 9, 2, 2, 'FD');
  setFont(true, 9.5);
  doc.setTextColor(...TEAL);
  doc.text(`رقم الملف: #${worker?.id || ''}`, M + 19, headerTop + 6.8, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  doc.text(todayStr, M + 19, headerTop + 14.5, { align: 'center' });

  // Header divider
  doc.setDrawColor(...TEAL);
  doc.setLineWidth(0.9);
  doc.line(M, headerTop + 20, W - M, headerTop + 20);
  doc.setLineWidth(0.25);

  const bodyTop = headerTop + 25;

  // ===== RIGHT SIDEBAR (62mm wide) =====
  const sideW = 62;
  const sideX = W - M - sideW;
  let sy = bodyTop;

  // Photo box
  const photoH = 66;
  doc.setFillColor(...SOFT);
  doc.setDrawColor(...TEAL);
  doc.setLineWidth(0.6);
  doc.roundedRect(sideX, sy, sideW, photoH, 3, 3, 'FD');
  doc.setLineWidth(0.25);
  if (portraitImg) {
    drawFittedImage(doc, portraitImg, sideX + 1.2, sy + 1.2, sideW - 2.4, photoH - 2.4);
  }
  sy += photoH + 3.5;

  // Name card
  doc.setFillColor(...TEAL);
  doc.roundedRect(sideX, sy, sideW, 15, 2.5, 2.5, 'F');
  setFont(true, 11);
  doc.setTextColor(255, 255, 255);
  doc.text(workerName, sideX + sideW / 2, sy + 6.5, { align: 'center', maxWidth: sideW - 4 });
  setFont(false, 9);
  doc.setTextColor(204, 251, 241);
  doc.text(profession, sideX + sideW / 2, sy + 12, { align: 'center' });
  sy += 18.5;

  // Summary rows
  const summaryRows: Array<[string, string]> = [
    ['الجنسية', country],
    ['الديانة', religion],
    ['العمر', ageStr],
    ['الحالة الاجتماعية', marital],
    ['عدد الأطفال', children],
    ['الطول', height],
    ['الوزن', weight],
  ];
  const rowH = 8.2;
  const sumH = summaryRows.length * rowH;
  doc.setDrawColor(...BORDER);
  doc.roundedRect(sideX, sy, sideW, sumH, 2.5, 2.5, 'S');
  summaryRows.forEach(([k, v], idx) => {
    const ry = sy + idx * rowH;
    if (idx % 2 === 0) {
      doc.setFillColor(...SOFT);
      doc.rect(sideX + 0.3, ry + 0.2, sideW - 0.6, rowH - 0.3, 'F');
    }
    if (idx < summaryRows.length - 1) {
      doc.setDrawColor(241, 245, 249);
      doc.line(sideX, ry + rowH, sideX + sideW, ry + rowH);
    }
    setFont(false, 9.5);
    doc.setTextColor(...MUTED);
    doc.text(k, sideX + sideW - 3, ry + 5.6, { align: 'right' });
    setFont(true, 9.5);
    doc.setTextColor(...DARK);
    doc.text(v, sideX + 3, ry + 5.6, { align: 'left' });
  });
  sy += sumH + 4;

  // Salary card
  doc.setFillColor(...TEAL);
  doc.roundedRect(sideX, sy, sideW, 18, 2.5, 2.5, 'F');
  setFont(false, 9);
  doc.setTextColor(204, 251, 241);
  doc.text('الراتب الشهري', sideX + sideW / 2, sy + 6, { align: 'center' });
  setFont(true, 15);
  doc.setTextColor(255, 255, 255);
  doc.text(
    salaryClean !== 'غير محدد' ? `${salaryClean} ريال` : 'غير محدد',
    sideX + sideW / 2,
    sy + 14,
    { align: 'center' }
  );

  // ===== LEFT MAIN COLUMN =====
  const mainX = M;
  const mainW = W - M * 2 - sideW - 6;
  let my = bodyTop;

  const drawSectionHeader = (titleAr: string, titleEn: string) => {
    doc.setFillColor(...TEAL);
    doc.roundedRect(mainX, my, mainW, 8.5, 2, 2, 'F');
    setFont(true, 10.5);
    doc.setTextColor(255, 255, 255);
    doc.text(titleAr, mainX + mainW - 3.5, my + 5.8, { align: 'right' });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(204, 251, 241);
    doc.text(titleEn, mainX + 3.5, my + 5.6, { align: 'left' });
    my += 8.5;
  };

  const drawKeyValueGrid = (pairs: Array<[string, string]>) => {
    const rowsCount = Math.ceil(pairs.length / 2);
    const cellH = 8.8;
    const boxH = rowsCount * cellH;
    const halfW = mainW / 2;
    doc.setDrawColor(...BORDER);
    doc.rect(mainX, my, mainW, boxH, 'S');
    doc.line(mainX + halfW, my, mainX + halfW, my + boxH);
    pairs.forEach(([k, v], idx) => {
      const r = Math.floor(idx / 2);
      const isRightCol = idx % 2 === 0;
      const cx = isRightCol ? mainX + halfW : mainX;
      const cy = my + r * cellH;
      if (r < rowsCount - 1 && isRightCol) {
        doc.setDrawColor(241, 245, 249);
        doc.line(mainX, cy + cellH, mainX + mainW, cy + cellH);
      }
      setFont(false, 9);
      doc.setTextColor(...MUTED);
      doc.text(k, cx + halfW - 3, cy + 5.8, { align: 'right' });
      setFont(true, 9.5);
      doc.setTextColor(...DARK);
      doc.text(v, cx + 3, cy + 5.8, { align: 'left' });
    });
    my += boxH + 4.5;
  };

  // Section 1: Personal & Passport
  drawSectionHeader('المعلومات الشخصية والجواز', 'Personal & Passport');
  drawKeyValueGrid([
    ['تاريخ الميلاد', dobStr],
    ['رقم الجواز', passport],
    ['تاريخ الإصدار', passportStart],
    ['تاريخ الانتهاء', passportEnd],
  ]);

  // Section 2: Education & Languages
  drawSectionHeader('التعليم واللغات', 'Education & Languages');
  const isMale = isMaleWorkerRecord(worker);
  const eduRows: Array<[string, string]> = [
    ['المستوى التعليمي', education],
    ['اللغة العربية', levelToStars(worker?.ArabicLanguageLeveL, isMale).label],
    ['اللغة الإنجليزية', levelToStars(worker?.EnglishLanguageLevel, isMale).label],
  ];
  const eduRowH = 8.5;
  doc.setDrawColor(...BORDER);
  doc.rect(mainX, my, mainW, eduRows.length * eduRowH, 'S');
  eduRows.forEach(([k, v], idx) => {
    const ry = my + idx * eduRowH;
    if (idx < eduRows.length - 1) {
      doc.setDrawColor(241, 245, 249);
      doc.line(mainX, ry + eduRowH, mainX + mainW, ry + eduRowH);
    }
    setFont(false, 9.5);
    doc.setTextColor(...MUTED);
    doc.text(k, mainX + mainW - 3.5, ry + 5.8, { align: 'right' });
    setFont(true, 9.5);
    doc.setTextColor(...DARK);
    doc.text(v, mainX + 3.5, ry + 5.8, { align: 'left' });
  });
  my += eduRows.length * eduRowH + 4.5;

  // Section 3: Work Experience
  drawSectionHeader('الخبرة العملية', 'Work Experience');
  drawKeyValueGrid([
    ['مستوى الخبرة', exp],
    ['سنوات الخبرة', expYears],
  ]);

  // Section 4: Skills (hidden for male workers)
  if (!isMale) {
    drawSectionHeader('المهارات', 'Skills');
    const skillPairs: Array<[string, string]> = [
      ['الطبخ', levelToStars(worker?.cookingLevel || worker?.CookingLevel, isMale).label],
      ['التنظيف', levelToStars(worker?.cleaningLevel || worker?.CleaningLevel, isMale).label],
      ['الغسيل', levelToStars(worker?.washingLevel || worker?.WashingLevel, isMale).label],
      ['الكوي', levelToStars(worker?.ironingLevel || worker?.IroningLevel, isMale).label],
      ['رعاية الأطفال', levelToStars(worker?.childcareLevel || worker?.ChildcareLevel, isMale).label],
      ['رعاية الرضع', levelToStars(worker?.BabySitterLevel, isMale).label],
      ['رعاية كبار السن', levelToStars(worker?.elderlycareLevel || worker?.ElderlycareLevel, isMale).label],
      ['الخياطة', levelToStars(worker?.sewingLevel || worker?.SewingLevel, isMale).label],
    ];
    drawKeyValueGrid(skillPairs);
  }

  // Full picture if available and fits nicely above footer
  if (fullImg && my + 58 < H - 18) {
    const boxH = Math.min(62, H - 20 - my);
    doc.setFillColor(...SOFT);
    doc.setDrawColor(...BORDER);
    doc.roundedRect(mainX, my, mainW, boxH, 2.5, 2.5, 'FD');
    setFont(true, 9);
    doc.setTextColor(...MUTED);
    doc.text('صورة كاملة', mainX + mainW / 2, my + 5.5, { align: 'center' });
    drawFittedImage(doc, fullImg, mainX + 4, my + 7.5, mainW - 8, boxH - 9.5);
  }

  // ===== FOOTER =====
  const footerY = H - 12;
  doc.setDrawColor(...TEAL);
  doc.setLineWidth(0.6);
  doc.line(M, footerY - 4, W - M, footerY - 4);
  setFont(true, 9.5);
  doc.setTextColor(...TEAL);
  doc.text('شركة روائس للاستقدام', W - M, footerY + 1, { align: 'right' });
  setFont(false, 9);
  doc.setTextColor(...MUTED);
  doc.text(`رقم الملف: #${worker?.id || ''}`, W / 2, footerY + 1, { align: 'center' });
  doc.text(`تاريخ الإصدار: ${todayStr}`, M, footerY + 1, { align: 'left' });

  const safeName = workerName.trim().replace(/[^a-zA-Z0-9\u0600-\u06FF_-]+/g, '_');
  doc.save(`CV_${safeName}_${worker?.id || ''}.pdf`);
}
