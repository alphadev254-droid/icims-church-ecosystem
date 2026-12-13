import { useParams } from 'react-router-dom';
import { CertificateDownloadButton } from '@/components/events/CertificateDownloadButton';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export default function CertificateDownload() {
  const { token } = useParams();
  if (!token || !/^[a-f0-9]{64}$/.test(token)) {
    return <main className="mx-auto max-w-md px-4 py-16"><p>This certificate link is invalid.</p></main>;
  }
  return <main className="mx-auto max-w-md px-4 py-16">
    <Card>
      <CardHeader><CardTitle>Certificate of participation</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">Download your certificate as a PDF to save or print it.</p>
        <CertificateDownloadButton key={token} path={`/events/certificates/claim/${token}`} />
      </CardContent>
    </Card>
  </main>;
}
