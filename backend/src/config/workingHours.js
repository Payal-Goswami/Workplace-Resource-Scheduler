function parseTime(value, fallback, settingName) {
  const configured = value || fallback;
  const match = /^([01]\d|2[0-3]):([03]0)$/.exec(configured);
  if (!match) {
    throw new Error(`${settingName} must be an HH:00 or HH:30 time`);
  }
  return Number(match[1]) * 60 + Number(match[2]);
}

export const WORKING_HOURS_START_MINUTES = parseTime(
  process.env.WORKING_HOURS_START,
  '09:00',
  'WORKING_HOURS_START'
);
export const WORKING_HOURS_END_MINUTES = parseTime(
  process.env.WORKING_HOURS_END,
  '18:00',
  'WORKING_HOURS_END'
);

if (WORKING_HOURS_START_MINUTES >= WORKING_HOURS_END_MINUTES) {
  throw new Error('WORKING_HOURS_START must be earlier than WORKING_HOURS_END');
}
