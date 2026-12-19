import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { sharedAccessService, sharedAttendanceUrl } from '@/services/sharedAccess';
import type { AttendanceRecord } from '@/services/attendance';
import { dateTimeLocalToIso, toDateTimeLocalInputValue } from '@/lib/date-time';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { DateTimePicker } from '@/components/ui/date-time-picker';
import { toast } from 'sonner';

export function StaffScannerLinkDialog({ record, onClose, mode = 'scanner' }: { record: AttendanceRecord; onClose: () => void; mode?: 'scanner' | 'entry' }) {
  const qc = useQueryClient();
  const scanner = mode === 'scanner';
  const type = scanner ? 'attendance_scanner' : 'attendance';
  const existingLink = scanner ? record.scannerAccessLink || record.sharedAccessLink : record.sharedAccessLink;
  const existing = existingLink?.type === type ? existingLink : null;
  const [validFrom, setValidFrom] = useState(toDateTimeLocalInputValue(existing?.validFrom || new Date()));
  const [expiry, setExpiry] = useState(toDateTimeLocalInputValue(existing?.expiresAt || record.qrActiveUntil || new Date(Date.now() + 3600000).toISOString()));
  const [code, setCode] = useState('');
  const [limit, setLimit] = useState(existing?.usageLimit?.toString() || '');
  const [url, setUrl] = useState(existing ? sharedAttendanceUrl(existing) : '');
  const save = useMutation({
    mutationFn: () => {
      const expiresAt = dateTimeLocalToIso(expiry);
      const startsAt = dateTimeLocalToIso(validFrom);
      if (!startsAt || !expiresAt || new Date(expiresAt) <= new Date() || new Date(expiresAt) <= new Date(startsAt)) throw new Error('Choose a valid start and future expiry time.');
      if (code && !/^\d{4}$/.test(code)) throw new Error('Enter a four-digit access code.');
      const usageLimit = limit ? Number(limit) : undefined;
      if (usageLimit !== undefined && (!Number.isSafeInteger(usageLimit) || usageLimit < 1)) throw new Error('Enter a positive check-in limit.');
      const settings = { validFrom: startsAt, expiresAt, usageLimit, ...(code ? { accessCode: code } : {}) };
      return scanner ? sharedAccessService.generateScannerLink(record.id, settings) : sharedAccessService.generateEntryLink(record.id, settings);
    },
    onSuccess: link => {
      setUrl(sharedAttendanceUrl({ type, token: link.token }));
      qc.invalidateQueries({ queryKey: ['my-links'] });
      qc.invalidateQueries({ queryKey: ['attendance'] });
      qc.invalidateQueries({ queryKey: ['attendance-detail', record.id] });
      toast.success('Attendance link saved');
    },
    onError: (error: any) => toast.error(error.response?.data?.message || error.message || 'Could not generate scanner link'),
  });
  return <Dialog open onOpenChange={open => { if (!open && !save.isPending) onClose(); }}>
    <DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>{scanner ? 'Staff scanner link' : 'Manual attendance entry link'}</DialogTitle>
        <DialogDescription>{scanner ? 'Give check-in staff a link to scan and confirm attendees for' : 'Share a link for manual attendance entry for'} {record.event?.title || record.service?.title || record.serviceType}.</DialogDescription>
      </DialogHeader>
      <div className="space-y-4">
        <div className="space-y-1"><Label>Active from</Label><DateTimePicker value={validFrom} onChange={setValidFrom} disabled={save.isPending} /></div>
        <div className="space-y-1"><Label>Link expires at</Label><DateTimePicker value={expiry} onChange={setExpiry} disabled={save.isPending} /></div>
        <div className="space-y-1"><Label htmlFor="staff-scanner-code">Access code (optional)</Label><Input id="staff-scanner-code" inputMode="numeric" maxLength={4} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} placeholder="Four digits" /></div>
        <div className="space-y-1"><Label htmlFor="staff-scanner-limit">Check-in limit (optional)</Label><Input id="staff-scanner-limit" type="number" min={1} step={1} value={limit} onChange={e => setLimit(e.target.value)} placeholder="Unlimited" /></div>
        {url && <div className="space-y-2"><Label>Attendance link</Label><Input readOnly value={url} aria-label="Attendance link" /><Button variant="outline" onClick={async () => {
          try { await navigator.clipboard.writeText(url); toast.success('Staff scanner link copied'); }
          catch { toast.error('Select and copy the link manually.'); }
        }}>Copy link</Button></div>}
        <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose} disabled={save.isPending}>Close</Button><Button disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'Saving…' : url ? 'Save link settings' : 'Generate link'}</Button></div>
      </div>
    </DialogContent>
  </Dialog>;
}
