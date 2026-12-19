import apiClient from '@/lib/api-client';

export interface AttendanceVisitor {
  id?: string;
  name: string;
  phone?: string;
  email?: string;
  residentialArea?: string;
  gender?: string;
  ageBracket?: string;
  howHeard?: string;
  notes?: string;
  isNewConvert?: boolean;
  invitedByUserId?: string;
  invitedByUser?: { id: string; firstName: string; lastName: string; email?: string | null; phone?: string | null } | null;
}

export interface AttendanceRecord {
  id: string;
  source?: 'ticket_roster';
  churchId: string;
  date: string;
  totalAttendees: number;
  maleCount?: number;
  femaleCount?: number;
  children?: number;
  youth?: number;
  youngAdults?: number;
  adults?: number;
  seniors?: number;
  newVisitors?: number;
  newConverts?: number;
  checkedInParticipants?: number;
  trueVisitors?: number;
  ministryMemberGuests?: number;
  firstTimeVisitors?: number;
  serviceType: string;
  notes?: string;
  eventId?: string;
  event?: { id: string; title: string; requiresTicket: boolean } | null;
  serviceId?: string | null;
  service?: { id: string; title: string; type?: string | null; startsAt: string } | null;
  createdAt?: string;
  digitalCheckInEnabled?: boolean;
  qrToken?: string | null;
  qrStatus?: 'draft' | 'active' | 'closed';
  qrActiveFrom?: string | null;
  qrActiveUntil?: string | null;
  qrRegeneratedAt?: string | null;
  sharedAccessLink?: { id: string; token: string; type: string; validFrom: string; expiresAt: string; usageLimit: number | null; isActive: boolean } | null;
  scannerAccessLink?: AttendanceRecord['sharedAccessLink'];
  church?: { id: string; name: string };
  _count?: { visitors: number; participants?: number };
}

export interface AttendanceParticipant {
  id: string;
  attendanceId: string;
  alreadyCheckedIn?: boolean;
  eventDay?: { day: string; status: 'pending' | 'recorded' | 'already_present' | 'marked_absent' };
  userId?: string | null;
  guestName?: string | null;
  guestEmail?: string | null;
  guestPhone?: string | null;
  guestGender?: string | null;
  guestAgeBracket?: string | null;
  guestResidentialArea?: string | null;
  guestHowHeard?: string | null;
  guestNotes?: string | null;
  guestFirstTime?: boolean;
  invitedBy?: string | null;
  invitedByUserId?: string | null;
  invitedByUser?: { id: string; firstName: string; lastName: string; email?: string | null; phone?: string | null } | null;
  isNewConvert?: boolean;
  sourceChurch?: { id: string; name: string } | null;
  eventTicket?: {
    id: string;
    ticketNumber: string;
    categoryName?: string | null;
    attendeeAffiliation?: string | null;
    attendeeChurchName?: string | null;
    status?: string;
    attended?: boolean;
    attendedAt?: string | null;
    church?: { id: string; name: string } | null;
  } | null;
  checkInMethod: string;
  status: string;
  checkedInAt: string;
  user?: {
    id: string;
    firstName: string;
    lastName: string;
    email?: string | null;
    phone?: string | null;
    memberType?: string | null;
    gender?: string | null;
    dateOfBirth?: string | null;
    church?: { id: string; name: string } | null;
  } | null;
  ministryMember?: {
    id: string;
    firstName: string;
    lastName: string;
    email?: string | null;
    phone?: string | null;
    memberType?: string | null;
    church?: { id: string; name: string } | null;
  } | null;
}

export interface AttendanceMemberSearchResult {
  id: string;
  firstName: string;
  lastName: string;
  email?: string | null;
  phone?: string | null;
  memberType?: string | null;
  gender?: string | null;
  dateOfBirth?: string | null;
  alreadyCheckedIn?: boolean;
  markedAbsentToday?: boolean;
}

export interface QrCheckInSession {
  id: string;
  date: string;
  serviceType: string;
  church: {
    id: string;
    name: string;
    ministryAdmin?: {
      subdomain?: string | null;
      churchProfile?: { logoUrl?: string | null; primaryColor?: string | null; tagline?: string | null } | null;
    } | null;
  };
  event?: { id: string; title: string; date: string; time?: string | null; location?: string | null } | null;
  qrStatus: 'draft' | 'active' | 'closed';
  qrActiveFrom?: string | null;
  qrActiveUntil?: string | null;
  isOpen: boolean;
  participantCount: number;
}

export interface CreateAttendanceDto {
  date: string;
  totalAttendees: number;
  newVisitors?: number;
  serviceType?: string;
  notes?: string;
  eventId?: string;
  serviceId?: string;
  churchId?: string;
  visitors?: AttendanceVisitor[];
}

type AttendanceListFilters = { serviceType?: string; churchId?: string; startDate?: string; endDate?: string };
type AttendanceListPage = { data: AttendanceRecord[]; ticketHistory?: AttendanceRecord[]; pagination: { page: number; limit: number; total: number; totalPages: number } };

async function getAttendanceHistory(params: AttendanceListFilters & { kind: 'service' | 'event'; eventId?: string }, signal?: AbortSignal) {
  const records: AttendanceRecord[] = [];
  let ticketHistory: AttendanceRecord[] = [];
  let page = 1;
  let totalPages = 1;
  do {
    const { data } = await apiClient.get<AttendanceListPage>('/attendance', {
      params: { ...params, page, limit: 200, includeTicketHistory: params.kind === 'event' && page === 1 ? true : undefined },
      signal,
    });
    records.push(...data.data);
    if (page === 1) ticketHistory = data.ticketHistory ?? [];
    totalPages = data.pagination?.totalPages ?? 1;
    page += 1;
  } while (page <= totalPages);
  if (!ticketHistory.length) return records;
  const savedEventIds = new Set(records.map(record => record.eventId));
  return [...records, ...ticketHistory.filter(record => !savedEventIds.has(record.eventId))]
    .sort((left, right) => right.date.localeCompare(left.date) || right.id.localeCompare(left.id));
}

export const attendanceService = {
  getHistory: getAttendanceHistory,
  getAll: async (params?: AttendanceListFilters & { limit?: number; page?: number; export?: boolean }): Promise<AttendanceRecord[] | AttendanceListPage> => {
    const { data } = await apiClient.get('/attendance', { params });
    // export=true now returns pagination wrapper; non-export returns data directly
    if (params?.export) return data;
    return data.data;
  },
  create: async (dto: CreateAttendanceDto & { ticketRosterOnly?: true; startOnly?: true }): Promise<AttendanceRecord> => {
    const { data } = await apiClient.post('/attendance', dto);
    return data.data;
  },
  startQr: async (dto: { churchId?: string; date: string; serviceType: string; eventId?: string; serviceId?: string; notes?: string; qrActiveFrom?: string | null; qrActiveUntil?: string | null }): Promise<AttendanceRecord> => {
    const { data } = await apiClient.post('/attendance/start-qr', dto);
    return data.data;
  },
  getById: async (id: string): Promise<AttendanceRecord> => {
    const { data } = await apiClient.get(`/attendance/${id}`);
    return data.data;
  },
  update: async (id: string, dto: CreateAttendanceDto): Promise<AttendanceRecord> => {
    const { data } = await apiClient.put(`/attendance/${id}`, dto);
    return data.data;
  },
  delete: async (id: string): Promise<void> => {
    await apiClient.delete(`/attendance/${id}`);
  },
  getVisitors: async (id: string, params?: { page?: number; limit?: number }): Promise<{ data: AttendanceVisitor[]; total: number; hasMore: boolean }> => {
    const { data } = await apiClient.get(`/attendance/${id}/visitors`, { params });
    return { data: data.data, total: data.total ?? data.data.length, hasMore: data.hasMore ?? false };
  },
  addVisitor: async (id: string, visitor: AttendanceVisitor): Promise<AttendanceVisitor> => {
    const { data } = await apiClient.post(`/attendance/${id}/visitors`, visitor);
    return data.data;
  },
  deleteVisitor: async (id: string, visitorId: string): Promise<void> => {
    await apiClient.delete(`/attendance/${id}/visitors/${visitorId}`);
  },
  getParticipants: async (id: string, params?: { page?: number; limit?: number; q?: string; participantType?: 'all' | 'visitors' | 'ministry_member_guests' | 'new_converts' }): Promise<{ data: AttendanceParticipant[]; pagination: { page: number; limit: number; total: number; totalPages: number } }> => {
    const { data } = await apiClient.get(`/attendance/${id}/participants`, { params });
    return { data: data.data, pagination: data.pagination };
  },
  updateQrSettings: async (id: string, dto: { digitalCheckInEnabled?: boolean; qrStatus?: 'draft' | 'active' | 'closed'; qrActiveFrom?: string | null; qrActiveUntil?: string | null }): Promise<AttendanceRecord> => {
    const { data } = await apiClient.put(`/attendance/${id}/qr`, dto);
    return data.data;
  },
  activateQr: async (id: string): Promise<AttendanceRecord> => {
    const { data } = await apiClient.post(`/attendance/${id}/qr/activate`);
    return data.data;
  },
  closeQr: async (id: string): Promise<AttendanceRecord> => {
    const { data } = await apiClient.post(`/attendance/${id}/qr/close`);
    return data.data;
  },
  regenerateQr: async (id: string): Promise<AttendanceRecord> => {
    const { data } = await apiClient.post(`/attendance/${id}/qr/regenerate`);
    return data.data;
  },
  scanMemberQr: async (id: string, token: string, preview = false): Promise<AttendanceParticipant> => {
    const { data } = await apiClient.post(`/attendance/${id}/scan-member`, { token, preview });
    return { ...data.data, alreadyCheckedIn: data.alreadyCheckedIn === true, eventDay: data.eventDay };
  },
  scanTicket: async (id: string, ticket: string, preview = false, manual = false): Promise<AttendanceParticipant> => {
    const { data } = await apiClient.post(`/attendance/${id}/scan-ticket`, { ticket, preview, manual });
    return { ...data.data, alreadyCheckedIn: data.alreadyCheckedIn === true, eventDay: data.eventDay };
  },
  scanVisitor: async (id: string, dto: { guestName: string; guestEmail?: string; guestPhone?: string; guestGender?: string; guestAgeBracket?: string; guestResidentialArea?: string; guestHowHeard?: string; guestNotes?: string; guestFirstTime?: boolean; invitedBy?: string; invitedByUserId?: string; isNewConvert?: boolean }): Promise<AttendanceParticipant> => {
    const { data } = await apiClient.post(`/attendance/${id}/scan-visitor`, dto);
    return data.data;
  },
  searchMembers: async (id: string, params: { q: string; page?: number; limit?: number; scanner?: boolean }): Promise<{ data: AttendanceMemberSearchResult[]; pagination: { page: number; limit: number; total: number; totalPages: number } }> => {
    const { data } = await apiClient.get(`/attendance/${id}/member-search`, { params });
    return { data: data.data, pagination: data.pagination };
  },
  addManualMembers: async (id: string, userIds: string[], day?: string): Promise<{ data: AttendanceParticipant[]; created: number; marked?: number; skipped: number }> => {
    const { data } = await apiClient.post(`/attendance/${id}/manual-members`, { userIds, day });
    return { data: data.data, created: data.created ?? data.data.length, skipped: data.skipped ?? 0 };
  },
  addManualVisitor: async (id: string, dto: { day?: string; guestName: string; guestEmail?: string; guestPhone?: string; guestGender?: string; guestAgeBracket?: string; guestResidentialArea?: string; guestHowHeard?: string; guestNotes?: string; guestFirstTime?: boolean; invitedBy?: string; invitedByUserId?: string; isNewConvert?: boolean }): Promise<AttendanceParticipant> => {
    const { data } = await apiClient.post(`/attendance/${id}/manual-visitor`, dto);
    return data.data;
  },
  getQrCheckInSession: async (token: string): Promise<QrCheckInSession> => {
    const { data } = await apiClient.get(`/attendance/check-in/${token}`);
    return data.data;
  },
  checkInMemberByQr: async (token: string): Promise<AttendanceParticipant> => {
    const { data } = await apiClient.post(`/attendance/check-in/${token}/member`);
    return data.data;
  },
  checkInGuestByQr: async (token: string, dto: { guestName: string; guestEmail?: string; guestPhone?: string; guestGender?: string; guestAgeBracket?: string; guestResidentialArea?: string; guestHowHeard?: string; guestNotes?: string; guestFirstTime?: boolean; invitedBy?: string; invitedByUserId?: string; isNewConvert?: boolean }): Promise<AttendanceParticipant> => {
    const { data } = await apiClient.post(`/attendance/check-in/${token}/guest`, dto);
    return data.data;
  },
  getServiceVisitors: async (params?: { churchId?: string; serviceType?: string; startDate?: string; endDate?: string; page?: number; limit?: number; export?: boolean; groupByVisitor?: boolean }): Promise<any[] | { data: any[]; pagination: { page: number; limit: number; total: number; totalPages: number } }> => {
    const { data } = await apiClient.get('/attendance/visitors', { params });
    if (params?.export) return data;
    return data.data;
  },
};
