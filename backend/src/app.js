import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { authenticate } from './middleware/authenticate.js';
import { requireRole } from './middleware/requireRole.js';
import errorHandler from './middleware/errorHandler.js';
import { idParamSchema, teamMemberParamsSchema, validateParams } from './middleware/validateParams.js';
import { listResources, getResourceAvailability } from './modules/resources/resources.repo.js';
import {
  resourceAvailabilityFilterSchema,
  resourceAvailabilityQuerySchema,
} from './modules/resources/resources.schema.js';
import { createBookingSchema } from './modules/bookings/bookings.schema.js';
import { insertBooking } from './modules/bookings/bookings.service.js';
import { cancelBooking, getDashboard } from './modules/bookings/bookings.service.js';
import {
  adminReadRateLimit,
  adminWriteRateLimit,
  bookingAndCancelRateLimit,
} from './middleware/bookingRateLimit.js';
import {
  createTeamSchema,
  teamMemberSchema,
  editAttendeesSchema,
  changeLeadSchema,
} from './modules/teams/teams.schema.js';
import {
  createTeam,
  searchUsers,
  addTeamMember,
  removeTeamMember,
  editTeamBookingAttendees,
  changeTeamLead,
  getTeamDeletePreview,
  deleteTeam,
  listLeadTeams,
  listMyTeams,
  listTeamMembers,
} from './modules/teams/teams.service.js';
import {
  createResourceSchema,
  updateResourceSchema,
  disableResourceSchema,
  updateUserStatusSchema,
} from './modules/admin/admin.schema.js';
import {
  listAdminResources,
  createResource,
  getResourceDisableWarning,
  disableResource,
  enableResource,
  updateResource,
  listAdminTeams,
  listAdminBookings,
  listAdminUsers,
  updateUserStatus,
  listAdminAuditLogs,
} from './modules/admin/admin.service.js';

const app = express();
app.set('trust proxy', 1);
app.use(helmet());
const allowedOrigins = process.env.FRONTEND_URL
  ? process.env.FRONTEND_URL.split(',').map((origin) => origin.trim()).filter(Boolean)
  : ['http://localhost:5173'];

app.use(express.json());
app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  })
);

app.get('/health', (req, res) => {
  res.json({ ok: true, service: 'workplace-resource-scheduler' });
});

app.get('/me', authenticate, (req, res) => {
  res.json(req.user);
});

app.get('/resources', async (req, res, next) => {
  try {
    const parsedAvailability = resourceAvailabilityFilterSchema.safeParse({
      date: req.query.date,
      startTime: req.query.startTime,
      endTime: req.query.endTime,
    });
    if (!parsedAvailability.success) {
      return res.status(400).json({
        error: 'Invalid availability filter',
        details: parsedAvailability.error.flatten(),
      });
    }

    const q = req.query.q || null;
    const type = req.query.type || null;
    const limit = req.query.limit || 12;
    const offset = req.query.offset || 0;

    return res.json(await listResources({
      q,
      type,
      limit,
      offset,
      ...parsedAvailability.data,
    }));
  } catch (err) {
    next(err);
  }
});

app.get(
  '/resources/:id/availability',
  authenticate,
  validateParams(idParamSchema),
  async (req, res, next) => {
    try {
      const { id } = req.params;
      const parsedQuery = resourceAvailabilityQuerySchema.safeParse(req.query);
      if (!parsedQuery.success) {
        return res.status(400).json({
          error: 'Invalid date. Use a valid date in YYYY-MM-DD format.',
          details: parsedQuery.error.flatten(),
        });
      }

      const availability = await getResourceAvailability(id, parsedQuery.data.date, req.user.id);
      return res.json(availability);
    } catch (err) {
      next(err);
    }
  }
);

app.post('/bookings', authenticate, bookingAndCancelRateLimit, async (req, res, next) => {
  try {
    const parsed = createBookingSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid request',
        details: parsed.error.flatten(),
      });
    }

    const idempotencyKey = req.headers['idempotency-key'];
    const booking = await insertBooking(req.user, {
      ...parsed.data,
      idempotencyKey: idempotencyKey || null,
    });

    return res.status(201).json(booking);
  } catch (err) {
    next(err);
  }
});

app.patch(
  '/bookings/:id/cancel',
  authenticate,
  validateParams(idParamSchema),
  bookingAndCancelRateLimit,
  async (req, res, next) => {
    try {
      const booking = await cancelBooking(req.user, req.params.id);
      return res.json(booking);
    } catch (err) {
      next(err);
    }
  }
);

app.get('/me/dashboard', authenticate, async (req, res, next) => {
  try {
    const dashboard = await getDashboard(req.user);
    return res.json(dashboard);
  } catch (err) {
    next(err);
  }
});

app.get('/teams/my', authenticate, async (req, res, next) => {
  try {
    return res.json(await listMyTeams(req.user));
  } catch (err) {
    next(err);
  }
});

app.get('/teams/lead', authenticate, async (req, res, next) => {
  try {
    if (req.user.role === 'FACILITY_ADMIN') {
      return res.json(await listAdminTeams());
    }
    return res.json(await listLeadTeams(req.user));
  } catch (err) {
    next(err);
  }
});

app.get('/teams/:id/members', authenticate, validateParams(idParamSchema), async (req, res, next) => {
  try {
    return res.json(await listTeamMembers(req.user, req.params.id));
  } catch (err) {
    next(err);
  }
});

app.post('/teams', authenticate, async (req, res, next) => {
  try {
    const parsed = createTeamSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid request', details: parsed.error.flatten() });
    }

    const team = await createTeam(req.user, parsed.data.name);
    return res.status(201).json(team);
  } catch (err) {
    next(err);
  }
});

app.get('/users/search', authenticate, async (req, res, next) => {
  try {
    const query = String(req.query.q || '').trim();
    return res.json(await searchUsers(req.user, query));
  } catch (err) {
    next(err);
  }
});

app.post('/teams/:id/members', authenticate, validateParams(idParamSchema), async (req, res, next) => {
  try {
    const parsed = teamMemberSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid request', details: parsed.error.flatten() });
    }

    const futureBookings = await addTeamMember(req.user, req.params.id, parsed.data.userId);
    return res.json({ futureBookings });
  } catch (err) {
    next(err);
  }
});

app.delete(
  '/teams/:id/members/:userId',
  authenticate,
  validateParams(teamMemberParamsSchema),
  async (req, res, next) => {
    try {
      const futureBookings = await removeTeamMember(req.user, req.params.id, req.params.userId);
      return res.json({ futureBookings });
    } catch (err) {
      next(err);
    }
  }
);

app.patch(
  '/bookings/:id/attendees',
  authenticate,
  validateParams(idParamSchema),
  bookingAndCancelRateLimit,
  async (req, res, next) => {
    try {
      const parsed = editAttendeesSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid request', details: parsed.error.flatten() });
      }

      const booking = await editTeamBookingAttendees(req.user, req.params.id, parsed.data.attendees);
      return res.json(booking);
    } catch (err) {
      next(err);
    }
  }
);

app.patch('/teams/:id/lead', authenticate, validateParams(idParamSchema), async (req, res, next) => {
  try {
    const parsed = changeLeadSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid request', details: parsed.error.flatten() });
    }

    await changeTeamLead(
      req.user,
      req.params.id,
      parsed.data.newLeadId,
      parsed.data.previousLeadAction
    );
    return res.json({ updated: true });
  } catch (err) {
    next(err);
  }
});

app.get('/teams/:id/delete-preview', authenticate, validateParams(idParamSchema), async (req, res, next) => {
  try {
    const bookings = await getTeamDeletePreview(req.user, req.params.id);
    return res.json({ futureBookings: bookings });
  } catch (err) {
    next(err);
  }
});

app.delete('/teams/:id', authenticate, validateParams(idParamSchema), async (req, res, next) => {
  try {
    await deleteTeam(req.user, req.params.id);
    return res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

const requireAdmin = [
  authenticate,
  requireRole('FACILITY_ADMIN'),
  adminWriteRateLimit,
  adminReadRateLimit,
];

app.get('/admin/health', ...requireAdmin, (req, res) => {
  res.json({ ok: true, role: req.user.role });
});

app.get('/admin/resources', ...requireAdmin, async (req, res, next) => {
  try {
    const requestedLimit = Number(req.query.limit);
    const requestedOffset = Number(req.query.offset);
    const limit = Number.isInteger(requestedLimit)
      ? Math.min(Math.max(requestedLimit, 1), 100)
      : 25;
    const offset = Number.isInteger(requestedOffset) ? Math.max(requestedOffset, 0) : 0;
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : null;
    return res.json(await listAdminResources({ q, limit, offset }));
  } catch (err) {
    next(err);
  }
});

app.post('/admin/resources', ...requireAdmin, async (req, res, next) => {
  try {
    const parsed = createResourceSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid request', details: parsed.error.flatten() });
    }

    const resource = await createResource(req.user.id, parsed.data);
    return res.status(201).json(resource);
  } catch (err) {
    next(err);
  }
});

app.get('/admin/resources/:id/disable-warning', ...requireAdmin, validateParams(idParamSchema), async (req, res, next) => {
  try {
    return res.json(await getResourceDisableWarning(req.params.id));
  } catch (err) {
    next(err);
  }
});

app.post('/admin/resources/:id/disable', ...requireAdmin, validateParams(idParamSchema), async (req, res, next) => {
  try {
    const parsed = disableResourceSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid request', details: parsed.error.flatten() });
    }

    return res.json(
      await disableResource(req.user.id, req.params.id, parsed.data.expectedCount)
    );
  } catch (err) {
    next(err);
  }
});

app.post('/admin/resources/:id/enable', ...requireAdmin, validateParams(idParamSchema), async (req, res, next) => {
  try {
    return res.json(await enableResource(req.user.id, req.params.id));
  } catch (err) {
    next(err);
  }
});

app.patch('/admin/resources/:id', ...requireAdmin, validateParams(idParamSchema), async (req, res, next) => {
  try {
    const parsed = updateResourceSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid request', details: parsed.error.flatten() });
    }

    return res.json(await updateResource(req.user.id, req.params.id, parsed.data));
  } catch (err) {
    next(err);
  }
});

app.get('/admin/teams', ...requireAdmin, async (req, res, next) => {
  try {
    return res.json(await listAdminTeams());
  } catch (err) {
    next(err);
  }
});

app.get('/admin/bookings', ...requireAdmin, async (req, res, next) => {
  try {
    const requestedLimit = Number(req.query.limit);
    const requestedOffset = Number(req.query.offset);
    const limit = Number.isInteger(requestedLimit)
      ? Math.min(Math.max(requestedLimit, 1), 100)
      : 25;
    const offset = Number.isInteger(requestedOffset) ? Math.max(requestedOffset, 0) : 0;
    return res.json(await listAdminBookings({ limit, offset }));
  } catch (err) {
    next(err);
  }
});

app.get('/admin/users', ...requireAdmin, async (req, res, next) => {
  try {
    const requestedLimit = Number(req.query.limit);
    const requestedOffset = Number(req.query.offset);
    const limit = Number.isInteger(requestedLimit)
      ? Math.min(Math.max(requestedLimit, 1), 100)
      : 25;
    const offset = Number.isInteger(requestedOffset) ? Math.max(requestedOffset, 0) : 0;
    return res.json(await listAdminUsers({ limit, offset }));
  } catch (err) {
    next(err);
  }
});

app.patch('/admin/users/:id', ...requireAdmin, validateParams(idParamSchema), async (req, res, next) => {
  try {
    const parsed = updateUserStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid request', details: parsed.error.flatten() });
    }

    return res.json(await updateUserStatus(req.user.id, req.params.id, parsed.data.is_active));
  } catch (err) {
    next(err);
  }
});

app.get('/admin/audit-logs', ...requireAdmin, async (req, res, next) => {
  try {
    const requestedLimit = Number(req.query.limit);
    const requestedOffset = Number(req.query.offset);
    const limit = Number.isInteger(requestedLimit)
      ? Math.min(Math.max(requestedLimit, 1), 100)
      : 25;
    const offset = Number.isInteger(requestedOffset) ? Math.max(requestedOffset, 0) : 0;
    return res.json(await listAdminAuditLogs({ limit, offset }));
  } catch (err) {
    next(err);
  }
});

app.use((req, res) => res.status(404).json({ error: 'Route not found' }));
app.use(errorHandler);

export default app;
