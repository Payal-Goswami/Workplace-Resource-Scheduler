import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import AppShell from '../components/AppShell';
import ConfirmDialog from '../components/ConfirmDialog';
import { api } from '../lib/api';
import { useAuth } from '../auth/AuthProvider';
import {
  formatBookingStatus,
  formatIndiaDateTime,
  formatIndiaTime,
  formatResourceLocation,
  getBookingStatus,
} from '../lib/formatters';
import { useAccessibleDialog } from '../hooks/useAccessibleDialog';

function formatAuditDetails(entry) {
  const details = entry.details || {};
  const resourceName = details.resourceName || entry.resource_name || details.name || 'resource';

  switch (entry.action) {
    case 'RESOURCE_ADDED':
      return `Added ${resourceName}.`;
    case 'RESOURCE_UPDATED':
      return `Updated ${resourceName}.`;
    case 'RESOURCE_DISABLED': {
      const count = Number(details.cancelledBookings);
      if (!Number.isFinite(count)) return `Disabled ${resourceName}.`;
      const bookingLabel = count === 1 ? 'booking' : 'bookings';
      return `Disabled ${resourceName} and cancelled ${count} future ${bookingLabel}.`;
    }
    case 'RESOURCE_ENABLED':
      return `Enabled ${resourceName}. Previously cancelled bookings were not restored.`;
    case 'USER_ACTIVATED':
      return `Activated ${details.email ? `the account for ${details.email}` : 'a user account'}.`;
    case 'USER_DEACTIVATED': {
      const count = Number(details.cancelledBookings);
      const account = details.email ? `the account for ${details.email}` : 'a user account';
      if (!Number.isFinite(count)) return `Deactivated ${account}.`;
      const bookingLabel = count === 1 ? 'booking' : 'bookings';
      return `Deactivated ${account} and cancelled ${count} future ${bookingLabel}.`;
    }
    case 'TEAM_LEAD_CHANGED':
      return 'Changed the team lead.';
    case 'TEAM_DELETED':
      return 'Deleted the team and cancelled its future bookings.';
    default: {
      const action = entry.action.toLowerCase().replaceAll('_', ' ');
      return `${action.charAt(0).toUpperCase()}${action.slice(1)}.`;
    }
  }
}

export default function Admin() {
  const { profile } = useAuth();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [messageIsError, setMessageIsError] = useState(false);
  const [disablePreview, setDisablePreview] = useState(null);
  const [editResource, setEditResource] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const [resourceOffset, setResourceOffset] = useState(0);
  const [bookingOffset, setBookingOffset] = useState(0);
  const [usersOffset, setUsersOffset] = useState(0);
  const [auditOffset, setAuditOffset] = useState(0);
  const [resourceSearch, setResourceSearch] = useState('');
  const [debouncedResourceSearch, setDebouncedResourceSearch] = useState('');
  const [form, setForm] = useState({
    name: '',
    type: 'MEETING_ROOM',
    capacity: 4,
    description: '',
    image_path: '',
    block: '',
    floor: 1,
    room_number: '',
    admin_booking_only: false,
  });
  const createDialogRef = useRef(null);
  const editDialogRef = useRef(null);
  const disableDialogRef = useRef(null);
  const queryClient = useQueryClient();
  useEffect(() => {
    const timer = setTimeout(
      () => setDebouncedResourceSearch(resourceSearch.trim()),
      250
    );
    return () => clearTimeout(timer);
  }, [resourceSearch]);
  useAccessibleDialog(open, createDialogRef, () => setOpen(false));
  useAccessibleDialog(Boolean(editResource), editDialogRef, () => setEditResource(null));
  useAccessibleDialog(Boolean(disablePreview), disableDialogRef, () => setDisablePreview(null));

  const resources = useQuery({
    queryKey: ['adminResources', debouncedResourceSearch, resourceOffset],
    queryFn: () =>
      api(`/admin/resources?q=${encodeURIComponent(debouncedResourceSearch)}&limit=25&offset=${resourceOffset}`),
  });
  const bookings = useQuery({
    queryKey: ['adminBookings', bookingOffset],
    queryFn: () => api(`/admin/bookings?limit=25&offset=${bookingOffset}`),
  });
  const users = useQuery({
    queryKey: ['adminUsers', usersOffset],
    queryFn: () => api(`/admin/users?limit=25&offset=${usersOffset}`),
  });
  const auditLogs = useQuery({
    queryKey: ['adminAuditLogs', auditOffset],
    queryFn: () => api(`/admin/audit-logs?limit=25&offset=${auditOffset}`),
  });

  function showMessage(text, isError = false) {
    setMessage(text);
    setMessageIsError(isError);
  }

  const addMutation = useMutation({
    mutationFn: (body) => api('/admin/resources', { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: () => {
      setOpen(false);
      setForm({
        name: '',
        type: 'MEETING_ROOM',
        capacity: 4,
        description: '',
        image_path: '',
        block: '',
        floor: 1,
        room_number: '',
        admin_booking_only: false,
      });
      showMessage('Resource added.');
      queryClient.invalidateQueries({ queryKey: ['adminResources'] });
      queryClient.invalidateQueries({ queryKey: ['resources'] });
      queryClient.invalidateQueries({ queryKey: ['adminAuditLogs'] });
    },
    onError: (error) => showMessage(error.message, true),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, body }) =>
      api(`/admin/resources/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      setEditResource(null);
      showMessage('Resource updated.');
      queryClient.invalidateQueries({ queryKey: ['adminResources'] });
      queryClient.invalidateQueries({ queryKey: ['resources'] });
      queryClient.invalidateQueries({ queryKey: ['resource'] });
      queryClient.invalidateQueries({ queryKey: ['adminAuditLogs'] });
    },
    onError: (error) => showMessage(error.message, true),
  });

  const disableMutation = useMutation({
    mutationFn: (resource) =>
      api(`/admin/resources/${resource.id}/disable`, {
        method: 'POST',
        body: JSON.stringify({ expectedCount: disablePreview.count }),
      }),
    onSuccess: () => {
      setDisablePreview(null);
      showMessage('Resource disabled.');
      queryClient.invalidateQueries({ queryKey: ['adminResources'] });
      queryClient.invalidateQueries({ queryKey: ['adminBookings'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['resources'] });
      queryClient.invalidateQueries({ queryKey: ['resource'] });
      queryClient.invalidateQueries({ queryKey: ['adminAuditLogs'] });
    },
    onError: async (error) => {
      if (error.status === 409 && disablePreview?.resource) {
        try {
          const warning = await api(`/admin/resources/${disablePreview.resource.id}/disable-warning`);
          setDisablePreview({ ...warning, resource: disablePreview.resource });
          showMessage('Bookings changed since the warning. Review the refreshed list before confirming.', true);
          return;
        } catch (refreshError) {
          showMessage(refreshError.message, true);
          return;
        }
      }
      showMessage(error.message, true);
    },
  });

  const enableMutation = useMutation({
    mutationFn: (resource) => api(`/admin/resources/${resource.id}/enable`, { method: 'POST' }),
    onSuccess: (resource, previouslyDisabled) => {
      showMessage(`Resource enabled. ${resource.note}`);
      queryClient.setQueriesData({ queryKey: ['adminResources'] }, (current) =>
        current ? {
          ...current,
          items: current.items.map((item) =>
            item.id === resource.id ? { ...item, is_active: true } : item
          ),
          activeCount: current.activeCount + (previouslyDisabled.is_active ? 0 : 1),
        } : current
      );
      queryClient.invalidateQueries({ queryKey: ['adminResources'] });
      queryClient.invalidateQueries({ queryKey: ['resources'] });
      queryClient.invalidateQueries({ queryKey: ['resource'] });
      queryClient.invalidateQueries({ queryKey: ['adminAuditLogs'] });
    },
    onError: (error) => showMessage(error.message, true),
  });

  const userStatusMutation = useMutation({
    mutationFn: ({ userId, is_active }) =>
      api(`/admin/users/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active }),
      }),
    onSuccess: (user) => {
      const statusMessage = `${user.name} is now ${user.is_active ? 'active' : 'inactive'}.`;
      const cancellationMessage = user.is_active
        ? ''
        : ` ${user.cancelledBookings} future booking${user.cancelledBookings === 1 ? '' : 's'} cancelled.`;
      showMessage(`${statusMessage}${cancellationMessage}`);
      queryClient.invalidateQueries({ queryKey: ['adminUsers'] });
      queryClient.invalidateQueries({ queryKey: ['adminAuditLogs'] });
    },
    onError: (error) => showMessage(error.message, true),
  });

  const cancelBookingMutation = useMutation({
    mutationFn: (bookingId) => api(`/bookings/${bookingId}/cancel`, { method: 'PATCH' }),
    onSuccess: () => {
      showMessage('Booking cancelled.');
      queryClient.invalidateQueries({ queryKey: ['adminBookings'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['resources'] });
      queryClient.invalidateQueries({ queryKey: ['resource'] });
    },
    onError: (error) => showMessage(error.message, true),
  });

  function submit(event) {
    event.preventDefault();
    addMutation.mutate({
      ...form,
      capacity: Number(form.capacity),
      floor: Number(form.floor),
      admin_booking_only: form.admin_booking_only,
      description: form.description || null,
      image_path: form.image_path || null,
    });
  }

  return (
    <AppShell
      eyebrow="Administration"
      title="Workspace management"
      actions={
        <button
          className="primary-button"
          onClick={() => {
            showMessage('');
            addMutation.reset();
            setOpen(true);
          }}
        >
          Add resource
        </button>
      }
    >
      {message && <div className={messageIsError ? 'error-banner' : 'success-banner'} role={messageIsError ? 'alert' : 'status'}>{message}</div>}
      <section className="metrics-grid">
        <article><span>{bookings.data?.summary.total || 0}</span><p>Total bookings</p></article>
        <article><span>{bookings.data?.summary.confirmed || 0}</span><p>Confirmed</p></article>
        <article><span>{resources.data?.activeCount || 0}</span><p>Active rooms</p></article>
        <article><span>{bookings.data?.summary.cancelled || 0}</span><p>Cancelled</p></article>
      </section>

      <section className="section-block">
        <div className="section-heading"><div><p className="eyebrow">Inventory</p><h2>Resources</h2></div></div>
        {resources.isError && <div className="error-banner">{resources.error.message}</div>}
        <div className="toolbar">
          <label className="search-field">
            <span aria-hidden="true">⌕</span>
            <input
              type="search"
              value={resourceSearch}
              onChange={(event) => {
                setResourceSearch(event.target.value);
                setResourceOffset(0);
              }}
              placeholder="Search name, type, block, floor, or room"
              aria-label="Search resources"
            />
          </label>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>Resource</th><th>Location</th><th>Capacity</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {(resources.data?.items || []).map((resource) => (
                <tr key={resource.id}>
                  <td><strong>{resource.name}</strong><span>{resource.type.replaceAll('_', ' ')}</span></td>
                  <td>Block {resource.block} · Floor {resource.floor} · {resource.room_number}</td>
                  <td>{resource.capacity}</td>
                  <td><span className={`status-pill ${resource.is_active ? '' : 'cancelled'}`}>{resource.is_active ? 'Active' : 'Disabled'}</span></td>
                  <td>
                    <button
                      className="text-button"
                      onClick={() => {
                        showMessage('');
                        updateMutation.reset();
                        setEditResource({ ...resource });
                      }}
                    >
                      Edit
                    </button>
                    {resource.is_active ? (
                      <button
                        className="text-button danger"
                        onClick={async () => {
                          try {
                            const warning = await api(`/admin/resources/${resource.id}/disable-warning`);
                            setDisablePreview({ ...warning, resource });
                            showMessage('', false);
                          } catch (error) {
                            showMessage(error.message, true);
                          }
                        }}
                      >
                        Disable
                      </button>
                    ) : (
                      <button
                        className="text-button"
                        disabled={enableMutation.isPending}
                        onClick={() => {
                          showMessage('');
                          enableMutation.reset();
                          enableMutation.mutate(resource);
                        }}
                      >
                        {enableMutation.isPending ? 'Enabling...' : 'Enable'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {resources.isLoading && <tr><td colSpan="5">Loading resources…</td></tr>}
              {!resources.isLoading && !resources.isError && resources.data?.items.length === 0 && (
                <tr><td colSpan="5">No resources found.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="load-more-row">
          <button
            className="secondary-button"
            disabled={resourceOffset === 0 || resources.isFetching}
            onClick={() => setResourceOffset((current) => Math.max(0, current - 25))}
          >
            Previous
          </button>
          <span className="helper-text">
            {resources.data?.total
              ? `${resourceOffset + 1}–${Math.min(resourceOffset + 25, resources.data.total)} of ${resources.data.total}`
              : 'No resources'}
          </span>
          <button
            className="secondary-button"
            disabled={!resources.data?.hasMore || resources.isFetching}
            onClick={() => setResourceOffset((current) => current + 25)}
          >
            Next
          </button>
        </div>
      </section>

      <section className="section-block">
        <div className="section-heading"><div><p className="eyebrow">Bookings</p><h2>Booking management</h2></div></div>
        {bookings.isError && <div className="error-banner">{bookings.error.message}</div>}
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr><th>Resource / location</th><th>Booker</th><th>Type / people</th><th>Time</th><th>Status</th><th></th></tr>
            </thead>
            <tbody>
              {(bookings.data?.items || []).map((booking) => (
                <tr key={booking.id}>
                  <td>
                    <strong>{booking.resource_name}</strong>
                    <span>{formatResourceLocation(booking)}</span>
                  </td>
                  <td><strong>{booking.booker_name}</strong><span>{booking.booker_email}</span></td>
                  <td>
                    <strong>{booking.booking_type.replaceAll('_', ' ')}</strong>
                    <span>{booking.team_name || `${booking.attendees} people`}</span>
                  </td>
                  <td>
                    <strong>{formatIndiaDateTime(booking.start_time)}</strong>
                    <span>– {formatIndiaTime(booking.end_time)}</span>
                  </td>
                  <td>
                    <span className={`status-pill ${getBookingStatus(booking) === 'CANCELLED' ? 'cancelled' : getBookingStatus(booking) === 'PAST' ? 'muted' : ''}`}>
                      {formatBookingStatus(booking)}
                    </span>
                  </td>
                  <td>
                    {booking.status === 'CONFIRMED' && new Date(booking.start_time) > new Date() && (
                      <button
                        className="text-button danger"
                        disabled={cancelBookingMutation.isPending}
                        onClick={() => setConfirmation({ type: 'cancel-booking', booking })}
                      >
                        Cancel
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {bookings.isLoading && <tr><td colSpan="6">Loading bookings…</td></tr>}
              {!bookings.isLoading && !bookings.isError && bookings.data?.items.length === 0 && (
                <tr><td colSpan="6">No bookings found.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="load-more-row">
          <button
            className="secondary-button"
            disabled={bookingOffset === 0 || bookings.isFetching}
            onClick={() => setBookingOffset((current) => Math.max(0, current - 25))}
          >
            Previous
          </button>
          <span className="helper-text">
            {bookings.data?.total
              ? `${bookingOffset + 1}–${Math.min(bookingOffset + 25, bookings.data.total)} of ${bookings.data.total}`
              : 'No bookings'}
          </span>
          <button
            className="secondary-button"
            disabled={!bookings.data?.hasMore || bookings.isFetching}
            onClick={() => setBookingOffset((current) => current + 25)}
          >
            Next
          </button>
        </div>
      </section>

      <section className="section-block">
        <div className="section-heading"><div><p className="eyebrow">People</p><h2>User access</h2></div></div>
        {users.isError && <div className="error-banner">{users.error.message}</div>}
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>User</th><th>Designation</th><th>Role</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {(users.data?.items || []).map((user) => (
                <tr key={user.id}>
                  <td><strong>{user.name}</strong><span>{user.email}</span></td>
                  <td>{user.designation || '—'}</td>
                  <td>{user.role.replaceAll('_', ' ')}</td>
                  <td><span className={`status-pill ${user.is_active ? '' : 'cancelled'}`}>{user.is_active ? 'Active' : 'Inactive'}</span></td>
                  <td>
                    <button
                      className={`text-button ${user.is_active ? 'danger' : ''}`}
                      disabled={user.id === profile?.id || userStatusMutation.isPending}
                      onClick={() => {
                        const nextStatus = !user.is_active;
                        setConfirmation({ type: 'user-status', user, is_active: nextStatus });
                      }}
                    >
                      {user.is_active ? 'Deactivate' : 'Activate'}
                    </button>
                  </td>
                </tr>
              ))}
              {users.isLoading && <tr><td colSpan="5">Loading users…</td></tr>}
              {!users.isLoading && !users.isError && users.data?.items.length === 0 && (
                <tr><td colSpan="5">No users found.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="load-more-row">
          <button
            className="secondary-button"
            disabled={usersOffset === 0 || users.isFetching}
            onClick={() => setUsersOffset((current) => Math.max(0, current - 25))}
          >
            Previous
          </button>
          <span className="helper-text">
            {users.data?.total
              ? `${usersOffset + 1}–${Math.min(usersOffset + 25, users.data.total)} of ${users.data.total}`
              : 'No users'}
          </span>
          <button
            className="secondary-button"
            disabled={!users.data?.hasMore || users.isFetching}
            onClick={() => setUsersOffset((current) => current + 25)}
          >
            Next
          </button>
        </div>
        <p className="helper-text">After deactivation, cancel any future bookings from Booking management.</p>
      </section>

      <section className="section-block">
        <div className="section-heading"><div><p className="eyebrow">Audit</p><h2>Admin activity</h2></div></div>
        {auditLogs.isError && <div className="error-banner">{auditLogs.error.message}</div>}
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>Action</th><th>Actor</th><th>Entity</th><th>Details</th><th>When (IST)</th></tr></thead>
            <tbody>
              {(auditLogs.data?.items || []).map((entry) => (
                <tr key={entry.id}>
                  <td><strong>{entry.action.replaceAll('_', ' ')}</strong></td>
                  <td>{entry.actor_name || 'Unknown'}<span>{entry.actor_email || ''}</span></td>
                  <td>{entry.resource_name || entry.details?.resourceName || entry.details?.name
                    || `${entry.entity} · ${entry.entity_id || '—'}`}</td>
                  <td><span>{formatAuditDetails(entry)}</span></td>
                  <td>{formatIndiaDateTime(entry.created_at)}</td>
                </tr>
              ))}
              {auditLogs.isLoading && <tr><td colSpan="5">Loading audit entries…</td></tr>}
              {!auditLogs.isLoading && !auditLogs.isError && auditLogs.data?.items.length === 0 && (
                <tr><td colSpan="5">No audit entries found.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="load-more-row">
          <button
            className="secondary-button"
            disabled={auditOffset === 0 || auditLogs.isFetching}
            onClick={() => setAuditOffset((current) => Math.max(0, current - 25))}
          >
            Previous
          </button>
          <span className="helper-text">
            {auditLogs.data?.total
              ? `${auditOffset + 1}–${Math.min(auditOffset + 25, auditLogs.data.total)} of ${auditLogs.data.total}`
              : 'No audit entries'}
          </span>
          <button
            className="secondary-button"
            disabled={!auditLogs.data?.hasMore || auditLogs.isFetching}
            onClick={() => setAuditOffset((current) => current + 25)}
          >
            Next
          </button>
        </div>
      </section>

      {editResource && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setEditResource(null);
        }}>
          <form
            ref={editDialogRef}
            className="booking-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-resource-title"
            tabIndex="-1"
            onSubmit={(event) => {
              event.preventDefault();
              updateMutation.mutate({
                id: editResource.id,
                body: {
                  name: editResource.name,
                  type: editResource.type,
                  capacity: Number(editResource.capacity),
                  description: editResource.description,
                  image_path: editResource.image_path,
                  block: editResource.block,
                  floor: Number(editResource.floor),
                  room_number: editResource.room_number,
                  admin_booking_only: editResource.admin_booking_only,
                },
              });
            }}
          >
            <div className="modal-heading">
              <div><p className="eyebrow">Inventory</p><h2 id="edit-resource-title">Edit resource</h2></div>
              <button type="button" className="icon-button" aria-label="Close edit resource dialog" onClick={() => setEditResource(null)}>×</button>
            </div>
            <label>Resource name
              <input value={editResource.name} onChange={(event) => setEditResource({ ...editResource, name: event.target.value })} required />
            </label>
            <label>Capacity
              <input
                type="number"
                min="1"
                value={editResource.capacity}
                onChange={(event) => setEditResource((current) => ({
                  ...current,
                  capacity: event.target.value,
                  admin_booking_only: current.admin_booking_only
                    || current.type === 'SEMINAR_HALL'
                    || Number(event.target.value) > 100,
                }))}
                required
              />
            </label>
            <label>Description
              <textarea value={editResource.description || ''} onChange={(event) => setEditResource({ ...editResource, description: event.target.value })} maxLength="1000" />
            </label>
            <label>Image URL
              <input type="url" value={editResource.image_path || ''} onChange={(event) => setEditResource({ ...editResource, image_path: event.target.value })} />
            </label>
            <label className="checkbox-field">
              <input
                type="checkbox"
                checked={Boolean(editResource.admin_booking_only)}
                onChange={(event) => setEditResource({ ...editResource, admin_booking_only: event.target.checked })}
              />
              <span>Admin-only booking</span>
            </label>
            <div className="form-grid">
              <label>Block<input value={editResource.block} onChange={(event) => setEditResource({ ...editResource, block: event.target.value })} required /></label>
              <label>Floor<input type="number" value={editResource.floor} onChange={(event) => setEditResource({ ...editResource, floor: event.target.value })} required /></label>
              <label>Room number<input value={editResource.room_number} onChange={(event) => setEditResource({ ...editResource, room_number: event.target.value })} required /></label>
            </div>
            {updateMutation.isError && <div className="error-banner" role="alert">{updateMutation.error.message}</div>}
            {(updateMutation.error?.details || []).length > 0 && (
              <div className="team-booking-warning" role="alert">
                <strong>These future bookings exceed the new capacity:</strong>
                {updateMutation.error.details.map((booking) => (
                  <div className="delete-preview-row" key={booking.id}>
                    <strong>{booking.booker_name} · {booking.attendees} attendees</strong>
                    <span>{formatIndiaDateTime(booking.start_time)} · {booking.booking_type}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="modal-actions">
              <button type="button" className="secondary-button" onClick={() => setEditResource(null)}>Cancel</button>
              <button type="submit" className="primary-button" disabled={updateMutation.isPending}>
                {updateMutation.isPending ? 'Saving...' : 'Save changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {disablePreview && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setDisablePreview(null);
        }}>
          <section
            ref={disableDialogRef}
            className="booking-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="disable-resource-title"
            tabIndex="-1"
          >
            <div className="modal-heading">
              <div><p className="eyebrow">Maintenance</p><h2 id="disable-resource-title">Disable {disablePreview.resource.name}?</h2></div>
              <button type="button" className="icon-button" aria-label="Close disable confirmation" onClick={() => setDisablePreview(null)}>×</button>
            </div>
            <p className="helper-text">
              {disablePreview.count} future confirmed booking(s) will be cancelled.
            </p>
            {disablePreview.bookings.map((booking) => (
              <div className="delete-preview-row" key={booking.id}>
                <strong>{booking.booker_name} · {booking.booker_email}</strong>
                <span>
                  {booking.booker_designation || 'No designation'} · {booking.booking_type}
                  {booking.team_name ? ` · ${booking.team_name}` : ''} · {booking.attendees} attendees
                </span>
                <span>
                  {formatIndiaDateTime(booking.start_time)}
                  {' – '}
                  {formatIndiaDateTime(booking.end_time)}
                </span>
              </div>
            ))}
            {disablePreview.inProgressBookings?.length > 0 && (
              <div className="team-booking-warning">
                <strong>
                  {disablePreview.inProgressBookings.length} booking(s) are in progress and will not be cancelled.
                </strong>
                {disablePreview.inProgressBookings.map((booking) => (
                  <div className="delete-preview-row" key={booking.id}>
                    <strong>{booking.booker_name} · {booking.booker_email}</strong>
                    <span>
                      {booking.booker_designation || 'No designation'} · {booking.booking_type}
                      {booking.team_name ? ` · ${booking.team_name}` : ''} · {booking.attendees} attendees
                    </span>
                    <span>
                      {formatIndiaDateTime(booking.start_time)} – {formatIndiaDateTime(booking.end_time)}
                    </span>
                  </div>
                ))}
              </div>
            )}
            {messageIsError && message && <div className="error-banner" role="alert">{message}</div>}
            <div className="modal-actions">
              <button type="button" className="secondary-button" onClick={() => setDisablePreview(null)}>Cancel</button>
              <button
                type="button"
                className="primary-button"
                disabled={disableMutation.isPending}
                onClick={() => disableMutation.mutate(disablePreview.resource)}
              >
                {disableMutation.isPending ? 'Disabling...' : 'Confirm disable'}
              </button>
            </div>
          </section>
        </div>
      )}

      {open && (
        <div className="modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setOpen(false);
        }}>
          <form
            ref={createDialogRef}
            className="booking-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-resource-title"
            tabIndex="-1"
            onSubmit={submit}
          >
            <div className="modal-heading">
              <div><p className="eyebrow">Inventory</p><h2 id="create-resource-title">Add resource</h2></div>
              <button type="button" className="icon-button" aria-label="Close add resource dialog" onClick={() => setOpen(false)}>×</button>
            </div>
            <label>Resource name<input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required /></label>
            <label>Room type
              <select
                value={form.type}
                onChange={(event) => setForm((current) => ({
                  ...current,
                  type: event.target.value,
                  admin_booking_only: current.admin_booking_only
                    || event.target.value === 'SEMINAR_HALL'
                    || Number(current.capacity) > 100,
                }))}
              >
                <option value="MEETING_ROOM">Meeting room</option>
                <option value="SEMINAR_HALL">Seminar hall</option>
                <option value="CONFERENCE_ROOM">Conference room</option>
                <option value="BOARDROOM">Boardroom</option>
                <option value="HUDDLE_ROOM">Huddle room</option>
                <option value="FOCUS_BOOTH">Focus booth</option>
              </select>
            </label>
            <label>Description
              <textarea value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} maxLength="1000" />
            </label>
            <label>Image URL
              <input type="url" value={form.image_path} onChange={(event) => setForm({ ...form, image_path: event.target.value })} />
            </label>
            <div className="form-grid">
              <label>Capacity
                <input
                  type="number"
                  min="1"
                  value={form.capacity}
                  onChange={(event) => setForm((current) => ({
                    ...current,
                    capacity: event.target.value,
                    admin_booking_only: current.admin_booking_only
                      || current.type === 'SEMINAR_HALL'
                      || Number(event.target.value) > 100,
                  }))}
                />
              </label>
              <label>Block<input value={form.block} onChange={(event) => setForm({ ...form, block: event.target.value })} required /></label>
              <label>Floor<input type="number" value={form.floor} onChange={(event) => setForm({ ...form, floor: event.target.value })} /></label>
              <label>Room number<input value={form.room_number} onChange={(event) => setForm({ ...form, room_number: event.target.value })} required /></label>
            </div>
            <label className="checkbox-field">
              <input
                type="checkbox"
                checked={form.admin_booking_only}
                onChange={(event) => setForm({ ...form, admin_booking_only: event.target.checked })}
              />
              <span>Admin-only booking</span>
            </label>
            {addMutation.isError && <div className="error-banner" role="alert">{addMutation.error.message}</div>}
            <div className="modal-actions">
              <button type="button" className="secondary-button" onClick={() => setOpen(false)}>Cancel</button>
              <button type="submit" className="primary-button" disabled={addMutation.isPending}>Add resource</button>
            </div>
          </form>
        </div>
      )}
      <ConfirmDialog
        isOpen={Boolean(confirmation)}
        title={confirmation?.type === 'cancel-booking'
          ? 'Cancel this booking?'
          : confirmation?.is_active
            ? 'Activate this account?'
            : 'Deactivate this account?'}
        message={confirmation?.type === 'cancel-booking'
          ? `Cancel ${confirmation.booking.booker_name}'s booking at ${confirmation.booking.resource_name}?`
          : confirmation?.is_active
            ? `Activate ${confirmation.user.name}'s account?`
            : `Deactivate ${confirmation?.user?.name || 'this user'}? Their future confirmed bookings will also be cancelled.`}
        confirmLabel={confirmation?.type === 'cancel-booking'
          ? 'Cancel booking'
          : confirmation?.is_active ? 'Activate' : 'Deactivate'}
        destructive={confirmation?.type === 'cancel-booking' || confirmation?.is_active === false}
        onCancel={() => setConfirmation(null)}
        onConfirm={() => {
          if (!confirmation) return;
          const action = confirmation;
          setConfirmation(null);
          if (action.type === 'cancel-booking') {
            cancelBookingMutation.mutate(action.booking.id);
          } else {
            userStatusMutation.mutate({
              userId: action.user.id,
              is_active: action.is_active,
            });
          }
        }}
      />
    </AppShell>
  );
}
