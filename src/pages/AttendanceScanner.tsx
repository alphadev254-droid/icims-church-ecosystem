import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { attendanceService, type AttendanceParticipant } from '@/services/attendance';
import { eventsService } from '@/services/events';
import { useRole } from '@/hooks/useRole';
import { useHasFeature } from '@/hooks/usePackageFeatures';
import { PACKAGE_FEATURES } from '@/lib/package-features';
import { formatTicketAffiliation } from '@/lib/ticket-affiliation';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AddAttendeesDialog } from '@/components/attendance/AddAttendeesDialog';
import { AttendanceQrDialog } from '@/components/attendance/AttendanceQrDialog';
import { ArrowLeft, Camera, CheckCircle2, Loader2, QrCode, Search, ShieldAlert, UserPlus, XCircle } from 'lucide-react';
import { toast } from 'sonner';

type ScannerStatus = 'idle' | 'starting' | 'scanning' | 'unsupported' | 'error';
type ScanRequest = { value: string; mode: 'member' | 'ticket'; preview: boolean; manual?: boolean };

function checkInResult(participant: AttendanceParticipant) {
  if (!participant.eventDay) return participant.alreadyCheckedIn ? 'Already checked in' : 'Checked in';
  const day = new Date(participant.eventDay.day).toLocaleDateString(undefined, { dateStyle: 'medium', timeZone: 'UTC' });
  switch (participant.eventDay.status) {
    case 'pending': return `Ready to check in on ${day}`;
    case 'already_present': return `Already present on ${day}`;
    case 'marked_absent': return `Marked absent by staff on ${day}. Review daily attendance to change it.`;
    case 'recorded': return `Marked present on ${day}`;
  }
}

export default function AttendanceScanner() {
  const { id = '' } = useParams();
  return <AttendanceScannerPanel id={id} />;
}

export function AttendanceScannerPanel({ id, ticketEventId }: { id: string; ticketEventId?: string }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { hasPermission } = useRole();
  const { user } = useAuth();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraRequestRef = useRef(0);
  const frameRef = useRef<number | null>(null);
  const scanningRef = useRef(false);
  const scanBusyRef = useRef(false);
  const lastScanRef = useRef<{ value: string; at: number } | null>(null);
  const scanDialogRef = useRef(false);
  const inactiveToastShownRef = useRef(false);
  const [status, setStatus] = useState<ScannerStatus>('idle');
  const [searchValue, setSearchValue] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [recent, setRecent] = useState<AttendanceParticipant | null>(null);
  const [scanRequest, setScanRequest] = useState<ScanRequest | null>(null);
  const [scanError, setScanError] = useState('');
  const [scanDialogOpen, setScanDialogOpen] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [addVisitorOpen, setAddVisitorOpen] = useState(false);
  const [qrControlsOpen, setQrControlsOpen] = useState(false);
  const [scanMode, setScanMode] = useState<'member' | 'ticket'>(ticketEventId ? 'ticket' : 'member');

  const canUpdate = hasPermission('attendance:update');
  const hasTicketScanning = useHasFeature(PACKAGE_FEATURES.EVENT_TICKET_SCANNING);

  const { data: record, isLoading } = useQuery({
    queryKey: ['attendance-detail', id],
    queryFn: () => attendanceService.getById(id),
    enabled: !!id,
  });

  const canScanTickets = hasTicketScanning && Boolean(ticketEventId || record?.event?.requiresTicket);
  useEffect(() => {
    setScanMode(canScanTickets ? 'ticket' : 'member');
  }, [canScanTickets]);

  const scannerSessionActive = record
    ? Boolean(
        record.digitalCheckInEnabled
        && record.qrStatus === 'active'
        && (!record.qrActiveFrom || new Date(record.qrActiveFrom) <= new Date())
        && (!record.qrActiveUntil || new Date(record.qrActiveUntil) >= new Date())
      )
    : true;

  useEffect(() => {
    if (record && !scannerSessionActive && !inactiveToastShownRef.current) {
      inactiveToastShownRef.current = true;
      toast.error('This attendance QR session is not active.');
    }
  }, [record, scannerSessionActive]);

  const stopCamera = () => {
    cameraRequestRef.current += 1;
    scanningRef.current = false;
    if (frameRef.current) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setStatus('idle');
  };

  const scanMemberQr = useMutation({
    mutationFn: ({ value, mode, preview, manual }: ScanRequest) => mode === 'ticket' ? attendanceService.scanTicket(id, value, preview, manual) : attendanceService.scanMemberQr(id, value, preview),
    onMutate: () => {
      scanBusyRef.current = true;
    },
    onSuccess: (participant, request) => {
      if (participant?.attendanceId && participant.attendanceId !== id) {
        setScanError('This attendee belongs to another attendance record.');
        return;
      }
      setRecent(participant);
      setScanError('');
      if (request.preview) return;
      qc.invalidateQueries({ queryKey: ['attendance'] });
      qc.invalidateQueries({ queryKey: ['attendance-detail', id] });
      qc.invalidateQueries({ queryKey: ['attendance-participants', id] });
      qc.invalidateQueries({ queryKey: ['scanner-member-search', id] });
      if (record?.eventId) qc.invalidateQueries({ queryKey: ['event-tickets', record.eventId] });
      if (record?.eventId) qc.invalidateQueries({ queryKey: ['event-attendance-days', record.eventId] });
    },
    onError: (err: any) => {
      setScanError(err.response?.data?.message || 'Could not check in the attendee.');
    },
    onSettled: () => {
      scanBusyRef.current = false;
    },
  });

  const handleDetected = (value: string, fromCamera = false, mode = scanMode) => {
    const trimmed = value.trim();
    if (!trimmed || scanBusyRef.current || scanDialogRef.current) return;
    const now = Date.now();
    if (fromCamera && lastScanRef.current?.value === trimmed) {
      lastScanRef.current.at = now;
      return;
    }
    if (fromCamera) lastScanRef.current = { value: trimmed, at: now };
    scanBusyRef.current = true;
    scanDialogRef.current = true;
    setRecent(null);
    setScanError('');
    setScanDialogOpen(true);
    const request = { value: trimmed, mode, preview: true, manual: mode === 'ticket' && !fromCamera };
    setScanRequest(request);
    scanMemberQr.mutate(request);
  };

  function closeScanDialog() {
    if (scanMemberQr.isPending) return;
    if (lastScanRef.current) lastScanRef.current.at = Date.now();
    scanDialogRef.current = false;
    setScanDialogOpen(false);
    setScanRequest(null);
    setRecent(null);
    setScanError('');
  }

  const canConfirmScan = recent && scanRequest?.preview && !scanError
    && (recent.eventDay ? recent.eventDay.status === 'pending' : !recent.alreadyCheckedIn);
  const alreadyCheckedIn = recent && (recent.eventDay ? recent.eventDay.status === 'already_present' : recent.alreadyCheckedIn);
  const memberSearch = useQuery({
    queryKey: ['scanner-member-search', id, debouncedSearch],
    queryFn: () => attendanceService.searchMembers(id, { q: debouncedSearch, page: 1, limit: 20, scanner: true }),
    enabled: !!id && !canScanTickets && debouncedSearch.length >= 3,
  });
  const eventId = ticketEventId || record?.eventId;
  const guestSearch = useQuery({
    queryKey: ['attendance-participants', id, 'scanner', debouncedSearch],
    queryFn: () => attendanceService.getParticipants(id, { q: debouncedSearch, limit: 30 }),
    enabled: Boolean(id && debouncedSearch.length >= 3 && hasPermission('attendance:read')),
  });
  const walkIns = guestSearch.data?.data.filter(person => !person.userId && !person.eventTicket) ?? [];
  const ticketSearch = useQuery({
    queryKey: ['event-tickets', eventId],
    queryFn: () => eventsService.getEventTickets(eventId!),
    enabled: Boolean(eventId && canScanTickets && debouncedSearch.length >= 2),
  });
  const matchingTickets = (ticketSearch.data ?? []).filter((ticket: any) =>
    [ticket.user ? `${ticket.user.firstName} ${ticket.user.lastName}` : ticket.guestName, ticket.user?.email, ticket.user?.phone, ticket.guestEmail, ticket.guestPhone, ticket.ticketNumber]
      .some(value => value?.toLowerCase().includes(debouncedSearch.toLowerCase())));

  const addSelectedMembers = useMutation({
    mutationFn: () => attendanceService.addManualMembers(id, Array.from(selectedIds)),
    onMutate: () => { scanBusyRef.current = true; },
    onSuccess: (response) => {
      const first = response.data?.[0];
      const user = first?.user;
      toast.success(
        response.created === 1 && user
          ? `${user.firstName} ${user.lastName} checked in`
          : `${response.created} member${response.created === 1 ? '' : 's'} checked in${response.skipped ? `, ${response.skipped} skipped` : ''}`
      );
      setSelectedIds(new Set());
      memberSearch.refetch();
      qc.invalidateQueries({ queryKey: ['attendance'] });
      qc.invalidateQueries({ queryKey: ['attendance-detail', id] });
      qc.invalidateQueries({ queryKey: ['attendance-participants', id] });
      if (record?.eventId) qc.invalidateQueries({ queryKey: ['event-attendance-days', record.eventId] });
    },
    onError: (err: any) => toast.error(err.response?.data?.message || 'Failed to check in selected members'),
    onSettled: () => { scanBusyRef.current = false; },
  });

  const startCamera = async () => {
    const BarcodeDetectorCtor = (window as any).BarcodeDetector;
    if (!BarcodeDetectorCtor) {
      setStatus('unsupported');
      return;
    }

    setStatus('starting');
    setCameraError('');
    const requestId = ++cameraRequestRef.current;

    try {
      const detector = new BarcodeDetectorCtor({ formats: ['qr_code'] });
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      if (requestId !== cameraRequestRef.current || !videoRef.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      streamRef.current = stream;
      videoRef.current.srcObject = stream;
      await videoRef.current.play();
      if (requestId !== cameraRequestRef.current) return;
      scanningRef.current = true;
      setStatus('scanning');

      const tick = async () => {
        if (!scanningRef.current || !videoRef.current) return;
        try {
          if (videoRef.current.readyState >= 2) {
            const codes = await detector.detect(videoRef.current);
            const value = codes?.[0]?.rawValue;
            if (requestId === cameraRequestRef.current && !scanDialogRef.current) {
              if (value) handleDetected(value, true);
              else if (lastScanRef.current && Date.now() - lastScanRef.current.at > 800) lastScanRef.current = null;
            }
          }
        } catch {
          // Keep scanning; camera frames can occasionally fail detection.
        }
        if (requestId === cameraRequestRef.current) frameRef.current = requestAnimationFrame(tick);
      };

      frameRef.current = requestAnimationFrame(tick);
    } catch (err: any) {
      if (requestId !== cameraRequestRef.current) return;
      stopCamera();
      setStatus('error');
      setCameraError(err?.message || 'Could not open camera');
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(searchValue.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [searchValue]);
  useEffect(() => () => stopCamera(), []);

  const recentUser = recent?.user;
  const recentName = recentUser ? `${recentUser.firstName} ${recentUser.lastName}` : recent?.guestName || 'Attendee';
  const recentPhone = recentUser?.phone || recent?.guestPhone;
  const recentEmail = recentUser?.email || recent?.guestEmail;
  const recentTicket = recent?.eventTicket;
  const recentChurch = recentTicket?.church?.name || recent?.sourceChurch?.name;

  if (!canUpdate) {
    return (
      <div className="space-y-4">
        <Button variant="ghost" onClick={() => navigate(-1)}><ArrowLeft className="mr-2 h-4 w-4" /> Back</Button>
        <Alert>
          <ShieldAlert className="h-4 w-4" />
          <AlertDescription>You need attendance update permission to scan attendees.</AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          {!ticketEventId && <Button variant="ghost" size="icon" onClick={() => navigate(`/dashboard/attendance/${id}`)}>
            <ArrowLeft className="h-4 w-4" />
          </Button>}
          <div>
            {ticketEventId ? <h2 className="font-heading text-lg font-bold">Scan Attendee QR</h2> : <h1 className="font-heading text-2xl font-bold">Scan Attendee QR</h1>}
            <p className="text-sm text-muted-foreground">
              {isLoading ? 'Loading attendance...' : `${record?.serviceType || 'Attendance'} - ${record?.church?.name || 'Church'}`}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
        {ticketEventId && record && (
          <Button variant="outline" onClick={() => setQrControlsOpen(true)}>Attendee self-check-in QR</Button>
        )}
        {status === 'scanning' || status === 'starting' ? (
          <Button variant="outline" onClick={stopCamera}>
            <XCircle className="mr-2 h-4 w-4" /> Cancel Scan
          </Button>
        ) : (
          <Button onClick={startCamera} disabled={scanMode === 'ticket' && (!record || !scannerSessionActive)}>
            <Camera className="mr-2 h-4 w-4" /> Open Camera
          </Button>
        )}
        </div>
      </div>

      {canScanTickets && (
        <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted p-1">
          <Button type="button" variant={scanMode === 'ticket' ? 'default' : 'ghost'} onClick={() => { if (scanMode !== 'ticket') { stopCamera(); setScanMode('ticket'); } }}>
            Scan a ticket
          </Button>
          <Button type="button" variant={scanMode === 'member' ? 'default' : 'ghost'} onClick={() => { if (scanMode !== 'member') { stopCamera(); setScanMode('member'); } }}>
            Scan a member ID
          </Button>
        </div>
      )}

      {(ticketEventId || record?.eventId) && <p className="text-sm text-muted-foreground">
        QR check-in records today’s attendance in the event’s time zone. To correct another day, use manual check-in or the daily attendance controls.
      </p>}

      {record && !scannerSessionActive && (
        <Alert>
          <ShieldAlert className="h-4 w-4" />
          <AlertDescription>
            This attendance QR session is not active. Activate it or update the QR validity time before scanning.
          </AlertDescription>
        </Alert>
      )}

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          <div className="relative aspect-[3/4] bg-slate-950 sm:aspect-video">
            <video ref={videoRef} className="h-full w-full object-cover" muted playsInline />
            {status !== 'scanning' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-white">
                {status === 'starting' ? <Loader2 className="h-10 w-10 animate-spin" /> : <QrCode className="h-12 w-12 opacity-80" />}
                <p className="text-sm opacity-80">
                  {status === 'unsupported'
                    ? scanMode === 'ticket' ? 'Camera QR scanning is unavailable. Enter the ticket number below.' : 'Camera QR scanning is unavailable. Search for the member below.'
                    : status === 'error'
                      ? cameraError
                      : `Open the camera and point it at a ${scanMode === 'ticket' ? 'ticket' : 'member attendance'} QR.`}
                </p>
              </div>
            )}
            {status === 'scanning' && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="h-56 w-56 rounded-2xl border-2 border-white/80 shadow-[0_0_0_999px_rgba(0,0,0,0.25)]" />
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {canScanTickets && scanMode === 'ticket' && (
        <form className="flex flex-wrap gap-2" onSubmit={event => {
          event.preventDefault();
          const form = event.currentTarget;
          const value = new FormData(form).get('ticket');
          if (typeof value !== 'string' || !value.trim()) return;
          handleDetected(value);
          form.reset();
        }}>
          <Input name="ticket" aria-label="Ticket number" placeholder="Enter ticket number" className="min-w-40 flex-1" required />
          <Button type="submit" disabled={!record || scanMemberQr.isPending}>Check in ticket</Button>
        </form>
      )}
      <Dialog open={scanDialogOpen} onOpenChange={open => { if (!open) closeScanDialog(); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{scanError ? 'Check-in unavailable' : alreadyCheckedIn ? 'Already checked in' : canConfirmScan ? 'Confirm check-in' : recent ? 'Attendance result' : 'Looking up attendee'}</DialogTitle>
            <DialogDescription>Move the QR code away from the camera before scanning the next attendee.</DialogDescription>
          </DialogHeader>
          {scanError && <Alert variant="destructive"><AlertDescription>{scanError}</AlertDescription></Alert>}
          {recent && <div className="space-y-3 rounded-lg border p-4">
            <div className="flex items-center gap-2">
              {recent.eventDay?.status === 'marked_absent' ? <ShieldAlert className="h-5 w-5 text-amber-600" />
                : !canConfirmScan && <CheckCircle2 className="h-5 w-5 text-emerald-600" />}
              <p className="font-semibold">{recentName}</p>
            </div>
            <p className="text-sm font-medium">{checkInResult(recent)}</p>
            <div className="space-y-1 text-sm text-muted-foreground">
              {recentTicket && <p className="break-all">{recentTicket.categoryName || 'Standard'} · {recentTicket.ticketNumber}</p>}
              {recentTicket?.attendeeAffiliation && <p>{formatTicketAffiliation(recentTicket)}</p>}
              {recentChurch && <p>{recentChurch}</p>}
              {(recentEmail || recentPhone) && <p className="break-words">{[recentEmail, recentPhone].filter(Boolean).join(' · ')}</p>}
              {(recent.user?.gender || recent.guestGender) && <p className="capitalize">{recent.user?.gender || recent.guestGender}</p>}
            </div>
          </div>}
          {scanMemberQr.isPending && <p role="status" className="flex items-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin" /> {scanRequest?.preview ? 'Finding attendee…' : 'Saving check-in…'}</p>}
          <DialogFooter>
            <Button variant={canConfirmScan ? 'outline' : 'default'} disabled={scanMemberQr.isPending} onClick={closeScanDialog}>
              {canConfirmScan ? 'Cancel' : alreadyCheckedIn ? 'Close' : recent?.eventDay?.status === 'recorded' || (recent && !scanRequest?.preview && !scanError) ? 'OK' : 'Close'}
            </Button>
            {canConfirmScan && scanRequest && <Button disabled={scanMemberQr.isPending} onClick={() => {
              const request = { ...scanRequest, preview: false };
              setScanRequest(request);
              scanMemberQr.mutate(request);
            }}>Check in</Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Search attendees</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-2">
            <div className="relative min-w-0">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchValue}
                onChange={event => {
                  setSearchValue(event.target.value);
                  setSelectedIds(new Set());
                }}
                placeholder={canScanTickets ? 'Name, email, phone or ticket' : 'Name or email'}
                className="pl-9"
                autoComplete="off"
              />
            </div>
            {!canScanTickets && <Button className="min-w-24 px-3 text-xs sm:min-w-32 sm:text-sm" disabled={!selectedIds.size || addSelectedMembers.isPending || scanMemberQr.isPending} onClick={() => addSelectedMembers.mutate()}>
              {addSelectedMembers.isPending ? 'Checking...' : selectedIds.size ? `Check In ${selectedIds.size}` : 'Check In'}
            </Button>}
            <Button type="button" variant="outline" className="px-3 text-xs sm:text-sm" onClick={() => setAddVisitorOpen(true)}>
              <UserPlus className="mr-1.5 h-4 w-4" />
              Visitor
            </Button>
          </div>

          {walkIns.length > 0 && <div className="rounded-lg border">
            <p className="p-3 text-xs font-medium text-muted-foreground">Guests already on the attendance roster</p>
            {walkIns.map(person => <div key={person.id} className="flex items-center justify-between gap-2 border-t p-3">
              <div className="min-w-0"><p className="font-medium">{person.guestName}</p><p className="break-all text-xs text-muted-foreground">{person.guestEmail || person.guestPhone}</p></div>
              <Badge variant="outline" className="shrink-0">{person.status === 'present' ? 'On attendance roster' : person.status}</Badge>
            </div>)}
          </div>}
          {canScanTickets ? <div className="max-h-72 overflow-y-auto rounded-lg border">
            {debouncedSearch.length < 2 ? <p className="p-4 text-sm text-muted-foreground">Enter at least two characters.</p>
              : ticketSearch.isFetching ? <p className="p-4 text-sm">Searching attendees…</p>
              : ticketSearch.isError ? <Button variant="ghost" onClick={() => ticketSearch.refetch()}>Retry attendee search</Button>
              : matchingTickets.length ? matchingTickets.map((ticket: any) => <div key={ticket.id} className="flex items-center justify-between gap-2 border-b p-3">
                <div className="min-w-0"><p className="font-medium">{ticket.user ? `${ticket.user.firstName} ${ticket.user.lastName}` : ticket.guestName}</p><p className="break-all text-xs text-muted-foreground">{ticket.user?.email || ticket.guestEmail} · {ticket.ticketNumber}</p></div>
                {ticket.checkedInToday
                  ? <Badge variant="outline" className="shrink-0 text-green-600">Checked in today</Badge>
                  : ticket.markedAbsentToday
                    ? <Badge variant="outline" className="shrink-0">Marked absent</Badge>
                    : !['confirmed', 'used'].includes(ticket.status)
                      ? <Badge variant="outline" className="shrink-0 capitalize">{ticket.status}</Badge>
                      : <Button size="sm" variant="outline" disabled={scanMemberQr.isPending} onClick={() => handleDetected(ticket.ticketNumber, false, 'ticket')}>Check in</Button>}
              </div>) : <p className="p-4 text-sm text-muted-foreground">No registered attendees match.</p>}
          </div> : <div className="overflow-hidden rounded-lg border">
            <div className="flex items-center justify-between border-b px-3 py-1.5 text-xs text-muted-foreground">
              <span>{selectedIds.size ? `${selectedIds.size} selected` : 'Select member(s)'}</span>
              {memberSearch.data?.pagination && <span>{memberSearch.data.pagination.total} match{memberSearch.data.pagination.total === 1 ? '' : 'es'}</span>}
            </div>
            <div className="max-h-72 overflow-y-auto">
              {debouncedSearch.length < 3 ? (
                <div className="px-3 py-6 text-center text-sm text-muted-foreground">Type 3 letters to search.</div>
              ) : memberSearch.isFetching ? (
                <div className="flex items-center justify-center gap-2 px-3 py-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Searching...</div>
              ) : memberSearch.isError ? (
                <button type="button" className="w-full px-3 py-6 text-center text-sm text-destructive hover:bg-muted/40" onClick={() => memberSearch.refetch()}>
                  Search failed. Click to retry.
                </button>
              ) : (memberSearch.data?.data ?? []).length ? (
                (memberSearch.data?.data ?? []).map(member => {
                  const name = `${member.firstName || ''} ${member.lastName || ''}`.trim() || 'Unnamed member';
                  const checked = selectedIds.has(member.id);
                  return (
                    <label key={member.id} className={`grid cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 border-b px-3 py-1.5 last:border-b-0 ${member.alreadyCheckedIn ? 'bg-muted/40 text-muted-foreground' : 'hover:bg-muted/40'}`}>
                      {!member.alreadyCheckedIn && !member.markedAbsentToday && <Checkbox
                        checked={checked}
                        disabled={member.alreadyCheckedIn}
                        onCheckedChange={value => setSelectedIds(current => {
                          const next = new Set(current);
                          if (value === true) next.add(member.id);
                          else next.delete(member.id);
                          return next;
                        })}
                      />}
                      <div className={`min-w-0 leading-tight ${member.alreadyCheckedIn || member.markedAbsentToday ? 'col-span-2' : ''}`}>
                        <div className="truncate text-sm font-medium">{name} {member.memberType === 'child' && <span className="text-xs text-accent">(Child)</span>}</div>
                        {member.email && <div className="truncate text-xs text-muted-foreground">{member.email}</div>}
                      </div>
                      <div className="text-right text-xs text-muted-foreground">{member.alreadyCheckedIn ? <Badge variant="outline" className="text-green-600">Checked in</Badge> : member.markedAbsentToday ? <Badge variant="outline">Marked absent</Badge> : member.phone || ''}</div>
                    </label>
                  );
                })
              ) : (
                <div className="px-3 py-6 text-center text-sm text-muted-foreground">No members found.</div>
              )}
            </div>
          </div>}

        </CardContent>
      </Card>

      {record && qrControlsOpen && (
        <AttendanceQrDialog record={record} subdomain={user?.subdomain} canUpdate={canUpdate} onClose={() => setQrControlsOpen(false)} />
      )}
      {record && (
        <AddAttendeesDialog
          record={record}
          open={addVisitorOpen}
          initialTab="guest"
          onClose={() => setAddVisitorOpen(false)}
        />
      )}
    </div>
  );
}
