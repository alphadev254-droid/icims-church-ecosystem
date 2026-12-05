import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { eventsService } from '@/services/events';
import { attendanceService } from '@/services/attendance';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { AttendanceScannerPanel } from './AttendanceScanner';
import { useRole } from '@/hooks/useRole';
import { useHasFeature } from '@/hooks/usePackageFeatures';
import { PACKAGE_FEATURES } from '@/lib/package-features';

import { ArrowLeft, CheckCircle2, QrCode } from 'lucide-react';
import { ExportImportButtons } from '@/components/ExportImportButtons';
import { toast } from 'sonner';
import { STALE_TIME } from '@/lib/query-config';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

export default function EventAttendancePage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [selectedEventId, setSelectedEventId] = useState(searchParams.get('eventId') || '');
  const [scanner, setScanner] = useState<{ eventId: string; attendanceId: string } | null>(null);
  const [scannerVisible, setScannerVisible] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const qc = useQueryClient();
  const { hasPermission } = useRole();
  const hasTicketScanning = useHasFeature(PACKAGE_FEATURES.EVENT_TICKET_SCANNING);
  const canCreateAttendance = hasPermission('attendance:create');
  const canOpenScanner = hasTicketScanning && canCreateAttendance && hasPermission('attendance:update');

  const { data: events = [] } = useQuery({
    queryKey: ['events-simple'],
    queryFn: () => eventsService.getSimple(),
    staleTime: STALE_TIME.DEFAULT,
  });

  const { data: eventTickets = [], isLoading: isLoadingTickets } = useQuery({
    queryKey: ['event-tickets', selectedEventId],
    queryFn: () => eventsService.getEventTickets(selectedEventId),
    enabled: !!selectedEventId,
    staleTime: 0,
  });

  const markAttendanceMutation = useMutation({
    mutationFn: ({ ticketId, attended }: { ticketId: string; attended: boolean }) =>
      eventsService.markAttendance(ticketId, attended),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['event-tickets', selectedEventId] });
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

  const selectedEvent = events.find((e: any) => e.id === selectedEventId);
  const attendedCount = eventTickets.filter((t: any) => t.attended).length;
  const categories = new Map<string, string>(eventTickets.map((ticket: any) => [ticket.categoryId ?? 'legacy', ticket.categoryName || 'Standard']));
  const roster = categoryFilter === 'all' ? eventTickets : eventTickets.filter((ticket: any) => (ticket.categoryId ?? 'legacy') === categoryFilter);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => navigate('/dashboard/attendance')}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <h1 className="font-heading text-xl sm:text-2xl font-bold">Event Attendance</h1>
            <p className="text-xs sm:text-sm text-muted-foreground">Check in ticket holders by QR code or from the ticket list.</p>
          </div>
        </div>
        {selectedEventId && eventTickets.length > 0 && (
          <div className="self-end sm:self-auto">
          <ExportImportButtons
            data={roster.map((t: any) => ({
              name: t.user ? `${t.user.firstName} ${t.user.lastName}` : t.guestName || 'Guest',
              email: t.user?.email || t.guestEmail || '',
              ticketNumber: t.ticketNumber,
              category: t.categoryName || 'Standard',
              status: t.status,
              attended: t.attended ? 'Yes' : 'No',
            }))}
            filename={`event-attendance-${selectedEvent?.title || 'export'}`}
            headers={[
              { label: 'Name', key: 'name' },
              { label: 'Email', key: 'email' },
              { label: 'Ticket Number', key: 'ticketNumber' },
              { label: 'Category', key: 'category' },
              { label: 'Status', key: 'status' },
              { label: 'Attended', key: 'attended' },
            ]}
            pdfTitle={`Event Attendance - ${selectedEvent?.title || 'Report'}`}
          />
          </div>
        )}
      </div>

      <Card>
        <CardContent className="pt-4 sm:pt-6 space-y-4">
          <div>
            <Label className="text-xs sm:text-sm">Select Event</Label>
            <Select value={selectedEventId} disabled={openScanner.isPending} onValueChange={value => {
              setScanner(null);
              setScannerVisible(false);
              setCategoryFilter('all');
              setSelectedEventId(value);
            }}>
              <SelectTrigger className="h-8 text-xs sm:h-10 sm:text-sm"><SelectValue placeholder="Choose an event" /></SelectTrigger>
              <SelectContent>
                {events.filter(event => event.requiresTicket || event.id === selectedEventId).map(event => (
                  <SelectItem key={event.id} value={event.id}>
                    {event.title} - {new Date(event.date).toLocaleDateString()}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {selectedEvent && (
            <div className="flex items-center justify-between p-3 sm:p-4 bg-muted rounded-lg">
              <div>
                <p className="text-xs sm:text-sm font-medium">{selectedEvent.title}</p>
                <p className="text-xs text-muted-foreground">
                  {new Date(selectedEvent.date).toLocaleDateString()} at {selectedEvent.time}
                </p>
              </div>
              <div className="text-right">
                <p className="text-xl sm:text-2xl font-bold">{attendedCount}/{eventTickets.length}</p>
                <p className="text-xs text-muted-foreground">Attended</p>
              </div>
            </div>
          )}
          {selectedEvent?.requiresTicket && canOpenScanner && (
            <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={openScanner.isPending || createAttendanceMutation.isPending} onClick={() => {
              if (scanner) setScannerVisible(visible => !visible);
              else openScanner.mutate(selectedEvent);
            }}>
              <QrCode className="mr-2 h-4 w-4" />
              {scannerVisible ? 'Hide scanner' : openScanner.isPending ? 'Opening check-in…' : 'Open QR check-in'}
            </Button>
            {scanner && (
              <Button variant="outline" onClick={() => navigate(`/dashboard/attendance/${scanner.attendanceId}`)}>
                View attendance record
              </Button>
            )}
            </div>
          )}
        </CardContent>
      </Card>

      {scannerVisible && scanner?.eventId === selectedEventId && (
        <AttendanceScannerPanel key={scanner.attendanceId} id={scanner.attendanceId} ticketEventId={scanner.eventId} />
      )}

      {selectedEventId && (
        <Card>
          <CardContent className="p-0">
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
            ) : (
              <>
                <div className="overflow-x-auto">
                  <Table className="min-w-[500px]">
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-12 text-xs sm:text-sm">Attended</TableHead>
                        <TableHead className="text-xs sm:text-sm">Name</TableHead>
                        <TableHead className="text-xs sm:text-sm">Email</TableHead>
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
                          </TableCell>
                          <TableCell className="text-xs sm:text-sm text-muted-foreground whitespace-nowrap">{ticket.user?.email || ticket.guestEmail || '—'}</TableCell>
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
                      {createAttendanceMutation.isPending ? 'Saving...' : 'Save Attendance Record'}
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
