import { useId } from 'react';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { formatTicketPrice, type TicketCategory } from '@/lib/ticket-categories';

export function TicketCategoryPicker({ categories, value, onChange, currency, disabled }: {
  categories: TicketCategory[];
  value: string;
  onChange: (id: string) => void;
  currency?: string | null;
  disabled?: boolean;
}) {
  const id = useId();
  if (!categories.length) return null;
  const active = categories.filter(category => !category.archivedAt);
  const selected = active.find(category => category.id === value);
  if (!active.length) return <p className="text-sm text-muted-foreground">No ticket categories are on sale.</p>;
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>Ticket category</Label>
      <Select value={selected?.id ?? ''} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger id={id}><SelectValue placeholder="Choose a ticket category" /></SelectTrigger>
        <SelectContent>
          {active.map(category => (
            <SelectItem key={category.id} value={category.id} disabled={category.remaining === 0}>
              {category.name} · {formatTicketPrice(category.priceMinor, currency)}
              {category.remaining === 0 ? ' · Sold out' : ''}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {selected?.description && <p className="text-sm text-muted-foreground">{selected.description}</p>}
      {selected?.remaining != null && <p className="text-sm text-muted-foreground">{selected.remaining} available</p>}
    </div>
  );
}
