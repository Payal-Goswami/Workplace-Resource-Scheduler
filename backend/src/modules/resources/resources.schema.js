import { z } from 'zod';
import {
  WORKING_HOURS_END_MINUTES,
  WORKING_HOURS_START_MINUTES,
} from '../../config/workingHours.js';

export const validCalendarDateSchema = z.string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  });

export const resourceAvailabilityQuerySchema = z.object({
  date: validCalendarDateSchema,
});

const timeSchema = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);

function toMinutes(value) {
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}

export const resourceAvailabilityFilterSchema = z.object({
  date: validCalendarDateSchema.optional(),
  startTime: timeSchema.optional(),
  endTime: timeSchema.optional(),
}).superRefine((filter, context) => {
  const values = [filter.date, filter.startTime, filter.endTime];
  if (values.every((value) => value === undefined)) return;
  if (values.some((value) => value === undefined)) {
    context.addIssue({
      code: 'custom',
      message: 'Date, start time, and end time must be provided together',
    });
    return;
  }

  const startMinutes = toMinutes(filter.startTime);
  const endMinutes = toMinutes(filter.endTime);
  const durationMinutes = endMinutes - startMinutes;
  if (
    startMinutes < WORKING_HOURS_START_MINUTES ||
    startMinutes >= WORKING_HOURS_END_MINUTES ||
    endMinutes > WORKING_HOURS_END_MINUTES
  ) {
    context.addIssue({
      code: 'custom',
      message: 'Availability must be within working hours',
    });
  }
  if (
    startMinutes % 30 !== 0 ||
    endMinutes % 30 !== 0 ||
    durationMinutes < 30 ||
    durationMinutes > 240
  ) {
    context.addIssue({
      code: 'custom',
      message: 'Availability must use 30-minute slots and last between 30 minutes and 4 hours',
    });
  }

  const start = new Date(`${filter.date}T${filter.startTime}:00+05:30`);
  if (start <= new Date()) {
    context.addIssue({
      code: 'custom',
      message: 'Availability must start in the future',
    });
  } else if (start.getTime() > Date.now() + 14 * 24 * 60 * 60 * 1000) {
    context.addIssue({
      code: 'custom',
      message: 'Availability cannot be more than 14 days ahead',
    });
  }
});
