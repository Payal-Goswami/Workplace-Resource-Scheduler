import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import AppShell from '../components/AppShell';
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
} from '../lib/formatters';

export default function Dashboard() {
  const navigate = useNavigate();
  const { profile } = useAuth();
  const dashboard = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => api('/me/dashboard'),
  });

  const bookings = dashboard.data?.myBookings || [];
  const teamBookings = dashboard.data?.teamBookings || [];
  const now = Date.now();
  const upcomingBookings = bookings
    .filter((booking) => ['UPCOMING', 'IN_PROGRESS'].includes(getBookingStatus(booking, now)))
    .sort((a, b) => new Date(a.start_time) - new Date(b.start_time));
  const pastOrCancelledBookings = bookings
    .filter((booking) => ['PAST', 'CANCELLED'].includes(getBookingStatus(booking, now)))
    .sort((a, b) => new Date(b.start_time) - new Date(a.start_time));
  const upcomingTeamBookings = teamBookings
    .filter((booking) => ['UPCOMING', 'IN_PROGRESS'].includes(getBookingStatus(booking, now)))
    .sort((a, b) => new Date(a.start_time) - new Date(b.start_time));
  const pastOrCancelledTeamBookings = teamBookings
    .filter((booking) => ['PAST', 'CANCELLED'].includes(getBookingStatus(booking, now)))
    .sort((a, b) => new Date(b.start_time) - new Date(a.start_time));
  const indiaHour = Number(new Intl.DateTimeFormat('en', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    hourCycle: 'h23',
  }).format(new Date()));
  const greeting = indiaHour < 12 ? 'Good morning' : indiaHour < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <AppShell
      eyebrow="Overview"
      title={`${greeting}, ${profile?.name?.split(' ')[0] || 'there'}!`}
      actions={<button className="primary-button" onClick={() => navigate('/resources')}>Find a room</button>}
    >
      <section className="welcome-strip">
        <div>
          <p>Workspace update</p>
          <h2>Rooms are ready for today’s plans.</h2>
        </div>
        <div className="metric-row">
          <div><strong>{upcomingBookings.length}</strong><span>Upcoming bookings</span></div>
          <div><strong>{upcomingTeamBookings.length}</strong><span>Upcoming team meetings</span></div>
        </div>
      </section>

      <section className="section-block">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Schedule</p>
            <h2>Upcoming bookings</h2>
          </div>
          <button className="text-button" onClick={() => navigate('/bookings')}>View all</button>
        </div>
        {dashboard.isLoading && <div className="empty-state">Loading schedule...</div>}
        {!dashboard.isLoading && upcomingBookings.length === 0 && (
          <div className="empty-state">
            <h3>No upcoming bookings</h3>
            <p>Choose a room and reserve a time for your next meeting.</p>
            <button className="secondary-button" onClick={() => navigate('/resources')}>Browse rooms</button>
          </div>
        )}
        <div className="booking-list compact">
          {upcomingBookings.slice(0, 5).map((booking) => {
            const dateParts = formatIndiaDateParts(booking.start_time);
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
                    {booking.resource_name || 'Room booking'}
                  </Link>
                </h3>
                <p>{formatIndiaDateTime(booking.start_time)} – {formatIndiaTime(booking.end_time)} · {booking.attendees} people</p>
                <p>{formatResourceLocation(booking)}</p>
              </div>
              <span className="status-pill">{formatBookingStatus(booking, now)}</span>
            </article>
            );
          })}
        </div>
      </section>

      <section className="section-block">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Team schedule</p>
            <h2>Upcoming team bookings</h2>
          </div>
        </div>
        {upcomingTeamBookings.length === 0 ? (
          <div className="empty-state"><p>No team bookings are visible for your membership period.</p></div>
        ) : (
          <div className="booking-list compact">
            {upcomingTeamBookings.slice(0, 5).map((booking) => {
              const dateParts = formatIndiaDateParts(booking.start_time);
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
                <span className="status-pill">{formatBookingStatus(booking, now)}</span>
              </article>
              );
            })}
          </div>
        )}
        <div className="load-more-row">
          <button className="text-button" onClick={() => navigate('/bookings')}>View all team bookings</button>
        </div>
      </section>

      {pastOrCancelledBookings.length > 0 && (
        <section className="section-block">
          <div className="section-heading">
            <div><p className="eyebrow">History</p><h2>Past &amp; cancelled bookings</h2></div>
          </div>
          <div className="booking-list compact">
            {pastOrCancelledBookings.slice(0, 5).map((booking) => {
              const dateParts = formatIndiaDateParts(booking.start_time);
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
                    <p>{formatIndiaDateTime(booking.start_time)} – {formatIndiaTime(booking.end_time)} · {booking.attendees} people</p>
                    <p>{formatResourceLocation(booking)}</p>
                  </div>
                  <span className={`status-pill ${booking.status === 'CANCELLED' ? 'cancelled' : ''}`}>
                    {formatBookingStatus(booking, now)}
                  </span>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {pastOrCancelledTeamBookings.length > 0 && (
        <section className="section-block">
          <div className="section-heading">
            <div><p className="eyebrow">Team history</p><h2>Past &amp; cancelled team bookings</h2></div>
          </div>
          <div className="booking-list compact">
            {pastOrCancelledTeamBookings.slice(0, 5).map((booking) => {
              const dateParts = formatIndiaDateParts(booking.start_time);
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
                  <span className={`status-pill ${booking.status === 'CANCELLED' ? 'cancelled' : ''}`}>
                    {formatBookingStatus(booking, now)}
                  </span>
                </article>
              );
            })}
          </div>
        </section>
      )}
    </AppShell>
  );
}
