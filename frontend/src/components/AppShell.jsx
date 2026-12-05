import { useEffect, useRef, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import { api } from '../lib/api';
import { formatCancelReason, formatIndiaDateTime } from '../lib/formatters';

const iconMap = {
  overview: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3" y="3" width="8" height="8" rx="1" />
      <rect x="13" y="3" width="8" height="5" rx="1" />
      <rect x="13" y="10" width="8" height="11" rx="1" />
      <rect x="3" y="13" width="8" height="8" rx="1" />
    </svg>
  ),
  resources: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 21h18M5 21V5l7-2 7 2v16M9 8h1m4 0h1m-6 4h1m4 0h1m-5 9v-5h4v5" />
    </svg>
  ),
  bookings: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M7 3v4m10-4v4M3 10h18m-13 4h2m4 0h2m-8 3h2m4 0h2" />
    </svg>
  ),
  teams: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2m6-10a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm6-7.5a4 4 0 0 1 0 7.8M20 15a4 4 0 0 1 2 3.5V21" />
    </svg>
  ),
  admin: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0-5v2m0 14v2m9-9h-2M5 12H3m15.36-6.36-1.42 1.42M7.06 16.94l-1.42 1.42m12.72 0-1.42-1.42M7.06 7.06 5.64 5.64" />
      <circle cx="12" cy="12" r="9" />
    </svg>
  ),
};

export default function AppShell({ title, eyebrow, actions, children }) {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [updatesOpen, setUpdatesOpen] = useState(false);
  const [menuMessage, setMenuMessage] = useState('');
  const updatesMenuRef = useRef(null);
  const profileMenuRef = useRef(null);

  useEffect(() => {
    if (!updatesOpen && !profileMenuOpen) return undefined;

    function dismissOutside(event) {
      if (updatesOpen && !updatesMenuRef.current?.contains(event.target)) {
        setUpdatesOpen(false);
      }
      if (profileMenuOpen && !profileMenuRef.current?.contains(event.target)) {
        setProfileMenuOpen(false);
      }
    }

    function dismissOnEscape(event) {
      if (event.key === 'Escape') {
        setUpdatesOpen(false);
        setProfileMenuOpen(false);
      }
    }

    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('keydown', dismissOnEscape);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('keydown', dismissOnEscape);
    };
  }, [updatesOpen, profileMenuOpen]);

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
    ...teamBookings
      .filter((booking) => booking.status === 'CONFIRMED' && new Date(booking.start_time) > new Date())
      .sort((a, b) => new Date(a.start_time) - new Date(b.start_time))
      .slice(0, 3)
      .map((booking) => ({
        title: 'Team booking scheduled',
        detail: `${booking.team_name} · ${booking.resource_name} · ${formatIndiaDateTime(booking.start_time)}`,
      })),
    ...myBookings
      .filter((booking) => booking.status === 'CONFIRMED' && new Date(booking.start_time) > new Date())
      .sort((a, b) => new Date(a.start_time) - new Date(b.start_time))
      .slice(0, 3)
      .map((booking) => ({
        title: 'Upcoming booking',
        detail: `${booking.resource_name} · ${formatIndiaDateTime(booking.start_time)}`,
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
          <button
            className="brand"
            onClick={() => navigate('/dashboard')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              textAlign: 'left',
            }}
          >
            <span
              className="brand-mark"
              style={{ flexShrink: 0 }}
            >
              <svg
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                stroke="#143d2b"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                {/* Left Eye */}
                <path d="M7.5 10.5c.8-1 2.2-1 3 0" />
                {/* Right Eye */}
                <path d="M13.5 10.5c.8-1 2.2-1 3 0" />
                {/* Smile */}
                <path d="M7.5 14.5c1.5 2.5 7.5 2.5 9 0" />
              </svg>
            </span>

            <span style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
              <span
                style={{
                  fontSize: '16px',
                  fontWeight: '700',
                  color: '#ffffff',
                  lineHeight: '1.1',
                }}
              >
                GetSet
              </span>
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: '400',
                  color: '#a7c4b5',
                  lineHeight: '1.2',
                }}
              >
                Grab your space, get to work.
              </span>
            </span>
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
            <div className="topbar-menu-wrap" ref={updatesMenuRef}>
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
            <div className="topbar-menu-wrap" ref={profileMenuRef}>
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
