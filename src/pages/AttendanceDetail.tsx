import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { attendanceService } from '@/services/attendance';
import { churchesService } from '@/services/churches';
import { useAuthStore } from '@/stores/authStore';
import { useRole } from '@/hooks/useRole';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { ArrowLeft, Camera, Calendar, MoreHorizontal, QrCode, UserCheck, UserPlus, Users } from 'lucide-react';
import { AttendanceQrDialog } from '@/components/attendance/AttendanceQrDialog';
import { StaffScannerLinkDialog } from '@/components/attendance/StaffScannerLinkDialog';
import { AddAttendeesDialog } from '@/components/attendance/AddAttendeesDialog';
import { ExportImportButtons } from '@/components/ExportImportButtons';
import { formatTicketAffiliation } from '@/lib/ticket-affiliation';
import { useEventParticipantCertificates } from '@/components/attendance/EventParticipantCertificates';
import type { AttendanceParticipant } from '@/services/attendance';
import { attendanceMethodLabel } from '@/lib/attendance-method';

export default function AttendanceDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const user = useAuthStore(state => state.user);
  const { hasPermission } = useRole();
  const [qrOpen, setQrOpen] = useState(false);
  const [staffScannerOpen, setStaffScannerOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [genderFilter, setGenderFilter] = useState('all');
  const [ageFilter, setAgeFilter] = useState('all');
  const [churchFilter, setChurchFilter] = useState('all');
  const [dayFilter, setDayFilter] = useState('all');
  const [participantTypeFilter, setParticipantTypeFilter] = useState<'all' | 'members' | 'visitors' | 'ministry_member_guests' | 'new_converts'>('all');
  const canUpdate = hasPermission('attendance:update');

  const { data: record, isLoading } = useQuery({
    queryKey: ['attendance-detail', id],
    queryFn: () => attendanceService.getById(id),
    enabled: !!id,
  });
  const eventCertificates = useEventParticipantCertificates(record?.eventId);
  const attendeeCertificateTarget = (person: AttendanceParticipant) => ({
    participantId: person.id,
    present: person.status === 'present',
    key: person.userId ? `user:${person.userId}` : person.eventTicket ? `ticket:${person.eventTicket.id}` : `participant:${person.id}`,
  });

  const { data: participantsResponse, isLoading: participantsLoading } = useQuery({
    queryKey: ['attendance-participants', id, 'all'],
    queryFn: async () => {
      const first = await attendanceService.getParticipants(id, { page: 1, limit: 1000 });
      for (let page = 2; page <= first.pagination.totalPages; page++) {
        const next = await attendanceService.getParticipants(id, { page, limit: 1000 });
        first.data.push(...next.data);
      }
      return first;
    },
    enabled: !!id,
  });

  const { data: selectableChurches = [] } = useQuery({
    queryKey: ['churches-select'],
    queryFn: churchesService.getSelectable,
  });

  if (isLoading) {
    return <div className="flex justify-center py-12"><div className="h-6 w-6 animate-spin rounded-full border-4 border-accent border-t-transparent" /></div>;
  }

  if (!record) {
    return (
      <div className="space-y-4">
        <Button variant="ghost" onClick={() => navigate(-1)}><ArrowLeft className="mr-2 h-4 w-4" /> Back</Button>
        <Card><CardContent className="py-10 text-center text-muted-foreground">Attendance record not found.</CardContent></Card>
      </div>
    );
  }

  const participants = participantsResponse?.data ?? [];
  const getAge = (dateOfBirth?: string | null) => {
    if (!dateOfBirth) return null;
    const dob = new Date(dateOfBirth);
    if (Number.isNaN(dob.getTime())) return null;
    const today = new Date();
    let age = today.getFullYear() - dob.getFullYear();
    const monthDelta = today.getMonth() - dob.getMonth();
    if (monthDelta < 0 || (monthDelta === 0 && today.getDate() < dob.getDate())) age -= 1;
    if (age < 0 || age > 130) return null;
    return age;
  };
  const getAgeBracket = (age?: number | null, guestAgeBracket?: string | null) => {
    if (guestAgeBracket) return guestAgeBracket;
    if (age === null || age === undefined) return '';
    if (age <= 12) return '0-12';
    if (age <= 17) return '13-17';
    if (age <= 35) return '18-35';
    if (age <= 59) return '36-59';
    return '60+';
  };
  const getAgeGroupLabel = (ageBracket?: string | null) => {
    if (ageBracket === '0-12') return 'Children';
    if (ageBracket === '13-17') return 'Youth';
    if (ageBracket === '18-35') return 'Young Adults';
    if (ageBracket === '36-59') return 'Adults';
    if (ageBracket === '60+') return 'Seniors';
    return '';
  };
  const getMemberAgeMeta = (memberType?: string | null, dateOfBirth?: string | null) => {
    const normalizedType = (memberType || '').toLowerCase();
    const age = getAge(dateOfBirth);

    if (age === null) {
      return {
        ageLabel: '',
        ageBracket: normalizedType === 'child' ? '0-12' : normalizedType === 'adult' ? '36-59' : '',
      };
    }

    if (normalizedType === 'adult' && age < 18) {
      return { ageLabel: '', ageBracket: '36-59' };
    }

    if (normalizedType === 'child' && age >= 18) {
      return { ageLabel: '', ageBracket: '0-12' };
    }

    return { ageLabel: String(age), ageBracket: getAgeBracket(age) };
  };
  const getParticipantMeta = (participant: typeof participants[number]) => {
    const memberAgeMeta = participant.user
      ? getMemberAgeMeta(participant.user.memberType, participant.user.dateOfBirth)
      : null;
    const ticketChurchId = participant.eventTicket?.church?.id || '';
    const sourceChurchId = participant.sourceChurch?.id || '';
    const userHomeChurchId = participant.user?.church?.id || '';
    const ministryMemberHomeChurchId = participant.ministryMember?.church?.id || '';
    const homeChurchId = userHomeChurchId || ministryMemberHomeChurchId || '';
    const attendanceChurchId = sourceChurchId || ticketChurchId || homeChurchId;
    const homeChurchName = participant.user
      ? participant.user.church?.name || record.church?.name || ''
      : participant.ministryMember?.church?.name || '';
    const attendanceChurchName = participant.sourceChurch?.name || participant.eventTicket?.church?.name || homeChurchName || '';
    const isMinistryMemberGuest = Boolean(
      participant.ministryMember ||
      (!participant.user && (participant.eventTicket?.attendeeAffiliation === 'listed_member' || participant.eventTicket?.attendeeAffiliation === 'ministry_member')) ||
      (participant.user && userHomeChurchId && userHomeChurchId !== record.churchId)
    );
    const memberTypeLabel = participant.user?.memberType
      ? participant.user.memberType
      : participant.ministryMember?.memberType || '';
    const matchedMember = participant.user || participant.ministryMember;
    const ticketType = participant.eventTicket?.attendeeAffiliation;
    const participantType = record.eventId ? (ticketType === 'listed_member' ? 'Listed church member' : ticketType === 'ministry_member' ? 'Ministry member' : ticketType === 'guest' ? 'Guest' : 'Not specified') : participant.user
      ? isMinistryMemberGuest ? 'Ministry member guest' : 'Member'
      : isMinistryMemberGuest
        ? 'Ministry member guest'
        : 'Guest';
    return {
      name: participant.user ? `${participant.user.firstName} ${participant.user.lastName}` : participant.guestName || 'Guest',
      contact: participant.user?.email || participant.user?.phone || participant.guestEmail || participant.guestPhone || '-',
      gender: participant.user?.gender || participant.guestGender || '',
      ageLabel: participant.user ? memberAgeMeta?.ageLabel || '' : participant.guestAgeBracket || '',
      ageBracket: participant.user ? memberAgeMeta?.ageBracket || '' : getAgeBracket(null, participant.guestAgeBracket),
      ageGroupLabel: getAgeGroupLabel(participant.user ? memberAgeMeta?.ageBracket || '' : getAgeBracket(null, participant.guestAgeBracket)),
      memberTypeLabel,
      participantType,
      matchedName: matchedMember ? `${matchedMember.firstName} ${matchedMember.lastName}`.trim() : '',
      matchedBranch: matchedMember?.church?.name || '',
      isMinistryMemberGuest,
      isTrueVisitor: !participant.user && !isMinistryMemberGuest,
      homeChurchId,
      homeChurch: homeChurchName,
      attendanceChurchId,
      attendanceChurch: attendanceChurchName,
      ticketNumber: participant.eventTicket?.ticketNumber || '',
      ticketCategory: participant.eventTicket ? participant.eventTicket.categoryName || 'Standard' : '',
      ticketAffiliation: participant.eventTicket ? formatTicketAffiliation(participant.eventTicket) : '',
      registrationType: participant.eventTicket?.attendeeAffiliation === 'listed_member' ? 'Listed member'
        : participant.eventTicket?.attendeeAffiliation === 'ministry_member' ? 'Ministry member'
          : participant.eventTicket?.attendeeAffiliation === 'guest' ? 'Guest' : '',
      registeredChurch: participant.eventTicket?.attendeeChurchName || '',
    };
  };
  const churchOptions = Array.from(
    participants.reduce((map, participant) => {
      const meta = getParticipantMeta(participant);
      if (meta.attendanceChurchId && meta.attendanceChurch) map.set(meta.attendanceChurchId, meta.attendanceChurch);
      if (meta.homeChurchId && meta.homeChurch) map.set(meta.homeChurchId, meta.homeChurch);
      if (meta.registeredChurch && !Array.from(map.values()).some(name => name.trim().toLowerCase() === meta.registeredChurch.trim().toLowerCase())) {
        map.set(`registered:${meta.registeredChurch.trim().toLowerCase()}`, meta.registeredChurch);
      }
      return map;
    }, new Map<string, string>(selectableChurches.map(church => [church.id, church.name])))
  ).map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  const selectedChurchName = churchOptions.find(church => church.id === churchFilter)?.name.trim().toLowerCase();
  const query = search.trim().toLowerCase();
  const phoneQuery = query.replace(/\D/g, '');
  const filteredParticipants = participants.filter(participant => {
    const meta = getParticipantMeta(participant);
    const genderMatches = genderFilter === 'all' || meta.gender.toLowerCase() === genderFilter;
    const ageMatches = ageFilter === 'all' || meta.ageBracket === ageFilter;
    const churchMatches = churchFilter === 'all' || meta.attendanceChurchId === churchFilter || meta.homeChurchId === churchFilter || Boolean(selectedChurchName && meta.registeredChurch.trim().toLowerCase() === selectedChurchName);
    const typeMatches = participantTypeFilter === 'all' || (participantTypeFilter === 'members' && meta.participantType === 'Member') || (participantTypeFilter === 'visitors' && meta.isTrueVisitor) || (participantTypeFilter === 'ministry_member_guests' && meta.isMinistryMemberGuest) || (participantTypeFilter === 'new_converts' && participant.isNewConvert);
    const dayMatches = dayFilter === 'all' || eventCertificates.dayStatus(attendeeCertificateTarget(participant), dayFilter) === 'Present';
    const matches = !query || [meta.name, meta.contact, meta.ticketNumber, participant.user?.email, participant.user?.phone, participant.guestEmail, participant.guestPhone, participant.ministryMember?.firstName, participant.ministryMember?.lastName, participant.ministryMember?.email, participant.ministryMember?.phone].some(value => value?.toLowerCase().includes(query)) || (phoneQuery.length >= 3 && /^[\d+\s().-]+$/.test(query) && [participant.user?.phone, participant.guestPhone, participant.ministryMember?.phone].some(phone => phone?.replace(/\D/g, '').includes(phoneQuery)));
    return genderMatches && ageMatches && churchMatches && typeMatches && dayMatches && matches;
  });
  const qrCount = record._count?.participants ?? participantsResponse?.pagination.total ?? 0;
  const maleCount = participants.filter(p => getParticipantMeta(p).gender === 'male').length;
  const femaleCount = participants.filter(p => getParticipantMeta(p).gender === 'female').length;
  const ministryMemberGuestCount = participants.filter(p => getParticipantMeta(p).isMinistryMemberGuest).length;
  const trueVisitorCount = participants.filter(p => getParticipantMeta(p).isTrueVisitor).length;
  const firstTimeVisitorCount = participants.filter(p => getParticipantMeta(p).isTrueVisitor && p.guestFirstTime).length;
  const filteredMaleCount = filteredParticipants.filter(p => getParticipantMeta(p).gender === 'male').length;
  const filteredFemaleCount = filteredParticipants.filter(p => getParticipantMeta(p).gender === 'female').length;
  const filteredMinistryMemberGuestCount = filteredParticipants.filter(p => getParticipantMeta(p).isMinistryMemberGuest).length;
  const filteredTrueVisitorCount = filteredParticipants.filter(p => getParticipantMeta(p).isTrueVisitor).length;
  const filteredFirstTimeVisitorCount = filteredParticipants.filter(p => getParticipantMeta(p).isTrueVisitor && p.guestFirstTime).length;
  const filteredNewConvertCount = filteredParticipants.filter(p => p.isNewConvert).length;
  const dailyAttendanceCounts = eventCertificates.days.map(day => ({
    day,
    count: new Set(participants.filter(person => eventCertificates.dayStatus(attendeeCertificateTarget(person), day) === 'Present').map(person => attendeeCertificateTarget(person).key)).size,
  }));
  const eventAttendees = [...new Map(participants.filter(person => eventCertificates.days.some(day => eventCertificates.dayStatus(attendeeCertificateTarget(person), day) === 'Present')).map(person => [attendeeCertificateTarget(person).key, person])).values()];
  const uniqueEventAttendees = eventAttendees.length;
  const totalDayCheckIns = dailyAttendanceCounts.reduce((total, day) => total + day.count, 0);
  const completedAllDays = new Set(participants.filter(person => eventCertificates.days.length > 0 && eventCertificates.daysAttended(attendeeCertificateTarget(person)) === eventCertificates.days.length).map(person => attendeeCertificateTarget(person).key)).size;
  const eventSummaryReady = !participantsLoading && eventCertificates.days.length > 0;
  const participantExportSummary = [
    { label: 'Total participants', value: filteredParticipants.length },
    { label: 'Male', value: filteredMaleCount },
    { label: 'Female', value: filteredFemaleCount },
    { label: 'Visitors', value: filteredTrueVisitorCount },
    { label: 'First time visitors', value: filteredFirstTimeVisitorCount },
    { label: 'Ministry member guests', value: filteredMinistryMemberGuestCount },
    { label: 'New converts', value: filteredNewConvertCount },
    ...eventCertificates.days.map(day => ({ label: `${day} check-ins`, value: new Set(filteredParticipants.filter(person => eventCertificates.dayStatus(attendeeCertificateTarget(person), day) === 'Present').map(person => attendeeCertificateTarget(person).key)).size })),
  ];
  const dailyHeaders = eventCertificates.days.flatMap(day => [
    { label: `${day} status`, key: `day_${day}` },
    { label: `${day} recorded time`, key: `time_${day}` },
  ]);
  const eventHeaders = dailyHeaders.length ? [...dailyHeaders, { label: 'Days attended', key: 'daysAttended' }, ...(eventCertificates.showCertificates ? [{ label: 'Certificate', key: 'certificate' }] : [])] : [];
  const participantExportData = filteredParticipants.map(participant => {
    const meta = getParticipantMeta(participant);
    const target = attendeeCertificateTarget(participant);
    return {
      ...Object.fromEntries(eventCertificates.days.map(day => [`day_${day}`, eventCertificates.dayStatus(target, day)])),
      ...Object.fromEntries(eventCertificates.days.map(day => [`time_${day}`, eventCertificates.dayTime(target, day)])),
      daysAttended: eventCertificates.daysAttended(target),
      certificate: eventCertificates.certificateStatus(target),
      name: meta.name,
      contact: meta.contact,
      gender: meta.gender || '',
      age: meta.ageLabel || '',
      ageBracket: meta.ageBracket || '',
      ageGroup: meta.ageGroupLabel || '',
      type: meta.participantType,
      matchedName: meta.matchedName,
      matchedBranch: meta.matchedBranch,
      memberType: meta.memberTypeLabel || '',
      homeChurch: meta.homeChurch || '',
      homeChurchId: meta.homeChurchId || '',
      ticketChurch: meta.attendanceChurch || '',
      ticketNumber: meta.ticketNumber || '',
      ticketCategory: meta.ticketCategory,
      ticketAffiliation: meta.ticketAffiliation,
      registrationType: meta.registrationType,
      registeredChurch: meta.registeredChurch,
      method: attendanceMethodLabel(participant.checkInMethod),
      status: participant.status,
      checkedInAt: new Date(participant.checkedInAt).toLocaleString(),
      userId: participant.userId || '',
      guestName: participant.guestName || '',
      guestEmail: participant.guestEmail || '',
      guestPhone: participant.guestPhone || '',
      guestResidentialArea: participant.guestResidentialArea || '',
      guestHowHeard: participant.guestHowHeard || '',
      guestNotes: participant.guestNotes || '',
      guestFirstTime: participant.guestFirstTime ? 'Yes' : 'No',
      invitedBy: participant.invitedByUser
        ? `${participant.invitedByUser.firstName} ${participant.invitedByUser.lastName}`.trim()
        : participant.invitedBy || '',
      isNewConvert: participant.isNewConvert ? 'Yes' : 'No',
      attendanceId: participant.attendanceId,
      participantId: participant.id,
    };
  });
  const participantExportHeaders = [
    { label: 'Name', key: 'name' },
    { label: 'Contact', key: 'contact' },
    { label: 'Gender', key: 'gender' },
    { label: 'Age', key: 'age' },
    { label: 'Age Bracket', key: 'ageBracket' },
    { label: 'Age Group', key: 'ageGroup' },
    { label: record.eventId ? 'Registration type' : 'Type', key: 'type' },
    { label: 'Matched member', key: 'matchedName' },
    { label: 'Matched member branch', key: 'matchedBranch' },
    { label: 'Member Type', key: 'memberType' },
    { label: 'Home Church', key: 'homeChurch' },
    { label: 'Home Church ID', key: 'homeChurchId' },
    { label: 'Ticket / Attendance Church', key: 'ticketChurch' },
    { label: 'Ticket Number', key: 'ticketNumber' },
    { label: 'Ticket Category', key: 'ticketCategory' },
    { label: 'Registration type', key: 'registrationType' },
    { label: 'Registered church', key: 'registeredChurch' },
    { label: 'Method', key: 'method' },
    { label: 'Status', key: 'status' },
    ...(!record.eventId ? [{ label: 'Checked In', key: 'checkedInAt' }] : []),
    ...eventHeaders,
    { label: 'User ID', key: 'userId' },
    { label: 'Guest Name', key: 'guestName' },
    { label: 'Guest Email', key: 'guestEmail' },
    { label: 'Guest Phone', key: 'guestPhone' },
    { label: 'Guest Residential Area', key: 'guestResidentialArea' },
    { label: 'Guest How Heard', key: 'guestHowHeard' },
    { label: 'Guest Notes', key: 'guestNotes' },
    { label: 'Guest First Time', key: 'guestFirstTime' },
    { label: 'Invited By', key: 'invitedBy' },
    { label: 'New Convert', key: 'isNewConvert' },
    { label: 'Attendance ID', key: 'attendanceId' },
    { label: 'Participant ID', key: 'participantId' },
  ];
  const participantPdfHeaders = [
    { label: 'Attendee', key: 'name' },
    { label: 'Contact', key: 'contact' },
    { label: 'Gender', key: 'gender' },
    { label: 'Age', key: 'age' },
    { label: 'Age group', key: 'ageGroup' },
    { label: record.eventId ? 'Registration type' : 'Attendee type', key: 'type' },
    { label: 'Matched member', key: 'matchedName' },
    { label: 'Matched member branch', key: 'matchedBranch' },
    { label: 'Member type', key: 'memberType' },
    { label: 'Home church', key: 'homeChurch' },
    { label: 'Attendance church', key: 'ticketChurch' },
    ...(record.eventId ? [
      { label: 'Ticket number', key: 'ticketNumber' },
      { label: 'Category', key: 'ticketCategory' },
      { label: 'Registration type', key: 'registrationType' },
      { label: 'Registered church', key: 'registeredChurch' },
    ] : []),
    { label: 'First time', key: 'guestFirstTime' },
    { label: 'New convert', key: 'isNewConvert' },
    { label: 'Check-in method', key: 'method' },
    { label: 'Status', key: 'status' },
    ...(!record.eventId ? [{ label: 'Checked in', key: 'checkedInAt' }] : []),
    ...eventHeaders,
  ];
  const participantColumnCount = 13 + (record.eventId ? 2 : 0) + eventCertificates.days.length + (dailyHeaders.length ? 1 : 0) + (eventCertificates.showCertificates ? 2 : 0);

  return (
      <div className="min-w-0 space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <Button variant="ghost" size="icon" onClick={() => navigate(record.eventId ? `/dashboard/attendance?tab=events&eventId=${encodeURIComponent(record.eventId)}` : '/dashboard/attendance')}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <h1 className="font-heading text-2xl font-bold">{record.event?.title || record.service?.title || record.serviceType}</h1>
            <p className="text-sm text-muted-foreground">
              {record.church?.name || 'Church'} · {new Date(record.date).toLocaleDateString()}
            </p>
          </div>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          {canUpdate && (
            <Button variant="outline" onClick={() => setAddOpen(true)} className="gap-2">
              <UserPlus className="h-4 w-4" /> {record.event?.requiresTicket ? 'Add walk-in attendees' : 'Add attendees'}
            </Button>
          )}
          {canUpdate && (
            <Button variant="outline" onClick={() => navigate(`/dashboard/attendance/${record.id}/scan`)} className="gap-2">
              <Camera className="h-4 w-4" /> {record.event?.requiresTicket ? 'Scan or find attendee' : 'Scan attendee QR'}
            </Button>
          )}
          <Button onClick={() => setQrOpen(true)} className="gap-2">
            <QrCode className="h-4 w-4" /> Attendee self-check-in QR
          </Button>
          {canUpdate && <Button variant="outline" onClick={() => setStaffScannerOpen(true)}>Staff scanner link</Button>}
        </div>
      </div>

      {record.eventId ? <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {[
            { label: 'Unique attendees', value: uniqueEventAttendees },
            { label: 'Daily check-ins', value: totalDayCheckIns },
            { label: 'Attended all days', value: completedAllDays },
            { label: 'External visitors', value: eventAttendees.filter(person => getParticipantMeta(person).isTrueVisitor).length },
            { label: 'Ministry member guests', value: eventAttendees.filter(person => getParticipantMeta(person).isMinistryMemberGuest).length },
            ...(eventCertificates.showCertificates ? [{ label: 'Eligible for certificate', value: eventAttendees.filter(person => eventCertificates.certificateStatus(attendeeCertificateTarget(person)) === 'Eligible').length }] : [{ label: 'Event days', value: eventCertificates.days.length }]),
          ].map(item => <Card key={item.label}><CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">{item.label}</CardTitle></CardHeader><CardContent className="font-heading text-2xl font-bold">{eventSummaryReady ? item.value : '—'}</CardContent></Card>)}
        </div>
        {!!dailyAttendanceCounts.length && <Card><CardHeader className="pb-3"><CardTitle className="text-base">Attendance by day</CardTitle></CardHeader><CardContent className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">{dailyAttendanceCounts.map(({ day, count }) => <button key={day} type="button" disabled={!eventCertificates.availableDays.includes(day)} onClick={() => setDayFilter(current => current === day ? 'all' : day)} className={`rounded-md border p-3 text-left ${dayFilter === day ? 'border-primary bg-muted' : 'hover:bg-muted/40'}`}><p className="text-xs text-muted-foreground">{new Date(day).toLocaleDateString(undefined, { dateStyle: 'medium', timeZone: 'UTC' })}</p><p className="mt-1 text-lg font-semibold">{eventCertificates.availableDays.includes(day) ? (eventSummaryReady ? count : '—') : 'Upcoming'}</p></button>)}</CardContent></Card>}
      </div> : <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-9">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Total</CardTitle></CardHeader>
          <CardContent className="flex items-center justify-between">
            <span className="font-heading text-2xl font-bold">{record.totalAttendees}</span>
            <Users className="h-4 w-4 text-muted-foreground" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">QR Check-ins</CardTitle></CardHeader>
          <CardContent className="flex items-center justify-between">
            <span className="font-heading text-2xl font-bold">{qrCount}</span>
            <UserCheck className="h-4 w-4 text-muted-foreground" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Visitors</CardTitle></CardHeader>
          <CardContent className="font-heading text-2xl font-bold">{trueVisitorCount}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">First Time Visitors</CardTitle></CardHeader>
          <CardContent className="font-heading text-2xl font-bold">{firstTimeVisitorCount}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Ministry Member Guests</CardTitle></CardHeader>
          <CardContent className="font-heading text-2xl font-bold">{ministryMemberGuestCount}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">New Converts</CardTitle></CardHeader>
          <CardContent className="font-heading text-2xl font-bold">{participants.filter(p => p.isNewConvert).length}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">QR Status</CardTitle></CardHeader>
          <CardContent>
            <Badge variant={record.qrStatus === 'active' ? 'default' : record.qrStatus === 'closed' ? 'secondary' : 'outline'}>
              {record.qrStatus || 'draft'}
            </Badge>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Male</CardTitle></CardHeader>
          <CardContent className="font-heading text-2xl font-bold">{maleCount}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Female</CardTitle></CardHeader>
          <CardContent className="font-heading text-2xl font-bold">{femaleCount}</CardContent>
        </Card>
      </div>}

      <Card className="min-w-0 max-w-full">
        <CardHeader className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Calendar className="h-4 w-4 text-muted-foreground" />
                Attended People
              </CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">{filteredParticipants.length} of {participants.length} shown</p>
              {eventCertificates.days.length > 1 && <div className="mt-3 max-w-sm space-y-1"><label className="text-sm font-medium">Review attendance by day</label><Select value={dayFilter} onValueChange={setDayFilter}><SelectTrigger aria-label="Filter attendance by day"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All event days</SelectItem>{eventCertificates.availableDays.map(day => <SelectItem key={day} value={day}>{new Date(day).toLocaleDateString(undefined, { dateStyle: 'medium', timeZone: 'UTC' })}</SelectItem>)}</SelectContent></Select></div>}
              {eventCertificates.certificateNotice}
            </div>
            <div className="flex flex-col gap-2 sm:items-end">
              <ExportImportButtons
                data={participantExportData}
                filename={`attendance-participants-${record.id}`}
                headers={participantExportHeaders}
                excel={Boolean(record.eventId)}
                pdfHeaders={participantPdfHeaders}
                pdfOrientation="landscape"
                pdfWideTable
                pdfTitle={`${record.event?.title || record.service?.title || record.serviceType} — Attendance report`}
                summary={participantExportSummary}
              />
              <Input aria-label="Search attendees" placeholder="Search name, email, phone or ticket" value={search} onChange={e => setSearch(e.target.value)} />
              <div className="grid w-full grid-cols-2 gap-2 lg:grid-cols-4">
                <Select value={participantTypeFilter} onValueChange={value => setParticipantTypeFilter(value as typeof participantTypeFilter)}>
                  <SelectTrigger><SelectValue placeholder="Type" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All people</SelectItem>
                    <SelectItem value="members">Members</SelectItem>
                    <SelectItem value="visitors">Visitors</SelectItem>
                    <SelectItem value="ministry_member_guests">Ministry member guests</SelectItem>
                    <SelectItem value="new_converts">New converts</SelectItem>
                  </SelectContent>
                </Select>
                <Select value={churchFilter} onValueChange={setChurchFilter}>
                  <SelectTrigger><SelectValue placeholder="Church" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All churches</SelectItem>
                    {churchOptions.map(church => (
                      <SelectItem key={church.id} value={church.id}>{church.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={genderFilter} onValueChange={setGenderFilter}>
                  <SelectTrigger><SelectValue placeholder="Gender" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All gender</SelectItem>
                    <SelectItem value="male">Male</SelectItem>
                    <SelectItem value="female">Female</SelectItem>
                    <SelectItem value="other">Other</SelectItem>
                  </SelectContent>
                </Select>
                <Select value={ageFilter} onValueChange={setAgeFilter}>
                  <SelectTrigger><SelectValue placeholder="Age" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All ages</SelectItem>
                    <SelectItem value="0-12">0-12</SelectItem>
                    <SelectItem value="13-17">13-17</SelectItem>
                    <SelectItem value="18-35">18-35</SelectItem>
                    <SelectItem value="36-59">36-59</SelectItem>
                    <SelectItem value="60+">60+</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
        </CardHeader>
        <CardContent className="min-w-0 max-w-full space-y-4 p-4 pt-0 sm:p-0">
          <div className="hidden">
            {participantsLoading ? (
              <div className="rounded-lg border p-6 text-center text-sm text-muted-foreground">Loading participants...</div>
            ) : filteredParticipants.length ? filteredParticipants.map(participant => {
              const meta = getParticipantMeta(participant);
              return (
                <div key={participant.id} className="rounded-lg border p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-medium">{meta.name}</p>
                      <p className="mt-1 text-xs text-muted-foreground break-all">{meta.contact}</p>
                    </div>
                    <Badge variant="outline">{meta.participantType}</Badge>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-muted-foreground">
                    <span>Gender: <strong className="text-foreground">{meta.gender || '-'}</strong></span>
                    <span>Age: <strong className="text-foreground">{meta.ageLabel || '-'}</strong></span>
                    <span>Age group: <strong className="text-foreground">{meta.ageGroupLabel || '-'}</strong></span>
                    <span>New convert: <strong className="text-foreground">{participant.isNewConvert ? 'Yes' : 'No'}</strong></span>
                    <span>Member type: <strong className="text-foreground capitalize">{meta.memberTypeLabel || '-'}</strong></span>
                    <span className="col-span-2">Home church: <strong className="text-foreground">{meta.homeChurch || '-'}</strong></span>
                    <span className="col-span-2">Ticket church: <strong className="text-foreground">{meta.attendanceChurch || '-'}</strong></span>
                    {meta.ticketNumber && <span className="col-span-2">Ticket: <strong className="text-foreground">{meta.ticketNumber} · {meta.ticketCategory}</strong></span>}
                    {meta.ticketAffiliation && <span className="col-span-2">Affiliation: <strong className="text-foreground">{meta.ticketAffiliation}</strong></span>}
                    <span className="col-span-2">Checked in: {new Date(participant.checkedInAt).toLocaleString()}</span>
                  </div>
                </div>
              );
            }) : (
              <div className="rounded-lg border p-6 text-center text-sm text-muted-foreground">No participants match the filters.</div>
            )}
          </div>
          <div className="min-w-0 max-w-full">
            <Table className="min-w-[1400px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Contact</TableHead>
                  <TableHead>Gender</TableHead>
                  <TableHead>Age</TableHead>
                  <TableHead>Age Group</TableHead>
                  <TableHead>{record.eventId ? 'Registration type' : 'Type'}<p className="mt-1 text-xs font-normal">{record.eventId ? 'Affiliation selected on ticket' : 'Attendee affiliation'}</p></TableHead>
                  <TableHead>New Convert</TableHead>
                  <TableHead>Member Type</TableHead>
                  <TableHead>Home Church</TableHead>
                  <TableHead>Ticket Church</TableHead>
                  <TableHead>Ticket</TableHead>
                  {record.eventId && <>
                    <TableHead>Category</TableHead>
                    <TableHead>Matched member<p className="mt-1 text-xs font-normal">User account and branch</p></TableHead>
                    <TableHead>Registered church</TableHead>
                  </>}
                  <TableHead>Check-in method<p className="mt-1 text-xs font-normal">How attendance was recorded</p></TableHead>
                  {!record.eventId && <TableHead className="text-right">Checked In</TableHead>}
                  {eventCertificates.days.map(day => <TableHead key={day} className="whitespace-nowrap">{new Date(day).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' })}</TableHead>)}
                  {!!dailyHeaders.length && <TableHead className="whitespace-nowrap">Days attended</TableHead>}
                  {eventCertificates.showCertificates && <><TableHead className="whitespace-nowrap">Certificate</TableHead><TableHead className="text-right">Actions</TableHead></>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {participantsLoading ? (
                  <TableRow><TableCell colSpan={participantColumnCount} className="py-10 text-center text-muted-foreground">Loading participants...</TableCell></TableRow>
                ) : filteredParticipants.length ? filteredParticipants.map(participant => {
                  const meta = getParticipantMeta(participant);
                  return (
                    <TableRow key={participant.id}>
                      <TableCell className="font-medium">{meta.name}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">{meta.contact}</TableCell>
                      <TableCell className="text-sm capitalize text-muted-foreground">{meta.gender || '-'}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">{meta.ageLabel || '-'}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">{meta.ageGroupLabel || '-'}</TableCell>
                      <TableCell>
                        <Badge variant="outline">{meta.participantType}</Badge>
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">{participant.isNewConvert ? 'Yes' : '-'}</TableCell>
                      <TableCell className="text-sm capitalize text-muted-foreground">{meta.memberTypeLabel || '-'}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">{meta.homeChurch || '-'}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">{meta.attendanceChurch || '-'}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {meta.ticketNumber ? <div className="w-36">
                          <p className="truncate font-mono text-xs" title={meta.ticketNumber}>{meta.ticketNumber}</p>
                        </div> : '—'}
                      </TableCell>
                      {record.eventId && <>
                        <TableCell className="whitespace-nowrap">{meta.ticketCategory || '—'}</TableCell>
                        <TableCell className="min-w-48"><p className="font-medium">{meta.matchedName || 'No match'}</p>{meta.matchedName && <p className="mt-1 text-xs text-muted-foreground">{meta.matchedBranch || 'Branch unavailable'}</p>}</TableCell>
                        <TableCell className="min-w-40 text-sm text-muted-foreground">{meta.registeredChurch || '—'}</TableCell>
                      </>}
                      <TableCell className="whitespace-nowrap text-sm text-muted-foreground">{attendanceMethodLabel(participant.checkInMethod)}</TableCell>
                      {!record.eventId && <TableCell className="text-right text-sm text-muted-foreground">
                        {new Date(participant.checkedInAt).toLocaleString()}
                      </TableCell>}
                      {eventCertificates.days.map(day => <TableCell key={day}>{eventCertificates.dailyAttendance(attendeeCertificateTarget(participant), day)}</TableCell>)}
                      {!!dailyHeaders.length && <TableCell className="whitespace-nowrap">{eventCertificates.daysAttended(attendeeCertificateTarget(participant))}/{eventCertificates.days.length}</TableCell>}
                      {eventCertificates.showCertificates && <>
                        <TableCell className="whitespace-nowrap">{eventCertificates.certificateStatus(attendeeCertificateTarget(participant))}</TableCell>
                        <TableCell className="text-right"><DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label={`Actions for ${meta.name}`}><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger><DropdownMenuContent align="end">{eventCertificates.certificateAction(attendeeCertificateTarget(participant))}</DropdownMenuContent></DropdownMenu></TableCell>
                      </>}
                    </TableRow>
                  );
                }) : (
                  <TableRow><TableCell colSpan={participantColumnCount} className="py-10 text-center text-muted-foreground">No participants match the filters.</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {staffScannerOpen && <StaffScannerLinkDialog record={record} onClose={() => setStaffScannerOpen(false)} />}
      {qrOpen && (
        <AttendanceQrDialog
          record={record}
          subdomain={user?.subdomain}
          canUpdate={canUpdate}
          onClose={() => setQrOpen(false)}
        />
      )}

      {canUpdate && (
        <AddAttendeesDialog
          record={record}
          open={addOpen}
          onClose={() => setAddOpen(false)}
        />
      )}
    </div>
  );
}
