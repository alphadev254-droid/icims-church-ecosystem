import apiClient from '@/lib/api-client';

export type CertificateField = { x: number; y: number; size: number; width?: number; align: 'left' | 'center' | 'right' };
export type CertificateSettings = {
  enabled: boolean;
  eligibility: 'any' | 'all' | 'minimum';
  minimumDays: number | null;
  nameField: CertificateField | null;
  daysField: CertificateField | null;
};
export type CertificateConfig = CertificateSettings & { template: string | null; eventDays: string[]; finalizedAt: string | null };
export type AttendanceDays = {
  days: string[];
  today: string;
  finalizedAt?: string | null;
  certificateIssueAt?: string | null;
  certificateEligibility?: { requiredDays: number | null } | null;
  checkIns: { attendeeKey: string; day: string; checkedInAt?: string | null }[];
};

export function attendanceDayStatus(data: AttendanceDays | undefined, key: string, day: string) {
  if (!data) return 'Unavailable';
  if (!data.days.includes(day)) return '';
  if (day > data.today) return 'Upcoming';
  return data.checkIns.some(item => item.attendeeKey === key && item.day === day) ? 'Present' : 'Absent';
}

export function attendanceDayTime(data: AttendanceDays | undefined, key: string, day: string) {
  const timestamp = data?.checkIns.find(item => item.attendeeKey === key && item.day === day)?.checkedInAt;
  return timestamp ? new Date(timestamp).toLocaleString() : '';
}
type IssuedCertificate = { id: string; attendeeKey: string };

export const eventCertificates = {
  async getConfig(eventId: string): Promise<CertificateConfig> {
    return (await apiClient.get(`/events/${eventId}/certificate-config`)).data.data;
  },
  async saveConfig(eventId: string, settings: CertificateSettings, template: File | null, removeTemplate = false) {
    const form = new FormData();
    form.set('settings', JSON.stringify({ ...settings, ...(removeTemplate ? { removeTemplate: true } : {}) }));
    if (template) form.set('template', template);
    await apiClient.put(`/events/${eventId}/certificate-config`, form, { headers: { 'Content-Type': 'multipart/form-data' } });
  },
  async getDays(eventId: string): Promise<AttendanceDays> {
    return (await apiClient.get(`/events/${eventId}/attendance-days`)).data.data;
  },
  async saveDay(eventId: string, target: { participantId?: string; ticketId?: string }, day: string, present: boolean) {
    await apiClient.put(`/events/${eventId}/attendance-days`, { ...target, day, present });
  },
  async listIssued(eventId: string): Promise<IssuedCertificate[]> {
    return (await apiClient.get(`/events/${eventId}/certificates`)).data.data;
  },
  async getOwn(eventId: string): Promise<{ id: string } | null> {
    return (await apiClient.get(`/events/${eventId}/my-certificate`)).data.data;
  },
};

export async function downloadCertificate(path: string) {
  const response = await apiClient.get<Blob>(path, { responseType: 'blob' });
  downloadPdf(response.data, 'participation-certificate.pdf');
}

export function downloadCertificateTemplate(template: string) {
  const bytes = Uint8Array.from(atob(template), char => char.charCodeAt(0));
  downloadPdf(new Blob([bytes], { type: 'application/pdf' }), 'certificate-template.pdf');
}

function downloadPdf(pdf: Blob, filename: string) {
  const url = URL.createObjectURL(pdf);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
