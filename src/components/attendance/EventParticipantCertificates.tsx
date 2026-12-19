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
import { attendanceDayStatus, downloadCertificate, eventCertificates } from '@/services/event-certificates';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { Download } from 'lucide-react';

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
  const day = availableDays.includes(selectedDay) ? selectedDay : availableDays.at(-1);
  const certificateIds = useMemo(() => new Map(certificates.data?.map(item => [item.attendeeKey, item.id])), [certificates.data]);
  const markDay = useMutation({
    mutationFn: ({ target, date, present }: { target: Target; date: string; present: boolean }) => {
      if (!eventId) throw new Error('Select an event.');
      return eventCertificates.saveDay(eventId, { participantId: target.participantId, ticketId: target.ticketId }, date, present);
    },
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: ['event-attendance-days', eventId] }), qc.invalidateQueries({ queryKey: ['issued-event-certificates', eventId] })]),
    onError: error => toast.error(apiErrorMessage(error, 'Could not update daily attendance')),
  });
  const issueAt = daysQuery.data?.certificateIssueAt;
  const dayPicker = (days.length > 1 || issueAt) && <div className="max-w-sm space-y-2">
    {days.length > 1 && <div className="space-y-1">
    <Label>Day for manual check-in</Label>
    <Select value={day} onValueChange={setSelectedDay}>
      <SelectTrigger aria-label="Event day"><SelectValue /></SelectTrigger>
    <SelectContent>{availableDays.map(value => <SelectItem key={value} value={value}>{new Date(value).toLocaleDateString(undefined, { dateStyle: 'medium', timeZone: 'UTC' })}</SelectItem>)}</SelectContent>
    </Select>
    </div>}
    {issueAt && <p className="text-xs text-muted-foreground">
      {new Date(issueAt) > new Date()
        ? `Staff can download eligible certificates after the event ends. Automatic emails are scheduled after ${new Date(issueAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}. Review attendance before then.`
        : 'Certificates are awaiting automatic issuance.'}
    </p>}
  </div>;
  const showCertificates = Boolean(eventId && feature && canDownload);
  const dayStatus = (target: Target, date: string) => attendanceDayStatus(daysQuery.data, target.key, date);
  const daysAttended = (target: Target) => days.filter(date => dayStatus(target, date) === 'Present').length;
  function dailyAttendance(target: Target, date: string) {
    const status = dayStatus(target, date);
    if (status === 'Upcoming') return <span className="text-xs text-muted-foreground">Upcoming</span>;
    return <label className="flex items-center gap-2 whitespace-nowrap text-xs">
        <Checkbox aria-label={`Attendance on ${date}`} checked={status === 'Present'} disabled={!canEdit || target.present === false || !!daysQuery.data?.finalizedAt || markDay.isPending}
          onCheckedChange={checked => markDay.mutate({ target, date, present: checked === true })} /> {status}
    </label>;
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
  return { dayPicker, dailyAttendance, dayStatus, daysAttended, days, certificateStatus, certificateAction, showCertificates, day, availableDays };
}
