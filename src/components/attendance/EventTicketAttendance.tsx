import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { eventsService, type EventOption } from '@/services/events';
import { formatTicketAffiliation } from '@/lib/ticket-affiliation';
import { attendanceService } from '@/services/attendance';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { AttendanceScannerPanel } from '@/pages/AttendanceScanner';
import { useRole } from '@/hooks/useRole';
import { useHasFeature } from '@/hooks/usePackageFeatures';
import { PACKAGE_FEATURES } from '@/lib/package-features';
import { useEventParticipantCertificates } from './EventParticipantCertificates';

import { CheckCircle2, QrCode } from 'lucide-react';
import { ExportImportButtons } from '@/components/ExportImportButtons';
import { toast } from 'sonner';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

export type TicketAttendanceEvent = Pick<EventOption, 'id' | 'title' | 'date' | 'churchId'> & { attendanceId?: string };

export function EventTicketAttendance({ event: selectedEvent }: { event: TicketAttendanceEvent }) {
  const navigate = useNavigate();
  const selectedEventId = selectedEvent.id;
  const eventCertificates = useEventParticipantCertificates(selectedEventId);
  const [scanner, setScanner] = useState<{ eventId: string; attendanceId: string } | null>(null);
  const [scannerVisible, setScannerVisible] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [search, setSearch] = useState('');
  const qc = useQueryClient();
  const { hasPermission } = useRole();
  const hasTicketScanning = useHasFeature(PACKAGE_FEATURES.EVENT_TICKET_SCANNING);
  const hasEventAttendance = useHasFeature(PACKAGE_FEATURES.EVENT_ATTENDANCE);
  const canCreateAttendance = hasEventAttendance && hasPermission('attendance:create');
  const canOpenScanner = hasTicketScanning && canCreateAttendance && hasPermission('attendance:update');

  const { data: eventTickets = [], isLoading: isLoadingTickets, isError: ticketsError, refetch: refetchTickets } = useQuery({
    queryKey: ['event-tickets', selectedEventId],
    queryFn: () => eventsService.getEventTickets(selectedEventId),
    enabled: !!selectedEventId,
    staleTime: 0,
  });

  const markAttendanceMutation = useMutation({
    mutationFn: ({ ticketId, attended }: { ticketId: string; attended: boolean }) =>
      eventsService.markAttendance(ticketId, attended, eventCertificates.day),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['event-tickets', selectedEventId] });
      qc.invalidateQueries({ queryKey: ['attendance'] });
      qc.invalidateQueries({ queryKey: ['attendance-detail'] });
      qc.invalidateQueries({ queryKey: ['event-attendance-days', selectedEventId] });
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.message || 'Failed to update attendance');
      qc.invalidateQueries({ queryKey: ['event-tickets', selectedEventId] });
    },
  });

  const createAttendanceMutation = useMutation({
    mutationFn: attendanceService.create,
    onSuccess: () => {
      toast.success('Attendance recorded successfully');
      qc.invalidateQueries({ queryKey: ['attendance'] });
    },
    onError: (err: any) => toast.error(err.response?.data?.message || 'Failed to record attendance'),
  });

  const openScanner = useMutation({
    mutationFn: (event: { id: string; date: string }) =>
      attendanceService.startQr({
        eventId: event.id,
        serviceType: 'Event',
        date: event.date,
        qrActiveFrom: new Date().toISOString(),
      }),
    onSuccess: (record, event) => {
      qc.setQueryData(['attendance-detail', record.id], record);
      qc.invalidateQueries({ queryKey: ['attendance'] });
      setScanner({ eventId: event.id, attendanceId: record.id });
      setScannerVisible(true);
    },
    onError: (err: any) => toast.error(err.response?.data?.message || 'Could not open QR check-in'),
  });

  const handleSaveAttendance = () => {
    const attendedCount = eventTickets.filter((t: { attended?: boolean }) => t.attended).length;
    createAttendanceMutation.mutate({
      churchId: selectedEvent.churchId,
      eventId: selectedEventId,
      date: selectedEvent.date,
      totalAttendees: attendedCount,
      ticketRosterOnly: true,
      serviceType: 'Event',
    });
  };

  const attendedCount = eventTickets.filter((t: any) => t.attended).length;
  const categories = new Map<string, string>(eventTickets.map((ticket: any) => [ticket.categoryId ?? 'legacy', ticket.categoryName || 'Standard']));
  const roster = eventTickets.filter((ticket: any) => {
    const query = search.trim().toLowerCase();
    return (categoryFilter === 'all' || (ticket.categoryId ?? 'legacy') === categoryFilter)
      && (!query || [ticket.user ? `${ticket.user.firstName} ${ticket.user.lastName}` : ticket.guestName, ticket.user?.email, ticket.user?.phone, ticket.guestEmail, ticket.guestPhone, ticket.ticketNumber].some(value => value?.toLowerCase().includes(query)));
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        {!isLoadingTickets && !ticketsError && <p className="text-sm text-muted-foreground">{attendedCount} of {eventTickets.length} ticket holders checked in</p>}
        {selectedEventId && eventTickets.length > 0 && (
          <div className="self-end sm:self-auto">
          <ExportImportButtons
            data={roster.map((t: any) => ({
              name: t.user ? `${t.user.firstName} ${t.user.lastName}` : t.guestName || 'Guest',
              email: t.user?.email || t.guestEmail || '',
              phone: t.user?.phone || t.guestPhone || '',
              gender: t.user?.gender || t.guestGender || '',
              affiliation: formatTicketAffiliation(t),
              ticketNumber: t.ticketNumber,
              category: t.categoryName || 'Standard',
              status: t.status,
              attended: t.attended ? 'Yes' : 'No',
              checkedInAt: t.attendedAt ? new Date(t.attendedAt).toLocaleString() : '',
            }))}
            filename={`event-attendance-${selectedEvent?.title || 'export'}`}
            headers={[
              { label: 'Name', key: 'name' },
              { label: 'Email', key: 'email' },
              { label: 'Phone', key: 'phone' },
              { label: 'Gender', key: 'gender' },
              { label: 'Attendee affiliation', key: 'affiliation' },
              { label: 'Ticket Number', key: 'ticketNumber' },
              { label: 'Category', key: 'category' },
              { label: 'Status', key: 'status' },
              { label: 'Attended', key: 'attended' },
              { label: 'Checked In', key: 'checkedInAt' },
            ]}
            pdfTitle={`Event Attendance - ${selectedEvent?.title || 'Report'}`}
          />
          </div>
        )}
      </div>

      {selectedEvent.attendanceId && <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">Check in registered attendees using the ticket roster below.</p>
        <Button variant="outline" onClick={() => navigate(`/dashboard/attendance/${selectedEvent.attendanceId}`)}>View attendance / add walk-ins</Button>
      </div>}

          {canOpenScanner && (
            <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={openScanner.isPending || createAttendanceMutation.isPending} onClick={() => {
              if (scanner) setScannerVisible(visible => !visible);
              else openScanner.mutate(selectedEvent);
            }}>
              <QrCode className="mr-2 h-4 w-4" />
              {scannerVisible ? 'Hide QR scanner' : openScanner.isPending ? 'Opening scanner…' : 'Scan ticket QR'}
            </Button>
            {scanner && (
              <Button variant="outline" onClick={() => navigate(`/dashboard/attendance/${scanner.attendanceId}`)}>
                View attendance record
              </Button>
            )}
            </div>
          )}

      {scannerVisible && scanner?.eventId === selectedEventId && (
        <AttendanceScannerPanel key={scanner.attendanceId} id={scanner.attendanceId} ticketEventId={scanner.eventId} />
      )}

      {selectedEventId && (
        <Card>
          <CardContent className="p-0">
            {eventCertificates.dayPicker && <div className="p-4">{eventCertificates.dayPicker}</div>}
            <div className="p-4"><input className="w-full rounded-md border bg-background px-3 py-2 text-sm" aria-label="Search registered attendees" placeholder="Search name, email, phone or ticket" value={search} onChange={e => setSearch(e.target.value)} /></div>
            {categories.size > 1 && <div className="max-w-xs space-y-1 p-4">
              <Label htmlFor="attendance-category-filter">Ticket category</Label>
              <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                <SelectTrigger id="attendance-category-filter"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All categories</SelectItem>
                  {[...categories].map(([id, name]) => <SelectItem key={id} value={id}>{name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>}
            {isLoadingTickets ? (
              <div className="flex justify-center py-12">
                <div className="h-6 w-6 animate-spin rounded-full border-4 border-accent border-t-transparent" />
              </div>
            ) : ticketsError ? (
              <div className="space-y-2 p-4 text-sm">
                <p className="text-muted-foreground">The ticket roster could not be loaded.</p>
                <Button type="button" variant="outline" onClick={() => void refetchTickets()}>Retry</Button>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <Table className="min-w-[500px]">
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-12 text-xs sm:text-sm">Checked in</TableHead>
                        <TableHead className="text-xs sm:text-sm">Name</TableHead>
                        <TableHead className="text-xs sm:text-sm">Contact</TableHead>
                        <TableHead className="text-xs sm:text-sm">Ticket #</TableHead>
                        <TableHead className="text-xs sm:text-sm">Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {roster.map((ticket: any) => (
                        <TableRow key={ticket.id} className={ticket.attended ? 'bg-green-100 dark:bg-green-950' : ''}>
                          <TableCell>
                            <Checkbox
                              checked={ticket.attended}
                              aria-label={`Mark attendance for ticket ${ticket.ticketNumber}`}
                              disabled={!canCreateAttendance || markAttendanceMutation.isPending || !['confirmed', 'used'].includes(ticket.status) || Boolean(ticket._count?.attendanceParticipants)}
                              onCheckedChange={(checked) =>
                                markAttendanceMutation.mutate({
                                  ticketId: ticket.id,
                                  attended: !!checked,
                                })
                              }
                            />
                          </TableCell>
                          <TableCell className="text-xs sm:text-sm font-medium whitespace-nowrap">
                            {ticket.user ? `${ticket.user.firstName} ${ticket.user.lastName}` : ticket.guestName || 'Guest'}
                            {ticket.attendeeAffiliation && <p className="max-w-56 whitespace-normal text-xs text-muted-foreground">{formatTicketAffiliation(ticket)}</p>}
                          </TableCell>
                          <TableCell className="text-xs sm:text-sm text-muted-foreground whitespace-nowrap">
                            <p>{ticket.user?.email || ticket.guestEmail || '—'}</p>
                            {(ticket.user?.phone || ticket.guestPhone) && <p>{ticket.user?.phone || ticket.guestPhone}</p>}
                            {(ticket.user?.gender || ticket.guestGender) && <p className="capitalize">{ticket.user?.gender || ticket.guestGender}</p>}
                          </TableCell>
                          <TableCell className="text-xs whitespace-nowrap">
                            <span className="font-mono">{ticket.ticketNumber}</span>
                            <span className="block text-muted-foreground">{ticket.categoryName || 'Standard'}</span>
                          </TableCell>
                          <TableCell>
                            {ticket.attended && (
                              <div className="flex items-center gap-1 text-green-600">
                                <CheckCircle2 className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                                <span className="text-xs">Present</span>
                              </div>
                            )}
                            {ticket.attended && ticket.attendedAt && <p className="mt-1 text-xs text-muted-foreground">{new Date(ticket.attendedAt).toLocaleString()}</p>}
                            {eventCertificates.attendeeActions({
                              ticketId: ticket.id,
                              key: ticket.certificateUserId ? `user:${ticket.certificateUserId}` : `ticket:${ticket.id}`,
                              present: ticket.attended,
                            })}
                          </TableCell>
                        </TableRow>
                      ))}
                      {roster.length === 0 && (
                        <TableRow>
                          <TableCell colSpan={5} className="text-center py-12 text-xs sm:text-sm text-muted-foreground">
                            No tickets found for this event
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </div>

                {eventTickets.length > 0 && (
                  <div className="p-4 border-t">
                    <Button
                      onClick={handleSaveAttendance}
                      disabled={!canCreateAttendance || createAttendanceMutation.isPending || markAttendanceMutation.isPending || openScanner.isPending}
                      className="w-full h-8 text-xs sm:h-10 sm:text-sm"
                    >
                      {createAttendanceMutation.isPending ? 'Saving...' : 'Save attendance summary'}
                    </Button>
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
