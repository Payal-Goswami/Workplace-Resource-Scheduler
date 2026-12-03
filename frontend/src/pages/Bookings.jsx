import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import AppShell from '../components/AppShell';
import { api } from '../lib/api';

export default function Bookings() {
  const [filter, setFilter] = useState('All');
  const queryClient = useQueryClient();
  const dashboard = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => api('/me/dashboard'),
  });

  const cancelMutation = useMutation({
    mutationFn: (bookingId) => api(`/bookings/${bookingId}/cancel`, { method: 'PATCH' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
  });

  const bookings = dashboard.data?.myBookings || [];
  const filtered = bookings.filter((booking) => {
    if (filter === 'Upcoming') return booking.status === 'CONFIRMED' && new Date(booking.start_time) > new Date();
    if (filter === 'Past') return new Date(booking.start_time) <= new Date();
    if (filter === 'Cancelled') return booking.status === 'CANCELLED';
    return true;
  });

  return (
    <AppShell eyebrow="Schedule" title="My Bookings">
      <div className="filter-tabs" role="tablist">
        {['All', 'Upcoming', 'Past', 'Cancelled'].map((item) => (
          <button
            key={item}
            className={filter === item ? 'active' : ''}
            onClick={() => setFilter(item)}
          >
            {item}
          </button>
        ))}
      </div>

      {dashboard.isLoading && <div className="empty-state">Loading bookings...</div>}
      {dashboard.isError && <div className="error-banner">{dashboard.error.message}</div>}
      <section className="booking-list">
        {filtered.map((booking) => (
          <article className="booking-row" key={booking.id}>
            <div className="booking-date">
              <span>{new Date(booking.start_time).toLocaleDateString(undefined, { month: 'short' })}</span>
              <strong>{new Date(booking.start_time).getDate()}</strong>
            </div>
            <div className="booking-main">
              <h3>
                <Link className="booking-resource-link" to={`/resources/${booking.resource_id}`}>
                  {booking.resource_name}
                </Link>
              </h3>
              <p>
                {new Date(booking.start_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                {' · '}
                {booking.block ? `Block ${booking.block}, Floor ${booking.floor}` : `${booking.attendees} people`}
              </p>
            </div>
            <div className="booking-actions">
              <span className={`status-pill ${booking.status === 'CANCELLED' ? 'cancelled' : ''}`}>
                {booking.status === 'CANCELLED' ? `Cancelled${booking.cancel_reason ? ` · ${booking.cancel_reason.replaceAll('_', ' ').toLowerCase()}` : ''}` : 'Confirmed'}
              </span>
              {booking.status === 'CONFIRMED' && new Date(booking.start_time) > new Date() && (
                <button
                  className="text-button danger"
                  onClick={() => cancelMutation.mutate(booking.id)}
                  disabled={cancelMutation.isPending}
                >
                  Cancel
                </button>
              )}
            </div>
          </article>
        ))}
      </section>
      {filtered.length === 0 && !dashboard.isLoading && (
        <div className="empty-state">
          <h3>No bookings here</h3>
          <p>Your matching reservations will appear in this view.</p>
        </div>
      )}
    </AppShell>
  );
}
