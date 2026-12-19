export function attendanceMethodLabel(method: string) {
  if (method.startsWith('ticket_scan')) return 'Ticket QR scan';
  if (method.includes('manual') || method === 'admin_visitor' || method === 'visitor_detail' || method === 'legacy_visitor' || method === 'shared_scanner_search') return 'Manual check-in';
  if (method.includes('member') || method.includes('qr') || method.includes('scan')) return 'QR check-in';
  return method.replace(/_/g, ' ');
}
