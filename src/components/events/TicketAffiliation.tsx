import { useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { eventsService, type TicketAffiliation } from '@/services/events';

type AffiliationType = TicketAffiliation['type'];

const emptyDraft = { type: '' as AffiliationType | '', churchId: '', churchName: '', noChurch: false };

export function useTicketAffiliation(eventId: string | undefined, open: boolean, source: 'public' | 'manual' = 'public') {
  const [draft, setDraft] = useState(emptyDraft);
  const options = useQuery({
    queryKey: ['ticket-affiliations', source, eventId],
    queryFn: () => source === 'manual' ? eventsService.getManualTicketAffiliations(eventId!) : eventsService.getTicketAffiliations(eventId!),
    enabled: open && Boolean(eventId),
  });
  const branches = draft.type === 'listed_member' ? options.data?.listed : options.data?.other;
  let value: TicketAffiliation | undefined;
  if (draft.type === 'guest') {
    const name = draft.churchName.trim();
    if (draft.noChurch || (name && !/[\x00-\x1f\x7f]/.test(name))) {
      value = { type: 'guest', churchName: draft.noChurch ? null : name };
    }
  } else if (draft.type && branches?.some(branch => branch.id === draft.churchId)) {
    value = { type: draft.type, churchId: draft.churchId };
  }
  return { draft, setDraft, options, branches, value, reset: () => setDraft(emptyDraft) };
}

export function TicketAffiliationFields({ selection, disabled, staff = false }: {
  selection: ReturnType<typeof useTicketAffiliation>;
  disabled?: boolean;
  staff?: boolean;
}) {
  const id = useId();
  const { draft, setDraft, options, branches } = selection;
  return (
    <fieldset className="space-y-3 rounded-lg border p-3" disabled={disabled}>
      <legend className="px-1 text-sm font-semibold">Church affiliation</legend>
      <Label htmlFor={`${id}-type`}>{staff ? 'How is the attendee affiliated?' : 'How are you attending?'}</Label>
      <Select value={draft.type} disabled={disabled} onValueChange={(type: AffiliationType) => setDraft({ type, churchId: '', churchName: '', noChurch: false })}>
        <SelectTrigger id={`${id}-type`}><SelectValue placeholder="Choose an affiliation" /></SelectTrigger>
        <SelectContent>
          <SelectItem value="listed_member" disabled={!options.data?.listed.length}>Member of a church listed for this event</SelectItem>
          <SelectItem value="ministry_member" disabled={!options.data?.other.length}>Member of another church in this ministry</SelectItem>
          <SelectItem value="guest">Guest from outside the ministry</SelectItem>
        </SelectContent>
      </Select>
      {options.isLoading && <p role="status" className="text-sm text-muted-foreground">Loading ministry churches…</p>}
      {options.isError && <p className="text-sm text-muted-foreground">Churches could not be loaded. <Button type="button" variant="link" onClick={() => void options.refetch()}>Retry</Button></p>}
      {draft.type === 'guest' ? (
        <div className="space-y-2">
          <Label htmlFor={`${id}-church-name`}>{staff ? 'Attendee’s church name' : 'Your church name'}</Label>
          <Input id={`${id}-church-name`} maxLength={191} value={draft.churchName} disabled={disabled || draft.noChurch}
            required={!draft.noChurch} onChange={event => setDraft({ ...draft, churchName: event.target.value })} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={draft.noChurch} onChange={event => setDraft({ ...draft, noChurch: event.target.checked })} />
            {staff ? 'Attendee does not belong to a church' : 'I don’t belong to a church'}
          </label>
        </div>
      ) : draft.type && (
        <div className="space-y-2">
          <Label htmlFor={`${id}-branch`}>{staff ? 'Attendee’s church' : 'Your church'}</Label>
          <Select value={draft.churchId} disabled={disabled || !branches?.length} onValueChange={churchId => setDraft({ ...draft, churchId })}>
            <SelectTrigger id={`${id}-branch`}><SelectValue placeholder="Select a church" /></SelectTrigger>
            <SelectContent>{branches?.map(branch => <SelectItem key={branch.id} value={branch.id}>{branch.name}</SelectItem>)}</SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">{staff ? 'Record the church the attendee reported.' : 'Your ministry membership is self-reported for this booking.'}</p>
        </div>
      )}
    </fieldset>
  );
}
