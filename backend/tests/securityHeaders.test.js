import { describe, expect, it } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';

describe('HTTP security configuration', () => {
  it('trusts the Render proxy and sends Helmet security headers', async () => {
    expect(app.get('trust proxy')).toBe(1);

    const response = await request(app).get('/health');

    expect(response.status).toBe(200);
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-frame-options']).toBe('SAMEORIGIN');
  });
});
