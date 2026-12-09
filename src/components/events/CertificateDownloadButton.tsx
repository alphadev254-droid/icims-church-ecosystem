import { useMutation, useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { downloadCertificate, eventCertificates } from '@/services/event-certificates';

export function CertificateDownloadButton({ path }: { path: string }) {
  const download = useMutation({
    mutationFn: () => downloadCertificate(path),
    onError: () => toast.error('Could not download this certificate.'),
  });
  return <Button variant="outline" size="sm" disabled={download.isPending} onClick={() => download.mutate()}>
    <Download className="mr-2 h-4 w-4" />{download.isPending ? 'Downloading…' : 'Download certificate'}
  </Button>;
}

export function OwnEventCertificate({ eventId }: { eventId: string }) {
  const { data } = useQuery({ queryKey: ['my-event-certificate', eventId], queryFn: () => eventCertificates.getOwn(eventId) });
  return data ? <CertificateDownloadButton path={`/events/${eventId}/my-certificate/${data.id}`} /> : null;
}
