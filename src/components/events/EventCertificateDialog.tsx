import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { apiErrorMessage } from '@/lib/api-error';
import { downloadCertificateTemplate, eventCertificates, type CertificateConfig, type CertificateField, type CertificateSettings } from '@/services/event-certificates';
import { CertificateTemplateCanvas } from './CertificateTemplateCanvas';

export function EventCertificateDialog({ event, onClose }: { event: { id: string; title: string }; onClose: () => void }) {
  const config = useQuery({ queryKey: ['event-certificate-config', event.id], queryFn: () => eventCertificates.getConfig(event.id) });
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl md:flex md:flex-col md:overflow-hidden lg:max-w-5xl">
      <DialogHeader className="shrink-0"><DialogTitle>Participation certificates</DialogTitle><DialogDescription>{event.title}</DialogDescription></DialogHeader>
      {config.data ? <CertificateSettingsForm key={event.id} eventId={event.id} config={config.data} onSave={onClose} />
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
    enabled: config.enabled, eligibility: config.eligibility === 'any' ? 'minimum' : config.eligibility,
    minimumDays: config.minimumDays ?? 1,
    nameField: config.nameField ? { ...config.nameField, width: fieldWidth(config.nameField, 0.6) } : null,
    daysField: config.daysField ? { ...config.daysField, width: fieldWidth(config.daysField, 0.42) } : null,
  });
  const [file, setFile] = useState<File | null>(null);
  const [previewedFile, setPreviewedFile] = useState<File | null>(null);
  const [removeTemplate, setRemoveTemplate] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [active, setActive] = useState<'nameField' | 'daysField'>('nameField');
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: () => eventCertificates.saveConfig(eventId, { ...settings, enabled: settings.enabled && !removeTemplate }, file, removeTemplate),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['event-certificate-config', eventId] }); toast.success('Certificate settings saved'); onSave(); },
    onError: error => toast.error(apiErrorMessage(error, 'Could not save certificate settings')),
  });
  const source = file ?? (removeTemplate ? null : config.template);
  const days = config.eventDays.length;
  const minimum = settings.minimumDays;
  const invalidMinimum = settings.eligibility === 'minimum'
    && (minimum === null || !Number.isInteger(minimum) || minimum < 1 || minimum > days);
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
  function showSavedTemplate() {
    if (!config.template) return;
    try { downloadCertificateTemplate(config.template); }
    catch { toast.error('Could not download the saved template.'); }
  }

  return <div className="flex flex-col gap-4 md:min-h-0">
    <div className="grid gap-4 md:min-h-0 md:grid-cols-[minmax(0,1fr)_240px] md:grid-rows-[minmax(0,1fr)]">
      <div className="min-h-0 md:overflow-y-auto">
        {source ? <CertificateTemplateCanvas source={source} fields={settings} active={active} days={days}
          readOnly={readOnly || save.isPending} onPosition={setPosition} onResize={resizeField} onFileReady={setPreviewedFile} />
          : <div className="rounded border border-dashed p-8 text-center text-sm text-muted-foreground">Upload a PDF, PNG, or JPG to preview the certificate and place its fields.</div>}
      </div>
      <div role="region" aria-label="Certificate settings" tabIndex={0}
        className="min-h-0 min-w-0 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring md:overflow-y-auto md:overscroll-contain md:[scrollbar-width:none] md:[&::-webkit-scrollbar]:hidden">
      <fieldset disabled={readOnly || save.isPending} className="min-w-0 space-y-3">
        <Label className="flex items-center gap-2"><Checkbox checked={settings.enabled && !removeTemplate} disabled={readOnly || save.isPending || removeTemplate}
          onCheckedChange={enabled => setSettings(current => ({ ...current, enabled: enabled === true }))} /> Enable certificates</Label>
        <div className="space-y-2 rounded-md border p-3">
          <p className="text-sm font-medium">Certificate template</p>
          <p className="break-all text-sm text-muted-foreground">
            {file ? file.name : removeTemplate ? 'Saving will remove the template and turn off certificates.' : config.template ? 'Saved template' : 'No template uploaded'}
          </p>
          {!readOnly && <p className="text-xs text-muted-foreground">Single-page PDF, PNG, or JPG. Up to 4 MB.</p>}
          <div className="flex flex-wrap gap-2">
            {!readOnly && <Button type="button" size="sm" variant="outline" onClick={() => fileInput.current?.click()}>
              {source ? 'Replace file' : 'Upload file'}
            </Button>}
            {file && <Button type="button" size="sm" variant="ghost" onClick={() => setFile(null)}>Discard new file</Button>}
            {!file && config.template && !removeTemplate && <>
              <Button type="button" size="sm" variant="outline" onClick={showSavedTemplate}>Download</Button>
              {!readOnly && <Button type="button" size="sm" variant="ghost" className="text-destructive"
                onClick={() => setRemoveTemplate(true)}>Remove</Button>}
            </>}
            {removeTemplate && <Button type="button" size="sm" variant="ghost" onClick={() => setRemoveTemplate(false)}>Undo removal</Button>}
          </div>
          <input ref={fileInput} aria-label="Select certificate template" type="file" className="hidden"
            accept="application/pdf,image/png,image/jpeg,.pdf,.png,.jpg,.jpeg" onChange={event => {
              const next = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (!next) return;
              if (!/\.(pdf|png|jpe?g)$/i.test(next.name)) { toast.error('Choose a PDF, PNG, or JPG file.'); return; }
              if (next.size > 4_000_000) { toast.error('The template must be 4 MB or smaller.'); return; }
              setPreviewedFile(null);
              setFile(next);
              setRemoveTemplate(false);
            }} />
        </div>
        {(days > 1 || invalidMinimum) && <div className="space-y-2">
          <Label htmlFor="certificate-eligibility">Eligibility</Label>
          <Select value={settings.eligibility} disabled={readOnly || save.isPending} onValueChange={(eligibility: CertificateSettings['eligibility']) => setSettings(value => ({ ...value, eligibility }))}>
            <SelectTrigger id="certificate-eligibility"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="minimum">Minimum days attended</SelectItem><SelectItem value="all">All event days</SelectItem></SelectContent>
          </Select>
          {settings.eligibility === 'minimum' && <div className="space-y-1">
            <Label htmlFor="certificate-minimum-days">Minimum days</Label>
            <Input id="certificate-minimum-days" type="number" min={1} max={days} step={1} value={minimum ?? ''}
              aria-invalid={invalidMinimum} aria-describedby="certificate-minimum-days-help"
              onChange={event => {
                const value = event.currentTarget.valueAsNumber;
                setSettings(current => ({ ...current, minimumDays: Number.isNaN(value) ? null : value }));
              }} />
            <p id="certificate-minimum-days-help" className={invalidMinimum ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>
              {invalidMinimum ? `Enter a whole number from 1 to ${days}.` : 'Enter 1 to qualify someone who attended any event day.'}
            </p>
          </div>}
        </div>}
        {source && <div className="space-y-2">
          <Label htmlFor="certificate-field">Field to position</Label>
          <Select value={active} onValueChange={(value: typeof active) => setActive(value)}>
            <SelectTrigger id="certificate-field"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="nameField">Participant name</SelectItem>
              {settings.daysField && <SelectItem value="daysField">Days attended</SelectItem>}
            </SelectContent>
          </Select>
          {!readOnly && (settings.daysField
            ? <Button type="button" size="sm" variant="outline" onClick={() => {
              setSettings(current => ({ ...current, daysField: null }));
              setActive('nameField');
            }}>Remove days attended</Button>
            : <Button type="button" size="sm" variant="outline" onClick={() => {
              setPosition('daysField', 0.5, 0.65);
              setActive('daysField');
            }}>Add days attended (optional)</Button>)}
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
    </div>
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
      <p className="text-sm text-muted-foreground">{readOnly ? 'Certificates for this event have been finalized.' : 'Staff have one hour after the scheduled event end to correct attendance. ICIMS then issues certificates and emails eligible attendees with an email address.'}</p>
      {!readOnly && <Button onClick={() => save.mutate()} disabled={save.isPending || invalidMinimum || Boolean(file && file !== previewedFile)
        || (!removeTemplate && settings.enabled && (!source || !settings.nameField))}>
        {save.isPending ? 'Saving…' : 'Save settings'}
      </Button>}
    </div>
  </div>;
}
