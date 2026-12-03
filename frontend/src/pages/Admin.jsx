import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import AppShell from '../components/AppShell';
import { api } from '../lib/api';

export default function Admin() {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [form, setForm] = useState({
    name: '',
    type: 'MEETING_ROOM',
    capacity: 4,
    block: '',
    floor: 1,
    room_number: '',
  });
  const queryClient = useQueryClient();

  const resources = useQuery({
    queryKey: ['adminResources'],
    queryFn: () => api('/admin/resources'),
  });
  const bookings = useQuery({
    queryKey: ['adminBookings'],
    queryFn: () => api('/admin/bookings'),
  });

  const addMutation = useMutation({
    mutationFn: (body) => api('/admin/resources', { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: () => {
      setOpen(false);
      setMessage('Resource added.');
      queryClient.invalidateQueries({ queryKey: ['adminResources'] });
    },
    onError: (error) => setMessage(error.message),
  });

  const disableMutation = useMutation({
    mutationFn: async (resource) => {
      const warning = await api(`/admin/resources/${resource.id}/disable-warning`);
      return api(`/admin/resources/${resource.id}/disable`, {
        method: 'POST',
        body: JSON.stringify({ expectedCount: warning.count }),
      });
    },
    onSuccess: () => {
      setMessage('Resource updated.');
      queryClient.invalidateQueries({ queryKey: ['adminResources'] });
    },
  });

  function submit(event) {
    event.preventDefault();
    addMutation.mutate({ ...form, capacity: Number(form.capacity), floor: Number(form.floor) });
  }

  return (
    <AppShell
      eyebrow="Administration"
      title="Workspace management"
      actions={<button className="primary-button" onClick={() => setOpen(true)}>Add resource</button>}
    >
      {message && <div className="success-banner">{message}</div>}
      <section className="metrics-grid">
        <article><span>{bookings.data?.length || 0}</span><p>Total bookings</p></article>
        <article><span>{bookings.data?.filter((booking) => booking.status === 'CONFIRMED').length || 0}</span><p>Confirmed</p></article>
        <article><span>{resources.data?.filter((resource) => resource.is_active).length || 0}</span><p>Active rooms</p></article>
        <article><span>{bookings.data?.filter((booking) => booking.status === 'CANCELLED').length || 0}</span><p>Cancelled</p></article>
      </section>

      <section className="section-block">
        <div className="section-heading"><div><p className="eyebrow">Inventory</p><h2>Resources</h2></div></div>
        {resources.isError && <div className="error-banner">{resources.error.message}</div>}
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>Resource</th><th>Location</th><th>Capacity</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {(resources.data || []).map((resource) => (
                <tr key={resource.id}>
                  <td><strong>{resource.name}</strong><span>{resource.type.replaceAll('_', ' ')}</span></td>
                  <td>Block {resource.block} · Floor {resource.floor} · {resource.room_number}</td>
                  <td>{resource.capacity}</td>
                  <td><span className={`status-pill ${resource.is_active ? '' : 'cancelled'}`}>{resource.is_active ? 'Active' : 'Disabled'}</span></td>
                  <td>
                    {resource.is_active ? (
                      <button
                        className="text-button danger"
                        onClick={() => disableMutation.mutate(resource)}
                        disabled={disableMutation.isPending}
                      >
                        Disable
                      </button>
                    ) : (
                      <button
                        className="text-button"
                        onClick={() => api(`/admin/resources/${resource.id}/enable`, { method: 'POST' }).then(() => {
                          setMessage('Resource enabled.');
                          queryClient.invalidateQueries({ queryKey: ['adminResources'] });
                        })}
                      >
                        Enable
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {open && (
        <div className="modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setOpen(false);
        }}>
          <form className="booking-modal" onSubmit={submit}>
            <div className="modal-heading">
              <div><p className="eyebrow">Inventory</p><h2>Add resource</h2></div>
              <button type="button" className="icon-button" onClick={() => setOpen(false)}>×</button>
            </div>
            <label>Resource name<input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required /></label>
            <label>Room type
              <select value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value })}>
                <option value="MEETING_ROOM">Meeting room</option>
                <option value="SEMINAR_HALL">Seminar hall</option>
                <option value="CONFERENCE_ROOM">Conference room</option>
                <option value="BOARDROOM">Boardroom</option>
                <option value="HUDDLE_ROOM">Huddle room</option>
                <option value="FOCUS_BOOTH">Focus booth</option>
              </select>
            </label>
            <div className="form-grid">
              <label>Capacity<input type="number" min="1" value={form.capacity} onChange={(event) => setForm({ ...form, capacity: event.target.value })} /></label>
              <label>Block<input value={form.block} onChange={(event) => setForm({ ...form, block: event.target.value })} required /></label>
              <label>Floor<input type="number" value={form.floor} onChange={(event) => setForm({ ...form, floor: event.target.value })} /></label>
              <label>Room number<input value={form.room_number} onChange={(event) => setForm({ ...form, room_number: event.target.value })} required /></label>
            </div>
            {message && <div className="error-banner">{message}</div>}
            <div className="modal-actions">
              <button type="button" className="secondary-button" onClick={() => setOpen(false)}>Cancel</button>
              <button type="submit" className="primary-button" disabled={addMutation.isPending}>Add resource</button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
