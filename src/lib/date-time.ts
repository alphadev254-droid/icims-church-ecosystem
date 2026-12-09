const pad2 = (value: number) => String(value).padStart(2, '0');

function parseDate(value?: string | Date | null) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function toDateInputValue(value?: string | Date | null) {
  const date = parseDate(value);
  if (!date) return '';
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function toDateTimeLocalInputValue(value?: string | Date | null) {
  const date = parseDate(value);
  if (!date) return '';
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function dateTimeLocalToIso(value?: string | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

const eventDateFormatter = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  timeZone: 'UTC',
});

export function formatEventDateRange(startDate: string, endDate?: string | null) {
  const start = parseDate(startDate);
  if (!start) return '';
  const end = parseDate(endDate);
  const startLabel = eventDateFormatter.format(start);
  const endLabel = end && end >= start ? eventDateFormatter.format(end) : startLabel;
  return endLabel === startLabel ? startLabel : `${startLabel} – ${endLabel}`;
}
