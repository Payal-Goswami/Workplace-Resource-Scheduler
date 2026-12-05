import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createClient } from '@supabase/supabase-js';
import { pool } from '../db/pool.js';
import app from '../src/app.js';
import { WORKING_HOURS_START_MINUTES } from '../src/config/workingHours.js';

const authAdmin = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } }
);
const runId = randomUUID();
const createdAuthUsers = [];
const fixtureResourceIds = [];
const fixtureTeamIds = [];
const users = {};

function assertEnvironment() {
  const missing = ['DATABASE_URL', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']
    .filter((name) => !process.env[name]);
  if (missing.length) {
    throw new Error(`Integration tests require configured values for: ${missing.join(', ')}`);
  }
}

async function createTestUser(name, role = 'EMPLOYEE') {
  const email = `scheduler-it-${runId}-${name}@example.com`;
  const password = `Test-${randomUUID()}-A1!`;
  const { data, error } = await authAdmin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { name: `Scheduler integration ${name}` },
  });
  if (error) throw new Error(`Could not create integration user: ${error.message}`);
  const authUser = data.user;
  createdAuthUsers.push(authUser);

  await pool.query(
    `INSERT INTO users (id, email, name, role, is_active)
     VALUES ($1, $2, $3, $4, true)`,
    [authUser.id, email, `Scheduler integration ${name}`, role]
  );

  const authClient = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
  const login = await authClient.auth.signInWithPassword({ email, password });
  if (login.error || !login.data.session?.access_token) {
    throw new Error(`Could not sign in integration user: ${login.error?.message || 'No access token returned'}`);
  }

  return { id: authUser.id, token: login.data.session.access_token };
}

async function createResource() {
  const unique = randomUUID().replaceAll('-', '').slice(0, 20);
  const result = await pool.query(
    `INSERT INTO resources (name, type, capacity, block, floor, room_number)
     VALUES ($1, 'MEETING_ROOM', 50, $2, 1, $3)
     RETURNING id`,
    [`Integration room ${unique}`, `IT-${unique}`, `R-${unique}`]
  );
  const id = result.rows[0].id;
  fixtureResourceIds.push(id);
  return id;
}

async function createTeam() {
  const result = await pool.query(
    `INSERT INTO teams (name, lead_user_id)
     VALUES ($1, $2)
     RETURNING id`,
    [`Integration team ${randomUUID()}`, users.lead.id]
  );
  const id = result.rows[0].id;
  fixtureTeamIds.push(id);
  await pool.query(
    `INSERT INTO team_memberships (team_id, user_id)
     VALUES ($1, $2), ($1, $3)`,
    [id, users.lead.id, users.member.id]
  );
  return id;
}

function nextSlot(slotOffset = 0) {
  const targetDate = new Date(Date.now() + 36 * 60 * 60 * 1000);
  const dateParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(targetDate);
  const values = Object.fromEntries(dateParts.map(({ type, value }) => [type, value]));
  const indiaMidnightUtc = Date.UTC(
    Number(values.year),
    Number(values.month) - 1,
    Number(values.day)
  );
  const start = new Date(
    indiaMidnightUtc +
    (WORKING_HOURS_START_MINUTES - 330 + slotOffset * 30) * 60 * 1000
  );
  return {
    startTime: start.toISOString(),
    endTime: new Date(start.getTime() + 30 * 60 * 1000).toISOString(),
  };
}

function bookingRequest(actor, resourceId, slot, bookingType = 'PERSONAL', teamId) {
  return request(app)
    .post('/bookings')
    .set('Authorization', `Bearer ${actor.token}`)
    .send({
      resourceId,
      ...slot,
      attendees: 2,
      bookingType,
      ...(teamId ? { teamId } : {}),
    });
}

async function cleanupFixtureData() {
  const entityIds = [...fixtureResourceIds, ...fixtureTeamIds];
  if (entityIds.length) {
    await pool.query(
      'DELETE FROM audit_logs WHERE entity_id = ANY($1::uuid[])',
      [entityIds]
    );
  }
  await pool.query(
    `DELETE FROM bookings
     WHERE resource_id = ANY($1::uuid[])
        OR team_id = ANY($2::uuid[])`,
    [fixtureResourceIds, fixtureTeamIds]
  );
  await pool.query(
    'DELETE FROM team_memberships WHERE team_id = ANY($1::uuid[])',
    [fixtureTeamIds]
  );
  await pool.query('DELETE FROM teams WHERE id = ANY($1::uuid[])', [fixtureTeamIds]);
  await pool.query('DELETE FROM resources WHERE id = ANY($1::uuid[])', [fixtureResourceIds]);
  fixtureTeamIds.length = 0;
  fixtureResourceIds.length = 0;
}

async function cleanupTestUsers() {
  const userIds = createdAuthUsers.map((user) => user.id);
  if (userIds.length) {
    await pool.query('DELETE FROM audit_logs WHERE actor_id = ANY($1::uuid[])', [userIds]);
    await pool.query(
      `DELETE FROM bookings
       WHERE created_by = ANY($1::uuid[])
          OR cancelled_by = ANY($1::uuid[])`,
      [userIds]
    );
    await pool.query('DELETE FROM team_memberships WHERE user_id = ANY($1::uuid[])', [userIds]);
    await pool.query('DELETE FROM teams WHERE lead_user_id = ANY($1::uuid[])', [userIds]);
    await pool.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [userIds]);
  }

  const deletionResults = await Promise.allSettled(
    createdAuthUsers.map((user) => authAdmin.auth.admin.deleteUser(user.id))
  );
  const failures = deletionResults.filter(
    (result) => result.status === 'rejected' || result.value.error
  );
  if (failures.length) {
    throw new Error(`Failed to delete ${failures.length} integration auth user(s)`);
  }
  createdAuthUsers.length = 0;
}

describe('booking API integration', () => {
  beforeAll(async () => {
    assertEnvironment();
    users.admin = await createTestUser('admin', 'FACILITY_ADMIN');
    users.rateLimitAdmin = await createTestUser('rate-limit-admin', 'FACILITY_ADMIN');
    users.lead = await createTestUser('lead');
    users.member = await createTestUser('member');
    users.other = await createTestUser('other');
    for (let index = 1; index <= 6; index += 1) {
      users[`racer${index}`] = await createTestUser(`racer-${index}`);
    }
  }, 90_000);

  afterEach(async () => {
    await cleanupFixtureData();
  }, 30_000);

  afterAll(async () => {
    try {
      await cleanupFixtureData();
      await cleanupTestUsers();
    } finally {
      await pool.end();
    }
  }, 60_000);

  it('allows the lead to create a team booking and rejects a member', async () => {
    const resourceId = await createResource();
    const teamId = await createTeam();
    const slot = nextSlot();

    const leadResponse = await bookingRequest(users.lead, resourceId, slot, 'TEAM', teamId);
    expect(leadResponse.status).toBe(201);

    const memberResponse = await bookingRequest(users.member, resourceId, nextSlot(1), 'TEAM', teamId);
    expect(memberResponse.status).toBe(403);
  }, 60_000);

  it('allows the lead to cancel a team booking and rejects a non-lead', async () => {
    const resourceId = await createResource();
    const teamId = await createTeam();
    const created = await bookingRequest(users.lead, resourceId, nextSlot(), 'TEAM', teamId);
    expect(created.status).toBe(201);

    const memberCancel = await request(app)
      .patch(`/bookings/${created.body.id}/cancel`)
      .set('Authorization', `Bearer ${users.member.token}`);
    expect(memberCancel.status).toBe(403);

    const leadCancel = await request(app)
      .patch(`/bookings/${created.body.id}/cancel`)
      .set('Authorization', `Bearer ${users.lead.token}`);
    expect(leadCancel.status).toBe(200);
    expect(leadCancel.body.status).toBe('CANCELLED');
  }, 60_000);

  it('rejects stale disable warnings and cancels future bookings after a confirmed disable', async () => {
    const resourceId = await createResource();
    const firstWarning = await request(app)
      .get(`/admin/resources/${resourceId}/disable-warning`)
      .set('Authorization', `Bearer ${users.admin.token}`);
    expect(firstWarning.status).toBe(200);
    expect(firstWarning.body.count).toBe(0);

    const created = await bookingRequest(users.other, resourceId, nextSlot());
    expect(created.status).toBe(201);

    const staleDisable = await request(app)
      .post(`/admin/resources/${resourceId}/disable`)
      .set('Authorization', `Bearer ${users.admin.token}`)
      .send({ expectedCount: firstWarning.body.count });
    expect(staleDisable.status).toBe(409);

    const refreshedWarning = await request(app)
      .get(`/admin/resources/${resourceId}/disable-warning`)
      .set('Authorization', `Bearer ${users.admin.token}`);
    expect(refreshedWarning.status).toBe(200);
    expect(refreshedWarning.body.count).toBe(1);

    const disable = await request(app)
      .post(`/admin/resources/${resourceId}/disable`)
      .set('Authorization', `Bearer ${users.admin.token}`)
      .send({ expectedCount: refreshedWarning.body.count });
    expect(disable.status).toBe(200);

    const bookings = await pool.query(
      `SELECT status, cancel_reason
       FROM bookings
       WHERE resource_id = $1`,
      [resourceId]
    );
    expect(bookings.rows).toHaveLength(1);
    expect(bookings.rows[0]).toMatchObject({
      status: 'CANCELLED',
      cancel_reason: 'RESOURCE_DISABLED',
    });

    const resource = await pool.query('SELECT name FROM resources WHERE id = $1', [resourceId]);
    const audit = await pool.query(
      `SELECT details FROM audit_logs
       WHERE entity = 'resource' AND entity_id = $1 AND action = 'RESOURCE_DISABLED'`,
      [resourceId]
    );
    expect(audit.rows[0].details).toEqual({
      resourceName: resource.rows[0].name,
      cancelledBookings: 1,
    });
  }, 60_000);

  it('enables a disabled resource and returns the cancelled-booking note', async () => {
    const resourceId = await createResource();
    const disable = await request(app)
      .post(`/admin/resources/${resourceId}/disable`)
      .set('Authorization', `Bearer ${users.admin.token}`)
      .send({ expectedCount: 0 });
    expect(disable.status).toBe(200);

    const enabled = await request(app)
      .post(`/admin/resources/${resourceId}/enable`)
      .set('Authorization', `Bearer ${users.admin.token}`);
    expect(enabled.status).toBe(200);
    expect(enabled.body).toMatchObject({
      id: resourceId,
      is_active: true,
      note: 'Previously cancelled bookings are not restored',
    });

    const resource = await pool.query('SELECT is_active FROM resources WHERE id = $1', [resourceId]);
    expect(resource.rows[0].is_active).toBe(true);

    const resourceDetails = await pool.query('SELECT name FROM resources WHERE id = $1', [resourceId]);
    const audit = await pool.query(
      `SELECT details FROM audit_logs
       WHERE entity = 'resource' AND entity_id = $1 AND action = 'RESOURCE_ENABLED'`,
      [resourceId]
    );
    expect(audit.rows[0].details).toEqual({ resourceName: resourceDetails.rows[0].name });
  }, 60_000);

  it('applies separate higher read and stricter write limits to admin routes', async () => {
    const adminHeaders = { Authorization: `Bearer ${users.rateLimitAdmin.token}` };

    for (let index = 0; index < 31; index += 1) {
      const response = await request(app).get('/admin/health').set(adminHeaders);
      expect(response.status).toBe(200);
    }

    for (let index = 0; index < 30; index += 1) {
      const response = await request(app).post('/admin/resources').set(adminHeaders).send({});
      expect(response.status).toBe(400);
    }

    const limitedWrite = await request(app)
      .post('/admin/resources')
      .set(adminHeaders)
      .send({});
    expect(limitedWrite.status).toBe(429);
    expect(limitedWrite.body.error).toBe('Too many admin changes. Please try again shortly.');
  }, 60_000);

  it('paginates the admin user directory', async () => {
    const firstPage = await request(app)
      .get('/admin/users?limit=2&offset=0')
      .set('Authorization', `Bearer ${users.admin.token}`);
    const secondPage = await request(app)
      .get('/admin/users?limit=2&offset=2')
      .set('Authorization', `Bearer ${users.admin.token}`);

    expect(firstPage.status).toBe(200);
    expect(firstPage.body).toMatchObject({
      limit: 2,
      offset: 0,
      hasMore: true,
    });
    expect(firstPage.body.items).toHaveLength(2);
    expect(firstPage.body.total).toBeGreaterThan(2);
    expect(secondPage.status).toBe(200);
    expect(secondPage.body.items).toHaveLength(2);
    expect(secondPage.body.offset).toBe(2);
    expect(secondPage.body.items.map((user) => user.id))
      .not.toEqual(firstPage.body.items.map((user) => user.id));
  }, 60_000);

  it('records an admin cancellation with an admin-specific reason', async () => {
    const resourceId = await createResource();
    const created = await bookingRequest(users.other, resourceId, nextSlot());
    expect(created.status).toBe(201);

    const cancelled = await request(app)
      .patch(`/bookings/${created.body.id}/cancel`)
      .set('Authorization', `Bearer ${users.admin.token}`);
    expect(cancelled.status).toBe(200);
    expect(cancelled.body).toMatchObject({
      status: 'CANCELLED',
      cancel_reason: 'ADMIN_CANCELLED',
    });

    const adminBookings = await request(app)
      .get('/admin/bookings?limit=100')
      .set('Authorization', `Bearer ${users.admin.token}`);
    expect(adminBookings.status).toBe(200);
    expect(adminBookings.body.items.find((booking) => booking.id === created.body.id))
      .toMatchObject({ effective_cancel_reason: 'ADMIN_CANCELLED' });

    const dashboard = await request(app)
      .get('/me/dashboard')
      .set('Authorization', `Bearer ${users.other.token}`);
    expect(dashboard.status).toBe(200);
    expect(dashboard.body.myBookings.find((booking) => booking.id === created.body.id))
      .toMatchObject({ effective_cancel_reason: 'ADMIN_CANCELLED' });
  }, 60_000);

  it('returns 404 when creating a booking for a deleted team', async () => {
    const resourceId = await createResource();
    const teamId = await createTeam();
    const deleted = await request(app)
      .delete(`/teams/${teamId}`)
      .set('Authorization', `Bearer ${users.lead.token}`);
    expect(deleted.status).toBe(200);

    const response = await bookingRequest(users.lead, resourceId, nextSlot(), 'TEAM', teamId);
    expect(response.status).toBe(404);
  }, 60_000);

  it('allows exactly one of ten parallel bookings for the same slot', async () => {
    const resourceId = await createResource();
    const slot = nextSlot();
    const actors = [
      users.admin,
      users.lead,
      users.member,
      users.other,
      users.racer1,
      users.racer2,
      users.racer3,
      users.racer4,
      users.racer5,
      users.racer6,
    ];

    const responses = await Promise.all(
      actors.map((actor) => bookingRequest(actor, resourceId, slot))
    );
    expect(responses.filter((response) => response.status === 201)).toHaveLength(1);
    expect(responses.filter((response) => response.status === 409)).toHaveLength(9);
  }, 60_000);
});
