import type { NextApiRequest, NextApiResponse } from 'next';
import axios from 'axios';
import { getSystemSetting, setSystemSetting } from 'lib/custodyBalanceMonitor';
import { checkAccountingPermission } from 'lib/accountingPermissions';

export const EXPENSE_TYPES_CONFIG_KEY = 'daftra_expense_types_config';

export interface ExpenseTypeOverride {
  hidden?: boolean;
  requiresContract?: boolean;
  customName?: string;
}

export interface DaftraExpenseTypesConfig {
  overrides: Record<string, ExpenseTypeOverride>;
  extraCodes: string[];
}

export interface DaftraExpenseType {
  id: string;
  code: string;
  name: string;
  originalName?: string;
  mainAccountId: string;
  mainAccountName: string;
  mainAccountCode: string;
  requiresContract: boolean;
  defaultRequiresContract?: boolean;
  hidden?: boolean;
  isExtra?: boolean;
}

interface RawDaftraAccount {
  id: string;
  code: string;
  name: string;
  mainAccountId: string;
  mainAccountName: string;
  mainAccountCode: string;
  parentCatIds: string;
  catEntityType: string;
  isSuspended: boolean;
  isHidden: boolean;
}

let cachedRawAccounts: RawDaftraAccount[] | null = null;
let lastCacheTime = 0;
const CACHE_TTL_MS = 5 * 60 * 1000;

const NO_CONTRACT_OPERATING_CODES = new Set(['55019', '55020']);

function determinesRequiresContract(code: string): boolean {
  const c = code.trim();
  if (!c) return false;
  if (c === '11041') return true;
  if (c.startsWith('55') && !NO_CONTRACT_OPERATING_CODES.has(c)) return true;
  return false;
}

function isRelevantExpenseAccount(acc: RawDaftraAccount): boolean {
  if (!acc || acc.isSuspended || acc.isHidden) return false;
  const code = acc.code;
  const mainCode = acc.mainAccountCode;

  if (code === '11041' || code === '215002') return true;
  if (mainCode === '52' || mainCode === '55') return true;
  if (acc.catEntityType === 'expenses' || acc.parentCatIds.split(',').includes('43')) {
    return code.length >= 4;
  }
  return false;
}

async function loadConfig(): Promise<DaftraExpenseTypesConfig> {
  try {
    const raw = await getSystemSetting(EXPENSE_TYPES_CONFIG_KEY);
    if (!raw) return { overrides: {}, extraCodes: [] };
    const parsed = JSON.parse(raw);
    return {
      overrides:
        parsed && typeof parsed.overrides === 'object' && parsed.overrides !== null
          ? parsed.overrides
          : {},
      extraCodes: Array.isArray(parsed?.extraCodes)
        ? parsed.extraCodes.map((c: any) => String(c || '').trim()).filter(Boolean)
        : [],
    };
  } catch {
    return { overrides: {}, extraCodes: [] };
  }
}

async function fetchRawDaftraAccounts(
  subdomain: string,
  apiKey: string,
  forceRefresh: boolean
): Promise<{ accounts: RawDaftraAccount[]; fromCache: boolean }> {
  const now = Date.now();
  if (!forceRefresh && cachedRawAccounts && now - lastCacheTime < CACHE_TTL_MS) {
    return { accounts: cachedRawAccounts, fromCache: true };
  }

  const response = await axios.get(
    `https://${subdomain}.daftra.com/v2/api/entity/journal_account/list?per_page=1000`,
    {
      headers: {
        Accept: 'application/json',
        APIKEY: apiKey,
      },
      timeout: 15000,
    }
  );

  const rawList = response.data?.data || [];
  const mapped: RawDaftraAccount[] = rawList
    .map((item: any) => item.JournalAccount || item)
    .filter((acc: any) => acc && acc.id && acc.code)
    .map((acc: any) => {
      const code = String(acc.code || '').trim();
      const mainName = acc.main_account?.name || (code === '11041' ? 'حساب رئيسي' : '');
      const mainCode = String(acc.main_account?.code || '').trim();
      return {
        id: String(acc.id),
        code,
        name: String(acc.name || '').trim(),
        mainAccountId: acc.main_account?.id ? String(acc.main_account.id) : '',
        mainAccountName: mainName,
        mainAccountCode: mainCode,
        parentCatIds: String(acc.parent_cat_ids || ''),
        catEntityType: String(acc.journal_cat?.entity_type || '').toLowerCase(),
        isSuspended: acc.is_suspended === 1,
        isHidden: acc.is_hidden === 1,
      };
    })
    .sort((a: RawDaftraAccount, b: RawDaftraAccount) =>
      a.code.localeCompare(b.code, undefined, { numeric: true })
    );

  if (mapped.length > 0) {
    cachedRawAccounts = mapped;
    lastCacheTime = Date.now();
  }

  return { accounts: mapped, fromCache: false };
}

function buildExpenseTypesList(
  rawAccounts: RawDaftraAccount[],
  config: DaftraExpenseTypesConfig,
  includeAll: boolean
): { data: DaftraExpenseType[]; allDaftraAccounts?: DaftraExpenseType[] } {
  const extraSet = new Set(config.extraCodes.map((c) => c.trim()));
  const selectedCodes = new Set<string>();
  const data: DaftraExpenseType[] = [];

  for (const acc of rawAccounts) {
    const isDefault = isRelevantExpenseAccount(acc);
    const isExtra = !isDefault && extraSet.has(acc.code);
    if (!isDefault && !isExtra) continue;

    selectedCodes.add(acc.code);
    const ov = config.overrides[acc.code] || config.overrides[acc.id] || {};
    const defaultReq = determinesRequiresContract(acc.code);
    const isHidden = Boolean(ov.hidden);

    if (!includeAll && isHidden) continue;

    data.push({
      id: acc.id,
      code: acc.code,
      name: ov.customName?.trim() || acc.name,
      originalName: acc.name,
      mainAccountId: acc.mainAccountId,
      mainAccountName: acc.mainAccountName,
      mainAccountCode: acc.mainAccountCode,
      requiresContract:
        typeof ov.requiresContract === 'boolean' ? ov.requiresContract : defaultReq,
      defaultRequiresContract: defaultReq,
      hidden: isHidden,
      isExtra,
    });
  }

  if (!includeAll) {
    return { data };
  }

  // جميع حسابات دفترة النشطة غير المضافة حالياً للقائمة حتى يتمكن المستخدم من إضافتها بضغطة
  const allDaftraAccounts: DaftraExpenseType[] = rawAccounts
    .filter((acc) => !acc.isSuspended && !acc.isHidden && !selectedCodes.has(acc.code))
    .map((acc) => ({
      id: acc.id,
      code: acc.code,
      name: acc.name,
      originalName: acc.name,
      mainAccountId: acc.mainAccountId,
      mainAccountName: acc.mainAccountName,
      mainAccountCode: acc.mainAccountCode,
      requiresContract: determinesRequiresContract(acc.code),
      defaultRequiresContract: determinesRequiresContract(acc.code),
      hidden: false,
      isExtra: false,
    }));

  return { data, allDaftraAccounts };
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const subdomain = process.env.DAFTRA_SUBDOMAIN || req.body?.subdomain || req.query?.subdomain;
  const apiKey = process.env.DAFTRA_API_KEY || req.body?.apiKey || req.query?.apiKey;

  if (!subdomain || !apiKey) {
    return res.status(400).json({ message: 'Missing Daftra subdomain or apiKey' });
  }

  // PUT — حفظ إعدادات قائمة أنواع المصروفات (إضافة حسابات من دفترة، تعديل إلزامية العقد، إخفاء/إظهار)
  if (req.method === 'PUT') {
    const perm = await checkAccountingPermission(req, 'إدارة قائمة أنواع المصروفات');
    if (!perm.allowed) {
      return res.status(perm.status).json({ message: perm.error || 'ليس لديك صلاحية تعديل قائمة أنواع المصروفات' });
    }
    try {
      const incoming = req.body?.config || req.body || {};
      const cleanOverrides: Record<string, ExpenseTypeOverride> = {};
      if (incoming.overrides && typeof incoming.overrides === 'object') {
        for (const [k, v] of Object.entries(incoming.overrides)) {
          const key = String(k || '').trim();
          if (!key || !v || typeof v !== 'object') continue;
          const ov = v as ExpenseTypeOverride;
          const entry: ExpenseTypeOverride = {};
          if (typeof ov.hidden === 'boolean') entry.hidden = ov.hidden;
          if (typeof ov.requiresContract === 'boolean') entry.requiresContract = ov.requiresContract;
          if (typeof ov.customName === 'string' && ov.customName.trim()) {
            entry.customName = ov.customName.trim();
          }
          if (Object.keys(entry).length > 0) {
            cleanOverrides[key] = entry;
          }
        }
      }

      const cleanExtraCodes: string[] = Array.isArray(incoming.extraCodes)
        ? Array.from(
            new Set(
              incoming.extraCodes
                .map((c: any) => String(c || '').trim())
                .filter(Boolean)
            )
          )
        : [];

      const nextConfig: DaftraExpenseTypesConfig = {
        overrides: cleanOverrides,
        extraCodes: cleanExtraCodes,
      };

      await setSystemSetting(EXPENSE_TYPES_CONFIG_KEY, JSON.stringify(nextConfig));

      const { accounts } = await fetchRawDaftraAccounts(subdomain, apiKey, false);
      const { data } = buildExpenseTypesList(accounts, nextConfig, false);

      return res.status(200).json({
        success: true,
        config: nextConfig,
        data,
      });
    } catch (error: any) {
      console.error('Error saving Daftra expense types config:', error);
      return res.status(500).json({
        message: 'فشل في حفظ إعدادات أنواع المصروفات',
        error: error?.message || 'Unknown error',
      });
    }
  }

  const forceRefresh = req.body?.forceRefresh === true || req.query?.forceRefresh === 'true';
  const includeAll = req.body?.includeAll === true || req.query?.includeAll === 'true';

  if (includeAll) {
    const perm = await checkAccountingPermission(req, 'إدارة قائمة أنواع المصروفات');
    if (!perm.allowed) {
      return res.status(perm.status).json({ message: perm.error || 'ليس لديك صلاحية إدارة قائمة أنواع المصروفات' });
    }
  }

  try {
    const [{ accounts, fromCache }, config] = await Promise.all([
      fetchRawDaftraAccounts(subdomain, apiKey, forceRefresh),
      loadConfig(),
    ]);

    const result = buildExpenseTypesList(accounts, config, includeAll);

    return res.status(200).json({
      data: result.data,
      ...(includeAll ? { allDaftraAccounts: result.allDaftraAccounts, config } : {}),
      fromCache,
    });
  } catch (error: any) {
    if (cachedRawAccounts) {
      const config = await loadConfig();
      const result = buildExpenseTypesList(cachedRawAccounts, config, includeAll);
      return res.status(200).json({
        data: result.data,
        ...(includeAll ? { allDaftraAccounts: result.allDaftraAccounts, config } : {}),
        fromCache: true,
        fallback: true,
      });
    }
    console.error('Error fetching Daftra expense types:', error?.response?.data || error.message);
    return res.status(error?.response?.status || 500).json({
      message: 'فشل في جلب أنواع المصروفات من دفترة',
      error: error?.response?.data || error.message,
    });
  }
}
