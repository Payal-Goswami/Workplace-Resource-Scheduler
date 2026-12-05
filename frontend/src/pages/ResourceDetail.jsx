import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, useSearchParams } from 'react-router-dom';
import AppShell from '../components/AppShell';
import { useAccessibleDialog } from '../hooks/useAccessibleDialog';
import { api } from '../lib/api';
import { useAuth } from '../auth/AuthProvider';
import { getIndiaDate, getTodayInIndia } from '../lib/formatters';

function createIdempotencyKey() {
  const cryptoApi = globalThis.crypto;
  if (typeof cryptoApi?.randomUUID === 'function') return cryptoApi.randomUUID();

  if (typeof cryptoApi?.getRandomValues === 'function') {
    const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
    return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  }

  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export default function ResourceDetail() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { profile } = useAuth();
  const idempotencyRequest = useRef(null);
  const bookingDialogRef = useRef(null);
  const [date, setDate] = useState(() => searchParams.get('date') || getTodayInIndia());
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [selectedEndTime, setSelectedEndTime] = useState('');
  const [bookingOpen, setBookingOpen] = useState(false);
  const requestedType = searchParams.get('bookingType');
  const [bookingType, setBookingType] = useState(
    requestedType === 'GROUP_EVENT' && profile?.role !== 'FACILITY_ADMIN'
      ? 'PERSONAL'
      : ['PERSONAL', 'TEAM', 'GROUP_EVENT'].includes(requestedType) ? requestedType : 'PERSONAL'
  );
  const [attendees, setAttendees] = useState(() => Number(searchParams.get('attendees')) || 1);
  const [teamId, setTeamId] = useState(() => searchParams.get('teamId') || '');
  const [message, setMessage] = useState(() =>
    searchParams.get('rebookNotice') === 'team_unavailable'
      ? 'Your previous team is no longer available to you as its current lead. Booking type has been changed to Personal.'
      : requestedType === 'GROUP_EVENT' && profile?.role !== 'FACILITY_ADMIN'
        ? 'Group events can only be booked by facility admins. Booking type has been changed to Personal.'
      : ''
  );
  const [imageFailed, setImageFailed] = useState(false);

  const resource = useQuery({
    queryKey: ['resource', id, date],
    queryFn: () => api(`/resources/${id}/availability?date=${date}`),
  });
  const maxBookingDate = getIndiaDate(Date.now() + 14 * 24 * 60 * 60 * 1000);
  useAccessibleDialog(bookingOpen, bookingDialogRef, () => setBookingOpen(false));

  const teams = useQuery({
    queryKey: ['teams'],
    queryFn: () => api(profile?.role === 'FACILITY_ADMIN' ? '/admin/teams' : '/teams/lead'),
    enabled: Boolean(profile),
  });
  const bookableTeams = (teams.data || []).filter((team) => !team.deleted_at);
  const isAdmin = profile?.role === 'FACILITY_ADMIN';
  const adminOnlyRoom = Boolean(resource.data?.admin_booking_only);
  const canBookResource = !adminOnlyRoom || isAdmin;

  const slots = resource.data?.slots || [];
  const endTimeOptions = useMemo(() => {
    if (!selectedSlot) return [];

    const startIndex = slots.findIndex((slot) => slot.start === selectedSlot.start);
    if (startIndex < 0) return [];

    const options = [];
    for (let index = startIndex; index < slots.length; index += 1) {
      const slot = slots[index];
      if (slot.status !== 'FREE') break;

      const durationMinutes =
        (new Date(slot.end).getTime() - new Date(selectedSlot.start).getTime()) / 60000;
      if (durationMinutes > 240) break;

      options.push({ value: slot.end, durationMinutes });
    }

    return options;
  }, [selectedSlot, slots]);

  useEffect(() => {
    if (!selectedSlot || endTimeOptions.length === 0) return;
    if (endTimeOptions.some((option) => option.value === selectedEndTime)) return;

    const requestedDuration = Number(searchParams.get('duration'));
    const preferredOption = requestedDuration
      ? endTimeOptions.find((option) => option.durationMinutes === requestedDuration)
      : null;
    setSelectedEndTime((preferredOption || endTimeOptions[0]).value);
  }, [selectedSlot, endTimeOptions, selectedEndTime, searchParams]);

  const bookingMutation = useMutation({
    mutationFn: ({ body, idempotencyKey }) => api('/bookings', {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'Idempotency-Key': idempotencyKey },
    }),
    onSuccess: () => {
      idempotencyRequest.current = null;
      setMessage('Your booking is confirmed.');
      setBookingOpen(false);
      queryClient.invalidateQueries({ queryKey: ['resource'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (error) => {
      if (error.status && error.status < 500) idempotencyRequest.current = null;
      setMessage(error.status === 409 ? 'This slot is already booked. Please choose another time.' : error.message);
      queryClient.invalidateQueries({ queryKey: ['resource'] });
    },
  });

  const fallback =
    'https://images.unsplash.com/photo-1497366754035-f200968a6e72?auto=format&fit=crop&w=1200&q=80';

  function openBooking(slot) {
    if (!canBookResource) return;
    setSelectedSlot(slot);
    const duration = Number(searchParams.get('duration'));
    if (duration && duration >= 30) {
      const start = new Date(slot.start).getTime();
      setSelectedEndTime(new Date(start + duration * 60000).toISOString());
    } else {
      setSelectedEndTime(slot.end);
    }
    setMessage('');
    setBookingOpen(true);
  }

  function submitBooking(event) {
    event.preventDefault();
    if (!selectedSlot) return;
    if (!canBookResource) {
      setMessage('This room can only be booked by a facility admin.');
      return;
    }
    if (!Number.isInteger(attendees) || attendees < 1) {
      setMessage('Attendee count must be at least 1.');
      return;
    }
    if (attendees > resource.data?.capacity) {
      setMessage(`Attendee count is too high. Room capacity is ${resource.data.capacity}.`);
      return;
    }
    if (!endTimeOptions.some((option) => option.value === selectedEndTime)) {
      setMessage('Please choose an end time that is still available.');
      return;
    }
    const body = {
      resourceId: id,
      startTime: selectedSlot.start,
      endTime: selectedEndTime,
      attendees,
      bookingType,
      ...(bookingType === 'TEAM' ? { teamId } : {}),
    };
    const signature = JSON.stringify(body);
    if (idempotencyRequest.current?.signature !== signature) {
      idempotencyRequest.current = { signature, key: createIdempotencyKey() };
    }
    bookingMutation.mutate({
      body,
      idempotencyKey: idempotencyRequest.current.key,
    });
  }

  const visibleSlots = useMemo(() => slots, [slots]);

  return (
    <AppShell eyebrow="Room details" title={resource.data?.name || 'Resource availability'}>
      <section className="detail-layout">
        <article className="detail-card">
          <img
            className="detail-image"
            src={!imageFailed && resource.data?.image_path ? resource.data.image_path : fallback}
            alt=""
            width="1200"
            height="700"
            loading="lazy"
            onError={() => setImageFailed(true)}
          />
          <div className="detail-card-body">
            <p className="eyebrow">Room availability</p>
            <h2>{resource.data?.name || (resource.isLoading ? 'Loading resource...' : 'Resource unavailable')}</h2>
            {adminOnlyRoom && (
              <span className="status-pill admin-only-badge">Admin booking only</span>
            )}
            {resource.data?.name && (
              <div className="resource-meta">
                <span>{resource.data.block ? `Block ${resource.data.block}, Floor ${resource.data.floor}, Room ${resource.data.room_number}` : 'Location unavailable'}</span>
                <span>{resource.data.capacity} people capacity</span>
              </div>
            )}
            {resource.isLoading && <p>Loading availability...</p>}
            {resource.isError && <div className="error-banner">{resource.error.message}</div>}
            {resource.data?.available === false && (
              <div className="error-banner">This resource is currently unavailable.</div>
            )}
            {adminOnlyRoom && !isAdmin && (
              <p className="helper-text" role="status">
                Only facility admins can book this room.
              </p>
            )}

            <label className="date-field">
              <span>Choose date</span>
              <input
                type="date"
                value={date}
                min={getTodayInIndia()}
                max={maxBookingDate}
                onChange={(event) => {
                  setSelectedSlot(null);
                  setMessage('');
                  setDate(event.target.value);
                }}
              />
              <span className="helper-text">Bookings open up to 14 days ahead.</span>
            </label>
          </div>
        </article>

        <aside className="availability-card">
          <div className="availability-heading">
            <div>
              <p className="eyebrow">Availability</p>
              <h2>{new Date(`${date}T12:00:00+05:30`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'Asia/Kolkata' })}</h2>
            </div>
            <div className="legend">
              <span><i className="free-dot" /> Free</span>
              <span><i className="busy-dot" /> Booked</span>
            </div>
          </div>
          <div className="slot-grid">
            {visibleSlots.map((slot) => {
              const free = slot.status === 'FREE';
              const isSelected =
                selectedSlot &&
                slot.start >= selectedSlot.start &&
                slot.end <= selectedEndTime;
              return (
                <button
                  key={slot.start}
                  className={`slot-button ${slot.status.toLowerCase()} ${isSelected ? 'selected' : ''}`}
                  disabled={!free || !canBookResource}
                  title={free && !canBookResource ? 'Admin booking only' : undefined}
                  onClick={() => openBooking(slot)}
                >
                  <strong>{new Date(slot.start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })}</strong>
                  <span>
                    {free && !canBookResource
                      ? 'Admin only'
                      : slot.status === 'OWN'
                      ? 'Your booking'
                      : slot.status.charAt(0) + slot.status.slice(1).toLowerCase()}
                  </span>
                </button>
              );
            })}
          </div>
          {message && <div className={message.includes('confirmed') ? 'success-banner' : 'error-banner'}>{message}</div>}
        </aside>
      </section>

      {bookingOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setBookingOpen(false);
        }}>
          <form
            ref={bookingDialogRef}
            className="booking-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="booking-dialog-title"
            tabIndex="-1"
            onSubmit={submitBooking}
          >
            <div className="modal-heading">
              <div>
                <p className="eyebrow">New reservation</p>
                <h2 id="booking-dialog-title">Book this room</h2>
              </div>
              <button type="button" className="icon-button" aria-label="Close booking dialog" onClick={() => setBookingOpen(false)}>×</button>
            </div>
            <label>
              Booking type
              <select value={bookingType} onChange={(event) => setBookingType(event.target.value)}>
                <option value="PERSONAL">Personal</option>
                {profile?.role === 'FACILITY_ADMIN' && (
                  <option value="GROUP_EVENT">Group Event</option>
                )}
                {((isAdmin || bookableTeams.length > 0) && canBookResource) && (
                  <option value="TEAM">Team (notifies team members)</option>
                )}
              </select>
            </label>
            {bookingType === 'TEAM' && (
              <label>
                Team
                <select value={teamId} onChange={(event) => setTeamId(event.target.value)} required>
                  <option value="">Select a team</option>
                  {bookableTeams.map((team) => <option value={team.id} key={team.id}>{team.name}</option>)}
                </select>
              </label>
            )}
            <label>
              Attendees
              <input
                type="number"
                min="1"
                max={resource.data?.capacity}
                value={attendees}
                onChange={(event) => setAttendees(Number(event.target.value))}
              />
              {resource.data?.capacity && <span className="helper-text">Capacity: {resource.data.capacity} people</span>}
            </label>
            <label>
              End time
              <select
                value={selectedEndTime}
                onChange={(event) => setSelectedEndTime(event.target.value)}
              >
                {endTimeOptions.map((option) => (
                  <option value={option.value} key={option.value}>
                    {new Date(option.value).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                      timeZone: 'Asia/Kolkata',
                    })} ({option.durationMinutes} min)
                  </option>
                ))}
              </select>
            </label>
            <div className="time-summary">
              <span>{new Date(selectedSlot.start).toLocaleDateString([], { timeZone: 'Asia/Kolkata' })}</span>
              <strong>
                {new Date(selectedSlot.start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })}
                {' – '}
                {new Date(selectedEndTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })}
              </strong>
            </div>
            {message && <div className="error-banner">{message}</div>}
            <div className="modal-actions">
              <button type="button" className="secondary-button" onClick={() => setBookingOpen(false)}>Cancel</button>
              <button type="submit" className="primary-button" disabled={bookingMutation.isPending}>
                {bookingMutation.isPending ? 'Booking...' : 'Confirm booking'}
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
