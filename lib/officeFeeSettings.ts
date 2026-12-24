import { DEFAULT_STAGES, TimelineStage } from './timelineStage';

export type WorkerFeeCategoryKey =
  | 'female_named'
  | 'female_unnamed'
  | 'male_named'
  | 'male_unnamed'
  | 'male_agency';

export interface WorkerFeeCategoryMeta {
  key: WorkerFeeCategoryKey;
  label: string;
  shortDesc: string;
  gender: 'female' | 'male';
}

export const WORKER_FEE_CATEGORIES: WorkerFeeCategoryMeta[] = [
  {
    key: 'female_named',
    label: 'نسائي معين',
    shortDesc: 'عاملة يطلبها العميل بالاسم / معينة مسبقاً',
    gender: 'female',
  },
  {
    key: 'female_unnamed',
    label: 'نسائي غير معين',
    shortDesc: 'عاملة غير معينة (حسب المواصفات / متاحة)',
    gender: 'female',
  },
  {
    key: 'male_named',
    label: 'رجالي معين',
    shortDesc: 'عامل يطلبه العميل بالاسم / معين مسبقاً',
    gender: 'male',
  },
  {
    key: 'male_unnamed',
    label: 'رجالي غير معين',
    shortDesc: 'عامل معروض من قبلنا ( لم يحدده العميل او المكتب الخارجي بالاسم )',
    gender: 'male',
  },
  {
    key: 'male_agency',
    label: 'رجالي وكالة رجالية',
    shortDesc: 'استقدام عامل رجالي معين ومعروف من قبل المكتب الخارجي / وليس من قبل العميل ',
    gender: 'male',
  },
];

export interface OfficeFeeMilestone {
  id: string;
  stageField: string;
  stageLabel: string;
  percentage: number;
}

export interface OfficeCategoryFeeSetting {
  category: WorkerFeeCategoryKey;
  enabled: boolean;
  totalFee: number;
  splitByReligion?: boolean;
  muslimFee?: number;
  nonMuslimFee?: number;
  milestones: OfficeFeeMilestone[];
}

export type WorkerReligionGroup = 'muslim' | 'non_muslim' | 'unknown';

export function classifyWorkerReligion(religion?: string | null): WorkerReligionGroup {
  const raw = String(religion || '').trim().toLowerCase();
  if (!raw) return 'unknown';

  // Explicit non-Muslim indicators MUST be checked BEFORE "مسلم" / "muslim"
  if (
    raw.includes('غير مسلم') ||
    raw.includes('غير مسل') ||
    raw.includes('non-muslim') ||
    raw.includes('non muslim') ||
    raw.includes('nonmuslim') ||
    raw.includes('not muslim') ||
    raw.includes('christian') ||
    raw.includes('مسيح') ||
    raw.includes('كاثوليك') ||
    raw.includes('catholic') ||
    raw.includes('أرثوذكس') ||
    raw.includes('ارثوذكس') ||
    raw.includes('orthodox') ||
    raw.includes('protestant') ||
    raw.includes('بروتستانت') ||
    raw.includes('hindu') ||
    raw.includes('هندوس') ||
    raw.includes('buddh') ||
    raw.includes('بوذ') ||
    raw.includes('أخرى') ||
    raw.includes('اخرى') ||
    raw.includes('other')
  ) {
    return 'non_muslim';
  }

  if (
    raw.includes('مسلم') ||
    raw.includes('إسلام') ||
    raw.includes('اسلام') ||
    raw.includes('muslim') ||
    raw.includes('moslem') ||
    raw.includes('islam')
  ) {
    return 'muslim';
  }

  // Any other non-empty religion string is non-Muslim
  return 'non_muslim';
}

export function resolveCategoryTotalFee(
  cat: OfficeCategoryFeeSetting | undefined | null,
  workerReligion?: string | null,
  gender: 'female' | 'male' = 'female'
): { totalFee: number; religionLabel: string | null } {
  if (!cat) return { totalFee: 0, religionLabel: null };
  if (!cat.splitByReligion) {
    return { totalFee: Math.max(0, Number(cat.totalFee) || 0), religionLabel: null };
  }

  const group = classifyWorkerReligion(workerReligion);
  if (group === 'muslim') {
    return {
      totalFee: Math.max(0, Number(cat.muslimFee) || 0),
      religionLabel: gender === 'female' ? 'مسلمة' : 'مسلم',
    };
  }
  if (group === 'non_muslim') {
    return {
      totalFee: Math.max(0, Number(cat.nonMuslimFee) || 0),
      religionLabel: gender === 'female' ? 'غير مسلمة' : 'غير مسلم',
    };
  }
  // Fallback if worker religion is completely missing
  const fallback =
    Number(cat.totalFee) > 0
      ? Number(cat.totalFee)
      : Number(cat.nonMuslimFee) > 0
        ? Number(cat.nonMuslimFee)
        : Number(cat.muslimFee) || 0;
  return { totalFee: Math.max(0, fallback), religionLabel: 'ديانة غير محددة' };
}

export interface OfficeFeeSettings {
  currency: 'USD';
  order: WorkerFeeCategoryKey[];
  categories: Record<WorkerFeeCategoryKey, OfficeCategoryFeeSetting>;
}

const DEFAULT_CATEGORY_ORDER: WorkerFeeCategoryKey[] = WORKER_FEE_CATEGORIES.map((c) => c.key);

export function createEmptyOfficeFeeSettings(): OfficeFeeSettings {
  const categories = {} as Record<WorkerFeeCategoryKey, OfficeCategoryFeeSetting>;
  for (const cat of WORKER_FEE_CATEGORIES) {
    categories[cat.key] = {
      category: cat.key,
      enabled: false,
      totalFee: 0,
      splitByReligion: false,
      muslimFee: 0,
      nonMuslimFee: 0,
      milestones: [],
    };
  }
  return {
    currency: 'USD',
    order: [...DEFAULT_CATEGORY_ORDER],
    categories,
  };
}

export function normalizeOfficeFeeSettings(raw: any): OfficeFeeSettings {
  const base = createEmptyOfficeFeeSettings();
  if (!raw || typeof raw !== 'object') return base;

  if (Array.isArray(raw.order)) {
    const validKeys = new Set<WorkerFeeCategoryKey>(DEFAULT_CATEGORY_ORDER);
    const seen = new Set<WorkerFeeCategoryKey>();
    const normalizedOrder: WorkerFeeCategoryKey[] = [];
    for (const k of raw.order) {
      if (validKeys.has(k) && !seen.has(k)) {
        seen.add(k);
        normalizedOrder.push(k);
      }
    }
    for (const k of DEFAULT_CATEGORY_ORDER) {
      if (!seen.has(k)) normalizedOrder.push(k);
    }
    base.order = normalizedOrder;
  }

  const rawCategories = raw.categories && typeof raw.categories === 'object' ? raw.categories : {};
  for (const cat of WORKER_FEE_CATEGORIES) {
    const incoming = rawCategories[cat.key];
    if (!incoming || typeof incoming !== 'object') continue;
    const milestones: OfficeFeeMilestone[] = Array.isArray(incoming.milestones)
      ? incoming.milestones
          .filter((m: any) => m && typeof m === 'object' && m.stageField)
          .map((m: any, idx: number) => ({
            id: typeof m.id === 'string' && m.id.trim() ? m.id : `${cat.key}_${idx}_${Date.now()}`,
            stageField: String(m.stageField),
            stageLabel: String(m.stageLabel || m.stageField),
            percentage: Number(m.percentage) || 0,
          }))
      : [];

    base.categories[cat.key] = {
      category: cat.key,
      enabled: Boolean(incoming.enabled),
      totalFee: Math.max(0, Number(incoming.totalFee) || 0),
      splitByReligion: Boolean(incoming.splitByReligion),
      muslimFee: Math.max(0, Number(incoming.muslimFee) || 0),
      nonMuslimFee: Math.max(0, Number(incoming.nonMuslimFee) || 0),
      milestones,
    };
  }
  return base;
}

export function resolveOfficeStages(customStages?: any): TimelineStage[] {
  if (Array.isArray(customStages) && customStages.length > 0) {
    return [...customStages]
      .filter((s: any) => s && s.field && s.label)
      .sort((a: any, b: any) => (Number(a.order) || 0) - (Number(b.order) || 0));
  }
  return DEFAULT_STAGES;
}

export function getMilestoneSumPercentage(milestones: OfficeFeeMilestone[]): number {
  const sum = milestones.reduce((acc, m) => acc + (Number(m.percentage) || 0), 0);
  return Math.round(sum * 100) / 100;
}

export const USD_TO_SAR_RATE = 3.75;

export function convertUsdToSar(usdAmount: number, rate: number = USD_TO_SAR_RATE): number {
  return Math.round((Number(usdAmount) || 0) * rate * 100) / 100;
}

export function calculateMilestoneUsdAmount(totalFee: number, percentage: number): number {
  return Math.round(((Number(totalFee) || 0) * (Number(percentage) || 0) / 100) * 100) / 100;
}

export function calculateMilestoneSarAmount(
  totalFee: number,
  percentage: number,
  rate: number = USD_TO_SAR_RATE
): number {
  return convertUsdToSar(calculateMilestoneUsdAmount(totalFee, percentage), rate);
}

export function validateOfficeFeeSettings(settings: OfficeFeeSettings): string | null {
  for (const meta of WORKER_FEE_CATEGORIES) {
    const cat = settings.categories[meta.key];
    if (!cat || !cat.enabled) continue;

    if (cat.splitByReligion) {
      const mFee = Number(cat.muslimFee);
      const nmFee = Number(cat.nonMuslimFee);
      if (isNaN(mFee) || mFee <= 0 || isNaN(nmFee) || nmFee <= 0) {
        return `يجب إدخال مبلغ رسوم أكبر من صفر لكل من المسلم وغير المسلم في فئة "${meta.label}"`;
      }
    } else if (Number(cat.totalFee) <= 0 || isNaN(Number(cat.totalFee))) {
      return `يجب إدخال مبلغ رسوم أكبر من صفر لفئة "${meta.label}"`;
    }
    if (!Array.isArray(cat.milestones) || cat.milestones.length === 0) {
      return `يجب إضافة مرحلة استحقاق واحدة على الأقل لفئة "${meta.label}"`;
    }
    for (const m of cat.milestones) {
      if (!m.stageField) {
        return `يرجى تحديد المرحلة لكل دفعة في فئة "${meta.label}"`;
      }
      if (Number(m.percentage) <= 0 || Number(m.percentage) > 100 || isNaN(Number(m.percentage))) {
        return `يجب أن تكون النسبة المئوية بين 1 و 100 لكل دفعة في فئة "${meta.label}"`;
      }
    }
    const sum = getMilestoneSumPercentage(cat.milestones);
    if (Math.abs(sum - 100) > 0.01) {
      return `مجموع نسب الاستحقاق لفئة "${meta.label}" يجب أن يساوي 100% (المجموع الحالي: ${sum}%)`;
    }
  }
  return null;
}
