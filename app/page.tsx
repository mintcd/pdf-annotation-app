import Dashboard from '../components/Dashboard.tsx';
import PdfDocumentPage from '../components/PdfDocumentPage.tsx';
import SyncRecoveryDialog from '../components/SyncRecoveryDialog.tsx';
import { AuthSyncProvider } from '../shell/sync/AuthSyncProvider.tsx';

type SearchParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? '' : value ?? '';
}

export const metadata = {
  title: 'PDF Annotation Studio',
};

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const resolved = { ...(await searchParams) };
  const url = first(resolved.url).trim();

  return (
    <AuthSyncProvider>
      <SyncRecoveryDialog />
      {url ? (
        <PdfDocumentPage
          url={url}
          initialAnnotationId={first(resolved.annotation).trim() || undefined}
        />
      ) : (
        <Dashboard />
      )}
    </AuthSyncProvider>
  );
}
