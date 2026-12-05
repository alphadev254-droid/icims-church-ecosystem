import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { eventsService } from '@/services/events';
import type { TicketCategory } from '@/lib/ticket-categories';

export function useGuestTicketSelection(
  event: { id: string; isFree: boolean; ticketCategories?: TicketCategory[] } | undefined,
  churchId: string, enabled: boolean,
) {
  const [selection, setSelection] = useState({ eventId: '', categoryId: '', quantity: 1 });
  const categories = event?.ticketCategories ?? [];
  const current = selection.eventId === event?.id ? selection : { eventId: event?.id ?? '', categoryId: '', quantity: 1 };
  const selected = categories.find(category => category.id === current.categoryId && !category.archivedAt);
  const isFree = categories.length ? selected?.priceMinor === 0 : Boolean(event?.isFree);
  const maxQuantity = Math.min(50, selected?.remaining ?? 50);
  const valid = Boolean(event && (!categories.length || selected) && Number.isInteger(current.quantity) && current.quantity > 0 && current.quantity <= maxQuantity);
  const quote = useQuery({
    queryKey: ['guest-ticket-quote', event?.id, churchId, current.categoryId, current.quantity],
    queryFn: () => eventsService.calculateGuestTicketFees(event!.id, churchId || undefined, current.categoryId || undefined, current.quantity),
    enabled: enabled && valid && !isFree,
    retry: false,
  });
  return {
    categories, selected, isFree, valid, maxQuantity,
    categoryId: current.categoryId, quantity: current.quantity,
    select: (categoryId: string) => setSelection({ eventId: current.eventId, categoryId, quantity: 1 }),
    setQuantity: (quantity: number) => setSelection({ ...current, quantity }),
    fees: quote.data, feesLoading: quote.isFetching, quoteFailed: quote.isError,
  };
}
