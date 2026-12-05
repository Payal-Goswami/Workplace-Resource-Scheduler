import { createHash } from 'node:crypto';
import { pool } from '../../../db/pool.js';
import { ApiError } from '../../utils/apiError.js';
import {
  WORKING_HOURS_END_MINUTES,
  WORKING_HOURS_START_MINUTES,
} from '../../config/workingHours.js';

export function validateSlotTime(startTime, endTime) {
  const start = new Date(startTime);
  const end = new Date(endTime);

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    throw new ApiError(400, 'Invalid booking time');
  }

  if (start <= new Date()) {
    throw new ApiError(400, 'Booking must be in the future');
  }

  if (start >= end) {
    throw new ApiError(400, 'Start time must be before end time');
  }

  const durationMinutes = (end.getTime() - start.getTime()) / 60000;
  if (durationMinutes < 30 || durationMinutes > 240) {
    throw new ApiError(400, 'Duration must be between 30 minutes and 4 hours');
  }

  const latestStart = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
  if (start > latestStart) {
    throw new ApiError(400, 'Booking cannot be more than 14 days ahead');
  }

  for (const time of [start, end]) {
    if (
      time.getUTCSeconds() !== 0 ||
      time.getUTCMilliseconds() !== 0 ||
      ![0, 30].includes(time.getUTCMinutes())
    ) {
      throw new ApiError(400, 'Start and end times must use 30-minute boundaries');
    }
  }

  const istTime = (time) => {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(time);
    const hour = Number(parts.find((part) => part.type === 'hour')?.value);
    const minute = Number(parts.find((part) => part.type === 'minute')?.value);
    return hour * 60 + minute;
  };

  const istStart = istTime(start);
  const istEnd = istTime(end);

  if (
    istStart < WORKING_HOURS_START_MINUTES ||
    istStart >= WORKING_HOURS_END_MINUTES ||
    istEnd > WORKING_HOURS_END_MINUTES
  ) {
    throw new ApiError(400, 'Booking must be within 9:00 AM to 6:00 PM IST');
  }
}

async function validateTeamBooking(client, user, bookingType, teamId) {
  if (bookingType === 'PERSONAL') {
    if (teamId) {
      throw new ApiError(400, 'Personal bookings cannot have a team');
    }
    return;
  }

  if (bookingType === 'GROUP_EVENT') {
    if (teamId) {
      throw new ApiError(400, 'Group Event bookings cannot have a team');
    }
    if (user.role !== 'FACILITY_ADMIN') {
      const { rows } = await client.query(
        `SELECT id FROM teams
         WHERE lead_user_id = $1
           AND deleted_at IS NULL
           AND EXISTS (
             SELECT 1 FROM team_memberships tm
             WHERE tm.team_id = teams.id
               AND tm.user_id = $1
               AND tm.removed_at IS NULL
           )
         LIMIT 1`,
        [user.id]
      );
      if (!rows[0]) {
        throw new ApiError(403, 'Only team leads or admins can create a Group Event');
      }
    }
    return;
  }

  if (bookingType === 'TEAM') {
    if (!teamId) {
      throw new ApiError(400, 'Team booking requires a team');
    }

    const teamResult = await client.query(
      'SELECT id, lead_user_id FROM teams WHERE id = $1 AND deleted_at IS NULL FOR SHARE',
      [teamId]
    );
    const team = teamResult.rows[0];
    if (!team) {
      throw new ApiError(404, 'Team not found');
    }

    if (user.role !== 'FACILITY_ADMIN') {
      if (team.lead_user_id !== user.id) {
        throw new ApiError(403, 'Only the team lead or admin can create this booking');
      }

      const membershipResult = await client.query(
        `SELECT id
         FROM team_memberships
         WHERE team_id = $1
           AND user_id = $2
           AND removed_at IS NULL
         LIMIT 1`,
        [teamId, user.id]
      );
      if (!membershipResult.rows[0]) {
        throw new ApiError(403, 'Only active team leads can create this booking');
      }
    }
  }
}

function getBookingRequestHash(input) {
  const normalizedRequest = {
    resourceId: input.resourceId ?? input.resource_id,
    startTime: new Date(input.startTime ?? input.start_time).toISOString(),
    endTime: new Date(input.endTime ?? input.end_time).toISOString(),
    attendees: input.attendees,
    bookingType: input.bookingType ?? input.booking_type,
    teamId: input.teamId ?? input.team_id ?? null,
  };
  return createHash('sha256').update(JSON.stringify(normalizedRequest)).digest('hex');
}

async function replayIdempotentBooking(client, booking, requestHash) {
  const storedHash = booking.idempotency_request_hash || getBookingRequestHash(booking);
  if (storedHash !== requestHash) {
    throw new ApiError(422, 'Idempotency key was already used with a different request');
  }

  if (!booking.idempotency_request_hash) {
    await client.query(
      'UPDATE bookings SET idempotency_request_hash = $1 WHERE id = $2',
      [storedHash, booking.id]
    );
  }

  return booking;
}

export async function insertBooking(user, input) {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const activeUserResult = await client.query(
      'SELECT id FROM users WHERE id = $1 AND is_active = true FOR SHARE',
      [user.id]
    );
    if (!activeUserResult.rows[0]) {
      throw new ApiError(403, 'Account inactive');
    }

    const requestHash = input.idempotencyKey ? getBookingRequestHash(input) : null;
    if (input.idempotencyKey) {
      const existingResult = await client.query(
        `SELECT *
         FROM bookings
         WHERE created_by = $1 AND idempotency_key = $2
         FOR UPDATE`,
        [user.id, input.idempotencyKey]
      );
      if (existingResult.rows[0]) {
        const replay = await replayIdempotentBooking(
          client,
          existingResult.rows[0],
          requestHash
        );
        await client.query('COMMIT');
        return replay;
      }
    }

    validateSlotTime(input.startTime, input.endTime);

    const resourceResult = await client.query(
      'SELECT id, capacity, is_active FROM resources WHERE id = $1 FOR SHARE',
      [input.resourceId]
    );
    const resource = resourceResult.rows[0];

    if (!resource || !resource.is_active) {
      throw new ApiError(404, 'Resource not available');
    }

    if (input.attendees > resource.capacity) {
      throw new ApiError(400, 'Attendees exceed capacity');
    }

    await validateTeamBooking(client, user, input.bookingType, input.teamId);

    let booking;
    const insertResult = await client.query(
      `INSERT INTO bookings
        (resource_id, created_by, booking_type, team_id, start_time, end_time, attendees,
         idempotency_key, idempotency_request_hash)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (created_by, idempotency_key)
         WHERE idempotency_key IS NOT NULL
       DO NOTHING
       RETURNING *`,
      [
        resource.id,
        user.id,
        input.bookingType,
        input.teamId ?? null,
        input.startTime,
        input.endTime,
        input.attendees,
        input.idempotencyKey ?? null,
        requestHash,
      ]
    );
    booking = insertResult.rows[0];

    if (!booking && input.idempotencyKey) {
      const existingResult = await client.query(
        `SELECT *
         FROM bookings
         WHERE created_by = $1 AND idempotency_key = $2
         FOR UPDATE`,
        [user.id, input.idempotencyKey]
      );
      if (!existingResult.rows[0]) {
        throw new ApiError(409, 'Duplicate booking request');
      }
      booking = await replayIdempotentBooking(client, existingResult.rows[0], requestHash);
    }

    await client.query('COMMIT');
    return booking;
  } catch (err) {
    await client.query('ROLLBACK');

    if (err.code === '23P01') {
      throw new ApiError(409, 'This slot is already booked');
    }

    if (err.code === '23505') {
      throw new ApiError(409, 'Duplicate booking request');
    }

    throw err;
  } finally {
    client.release();
  }
}

export function canCancelBooking(user, booking) {
  if (user.role === 'FACILITY_ADMIN') return true;
  if (booking.booking_type === 'TEAM') return booking.lead_user_id === user.id;
  return booking.created_by === user.id;
}

export async function cancelBooking(user, bookingId, cancelReason) {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const bookingIdentityResult = await client.query(
      'SELECT booking_type, team_id FROM bookings WHERE id = $1',
      [bookingId]
    );
    const bookingIdentity = bookingIdentityResult.rows[0];

    if (!bookingIdentity) {
      throw new ApiError(404, 'Booking not found');
    }

    let leadUserId;
    if (bookingIdentity.booking_type === 'TEAM') {
      const teamResult = await client.query(
        'SELECT lead_user_id FROM teams WHERE id = $1 FOR SHARE',
        [bookingIdentity.team_id]
      );
      leadUserId = teamResult.rows[0]?.lead_user_id;
    }

    const bookingResult = await client.query(
      'SELECT * FROM bookings WHERE id = $1 FOR UPDATE',
      [bookingId]
    );
    const booking = bookingResult.rows[0];

    if (!booking) {
      throw new ApiError(404, 'Booking not found');
    }

    booking.lead_user_id = leadUserId;

    if (!canCancelBooking(user, booking)) {
      throw new ApiError(403, 'Forbidden');
    }

    if (booking.status === 'CANCELLED') {
      await client.query('COMMIT');
      return booking;
    }

    if (new Date(booking.start_time) <= new Date()) {
      throw new ApiError(400, 'Only future bookings can be cancelled');
    }

    const updateResult = await client.query(
      `UPDATE bookings
       SET status = 'CANCELLED',
           cancel_reason = $2,
           cancelled_by = $3,
           cancelled_at = now()
       WHERE id = $1
         AND status = 'CONFIRMED'
       RETURNING *`,
      [
        bookingId,
        cancelReason || (user.role === 'FACILITY_ADMIN' ? 'ADMIN_CANCELLED' : 'USER_CANCELLED'),
        user.id,
      ]
    );

    await client.query('COMMIT');
    return updateResult.rows[0] || booking;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function getDashboard(user) {
  const [myBookings, teamBookings] = await Promise.all([
    pool.query(
      `SELECT b.*,
              r.name AS resource_name,
              r.block,
              r.floor,
              r.room_number,
              t.lead_user_id,
              CASE
                WHEN b.cancel_reason = 'USER_CANCELLED'
                  AND cancelling_user.role = 'FACILITY_ADMIN'
                THEN 'ADMIN_CANCELLED'
                ELSE b.cancel_reason
              END AS effective_cancel_reason,
              CASE WHEN t.deleted_at IS NOT NULL THEN 'Team (deleted)' ELSE t.name END AS team_name
       FROM bookings b
       JOIN resources r ON r.id = b.resource_id
       LEFT JOIN teams t ON t.id = b.team_id
       LEFT JOIN users cancelling_user ON cancelling_user.id = b.cancelled_by
       WHERE b.created_by = $1
         AND NOT (b.booking_type = 'TEAM' AND t.lead_user_id = $1)
       ORDER BY b.start_time DESC`,
      [user.id]
    ),
    pool.query(
      `SELECT b.*,
              r.name AS resource_name,
              r.block,
              r.floor,
              r.room_number,
              r.capacity AS room_capacity,
              t.lead_user_id,
              CASE
                WHEN b.cancel_reason = 'USER_CANCELLED'
                  AND cancelling_user.role = 'FACILITY_ADMIN'
                THEN 'ADMIN_CANCELLED'
                ELSE b.cancel_reason
              END AS effective_cancel_reason,
              CASE WHEN t.deleted_at IS NOT NULL THEN 'Team (deleted)' ELSE t.name END AS team_name
       FROM bookings b
       JOIN team_memberships tm
         ON tm.team_id = b.team_id
        AND tm.user_id = $1
        AND b.start_time >= tm.added_at
        AND (tm.removed_at IS NULL OR b.start_time < tm.removed_at)
       JOIN resources r ON r.id = b.resource_id
       JOIN teams t ON t.id = b.team_id
       LEFT JOIN users cancelling_user ON cancelling_user.id = b.cancelled_by
       WHERE b.booking_type = 'TEAM'
       ORDER BY b.start_time DESC`,
      [user.id]
    ),
  ]);

  return {
    myBookings: myBookings.rows,
    teamBookings: teamBookings.rows,
  };
}
