import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { sharedAccessService } from '@/services/sharedAccess';
import type { AttendanceRecord } from '@/services/attendance';
import { dateTimeLocalToIso, toDateTimeLocalInputValue } from '@/lib/date-time';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { DateTimePicker } from '@/components/ui/date-time-picker';
import { toast } from 'sonner';

export function StaffScannerLinkDialog({ record, onClose }: { record: AttendanceRecord; onClose: () => void }) {
  const qc = useQueryClient();
  const [expiry, setExpiry] = useState(toDateTimeLocalInputValue(record.qrActiveUntil || new Date(Date.now() + 3600000).toISOString()));
  const [code, setCode] = useState('');
  const [limit, setLimit] = useState('');
  const [url, setUrl] = useState('');
  const save = useMutation({
    mutationFn: () => {
      const expiresAt = dateTimeLocalToIso(expiry);
      if (!expiresAt || new Date(expiresAt) <= new Date()) throw new Error('Choose a future expiry time.');
      if (code && !/^\d{4}$/.test(code)) throw new Error('Enter a four-digit access code.');
      const usageLimit = limit ? Number(limit) : undefined;
      if (usageLimit !== undefined && (!Number.isSafeInteger(usageLimit) || usageLimit < 1)) throw new Error('Enter a positive check-in limit.');
      return sharedAccessService.generateScannerLink(record.id, { expiresAt, usageLimit, ...(code ? { accessCode: code } : {}) });
    },
    onSuccess: link => {
      setUrl(`${window.location.origin}/attendance/scan/${link.token}`);
      qc.invalidateQueries({ queryKey: ['my-links'] });
      toast.success('Staff scanner link saved');
    },
    onError: (error: any) => toast.error(error.response?.data?.message || error.message || 'Could not generate scanner link'),
  });
  return <Dialog open onOpenChange={open => { if (!open && !save.isPending) onClose(); }}>
    <DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>Staff scanner link</DialogTitle>
        <DialogDescription>Give check-in staff a link to scan and confirm attendees for {record.event?.title || record.service?.title || record.serviceType}.</DialogDescription>
      </DialogHeader>
      <div className="space-y-4">
        <div className="space-y-1"><Label>Link expires at</Label><DateTimePicker value={expiry} onChange={setExpiry} disabled={save.isPending} /></div>
        <div className="space-y-1"><Label htmlFor="staff-scanner-code">Access code (optional)</Label><Input id="staff-scanner-code" inputMode="numeric" maxLength={4} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} placeholder="Four digits" /></div>
        <div className="space-y-1"><Label htmlFor="staff-scanner-limit">Check-in limit (optional)</Label><Input id="staff-scanner-limit" type="number" min={1} step={1} value={limit} onChange={e => setLimit(e.target.value)} placeholder="Unlimited" /></div>
        {url && <div className="space-y-2"><Label>Staff scanner URL</Label><Input readOnly value={url} aria-label="Staff scanner URL" /><Button variant="outline" onClick={async () => {
          try { await navigator.clipboard.writeText(url); toast.success('Staff scanner link copied'); }
          catch { toast.error('Select and copy the link manually.'); }
        }}>Copy link</Button></div>}
        <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose} disabled={save.isPending}>Close</Button><Button disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'Saving…' : 'Generate staff scanner link'}</Button></div>
      </div>
    </DialogContent>
  </Dialog>;
}
