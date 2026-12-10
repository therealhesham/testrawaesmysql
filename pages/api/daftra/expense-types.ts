import type { NextApiRequest, NextApiResponse } from 'next';
import axios from 'axios';

export interface DaftraExpenseType {
  id: string;
  code: string;
  name: string;
  mainAccountId: string;
  mainAccountName: string;
  mainAccountCode: string;
  requiresContract: boolean;
}

let cachedExpenseTypes: DaftraExpenseType[] | null = null;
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

function isRelevantExpenseAccount(acc: any): boolean {
  if (!acc || acc.is_suspended === 1 || acc.is_hidden === 1) return false;
  const code = String(acc.code || '').trim();
  const mainCode = String(acc.main_account?.code || '').trim();
  const parentCatIds = String(acc.parent_cat_ids || '');
  const catEntityType = String(acc.journal_cat?.entity_type || '').toLowerCase();

  // Exclude contract-specific sub-accounts (e.g. 5+ digit client/contract numbers under 11041)
  if (code === '11041' || code === '215002') return true;
  if (mainCode === '52' || mainCode === '55') return true;
  if (catEntityType === 'expenses' || parentCatIds.split(',').includes('43')) {
    // Only include leaf expense accounts (with 4+ digit codes)
    return code.length >= 4;
  }
  return false;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const subdomain = process.env.DAFTRA_SUBDOMAIN || req.body?.subdomain || req.query?.subdomain;
  const apiKey = process.env.DAFTRA_API_KEY || req.body?.apiKey || req.query?.apiKey;
  const forceRefresh = req.body?.forceRefresh === true || req.query?.forceRefresh === 'true';

  if (!subdomain || !apiKey) {
    return res.status(400).json({ message: 'Missing Daftra subdomain or apiKey' });
  }

  const now = Date.now();
  if (!forceRefresh && cachedExpenseTypes && now - lastCacheTime < CACHE_TTL_MS) {
    return res.status(200).json({ data: cachedExpenseTypes, fromCache: true });
  }

  try {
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
    const mapped: DaftraExpenseType[] = rawList
      .map((item: any) => item.JournalAccount || item)
      .filter(isRelevantExpenseAccount)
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
          requiresContract: determinesRequiresContract(code),
        };
      })
      .sort((a: DaftraExpenseType, b: DaftraExpenseType) =>
        a.code.localeCompare(b.code, undefined, { numeric: true })
      );

    if (mapped.length > 0) {
      cachedExpenseTypes = mapped;
      lastCacheTime = Date.now();
    }

    return res.status(200).json({ data: mapped, fromCache: false });
  } catch (error: any) {
    if (cachedExpenseTypes) {
      return res.status(200).json({ data: cachedExpenseTypes, fromCache: true, fallback: true });
    }
    console.error('Error fetching Daftra expense types:', error?.response?.data || error.message);
    return res.status(error?.response?.status || 500).json({
      message: 'فشل في جلب أنواع المصروفات من دفترة',
      error: error?.response?.data || error.message,
    });
  }
}
