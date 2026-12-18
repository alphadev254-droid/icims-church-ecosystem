import type { TicketCategory } from '@/lib/ticket-categories';

export interface ServiceTime {
  name: string;
  day: string;
  time: string;
  location?: string;
}

export interface Profile {
  logoUrl?: string;
  bannerUrl?: string;
  primaryColor?: string;
  tagline?: string;
  aboutText?: string;
  pastorName?: string;
  pastorPhoto?: string;
  pastorBio?: string;
  visionText?: string;
  missionText?: string;
  serviceTimes?: string; // JSON
  phone?: string;
  email?: string;
  address?: string;
  facebookUrl?: string;
  youtubeUrl?: string;
  whatsappNumber?: string;
}

export interface PublicEvent {
  id: string;
  title: string;
  description: string;
  date: string;
  endDate: string;
  time: string;
  location: string;
  imageUrl?: string;
  isFree: boolean;
  ticketPrice?: number;
  currency?: string;
  requiresTicket: boolean;
  allowPublicTicketing?: boolean;
  status?: 'upcoming' | 'ongoing' | 'completed' | 'cancelled';
  ended?: boolean;
  bookingOpen?: boolean;
  ticketCategories?: TicketCategory[];
  church: { id?: string; name: string };
  scopeType?: 'one_church' | 'selected_churches' | 'all_churches';
  availableChurches?: Array<{ id: string; name: string }>;
}

export interface PublicCampaign {
  id: string;
  churchId?: string;
  scopeType?: 'one_church' | 'selected_churches' | 'all_churches';
  availableChurches?: Array<{ id: string; name: string }>;
  name: string;
  description?: string;
  category: string;
  targetAmount?: number;
  currency: string;
  imageUrl?: string;
  church: { id?: string; name: string };
}

export interface PublicSermon {
  id: string;
  title: string;
  speaker?: string | null;
  youtubeUrl: string;
  series?: string | null;
  duration?: string | null;
  sermonDate?: string | null;
  description?: string | null;
}

export interface PublicMinistry {
  id: string;
  name: string;
  description: string;
  imageUrl?: string | null;
  icon?: string | null;
}

export interface PageData {
  profile: Profile;
  ministryName: string;
  events: PublicEvent[];
  publicEvent?: PublicEvent | null;
  campaigns: PublicCampaign[];
  churches: PublicChurch[];
  sermons: PublicSermon[];
  ministries: PublicMinistry[];
}

export interface PublicChurch {
  id: string;
  name: string;
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}

export interface NavLink {
  label: string;
  href: string;
  show: boolean;
}
