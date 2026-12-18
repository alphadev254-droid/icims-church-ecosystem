import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { jsPDF } from 'jspdf';
import { attendanceService, type AttendanceRecord } from '@/services/attendance';
import { buildPublicCheckInUrl } from '@/lib/public-links';
import { dateTimeLocalToIso, toDateTimeLocalInputValue } from '@/lib/date-time';
import { Button } from '@/components/ui/button';
import { DateTimePicker } from '@/components/ui/date-time-picker';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Badge } from '@/components/ui/badge';
import { Camera, ChevronDown, Copy, Download, FileText, ImageIcon, Loader2, Power, QrCode, RefreshCcw, Square } from 'lucide-react';
import { toast } from 'sonner';
import { sharedAccessService } from '@/services/sharedAccess';
import { Input } from '@/components/ui/input';

function safeFileName(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'attendance';
}

export function AttendanceQrDialog({
  record,
  subdomain,
  canUpdate,
  onOpenScanner,
  onClose,
}: {
  record: AttendanceRecord;
  subdomain?: string | null;
  canUpdate: boolean;
  onOpenScanner?: () => void;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [localRecord, setLocalRecord] = useState(record);
  const [activeFrom, setActiveFrom] = useState(toDateTimeLocalInputValue(record.qrActiveFrom));
  const [activeUntil, setActiveUntil] = useState(toDateTimeLocalInputValue(record.qrActiveUntil));
  const [shareOpen, setShareOpen] = useState(false);
  const [shareExpiry, setShareExpiry] = useState(toDateTimeLocalInputValue(record.qrActiveUntil || new Date(Date.now() + 3600000).toISOString()));
  const [shareCode, setShareCode] = useState('');
  const [shareLimit, setShareLimit] = useState('');
  const [scannerUrl, setScannerUrl] = useState('');
  const shareScanner = useMutation({
    mutationFn: () => {
      const expiresAt = dateTimeLocalToIso(shareExpiry);
      if (!expiresAt || new Date(expiresAt) <= new Date()) throw new Error('Choose a future expiry time.');
      if (shareCode && !/^\d{4}$/.test(shareCode)) throw new Error('Enter a four-digit access code.');
      const usageLimit = shareLimit ? Number(shareLimit) : undefined;
      if (usageLimit !== undefined && (!Number.isSafeInteger(usageLimit) || usageLimit < 1)) throw new Error('Enter a positive usage limit.');
      return sharedAccessService.generateScannerLink(record.id, { expiresAt, usageLimit, ...(shareCode ? { accessCode: shareCode } : {}) });
    },
    onSuccess: link => {
      setScannerUrl(`${window.location.origin}/attendance/scan/${link.token}`);
      qc.invalidateQueries({ queryKey: ['my-links'] });
      toast.success('Scanner link saved');
    },
    onError: (error: any) => toast.error(error.response?.data?.message || error.message || 'Could not generate scanner link'),
  });

  const checkInUrl = useMemo(() => (
    localRecord.qrToken ? buildPublicCheckInUrl(localRecord.qrToken, subdomain) : ''
  ), [localRecord.qrToken, subdomain]);
  const qrImageUrl = checkInUrl
    ? `https://api.qrserver.com/v1/create-qr-code/?size=320x320&margin=16&data=${encodeURIComponent(checkInUrl)}`
    : '';

  const refreshAttendance = (updated: AttendanceRecord) => {
    setLocalRecord(updated);
    setActiveFrom(toDateTimeLocalInputValue(updated.qrActiveFrom));
    setActiveUntil(toDateTimeLocalInputValue(updated.qrActiveUntil));
    qc.invalidateQueries({ queryKey: ['attendance'] });
  };

  const saveSettings = useMutation({
    mutationFn: () => {
      const qrActiveFrom = dateTimeLocalToIso(activeFrom);
      const qrActiveUntil = dateTimeLocalToIso(activeUntil);
      if (activeFrom && !qrActiveFrom) throw new Error('Invalid active from date');
      if (activeUntil && !qrActiveUntil) throw new Error('Invalid active until date');
      if (qrActiveFrom && qrActiveUntil && new Date(qrActiveUntil) <= new Date(qrActiveFrom)) {
        throw new Error('Active until must be after active from');
      }
      return attendanceService.updateQrSettings(localRecord.id, {
        digitalCheckInEnabled: true,
        qrActiveFrom,
        qrActiveUntil,
      });
    },
    onSuccess: (updated) => {
      refreshAttendance(updated);
      toast.success('QR settings saved');
    },
    onError: (err: any) => toast.error(err.response?.data?.message || err.message || 'Failed to save QR settings'),
  });

  const activateQr = useMutation({
    mutationFn: () => attendanceService.activateQr(localRecord.id),
    onSuccess: (updated) => {
      refreshAttendance(updated);
      toast.success('QR check-in activated');
    },
    onError: (err: any) => toast.error(err.response?.data?.message || 'Failed to activate QR'),
  });

  const closeQr = useMutation({
    mutationFn: () => attendanceService.closeQr(localRecord.id),
    onSuccess: (updated) => {
      refreshAttendance(updated);
      toast.success('QR check-in closed');
    },
    onError: (err: any) => toast.error(err.response?.data?.message || 'Failed to close QR'),
  });

  const regenerateQr = useMutation({
    mutationFn: () => attendanceService.regenerateQr(localRecord.id),
    onSuccess: (updated) => {
      refreshAttendance(updated);
      toast.success('QR code regenerated');
    },
    onError: (err: any) => toast.error(err.response?.data?.message || 'Failed to regenerate QR'),
  });

  const copyLink = async () => {
    if (!checkInUrl) return;
    await navigator.clipboard.writeText(checkInUrl);
    toast.success('Check-in link copied');
  };

  const downloadPng = async () => {
    if (!qrImageUrl) return;
    try {
      const response = await fetch(qrImageUrl);
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = `${safeFileName(localRecord.serviceType || 'attendance')}-check-in-qr.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
    } catch {
      toast.error('Failed to download PNG');
    }
  };

  const downloadPdf = async () => {
    if (!qrImageUrl) return;
    try {
      const response = await fetch(qrImageUrl);
      const blob = await response.blob();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const title = localRecord.serviceType || 'Attendance Check-in';
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(22);
      doc.text(title, 105, 30, { align: 'center' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(11);
      doc.text(new Date(localRecord.date).toLocaleDateString(), 105, 40, { align: 'center' });
      doc.addImage(dataUrl, 'PNG', 55, 55, 100, 100);
      doc.setFontSize(12);
      doc.text('Scan this QR code to check in for attendance.', 105, 170, { align: 'center' });
      const lines = doc.splitTextToSize(checkInUrl, 160);
      doc.setFontSize(9);
      doc.text(lines, 105, 182, { align: 'center' });
      doc.save(`${safeFileName(title)}-check-in-qr.pdf`);
    } catch {
      toast.error('Failed to download PDF');
    }
  };

  const status = localRecord.qrStatus || 'draft';

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-5xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-heading">QR Check-in</DialogTitle>
        </DialogHeader>

        <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
          <div className="space-y-4">
            <div className="rounded-lg border bg-muted/30 p-4 text-center">
              {qrImageUrl ? (
                <img src={qrImageUrl} alt="Attendance check-in QR code" className="mx-auto h-64 w-64 rounded-md bg-white p-2" />
              ) : (
                <div className="mx-auto flex h-64 w-64 flex-col items-center justify-center rounded-md bg-white text-muted-foreground">
                  <QrCode className="h-10 w-10" />
                  <p className="mt-2 text-sm">Save or activate to generate QR</p>
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={copyLink} disabled={!checkInUrl}>
                <Copy className="mr-2 h-4 w-4" /> Copy
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" disabled={!qrImageUrl}>
                    <Download className="mr-2 h-4 w-4" /> Download QR <ChevronDown className="ml-2 h-3.5 w-3.5" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuItem onClick={downloadPng}>
                    <ImageIcon className="mr-2 h-4 w-4" /> Download PNG
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={downloadPdf}>
                    <FileText className="mr-2 h-4 w-4" /> Download PDF
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              {canUpdate && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    if (confirm('Regenerate this QR code? The old QR link will stop working.')) regenerateQr.mutate();
                  }}
                  disabled={regenerateQr.isPending}
                >
                  <RefreshCcw className="mr-2 h-4 w-4" /> Regenerate
                </Button>
              )}
            </div>

            {checkInUrl && (
              <p className="break-all rounded-md bg-muted p-3 text-xs text-muted-foreground">{checkInUrl}</p>
            )}
          </div>

          <div className="space-y-5">
            <div className="rounded-lg border p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-medium">{localRecord.event?.title || localRecord.serviceType}</p>
                  <p className="text-xs text-muted-foreground">{new Date(localRecord.date).toLocaleDateString()}</p>
                </div>
                <Badge variant={status === 'active' ? 'default' : status === 'closed' ? 'secondary' : 'outline'}>
                  {status}
                </Badge>
              </div>

              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Active from</Label>
                  <DateTimePicker value={activeFrom} onChange={setActiveFrom} disabled={!canUpdate} placeholder="Pick active from" />
                </div>
                <div className="space-y-1.5">
                  <Label>Active until</Label>
                  <DateTimePicker value={activeUntil} onChange={setActiveUntil} disabled={!canUpdate} placeholder="Pick active until" />
                </div>
              </div>

              {canUpdate && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {onOpenScanner && <Button onClick={onOpenScanner}><Camera className="mr-2 h-4 w-4" /> Open Scanner</Button>}
                  <Button variant="outline" onClick={() => setShareOpen(value => !value)}>Share scanner link</Button>
                  <Button variant="outline" onClick={() => saveSettings.mutate()} disabled={saveSettings.isPending}>
                    {saveSettings.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    Save Window
                  </Button>
                  {status === 'active' ? (
                    <Button variant="outline" onClick={() => closeQr.mutate()} disabled={closeQr.isPending}>
                      <Square className="mr-2 h-4 w-4" /> Close
                    </Button>
                  ) : (
                    <Button onClick={() => activateQr.mutate()} disabled={activateQr.isPending}>
                      <Power className="mr-2 h-4 w-4" /> Activate
                    </Button>
                  )}
                </div>
              )}
              {canUpdate && shareOpen && <div className="mt-4 space-y-3 rounded-lg border p-4">
                <h3 className="font-medium">Shared staff scanner</h3>
                <p className="text-sm text-muted-foreground">Share with the person checking in attendees. The link expires at the selected time.</p>
                <div className="space-y-1"><Label>Link expires at</Label><DateTimePicker value={shareExpiry} onChange={setShareExpiry} /></div>
                <div className="space-y-1"><Label htmlFor="scanner-access-code">Access code (optional)</Label><Input id="scanner-access-code" inputMode="numeric" maxLength={4} value={shareCode} onChange={e => setShareCode(e.target.value.replace(/\D/g, ''))} placeholder="Four digits" /></div>
                <div className="space-y-1"><Label htmlFor="scanner-usage-limit">Check-in limit (optional)</Label><Input id="scanner-usage-limit" type="number" min={1} step={1} value={shareLimit} onChange={e => setShareLimit(e.target.value)} placeholder="Unlimited" /></div>
                <Button disabled={shareScanner.isPending} onClick={() => shareScanner.mutate()}>{shareScanner.isPending ? 'Saving…' : 'Generate scanner link'}</Button>
                {scannerUrl && <div className="flex flex-wrap gap-2"><Input readOnly value={scannerUrl} aria-label="Scanner link" /><Button variant="outline" onClick={() => { void navigator.clipboard.writeText(scannerUrl); toast.success('Scanner link copied'); }}><Copy className="mr-2 h-4 w-4" /> Copy link</Button></div>}
              </div>}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
