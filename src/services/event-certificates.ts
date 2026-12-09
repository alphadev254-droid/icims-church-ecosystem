import apiClient from '@/lib/api-client';

export type CertificateField = { x: number; y: number; size: number; width?: number; align: 'left' | 'center' | 'right' };
export type CertificateSettings = {
  enabled: boolean;
  eligibility: 'any' | 'all';
  nameField: CertificateField | null;
  daysField: CertificateField | null;
};
export type CertificateConfig = CertificateSettings & { template: string | null; eventDays: string[]; finalizedAt: string | null };
type AttendanceDays = { days: string[]; today: string; finalizedAt?: string | null; checkIns: { attendeeKey: string; day: string }[] };
type IssuedCertificate = { id: string; attendeeKey: string };

export const eventCertificates = {
  async getConfig(eventId: string): Promise<CertificateConfig> {
    return (await apiClient.get(`/events/${eventId}/certificate-config`)).data.data;
  },
  async saveConfig(eventId: string, settings: CertificateSettings, template: File | null) {
    const form = new FormData();
    form.set('settings', JSON.stringify(settings));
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
  const url = URL.createObjectURL(response.data);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'participation-certificate.pdf';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
