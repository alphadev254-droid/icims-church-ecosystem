import { useId } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { TicketCategoryInput } from '@/lib/ticket-categories';

export function TicketCategoryEditor({ categories, onChange, allowPaid, currency }: {
  categories: TicketCategoryInput[];
  onChange: (categories: TicketCategoryInput[]) => void;
  allowPaid: boolean;
  currency?: string;
}) {
  const id = useId();
  const update = (index: number, patch: Partial<TicketCategoryInput>) =>
    onChange(categories.map((category, position) => position === index ? { ...category, ...patch } : category));

  return (
    <fieldset className="space-y-3 rounded-lg border p-4">
      <legend className="px-1 text-sm font-semibold">Ticket categories</legend>
      <p className="text-sm text-muted-foreground">Add your own categories, such as Standard or VIP. Each can have its own price and capacity.</p>
      {categories.map((category, index) => {
        const fieldId = `${id}-${index}`;
        return (
          <div key={category.id ?? index} className="space-y-3 rounded-md border p-3">
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-40 flex-1 space-y-1">
                <Label htmlFor={`${fieldId}-name`}>Category name</Label>
                <Input id={`${fieldId}-name`} value={category.name} maxLength={80} required onChange={e => update(index, { name: e.target.value })} />
              </div>
              <Button type="button" variant="outline" onClick={() => category.id
                ? update(index, { archived: !category.archived })
                : onChange(categories.filter((_, position) => position !== index))}>
                {category.id ? category.archived ? 'Restore' : 'Archive' : 'Remove'}
              </Button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor={`${fieldId}-price`}>{currency ? `Price (${currency})` : 'Price'}</Label>
                <Input id={`${fieldId}-price`} type="number" min={0} max={20_000_000} step="0.01" value={category.priceMinor / 100} disabled={!allowPaid || !currency} onChange={e => update(index, { priceMinor: Math.round(Number(e.target.value) * 100) })} />
              </div>
              <div className="space-y-1">
                <Label htmlFor={`${fieldId}-capacity`}>Capacity</Label>
                <Input id={`${fieldId}-capacity`} type="number" min={1} max={1_000_000} step={1} placeholder="Unlimited" value={category.capacity ?? ''} onChange={e => update(index, { capacity: e.target.value === '' ? null : Number(e.target.value) })} />
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor={`${fieldId}-description`}>What’s included (optional)</Label>
              <Textarea id={`${fieldId}-description`} rows={2} maxLength={300} value={category.description ?? ''} onChange={e => update(index, { description: e.target.value })} />
            </div>
          </div>
        );
      })}
      <Button type="button" variant="outline" disabled={categories.length >= 30} onClick={() => onChange([
        ...categories, { name: categories.length ? '' : 'Standard', priceMinor: 0, capacity: null },
      ])}>
        <Plus className="mr-2 h-4 w-4" /> Add category
      </Button>
    </fieldset>
  );
}
