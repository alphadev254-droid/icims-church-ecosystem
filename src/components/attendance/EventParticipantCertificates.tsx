import { useMemo } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useRole } from '@/hooks/useRole';
import { useHasFeature } from '@/hooks/usePackageFeatures';
import { PACKAGE_FEATURES } from '@/lib/package-features';
import { downloadCertificate, eventCertificates } from '@/services/event-certificates';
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
    refetchInterval: 30_000,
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
  const attendanceIndex = useMemo(() => {
    const byAttendee = new Map<string, Map<string, string | null>>();
    for (const checkIn of daysQuery.data?.checkIns ?? []) {
      let dates = byAttendee.get(checkIn.attendeeKey);
      if (!dates) {
        dates = new Map();
        byAttendee.set(checkIn.attendeeKey, dates);
      }
      dates.set(checkIn.day, checkIn.checkedInAt ? new Date(checkIn.checkedInAt).toLocaleString() : null);
    }
    return byAttendee;
  }, [daysQuery.data]);
  const dayStatus = (target: Target, date: string) => {
    if (!daysQuery.data) return 'Unavailable';
    if (date > today) return 'Upcoming';
    return attendanceIndex.get(target.key)?.has(date) ? 'Present' : 'Absent';
  };
  const dayTime = (target: Target, date: string) => attendanceIndex.get(target.key)?.get(date) || '';
  const daysAttended = (target: Target) => attendanceIndex.get(target.key)?.size ?? 0;
  function dailyAttendance(target: Target, date: string) {
    const status = dayStatus(target, date);
    return <div className="whitespace-nowrap text-xs"><span className={status === 'Present' ? 'font-medium text-foreground' : 'text-muted-foreground'}>{status}</span>{status === 'Present' && <div className="mt-1 text-muted-foreground">{dayTime(target, date) || 'Time unavailable'}</div>}</div>;
  }
  function certificateStatus(target: Target) {
    if (certificateIds.has(target.key)) return 'Eligible';
    if (daysQuery.isLoading) return 'Loading…';
    if (daysQuery.isError) return 'Unavailable';
    const requiredDays = daysQuery.data?.certificateEligibility?.requiredDays;
    if (!requiredDays) return 'Unavailable';
    return daysAttended(target) >= requiredDays ? 'Eligible' : 'Not eligible';
  }
  const download = useMutation({ mutationFn: (id: string) => downloadCertificate(`/events/${eventId}/certificates/${id}`), onError: () => toast.error('Could not download this certificate.') });
  function certificateAction(target: Target) {
    const id = certificateIds.get(target.key);
    return <DropdownMenuItem disabled={!id || download.isPending} onSelect={() => { if (id) download.mutate(id); }}><Download className="mr-2 h-4 w-4" />Download certificate</DropdownMenuItem>;
  }
  return { certificateNotice, dailyAttendance, dayStatus, dayTime, daysAttended, days, certificateStatus, certificateAction, showCertificates, availableDays };
}
