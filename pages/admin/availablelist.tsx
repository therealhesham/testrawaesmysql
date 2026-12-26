import type { GetServerSideProps } from 'next';

export default function AvailableListRedirect() {
  return null;
}

export const getServerSideProps: GetServerSideProps = async (context) => {
  const tab = context.query.tab === 'rental' ? '&tab=rental' : '';
  return {
    redirect: {
      destination: `/admin/fulllist?status=available${tab}`,
      permanent: false,
    },
  };
};
