import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import AppShell from '../components/AppShell';
import ConfirmDialog from '../components/ConfirmDialog';
import { api } from '../lib/api';
import { useAuth } from '../auth/AuthProvider';
import {
  formatBookingStatus,
  formatIndiaDateParts,
  formatIndiaDateTime,
  formatIndiaTime,
  formatResourceLocation,
  getIndiaDate,
  getBookingStatus,
  getTodayInIndia,
} from '../lib/formatters';

export default function Bookings() {
  const navigate = useNavigate();
  const { profile } = useAuth();
  const [filter, setFilter] = useState('All');
  const [actionError, setActionError] = useState('');
  const [pendingCancellation, setPendingCancellation] = useState(null);
  const queryClient = useQueryClient();
  const dashboard = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => api('/me/dashboard'),
  });
  const teams = useQuery({
    queryKey: ['teams'],
    queryFn: () => api(profile?.role === 'FACILITY_ADMIN' ? '/admin/teams' : '/teams/lead'),
    enabled: Boolean(profile),
  });

  const cancelMutation = useMutation({
    mutationFn: (bookingId) => api(`/bookings/${bookingId}/cancel`, { method: 'PATCH' }),
    onSuccess: () => {
      setActionError('');
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['resource'] });
    },
    onError: (error) => setActionError(error.message),
  });

  const bookings = dashboard.data?.myBookings || [];
  const teamBookings = dashboard.data?.teamBookings || [];
  const matchesFilter = (booking) => {
    const status = getBookingStatus(booking);
    if (filter === 'Upcoming') return status === 'UPCOMING' || status === 'IN_PROGRESS';
    if (filter === 'Past') return status === 'PAST';
    if (filter === 'Cancelled') return status === 'CANCELLED';
    return true;
  };
  const filtered = bookings.filter(matchesFilter);
  const filteredTeamBookings = teamBookings.filter(matchesFilter);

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
      {actionError && <div className="error-banner" role="alert">{actionError}</div>}
      <section className="booking-list">
        {filtered.map((booking) => {
          const dateParts = formatIndiaDateParts(booking.start_time);
          const canCancel =
            booking.status === 'CONFIRMED' &&
            new Date(booking.start_time) > new Date() &&
            (profile?.role === 'FACILITY_ADMIN' ||
              (booking.booking_type === 'TEAM'
                ? booking.lead_user_id === profile?.id
                : booking.created_by === profile?.id));
          return (
          <article className="booking-row" key={booking.id}>
            <div className="booking-date">
              <span>{dateParts.month}</span>
              <strong>{dateParts.day}</strong>
            </div>
            <div className="booking-main">
              <h3>
                <Link
                  className="booking-resource-link"
                  to={`/resources/${booking.resource_id}?date=${getIndiaDate(booking.start_time)}`}
                >
                  {booking.resource_name}
                </Link>
              </h3>
              <p>
                {formatIndiaDateTime(booking.start_time)} – {formatIndiaTime(booking.end_time)}
                {' · '}{booking.attendees} people
              </p>
              <p>{formatResourceLocation(booking)}</p>
            </div>
            <div className="booking-actions">
              <span className={`status-pill ${getBookingStatus(booking) === 'CANCELLED' ? 'cancelled' : ''}`}>
                {formatBookingStatus(booking)}
              </span>
              {canCancel && (
                <button
                  className="text-button danger"
                  onClick={() => {
                    setActionError('');
                    setPendingCancellation(booking);
                  }}
                  disabled={cancelMutation.isPending}
                >
                  Cancel
                </button>
              )}
              {booking.status === 'CANCELLED' && (
                <button
                  className="text-button"
                  onClick={() => {
                    const start = new Date(booking.start_time);
                    const end = new Date(booking.end_time);
                    const durationMinutes = (end - start) / 60000;
                    const originalDate = getIndiaDate(start);
                    const date = originalDate >= getTodayInIndia() ? originalDate : getTodayInIndia();
                    let rebookNotice = '';
                    const params = new URLSearchParams({
                      date,
                      attendees: String(booking.attendees),
                      duration: String(durationMinutes),
                    });
                    if (booking.booking_type === 'TEAM') {
                      if (teams.isError) {
                        setActionError(teams.error.message || 'Could not verify your team access. Please try again.');
                        return;
                      }
                      const currentLeadTeam = (teams.data || []).some(
                        (team) => team.id === booking.team_id && !team.deleted_at
                      );
                      if (currentLeadTeam) {
                        params.set('bookingType', 'TEAM');
                        params.set('teamId', booking.team_id);
                      } else {
                        params.set('bookingType', 'PERSONAL');
                        rebookNotice = 'team_unavailable';
                      }
                    } else {
                      params.set('bookingType', booking.booking_type);
                    }
                    if (rebookNotice) params.set('rebookNotice', rebookNotice);
                    navigate(`/resources/${booking.resource_id}?${params.toString()}`);
                  }}
                  disabled={booking.booking_type === 'TEAM' && teams.isLoading}
                >
                  {booking.booking_type === 'TEAM' && teams.isLoading ? 'Checking team...' : 'Rebook'}
                </button>
              )}
            </div>
          </article>
          );
        })}
      </section>
      {filtered.length === 0 && !dashboard.isLoading && (
        <div className="empty-state">
          <h3>No bookings here</h3>
          <p>Your matching reservations will appear in this view.</p>
        </div>
      )}

      <section className="section-block">
        <div className="section-heading">
          <div><p className="eyebrow">Shared schedule</p><h2>Team bookings</h2></div>
        </div>
        {filteredTeamBookings.length === 0 ? (
          <div className="empty-state"><p>No matching team bookings are visible for your membership period.</p></div>
        ) : (
          <div className="booking-list">
            {filteredTeamBookings.map((booking) => {
              const dateParts = formatIndiaDateParts(booking.start_time);
              const canCancel =
                booking.status === 'CONFIRMED' &&
                new Date(booking.start_time) > new Date() &&
                (booking.lead_user_id === profile?.id || profile?.role === 'FACILITY_ADMIN');
              return (
                <article className="booking-row" key={booking.id}>
                  <div className="booking-date">
                    <span>{dateParts.month}</span>
                    <strong>{dateParts.day}</strong>
                  </div>
                  <div className="booking-main">
                    <h3>
                      <Link
                        className="booking-resource-link"
                        to={`/resources/${booking.resource_id}?date=${getIndiaDate(booking.start_time)}`}
                      >
                        {booking.resource_name}
                      </Link>
                    </h3>
                    <p>{booking.team_name} · {formatIndiaDateTime(booking.start_time)} – {formatIndiaTime(booking.end_time)} · {booking.attendees} people</p>
                    <p>{formatResourceLocation(booking)}</p>
                  </div>
                  <div className="booking-actions">
                    <span className={`status-pill ${getBookingStatus(booking) === 'CANCELLED' ? 'cancelled' : ''}`}>
                      {formatBookingStatus(booking)}
                    </span>
                    {canCancel && (
                      <button
                        className="text-button danger"
                        disabled={cancelMutation.isPending}
                        onClick={() => {
                          setActionError('');
                          setPendingCancellation(booking);
                        }}
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
      <ConfirmDialog
        isOpen={Boolean(pendingCancellation)}
        title="Cancel this booking?"
        message={pendingCancellation
          ? `Cancel your booking at ${pendingCancellation.resource_name}? This will release the room for that time.`
          : ''}
        confirmLabel="Cancel booking"
        onCancel={() => setPendingCancellation(null)}
        onConfirm={() => {
          if (!pendingCancellation) return;
          cancelMutation.mutate(pendingCancellation.id);
          setPendingCancellation(null);
        }}
      />
    </AppShell>
  );
}
