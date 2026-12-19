import { useMemo } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useRole } from '@/hooks/useRole';
import { useHasFeature } from '@/hooks/usePackageFeatures';
import { PACKAGE_FEATURES } from '@/lib/package-features';
import { attendanceDayStatus, attendanceDayTime, downloadCertificate, eventCertificates } from '@/services/event-certificates';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { Download } from 'lucide-react';

type Target = { key: string; participantId?: string; ticketId?: string; present?: boolean };

export function useEventParticipantCertificates(eventId?: string | null) {
  const feature = useHasFeature(PACKAGE_FEATURES.EVENT_CERTIFICATES);
  const { hasPermission } = useRole();
  const canReadAttendance = hasPermission('attendance:read');
  const canDownload = canReadAttendance && hasPermission('event_certificates:download_any');
  const daysQuery = useQuery({
    queryKey: ['event-attendance-days', eventId], queryFn: () => eventCertificates.getDays(eventId!),
    enabled: Boolean(eventId && canReadAttendance),
  });
  const certificates = useQuery({
    queryKey: ['issued-event-certificates', eventId], queryFn: () => eventCertificates.listIssued(eventId!),
    enabled: Boolean(eventId && feature && canDownload),
    refetchInterval: 30_000,
  });
  const days = daysQuery.data?.days ?? [];
  const today = daysQuery.data?.today ?? '';
  const availableDays = days.filter(value => value <= today);
  const certificateIds = useMemo(() => new Map(certificates.data?.map(item => [item.attendeeKey, item.id])), [certificates.data]);
  const issueAt = daysQuery.data?.certificateIssueAt;
  const certificateNotice = issueAt && <div className="max-w-sm space-y-2">
    <p className="text-xs text-muted-foreground">
      {new Date(issueAt) > new Date()
        ? `Staff can download eligible certificates after the event ends. Automatic emails are scheduled after ${new Date(issueAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}. Review attendance before then.`
        : 'Certificates are awaiting automatic issuance.'}
    </p>
  </div>;
  const showCertificates = Boolean(eventId && feature && canDownload);
  const dayStatus = (target: Target, date: string) => attendanceDayStatus(daysQuery.data, target.key, date);
  const dayTime = (target: Target, date: string) => attendanceDayTime(daysQuery.data, target.key, date);
  const daysAttended = (target: Target) => days.filter(date => dayStatus(target, date) === 'Present').length;
  function dailyAttendance(target: Target, date: string) {
    const status = dayStatus(target, date);
    return <div className="whitespace-nowrap text-xs"><span className={status === 'Present' ? 'font-medium text-foreground' : 'text-muted-foreground'}>{status}</span>{status === 'Present' && <div className="mt-1 text-muted-foreground">{dayTime(target, date) ? `Recorded ${dayTime(target, date)}` : 'Time unavailable'}</div>}</div>;
  }
  function certificateStatus(target: Target) {
    if (certificateIds.has(target.key)) return 'Available';
    if (certificates.isError) return 'Unavailable';
    if (certificates.isLoading) return 'Loading…';
    if (issueAt && Date.now() < new Date(issueAt).getTime() - 3600000) return 'After event ends';
    return issueAt || daysQuery.data?.finalizedAt ? 'Not eligible' : 'Unavailable';
  }
  const download = useMutation({ mutationFn: (id: string) => downloadCertificate(`/events/${eventId}/certificates/${id}`), onError: () => toast.error('Could not download this certificate.') });
  function certificateAction(target: Target) {
    const id = certificateIds.get(target.key);
    return <DropdownMenuItem disabled={!id || download.isPending} onSelect={() => { if (id) download.mutate(id); }}><Download className="mr-2 h-4 w-4" />Download certificate</DropdownMenuItem>;
  }
  return { certificateNotice, dailyAttendance, dayStatus, dayTime, daysAttended, days, certificateStatus, certificateAction, showCertificates, availableDays };
}
