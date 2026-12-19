import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { attendanceService, type AttendanceRecord } from '@/services/attendance';
import { eventCertificates } from '@/services/event-certificates';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ChevronLeft, ChevronRight, Loader2, Search, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { HOW_HEARD } from './constants';

const PAGE_SIZE = 70;

type VisitorForm = {
  guestName: string;
  guestEmail: string;
  guestPhone: string;
  guestGender: string;
  guestAgeBracket: string;
  guestFirstTime: boolean;
  isNewConvert: boolean;
  invitedByUserId: string;
  invitedByName: string;
};

const emptyVisitorForm: VisitorForm = {
  guestName: '',
  guestEmail: '',
  guestPhone: '',
  guestGender: '',
  guestAgeBracket: '',
  guestFirstTime: false,
  isNewConvert: false,
  invitedByUserId: '',
  invitedByName: '',
};

export function AddAttendeesDialog({
  record,
  open,
  initialTab = 'members',
  onClose,
}: {
  record: AttendanceRecord;
  open: boolean;
  initialTab?: 'members' | 'guest';
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [tab, setTab] = useState(initialTab);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [visitorForm, setVisitorForm] = useState<VisitorForm>(emptyVisitorForm);
  const [visitorType, setVisitorType] = useState<'guest' | 'ministry_member'>('guest');
  const [inviterQuery, setInviterQuery] = useState('');
  const [debouncedInviterQuery, setDebouncedInviterQuery] = useState('');
  const [inviterOpen, setInviterOpen] = useState(false);
  const [selectedEventDay, setSelectedEventDay] = useState('');
  const daysQuery = useQuery({
    queryKey: ['event-attendance-days', record.eventId],
    queryFn: () => eventCertificates.getDays(record.eventId!),
    enabled: open && Boolean(record.eventId),
  });
  const eventDays = daysQuery.data?.days.filter(day => day <= daysQuery.data!.today) ?? [];
  const eventDay = eventDays.includes(selectedEventDay) ? selectedEventDay
    : eventDays.at(-1);
  const canMarkAttendance = !record.eventId || Boolean(eventDay && !daysQuery.isError && !daysQuery.data?.finalizedAt);

  useEffect(() => {
    setTab(initialTab);
    setSelectedEventDay('');
  }, [initialTab, open]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedInviterQuery(inviterQuery.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [inviterQuery]);

  const inviterSearchQuery = useQuery({
    queryKey: ['attendance-inviter-search', record.id, debouncedInviterQuery],
    queryFn: () => attendanceService.searchMembers(record.id, { q: debouncedInviterQuery, limit: 10 }),
    enabled: open && tab === 'guest' && debouncedInviterQuery.length >= 3,
  });

  const membersQuery = useQuery({
    queryKey: ['attendance-member-search', record.id, debouncedQuery, page],
    queryFn: () => attendanceService.searchMembers(record.id, { q: debouncedQuery, page, limit: PAGE_SIZE }),
    enabled: open && tab === 'members' && debouncedQuery.length >= 3,
  });

  const refreshAttendance = () => {
    qc.invalidateQueries({ queryKey: ['attendance'] });
    qc.invalidateQueries({ queryKey: ['attendance-detail', record.id] });
    qc.invalidateQueries({ queryKey: ['attendance-participants', record.id] });
    if (record.eventId) qc.invalidateQueries({ queryKey: ['event-attendance-days', record.eventId] });
  };

  const addMembers = useMutation({
    mutationFn: () => attendanceService.addManualMembers(record.id, Array.from(selectedIds), eventDay),
    onSuccess: (response) => {
      refreshAttendance();
      setSelectedIds(new Set());
      membersQuery.refetch();
      const marked = response.marked ?? response.created;
      toast.success(`${marked} member${marked === 1 ? '' : 's'} marked present${response.skipped ? `, ${response.skipped} skipped` : ''}`);
    },
    onError: (err: any) => toast.error(err.response?.data?.message || 'Failed to add members'),
  });

  const addGuest = useMutation({
    mutationFn: () => attendanceService.addManualVisitor(record.id, {
      day: eventDay,
      guestName: visitorForm.guestName.trim(),
      guestEmail: visitorForm.guestEmail.trim() || undefined,
      guestPhone: visitorForm.guestPhone.trim() || undefined,
      guestGender: visitorForm.guestGender || undefined,
      guestAgeBracket: visitorForm.guestAgeBracket || undefined,
      guestResidentialArea: visitorForm.guestResidentialArea.trim() || undefined,
      guestHowHeard: visitorForm.guestHowHeard || undefined,
      guestFirstTime: visitorType === 'guest' ? visitorForm.guestFirstTime : false,
      isNewConvert: visitorType === 'guest' ? visitorForm.isNewConvert : false,
      invitedByUserId: visitorType === 'guest' ? visitorForm.invitedByUserId || undefined : undefined,
    }),
    onSuccess: () => {
      refreshAttendance();
      setVisitorForm(emptyVisitorForm);
      setInviterQuery('');
      setVisitorType('guest');
      toast.success(`${visitorType === 'guest' ? 'Guest' : 'Ministry member'} marked present`);
    },
    onError: (err: any) => toast.error(err.response?.data?.message || 'Failed to add guest'),
  });

  const members = membersQuery.data?.data ?? [];
  const pagination = membersQuery.data?.pagination;
  const selectedCount = selectedIds.size;
  const canGoNext = !!pagination && page < pagination.totalPages;
  const hasSearch = debouncedQuery.length >= 3;

  const selectedLabel = useMemo(() => (
    selectedCount ? `${selectedCount} selected` : 'Select members to add'
  ), [selectedCount]);

  const toggleMember = (id: string, checked: boolean) => {
    setSelectedIds(current => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-heading">Check in manually</DialogTitle>
        </DialogHeader>
        {record.eventId && daysQuery.isLoading && <p className="text-sm text-muted-foreground">Loading event days…</p>}
        {record.eventId && daysQuery.isError && <div className="flex items-center gap-2 text-sm text-destructive">Could not load event days.<Button variant="outline" size="sm" onClick={() => void daysQuery.refetch()}>Retry</Button></div>}
        {record.eventId && daysQuery.data && !eventDays.length && <p className="text-sm text-muted-foreground">This event has not started yet.</p>}
        {record.eventId && daysQuery.data?.finalizedAt && <p className="text-sm text-muted-foreground">Attendance has been finalized.</p>}
        {!!eventDays.length && <div className="max-w-xs space-y-1">
          <Label htmlFor="manual-attendance-day">Attendance date</Label>
          <Select value={eventDay} onValueChange={setSelectedEventDay}>
            <SelectTrigger id="manual-attendance-day"><SelectValue /></SelectTrigger>
            <SelectContent>
              {eventDays.map(day => <SelectItem key={day} value={day}>
                {new Date(day).toLocaleDateString(undefined, { dateStyle: 'medium', timeZone: 'UTC' })}
              </SelectItem>)}
            </SelectContent>
          </Select>
        </div>}

        <Tabs value={tab} onValueChange={(value) => setTab(value as 'members' | 'guest')}>
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="members">Members</TabsTrigger>
            <TabsTrigger value="guest">Guest</TabsTrigger>
          </TabsList>

          <TabsContent value="members" className="mt-4 space-y-4">
            <div className="space-y-1.5">
              <Label>Search member</Label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={query}
                  onChange={event => setQuery(event.target.value)}
                  placeholder="Type at least 3 letters, name, email, or phone"
                  className="pl-9"
                  autoComplete="off"
                />
              </div>
              <p className="text-xs text-muted-foreground">Search is limited to members of {record.church?.name || 'this church'}.</p>
            </div>

            <div className="rounded-lg border">
              <div className="flex items-center justify-between border-b px-3 py-2 text-xs text-muted-foreground">
                <span>{selectedLabel}</span>
                {pagination && <span>{pagination.total} match{pagination.total === 1 ? '' : 'es'}</span>}
              </div>
              <div className="max-h-[420px] overflow-y-auto">
                {!hasSearch ? (
                  <div className="px-4 py-10 text-center text-sm text-muted-foreground">Start typing to search members.</div>
                ) : membersQuery.isFetching ? (
                  <div className="flex items-center justify-center gap-2 px-4 py-10 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" /> Searching...
                  </div>
                ) : membersQuery.isError ? (
                  <div className="space-y-3 px-4 py-10 text-center text-sm text-muted-foreground">
                    <p>Member search failed. Please try again.</p>
                    <Button type="button" variant="outline" size="sm" onClick={() => membersQuery.refetch()}>
                      Retry search
                    </Button>
                  </div>
                ) : members.length ? (
                  members.map(member => {
                    const name = `${member.firstName || ''} ${member.lastName || ''}`.trim() || 'Unnamed member';
                    return (
                      <label
                        key={member.id}
                        className={`grid cursor-pointer grid-cols-[auto_minmax(0,1fr)] gap-3 border-b px-3 py-2 last:border-b-0 sm:grid-cols-[auto_minmax(150px,1fr)_minmax(180px,1.3fr)_minmax(120px,.8fr)_auto] sm:items-center ${member.alreadyCheckedIn ? 'bg-muted/40 text-muted-foreground' : ''}`}
                      >
                        <Checkbox
                          checked={selectedIds.has(member.id)}
                          disabled={member.alreadyCheckedIn && eventDays.length < 2}
                          onCheckedChange={checked => toggleMember(member.id, checked === true)}
                          className="mt-1 sm:mt-0"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">
                            {name}
                            {member.memberType === 'child' && <span className="ml-1 text-xs text-muted-foreground">(child)</span>}
                          </p>
                          <p className="truncate text-xs text-muted-foreground sm:hidden">{member.email || 'No email'} · {member.phone || 'No phone'}</p>
                        </div>
                        <p className="hidden truncate text-xs text-muted-foreground sm:block">{member.email || '-'}</p>
                        <p className="hidden truncate text-xs text-muted-foreground sm:block">{member.phone || '-'}</p>
                        {member.alreadyCheckedIn && <Badge variant="outline" className="w-fit">{eventDays.length > 1 ? 'On roster' : 'Present'}</Badge>}
                      </label>
                    );
                  })
                ) : (
                  <div className="px-4 py-10 text-center text-sm text-muted-foreground">No matching members found.</div>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" disabled={page <= 1 || membersQuery.isFetching} onClick={() => setPage(value => Math.max(1, value - 1))}>
                  <ChevronLeft className="mr-1 h-4 w-4" /> Previous
                </Button>
                <Button variant="outline" size="sm" disabled={!canGoNext || membersQuery.isFetching} onClick={() => setPage(value => value + 1)}>
                  Next <ChevronRight className="ml-1 h-4 w-4" />
                </Button>
                {pagination && <span className="text-xs text-muted-foreground">Page {pagination.page} of {Math.max(pagination.totalPages, 1)}</span>}
              </div>
              <Button disabled={!canMarkAttendance || !selectedCount || addMembers.isPending} onClick={() => addMembers.mutate()}>
                {addMembers.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <UserPlus className="mr-2 h-4 w-4" />}
                Mark Selected Present
              </Button>
            </div>
          </TabsContent>

          <TabsContent value="guest" className="mt-4">
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (!canMarkAttendance) return;
                if (!visitorForm.guestName.trim()) {
                  toast.error('Guest name is required');
                  return;
                }
                if (!visitorForm.guestEmail.trim()) {
                  toast.error('Guest email is required');
                  return;
                }
                if (!visitorForm.guestPhone.trim()) {
                  toast.error('Guest phone is required');
                  return;
                }
                if (!visitorForm.guestGender) {
                  toast.error('Guest gender is required');
                  return;
                }
                if (!visitorForm.guestAgeBracket) {
                  toast.error('Guest age is required');
                  return;
                }
                addGuest.mutate();
              }}
            >
              <div className="space-y-1.5">
                <Label>Check-in type</Label>
                <div className="grid grid-cols-2 gap-2">
                  <label
                    className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm transition-colors ${
                      visitorType === 'guest' ? 'border-primary bg-primary/10 text-foreground' : 'border-border text-muted-foreground hover:bg-muted/40'
                    }`}
                  >
                    <Checkbox checked={visitorType === 'guest'} onCheckedChange={() => setVisitorType('guest')} />
                    <span className="min-w-0 truncate">Guest</span>
                  </label>
                  <label
                    className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm transition-colors ${
                      visitorType === 'ministry_member' ? 'border-primary bg-primary/10 text-foreground' : 'border-border text-muted-foreground hover:bg-muted/40'
                    }`}
                  >
                    <Checkbox checked={visitorType === 'ministry_member'} onCheckedChange={() => setVisitorType('ministry_member')} />
                    <span className="min-w-0 truncate">Ministry member</span>
                  </label>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Name *</Label>
                <Input value={visitorForm.guestName} onChange={event => setVisitorForm(form => ({ ...form, guestName: event.target.value }))} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Gender *</Label>
                  <Select value={visitorForm.guestGender || undefined} onValueChange={value => setVisitorForm(form => ({ ...form, guestGender: value }))}>
                    <SelectTrigger><SelectValue placeholder="Gender" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="male">Male</SelectItem>
                      <SelectItem value="female">Female</SelectItem>
                      <SelectItem value="other">Other</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Age *</Label>
                  <Select value={visitorForm.guestAgeBracket || undefined} onValueChange={value => setVisitorForm(form => ({ ...form, guestAgeBracket: value }))}>
                    <SelectTrigger><SelectValue placeholder="Age" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="0-12">0-12</SelectItem>
                      <SelectItem value="13-17">13-17</SelectItem>
                      <SelectItem value="18-35">18-35</SelectItem>
                      <SelectItem value="36-59">36-59</SelectItem>
                      <SelectItem value="60+">60+</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Phone *</Label>
                  <Input required value={visitorForm.guestPhone} onChange={event => setVisitorForm(form => ({ ...form, guestPhone: event.target.value }))} />
                </div>
                <div className="space-y-1.5">
                  <Label>Email *</Label>
                  <Input type="email" required value={visitorForm.guestEmail} onChange={event => setVisitorForm(form => ({ ...form, guestEmail: event.target.value }))} />
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Residential Area</Label>
                  <Input value={visitorForm.guestResidentialArea} onChange={event => setVisitorForm(form => ({ ...form, guestResidentialArea: event.target.value }))} placeholder="e.g. Area 25" />
                </div>
                <div className="space-y-1.5">
                  <Label>How did you hear?</Label>
                  <Select value={visitorForm.guestHowHeard || undefined} onValueChange={value => setVisitorForm(form => ({ ...form, guestHowHeard: value }))}>
                    <SelectTrigger><SelectValue placeholder="Select" /></SelectTrigger>
                    <SelectContent>
                      {HOW_HEARD.map(h => <SelectItem key={h.value} value={h.value}>{h.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {visitorType === 'guest' && (
                <>
                  <div className="space-y-1.5 relative">
                    <Label>Invited by</Label>
                    <Input
                      value={inviterQuery}
                      onChange={e => {
                        setInviterQuery(e.target.value);
                        if (!e.target.value) setVisitorForm(f => ({ ...f, invitedByUserId: '', invitedByName: '' }));
                        setInviterOpen(true);
                      }}
                      onFocus={() => setInviterOpen(true)}
                      onBlur={() => setTimeout(() => setInviterOpen(false), 150)}
                      placeholder="Type name to search members…"
                      autoComplete="off"
                    />
                    {visitorForm.invitedByUserId && (
                      <p className="text-xs text-accent mt-0.5">✓ {visitorForm.invitedByName}</p>
                    )}
                    {!visitorForm.invitedByUserId && (
                      <p className="text-xs text-muted-foreground mt-0.5">Search is limited to members of {record.church?.name || 'this church'}.</p>
                    )}
                    {inviterOpen && debouncedInviterQuery.length >= 3 && (
                      <div className="absolute z-50 w-full mt-1 bg-background border rounded-md shadow-md max-h-48 overflow-y-auto">
                        {inviterSearchQuery.isFetching ? (
                          <div className="px-3 py-2 text-xs text-muted-foreground">Searching…</div>
                        ) : inviterSearchQuery.isError ? (
                          <button
                            type="button"
                            className="w-full px-3 py-2 text-left text-xs text-destructive hover:bg-muted/60"
                            onMouseDown={event => event.preventDefault()}
                            onClick={() => inviterSearchQuery.refetch()}
                          >
                            Search failed. Click to retry.
                          </button>
                        ) : (inviterSearchQuery.data?.data ?? []).length === 0 ? (
                          <div className="px-3 py-2 text-xs text-muted-foreground">No members found</div>
                        ) : (
                          (inviterSearchQuery.data?.data ?? []).map(m => {
                            const name = `${m.firstName || ''} ${m.lastName || ''}`.trim();
                            return (
                              <button
                                key={m.id}
                                type="button"
                                className="w-full text-left px-3 py-2 text-sm hover:bg-muted/60"
                                onClick={() => {
                                  setVisitorForm(f => ({ ...f, invitedByUserId: m.id, invitedByName: name }));
                                  setInviterQuery(name);
                                  setInviterOpen(false);
                                }}
                              >
                                <span className="font-medium">{name}</span>
                                {m.phone && <span className="ml-2 text-xs text-muted-foreground">{m.phone}</span>}
                              </button>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox checked={visitorForm.guestFirstTime} onCheckedChange={checked => setVisitorForm(form => ({ ...form, guestFirstTime: checked === true }))} />
                    First time visiting
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox checked={visitorForm.isNewConvert} onCheckedChange={checked => setVisitorForm(form => ({ ...form, isNewConvert: checked === true }))} />
                    New convert
                  </label>
                </>
              )}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
                <Button type="submit" disabled={!canMarkAttendance || addGuest.isPending}>
                  {addGuest.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {visitorType === 'guest' ? 'Add Guest' : 'Add Ministry Member'}
                </Button>
              </div>
            </form>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
