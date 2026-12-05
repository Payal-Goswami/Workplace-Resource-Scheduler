# Workplace Room Booking System

An internal booking system for shared office spaces: meeting rooms, huddle rooms, boardrooms, conference rooms, focus booths, and seminar halls. Employees check live availability and book rooms for themselves or for their team. Large halls are reserved by facility admins. Facility admins also manage rooms and can disable a room with a clear impact warning before any booking is cancelled.

The core engineering goal is that double bookings are impossible, even under concurrent requests. Conflict prevention is enforced by a PostgreSQL exclusion constraint, not only by application code.

## Features

**Employees**
- Browse rooms with search, type filter, and paginated "Load more"
- View a 30-minute slot grid for any day in the next 14 days (9:00 AM to 6:00 PM IST)
- Book a room as **Personal** or **Team**
- Dashboard with upcoming, in-progress, past, and cancelled bookings
- Cancel own bookings, and "Rebook" a cancelled booking with its duration and attendees pre-filled

**Team leads**
- Create and delete teams; members are added by searching registered users
- Team bookings, which notify all active team members on their dashboards
- Edit attendee count on upcoming team bookings
- Warning when membership changes affect upcoming bookings

**Facility admins**
- Add, edit, disable, and enable rooms
- Mark a room as admin-only (large halls are admin-only by default)
- Book admin-only rooms as **Group Event**, which stores an attendee count
- Disable shows every affected booking (booker, email, designation, team, attendees) before confirming; stale warnings are rejected
- Manage users (activate or deactivate), teams, and all bookings
- Audit log of every admin action

## Booking types

| Type | Who can book | What it does |
|---|---|---|
| Personal | Any employee | A booking for the employee alone, or a group discussion |
| Team | Team lead or admin | Shows on every active team member's dashboard |
| Group Event | Facility admin | Books a shared space for an event. Stores an attendee count only |

A **Team** booking is a notification tool as well as a reservation. Members see it on their dashboards, so they do not schedule over it. The database still prevents overlaps, so the notification is not the only protection.

## Booking rules

- Slots are 30 minutes, durations are 30 minutes to 4 hours, and bookings can be made up to 14 days ahead
- Attendees cannot exceed the room's capacity
- Admin-only rooms can be booked only by a facility admin, whatever the booking type
- Time is stored in UTC and displayed in IST
- Two confirmed bookings can never overlap on the same room. Back-to-back bookings (10:00 to 11:00 and 11:00 to 12:00) are allowed
- Team bookings are created only by the team's lead (admins can create for any team)

## Architecture

```
React + Vite (Vercel)
   │  Supabase Auth (login, JWT)
   │  REST calls with Bearer token
   ▼
Express API (Render)
   │  authenticate → role check → rate limit → zod validation → service → SQL
   ▼
PostgreSQL (Supabase)
   • exclusion constraint on bookings (no overlaps)
   • CHECK constraints (time boundaries, booking type consistency)
   • partial unique indexes (active memberships, team names, idempotency keys)
```

**Why the database enforces the important rules:** the overlap check runs inside Postgres with `EXCLUDE USING gist (resource_id WITH =, tstzrange(start_time, end_time, '[)') WITH &&)`. Concurrent requests for the same slot cannot both succeed, and the rule holds even if application code has a bug. Postgres error `23P01` is mapped to HTTP 409.

**Disable is one transaction:** the resource row is locked, the count of affected bookings is compared with the count the admin saw in the warning, affected bookings are cancelled, the room is marked inactive, and an audit entry is written. Any mismatch rolls back with a "warning is stale" response.

**Team history:** team members are soft-removed (`removed_at`) and teams are soft-deleted (`deleted_at`). Dashboards show team bookings only for the period a user was a member.

## Tech stack

- **Frontend:** React, Vite, React Router, TanStack Query
- **Backend:** Node.js, Express, zod, express-rate-limit, pg (node-postgres)
- **Database and auth:** PostgreSQL on Supabase, Supabase Auth
- **Testing:** Vitest, Supertest
- **Hosting:** Vercel (frontend), Render (backend)

## Getting started

### 1. Supabase setup
1. Create a project and copy the **Session pooler** connection string from *Project Settings → Database*.
2. Under *Authentication → Providers*, make sure Email is enabled.
3. Copy the project URL, anon key, and service role key from *Project Settings → API*.

### 2. Backend

Create `backend/.env`:

```
DATABASE_URL=postgresql://postgres.<project>:<password>@<region>.pooler.supabase.com:5432/postgres
SUPABASE_URL=https://<project>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<service role key>
FRONTEND_URL=http://localhost:5173
PORT=4000
```

Install, migrate, and run:

```bash
cd backend
npm install
node db/migrate.js
node src/server.js
```

Migrations are tracked in a `schema_migrations` table, so re-running them is safe.

### 3. Frontend

Create `frontend/.env`:

```
VITE_SUPABASE_URL=https://<project>.supabase.co
VITE_SUPABASE_ANON_KEY=<anon key>
VITE_API_URL=http://localhost:4000
```

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173.

### 4. Create the first admin

Sign up in the app, then run this once in the Supabase SQL Editor:

```sql
UPDATE users SET role = 'FACILITY_ADMIN' WHERE email = 'you@example.com';
```

Admins are promoted only through SQL.

## Testing

```bash
cd backend
npm test
```

The integration tests use the Supabase project from `backend/.env`, create temporary auth users, and clean up after themselves. Use a development project, not production.

## Deployment

**Backend (Render):** Web Service with root directory `backend`.
- Environment variables: `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `FRONTEND_URL`

**Frontend (Vercel):** project root `frontend`.
- Environment variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_URL` (the Render URL)


## Known limitations

- **No "Forgot password" flow.** The demo runs on Supabase's free tier and does not configure password reset.
- **Public signup is open.** Anyone can create an account. Production use would need invite-only signup or an email-domain check.
- **Team notifications are in-app only.** Team members see a booking on their dashboard. Email or push notifications are not implemented.
- **Demo data is part of migration `0005`.** It loads 30 sample rooms into any database that runs the migrations. A production setup should move this into a separate seed script.
- **Admin role is set via SQL**, not through the UI.

## Future work

- Invite-only signup and password reset
- Email notifications for team bookings, cancellations, and disables
- Equipment and desk units, with a pool or checkout model
- Real-time slot updates
- Recurring bookings and a waitlist
- Approval requests from team leads for admin-only rooms
- Directory sync with Google Workspace or Azure AD

## License

MIT
