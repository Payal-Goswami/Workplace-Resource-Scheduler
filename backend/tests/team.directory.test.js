import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../db/pool.js', () => ({
  pool: { query: vi.fn() },
}));

import { pool } from '../db/pool.js';
import { searchUsers } from '../src/modules/teams/teams.service.js';

describe('team directory search permissions', () => {
  beforeEach(() => {
    pool.query.mockReset();
  });

  it('rejects users who are not a current lead before searching the directory', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ is_lead: false }] });

    await expect(searchUsers({ id: 'employee', role: 'EMPLOYEE' }, 'ra'))
      .rejects.toMatchObject({ status: 403 });
    expect(pool.query).toHaveBeenCalledTimes(1);
  });

  it('allows current leads to search with at least two characters', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ is_lead: true }] })
      .mockResolvedValueOnce({ rows: [{ id: 'member', name: 'Ravi' }] });

    await expect(searchUsers({ id: 'lead', role: 'EMPLOYEE' }, 'ra'))
      .resolves.toEqual([{ id: 'member', name: 'Ravi' }]);
  });

  it('allows admins and rejects search strings shorter than two characters', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 'member', name: 'Ravi' }] });
    await expect(searchUsers({ id: 'admin', role: 'FACILITY_ADMIN' }, 'ra'))
      .resolves.toEqual([{ id: 'member', name: 'Ravi' }]);

    await expect(searchUsers({ id: 'admin', role: 'FACILITY_ADMIN' }, 'r'))
      .rejects.toMatchObject({ status: 400 });
  });
});
