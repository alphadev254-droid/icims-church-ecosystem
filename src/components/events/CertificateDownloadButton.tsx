import { useMutation, useQuery } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { downloadCertificate, eventCertificates } from '@/services/event-certificates';

export function CertificateDownloadButton({ path }: { path: string }) {
  const download = useMutation({
    mutationFn: () => downloadCertificate(path),
    onError: error => {
      if (!isExpiredCertificateLink(error)) toast.error('Could not download this certificate.');
    },
  });
  if (isExpiredCertificateLink(download.error)) {
    return <p role="alert" className="text-sm text-destructive">
      This certificate link has expired. Contact the event organizer for a copy.
    </p>;
  }
  return <Button variant="outline" size="sm" disabled={download.isPending} onClick={() => download.mutate()}>
    <Download className="mr-2 h-4 w-4" />{download.isPending ? 'Downloading…' : 'Download certificate'}
  </Button>;
}

function isExpiredCertificateLink(error: unknown) {
  return isAxiosError(error) && error.response?.status === 410;
}

export function OwnEventCertificate({ eventId }: { eventId: string }) {
  const { data } = useQuery({ queryKey: ['my-event-certificate', eventId], queryFn: () => eventCertificates.getOwn(eventId) });
  return data ? <CertificateDownloadButton path={`/events/${eventId}/my-certificate/${data.id}`} /> : null;
}
