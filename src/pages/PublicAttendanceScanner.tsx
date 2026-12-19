import { useEffect, useRef, useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { isAxiosError } from 'axios';
import { useMutation, useQuery } from '@tanstack/react-query';
import { sharedAccessService } from '@/services/sharedAccess';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Camera, CheckCircle2, Church, Loader2, Lock, QrCode, Search, ShieldAlert, XCircle } from 'lucide-react';
import { toast } from 'sonner';

type ScannerStatus = 'idle' | 'starting' | 'scanning' | 'unsupported' | 'error';

export default function PublicAttendanceScanner() {
  const { token = '' } = useParams();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const frameRef = useRef<number | null>(null);
  const scanningRef = useRef(false);
  const scanBusyRef = useRef(false);
  const lastScanRef = useRef<{ value: string; at: number } | null>(null);
  const invalidToastShownRef = useRef(false);
  const [status, setStatus] = useState<ScannerStatus>('idle');
  const [searchValue, setSearchValue] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [accessCode, setAccessCode] = useState(() => sessionStorage.getItem(`scanner_code_${token}`) || '');
  const [codeVerified, setCodeVerified] = useState(false);
  const [codeError, setCodeError] = useState('');
  const [recent, setRecent] = useState<any | null>(null);
  const [scanMode, setScanMode] = useState<'member' | 'ticket'>('member');
  const [scanRequest, setScanRequest] = useState<{ value: string; mode: 'member' | 'ticket'; preview: boolean } | null>(null);
  const [scanError, setScanError] = useState('');
  const pendingDialog = useRef(false);
  const [cameraError, setCameraError] = useState('');

  const validation = useQuery({
    queryKey: ['scanner-link-validation', token],
    queryFn: () => sharedAccessService.validateLink(token),
    enabled: !!token,
    refetchInterval: 30_000,
  });

  const attendanceQuery = useQuery({
    queryKey: ['scanner-attendance', token, accessCode],
    queryFn: () => sharedAccessService.getScannerAttendance(token, accessCode || undefined),
    enabled: !!token && validation.data?.valid === true && validation.data.type === 'attendance_scanner' && (!validation.data?.hasAccessCode || codeVerified),
    retry: (count, error) => !(isAxiosError(error) && error.response && error.response.status < 500) && count < 2,
  });
  useEffect(() => {
    if (attendanceQuery.data?.event?.requiresTicket) setScanMode('ticket');
  }, [attendanceQuery.data?.event?.requiresTicket]);

  useEffect(() => {
    if (validation.data?.valid && !validation.data.hasAccessCode) setCodeVerified(true);
  }, [validation.data]);
  useEffect(() => {
    if (isAxiosError(attendanceQuery.error) && attendanceQuery.error.response?.status === 401) {
      setCodeVerified(false);
      setCodeError('Access code has changed or is incorrect. Enter it again.');
    }
  }, [attendanceQuery.error]);

  const verifyCode = useMutation({
    mutationFn: () => sharedAccessService.verifyCode(token, accessCode),
    onSuccess: (result) => {
      if (result.valid) {
        setCodeVerified(true);
        sessionStorage.setItem(`scanner_code_${token}`, accessCode);
        setCodeError('');
      } else {
        setCodeError(result.message || 'Invalid access code');
      }
    },
    onError: (err: any) => setCodeError(err.response?.data?.message || 'Failed to verify code'),
  });

  const stopCamera = () => {
    scanningRef.current = false;
    if (frameRef.current) cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setStatus('idle');
  };

  const scanMemberQr = useMutation({
    mutationFn: (request: { value: string; mode: 'member' | 'ticket'; preview: boolean }) => sharedAccessService.scanMemberByScannerLink(token, request.value, accessCode || undefined, request.mode, request.preview),
    onMutate: () => { scanBusyRef.current = true; },
    onSuccess: (participant: any, request) => {
      const attendanceId = attendanceQuery.data?.id;
      if (attendanceId && participant?.attendanceId && participant.attendanceId !== attendanceId) {
        setScanError('This attendee belongs to another attendance record.');
        return;
      }
      setRecent(participant);
      if (!request.preview) { attendanceQuery.refetch(); memberSearch.refetch(); }
    },
    onError: (err: any) => setScanError(err.response?.data?.message || 'Failed to check in attendee'),
    onSettled: () => { scanBusyRef.current = false; },
  });

  const handleDetected = (value: string, mode = scanMode, camera = true) => {
    const trimmed = value.trim();
    if (!trimmed || scanBusyRef.current || pendingDialog.current) return;
    const now = Date.now();
    if (camera && lastScanRef.current?.value === trimmed) { lastScanRef.current.at = now; return; }
    if (camera) lastScanRef.current = { value: trimmed, at: now };
    pendingDialog.current = true;
    scanBusyRef.current = true;
    setRecent(null);
    setScanError('');
    const request = { value: trimmed, mode, preview: true };
    setScanRequest(request);
    scanMemberQr.mutate(request);
  };
  const memberSearch = useQuery({
    queryKey: ['public-scanner-member-search', token, debouncedSearch, accessCode],
    queryFn: () => sharedAccessService.searchMembersByScannerLink(token, { q: debouncedSearch, page: 1, limit: 20, accessCode: accessCode || undefined }),
    enabled: !!token && Boolean(attendanceQuery.data) && validation.data?.valid === true && codeVerified && debouncedSearch.length >= 3,
  });

  const addSelectedMembers = useMutation({
    mutationFn: () => sharedAccessService.addMembersByScannerLink(token, Array.from(selectedIds), accessCode || undefined),
    onMutate: () => { scanBusyRef.current = true; },
    onSuccess: (response) => {
      const first = response.data?.[0];
      if (first) setRecent(first);
      const user = first?.user;
      toast.success(
        response.created === 1 && user
          ? `${user.firstName} ${user.lastName} checked in`
          : `${response.created} member${response.created === 1 ? '' : 's'} checked in${response.skipped ? `, ${response.skipped} skipped` : ''}`
      );
      setSelectedIds(new Set());
      memberSearch.refetch();
      attendanceQuery.refetch();
      window.setTimeout(() => setRecent(null), 2000);
    },
    onError: (err: any) => toast.error(err.response?.data?.message || 'Failed to check in selected members'),
    onSettled: () => { scanBusyRef.current = false; },
  });

  const startCamera = async () => {
    const BarcodeDetectorCtor = (window as any).BarcodeDetector;
    if (!BarcodeDetectorCtor) { setStatus('unsupported'); return; }
    setStatus('starting');
    setCameraError('');
    try {
      const detector = new BarcodeDetectorCtor({ formats: ['qr_code'] });
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      streamRef.current = stream;
      if (!videoRef.current) return;
      videoRef.current.srcObject = stream;
      await videoRef.current.play();
      scanningRef.current = true;
      setStatus('scanning');
      const tick = async () => {
        if (!scanningRef.current || !videoRef.current) return;
        try {
          if (videoRef.current.readyState >= 2) {
            const codes = await detector.detect(videoRef.current);
            const value = codes?.[0]?.rawValue;
            if (!pendingDialog.current) {
              if (value) handleDetected(value);
              else if (lastScanRef.current && Date.now() - lastScanRef.current.at > 800) lastScanRef.current = null;
            }
          }
        } catch {}
        frameRef.current = requestAnimationFrame(tick);
      };
      frameRef.current = requestAnimationFrame(tick);
    } catch (err: any) {
      setStatus('error');
      setCameraError(err?.message || 'Could not open camera');
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(searchValue.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [searchValue]);
  useEffect(() => () => stopCamera(), []);

  const invalid = !token || validation.data?.valid === false;
  const church = validation.data?.church;
  const attendance = attendanceQuery.data;
  const recentUser = recent?.user;
  const recentName = recentUser ? `${recentUser.firstName} ${recentUser.lastName}` : recent?.guestName || 'Attendee';
  const recentContact = recentUser?.phone || recentUser?.email || recent?.guestEmail || recent?.guestPhone || '';
  const ticketed = Boolean(attendance?.event?.requiresTicket);
  const canConfirm = Boolean(recent && scanRequest?.preview && !scanError && (recent.eventDay ? recent.eventDay.status === 'pending' : !recent.alreadyCheckedIn));
  function closeResult() {
    if (scanMemberQr.isPending) return;
    pendingDialog.current = false;
    if (lastScanRef.current) lastScanRef.current.at = Date.now();
    setScanRequest(null);
    setRecent(null);
    setScanError('');
  }

  useEffect(() => {
    if (invalid && !invalidToastShownRef.current) {
      invalidToastShownRef.current = true;
      toast.error(validation.data?.message || 'Invalid scanner link');
    }
  }, [invalid, validation.data?.message]);

  if (validation.isLoading) {
    return <div className="flex min-h-screen items-center justify-center"><Loader2 className="h-8 w-8 animate-spin" /></div>;
  }

  if (validation.data?.valid && validation.data.type !== 'attendance_scanner') return <Navigate to={`/attendance/enter/${encodeURIComponent(token)}`} replace />;

  if (invalid || validation.isError) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4">
        <div className="max-w-md space-y-3"><Alert><ShieldAlert className="h-4 w-4" /><AlertDescription>{validation.data?.message || (validation.isError ? 'Could not verify the scanner link. Check your connection and try again.' : 'Invalid scanner link')}</AlertDescription></Alert><Button onClick={() => void validation.refetch()} disabled={validation.isFetching}>Try again</Button></div>
      </div>
    );
  }

  if (validation.data?.hasAccessCode && !codeVerified) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-muted/30 p-4">
        <Card className="w-full max-w-sm">
          <CardContent className="space-y-5 py-8">
            <div className="text-center"><Lock className="mx-auto h-9 w-9 text-accent" /><h1 className="mt-3 font-heading text-xl font-bold">Scanner Access Code</h1><p className="text-sm text-muted-foreground">Enter the 4-digit code to open scanner mode.</p></div>
            <div className="space-y-2"><Label>Access Code</Label><Input value={accessCode} onChange={e => { setAccessCode(e.target.value.replace(/\D/g, '').slice(0, 4)); setCodeError(''); }} inputMode="numeric" maxLength={4} className="text-center text-xl tracking-[0.4em]" /></div>
            {codeError && <p className="text-center text-sm text-destructive">{codeError}</p>}
            <Button className="w-full" disabled={accessCode.length !== 4 || verifyCode.isPending} onClick={() => verifyCode.mutate()}>{verifyCode.isPending ? 'Verifying...' : 'Open Scanner'}</Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!attendance) {
    return <div className="flex min-h-screen items-center justify-center p-4"><div className="max-w-md space-y-3">{attendanceQuery.isError ? <><Alert><ShieldAlert className="h-4 w-4" /><AlertDescription>{isAxiosError(attendanceQuery.error) ? attendanceQuery.error.response?.data?.message || 'Could not open attendance.' : 'Could not open attendance.'}</AlertDescription></Alert><Button onClick={() => void attendanceQuery.refetch()}>Try again</Button></> : <Loader2 className="h-8 w-8 animate-spin" />}</div></div>;
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4">
      <div className="flex items-start gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent text-accent-foreground"><Church className="h-5 w-5" /></div>
        <div className="min-w-0">
          <h1 className="font-heading text-2xl font-bold">Scan Attendee QR</h1>
          <p className="text-sm text-muted-foreground">{attendanceQuery.isLoading ? 'Loading attendance...' : `${attendance?.serviceType || validation.data?.serviceType || 'Attendance'} - ${attendance?.church?.name || church?.name || 'Church'}`}</p>
          {attendance?._count && <p className="text-xs text-muted-foreground">{attendance._count.participants} checked in</p>}
        </div>
      </div>

      {ticketed && <div className="grid grid-cols-2 gap-2">
        <Button variant={scanMode === 'ticket' ? 'default' : 'outline'} onClick={() => { stopCamera(); setScanMode('ticket'); }}>Scan ticket QR</Button>
        <Button variant={scanMode === 'member' ? 'default' : 'outline'} onClick={() => { stopCamera(); setScanMode('member'); }}>Scan member QR</Button>
      </div>}
      {attendance?.eventId && <p className="text-sm text-muted-foreground">Check-in records today’s event attendance.</p>}
      <Dialog open={!!scanRequest} onOpenChange={open => { if (!open) closeResult(); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>{canConfirm ? 'Confirm check-in' : scanError ? 'Check-in unavailable' : 'Attendance result'}</DialogTitle><DialogDescription>Move the QR code away before scanning the next attendee.</DialogDescription></DialogHeader>
          {scanMemberQr.isPending && <p>Processing…</p>}
          {scanError && <p role="alert" className="text-destructive">{scanError}</p>}
          {recent && <div className="space-y-2 rounded-lg border p-4">
            <p className="font-semibold">{recentName}</p><p className="break-all text-sm">{recentContact}</p>
            {recent.eventTicket && <p className="break-all text-sm">{recent.eventTicket.ticketNumber}</p>}
            <p className="text-sm">{recent.eventDay?.status === 'marked_absent' ? 'Marked absent by staff. Ask the organizer to review attendance.' : recent.eventDay?.status === 'already_present' || (!recent.eventDay && recent.alreadyCheckedIn) ? 'Already checked in' : canConfirm ? 'Ready to check in' : 'Checked in successfully'}{recent.eventDay?.day ? ` · ${recent.eventDay.day}` : ''}</p>
          </div>}
          <DialogFooter>
            <Button variant={canConfirm ? 'outline' : 'default'} disabled={scanMemberQr.isPending} onClick={closeResult}>{canConfirm ? 'Cancel' : 'Close'}</Button>
            {canConfirm && scanRequest && <Button disabled={scanMemberQr.isPending} onClick={() => { const request = { ...scanRequest, preview: false }; setScanRequest(request); scanMemberQr.mutate(request); }}>Check in</Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Card className="overflow-hidden">
        <CardContent className="p-0">
          <div className="relative aspect-[3/4] bg-slate-950 sm:aspect-video">
            <video ref={videoRef} className="h-full w-full object-cover" muted playsInline />
            {status !== 'scanning' && <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-white"><QrCode className="h-12 w-12 opacity-80" /><p className="text-sm opacity-80">{status === 'unsupported' ? 'Camera QR scanning is not supported. Use manual input below.' : status === 'error' ? cameraError : 'Open the camera and point it at a member QR.'}</p></div>}
            {status === 'scanning' && <div className="pointer-events-none absolute inset-0 flex items-center justify-center"><div className="h-56 w-56 rounded-2xl border-2 border-white/80 shadow-[0_0_0_999px_rgba(0,0,0,0.25)]" /></div>}
          </div>
        </CardContent>
      </Card>

      <div className="flex gap-2">
        {status === 'scanning' || status === 'starting' ? <Button variant="outline" className="flex-1" onClick={stopCamera}><XCircle className="mr-2 h-4 w-4" /> Cancel Scan</Button> : <Button className="flex-1" onClick={startCamera}><Camera className="mr-2 h-4 w-4" /> Open Camera</Button>}
      </div>

      <Card>
        <CardHeader className="pb-3"><CardTitle className="text-base">{ticketed ? 'Search registered attendees' : 'Search members'}</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
            <div className="relative min-w-0">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchValue}
                onChange={event => {
                  setSearchValue(event.target.value);
                  setSelectedIds(new Set());
                }}
                placeholder={ticketed ? 'Name, email, phone or ticket' : 'Name or email'}
                className="pl-9"
                autoComplete="off"
              />
            </div>
            {!ticketed && <Button className="min-w-24 px-3 text-xs sm:min-w-32 sm:text-sm" disabled={!selectedIds.size || addSelectedMembers.isPending || scanMemberQr.isPending} onClick={() => addSelectedMembers.mutate()}>
              {addSelectedMembers.isPending ? 'Checking...' : selectedIds.size ? `Check In ${selectedIds.size}` : 'Check In'}
            </Button>}
          </div>
          <div className="overflow-hidden rounded-lg border">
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
                (memberSearch.data?.data ?? []).map((member: any) => {
                  const name = `${member.firstName || ''} ${member.lastName || ''}`.trim() || 'Unnamed member';
                  const checked = selectedIds.has(member.id);
                  if (ticketed) return <div key={member.id} className="flex items-center justify-between gap-2 border-b p-3"><div className="min-w-0"><p className="font-medium">{name}</p><p className="break-all text-xs text-muted-foreground">{member.email} · {member.ticketNumber}</p></div><Button size="sm" variant="outline" onClick={() => handleDetected(member.ticketNumber, 'ticket', false)}>Select</Button></div>;
                  return (
                    <label key={member.id} className={`grid cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 border-b px-3 py-1.5 last:border-b-0 ${member.alreadyCheckedIn ? 'bg-muted/40 text-muted-foreground' : 'hover:bg-muted/40'}`}>
                      <Checkbox
                        checked={checked}
                        disabled={member.alreadyCheckedIn && !attendance?.eventId}
                        onCheckedChange={value => setSelectedIds(current => {
                          const next = new Set(current);
                          if (value === true) next.add(member.id);
                          else next.delete(member.id);
                          return next;
                        })}
                      />
                      <div className="min-w-0 leading-tight">
                        <div className="truncate text-sm font-medium">{name} {member.memberType === 'child' && <span className="text-xs text-accent">(Child)</span>}</div>
                        {member.email && <div className="truncate text-xs text-muted-foreground">{member.email}</div>}
                      </div>
                      <div className="max-w-[110px] truncate text-right text-xs text-muted-foreground sm:max-w-[150px]">{member.alreadyCheckedIn ? 'Checked in' : member.phone || ''}</div>
                    </label>
                  );
                })
              ) : (
                <div className="px-3 py-6 text-center text-sm text-muted-foreground">No members found.</div>
              )}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
