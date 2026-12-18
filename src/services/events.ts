import apiClient from '@/lib/api-client';
import type { TicketCategory, TicketCategoryInput } from '@/lib/ticket-categories';

export type TicketAffiliation =
  | { type: 'listed_member' | 'ministry_member'; churchId: string }
  | { type: 'guest'; churchName: string | null };
type AffiliationBranch = { id: string; name: string };

export interface RecurrenceRulePayload {
  frequency?: 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';
  interval?: number;
  daysOfWeek?: string[];
  dayOfMonth?: number | null;
  monthOfYear?: number | null;
  startsAt?: string;
  endsAt?: string | null;
  count?: number | null;
}

export interface ChurchEvent {
  id: string;
  title: string;
  description: string;
  date: string;
  endDate: string;
  time: string;
  endTime?: string;
  location: string;
  type: 'service' | 'meeting' | 'conference' | 'outreach' | 'fellowship';
  status: 'upcoming' | 'ongoing' | 'completed' | 'cancelled';
  attendeeCount: number;
  requiresTicket: boolean;
  isFree: boolean;
  ticketPrice?: number;
  ticketCategories?: TicketCategory[];
  currency?: 'MWK' | 'KSH' | 'KES';
  totalTickets?: number;
  ticketsSold: number;
  ticketSalesCutoff?: string;
  allowPublicTicketing: boolean;
  contactEmail?: string;
  contactPhone?: string;
  imageUrl?: string;
  churchId: string;
  church?: { id?: string; name: string };
  churchName?: string;
  program?: { id: string } | null;
  scopeType?: 'one_church' | 'selected_churches' | 'all_churches';
  linkedChurches?: Array<{ churchId: string; church?: { id: string; name: string } }>;
  availableChurchIds?: string[];
  availableChurches?: Array<{ id: string; name: string }>;
  recurrenceRuleId?: string | null;
  recurrenceRule?: RecurrenceRulePayload | null;
  scheduledEvent?: {
    id: string;
    status: string;
    timezone: string;
    recurrenceRuleId?: string | null;
    occurrences?: Array<{ id: string; occurrenceStartAt: string; occurrenceEndAt: string; status: string; generatedSourceModule?: string | null; generatedSourceId?: string | null }>;
  } | null;
  maxAttendees?: number;
  createdById: string;
  createdAt: string;
  updatedAt: string;
  publicationStatus: 'draft' | 'published';
  recordType?: 'direct' | 'scheduled_source' | 'scheduled_occurrence';
  sourceEventId?: string | null;
  scheduledOccurrenceId?: string | null;
  publishAt?: string | null;
  publishedAt?: string | null;
  userHasTicket?: boolean;
  userTicketId?: string;
  userTicketNumber?: string;
}

export interface CreateEventDto {
  title: string;
  description?: string;
  date: string;
  endDate: string;
  time: string;
  endTime?: string;
  location: string;
  type: ChurchEvent['type'];
  status?: ChurchEvent['status'];
  attendeeCount?: number;
  requiresTicket?: boolean;
  isFree?: boolean;
  ticketPrice?: number;
  ticketCategories?: TicketCategoryInput[];
  replaceOverallTicketCap?: true;
  currency?: 'MWK' | 'KSH' | 'KES';
  totalTickets?: number;
  imageUrl?: string;
  churchId: string;
  scopeType?: 'one_church' | 'selected_churches' | 'all_churches';
  churchIds?: string[];
  deliveryMode?: 'now' | 'scheduled';
  removeScheduleSource?: boolean;
  schedulePattern?: 'repeat' | 'custom_dates';
  occurrenceDates?: string[];
  occurrenceRanges?: Array<{ startDate: string; endDate: string; startTime: string; endTime: string }>;
  recurrenceRule?: RecurrenceRulePayload | null;
}

export type UpdateEventDto = Partial<CreateEventDto>;
export type EventOption = { id: string; title: string; date: string; time: string; churchId: string; requiresTicket: boolean; status: string };

export const eventsService = {
  getTicketAffiliations: async (eventId: string): Promise<{ listed: AffiliationBranch[]; other: AffiliationBranch[] }> => {
    const { data } = await apiClient.get(`/payments/guest-ticket/${encodeURIComponent(eventId)}/affiliations`);
    return data.data;
  },
  getManualTicketAffiliations: async (eventId: string): Promise<{ listed: AffiliationBranch[]; other: AffiliationBranch[] }> => {
    const { data } = await apiClient.get(`/events/${encodeURIComponent(eventId)}/manual-ticket/affiliations`);
    return data.data;
  },
  getTicketCurrency: async (churchId?: string): Promise<{ currency: 'KES' | 'MWK' }> => {
    const { data } = await apiClient.get('/events/ticket-currency', { params: { churchId } });
    return data.data;
  },
  getAll: async (churchId?: string, params?: { startDate?: string; endDate?: string; status?: string }): Promise<ChurchEvent[]> => {
    const queryParams: any = {};
    if (churchId) queryParams.churchId = churchId;
    if (params?.startDate) queryParams.startDate = params.startDate;
    if (params?.endDate) queryParams.endDate = params.endDate;
    if (params?.status) queryParams.status = params.status;
    const { data } = await apiClient.get('/events', { params: queryParams });
    return data.data;
  },
  // Lightweight list for dropdowns — returns flat array of { id, title, date, time, churchId }
  getSimple: async (params?: { status?: 'all' | 'completed'; eventId?: string }): Promise<EventOption[]> => {
    const { data } = await apiClient.get('/events/select', { params });
    return data.data;
  },
  getOne: async (id: string): Promise<ChurchEvent> => {
    const { data } = await apiClient.get(`/events/${id}`);
    return data.data;
  },
  create: async (dto: CreateEventDto): Promise<ChurchEvent> => {
    const { data } = await apiClient.post('/events', dto);
    return data.data;
  },
  update: async (id: string, dto: UpdateEventDto): Promise<ChurchEvent> => {
    const { data } = await apiClient.put(`/events/${id}`, dto);
    return data.data;
  },
  delete: async (id: string): Promise<void> => {
    await apiClient.delete(`/events/${id}`);
  },
  bookTicket: async (dto: { eventId: string; categoryId?: string; memberId?: string; paymentMethod?: string; reference?: string }) => {
    const { data } = await apiClient.post('/events/book-ticket', dto);
    return data.data;
  },
  getMyTickets: async () => {
    const { data } = await apiClient.get('/events/my-tickets');
    return data.data;
  },
  getEventTickets: async (eventId: string, filters?: { churchId?: string; type?: 'all' | 'member' | 'guest' }) => {
    const { data } = await apiClient.get(`/events/${eventId}/tickets`, { params: filters });
    return data.data;
  },
  getTicketTransaction: async (ticketId: string) => {
    const { data } = await apiClient.get(`/events/tickets/${ticketId}/transaction`);
    return data.data;
  },
  createManualTicket: async (eventId: string, dto: {
    categoryId?: string;
    attendeeType?: 'member' | 'guest';
    affiliation?: TicketAffiliation;
    memberId?: string;
    churchId?: string;
    guestName?: string;
    guestEmail?: string;
    guestPhone?: string;
    paymentMethod?: string;
    reference?: string;
    amount?: number;
    currency?: string;
    transactionStatus?: string;
    ticketStatus: string;
    notes?: string;
    useExistingTransaction?: boolean;
    existingTransactionId?: string;
  }) => {
    const { data } = await apiClient.post(`/events/${eventId}/manual-ticket`, dto);
    return data.data;
  },
  getUnallocatedTransactions: async (eventId: string) => {
    const { data } = await apiClient.get(`/events/${eventId}/unallocated-transactions`);
    return data.data;
  },
  markAttendance: async (ticketId: string, attended: boolean, day?: string) => {
    const { data } = await apiClient.patch(`/events/tickets/${ticketId}/attendance`, { attended, day });
    return data.data;
  },
  downloadTicket: async (ticketId: string, ticketNumber: string) => {
    const response = await apiClient.get(`/events/tickets/${ticketId}/download`, {
      responseType: 'blob',
    });
    const blob = response.data;
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ticket-${ticketNumber}.pdf`;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    
    setTimeout(() => {
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    }, 100);
  },
  cancelTicket: async (ticketId: string) => {
    const { data } = await apiClient.delete(`/events/tickets/${ticketId}`);
    return data.data;
  },
  getPublicEvent: async (id: string): Promise<ChurchEvent> => {
    const { data } = await apiClient.get(`/events/${id}/public`);
    return data.data;
  },
  purchaseGuestTicket: async (dto: {
    eventId: string;
    affiliation: TicketAffiliation;
    categoryId?: string;
    churchId?: string;
    guestName: string;
    guestEmail: string;
    guestPhone?: string;
    guestGender: 'male' | 'female' | 'other';
    quantity?: number;
  }): Promise<{
    isFree?: boolean;
    ticketNumbers?: string[];
    guestEmail?: string;
    authorization_url?: string;
    reference?: string;
    baseAmount?: number;
    convenienceFee?: number;
    systemFeeAmount?: number;
    totalAmount?: number;
    currency?: string;
  }> => {
    const { data } = await apiClient.post('/payments/guest-ticket', dto);
    return data.data;
  },
  calculateGuestTicketFees: async (eventId: string, churchId?: string, categoryId?: string, quantity = 1): Promise<{
    currency: string;
    baseAmount: number;
    convenienceFee: number;
    systemFeeAmount: number;
    transactionCost: number;
    totalAmount: number;
  }> => {
    const { data } = await apiClient.get('/payments/guest-ticket/fees', { params: { eventId, churchId, categoryId, quantity } });
    return data.data;
  },
  getTransactionByReference: async (reference: string): Promise<{
    type: string;
    isGuest: boolean;
    guestName: string | null;
    guestEmail: string | null;
    baseAmount: number | null;
    currency: string | null;
    reference: string;
    status: string;
    paidAt: string | null;
    eventTitle: string | null;
    tickets: string[];
  }> => {
    const { data } = await apiClient.get(`/payments/transaction/${reference}`);
    return data.data;
  },
};
