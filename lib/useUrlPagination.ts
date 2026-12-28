import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/router';

/**
 * مزامنة رقم الصفحة مع رابط المتصفح (?page=N) بدون إعادة تحميل (shallow routing)
 * بحيث عند الدخول لصفحة تفاصيل والرجوع للخلف (Back) يعود المستخدم لنفس الصفحة التي كان فيها.
 */
export function useUrlPage(initialDefault = 1) {
  const router = useRouter();
  const [page, setPage] = useState<number>(initialDefault);
  const [isUrlReady, setIsUrlReady] = useState<boolean>(false);
  const restoredRef = useRef(false);

  // استعادة رقم الصفحة من الرابط فور جاهزية الراوتر
  useEffect(() => {
    if (!router.isReady || restoredRef.current) return;
    restoredRef.current = true;
    const parsed = parseInt(String(router.query.page || ''), 10);
    if (Number.isFinite(parsed) && parsed > 1) {
      setPage(parsed);
    }
    setIsUrlReady(true);
  }, [router.isReady, router.query.page]);

  // تحديث الرابط عند تغيّر الصفحة بدون إعادة تحميل
  useEffect(() => {
    if (!router.isReady || !isUrlReady) return;
    const curUrlPage = router.query.page ? String(router.query.page) : undefined;
    const desiredUrlPage = page > 1 ? String(page) : undefined;
    if (curUrlPage === desiredUrlPage) return;

    const nextQuery: Record<string, any> = { ...router.query };
    if (desiredUrlPage) {
      nextQuery.page = desiredUrlPage;
    } else {
      delete nextQuery.page;
    }
    router.replace(
      { pathname: router.pathname, query: nextQuery },
      undefined,
      { shallow: true }
    );
  }, [page, router.isReady, isUrlReady]);

  return { page, setPage, isUrlReady };
}

/**
 * توليد أرقام الصفحات المختصرة مع النقاط (مثل: 1 ... 4 5 [6] 7 8 ... 26)
 * لمنع تمدد شريط الترقيم وخروجه خارج البطاقة عند وجود عدد كبير من الصفحات.
 */
export function getPaginationWindow(
  currentPage: number,
  totalPages: number
): Array<number | 'ellipsis-start' | 'ellipsis-end'> {
  const safeTotal = Math.max(1, Number(totalPages) || 1);
  const safeCurrent = Math.min(safeTotal, Math.max(1, Number(currentPage) || 1));
  if (safeTotal <= 7) {
    return Array.from({ length: safeTotal }, (_, i) => i + 1);
  }
  const items: Array<number | 'ellipsis-start' | 'ellipsis-end'> = [1];
  const start = Math.max(2, safeCurrent - 1);
  const end = Math.min(safeTotal - 1, safeCurrent + 1);

  if (start > 2) items.push('ellipsis-start');
  for (let i = start; i <= end; i++) items.push(i);
  if (end < safeTotal - 1) items.push('ellipsis-end');
  items.push(safeTotal);
  return items;
}
