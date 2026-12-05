export function formatTicketAffiliation(ticket: {
  attendeeAffiliation?: string | null;
  attendeeChurchName?: string | null;
}): string {
  switch (ticket.attendeeAffiliation) {
    case 'listed_member': return `Listed church member (self-reported) · ${ticket.attendeeChurchName ?? 'Unknown church'}`;
    case 'ministry_member': return `Other ministry member (self-reported) · ${ticket.attendeeChurchName ?? 'Unknown church'}`;
    case 'guest': return `Guest · ${ticket.attendeeChurchName ?? 'No church affiliation'}`;
    default: return '';
  }
}
