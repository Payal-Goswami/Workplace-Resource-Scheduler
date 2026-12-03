import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import AppShell from '../components/AppShell';
import { api } from '../lib/api';
import { useAuth } from '../auth/AuthProvider';

function getTodayInIndia() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export default function ResourceDetail() {
  const { id } = useParams();
  const queryClient = useQueryClient();
  const { profile } = useAuth();
  const [date, setDate] = useState(getTodayInIndia);
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [selectedEndTime, setSelectedEndTime] = useState('');
  const [bookingOpen, setBookingOpen] = useState(false);
  const [bookingType, setBookingType] = useState('PERSONAL');
  const [attendees, setAttendees] = useState(1);
  const [teamId, setTeamId] = useState('');
  const [message, setMessage] = useState('');

  const resource = useQuery({
    queryKey: ['resource', id, date],
    queryFn: () => api(`/resources/${id}/availability?date=${date}`),
  });

  const teams = useQuery({
    queryKey: ['teams'],
    queryFn: () => api('/teams/my'),
  });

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

  const bookingMutation = useMutation({
    mutationFn: (body) => api('/bookings', {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'Idempotency-Key': crypto.randomUUID() },
    }),
    onSuccess: () => {
      setMessage('Your booking is confirmed.');
      setBookingOpen(false);
      queryClient.invalidateQueries({ queryKey: ['resource', id] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (error) => {
      setMessage(error.status === 409 ? 'This slot is already booked. Please choose another time.' : error.message);
      queryClient.invalidateQueries({ queryKey: ['resource', id] });
    },
  });

  const fallback =
    'https://images.unsplash.com/photo-1497366754035-f200968a6e72?auto=format&fit=crop&w=1200&q=80';

  function openBooking(slot) {
    setSelectedSlot(slot);
    setSelectedEndTime(slot.end);
    setMessage('');
    setBookingOpen(true);
  }

  function submitBooking(event) {
    event.preventDefault();
    if (!selectedSlot) return;
    bookingMutation.mutate({
      resourceId: id,
      startTime: selectedSlot.start,
      endTime: selectedEndTime,
      attendees,
      bookingType,
      ...(bookingType === 'TEAM' ? { teamId } : {}),
    });
  }

  const visibleSlots = useMemo(() => slots, [slots]);

  return (
    <AppShell eyebrow="Room details" title={resource.data?.name || 'Resource availability'}>
      <section className="detail-layout">
        <article className="detail-card">
          <img
            className="detail-image"
            src={fallback}
            alt=""
            width="1200"
            height="700"
            loading="lazy"
          />
          <div className="detail-card-body">
            <p className="eyebrow">Room availability</p>
            <h2>{resource.data?.name || 'Workspace'}</h2>
            {resource.isLoading && <p>Loading availability...</p>}
            {resource.isError && <div className="error-banner">{resource.error.message}</div>}
            {resource.data?.available === false && (
              <div className="error-banner">This resource is currently unavailable.</div>
            )}

            <label className="date-field">
              <span>Choose date</span>
              <input
                type="date"
                value={date}
                onChange={(event) => {
                  setSelectedSlot(null);
                  setDate(event.target.value);
                }}
              />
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
                  disabled={!free}
                  onClick={() => openBooking(slot)}
                >
                  <strong>{new Date(slot.start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })}</strong>
                  <span>
                    {slot.status === 'OWN'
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
          <form className="booking-modal" onSubmit={submitBooking}>
            <div className="modal-heading">
              <div>
                <p className="eyebrow">New reservation</p>
                <h2>Book this room</h2>
              </div>
              <button type="button" className="icon-button" onClick={() => setBookingOpen(false)}>×</button>
            </div>
            <label>
              Booking type
              <select value={bookingType} onChange={(event) => setBookingType(event.target.value)}>
                <option value="PERSONAL">Personal</option>
                <option value="GROUP_EVENT">Group Event</option>
                {(profile?.role === 'FACILITY_ADMIN' || bookingType === 'TEAM') && <option value="TEAM">Team</option>}
              </select>
            </label>
            {bookingType === 'TEAM' && (
              <label>
                Team
                <select value={teamId} onChange={(event) => setTeamId(event.target.value)} required>
                  <option value="">Select a team</option>
                  {(teams.data || []).map((team) => <option value={team.id} key={team.id}>{team.name}</option>)}
                </select>
              </label>
            )}
            <label>
              Attendees
              <input type="number" min="1" value={attendees} onChange={(event) => setAttendees(Number(event.target.value))} />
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
