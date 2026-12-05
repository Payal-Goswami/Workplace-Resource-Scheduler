const INDIA_TIME_ZONE = 'Asia/Kolkata';

export function formatResourceLocation(resource) {
  const { block, floor, room_number: roomNumber } = resource;
  if (block == null || floor == null || !roomNumber) return 'Location unavailable';
  return `Block ${block} · Floor ${floor} · Room ${roomNumber}`;
}

export function formatIndiaDateParts(value) {
  const parts = new Intl.DateTimeFormat('en-IN', {
    timeZone: INDIA_TIME_ZONE,
    month: 'short',
    day: 'numeric',
  }).formatToParts(new Date(value));

  return {
    month: parts.find((part) => part.type === 'month')?.value || '',
    day: parts.find((part) => part.type === 'day')?.value || '',
  };
}

export function formatIndiaDateTime(value) {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: INDIA_TIME_ZONE,
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

export function formatIndiaTime(value) {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: INDIA_TIME_ZONE,
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value));
}

export function getBookingStatus(booking, now = Date.now()) {
  if (booking.status === 'CANCELLED') return 'CANCELLED';

  const startTime = new Date(booking.start_time).getTime();
  const endTime = new Date(booking.end_time).getTime();
  if (startTime <= now && endTime > now) return 'IN_PROGRESS';
  if (endTime <= now) return 'PAST';
  return 'UPCOMING';
}

export function formatBookingStatus(booking, now = Date.now()) {
  const status = getBookingStatus(booking, now);
  if (status === 'CANCELLED') {
    return formatCancelReason(booking.effective_cancel_reason || booking.cancel_reason);
  }
  if (status === 'IN_PROGRESS') return 'In progress';
  if (status === 'PAST') return 'Past';
  return 'Upcoming';
}

export function formatCancelReason(reason) {
  const labels = {
    RESOURCE_DISABLED: 'Cancelled by admin: room disabled',
    ADMIN_CANCELLED: 'Cancelled by admin',
    TEAM_DELETED: 'Cancelled: team deleted',
    USER_CANCELLED: 'Cancelled by user',
    USER_DEACTIVATED: 'Cancelled by admin: user deactivated',
  };
  return labels[reason] || 'Cancelled';
}

export function getTodayInIndia() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: INDIA_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function getIndiaDate(value) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: INDIA_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(value));
  const values = Object.fromEntries(parts.map(({ type, value: partValue }) => [type, partValue]));
  return `${values.year}-${values.month}-${values.day}`;
}
