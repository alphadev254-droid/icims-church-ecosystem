import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { eventsService } from '@/services/events';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ChevronDown, ChevronRight, Download } from 'lucide-react';
import { toast } from 'sonner';
import { OwnEventCertificate } from '@/components/events/CertificateDownloadButton';

export default function MyTicketsPage() {
  const [searchParams] = useSearchParams();
  const eventId = searchParams.get('eventId');
  const [expandedTicket, setExpandedTicket] = useState<string | null>(null);

  const { data: tickets = [], isLoading } = useQuery({
    queryKey: ['my-tickets'],
    queryFn: eventsService.getMyTickets,
  });

  const { data: transactionData, isLoading: isLoadingTransaction } = useQuery({
    queryKey: ['ticket-transaction', expandedTicket],
    queryFn: () => eventsService.getTicketTransaction(expandedTicket!),
    enabled: !!expandedTicket,
  });

  const filteredTickets = eventId 
    ? tickets.filter((t: any) => t.eventId === eventId)
    : tickets;
  const certificateEvents: Array<{ id: string; title: string }> = Array.from(new Map<string, { id: string; title: string }>(
    filteredTickets
      .filter((ticket: any) => ticket.eventId && ticket.event?.title)
      .map((ticket: any): [string, { id: string; title: string }] => [ticket.eventId, { id: ticket.eventId, title: ticket.event.title }]),
  ).values());

  const statusColor = (status: string) => {
    switch (status) {
      case 'confirmed': return 'default';
      case 'used': return 'secondary';
      case 'cancelled': return 'destructive';
      default: return 'outline';
    }
  };

  const toggleExpand = (ticketId: string) => {
    setExpandedTicket(expandedTicket === ticketId ? null : ticketId);
  };

  const handleDownloadTicket = async (ticketId: string, ticketNumber: string) => {
    const toastId = toast.loading('Downloading ticket...');
    try {
      await eventsService.downloadTicket(ticketId, ticketNumber);
      toast.success('Ticket downloaded successfully', { id: toastId });
    } catch (error) {
      toast.error('Failed to download ticket', { id: toastId });
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-heading text-xl sm:text-2xl font-bold">My Tickets</h1>
        <p className="text-xs sm:text-sm text-muted-foreground">{filteredTickets.length} ticket(s)</p>
      </div>

      {!isLoading && certificateEvents.length > 0 && <section aria-label="Event participation certificates" className="space-y-3">
        <h2 className="font-heading text-lg font-semibold">Participation certificates</h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {certificateEvents.map(event => <div key={event.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
            <span className="text-sm font-medium">{event.title}</span>
            <OwnEventCertificate eventId={event.id} />
          </div>)}
        </div>
      </section>}

      {isLoading ? (
        <div className="flex items-center justify-center py-12">
          <div className="h-6 w-6 animate-spin rounded-full border-4 border-accent border-t-transparent" />
        </div>
      ) : filteredTickets.length > 0 ? (
        <div className="overflow-x-auto border rounded-md">
          <Table className="min-w-[700px]">
            <TableHeader>
              <TableRow>
                <TableHead className="w-[50px]"></TableHead>
                <TableHead className="text-xs sm:text-sm">Ticket #</TableHead>
                <TableHead className="text-xs sm:text-sm">Event</TableHead>
                <TableHead className="text-xs sm:text-sm">Date & Time</TableHead>
                <TableHead className="text-xs sm:text-sm">Location</TableHead>
                <TableHead className="text-xs sm:text-sm">Status</TableHead>
                <TableHead className="text-xs sm:text-sm">Purchased</TableHead>
                <TableHead className="w-[80px] sm:w-[100px]">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredTickets.map((ticket: any) => (
                <React.Fragment key={ticket.id}>
                  <TableRow className="cursor-pointer hover:bg-muted/50">
                    <TableCell onClick={() => ticket.transactionId && toggleExpand(ticket.id)}>
                      {ticket.transactionId && (
                        expandedTicket === ticket.id ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />
                      )}
                    </TableCell>
                    <TableCell className="text-xs whitespace-nowrap">
                      <span className="font-mono">{ticket.ticketNumber}</span>
                      <span className="block text-muted-foreground">{ticket.categoryName || 'Standard'}</span>
                    </TableCell>
                    <TableCell className="text-xs sm:text-sm font-medium whitespace-nowrap">{ticket.event.title}</TableCell>
                    <TableCell className="text-xs sm:text-sm whitespace-nowrap">
                      {new Date(ticket.event.date).toLocaleDateString()} • {ticket.event.time}
                    </TableCell>
                    <TableCell className="text-xs sm:text-sm whitespace-nowrap">{ticket.event.location}</TableCell>
                    <TableCell>
                      <Badge variant={statusColor(ticket.status) as any} className="text-xs">{ticket.status}</Badge>
                    </TableCell>
                    <TableCell className="text-xs sm:text-sm text-muted-foreground whitespace-nowrap">
                      {new Date(ticket.createdAt).toLocaleDateString()}
                    </TableCell>
                    <TableCell>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 w-7 p-0 sm:h-8 sm:w-8"
                        onClick={() => handleDownloadTicket(ticket.id, ticket.ticketNumber)}
                      >
                        <Download className="h-3.5 w-3.5" />
                      </Button>
                    </TableCell>
                  </TableRow>
                  {expandedTicket === ticket.id && (
                    <TableRow>
                      <TableCell colSpan={8} className="bg-muted/30">
                        {isLoadingTransaction ? (
                          <div className="text-center py-4">Loading transaction details...</div>
                        ) : transactionData ? (
                          <div className="space-y-4 p-4">
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                              {transactionData.baseAmount !== undefined && (
                                <div>
                                  <div className="text-xs text-muted-foreground">Ticket Price</div>
                                  <div className="font-medium">{transactionData.currency} {transactionData.baseAmount?.toFixed(2)}</div>
                                </div>
                              )}
                              {transactionData.convenienceFee !== undefined && (
                                <div>
                                  <div className="text-xs text-muted-foreground">Convenience Fee</div>
                                  <div>{transactionData.currency} {transactionData.convenienceFee?.toFixed(2)}</div>
                                </div>
                              )}
                              {transactionData.systemFeeAmount !== undefined && transactionData.systemFeeAmount > 0 && (
                                <div>
                                  <div className="text-xs text-muted-foreground">Tax</div>
                                  <div>{transactionData.currency} {transactionData.systemFeeAmount?.toFixed(2)}</div>
                                </div>
                              )}
                              {transactionData.totalAmount !== undefined && (
                                <div>
                                  <div className="text-xs text-muted-foreground">Total Amount</div>
                                  <div className="font-semibold">{transactionData.currency} {transactionData.totalAmount?.toFixed(2)}</div>
                                </div>
                              )}
                              <div>
                                <div className="text-xs text-muted-foreground">Payment Method</div>
                                <div className="capitalize">{transactionData.paymentMethod?.replace('_', ' ')}</div>
                              </div>
                              <div>
                                <div className="text-xs text-muted-foreground">Status</div>
                                <div className="capitalize">{transactionData.status}</div>
                              </div>
                              {transactionData.reference && (
                                <div>
                                  <div className="text-xs text-muted-foreground">Reference</div>
                                  <div className="font-mono text-xs">{transactionData.reference}</div>
                                </div>
                              )}
                              {transactionData.paidAt && (
                                <div>
                                  <div className="text-xs text-muted-foreground">Paid At</div>
                                  <div className="text-sm">{new Date(transactionData.paidAt).toLocaleString()}</div>
                                </div>
                              )}
                              {transactionData.channel && (
                                <div>
                                  <div className="text-xs text-muted-foreground">Channel</div>
                                  <div className="capitalize">{transactionData.channel}</div>
                                </div>
                              )}
                              {transactionData.gateway && (
                                <div>
                                  <div className="text-xs text-muted-foreground">Gateway</div>
                                  <div className="capitalize">{transactionData.gateway}</div>
                                </div>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div className="text-center py-4 text-muted-foreground">No transaction details</div>
                        )}
                      </TableCell>
                    </TableRow>
                  )}
                </React.Fragment>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <div className="text-center py-12 text-muted-foreground">
          <p>No tickets found</p>
        </div>
      )}
    </div>
  );
}
