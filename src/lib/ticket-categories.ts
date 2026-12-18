import { z } from 'zod';

export const ticketCategoryInput = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1, 'Enter a category name').max(80).regex(/^[^\x00-\x1F\x7F]*$/, 'Enter a category name on one line.'),
  description: z.string().trim().max(300).nullable().optional(),
  priceMinor: z.number().int().min(0).max(2_000_000_000),
  capacity: z.number().int().min(1).max(1_000_000).nullable(),
  archived: z.boolean().optional(),
});

export const ticketCategoriesInput = z.array(ticketCategoryInput).max(30).refine(items =>
  new Set(items.map(item => item.name.toLowerCase().replace(/\s+/g, ' '))).size === items.length,
{ message: 'Ticket category names must be unique.' });

export type TicketCategoryInput = z.infer<typeof ticketCategoryInput>;
export type TicketCategory = Omit<TicketCategoryInput, 'id' | 'archived'> & {
  id: string;
  archivedAt: string | null;
  remaining?: number | null;
  sold?: number;
};

export const guestTicketContact = z.object({
  guestName: z.string().trim().min(1, 'Enter a full name.').max(120).regex(/^[^\x00-\x1F\x7F]*$/, 'Enter the name on one line.'),
  guestEmail: z.string().trim().max(191).email('Enter a valid email.'),
  guestPhone: z.string().trim().max(40).regex(/^[+\d ().-]*$/, 'Enter a valid phone number.'),
  guestGender: z.enum(['male', 'female', 'other'], { errorMap: () => ({ message: 'Select your gender.' }) }),
});

export function formatTicketPrice(priceMinor: number, currency?: string | null) {
  return priceMinor === 0 ? 'Free' : `${currency === 'KSH' ? 'KES' : currency || 'MWK'} ${(priceMinor / 100).toLocaleString()}`;
}
