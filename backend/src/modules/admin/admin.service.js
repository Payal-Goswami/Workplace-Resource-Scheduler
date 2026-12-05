import { pool } from '../../../db/pool.js';
import { ApiError } from '../../utils/apiError.js';
import { escapeLikeWildcards } from '../../utils/escapeLikeWildcards.js';

export async function listAdminResources({ q = null, limit = 25, offset = 0 } = {}) {
  const [resourcesResult, countResult] = await Promise.all([
    pool.query(
      `SELECT id, name, type, capacity, description, image_path,
              block, floor, room_number, is_active, admin_booking_only, created_at
       FROM resources
       WHERE ($1::text IS NULL
         OR name ILIKE '%' || $1 || '%' ESCAPE '!'
         OR type::text ILIKE '%' || $1 || '%' ESCAPE '!'
         OR block ILIKE '%' || $1 || '%' ESCAPE '!'
         OR floor::text ILIKE '%' || $1 || '%' ESCAPE '!'
         OR room_number ILIKE '%' || $1 || '%' ESCAPE '!')
       ORDER BY block, floor, room_number, id
       LIMIT $2 OFFSET $3`,
      [q ? escapeLikeWildcards(q) : null, limit, offset]
    ),
    pool.query(
      `SELECT count(*) FILTER (WHERE
                $1::text IS NULL
                OR name ILIKE '%' || $1 || '%' ESCAPE '!'
                OR type::text ILIKE '%' || $1 || '%' ESCAPE '!'
                OR block ILIKE '%' || $1 || '%' ESCAPE '!'
                OR floor::text ILIKE '%' || $1 || '%' ESCAPE '!'
                OR room_number ILIKE '%' || $1 || '%' ESCAPE '!')::integer AS total,
              count(*) FILTER (WHERE is_active)::integer AS active_count
       FROM resources`,
      [q ? escapeLikeWildcards(q) : null]
    ),
  ]);
  const { total, active_count: activeCount } = countResult.rows[0];
  return {
    items: resourcesResult.rows,
    total,
    hasMore: offset + resourcesResult.rows.length < total,
    limit,
    offset,
    activeCount,
  };
}

export async function createResource(actorId, input) {
  const client = await pool.connect();
  const adminBookingOnly = input.admin_booking_only
    ?? (input.type === 'SEMINAR_HALL' || input.capacity > 100);

  try {
    await client.query('BEGIN');
    const result = await client.query(
      `INSERT INTO resources
        (name, type, capacity, description, image_path, block, floor, room_number, admin_booking_only)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [
        input.name,
        input.type,
        input.capacity,
        input.description ?? null,
        input.image_path ?? null,
        input.block,
        input.floor,
        input.room_number,
        adminBookingOnly,
      ]
    );
    const resource = result.rows[0];

    await client.query(
      `INSERT INTO audit_logs (actor_id, action, entity, entity_id, details)
       VALUES ($1, 'RESOURCE_ADDED', 'resource', $2, $3::jsonb)`,
      [
        actorId,
        resource.id,
        JSON.stringify({
          resourceName: resource.name,
          type: resource.type,
          block: resource.block,
          floor: resource.floor,
          room_number: resource.room_number,
          admin_booking_only: resource.admin_booking_only,
        }),
      ]
    );

    await client.query('COMMIT');
    return resource;
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === '23505') {
      throw new ApiError(409, 'A resource already exists at this location');
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function getResourceDisableWarning(resourceId) {
  const resourceResult = await pool.query(
    'SELECT id, name, is_active FROM resources WHERE id = $1',
    [resourceId]
  );
  const resource = resourceResult.rows[0];

  if (!resource) {
    throw new ApiError(404, 'Resource not found');
  }

  const { rows } = await pool.query(
    `SELECT b.id,
            b.start_time,
            b.end_time,
            b.booking_type,
            b.attendees,
            u.name AS booker_name,
            u.email AS booker_email,
            u.designation AS booker_designation,
            t.name AS team_name,
            (b.start_time <= now() AND b.end_time > now()) AS in_progress
     FROM bookings b
     JOIN users u ON u.id = b.created_by
     LEFT JOIN teams t ON t.id = b.team_id
     WHERE b.resource_id = $1
       AND b.status = 'CONFIRMED'
       AND b.end_time > now()
     ORDER BY b.start_time`,
    [resourceId]
  );

  const futureBookings = rows.filter((booking) => !booking.in_progress);
  const inProgressBookings = rows.filter((booking) => booking.in_progress);

  return {
    resource,
    count: futureBookings.length,
    bookings: futureBookings,
    inProgressBookings: inProgressBookings.map((booking) => ({
      ...booking,
      inProgress: true,
    })),
  };
}

export async function disableResource(actorId, resourceId, expectedCount) {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const resourceResult = await client.query(
      'SELECT id, name, is_active FROM resources WHERE id = $1 FOR UPDATE',
      [resourceId]
    );
    const resource = resourceResult.rows[0];

    if (!resource) {
      throw new ApiError(404, 'Resource not found');
    }

    const countResult = await client.query(
      `SELECT count(*)::integer AS count
       FROM bookings
       WHERE resource_id = $1
         AND status = 'CONFIRMED'
         AND start_time > now()`,
      [resourceId]
    );
    const currentCount = countResult.rows[0].count;

    if (currentCount !== expectedCount) {
      throw new ApiError(409, 'Warning is stale, please review again');
    }

    await client.query(
      `UPDATE bookings
       SET status = 'CANCELLED',
           cancel_reason = 'RESOURCE_DISABLED',
           cancelled_by = $2,
           cancelled_at = now()
       WHERE resource_id = $1
         AND status = 'CONFIRMED'
         AND start_time > now()`,
      [resourceId, actorId]
    );

    await client.query(
      'UPDATE resources SET is_active = false WHERE id = $1',
      [resourceId]
    );

    await client.query(
      `INSERT INTO audit_logs (actor_id, action, entity, entity_id, details)
       VALUES ($1, 'RESOURCE_DISABLED', 'resource', $2, $3::jsonb)`,
      [
        actorId,
        resourceId,
        JSON.stringify({ resourceName: resource.name, cancelledBookings: currentCount }),
      ]
    );

    await client.query('COMMIT');
    return { disabled: true, cancelledBookings: currentCount };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function enableResource(actorId, resourceId) {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    const result = await client.query(
      `UPDATE resources
       SET is_active = true
       WHERE id = $1
       RETURNING id, name, is_active`,
      [resourceId]
    );

    if (!result.rows[0]) {
      throw new ApiError(404, 'Resource not found');
    }

    await client.query(
      `INSERT INTO audit_logs (actor_id, action, entity, entity_id, details)
       VALUES ($1, 'RESOURCE_ENABLED', 'resource', $2, $3::jsonb)`,
      [actorId, resourceId, JSON.stringify({ resourceName: result.rows[0].name })]
    );
    await client.query('COMMIT');
    return {
      ...result.rows[0],
      note: 'Previously cancelled bookings are not restored',
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function updateResource(actorId, resourceId, input) {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const currentResult = await client.query(
      'SELECT * FROM resources WHERE id = $1 FOR UPDATE',
      [resourceId]
    );
    const current = currentResult.rows[0];

    if (!current) {
      throw new ApiError(404, 'Resource not found');
    }

    const nextCapacity = input.capacity ?? current.capacity;
    const nextType = input.type ?? current.type;
    const nextAdminBookingOnly = input.admin_booking_only
      ?? (current.admin_booking_only || nextType === 'SEMINAR_HALL' || nextCapacity > 100);
    let conflictingBookings = [];

    if (nextCapacity < current.capacity) {
      const conflictsResult = await client.query(
        `SELECT b.id,
                b.start_time,
                b.end_time,
                b.attendees,
                b.booking_type,
                u.name AS booker_name,
                u.email AS booker_email
         FROM bookings b
         JOIN users u ON u.id = b.created_by
         WHERE b.resource_id = $1
           AND b.status = 'CONFIRMED'
           AND b.start_time > now()
           AND b.attendees > $2
         ORDER BY b.start_time`,
        [resourceId, nextCapacity]
      );
      conflictingBookings = conflictsResult.rows;
    }

    if (conflictingBookings.length > 0) {
      throw new ApiError(
        409,
        'Capacity is below the attendee count of future bookings',
        conflictingBookings
      );
    }

    const fields = [
      ['name', input.name],
      ['type', input.type],
      ['capacity', input.capacity],
      ['description', input.description],
      ['image_path', input.image_path],
      ['block', input.block],
      ['floor', input.floor],
      ['room_number', input.room_number],
      ['admin_booking_only', nextAdminBookingOnly],
    ].filter(([, value]) => value !== undefined);

    const values = fields.map(([, value]) => value);
    const assignments = fields.map(([field], index) => `${field} = $${index + 2}`);
    const updateResult = await client.query(
      `UPDATE resources
       SET ${assignments.join(', ')}
       WHERE id = $1
       RETURNING *`,
      [resourceId, ...values]
    );

    await client.query(
      `INSERT INTO audit_logs (actor_id, action, entity, entity_id, details)
       VALUES ($1, 'RESOURCE_UPDATED', 'resource', $2, $3::jsonb)`,
      [
        actorId,
        resourceId,
        JSON.stringify({
          ...input,
          admin_booking_only: updateResult.rows[0].admin_booking_only,
          resourceName: updateResult.rows[0].name,
        }),
      ]
    );
    await client.query('COMMIT');
    return updateResult.rows[0];
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === '23505') {
      throw new ApiError(409, 'A resource already exists at this location');
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function listAdminTeams() {
  const { rows } = await pool.query(
    `SELECT t.id, t.name, t.created_at, t.deleted_at,
            u.id AS lead_user_id, u.name AS lead_name, u.email AS lead_email
     FROM teams t
     JOIN users u ON u.id = t.lead_user_id
     ORDER BY t.deleted_at NULLS FIRST, t.name`
  );
  return rows;
}

export async function listAdminBookings({ limit = 25, offset = 0 } = {}) {
  const [bookingsResult, summaryResult] = await Promise.all([
    pool.query(
    `SELECT b.*,
            r.name AS resource_name,
            r.block,
            r.floor,
            r.room_number,
            u.name AS booker_name,
            u.email AS booker_email,
            u.designation AS booker_designation,
            CASE WHEN t.deleted_at IS NOT NULL THEN 'Team (deleted)' ELSE t.name END AS team_name,
            CASE
              WHEN b.cancel_reason = 'USER_CANCELLED'
                AND cancelling_user.role = 'FACILITY_ADMIN'
              THEN 'ADMIN_CANCELLED'
              ELSE b.cancel_reason
            END AS effective_cancel_reason
     FROM bookings b
     JOIN resources r ON r.id = b.resource_id
     JOIN users u ON u.id = b.created_by
     LEFT JOIN teams t ON t.id = b.team_id
     LEFT JOIN users cancelling_user ON cancelling_user.id = b.cancelled_by
     ORDER BY b.start_time DESC, b.id DESC
     LIMIT $1 OFFSET $2`,
    [limit, offset]
    ),
    pool.query(
      `SELECT count(*)::integer AS total,
              count(*) FILTER (WHERE status = 'CONFIRMED')::integer AS confirmed,
              count(*) FILTER (WHERE status = 'CANCELLED')::integer AS cancelled
       FROM bookings`
    ),
  ]);
  const summary = summaryResult.rows[0];
  return {
    items: bookingsResult.rows,
    total: summary.total,
    hasMore: offset + bookingsResult.rows.length < summary.total,
    limit,
    offset,
    summary: {
      total: summary.total,
      confirmed: summary.confirmed,
      cancelled: summary.cancelled,
    },
  };
}

export async function listAdminUsers({ limit = 25, offset = 0 } = {}) {
  const [usersResult, countResult] = await Promise.all([
    pool.query(
      `SELECT id, name, email, designation, role, is_active, created_at
       FROM users
       ORDER BY is_active DESC, name, id
       LIMIT $1 OFFSET $2`,
      [limit, offset]
    ),
    pool.query('SELECT count(*)::integer AS total FROM users'),
  ]);
  const total = countResult.rows[0].total;
  return {
    items: usersResult.rows,
    total,
    hasMore: offset + usersResult.rows.length < total,
    limit,
    offset,
  };
}

export async function updateUserStatus(actorId, userId, isActive) {
  if (actorId === userId && !isActive) {
    throw new ApiError(400, 'You cannot deactivate your own account');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    let cancelledBookings = 0;
    const userResult = await client.query(
      'SELECT id, name, email, role, is_active FROM users WHERE id = $1 FOR UPDATE',
      [userId]
    );
    const user = userResult.rows[0];
    if (!user) {
      throw new ApiError(404, 'User not found');
    }

    if (user.is_active !== isActive) {
      if (!isActive) {
        const leadResult = await client.query(
          `SELECT id, name
           FROM teams
           WHERE lead_user_id = $1 AND deleted_at IS NULL
           ORDER BY name`,
          [userId]
        );
        if (leadResult.rows.length > 0) {
          throw new ApiError(
            409,
            'Transfer leadership of active teams before deactivating this user.',
            leadResult.rows
          );
        }

        const cancelledResult = await client.query(
          `UPDATE bookings
           SET status = 'CANCELLED',
               cancel_reason = 'USER_DEACTIVATED',
               cancelled_by = $2,
               cancelled_at = now()
           WHERE created_by = $1
             AND status = 'CONFIRMED'
             AND start_time > now()`,
          [userId, actorId]
        );
        cancelledBookings = cancelledResult.rowCount;
      }

      await client.query(
        'UPDATE users SET is_active = $1 WHERE id = $2',
        [isActive, userId]
      );
      await client.query(
        `INSERT INTO audit_logs (actor_id, action, entity, entity_id, details)
         VALUES ($1, $2, 'user', $3, $4::jsonb)`,
        [
          actorId,
          isActive ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
          userId,
          JSON.stringify({
            email: user.email,
            ...(isActive ? {} : { cancelledBookings }),
          }),
        ]
      );
    }

    await client.query('COMMIT');
    return { ...user, is_active: isActive, cancelledBookings };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function listAdminAuditLogs({ limit = 25, offset = 0 } = {}) {
  const [logsResult, countResult] = await Promise.all([
    pool.query(
      `SELECT a.id, a.action, a.entity, a.entity_id, a.details, a.created_at,
              COALESCE(a.details->>'resourceName', r.name, a.details->>'name') AS resource_name,
              u.name AS actor_name, u.email AS actor_email
       FROM audit_logs a
       LEFT JOIN users u ON u.id = a.actor_id
       LEFT JOIN resources r ON a.entity = 'resource' AND r.id = a.entity_id
       ORDER BY a.created_at DESC, a.id DESC
       LIMIT $1 OFFSET $2`,
      [limit, offset]
    ),
    pool.query('SELECT count(*)::integer AS total FROM audit_logs'),
  ]);
  const total = countResult.rows[0].total;
  return {
    items: logsResult.rows,
    total,
    hasMore: offset + logsResult.rows.length < total,
    limit,
    offset,
  };
}
