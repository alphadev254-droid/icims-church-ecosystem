import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useRole } from '@/hooks/useRole';
import { useHasFeature } from '@/hooks/usePackageFeatures';
import { PACKAGE_FEATURES } from '@/lib/package-features';
import { apiErrorMessage } from '@/lib/api-error';
import { eventCertificates } from '@/services/event-certificates';
import { CertificateDownloadButton } from '@/components/events/CertificateDownloadButton';

type Target = { key: string; participantId?: string; ticketId?: string; present?: boolean };

export function useEventParticipantCertificates(eventId?: string | null) {
  const feature = useHasFeature(PACKAGE_FEATURES.EVENT_CERTIFICATES);
  const { hasPermission } = useRole();
  const canEdit = hasPermission('attendance:update');
  const canReadAttendance = hasPermission('attendance:read');
  const canDownload = canReadAttendance && hasPermission('event_certificates:download_any');
  const qc = useQueryClient();
  const [selectedDay, setSelectedDay] = useState('');
  const daysQuery = useQuery({
    queryKey: ['event-attendance-days', eventId], queryFn: () => eventCertificates.getDays(eventId!),
    enabled: Boolean(eventId && feature && canReadAttendance),
  });
  const certificates = useQuery({
    queryKey: ['issued-event-certificates', eventId], queryFn: () => eventCertificates.listIssued(eventId!),
    enabled: Boolean(eventId && feature && canDownload),
    refetchInterval: 30_000,
  });
  const days = daysQuery.data?.days ?? [];
  const today = daysQuery.data?.today ?? '';
  const availableDays = days.filter(value => value <= today);
  const day = days.includes(selectedDay) ? selectedDay : availableDays.at(-1);
  const certificateIds = useMemo(() => new Map(certificates.data?.map(item => [item.attendeeKey, item.id])), [certificates.data]);
  const checkIns = useMemo(() => new Set(daysQuery.data?.checkIns.filter(item => item.day === day).map(item => item.attendeeKey)), [daysQuery.data, day]);
  const markDay = useMutation({
    mutationFn: ({ target, present }: { target: Target; present: boolean }) => {
      if (!eventId || !day) throw new Error('Select an event day.');
      return eventCertificates.saveDay(eventId, { participantId: target.participantId, ticketId: target.ticketId }, day, present);
    },
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: ['event-attendance-days', eventId] }), qc.invalidateQueries({ queryKey: ['issued-event-certificates', eventId] })]),
    onError: error => toast.error(apiErrorMessage(error, 'Could not update daily attendance')),
  });
  const issueAt = daysQuery.data?.certificateIssueAt;
  const dayPicker = (days.length > 1 || issueAt) && <div className="max-w-sm space-y-2">
    {days.length > 1 && <div className="space-y-1">
    <Label>Review attendance by day</Label>
    <Select value={day} onValueChange={setSelectedDay}>
      <SelectTrigger aria-label="Event day"><SelectValue /></SelectTrigger>
      <SelectContent>{days.map(value => <SelectItem key={value} value={value}>{new Date(value).toLocaleDateString(undefined, { dateStyle: 'medium', timeZone: 'UTC' })}</SelectItem>)}</SelectContent>
    </Select>
    </div>}
    {issueAt && <p className="text-xs text-muted-foreground">
      {new Date(issueAt) > new Date()
        ? `Staff can download eligible certificates after the event ends. Automatic emails are scheduled after ${new Date(issueAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}. Review attendance before then.`
        : 'Certificates are awaiting automatic issuance.'}
    </p>}
  </div>;
  const showCertificates = Boolean(eventId && feature && canDownload);
  function dailyAttendance(target: Target) {
    if (!eventId || days.length < 2 || target.present === false) return null;
    return <label className="flex items-center gap-2 whitespace-nowrap text-xs">
        <Checkbox checked={checkIns.has(target.key)} disabled={!canEdit || !day || day > today || !!daysQuery.data?.finalizedAt || markDay.isPending}
          onCheckedChange={checked => markDay.mutate({ target, present: checked === true })} /> Present that day
    </label>;
  }
  function certificateAction(target: Target) {
    const id = certificateIds.get(target.key);
    if (!showCertificates) return null;
    if (id) return <CertificateDownloadButton path={`/events/${eventId}/certificates/${id}`} />;
    if (certificates.isError) return <button type="button" className="text-xs text-destructive underline" onClick={() => void certificates.refetch()}>Retry</button>;
    if (certificates.isLoading) return <span className="text-xs text-muted-foreground">Loading…</span>;
    if (issueAt && Date.now() < new Date(issueAt).getTime() - 3600000) return <span className="text-xs text-muted-foreground">After event ends</span>;
    return <span className="text-xs text-muted-foreground">{issueAt || daysQuery.data?.finalizedAt ? 'Not eligible' : 'Unavailable'}</span>;
  }
  return { dayPicker, dailyAttendance, certificateAction, showCertificates, day, availableDays };
}
