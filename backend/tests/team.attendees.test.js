import { describe, expect, it } from 'vitest';
import { validateAttendeeCapacity } from '../src/modules/teams/teams.service.js';

describe('team booking attendee capacity', () => {
  it('allows attendee counts up to room capacity', () => {
    expect(() => validateAttendeeCapacity(20, 20)).not.toThrow();
  });

  it('rejects attendee counts above room capacity with the maximum in the message', () => {
    expect(() => validateAttendeeCapacity(21, 20)).toThrow(
      'Attendee count is too high. Room capacity is 20.'
    );
  });
});
