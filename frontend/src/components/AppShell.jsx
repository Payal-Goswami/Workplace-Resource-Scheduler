import { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import { api } from '../lib/api';
import { formatCancelReason } from '../lib/formatters';

const iconMap = {
  overview: '▦',
  resources: '◇',
  bookings: '▣',
  teams: '♧',
  admin: '⚙',
};

export default function AppShell({ title, eyebrow, actions, children }) {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [updatesOpen, setUpdatesOpen] = useState(false);
  const [menuMessage, setMenuMessage] = useState('');

  const updates = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => api('/me/dashboard'),
    enabled: updatesOpen,
  });

  async function signOut() {
    const { error } = await supabase.auth.signOut();
    if (error) {
      setMenuMessage(error.message);
      return;
    }
    navigate('/login');
  }

  const myBookings = updates.data?.myBookings || [];
  const teamBookings = updates.data?.teamBookings || [];
  const recentUpdates = [
    ...myBookings
      .filter((booking) => booking.status === 'CANCELLED')
      .slice(0, 3)
      .map((booking) => ({
        title: 'Booking cancelled',
        detail: `${booking.resource_name} · ${formatCancelReason(booking.effective_cancel_reason || booking.cancel_reason)}`,
      })),
    ...teamBookings
      .filter((booking) => booking.status === 'CANCELLED')
      .slice(0, 3)
      .map((booking) => ({
        title: 'Team booking cancelled',
        detail: `${booking.resource_name} · ${formatCancelReason(booking.effective_cancel_reason || booking.cancel_reason)}`,
      })),
    ...myBookings
      .filter((booking) => booking.status === 'CONFIRMED' && new Date(booking.start_time) > new Date())
      .sort((a, b) => new Date(a.start_time) - new Date(b.start_time))
      .slice(0, 3)
      .map((booking) => ({
        title: 'Upcoming booking',
        detail: `${booking.resource_name} · ${new Date(booking.start_time).toLocaleString([], { timeZone: 'Asia/Kolkata' })}`,
      })),
  ].slice(0, 5);

  const links = [
    { to: '/dashboard', label: 'Overview', icon: 'overview' },
    { to: '/resources', label: 'Resources', icon: 'resources' },
    { to: '/bookings', label: 'My Bookings', icon: 'bookings' },
    { to: '/teams', label: 'Teams', icon: 'teams' },
  ];

  if (profile?.role === 'FACILITY_ADMIN') {
    links.push({ to: '/admin', label: 'Admin', icon: 'admin' });
  }

  return (
    <div className={`app-shell ${sidebarOpen ? '' : 'sidebar-collapsed'}`}>
      <aside className="sidebar">
        <div className="sidebar-heading">
          <button className="brand" onClick={() => navigate('/dashboard')}>
            <span className="brand-mark">W</span>
            <span>Workplace Room Booking System</span>
          </button>
          <button
            className="sidebar-close"
            aria-label="Close sidebar"
            title="Close sidebar"
            onClick={() => setSidebarOpen(false)}
          >
            ×
          </button>
        </div>
        <nav className="side-nav" aria-label="Main navigation">
          {links.map((link) => (
            <NavLink
              key={link.to}
              to={link.to}
              className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
            >
              <span className="nav-icon">{iconMap[link.icon]}</span>
              <span>{link.label}</span>
            </NavLink>
          ))}
        </nav>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="topbar-title">
            {!sidebarOpen && (
              <button
                className="icon-button sidebar-open"
                aria-label="Open sidebar"
                title="Open sidebar"
                onClick={() => setSidebarOpen(true)}
              >
                ☰
              </button>
            )}
            <div>
              {eyebrow && <p className="eyebrow">{eyebrow}</p>}
              <h1>{title}</h1>
            </div>
          </div>
          <div className="topbar-actions">
            {actions}
            <div className="topbar-menu-wrap">
              <button
                className="icon-button"
                aria-label="Updates"
                aria-expanded={updatesOpen}
                title="Updates"
                onClick={() => {
                  setUpdatesOpen(!updatesOpen);
                  setProfileMenuOpen(false);
                }}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
                </svg>
              </button>
              {updatesOpen && (
                <div className="topbar-popover updates-popover">
                  <div className="popover-heading">
                    <strong>Updates</strong>
                    <button className="popover-link" onClick={() => navigate('/bookings')}>My bookings</button>
                  </div>
                  {updates.isLoading && <p className="popover-empty">Checking your schedule...</p>}
                  {updates.isError && <p className="popover-error">{updates.error.message}</p>}
                  {!updates.isLoading && !updates.isError && recentUpdates.length === 0 && (
                    <p className="popover-empty">No booking updates right now.</p>
                  )}
                  {recentUpdates.map((item, index) => (
                    <button
                      className="update-item"
                      key={`${item.title}-${index}`}
                      onClick={() => navigate('/bookings')}
                    >
                      <strong>{item.title}</strong>
                      <span>{item.detail}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button
              className="icon-button"
              aria-label="Open my bookings"
              title="My bookings"
              onClick={() => navigate('/bookings')}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <rect x="4" y="5" width="16" height="15" rx="2" />
                <path d="M8 3v4m8-4v4M4 10h16m-12 4h3m-3 3h7" />
              </svg>
            </button>
            <div className="topbar-menu-wrap">
              <button
                className="avatar"
                aria-label="Account menu"
                aria-expanded={profileMenuOpen}
                title="Account"
                onClick={() => {
                  setProfileMenuOpen(!profileMenuOpen);
                  setUpdatesOpen(false);
                  setMenuMessage('');
                }}
              >
                {(profile?.name || profile?.email || 'U').slice(0, 1).toUpperCase()}
              </button>
              {profileMenuOpen && (
                <div className="topbar-popover profile-popover">
                  <div className="profile-summary">
                    <strong>{profile?.name || 'Workspace user'}</strong>
                    <span>{profile?.email || ''}</span>
                  </div>
                  {menuMessage && <p className="popover-error">{menuMessage}</p>}
                  <button className="logout-button" onClick={signOut}>Log out</button>
                </div>
              )}
            </div>
          </div>
        </header>
        <div className="page-content">{children}</div>
      </main>

      <nav className="mobile-nav" aria-label="Mobile navigation">
        {links.map((link) => (
          <NavLink
            key={link.to}
            to={link.to}
            className={({ isActive }) => `mobile-nav-item ${isActive ? 'active' : ''}`}
          >
            <span>{iconMap[link.icon]}</span>
            <small>{link.label.replace('My ', '')}</small>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
