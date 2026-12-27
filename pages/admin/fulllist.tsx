import type { GetServerSidePropsContext } from 'next';
import { jwtDecode } from 'jwt-decode';
import prisma from 'lib/prisma';
import WorkersDirectoryPage from 'components/WorkersDirectoryPage';

interface Props {
  hasDeletePermission: boolean;
  uniqueCountries: string[];
  initialCounts: { recruitment: number; rental: number };
}

export default function FemaleWorkersPage({ hasDeletePermission, uniqueCountries, initialCounts }: Props) {
  return (
    <WorkersDirectoryPage
      genderMode="female"
      hasDeletePermission={hasDeletePermission}
      uniqueCountries={uniqueCountries}
      initialCounts={initialCounts}
    />
  );
}

const MALE_GENDERS = ['male', 'Male', 'MALE', 'm', 'M', 'ذكر', 'رجالي'];

export async function getServerSideProps(context: GetServerSidePropsContext) {
  try {
    const cookieHeader = context.req.headers.cookie || '';
    const cookies: Record<string, string> = {};
    cookieHeader.split(';').forEach((part) => {
      const idx = part.indexOf('=');
      if (idx > 0) {
        const k = part.slice(0, idx).trim();
        const v = part.slice(idx + 1).trim();
        try {
          cookies[k] = decodeURIComponent(v);
        } catch {
          cookies[k] = v;
        }
      }
    });

    let hasDeletePermission = false;
    const rawToken = cookies.authToken || cookies.token;
    if (rawToken) {
      try {
        const decoded = jwtDecode(rawToken) as any;
        if (decoded?.id) {
          const user = await prisma.user.findUnique({
            where: { id: Number(decoded.id) },
            include: { role: true },
          });
          const perms = (user?.role?.permissions as any) || {};
          const isOwner =
            String(user?.role?.name || '').toLowerCase() === 'owner' ||
            String(user?.role?.name || '') === 'مالك' ||
            Boolean(user?.admin);
          hasDeletePermission = isOwner || Boolean(perms?.['إدارة العاملات']?.['حذف']);
        }
      } catch {}
    }

    const FEMALE_GENDERS = ['female', 'Female', 'FEMALE', 'f', 'F', 'أنثى', 'انثى', 'نسائي'];
    const femaleWhere: any = {
      OR: [
        { gender: { in: FEMALE_GENDERS } },
        {
          AND: [
            { OR: [{ gender: null }, { gender: '' }] },
            {
              OR: [
                { professionId: null },
                { profession: { gender: null } },
                { profession: { gender: '' } },
                { profession: { gender: { notIn: MALE_GENDERS } } },
              ],
            },
          ],
        },
      ],
    };

    const [recruitment, rental, uniqueCountriesData] = await Promise.all([
      prisma.homemaid.count({ where: { ...femaleWhere, contractType: 'recruitment' } }),
      prisma.homemaid.count({ where: { ...femaleWhere, contractType: 'rental' } }),
      prisma.offices.findMany({
        select: { Country: true },
        distinct: ['Country'],
        where: { AND: [{ Country: { not: null } }, { Country: { not: '' } }] },
      }),
    ]);

    const uniqueCountries = uniqueCountriesData.map((o) => o.Country).filter(Boolean) as string[];

    return {
      props: {
        hasDeletePermission,
        uniqueCountries,
        initialCounts: { recruitment, rental },
      },
    };
  } catch (err) {
    console.error('FemaleWorkersPage SSR error:', err);
    return {
      props: {
        hasDeletePermission: false,
        uniqueCountries: [],
        initialCounts: { recruitment: 0, rental: 0 },
      },
    };
  }
}
