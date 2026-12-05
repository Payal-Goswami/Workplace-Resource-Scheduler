import { describe, expect, it } from 'vitest';
import { canCancelBooking, validateSlotTime } from '../src/modules/bookings/bookings.service.js';
import { createBookingSchema } from '../src/modules/bookings/bookings.schema.js';

function futureIso(days, hourUtc, minuteUtc = 0) {
  const date = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  date.setUTCHours(hourUtc, minuteUtc, 0, 0);
  return date.toISOString();
}

describe('booking validation', () => {
  it('accepts a 30-minute slot within working hours', () => {
    expect(() =>
      validateSlotTime(futureIso(1, 3, 30), futureIso(1, 4, 0))
    ).not.toThrow();
  });

  describe('booking cancellation permissions', () => {
    const lead = { id: 'current-lead', role: 'EMPLOYEE' };
    const creator = { id: 'original-creator', role: 'EMPLOYEE' };
    const member = { id: 'team-member', role: 'EMPLOYEE' };
    const teamBooking = {
      booking_type: 'TEAM',
      created_by: creator.id,
      lead_user_id: lead.id,
    };

    it('allows the current team lead to cancel even when they did not create the booking', () => {
      expect(canCancelBooking(lead, teamBooking)).toBe(true);
    });

    it('denies the original creator after they are no longer the team lead', () => {
      expect(canCancelBooking(creator, teamBooking)).toBe(false);
    });

    it('denies a team member and keeps Group Event cancellation with its creator', () => {
      expect(canCancelBooking(member, teamBooking)).toBe(false);
      expect(canCancelBooking(creator, { ...teamBooking, booking_type: 'GROUP_EVENT' })).toBe(true);
      expect(canCancelBooking(lead, { ...teamBooking, booking_type: 'GROUP_EVENT' })).toBe(false);
    });

    it('allows a facility admin to cancel any booking', () => {
      expect(canCancelBooking({ id: 'admin', role: 'FACILITY_ADMIN' }, teamBooking)).toBe(true);
    });
  });

  it('rejects past bookings', () => {
    const past = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const end = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    expect(() => validateSlotTime(past, end)).toThrow();
  });

  it('rejects durations outside 30 minutes to 4 hours', () => {
    expect(() =>
      validateSlotTime(futureIso(1, 3, 30), futureIso(1, 4, 30))
    ).not.toThrow();
    expect(() =>
      validateSlotTime(futureIso(1, 3, 30), futureIso(1, 3, 45))
    ).toThrow();
  });

  it('rejects non-30-minute boundaries', () => {
    expect(() =>
      validateSlotTime(futureIso(1, 3, 15), futureIso(1, 3, 45))
    ).toThrow();
  });

  it('validates booking request shape', () => {
    const parsed = createBookingSchema.safeParse({
      resourceId: '11111111-1111-4111-8111-111111111111',
      startTime: futureIso(1, 3, 30),
      endTime: futureIso(1, 4, 0),
      attendees: 4,
      bookingType: 'PERSONAL',
    });
    expect(parsed.success).toBe(true);
  });
});
