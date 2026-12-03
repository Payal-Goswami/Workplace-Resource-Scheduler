import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import AppShell from '../components/AppShell';
import { api } from '../lib/api';
import { useAuth } from '../auth/AuthProvider';

export default function Dashboard() {
  const navigate = useNavigate();
  const { profile } = useAuth();
  const dashboard = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => api('/me/dashboard'),
  });

  const bookings = dashboard.data?.myBookings || [];

  return (
    <AppShell
      eyebrow="Overview"
      title={`Good afternoon, ${profile?.name?.split(' ')[0] || 'there'}!`}
      actions={<button className="primary-button" onClick={() => navigate('/resources')}>Find a room</button>}
    >
      <section className="welcome-strip">
        <div>
          <p>Workspace update</p>
          <h2>Rooms are ready for today’s plans.</h2>
        </div>
        <div className="metric-row">
          <div><strong>{bookings.length}</strong><span>Your bookings</span></div>
          <div><strong>{dashboard.data?.teamBookings?.length || 0}</strong><span>Team meetings</span></div>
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
        {!dashboard.isLoading && bookings.length === 0 && (
          <div className="empty-state">
            <h3>No bookings yet</h3>
            <p>Choose a room and add your first meeting.</p>
            <button className="secondary-button" onClick={() => navigate('/resources')}>Browse rooms</button>
          </div>
        )}
        <div className="booking-list compact">
          {bookings.slice(0, 5).map((booking) => (
            <article className="booking-row" key={booking.id}>
              <div className="booking-date">
                <span>{new Date(booking.start_time).toLocaleDateString(undefined, { month: 'short' })}</span>
                <strong>{new Date(booking.start_time).getDate()}</strong>
              </div>
              <div className="booking-main">
                <h3>{booking.resource_name || 'Room booking'}</h3>
                <p>{new Date(booking.start_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · {booking.attendees} people</p>
              </div>
              <span className={`status-pill ${booking.status === 'CANCELLED' ? 'cancelled' : ''}`}>{booking.status}</span>
            </article>
          ))}
        </div>
      </section>
    </AppShell>
  );
}
