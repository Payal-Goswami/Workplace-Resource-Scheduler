import { pool } from '../../../db/pool.js';
import { istToUtc } from '../../utils/time.js';
import { escapeLikeWildcards } from '../../utils/escapeLikeWildcards.js';
import { generateDaySlots, overlaps } from './slots.js';

export async function listResources({
  q,
  type,
  date,
  startTime,
  endTime,
  limit = 12,
  offset = 0,
}) {
  const parsedLimit = Number(limit);
  const parsedOffset = Number(offset);
  const safeLimit = Math.min(Math.max(Number.isInteger(parsedLimit) ? parsedLimit : 12, 1), 50);
  const safeOffset = Math.max(Number.isInteger(parsedOffset) ? parsedOffset : 0, 0);
  const normalizedType = type ? type.toUpperCase() : null;
  const filterStart = date && startTime && endTime
    ? istToUtc(date, startTime).toISOString()
    : null;
  const filterEnd = date && startTime && endTime
    ? istToUtc(date, endTime).toISOString()
    : null;

  const { rows } = await pool.query(
    `
      SELECT id, name, type, capacity, description, image_path, block, floor, room_number,
             admin_booking_only
      FROM resources
      WHERE is_active = true
        AND ($1::text IS NULL
          OR name ILIKE '%' || $1 || '%' ESCAPE '!'
          OR description ILIKE '%' || $1 || '%' ESCAPE '!')
        AND ($2::text IS NULL OR type::text = $2)
        AND (
          $3::timestamptz IS NULL
          OR NOT EXISTS (
            SELECT 1
            FROM bookings b
            WHERE b.resource_id = resources.id
              AND b.status = 'CONFIRMED'
              AND b.start_time < $4
              AND b.end_time > $3
          )
        )
      ORDER BY name
      LIMIT $5 OFFSET $6
    `,
    [q ? escapeLikeWildcards(q) : null, normalizedType, filterStart, filterEnd, safeLimit + 1, safeOffset]
  );

  const items = rows.slice(0, safeLimit);
  return {
    items,
    count: items.length,
    hasMore: rows.length > safeLimit,
    limit: safeLimit,
    offset: safeOffset,
  };
}

export async function getResourceById(resourceId) {
  const { rows } = await pool.query(
    `SELECT id, name, type, capacity, description, image_path, block, floor, room_number,
            is_active, admin_booking_only
     FROM resources
     WHERE id = $1`,
    [resourceId]
  );

  return rows[0] || null;
}

export async function getResourceAvailability(resourceId, dateStr, currentUserId) {
  const resource = await getResourceById(resourceId);

  if (!resource) {
    return { available: false, date: dateStr, slots: [] };
  }

  if (!resource.is_active) {
    return {
      available: false,
      date: dateStr,
      slots: [],
      resourceId: resource.id,
      name: resource.name,
      type: resource.type,
      capacity: resource.capacity,
      image_path: resource.image_path,
      block: resource.block,
      floor: resource.floor,
      room_number: resource.room_number,
      admin_booking_only: resource.admin_booking_only,
    };
  }

  const startOfDayUtc = istToUtc(dateStr, '00:00');
  const endOfDayUtc = new Date(startOfDayUtc.getTime() + 24 * 60 * 60 * 1000);

  const { rows: bookings } = await pool.query(
    `
      SELECT id, created_by, team_id, start_time, end_time, status, booking_type
      FROM bookings
      WHERE resource_id = $1
        AND status = 'CONFIRMED'
        AND start_time < $2
        AND end_time > $3
    `,
    [resourceId, endOfDayUtc.toISOString(), startOfDayUtc.toISOString()]
  );

  const now = new Date();
  const slots = generateDaySlots(dateStr).map((slot) => {
    const slotStartUtc = new Date(slot.start);
    const slotEndUtc = new Date(slot.end);

    const booking = bookings.find((entry) => overlaps(entry.start_time, entry.end_time, slot.start, slot.end));

    let status = 'FREE';
    if (slotStartUtc <= now) {
      status = 'PAST';
    } else if (booking) {
      status = booking.created_by === currentUserId ? 'OWN' : 'BOOKED';
    }

    return {
      start: slot.start,
      end: slot.end,
      label: slot.label,
      status,
    };
  });

  return {
    available: true,
    date: dateStr,
    resourceId: resource.id,
    name: resource.name,
    type: resource.type,
    capacity: resource.capacity,
    image_path: resource.image_path,
    block: resource.block,
    floor: resource.floor,
    room_number: resource.room_number,
    admin_booking_only: resource.admin_booking_only,
    slots,
  };
}
