import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { apiErrorMessage } from '@/lib/api-error';
import { eventCertificates, type CertificateConfig, type CertificateField, type CertificateSettings } from '@/services/event-certificates';
import { CertificateTemplateCanvas } from './CertificateTemplateCanvas';

export function EventCertificateDialog({ event, onClose }: { event: { id: string; title: string }; onClose: () => void }) {
  const config = useQuery({ queryKey: ['event-certificate-config', event.id], queryFn: () => eventCertificates.getConfig(event.id) });
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl lg:max-w-5xl">
      <DialogHeader><DialogTitle>Participation certificates</DialogTitle><DialogDescription>{event.title}</DialogDescription></DialogHeader>
      {config.data ? <CertificateSettingsForm eventId={event.id} config={config.data} onSave={onClose} />
        : config.isError ? <Button variant="outline" onClick={() => void config.refetch()}>Retry loading settings</Button>
        : <p role="status">Loading certificate settings…</p>}
    </DialogContent>
  </Dialog>;
}

function fieldWidth(field: CertificateField, fallback: number) {
  if (field.width !== undefined) return field.width;
  const available = field.align === 'center' ? Math.min(field.x, 1 - field.x) * 2
    : field.align === 'right' ? field.x : 1 - field.x;
  return Math.min(fallback, Math.max(0.04, available));
}

function CertificateSettingsForm({ eventId, config, onSave }: { eventId: string; config: CertificateConfig; onSave: () => void }) {
  const [settings, setSettings] = useState<CertificateSettings>({
    enabled: config.enabled, eligibility: config.eligibility,
    nameField: config.nameField ? { ...config.nameField, width: fieldWidth(config.nameField, 0.6) } : null,
    daysField: config.daysField ? { ...config.daysField, width: fieldWidth(config.daysField, 0.42) } : null,
  });
  const [file, setFile] = useState<File | null>(null);
  const [active, setActive] = useState<'nameField' | 'daysField'>('nameField');
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: () => eventCertificates.saveConfig(eventId, settings, file),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['event-certificate-config', eventId] }); toast.success('Certificate settings saved'); onSave(); },
    onError: error => toast.error(apiErrorMessage(error, 'Could not save certificate settings')),
  });
  const source = file ?? config.template;
  const days = config.eventDays.length;
  const activeField = settings[active];
  const readOnly = Boolean(config.finalizedAt);
  function setPosition(field: typeof active, x: number, y: number) {
    setSettings(current => ({ ...current, [field]: { size: field === 'nameField' ? 28 : 14, width: field === 'nameField' ? 0.6 : 0.42, align: 'center',
      ...current[field], x, y } }));
  }
  function updateField(change: Partial<CertificateField>) {
    if (activeField) setSettings(current => ({ ...current, [active]: { ...activeField, ...change } }));
  }
  function resizeField(field: typeof active, width: number, size: number) {
    setSettings(current => current[field] ? { ...current, [field]: { ...current[field]!, width, size } } : current);
  }

  return <div className="space-y-4">
    <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_240px]">
      <div className="space-y-2">
        {source ? <CertificateTemplateCanvas source={source} fields={settings} active={active} days={days} readOnly={readOnly} onPosition={setPosition} onResize={resizeField} />
          : <div className="rounded border border-dashed p-8 text-center text-sm text-muted-foreground">Upload a certificate image (PNG or JPG) to place the fields.</div>}
      </div>
      <fieldset disabled={readOnly || save.isPending} className="min-w-0 space-y-3">
        <Label className="flex items-center gap-2"><Checkbox checked={settings.enabled} disabled={readOnly || save.isPending}
          onCheckedChange={enabled => setSettings(current => ({ ...current, enabled: enabled === true }))} /> Enable certificates</Label>
        <Label htmlFor="event-certificate-template">Certificate image (PNG or JPG)</Label>
        <Input id="event-certificate-template" type="file" accept="image/png,image/jpeg,.png,.jpg,.jpeg" onChange={event => {
          const next = event.target.files?.[0];
          if (next && !['image/png', 'image/jpeg'].includes(next.type)) { event.target.value = ''; toast.error('Choose a PNG or JPG image.'); return; }
          if (next && next.size > 4_000_000) { event.target.value = ''; toast.error('Choose an image smaller than 4 MB.'); return; }
          setFile(next ?? null);
        }} />
        {days > 1 && <div className="space-y-1">
          <Label htmlFor="certificate-eligibility">Eligibility</Label>
          <Select value={settings.eligibility} disabled={readOnly || save.isPending} onValueChange={(eligibility: CertificateSettings['eligibility']) => setSettings(value => ({ ...value, eligibility }))}>
            <SelectTrigger id="certificate-eligibility"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="any">Any event day</SelectItem><SelectItem value="all">All event days</SelectItem></SelectContent>
          </Select>
        </div>}
        {source && <div className="space-y-2">
          <Label htmlFor="certificate-field">Field to position</Label>
          <Select value={active} onValueChange={(value: typeof active) => setActive(value)}>
            <SelectTrigger id="certificate-field"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="nameField">Participant name</SelectItem><SelectItem value="daysField">Days attended</SelectItem></SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">Drag the field to move it. Drag its right edge to change width, bottom edge to change text height, or the corner to resize both.</p>
          <Button size="sm" variant="outline" onClick={() => setPosition(active, 0.5, active === 'nameField' ? 0.5 : 0.65)}>Place in center</Button>
          {activeField && <div className="grid grid-cols-2 gap-2">
            <div><Label htmlFor="certificate-field-size">Font size</Label><Input id="certificate-field-size" type="number" min={8} max={96} value={activeField.size}
              onChange={event => updateField({ size: Math.min(96, Math.max(8, Number(event.target.value))) })} /></div>
            <div><Label htmlFor="certificate-field-align">Alignment</Label><Select value={activeField.align} onValueChange={(align: CertificateField['align']) => updateField({ align })}>
              <SelectTrigger id="certificate-field-align"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="left">Left</SelectItem><SelectItem value="center">Center</SelectItem><SelectItem value="right">Right</SelectItem></SelectContent>
            </Select></div>
          </div>}
        </div>}
      </fieldset>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm text-muted-foreground">{readOnly ? 'Certificates for this event have been finalized.' : 'ICIMS issues certificates automatically after the event closes and emails attendees with an email address.'}</p>
      {!readOnly && <Button onClick={() => save.mutate()} disabled={save.isPending || (settings.enabled && (!source || !settings.nameField || !settings.daysField))}>{save.isPending ? 'Saving…' : 'Save settings'}</Button>}
    </div>
  </div>;
}
