import React, { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { eventsService } from '@/services/events';
import { usersService } from '@/services/users';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { ArrowLeft, Plus, ChevronDown, ChevronRight, Search, Trash2 } from 'lucide-react';
import { ExportImportButtons } from '@/components/ExportImportButtons';
import { toast } from 'sonner';
import { useRole } from '@/hooks/useRole';
import { useDebounce } from '@/hooks/use-debounce';
import { decimalInputProps, sanitizeDecimalInput } from '@/lib/numeric-input';
import { useHasFeature } from '@/hooks/usePackageFeatures';
import { PACKAGE_FEATURES } from '@/lib/package-features';
import { TicketCategoryPicker } from '@/components/events/TicketCategoryPicker';
import { TicketAffiliationFields, useTicketAffiliation } from '@/components/events/TicketAffiliation';
import { formatTicketPrice } from '@/lib/ticket-categories';
import { formatTicketAffiliation } from '@/lib/ticket-affiliation';

const ticketSchema = z.object({
  attendeeType: z.enum(['member', 'guest']).default('member'),
  categoryId: z.string().optional(),
  memberId: z.string().optional(),
  churchId: z.string().optional(),
  guestName: z.string().trim().max(120).optional(),
  guestEmail: z.string().trim().max(191).email('Valid guest email required').optional().or(z.literal('')),
  guestPhone: z.string().trim().max(40).regex(/^[+\d ().-]*$/, 'Enter a valid phone number.').optional(),
  ticketStatus: z.enum(['confirmed', 'pending', 'cancelled', 'used']),
  useExistingTransaction: z.boolean().optional(),
  existingTransactionId: z.string().optional(),
  amount: z.number().optional(),
  transactionStatus: z.enum(['pending', 'completed', 'failed']).optional(),
  paymentMethod: z.enum(['cash', 'mobile_money', 'card', 'bank_transfer']).optional(),
  reference: z.string().trim().max(191).optional(),
  notes: z.string().trim().max(2000).optional(),
}).superRefine((data, ctx) => {
  if (data.attendeeType === 'member' && !data.memberId) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['memberId'], message: 'Member is required' });
  }
  if (data.attendeeType === 'guest') {
    if (!data.guestName?.trim()) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['guestName'], message: 'Guest name is required' });
    }
    if (!data.guestEmail?.trim()) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['guestEmail'], message: 'Guest email is required' });
    }
  }
});

export default function EventTicketsPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { hasPermission } = useRole();
  const hasEventReportsFeature = useHasFeature(PACKAGE_FEATURES.EVENT_REPORTS);
  const hasEventTicketingFeature = useHasFeature(PACKAGE_FEATURES.EVENT_TICKETING);
  const hasEventManualPaymentsFeature = useHasFeature(PACKAGE_FEATURES.EVENT_MANUAL_PAYMENTS);
  const [createOpen, setCreateOpen] = useState(false);
  const [expandedTicket, setExpandedTicket] = useState<string | null>(null);
  const [churchFilter, setChurchFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'member' | 'guest'>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [memberSearch, setMemberSearch] = useState('');
  const [memberSelectOpen, setMemberSelectOpen] = useState(false);
  const [cancelTicket, setCancelTicket] = useState<any | null>(null);
  const debouncedMemberSearch = useDebounce(memberSearch.trim(), 300);

  const { data: transactionData, isLoading: isLoadingTransaction } = useQuery({
    queryKey: ['ticket-transaction', expandedTicket],
    queryFn: () => eventsService.getTicketTransaction(expandedTicket!),
    enabled: !!expandedTicket,
  });

  const handleToggleExpand = (ticketId: string) => {
    setExpandedTicket(expandedTicket === ticketId ? null : ticketId);
  };
  
  const { register, handleSubmit, setValue, watch, reset } = useForm<z.infer<typeof ticketSchema>>({
    resolver: zodResolver(ticketSchema),
    defaultValues: { 
      ticketStatus: 'confirmed' as const,
      attendeeType: 'member' as const,
      useExistingTransaction: false,
      amount: 0,
      transactionStatus: 'completed' as const,
      paymentMethod: 'cash' as const,
    },
  });

  const useExistingTransaction = watch('useExistingTransaction');
  const attendeeType = watch('attendeeType');
  const selectedChurchId = watch('churchId');
  const affiliation = useTicketAffiliation(id, createOpen && attendeeType === 'guest', 'manual');

  const { data: unallocatedTransactions = [] } = useQuery({
    queryKey: ['unallocated-transactions', id],
    queryFn: () => eventsService.getUnallocatedTransactions(id!),
    enabled: !!id,
  });

  const { data: tickets = [], isLoading } = useQuery({
    queryKey: ['event-tickets', id, churchFilter, typeFilter],
    queryFn: () => eventsService.getEventTickets(id!, {
      churchId: churchFilter === 'all' ? undefined : churchFilter,
      type: typeFilter,
    }),
    enabled: !!id,
  });

  const { data: event } = useQuery({
    queryKey: ['event', id],
    queryFn: () => eventsService.getOne(id!),
    enabled: !!id,
  });
  const categories = event?.ticketCategories ?? [];
  const categoryId = watch('categoryId') ?? '';
  const roster = categoryFilter === 'all' ? tickets : tickets.filter((ticket: any) => (ticket.categoryId ?? 'legacy') === categoryFilter);

  const eventChurches = event?.availableChurches?.length
    ? event.availableChurches
    : event?.churchId
      ? [{ id: event.churchId, name: event.church?.name || event.churchName || 'Event church' }]
      : [];
  const eventChurchIds = new Set(eventChurches.map((church: any) => church.id));
  const searchEnabled = debouncedMemberSearch.length >= 3;
  const memberChurchFilter = eventChurches.length === 1 ? eventChurches[0].id : undefined;

  const { data: memberResponse, isFetching: isFetchingMembers } = useQuery({
    queryKey: ['event-ticket-members', id, memberChurchFilter, eventChurches.map((church: any) => church.id).join(','), searchEnabled ? debouncedMemberSearch : 'initial'],
    queryFn: () => usersService.getAll({
      role: 'member',
      status: 'active',
      churchId: memberChurchFilter,
      search: searchEnabled ? debouncedMemberSearch : undefined,
      limit: 50,
    }),
    enabled: attendeeType === 'member' && !!id && !!event,
  });

  const eventMembers = (memberResponse?.data ?? []).filter((member: any) => !eventChurchIds.size || eventChurchIds.has(member.churchId));

  const createMutation = useMutation({
    mutationFn: (data: any) => {
      if (categories.length && !categories.some(category => !category.archivedAt && category.id === data.categoryId)) {
        throw new Error('Choose a ticket category.');
      }
      const isGuest = data.attendeeType === 'guest';
      if (isGuest && !affiliation.value) throw new Error('Choose the attendee’s church affiliation.');
      const payload = data.useExistingTransaction
        ? { 
            eventId: id!,
            categoryId: data.categoryId || undefined,
            attendeeType: data.attendeeType,
            memberId: data.memberId, 
            ticketStatus: data.ticketStatus, 
            useExistingTransaction: true,
            existingTransactionId: data.existingTransactionId 
          }
        : { 
            eventId: id!,
            categoryId: data.categoryId || undefined,
            attendeeType: data.attendeeType,
            memberId: data.memberId, 
            churchId: data.churchId,
            guestName: data.guestName,
            guestEmail: data.guestEmail,
            guestPhone: data.guestPhone,
            affiliation: isGuest ? affiliation.value : undefined,
            ticketStatus: data.ticketStatus, 
            amount: data.amount || 0, 
            transactionStatus: data.transactionStatus || 'completed', 
            paymentMethod: data.paymentMethod || 'cash', 
            reference: data.reference, 
            notes: data.notes 
          };
      return eventsService.createManualTicket(id!, payload);
    },
    onSuccess: (newTicket) => {
      toast.success('Ticket created successfully');
      const ticketForList = { 
        ...newTicket, 
        transaction: newTicket.transaction ? {
          amount: newTicket.transaction.amount,
          currency: newTicket.transaction.currency,
          paymentMethod: newTicket.transaction.paymentMethod
        } : null
      };
      qc.invalidateQueries({ queryKey: ['event-tickets', id] });
      qc.invalidateQueries({ queryKey: ['event', id] });
      qc.invalidateQueries({ queryKey: ['event', id] });
      setCreateOpen(false);
      reset();
      affiliation.reset();
    },
    onError: (err: any) => {
      console.error('Error creating ticket:', err.response?.data);
      toast.error(err.response?.data?.message || err.message || 'Failed to create ticket');
    },
  });

  const cancelTicketMutation = useMutation({
    mutationFn: (ticketId: string) => eventsService.cancelTicket(ticketId),
    onSuccess: () => {
      toast.success('Ticket cancelled');
      qc.invalidateQueries({ queryKey: ['event-tickets', id] });
      qc.invalidateQueries({ queryKey: ['event', id] });
      qc.invalidateQueries({ queryKey: ['event', id] });
      setCancelTicket(null);
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.message || 'Failed to cancel ticket');
    },
  });

  const canCreate = hasPermission('tickets:create') && hasEventManualPaymentsFeature;
  const canCancelTicket = hasPermission('tickets:create') && hasEventTicketingFeature;

  if (!hasEventReportsFeature) {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => navigate('/dashboard/events')}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <h1 className="font-heading text-xl sm:text-2xl font-bold">Event Tickets</h1>
            <p className="text-xs sm:text-sm text-muted-foreground">Event reports are not available in your current package.</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => navigate('/dashboard/events')}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <h1 className="font-heading text-xl sm:text-2xl font-bold">Event Tickets</h1>
            {event && <p className="text-xs sm:text-sm text-muted-foreground">{event.title} - {tickets.length} tickets</p>}
          </div>
        </div>
        <div className="flex gap-2 self-end sm:self-auto">
          <ExportImportButtons
            data={roster.map((t: any) => ({
              ticketNumber: t.ticketNumber,
              category: t.categoryName || 'Standard',
              attendee: t.isGuest ? (t.guestName || 'Guest') : `${t.user?.firstName} ${t.user?.lastName}`,
              email: t.isGuest ? (t.guestEmail || '') : '',
              church: t.church?.name || '',
              affiliation: formatTicketAffiliation(t),
              type: t.isGuest ? 'Guest' : 'Member',
              status: t.status,
              amount: t.unitPriceMinor == null ? t.transaction?.baseAmount ?? t.transaction?.amount ?? 0 : t.unitPriceMinor / 100,
              currency: t.ticketCurrency || t.transaction?.currency || '',
              paymentMethod: t.transaction?.paymentMethod || '',
              date: new Date(t.createdAt).toLocaleDateString(),
            }))}
            filename={`event-tickets-${event?.title || 'export'}`}
            headers={[
              { label: 'Ticket Number', key: 'ticketNumber' },
              { label: 'Category', key: 'category' },
              { label: 'Attendee', key: 'attendee' },
              { label: 'Email', key: 'email' },
              { label: 'Event / payment church', key: 'church' },
              { label: 'Attendee affiliation', key: 'affiliation' },
              { label: 'Type', key: 'type' },
              { label: 'Status', key: 'status' },
              { label: 'Amount', key: 'amount' },
              { label: 'Currency', key: 'currency' },
              { label: 'Payment Method', key: 'paymentMethod' },
              { label: 'Date', key: 'date' },
            ]}
            pdfTitle={`Event Tickets - ${event?.title || 'Report'}`}
          />
          {canCreate && event?.requiresTicket && (
          <Dialog open={createOpen} onOpenChange={open => {
            if (!createMutation.isPending) setCreateOpen(open);
          }}>
            <DialogTrigger asChild>
              <Button className="bg-accent text-accent-foreground hover:bg-accent/90 gap-2 h-8 text-xs sm:h-9 sm:text-sm">
                <Plus className="h-3.5 w-3.5 sm:h-4 sm:w-4" /> Create Ticket
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-sm sm:max-w-2xl max-h-[90vh] overflow-y-auto">
              <DialogHeader><DialogTitle className="text-sm sm:text-base">Create Manual Ticket</DialogTitle></DialogHeader>
              <form onSubmit={handleSubmit(data => createMutation.mutate(data))} className="space-y-3">
                <TicketCategoryPicker categories={categories} value={categoryId} onChange={value => setValue('categoryId', value)} currency={event?.currency} disabled={createMutation.isPending} />
                <Tabs
                  value={attendeeType}
                  onValueChange={(value) => {
                    const next = value as 'member' | 'guest';
                    setValue('attendeeType', next);
                    setValue('useExistingTransaction', false);
                    if (next === 'guest' && eventChurches.length === 1) {
                      setValue('churchId', eventChurches[0].id);
                    }
                  }}
                >
                  <TabsList className="grid w-full grid-cols-2">
                    <TabsTrigger value="member">Member</TabsTrigger>
                    <TabsTrigger value="guest">Guest</TabsTrigger>
                  </TabsList>
                </Tabs>
                <div className="grid grid-cols-2 gap-3">
                  {attendeeType === 'member' ? (
                    <div className="col-span-2">
                      <Label className="text-xs sm:text-sm">Member *</Label>
                      <div className="relative mb-2">
                        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                        <Input
                          value={memberSearch}
                          onFocus={() => setMemberSelectOpen(true)}
                          onChange={(event) => {
                            setMemberSearch(event.target.value);
                            setMemberSelectOpen(true);
                          }}
                          placeholder="Search name, email, or phone"
                          className="h-8 pl-8 text-xs sm:h-9 sm:text-sm"
                          autoComplete="off"
                        />
                      </div>
                      <Select
                        open={memberSelectOpen}
                        onOpenChange={setMemberSelectOpen}
                        onValueChange={v => {
                          setValue('memberId', v);
                          setMemberSelectOpen(false);
                        }}
                      >
                        <SelectTrigger className="h-8 text-xs sm:h-10 sm:text-sm"><SelectValue placeholder="Select member" /></SelectTrigger>
                        <SelectContent>
                          {isFetchingMembers && (
                            <div className="px-3 py-2 text-xs text-muted-foreground">Loading members...</div>
                          )}
                          {!isFetchingMembers && eventMembers.length === 0 && (
                            <div className="px-3 py-2 text-xs text-muted-foreground">
                              {searchEnabled ? 'No matching members found.' : 'No members found for the linked event churches.'}
                            </div>
                          )}
                          {eventMembers.map((m: any) => (
                            <SelectItem key={m.id} value={m.id}>
                              {m.firstName} {m.lastName} {m.memberId ? `(${m.memberId})` : ''}{m.church?.name ? ` - ${m.church.name}` : ''}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        Showing up to 50 members from this event's linked churches. Search starts from 3 letters.
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="col-span-2">
                        <Label htmlFor="manual-ticket-issuing-church" className="text-xs sm:text-sm">Issuing church *</Label>
                        <Select value={selectedChurchId || (eventChurches.length === 1 ? eventChurches[0].id : undefined)} onValueChange={v => setValue('churchId', v)}>
                          <SelectTrigger id="manual-ticket-issuing-church" className="h-8 text-xs sm:h-10 sm:text-sm"><SelectValue placeholder="Select the church issuing the ticket" /></SelectTrigger>
                          <SelectContent>
                            {eventChurches.map((church: any) => (
                              <SelectItem key={church.id} value={church.id}>{church.name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="col-span-2"><TicketAffiliationFields selection={affiliation} disabled={createMutation.isPending} staff /></div>
                      <div className="col-span-2 sm:col-span-1">
                        <Label htmlFor="manual-ticket-name" className="text-xs sm:text-sm">Guest Name *</Label>
                        <Input id="manual-ticket-name" maxLength={120} {...register('guestName')} className="h-8 text-xs sm:h-10 sm:text-sm" />
                      </div>
                      <div className="col-span-2 sm:col-span-1">
                        <Label htmlFor="manual-ticket-email" className="text-xs sm:text-sm">Guest Email *</Label>
                        <Input id="manual-ticket-email" type="email" maxLength={254} {...register('guestEmail')} className="h-8 text-xs sm:h-10 sm:text-sm" />
                      </div>
                      <div className="col-span-2">
                        <Label htmlFor="manual-ticket-phone" className="text-xs sm:text-sm">Guest Phone</Label>
                        <Input id="manual-ticket-phone" type="tel" maxLength={40} {...register('guestPhone')} className="h-8 text-xs sm:h-10 sm:text-sm" />
                      </div>
                    </>
                  )}
                  
                  {attendeeType === 'member' && (
                  <div className="col-span-2">
                    <div className="flex items-center gap-2 mb-2">
                      <input 
                        type="checkbox" 
                        id="useExisting" 
                        {...register('useExistingTransaction')} 
                        className="h-4 w-4" 
                      />
                      <Label htmlFor="useExisting" className="cursor-pointer text-xs sm:text-sm">Use Existing Transaction</Label>
                    </div>
                  </div>
                  )}

                  {useExistingTransaction ? (
                    <div className="col-span-2">
                      <Label className="text-xs sm:text-sm">Select Transaction *</Label>
                      <Select onValueChange={v => setValue('existingTransactionId', v)}>
                        <SelectTrigger className="h-8 text-xs sm:h-10 sm:text-sm"><SelectValue placeholder="Select unallocated transaction" /></SelectTrigger>
                        <SelectContent>
                          {unallocatedTransactions.map((t: any) => (
                            <SelectItem key={t.id} value={t.id}>
                              {t.reference || t.id} - {t.currency} {t.amount} ({t.user?.firstName} {t.user?.lastName})
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  ) : (
                    <>
                  <div>
                    <Label className="text-xs sm:text-sm">Ticket Status *</Label>
                    <Select defaultValue="confirmed" onValueChange={v => setValue('ticketStatus', v as any)}>
                      <SelectTrigger className="h-8 text-xs sm:h-10 sm:text-sm"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="confirmed">Confirmed</SelectItem>
                        <SelectItem value="pending">Pending</SelectItem>
                        <SelectItem value="used">Used</SelectItem>
                        <SelectItem value="cancelled">Cancelled</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {!categories.length && <div>
                    <Label htmlFor="manual-ticket-amount" className="text-xs sm:text-sm">Amount *</Label>
                    <Input id="manual-ticket-amount" {...decimalInputProps} step="0.01" {...register('amount', { valueAsNumber: true })} onInput={sanitizeDecimalInput} className="h-8 text-xs sm:h-10 sm:text-sm" />
                  </div>}

                  {!categories.length && <p className="self-end text-sm text-muted-foreground">
                    Currency: {event?.currency === 'KSH' ? 'KES' : event?.currency || 'Ministry currency'}
                  </p>}

                  <div>
                    <Label className="text-xs sm:text-sm">Transaction Status *</Label>
                    <Select defaultValue="completed" onValueChange={v => setValue('transactionStatus', v as any)}>
                      <SelectTrigger className="h-8 text-xs sm:h-10 sm:text-sm"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="completed">Completed</SelectItem>
                        <SelectItem value="pending">Pending</SelectItem>
                        <SelectItem value="failed">Failed</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <Label className="text-xs sm:text-sm">Payment Method *</Label>
                    <Select defaultValue="cash" onValueChange={v => setValue('paymentMethod', v as any)}>
                      <SelectTrigger className="h-8 text-xs sm:h-10 sm:text-sm"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="cash">Cash</SelectItem>
                        <SelectItem value="mobile_money">Mobile Money</SelectItem>
                        <SelectItem value="card">Card</SelectItem>
                        <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="col-span-2">
                    <Label htmlFor="manual-ticket-reference" className="text-xs sm:text-sm">Reference (Optional)</Label>
                    <Input id="manual-ticket-reference" maxLength={191} {...register('reference')} placeholder="Leave empty to auto-generate" className="h-8 text-xs sm:h-10 sm:text-sm" />
                  </div>

                  <div className="col-span-2">
                    <Label htmlFor="manual-ticket-notes" className="text-xs sm:text-sm">Notes (Optional)</Label>
                    <Textarea id="manual-ticket-notes" maxLength={2000} {...register('notes')} placeholder="Additional notes" rows={3} className="text-xs sm:text-sm" />
                  </div>
                    </>
                  )}
                </div>
                
                <Button type="submit" disabled={createMutation.isPending || (categories.length > 0 && !categoryId) || (attendeeType === 'guest' && !affiliation.value)} className="w-full h-8 text-xs sm:h-10 sm:text-sm">
                  {createMutation.isPending ? 'Creating...' : 'Create Ticket'}
                </Button>
              </form>
            </DialogContent>
          </Dialog>
        )}
        </div>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-12">
          <div className="h-6 w-6 animate-spin rounded-full border-4 border-accent border-t-transparent" />
        </div>
      ) : (
        <div className="space-y-3">
          <div className="rounded-lg border bg-card p-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:max-w-2xl">
              <div className="space-y-1">
                <Label className="text-xs sm:text-sm">Church</Label>
                <Select value={churchFilter} onValueChange={setChurchFilter}>
                  <SelectTrigger className="h-9 text-xs sm:text-sm">
                    <SelectValue placeholder="All churches" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All churches</SelectItem>
                    {(event?.availableChurches ?? []).map((church: any) => (
                      <SelectItem key={church.id} value={church.id}>{church.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs sm:text-sm">Type</Label>
                <Select value={typeFilter} onValueChange={(value) => setTypeFilter(value as typeof typeFilter)}>
                  <SelectTrigger className="h-9 text-xs sm:text-sm">
                    <SelectValue placeholder="All types" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All types</SelectItem>
                    <SelectItem value="member">Members</SelectItem>
                    <SelectItem value="guest">Guests</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          {categories.length > 0 && (
            <div className="space-y-3">
              <div className="max-w-xs space-y-1">
                <Label htmlFor="ticket-category-filter">Filter by category</Label>
                <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                  <SelectTrigger id="ticket-category-filter"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All categories</SelectItem>
                    <SelectItem value="legacy">Standard (legacy)</SelectItem>
                    {categories.map(category => <SelectItem key={category.id} value={category.id}>{category.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              {categoryFilter === 'all' && churchFilter === 'all' && typeFilter === 'all' && (
                <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                  {categories.map(category => {
                    const issued = tickets.filter((ticket: any) => ticket.categoryId === category.id && ticket.status !== 'cancelled');
                    const paid = issued.filter((ticket: any) => ticket.transaction?.status === 'completed');
                    const paidTotal = paid.reduce((sum: number, ticket: any) => sum + (ticket.unitPriceMinor ?? 0), 0);
                    return <div key={category.id} className="rounded-md border p-3 text-sm">
                      <p className="font-medium">{category.name}{category.archivedAt && ' (archived)'}</p>
                      <p className="text-muted-foreground">{issued.length} issued · {category.remaining == null ? 'Unlimited' : `${category.remaining} available`}</p>
                      <p className="text-muted-foreground">Ticket revenue: {event?.currency} {(paidTotal / 100).toLocaleString()}</p>
                    </div>;
                  })}
                </div>
              )}
            </div>
          )}
          <div className="overflow-x-auto border rounded-lg">
            <table className="w-full min-w-[880px]">
            <thead className="bg-muted">
              <tr>
                <th className="text-left p-3 text-xs sm:text-sm font-medium">Ticket #</th>
                <th className="text-left p-3 text-xs sm:text-sm font-medium">Attendee</th>
                <th className="text-left p-3 text-xs sm:text-sm font-medium">Event church</th>
                <th className="text-left p-3 text-xs sm:text-sm font-medium">Type</th>
                <th className="text-left p-3 text-xs sm:text-sm font-medium">Status</th>
                <th className="text-left p-3 text-xs sm:text-sm font-medium">Amount</th>
                <th className="text-left p-3 text-xs sm:text-sm font-medium">Payment</th>
                <th className="text-left p-3 text-xs sm:text-sm font-medium">Date</th>
                <th className="text-right p-3 text-xs sm:text-sm font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {roster.map((ticket: any) => (
                <React.Fragment key={ticket.id}>
                  <tr className="border-t hover:bg-muted/50">
                    <td className="p-3 text-xs sm:text-sm">
                      <button onClick={() => handleToggleExpand(ticket.id)} className="flex items-center gap-1">
                        {expandedTicket === ticket.id ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                        <span className="font-mono">{ticket.ticketNumber}</span>
                      </button>
                      <span className="ml-4 text-muted-foreground">{ticket.categoryName || 'Standard'}</span>
                    </td>
                    <td className="p-3 text-xs sm:text-sm whitespace-nowrap">
                      {ticket.isGuest ? (ticket.guestName || 'Guest') : `${ticket.user?.firstName} ${ticket.user?.lastName}`}
                      {ticket.attendeeAffiliation && <p className="max-w-56 whitespace-normal text-xs text-muted-foreground">{formatTicketAffiliation(ticket)}</p>}
                    </td>
                    <td className="p-3 text-xs sm:text-sm whitespace-nowrap">{ticket.church?.name || '-'}</td>
                    <td className="p-3 text-xs sm:text-sm">
                      {ticket.attendeeAffiliation ? (
                        <span className="rounded bg-muted px-2 py-1 text-xs">{ticket.attendeeAffiliation === 'guest' ? 'Guest' : 'Self-reported member'}</span>
                      ) : ticket.isGuest
                        ? <span className="px-2 py-1 rounded text-xs bg-purple-100 text-purple-800">Guest</span>
                        : <span className="px-2 py-1 rounded text-xs bg-blue-100 text-blue-800">Member</span>
                      }
                    </td>
                    <td className="p-3 text-xs sm:text-sm">
                      <span className={`px-2 py-1 rounded text-xs ${
                        ticket.status === 'confirmed' ? 'bg-green-100 text-green-800' :
                        ticket.status === 'used' ? 'bg-blue-100 text-blue-800' :
                        ticket.status === 'cancelled' ? 'bg-red-100 text-red-800' :
                        'bg-gray-100 text-gray-800'
                      }`}>
                        {ticket.status}
                      </span>
                    </td>
                    <td className="p-3 text-xs sm:text-sm whitespace-nowrap">
                      {ticket.unitPriceMinor != null ? formatTicketPrice(ticket.unitPriceMinor, ticket.ticketCurrency) : ticket.transaction ? `${ticket.transaction.currency} ${ticket.transaction.baseAmount ?? ticket.transaction.amount}` : event?.isFree ? 'Free' : '-'}
                    </td>
                    <td className="p-3 text-xs sm:text-sm capitalize whitespace-nowrap">{ticket.transaction?.paymentMethod?.replace('_', ' ') || '-'}</td>
                    <td className="p-3 text-xs sm:text-sm whitespace-nowrap">{new Date(ticket.createdAt).toLocaleDateString()}</td>
                    <td className="p-3 text-right">
                      {canCancelTicket && ticket.status !== 'cancelled' && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
                          title={ticket.attended || ticket.status === 'used' ? 'Checked-in tickets cannot be cancelled here' : 'Cancel ticket'}
                          disabled={ticket.attended || ticket.status === 'used'}
                          onClick={() => setCancelTicket(ticket)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </td>
                  </tr>
                  {expandedTicket === ticket.id && (
                    <tr key={`${ticket.id}-details`} className="border-t bg-muted/30">
                      <td colSpan={9} className="p-4">
                        {isLoadingTransaction ? (
                          <div className="flex items-center justify-center py-4">
                            <div className="h-5 w-5 animate-spin rounded-full border-2 border-accent border-t-transparent" />
                            <span className="ml-2 text-sm text-muted-foreground">Loading transaction details...</span>
                          </div>
                        ) : transactionData ? (
                          <div className="space-y-2 text-sm">
                            <h4 className="font-semibold">Transaction Details</h4>
                            <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                              {transactionData.gateway && <div><span className="font-medium">Gateway:</span> <span className="capitalize">{transactionData.gateway}</span></div>}
                              {transactionData.baseAmount && <div><span className="font-medium">Amount:</span> {transactionData.currency} {transactionData.baseAmount}</div>}
                              <div><span className="font-medium">Status:</span> <span className="capitalize">{transactionData.status}</span></div>
                              <div><span className="font-medium">Payment Method:</span> <span className="capitalize">{transactionData.paymentMethod?.replace('_', ' ')}</span></div>
                              {transactionData.reference && <div><span className="font-medium">Reference:</span> <span className="font-mono text-xs">{transactionData.reference}</span></div>}
                              {transactionData.type && <div><span className="font-medium">Type:</span> <span className="capitalize">{transactionData.type?.replace('_', ' ')}</span></div>}
                              {transactionData.channel && <div><span className="font-medium">Channel:</span> <span className="capitalize">{transactionData.channel}</span></div>}
                              {transactionData.paidAt && <div><span className="font-medium">Paid At:</span> {new Date(transactionData.paidAt).toLocaleString()}</div>}
                              {transactionData.subaccountName && <div><span className="font-medium">Subaccount:</span> {transactionData.subaccountName}</div>}
                              {transactionData.customerEmail && <div><span className="font-medium">Email:</span> {transactionData.customerEmail}</div>}
                              {transactionData.customerPhone && <div><span className="font-medium">Phone:</span> {transactionData.customerPhone}</div>}
                              {transactionData.isManual !== undefined && <div><span className="font-medium">Manual:</span> {transactionData.isManual ? 'Yes' : 'No'}</div>}
                              {transactionData.createdAt && <div><span className="font-medium">Created:</span> {new Date(transactionData.createdAt).toLocaleString()}</div>}
                              {transactionData.notes && (
                                <div className="col-span-2 md:col-span-3"><span className="font-medium">Notes:</span> {transactionData.notes}</div>
                              )}
                            </div>
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
          {tickets.length === 0 && (
            <div className="text-center py-12 text-muted-foreground">
              No tickets found for this event.
            </div>
          )}
          </div>
        </div>
      )}
      <AlertDialog open={!!cancelTicket} onOpenChange={open => !open && setCancelTicket(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel Ticket</AlertDialogTitle>
            <AlertDialogDescription>
              Cancel ticket <strong>{cancelTicket?.ticketNumber}</strong>? The ticket will no longer be usable, but the payment and transaction record will be kept for audit.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep Ticket</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={cancelTicketMutation.isPending}
              onClick={() => cancelTicket && cancelTicketMutation.mutate(cancelTicket.id)}
            >
              {cancelTicketMutation.isPending ? 'Cancelling...' : 'Cancel Ticket'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
