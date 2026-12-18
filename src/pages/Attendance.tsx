import { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import { attendanceService, type AttendanceRecord } from '@/services/attendance';
import { eventsService } from '@/services/events';
import { servicesService } from '@/services/services';
import { sharedAccessService } from '@/services/sharedAccess';
import { churchesService } from '@/services/churches';
import { useRole } from '@/hooks/useRole';
import { useAuthStore } from '@/stores/authStore';
import { useHasFeature } from '@/hooks/usePackageFeatures';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { DateTimePicker } from '@/components/ui/date-time-picker';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Plus, ClipboardList, TrendingUp, Users, Trash2, Lock, Pencil, Link2, Copy, CalendarClock, Ban, XCircle, Power, QrCode, UserPlus, Eye, Camera, MoreHorizontal } from 'lucide-react';
import { ExportImportButtons } from '@/components/ExportImportButtons';
import { toast } from 'sonner';
import { STALE_TIME } from '@/lib/query-config';
import { dateTimeLocalToIso, toDateTimeLocalInputValue } from '@/lib/date-time';
import { EditAttendanceForm } from '@/components/attendance/EditAttendanceForm';
import { AttendanceQrDialog } from '@/components/attendance/AttendanceQrDialog';
import { AddAttendeesDialog } from '@/components/attendance/AddAttendeesDialog';
import { digitsInputProps, digitsOnly, sanitizeDigitsInput } from '@/lib/numeric-input';
import { ViewAttendanceDialog } from '@/components/attendance/ViewAttendanceDialog';
import { apiErrorMessage, isForbiddenError } from '@/lib/api-error';
import { PACKAGE_FEATURES } from '@/lib/package-features';
import { EventTicketAttendance, type TicketAttendanceEvent } from '@/components/attendance/EventTicketAttendance';

type AttendanceTarget = 'service' | 'event';
const HISTORY_PAGE_SIZE = 25;

export default function AttendancePage() {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [startQrOpen, setStartQrOpen] = useState(false);
  const [startMethodOpen, setStartMethodOpen] = useState(false);
  const [historyPage, setHistoryPage] = useState(1);
  const [rosterEvent, setRosterEvent] = useState<TicketAttendanceEvent | null>(null);
  const [selectedServiceId, setSelectedServiceId] = useState('');
  const [startQrEventId, setStartQrEventId] = useState('');
  const [startQrDate, setStartQrDate] = useState(() => toDateTimeLocalInputValue(new Date()));
  const [startQrUntil, setStartQrUntil] = useState('');
  const [editRecord, setEditRecord] = useState<any | null>(null);
  const [viewRecord, setViewRecord] = useState<any | null>(null);
  const [deleteRecord, setDeleteRecord] = useState<{ id: string; date: string; serviceType: string } | null>(null);
  const [qrRecord, setQrRecord] = useState<any | null>(null);
  const [addAttendeesRecord, setAddAttendeesRecord] = useState<any | null>(null);
  const [scannerLinkRecord, setScannerLinkRecord] = useState<any | null>(null);
  const [rowLinkMode, setRowLinkMode] = useState<'entry' | 'scanner'>('scanner');
  const [scannerLink, setScannerLink] = useState('');
  const [scannerLinkValidFrom, setScannerLinkValidFrom] = useState('');
  const [scannerLinkExpiresAt, setScannerLinkExpiresAt] = useState('');
  const [scannerLinkUsageLimit, setScannerLinkUsageLimit] = useState('');
  const [scannerLinkAccessCode, setScannerLinkAccessCode] = useState('');
  const [linksListOpen, setLinksListOpen] = useState(false);
  const [linkFilter, setLinkFilter] = useState<'all' | 'active' | 'expired' | 'entry' | 'scanner'>('all');
  const [deactivateLinkId, setDeactivateLinkId] = useState<string | null>(null);
  const [deleteLinkId, setDeleteLinkId] = useState<string | null>(null);
  const [activateLinkId, setActivateLinkId] = useState<string | null>(null);
  const [churchFilter, setChurchFilter] = useState('all');
  const [serviceTypeFilter, setServiceTypeFilter] = useState('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [appliedFilters, setAppliedFilters] = useState({ church: 'all', serviceType: 'all', startDate: '', endDate: '' });
  const { hasPermission } = useRole();
  const hasAttendanceFeature = useHasFeature('attendance_tracking');
  const hasEventAttendance = useHasFeature(PACKAGE_FEATURES.EVENT_ATTENDANCE);
  const hasEventReports = useHasFeature(PACKAGE_FEATURES.EVENT_REPORTS);
  const canCreate = hasPermission('attendance:create') && hasAttendanceFeature;
  const canViewRoster = hasEventReports && hasPermission('tickets:read');
  const user = useAuthStore(state => state.user);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedEventId = searchParams.get('eventId');
  const linkedServiceId = searchParams.get('serviceId');
  const linkedAttendanceMode = searchParams.get('mode');
  const attendanceTarget: AttendanceTarget = !linkedServiceId && (linkedEventId || searchParams.get('tab') === 'events') ? 'event' : 'service';
  const isEventAttendance = attendanceTarget === 'event';
  const canStartAttendance = canCreate && (!isEventAttendance || hasEventAttendance);

  const historyFilters = {
    kind: attendanceTarget,
    churchId: appliedFilters.church === 'all' ? undefined : appliedFilters.church,
    serviceType: isEventAttendance || appliedFilters.serviceType === 'all' ? undefined : appliedFilters.serviceType,
    startDate: appliedFilters.startDate || undefined,
    endDate: appliedFilters.endDate || undefined,
  };
  const { data: allRecords = [], isLoading, isError: historyError, refetch: refetchHistory } = useQuery({
    queryKey: ['attendance', historyFilters],
    queryFn: ({ signal }) => attendanceService.getHistory(historyFilters, signal),
    enabled: hasAttendanceFeature,
    staleTime: STALE_TIME.DEFAULT,
  });

  const { data: churches = [] } = useQuery({
    queryKey: ['churches-select'],
    queryFn: churchesService.getSelectable,
  });

  const { data: events = [], isLoading: eventsLoading, isError: eventsError, refetch: refetchEvents } = useQuery({
    queryKey: ['attendance-event-options'],
    queryFn: () => eventsService.getSimple({ status: 'all' }),
    enabled: hasAttendanceFeature && isEventAttendance,
  });
  const { data: linkedEvent } = useQuery({
    queryKey: ['attendance-event-option', linkedEventId],
    queryFn: async () => (await eventsService.getSimple({ status: 'all', eventId: linkedEventId! }))[0] ?? null,
    enabled: isEventAttendance && Boolean(linkedEventId) && !events.some(event => event.id === linkedEventId),
  });
  const { data: services = [], isLoading: servicesLoading, isError: servicesError, error: servicesQueryError, refetch: refetchServices } = useQuery({
    queryKey: ['services'],
    queryFn: () => servicesService.list(),
    enabled: hasAttendanceFeature,
  });
  const selectedService = services.find(service => service.id === selectedServiceId);
  const availableServices = services.filter(service => service.status !== 'cancelled' && !service.attendance);
  const serviceChurchNames = (service: typeof services[number]) => {
    const churches = [
      service.church,
      ...(service.linkedChurches || []).map((link: any) => link.church),
    ].filter(Boolean) as Array<{ id: string; name: string }>;
    return churches
      .filter((church, index, all) => all.findIndex(item => item.id === church.id) === index)
      .map(church => church.name)
      .join(', ');
  };
  useEffect(() => {
    if (!linkedEventId || !hasEventAttendance || !canCreate || !linkedAttendanceMode) return;
    setStartQrEventId(linkedEventId);
    setDialogOpen(linkedAttendanceMode !== 'qr');
    setStartQrOpen(linkedAttendanceMode === 'qr');
  }, [linkedEventId, linkedAttendanceMode, hasEventAttendance, canCreate]);
  useEffect(() => {
    if (!linkedServiceId || linkedEventId || !canCreate) return;
    setSelectedServiceId(linkedServiceId);
    setDialogOpen(linkedAttendanceMode !== 'qr');
    setStartQrOpen(linkedAttendanceMode === 'qr');
  }, [linkedServiceId, linkedEventId, linkedAttendanceMode, canCreate]);
  useEffect(() => setHistoryPage(1), [attendanceTarget, linkedEventId, appliedFilters]);

  const records = isEventAttendance && linkedEventId ? allRecords.filter(record => record.eventId === linkedEventId) : allRecords;
  const totalPages = Math.max(1, Math.ceil(records.length / HISTORY_PAGE_SIZE));
  const currentPage = Math.min(historyPage, totalPages);
  const pageRecords = records.slice((currentPage - 1) * HISTORY_PAGE_SIZE, currentPage * HISTORY_PAGE_SIZE);
  const visibleEvent = events.find(event => event.id === linkedEventId) ?? linkedEvent;
  const eventOptions = new Map<string, { id: string; title: string }>();
  for (const event of events) eventOptions.set(event.id, event);
  for (const record of allRecords) {
    if (record.event) eventOptions.set(record.event.id, record.event);
  }
  if (visibleEvent) eventOptions.set(visibleEvent.id, visibleEvent);
  const serviceTypes = Array.from(new Set([
    ...services.map(service => service.type || service.title),
    ...records.map(record => record.serviceType),
  ].filter(Boolean))).sort();

  const { data: myLinks = [] } = useQuery({
    queryKey: ['my-links'],
    queryFn: sharedAccessService.getMyLinks,
    staleTime: 30000,
  });

  const revokeLinkMutation = useMutation({
    mutationFn: sharedAccessService.revokeLink,
    onSuccess: () => {
      toast.success('Link deactivated');
      qc.invalidateQueries({ queryKey: ['my-links'] });
      setDeactivateLinkId(null);
    },
    onError: (err: any) => toast.error(err.response?.data?.message || 'Failed to deactivate link'),
  });

  const activateLinkMutation = useMutation({
    mutationFn: sharedAccessService.activateLink,
    onSuccess: () => {
      toast.success('Link activated');
      qc.invalidateQueries({ queryKey: ['my-links'] });
      setActivateLinkId(null);
    },
    onError: (err: any) => toast.error(err.response?.data?.message || 'Failed to activate link'),
  });

  const deleteLinkMutation = useMutation({
    mutationFn: sharedAccessService.deleteLink,
    onSuccess: () => {
      toast.success('Link permanently deleted');
      qc.invalidateQueries({ queryKey: ['my-links'] });
      setDeleteLinkId(null);
    },
    onError: (err: any) => toast.error(err.response?.data?.message || 'Failed to delete link'),
  });

  const createAttendanceMutation = useMutation({
    mutationFn: attendanceService.create,
    onSuccess: (record, request) => {
      toast.success('Manual attendance started');
      qc.invalidateQueries({ queryKey: ['attendance'] });
      qc.invalidateQueries({ queryKey: ['services'] });
      setDialogOpen(false);
      if (request.eventId) {
        const event = startEvents.find(option => option.id === request.eventId);
        if (event?.requiresTicket && canViewRoster) setRosterEvent({ ...event, attendanceId: record.id });
        else navigate(`/dashboard/attendance/${record.id}`);
      } else if (canUpdate) setAddAttendeesRecord(record);
    },
    onError: (err: any) => toast.error(err.response?.data?.message || 'Failed to record attendance'),
  });

  const startQrMutation = useMutation({
    mutationFn: attendanceService.startQr,
    onSuccess: (record) => {
      toast.success('QR attendance started');
      qc.invalidateQueries({ queryKey: ['attendance'] });
      qc.invalidateQueries({ queryKey: ['services'] });
      setStartQrOpen(false);
      if (record.eventId && canUpdate) navigate(`/dashboard/attendance/${record.id}/scan`);
      else setQrRecord(record);
    },
    onError: (err: any) => toast.error(err.response?.data?.message || 'Failed to start QR attendance'),
  });

  const updateAttendanceMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => attendanceService.update(id, data),
    onSuccess: () => {
      toast.success('Attendance updated');
      qc.invalidateQueries({ queryKey: ['attendance'] });
      setEditRecord(null);
    },
    onError: (err: any) => toast.error(err.response?.data?.message || 'Failed to update attendance'),
  });

  const deleteMutation = useMutation({
    mutationFn: attendanceService.delete,
    onSuccess: () => {
      toast.success('Record deleted');
      qc.invalidateQueries({ queryKey: ['attendance'] });
      qc.invalidateQueries({ queryKey: ['services'] });
      setDeleteRecord(null);
    },
    onError: (err: any) => toast.error(err.response?.data?.message || 'Failed to delete'),
  });

  const generateScannerLinkMutation = useMutation({
    mutationFn: ({ attendanceId, payload, mode }: { attendanceId: string; payload: any; mode: 'entry' | 'scanner' }) => (
      mode === 'scanner'
        ? sharedAccessService.generateScannerLink(attendanceId, payload)
        : sharedAccessService.generateEntryLink(attendanceId, payload)
    ),
    onSuccess: (link, variables) => {
      toast.success(variables.mode === 'scanner' ? 'Scanner link generated' : 'Attendance link generated');
      setScannerLink(`${window.location.origin}/attendance/${variables.mode === 'scanner' ? 'scan' : 'enter'}/${link.token}`);
      qc.invalidateQueries({ queryKey: ['attendance'] });
      qc.invalidateQueries({ queryKey: ['my-links'] });
    },
    onError: (err: any) => toast.error(err.response?.data?.message || 'Failed to generate link'),
  });
  const canUpdate = hasPermission('attendance:update') && hasAttendanceFeature;
  const canDelete = hasPermission('attendance:update') && hasAttendanceFeature;
  const servicePickerStatus = servicesLoading ? (
    <p className="text-xs text-muted-foreground">Loading services...</p>
  ) : servicesError ? (
    <div className="space-y-1 text-xs text-destructive">
      <p>{apiErrorMessage(servicesQueryError, 'Could not load services.')}</p>
      {isForbiddenError(servicesQueryError) ? (
        <p className="text-muted-foreground">If access was just granted, sign out and sign back in to refresh your session.</p>
      ) : <Button type="button" size="sm" variant="outline" onClick={() => refetchServices()}>Retry</Button>}
    </div>
  ) : !availableServices.length ? (
    <p className="text-xs text-muted-foreground">
      {services.length ? 'All services already have attendance or are cancelled.' : 'No services have been created yet.'}{' '}
      <Link to="/dashboard/services" className="font-medium text-primary underline" onClick={() => { setDialogOpen(false); setStartQrOpen(false); }}>Create a service</Link> to start attendance.
    </p>
  ) : null;

  const startEvents = [...events, ...(linkedEvent ? [linkedEvent] : [])]
    .filter(event => event.status !== 'cancelled');
  const selectedEvent = startEvents.find(event => event.id === startQrEventId);
  const targetReady = isEventAttendance
    ? hasEventAttendance && Boolean(selectedEvent)
    : availableServices.some(service => service.id === selectedServiceId);

  function openAttendanceStart(mode: 'manual' | 'qr') {
    setSelectedServiceId('');
    setStartQrEventId(linkedEventId ?? '');
    setStartQrDate(toDateTimeLocalInputValue(new Date()));
    setStartQrUntil('');
    setDialogOpen(mode === 'manual');
    setStartQrOpen(mode === 'qr');
  }

  function renderAttendanceTarget(mode: 'manual' | 'qr', disabled: boolean) {
    const activityId = `${mode}-attendance-activity`;
    return (
      <>
        {isEventAttendance ? (
          <div className="space-y-1.5">
            <Label htmlFor={activityId}>Event</Label>
            <Select value={startQrEventId} onValueChange={setStartQrEventId} disabled={disabled || !startEvents.length}>
              <SelectTrigger id={activityId}><SelectValue placeholder="Select an event" /></SelectTrigger>
              <SelectContent>
                {startEvents.map(event => <SelectItem key={event.id} value={event.id}>{event.title} · {event.date.slice(0, 10)}</SelectItem>)}
              </SelectContent>
            </Select>
            {eventsLoading && <p className="text-xs text-muted-foreground" role="status">Loading events…</p>}
            {eventsError && <Button type="button" size="sm" variant="outline" onClick={() => void refetchEvents()}>Retry loading events</Button>}
            {!eventsLoading && !eventsError && !startEvents.length && <p className="text-xs text-muted-foreground">No published events are available.</p>}
          </div>
        ) : (
          <div className="space-y-1.5">
            <Label htmlFor={activityId}>Service</Label>
            <Select value={selectedServiceId} onValueChange={setSelectedServiceId} disabled={disabled || !availableServices.length}>
              <SelectTrigger id={activityId}><SelectValue placeholder="Select a scheduled service" /></SelectTrigger>
              <SelectContent>
                {availableServices.map(service => (
                  <SelectItem key={service.id} value={service.id}>{service.title} · {serviceChurchNames(service) || service.church?.name} · {new Date(service.startsAt).toLocaleString()}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {servicePickerStatus}
          </div>
        )}
      </>
    );
  }

  function selectEventFilter(eventId: string) {
    setHistoryPage(1);
    setSearchParams(eventId ? { tab: 'events', eventId } : { tab: 'events' });
  }

  if (!hasAttendanceFeature) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="font-heading text-2xl font-bold">Attendance</h1>
          <p className="text-sm text-muted-foreground">Track service attendance</p>
        </div>
        <Alert className="border-amber-200 bg-amber-50">
          <Lock className="h-4 w-4 text-amber-600" />
          <AlertDescription className="text-amber-800">
            Attendance Tracking is not available in your current package.{' '}
            <Link to="/dashboard/packages" className="font-medium underline">Upgrade now</Link>
            {' '}to unlock attendance tracking features.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  const totalRecords = records.length;
  const activityLabel = isEventAttendance ? 'Event' : 'Service';
  const totalAttendees = records.reduce((s, r) => s + r.totalAttendees, 0);
  const savedRecords = records.filter(record => record.source !== 'ticket_roster');
  const ticketOnlyRecords = totalRecords - savedRecords.length;
  const getVisitorCount = (record: AttendanceRecord) => record.trueVisitors ?? record.newVisitors ?? 0;
  const getMinistryMemberGuestCount = (record: AttendanceRecord) => record.ministryMemberGuests ?? 0;
  const getFirstTimeVisitorCount = (record: AttendanceRecord) => record.firstTimeVisitors ?? 0;
  const totalVisitors = savedRecords.reduce((s, r) => s + getVisitorCount(r), 0);
  const totalMinistryMemberGuests = savedRecords.reduce((s, r) => s + getMinistryMemberGuestCount(r), 0);
  const totalNewConverts = savedRecords.reduce((s, r) => s + (r.newConverts ?? 0), 0);
  const totalFirstTimeVisitors = savedRecords.reduce((s, r) => s + getFirstTimeVisitorCount(r), 0);
  const avgAttendance = totalRecords ? Math.round(totalAttendees / totalRecords) : 0;
  const summaryAvailable = !isLoading && !historyError;
  const breakdownAvailable = summaryAvailable && (ticketOnlyRecords === 0 || savedRecords.length > 0);
  const attendanceLinks = myLinks.filter(link => {
    if (link.type !== 'attendance' && link.type !== 'attendance_scanner') return false;
    if (isEventAttendance) return link.attendance?.some(record => linkedEventId ? record.eventId === linkedEventId : Boolean(record.eventId));
    return !link.attendance?.length || link.attendance.some(record => !record.eventId);
  });
  const filteredAttendanceLinks = attendanceLinks.filter((link: any) => {
    const expired = link.expiresAt ? new Date(link.expiresAt).getTime() < Date.now() : false;
    if (linkFilter === 'active') return link.isActive && !expired;
    if (linkFilter === 'expired') return expired;
    if (linkFilter === 'entry') return link.type === 'attendance';
    if (linkFilter === 'scanner') return link.type === 'attendance_scanner';
    return true;
  });

  return (
    <Tabs className="space-y-6" value={attendanceTarget} onValueChange={value => setSearchParams(value === 'event' ? { tab: 'events' } : {})}>
      <div className="space-y-4">
        <h1 className="font-heading text-2xl font-bold">Attendance</h1>
          <TabsList className="grid w-full grid-cols-2 sm:w-auto sm:inline-grid">
            <TabsTrigger value="service" className="text-xs sm:text-sm">Service Attendance</TabsTrigger>
            <TabsTrigger value="event" className="text-xs sm:text-sm">Event Attendance</TabsTrigger>
          </TabsList>
      </div>
      <TabsContent value={attendanceTarget} className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {isLoading ? 'Loading attendance records…' : historyError ? 'Attendance records could not be loaded.' : `${totalRecords} ${activityLabel.toLowerCase()} attendance ${totalRecords === 1 ? 'record' : 'records'}`}
        </p>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:justify-end">
          <ExportImportButtons
            data={records.map(r => ({
              date: new Date(r.date).toLocaleDateString(),
              church: (r as any).church?.name || '',
              activity: r.event?.title || r.service?.title || r.serviceType,
              totalAttendees: r.totalAttendees,
              ...(isEventAttendance ? { source: r.source === 'ticket_roster' ? 'Ticket check-ins' : 'Attendance record' } : {}),
              ...(r.source !== 'ticket_roster' ? {
                male: r.maleCount ?? 0,
                female: r.femaleCount ?? 0,
                children: r.children ?? 0,
                youth: r.youth ?? 0,
                youngAdults: r.youngAdults ?? 0,
                adults: r.adults ?? 0,
                seniors: r.seniors ?? 0,
                visitors: r.trueVisitors ?? r.newVisitors ?? 0,
                firstTimeVisitors: r.firstTimeVisitors ?? 0,
                ministryMemberGuests: r.ministryMemberGuests ?? 0,
                newConverts: r.newConverts ?? 0,
              } : {}),
              notes: r.notes || '',
            }))}
            filename={`${activityLabel.toLowerCase()}-attendance`}
            headers={[
              { label: 'Date', key: 'date' },
              { label: 'Church', key: 'church' },
              { label: activityLabel, key: 'activity' },
              { label: 'Total Attendees', key: 'totalAttendees' },
              ...(isEventAttendance ? [{ label: 'Source', key: 'source' }] : []),
              { label: 'Male', key: 'male' },
              { label: 'Female', key: 'female' },
              { label: 'Children (0-12)', key: 'children' },
              { label: 'Youth (13-17)', key: 'youth' },
              { label: 'Young Adults (18-35)', key: 'youngAdults' },
              { label: 'Adults (36-59)', key: 'adults' },
              { label: 'Seniors (60+)', key: 'seniors' },
              { label: 'External Visitors', key: 'visitors' },
              { label: 'First Time Visitors', key: 'firstTimeVisitors' },
              { label: 'Ministry Member Guests', key: 'ministryMemberGuests' },
              { label: 'New Converts', key: 'newConverts' },
              { label: 'Notes', key: 'notes' },
            ]}
            pdfTitle={`${activityLabel} Attendance Report`}
          />
          {canStartAttendance && (
            <Button
              className="w-full gap-2 bg-accent text-accent-foreground hover:bg-accent/90 sm:w-auto"
              onClick={() => setStartMethodOpen(true)}
            >
              <Plus className="h-4 w-4" /> Start {activityLabel.toLowerCase()} attendance
            </Button>
          )}
          <Dialog open={startMethodOpen && canStartAttendance} onOpenChange={setStartMethodOpen}>
            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle>Start {activityLabel.toLowerCase()} attendance</DialogTitle>
                <DialogDescription>Choose how you want to record attendance.</DialogDescription>
              </DialogHeader>
              <div className="grid gap-3">
                <Button variant="outline" className="h-auto w-full justify-start gap-3 whitespace-normal px-4 py-4 text-left"
                  onClick={() => { setStartMethodOpen(false); openAttendanceStart('qr'); }}>
                  <QrCode className="h-5 w-5 shrink-0" />
                  <span className="space-y-1"><span className="block font-medium">QR check-in</span><span className="block text-xs font-normal text-muted-foreground">Use a camera to scan QR codes or let attendees check in using the session QR code.</span></span>
                </Button>
                <Button variant="outline" className="h-auto w-full justify-start gap-3 whitespace-normal px-4 py-4 text-left"
                  onClick={() => { setStartMethodOpen(false); openAttendanceStart('manual'); }}>
                  <ClipboardList className="h-5 w-5 shrink-0" />
                  <span className="space-y-1"><span className="block font-medium">Manual check-in</span><span className="block text-xs font-normal text-muted-foreground">{isEventAttendance ? 'Find registered attendees in the ticket roster or add walk-in attendees.' : 'Search for members and add guests to the attendance record yourself.'}</span></span>
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6 sm:gap-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground sm:text-sm">{isEventAttendance ? 'Total Attendance' : 'Attendance Records'}</CardTitle>
            <ClipboardList className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent><div className="font-heading text-xl font-bold sm:text-2xl">{summaryAvailable ? (isEventAttendance ? totalAttendees : totalRecords) : '—'}</div></CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground sm:text-sm">{isEventAttendance ? 'Average per Record' : 'Avg. Attendance'}</CardTitle>
            <Users className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent><div className="font-heading text-xl font-bold sm:text-2xl">{summaryAvailable ? avgAttendance : '—'}</div></CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground sm:text-sm">External Visitors</CardTitle>
            <TrendingUp className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent><div className="font-heading text-xl font-bold sm:text-2xl">{breakdownAvailable ? totalVisitors : '—'}</div></CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground sm:text-sm">Ministry Member Guests</CardTitle>
            <Users className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent><div className="font-heading text-xl font-bold sm:text-2xl">{breakdownAvailable ? totalMinistryMemberGuests : '—'}</div></CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground sm:text-sm">New Converts</CardTitle>
            <UserPlus className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent><div className="font-heading text-xl font-bold sm:text-2xl">{breakdownAvailable ? totalNewConverts : '—'}</div></CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground sm:text-sm">First Time Visitors</CardTitle>
            <UserPlus className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent><div className="font-heading text-xl font-bold sm:text-2xl">{breakdownAvailable ? totalFirstTimeVisitors : '—'}</div></CardContent>
        </Card>
      </div>

      {ticketOnlyRecords > 0 && (
        <p className="text-xs text-muted-foreground">
          Total and average attendance include {ticketOnlyRecords} {ticketOnlyRecords === 1 ? 'event with' : 'events with'} ticket check-ins only. Visitor and convert totals come from saved attendance records.
        </p>
      )}

      {/* Links Management */}
      {canCreate && (
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Link2 className="h-4 w-4 text-muted-foreground" />
                Shared Attendance Links
              </CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                Manage attendance entry and scanner links created from row actions.
              </p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="self-start sm:self-auto"
              onClick={() => setLinksListOpen(!linksListOpen)}
            >
              {linksListOpen ? 'Hide' : `Show (${attendanceLinks.length})`}
            </Button>
          </CardHeader>
          {linksListOpen && (
            <CardContent className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {[
                  ['all', 'All'],
                  ['active', 'Active'],
                  ['expired', 'Expired'],
                  ['entry', 'Manual Entry'],
                  ['scanner', 'Scanner'],
                ].map(([value, label]) => (
                  <Button
                    key={value}
                    type="button"
                    size="sm"
                    variant={linkFilter === value ? 'default' : 'outline'}
                    className="h-8 text-xs"
                    onClick={() => setLinkFilter(value as typeof linkFilter)}
                  >
                    {label}
                  </Button>
                ))}
              </div>
              {attendanceLinks.length === 0 ? (
                <p className="py-4 text-center text-sm text-muted-foreground">
                  No shared attendance links yet. Open a row&apos;s Actions menu and choose Link to create one.
                </p>
              ) : filteredAttendanceLinks.length === 0 ? (
                <p className="py-4 text-center text-sm text-muted-foreground">No links match this filter.</p>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Service / Attendance</TableHead>
                        <TableHead>Church</TableHead>
                        <TableHead className="hidden sm:table-cell">Type</TableHead>
                        <TableHead className="hidden md:table-cell">Expires</TableHead>
                        <TableHead className="hidden sm:table-cell">Uses</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredAttendanceLinks.map((link: any) => {
                        const expired = link.expiresAt ? new Date(link.expiresAt).getTime() < Date.now() : false;
                        const statusLabel = expired ? 'Expired' : link.isActive ? 'Active' : 'Disabled';
                        const statusVariant = expired || !link.isActive ? 'secondary' : 'default';
                        const typeLabel = link.type === 'attendance_scanner' ? 'Scanner Link' : 'Manual Entry Link';
                        return (
                          <TableRow key={link.id}>
                            <TableCell className="text-sm">
                              <div className="font-medium">{link.serviceType || 'Attendance'}</div>
                              <div className="text-xs text-muted-foreground sm:hidden">{typeLabel}</div>
                            </TableCell>
                            <TableCell className="text-sm">{link.church?.name || '—'}</TableCell>
                            <TableCell className="hidden text-sm text-muted-foreground sm:table-cell">{typeLabel}</TableCell>
                            <TableCell className="hidden text-sm text-muted-foreground md:table-cell">
                              {link.expiresAt ? new Date(link.expiresAt).toLocaleDateString() : 'No expiry'}
                            </TableCell>
                            <TableCell className="hidden text-sm sm:table-cell">
                              {link.useCount}{link.usageLimit ? `/${link.usageLimit}` : ''}
                            </TableCell>
                            <TableCell>
                              <Badge variant={statusVariant as any} className="text-xs">{statusLabel}</Badge>
                            </TableCell>
                            <TableCell className="text-right">
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button variant="outline" size="sm" className="h-8 gap-1.5 px-2.5">
                                    <MoreHorizontal className="h-4 w-4" />
                                    Actions
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-40">
                                  <DropdownMenuItem onClick={() => { navigator.clipboard.writeText(link.url); toast.success('Link copied'); }}>
                                    <Copy className="mr-2 h-4 w-4" />
                                    Copy
                                  </DropdownMenuItem>
                                  <DropdownMenuItem onClick={() => window.open(link.url, '_blank', 'noopener,noreferrer')}>
                                    <Link2 className="mr-2 h-4 w-4" />
                                    Open
                                  </DropdownMenuItem>
                                  {link.isActive ? (
                                    <DropdownMenuItem onClick={() => setDeactivateLinkId(link.id)}>
                                      <Ban className="mr-2 h-4 w-4" />
                                      Disable
                                    </DropdownMenuItem>
                                  ) : (
                                    <DropdownMenuItem onClick={() => setActivateLinkId(link.id)}>
                                      <Power className="mr-2 h-4 w-4" />
                                      Enable
                                    </DropdownMenuItem>
                                  )}
                                  <DropdownMenuItem onClick={() => setDeleteLinkId(link.id)} className="text-destructive focus:text-destructive">
                                    <XCircle className="mr-2 h-4 w-4" />
                                    Delete
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          )}
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Filters</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
              <div className="min-w-0">
                <Label className="text-sm">Filter by Church</Label>
                <Select value={churchFilter} onValueChange={setChurchFilter}>
                  <SelectTrigger><SelectValue placeholder="All Churches" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Churches</SelectItem>
                    {churches.map((church: any) => (
                      <SelectItem key={church.id} value={church.id}>{church.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {isEventAttendance ? (
                <div className="min-w-0">
                  <Label htmlFor="attendance-event-filter" className="text-sm">Filter by Event</Label>
                  <Select value={linkedEventId || 'all'} onValueChange={value => selectEventFilter(value === 'all' ? '' : value)}>
                    <SelectTrigger id="attendance-event-filter"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Events</SelectItem>
                      {linkedEventId && !eventOptions.has(linkedEventId) && <SelectItem value={linkedEventId}>Selected event</SelectItem>}
                      {[...eventOptions.values()].map(event => <SelectItem key={event.id} value={event.id}>{event.title}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              ) : <div className="min-w-0">
                <Label className="text-sm">Filter by Service Type</Label>
                <Select value={serviceTypeFilter} onValueChange={setServiceTypeFilter}>
                  <SelectTrigger><SelectValue placeholder="All Service Types" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Service Types</SelectItem>
                    {serviceTypes.map(type => <SelectItem key={type} value={type}>{type}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>}
              <div className="min-w-0">
                <Label className="text-sm">Start Date</Label>
                <Input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} />
              </div>
              <div className="min-w-0">
                <Label className="text-sm">End Date</Label>
                <Input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:flex">
              <Button 
                onClick={() => setAppliedFilters({ church: churchFilter, serviceType: serviceTypeFilter, startDate, endDate })}
                className="bg-accent text-accent-foreground hover:bg-accent/90"
              >
                Apply Filters
              </Button>
              <Button 
                variant="outline"
                onClick={() => {
                  setChurchFilter('all');
                  setServiceTypeFilter('all');
                  setStartDate('');
                  setEndDate('');
                  setAppliedFilters({ church: 'all', serviceType: 'all', startDate: '', endDate: '' });
                  if (linkedEventId) selectEventFilter('');
                }}
              >
                Clear Filters
              </Button>
              {visibleEvent?.requiresTicket && canViewRoster && (
                <Button variant="outline" onClick={() => setRosterEvent(visibleEvent)}>Ticket Roster</Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="flex items-center justify-center py-12">
              <div className="h-6 w-6 animate-spin rounded-full border-4 border-accent border-t-transparent" />
            </div>
          ) : historyError ? (
            <div className="space-y-2 p-6 text-center">
              <p className="text-sm text-muted-foreground">Could not load the {activityLabel.toLowerCase()} attendance history.</p>
              <Button variant="outline" onClick={() => void refetchHistory()}>Retry</Button>
            </div>
          ) : (
            <>
            <div className="w-full overflow-x-auto">
            <Table className="min-w-[1360px]">
              <TableHeader>
                <TableRow>
                  <TableHead className="whitespace-nowrap">Date</TableHead>
                  <TableHead className="min-w-[170px] whitespace-nowrap">Church</TableHead>
                  <TableHead className="min-w-[150px] whitespace-nowrap">{activityLabel}</TableHead>
                  <TableHead className="text-right whitespace-nowrap">Total Attendees</TableHead>
                  {isEventAttendance && <TableHead>Source</TableHead>}
                  <TableHead className="text-right">Male</TableHead>
                  <TableHead className="text-right">Female</TableHead>
                  <TableHead className="text-right">Children</TableHead>
                  <TableHead className="text-right">Youth</TableHead>
                  <TableHead className="text-right whitespace-nowrap">Young Adults</TableHead>
                  <TableHead className="text-right">Adults</TableHead>
                  <TableHead className="text-right">Seniors</TableHead>
                  <TableHead className="text-right whitespace-nowrap">External Visitors</TableHead>
                  <TableHead className="text-right whitespace-nowrap">First Time Visitors</TableHead>
                  <TableHead className="text-right whitespace-nowrap">Ministry Member Guests</TableHead>
                  <TableHead className="text-right whitespace-nowrap">New Converts</TableHead>
                  <TableHead className="w-28 whitespace-nowrap">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageRecords.map(r => {
                  if (r.source === 'ticket_roster') {
                    const ticketEvent = r.event;
                    return (
                      <TableRow key={r.id}>
                        <TableCell className="whitespace-nowrap font-medium">{new Date(r.date).toLocaleDateString()}</TableCell>
                        <TableCell>{r.church?.name || '—'}</TableCell>
                        <TableCell>{ticketEvent?.title || 'Event'}</TableCell>
                        <TableCell className="text-right font-semibold">{r.totalAttendees}</TableCell>
                        <TableCell className="whitespace-nowrap">Ticket check-ins</TableCell>
                        <TableCell colSpan={11} className="text-sm text-muted-foreground">Detailed counts unavailable</TableCell>
                        <TableCell>
                          {ticketEvent && canViewRoster && (
                            <Button size="sm" variant="outline" onClick={() => setRosterEvent({ id: ticketEvent.id, title: ticketEvent.title, date: r.date, churchId: r.churchId })}>Ticket Roster</Button>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  }
                  const isQrAttendance = !!(r as any).qrToken || !!(r as any).digitalCheckInEnabled || ((r as any).qrStatus && (r as any).qrStatus !== 'draft');
                  return (
                  <TableRow key={r.id}>
                    <TableCell className="whitespace-nowrap font-medium">{new Date(r.date).toLocaleDateString()}</TableCell>
                    <TableCell className="text-sm">{(r as any).church?.name || '—'}</TableCell>
                    <TableCell className="whitespace-nowrap">{r.event?.title || r.service?.title || r.serviceType}</TableCell>
                    <TableCell className="text-right font-semibold">{r.totalAttendees}</TableCell>
                    {isEventAttendance && <TableCell className="whitespace-nowrap">Attendance record</TableCell>}
                    <TableCell className="text-right text-muted-foreground">{(r as any).maleCount ?? 0}</TableCell>
                    <TableCell className="text-right text-muted-foreground">{(r as any).femaleCount ?? 0}</TableCell>
                    <TableCell className="text-right text-muted-foreground">{(r as any).children ?? 0}</TableCell>
                    <TableCell className="text-right text-muted-foreground">{(r as any).youth ?? 0}</TableCell>
                    <TableCell className="text-right text-muted-foreground">{(r as any).youngAdults ?? 0}</TableCell>
                    <TableCell className="text-right text-muted-foreground">{(r as any).adults ?? 0}</TableCell>
                    <TableCell className="text-right text-muted-foreground">{(r as any).seniors ?? 0}</TableCell>
                    <TableCell className="text-right text-muted-foreground">{getVisitorCount(r)}</TableCell>
                    <TableCell className="text-right text-muted-foreground">{getFirstTimeVisitorCount(r)}</TableCell>
                    <TableCell className="text-right text-muted-foreground">{getMinistryMemberGuestCount(r)}</TableCell>
                    <TableCell className="text-right text-muted-foreground">{(r as any).newConverts ?? 0}</TableCell>
                    <TableCell>
                      <div>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="outline" size="sm" className="h-8 gap-1.5 px-2.5">
                              <MoreHorizontal className="h-4 w-4" />
                              Actions
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" collisionPadding={12} className="w-64 min-w-0 max-w-[var(--radix-dropdown-menu-content-available-width)] max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto">
                            {isQrAttendance ? (
                              <>
                                <DropdownMenuItem onClick={() => navigate(`/dashboard/attendance/${r.id}`)}>
                                  <CalendarClock className="mr-2 h-4 w-4" />
                                  View attendance details
                                </DropdownMenuItem>
                                {canUpdate && (
                                  <DropdownMenuItem onClick={() => navigate(`/dashboard/attendance/${r.id}/scan`)}>
                                    <Camera className="mr-2 h-4 w-4" />
                                    Scan attendee QR
                                  </DropdownMenuItem>
                                )}
                                {canUpdate && (
                                  <DropdownMenuItem onClick={() => setQrRecord(r)}>
                                    <QrCode className="mr-2 h-4 w-4" />
                                    Manage QR check-in
                                  </DropdownMenuItem>
                                )}
                                {canUpdate && (
                                  <DropdownMenuItem
                                    onClick={() => {
                                      setScannerLinkRecord(r);
                                      setRowLinkMode('scanner');
                                      const existingLink = (r as any).sharedAccessLink;
                                      setScannerLink(existingLink?.type === 'attendance_scanner' ? `${window.location.origin}/attendance/scan/${existingLink.token}` : '');
                                      setScannerLinkValidFrom(toDateTimeLocalInputValue(new Date()));
                                      setScannerLinkExpiresAt(existingLink?.type === 'attendance_scanner' && existingLink.expiresAt ? toDateTimeLocalInputValue(existingLink.expiresAt) : '');
                                      setScannerLinkUsageLimit('');
                                      setScannerLinkAccessCode('');
                                    }}
                                  >
                                    <Link2 className="mr-2 h-4 w-4" />
                                    Share scanner link
                                  </DropdownMenuItem>
                                )}
                                {canUpdate && (
                                  <DropdownMenuItem onClick={() => setAddAttendeesRecord(r)}>
                                    <UserPlus className="mr-2 h-4 w-4" />
                                    {r.event?.requiresTicket ? 'Add walk-in attendees' : 'Add attendees manually'}
                                  </DropdownMenuItem>
                                )}
                              </>
                            ) : (
                              <>
                                <DropdownMenuItem onClick={() => navigate(`/dashboard/attendance/${r.id}`)}>
                                  <Eye className="mr-2 h-4 w-4" />
                                  View attendance details
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => setViewRecord(r)}>
                                  <ClipboardList className="mr-2 h-4 w-4" /> View attendance summary
                                </DropdownMenuItem>
                                {canUpdate && (
                                  <DropdownMenuItem onClick={() => setAddAttendeesRecord(r)}>
                                    <UserPlus className="mr-2 h-4 w-4 shrink-0" /> {r.event?.requiresTicket ? 'Add walk-in attendees' : 'Add attendees manually'}
                                  </DropdownMenuItem>
                                )}
                                {canUpdate && (
                                  <DropdownMenuItem
                                    onClick={() => {
                                      setScannerLinkRecord(r);
                                      setRowLinkMode('entry');
                                      const existingLink = (r as any).sharedAccessLink;
                                      setScannerLink(existingLink?.type === 'attendance' ? `${window.location.origin}/attendance/enter/${existingLink.token}` : '');
                                      setScannerLinkValidFrom(toDateTimeLocalInputValue(new Date()));
                                      setScannerLinkExpiresAt(existingLink?.type === 'attendance' && existingLink.expiresAt ? toDateTimeLocalInputValue(existingLink.expiresAt) : '');
                                      setScannerLinkUsageLimit('');
                                      setScannerLinkAccessCode('');
                                    }}
                                  >
                                    <Link2 className="mr-2 h-4 w-4" />
                                    Share manual entry link
                                  </DropdownMenuItem>
                                )}
                              </>
                            )}
                            {(canUpdate || canDelete) && <DropdownMenuSeparator />}
                            {canUpdate && (
                              <DropdownMenuItem onClick={() => setEditRecord(r)}>
                                <Pencil className="mr-2 h-4 w-4" />
                                Edit attendance summary
                              </DropdownMenuItem>
                            )}
                            {canDelete && (
                              <DropdownMenuItem
                                onClick={() => setDeleteRecord({ id: r.id, date: new Date(r.date).toLocaleDateString(), serviceType: r.serviceType })}
                                className="text-destructive focus:text-destructive"
                              >
                                <Trash2 className="mr-2 h-4 w-4" />
                                Delete attendance record
                              </DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </TableCell>
                  </TableRow>
                );})}
                {records.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={isEventAttendance ? 17 : 16} className="text-center py-10 text-muted-foreground">
                      <ClipboardList className="h-8 w-8 mx-auto mb-2 opacity-50" />
                      No {activityLabel.toLowerCase()} attendance records match this view.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
            </div>
            {totalPages > 1 && (
              <nav aria-label={`${activityLabel} attendance pages`} className="flex flex-wrap items-center justify-between gap-2 border-t p-3 text-sm">
                <span className="text-muted-foreground">Page {currentPage} of {totalPages}</span>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" disabled={currentPage === 1} onClick={() => setHistoryPage(currentPage - 1)}>Previous</Button>
                  <Button variant="outline" size="sm" disabled={currentPage === totalPages} onClick={() => setHistoryPage(currentPage + 1)}>Next</Button>
                </div>
              </nav>
            )}
            </>
          )}
        </CardContent>
      </Card>

      <Dialog open={Boolean(rosterEvent)} onOpenChange={open => { if (!open) setRosterEvent(null); }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader><DialogTitle>{rosterEvent?.title} Ticket Roster</DialogTitle></DialogHeader>
          {rosterEvent && <EventTicketAttendance key={rosterEvent.id} event={rosterEvent} />}
        </DialogContent>
      </Dialog>

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (createAttendanceMutation.isPending) return;
          setDialogOpen(open);
        }}
      >
        <DialogContent className="max-w-lg max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-heading">Manual {activityLabel.toLowerCase()} check-in</DialogTitle>
            <DialogDescription>Select the {activityLabel.toLowerCase()} you want to record attendance for.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              {isEventAttendance ? 'For ticketed events, use the ticket roster to check in registered attendees. Open attendance details to add walk-ins.' : canUpdate ? 'The attendee list opens after you start. You can then mark people present.' : 'Start the attendance record. Staff with attendance editing permission can then add attendees.'}
            </p>
            {renderAttendanceTarget('manual', createAttendanceMutation.isPending)}
            {isEventAttendance && <div className="space-y-1.5">
              <Label>Date / Time</Label>
              <DateTimePicker value={startQrDate} onChange={setStartQrDate} disabled={createAttendanceMutation.isPending} placeholder="Pick attendance date and time" />
            </div>}
            {selectedService && !isEventAttendance && <p className="text-sm text-muted-foreground">{selectedService.church?.name} · {new Date(selectedService.startsAt).toLocaleString()}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => { setDialogOpen(false); setStartMethodOpen(true); }} disabled={createAttendanceMutation.isPending}>Back</Button>
              <Button
                disabled={createAttendanceMutation.isPending || !targetReady}
                onClick={() => {
                  const date = isEventAttendance ? dateTimeLocalToIso(startQrDate) : selectedService?.startsAt;
                  if (!date) { toast.error('Please enter a valid attendance date and time'); return; }
                  createAttendanceMutation.mutate({
                    ...(isEventAttendance ? { eventId: startQrEventId, startOnly: true } : { serviceId: selectedServiceId, churchId: selectedService?.churchId }),
                    date,
                    serviceType: isEventAttendance ? 'Event' : selectedService?.type || selectedService?.title || 'Service',
                    totalAttendees: 0,
                    newVisitors: 0,
                  });
                }}
              >
                {createAttendanceMutation.isPending ? 'Starting...' : 'Start manual check-in'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog
        open={startQrOpen}
        onOpenChange={(open) => {
          if (startQrMutation.isPending) return;
          setStartQrOpen(open);
        }}
      >
        <DialogContent className="max-w-lg max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-heading">QR {activityLabel.toLowerCase()} check-in</DialogTitle>
            <DialogDescription>Select the {activityLabel.toLowerCase()} and confirm the QR check-in settings.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              {isEventAttendance && canUpdate ? 'The event scanner opens after you start. Scan a ticket or member QR code, then confirm the attendee.' : 'The QR controls open after you start, so you can display the check-in code or open the scanner.'}
            </p>
            {renderAttendanceTarget('qr', startQrMutation.isPending)}
            <div className="grid gap-4 sm:grid-cols-2">
              {isEventAttendance ? <div className="space-y-1.5">
                <Label>Date / Time</Label>
                <DateTimePicker value={startQrDate} onChange={setStartQrDate} disabled={startQrMutation.isPending} placeholder="Pick attendance date and time" />
              </div> : <p className="self-end text-sm text-muted-foreground">{selectedService ? `${serviceChurchNames(selectedService) || selectedService.church?.name} · ${new Date(selectedService.startsAt).toLocaleString()}` : 'Select a service'}</p>}
              <div className="space-y-1.5">
                <Label>QR check-in closes at (optional)</Label>
                <DateTimePicker value={startQrUntil} onChange={setStartQrUntil} disabled={startQrMutation.isPending} placeholder="Pick active until" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => { setStartQrOpen(false); setStartMethodOpen(true); }} disabled={startQrMutation.isPending}>Back</Button>
              <Button
                disabled={startQrMutation.isPending || !targetReady}
                onClick={() => {
                  const date = isEventAttendance ? dateTimeLocalToIso(startQrDate) : selectedService?.startsAt;
                  const qrActiveUntil = dateTimeLocalToIso(startQrUntil);
                  if (!date) { toast.error('Please enter a valid attendance date and time'); return; }
                  if (startQrUntil && !qrActiveUntil) { toast.error('Please enter a valid active until time'); return; }
                  if (qrActiveUntil && new Date(qrActiveUntil) <= new Date(date)) {
                    toast.error('Active until must be after the attendance start time');
                    return;
                  }
                  startQrMutation.mutate({
                    ...(isEventAttendance ? { eventId: startQrEventId } : { serviceId: selectedServiceId, churchId: selectedService?.churchId }),
                    date,
                    serviceType: isEventAttendance ? 'Event' : selectedService?.type || selectedService?.title || 'Service',
                    qrActiveFrom: date,
                    qrActiveUntil,
                  });
                }}
              >
                {startQrMutation.isPending ? 'Starting...' : 'Start QR check-in'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Edit Dialog */}
      <Dialog open={!!editRecord} onOpenChange={open => !open && setEditRecord(null)}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-heading">Edit Attendance</DialogTitle>
          </DialogHeader>
          {editRecord && (
            <EditAttendanceForm
              record={editRecord}
              onSubmit={(data) => updateAttendanceMutation.mutate({ id: editRecord.id, data })}
              isPending={updateAttendanceMutation.isPending}
            />
          )}
        </DialogContent>
      </Dialog>

      {qrRecord && (
        <AttendanceQrDialog
          record={qrRecord}
          subdomain={user?.subdomain}
          canUpdate={canUpdate}
          onOpenScanner={qrRecord.eventId && canUpdate ? () => {
            setQrRecord(null);
            navigate(`/dashboard/attendance/${qrRecord.id}/scan`);
          } : undefined}
          onClose={() => setQrRecord(null)}
        />
      )}

      {addAttendeesRecord && (
        <AddAttendeesDialog
          record={addAttendeesRecord}
          open={!!addAttendeesRecord}
          onClose={() => setAddAttendeesRecord(null)}
        />
      )}

      {viewRecord && (
        <ViewAttendanceDialog
          record={viewRecord}
          onClose={() => setViewRecord(null)}
        />
      )}

      <Dialog open={!!scannerLinkRecord} onOpenChange={open => { if (!open) setScannerLinkRecord(null); }}>
        <DialogContent className="max-w-md max-h-[90svh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-heading">{rowLinkMode === 'scanner' ? 'Scanner Link' : 'Attendance Link'}</DialogTitle>
          </DialogHeader>
          {scannerLink ? (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">{rowLinkMode === 'scanner' ? 'Share this link with the person scanning attendee QR codes.' : 'Share this link with the person entering manual attendance for this record.'}</p>
              <div className="rounded-md border bg-muted p-3 text-xs break-all">{scannerLink}</div>
              <Button className="w-full" onClick={() => { navigator.clipboard.writeText(scannerLink); toast.success(rowLinkMode === 'scanner' ? 'Scanner link copied' : 'Attendance link copied'); }}>
                <Copy className="mr-2 h-4 w-4" /> Copy Link
              </Button>
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <Label>Valid From</Label>
                <DateTimePicker value={scannerLinkValidFrom} onChange={setScannerLinkValidFrom} placeholder="Pick valid from" presentation="centered" />
              </div>
              <div>
                <Label>Expires At</Label>
                <DateTimePicker value={scannerLinkExpiresAt} onChange={setScannerLinkExpiresAt} placeholder="Pick expiry time" presentation="centered" />
              </div>
              <div>
                <Label>Usage Limit (optional)</Label>
                <Input {...digitsInputProps} min="1" placeholder="Leave empty for unlimited" value={scannerLinkUsageLimit} onInput={e => sanitizeDigitsInput(e)} onChange={e => setScannerLinkUsageLimit(digitsOnly(e.target.value))} />
              </div>
              <div>
                <Label>Access Code (optional 4-digit PIN)</Label>
                <Input type="text" inputMode="numeric" maxLength={4} pattern="[0-9]*" value={scannerLinkAccessCode} onChange={e => setScannerLinkAccessCode(e.target.value.replace(/\D/g, '').slice(0, 4))} />
              </div>
              <Button
                className="w-full bg-accent text-accent-foreground hover:bg-accent/90"
                disabled={generateScannerLinkMutation.isPending}
                onClick={() => {
                  if (!scannerLinkRecord) return;
                  if (!scannerLinkValidFrom) { toast.error('Please set valid from date'); return; }
                  if (!scannerLinkExpiresAt) { toast.error('Please set expires at date'); return; }
                  generateScannerLinkMutation.mutate({
                    attendanceId: scannerLinkRecord.id,
                    payload: {
                      validFrom: new Date(scannerLinkValidFrom).toISOString(),
                      expiresAt: new Date(scannerLinkExpiresAt).toISOString(),
                      usageLimit: scannerLinkUsageLimit ? parseInt(scannerLinkUsageLimit) : undefined,
                      accessCode: scannerLinkAccessCode || undefined,
                    },
                    mode: rowLinkMode,
                  });
                }}
              >
                {generateScannerLinkMutation.isPending ? 'Generating...' : rowLinkMode === 'scanner' ? 'Generate Scanner Link' : 'Generate Attendance Link'}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteRecord} onOpenChange={open => !open && setDeleteRecord(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Record</AlertDialogTitle>
            <AlertDialogDescription>
              Delete the <strong>{deleteRecord?.serviceType}</strong> attendance record for <strong>{deleteRecord?.date}</strong>? This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteRecord && deleteMutation.mutate(deleteRecord.id)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Deactivate Link Confirmation */}
      <AlertDialog open={!!deactivateLinkId} onOpenChange={open => !open && setDeactivateLinkId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Deactivate Link</AlertDialogTitle>
            <AlertDialogDescription>
              This will revoke the link immediately. Users with this link will no longer be able to submit attendance.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deactivateLinkId && revokeLinkMutation.mutate(deactivateLinkId)}
              className="bg-amber-600 text-white hover:bg-amber-700"
            >
              Deactivate
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Activate Link Confirmation */}
      <AlertDialog open={!!activateLinkId} onOpenChange={open => !open && setActivateLinkId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Activate Link</AlertDialogTitle>
            <AlertDialogDescription>
              This will re-activate the link so users can submit attendance again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => activateLinkId && activateLinkMutation.mutate(activateLinkId)}
              className="bg-green-600 text-white hover:bg-green-700"
            >
              Activate
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Link Confirmation */}
      <AlertDialog open={!!deleteLinkId} onOpenChange={open => !open && setDeleteLinkId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Link Permanently</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete this link and all attendance records associated with it. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteLinkId && deleteLinkMutation.mutate(deleteLinkId)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      </TabsContent>
    </Tabs>
  );
}
