import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import AppShell from '../components/AppShell';
import { api } from '../lib/api';
import { useAuth } from '../auth/AuthProvider';

export default function Teams() {
  const { profile } = useAuth();
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedTeam, setSelectedTeam] = useState(null);
  const [teamToDelete, setTeamToDelete] = useState(null);
  const [name, setName] = useState('');
  const [search, setSearch] = useState('');
  const [message, setMessage] = useState('');
  const [futureBookingsWarning, setFutureBookingsWarning] = useState([]);

  const teams = useQuery({
    queryKey: ['teams', profile?.role, profile?.id],
    queryFn: () =>
      api(profile?.role === 'FACILITY_ADMIN' ? '/admin/teams' : '/teams/my'),
    enabled: Boolean(profile),
  });

  const members = useQuery({
    queryKey: ['teamMembers', selectedTeam?.id],
    queryFn: () => api(`/teams/${selectedTeam.id}/members`),
    enabled: Boolean(selectedTeam),
  });

  const userSearch = useQuery({
    queryKey: ['teamUserSearch', search],
    queryFn: () => api(`/users/search?q=${encodeURIComponent(search.trim())}`),
    enabled: Boolean(selectedTeam && search.trim().length >= 2),
  });

  const refreshTeamData = () => {
    queryClient.invalidateQueries({ queryKey: ['teams'] });
    queryClient.invalidateQueries({ queryKey: ['teamMembers', selectedTeam?.id] });
  };

  const createMutation = useMutation({
    mutationFn: (body) => api('/teams', { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: () => {
      setCreateOpen(false);
      setName('');
      setMessage('Team created. You are its team lead.');
      queryClient.invalidateQueries({ queryKey: ['teams'] });
    },
    onError: (error) => setMessage(error.message),
  });

  const addMutation = useMutation({
    mutationFn: (userId) =>
      api(`/teams/${selectedTeam.id}/members`, {
        method: 'POST',
        body: JSON.stringify({ userId }),
      }),
    onSuccess: (result) => {
      setSearch('');
      refreshTeamData();
      const count = result.futureBookings?.length || 0;
      setFutureBookingsWarning(result.futureBookings || []);
      setMessage(
        count
          ? `Member added. This team has ${count} future booking${count === 1 ? '' : 's'}; attendee counts were not changed.`
          : 'Member added.'
      );
    },
    onError: (error) => setMessage(error.message),
  });

  const removeMutation = useMutation({
    mutationFn: (userId) =>
      api(`/teams/${selectedTeam.id}/members/${userId}`, { method: 'DELETE' }),
    onSuccess: (result) => {
      refreshTeamData();
      const count = result.futureBookings?.length || 0;
      setFutureBookingsWarning(result.futureBookings || []);
      setMessage(
        count
          ? `Member removed. This team has ${count} future booking${count === 1 ? '' : 's'}; attendee counts were not changed.`
          : 'Member removed.'
      );
    },
    onError: (error) => setMessage(error.message),
  });

  const previewMutation = useMutation({
    mutationFn: (team) => api(`/teams/${team.id}/delete-preview`),
    onSuccess: (preview) => setTeamToDelete((current) => ({ ...current, preview })),
    onError: (error) => setMessage(error.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (teamId) => api(`/teams/${teamId}`, { method: 'DELETE' }),
    onSuccess: () => {
      setTeamToDelete(null);
      setSelectedTeam(null);
      setMessage('Team deleted. Its future bookings have been cancelled.');
      queryClient.invalidateQueries({ queryKey: ['teams'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (error) => setMessage(error.message),
  });

  const allTeams = teams.data || [];
  const visibleTeams = allTeams.filter((team) => !team.deleted_at);
  const activeMembers = (members.data || []).filter((member) => !member.removed_at);
  const isAdmin = profile?.role === 'FACILITY_ADMIN';
  const canManage = (team) => isAdmin || team.lead_user_id === profile?.id;

  return (
    <AppShell
      eyebrow="People"
      title="Teams"
      actions={
        <button className="primary-button" onClick={() => setCreateOpen(true)}>
          Create team
        </button>
      }
    >
      {message && <div className="success-banner">{message}</div>}
      {teams.isError && <div className="error-banner">{teams.error.message}</div>}
      {teams.isLoading && <div className="empty-state">Loading teams...</div>}

      <section className="team-grid">
        {visibleTeams.map((team) => (
          <article className="team-card" key={team.id}>
            <div className="team-avatar">{team.name.slice(0, 2).toUpperCase()}</div>
            <div>
              <p className="eyebrow">{team.lead_user_id === profile?.id ? 'Your team' : 'Team'}</p>
              <h3>{team.name}</h3>
              <span>Led by {team.lead_name}</span>
            </div>
            {canManage(team) ? (
              <button
                className="text-button"
                onClick={() => {
                  setSelectedTeam(team);
                  setMessage('');
                  setSearch('');
                }}
              >
                Manage
              </button>
            ) : (
              <span className="status-pill">Member</span>
            )}
          </article>
        ))}
      </section>

      {!teams.isLoading && visibleTeams.length === 0 && (
        <div className="empty-state">
          <h3>No teams yet</h3>
          <p>Create a team to organize shared bookings.</p>
        </div>
      )}

      {createOpen && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setCreateOpen(false);
          }}
        >
          <form
            className="booking-modal"
            onSubmit={(event) => {
              event.preventDefault();
              createMutation.mutate({ name });
            }}
          >
            <div className="modal-heading">
              <div><p className="eyebrow">New team</p><h2>Create team</h2></div>
              <button type="button" className="icon-button" onClick={() => setCreateOpen(false)}>×</button>
            </div>
            <label>
              Team name
              <input value={name} onChange={(event) => setName(event.target.value)} required maxLength={100} />
            </label>
            <div className="modal-actions">
              <button type="button" className="secondary-button" onClick={() => setCreateOpen(false)}>Cancel</button>
              <button type="submit" className="primary-button" disabled={createMutation.isPending}>
                {createMutation.isPending ? 'Creating...' : 'Create team'}
              </button>
            </div>
          </form>
        </div>
      )}

      {selectedTeam && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setSelectedTeam(null);
          }}
        >
          <section className="booking-modal team-manage-modal">
            <div className="modal-heading">
              <div><p className="eyebrow">Team settings</p><h2>{selectedTeam.name}</h2></div>
              <button type="button" className="icon-button" onClick={() => setSelectedTeam(null)}>×</button>
            </div>

            <label>
              Add a member
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search by name or email"
              />
            </label>
            {userSearch.isLoading && <p className="helper-text">Searching...</p>}
            {(userSearch.data || []).length > 0 && (
              <div className="user-search-results">
                {userSearch.data.map((user) => {
                  const alreadyMember = activeMembers.some((member) => member.id === user.id);
                  return (
                    <div className="user-search-result" key={user.id}>
                      <div><strong>{user.name}</strong><span>{user.email}</span></div>
                      <button
                        className="text-button"
                        disabled={alreadyMember || addMutation.isPending}
                        onClick={() => addMutation.mutate(user.id)}
                      >
                        {alreadyMember ? 'Added' : 'Add'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="section-heading team-members-heading">
              <div><p className="eyebrow">People</p><h2>Members ({activeMembers.length})</h2></div>
            </div>
            {members.isLoading && <p className="helper-text">Loading members...</p>}
            {members.isError && <div className="error-banner">{members.error.message}</div>}
            <div className="team-member-list">
              {activeMembers.map((member) => (
                <div className="user-search-result" key={member.id}>
                  <div>
                    <strong>{member.name}{member.is_lead ? ' · Lead' : ''}</strong>
                    <span>{member.email}</span>
                  </div>
                  {!member.is_lead && (
                    <button
                      className="text-button danger"
                      disabled={removeMutation.isPending}
                      onClick={() => removeMutation.mutate(member.id)}
                    >
                      Remove
                    </button>
                  )}
                </div>
              ))}
            </div>
            {futureBookingsWarning.length > 0 && (
              <div className="team-booking-warning">
                <strong>{futureBookingsWarning.length} future team booking(s)</strong>
                {futureBookingsWarning.map((booking) => (
                  <div className="delete-preview-row" key={booking.id}>
                    <strong>{booking.room_name}</strong>
                    <span>{booking.attendees} attendees · Room capacity {booking.room_capacity}</span>
                  </div>
                ))}
                <span>Membership changes do not adjust attendee counts automatically.</span>
              </div>
            )}

            <div className="modal-actions team-manage-actions">
              <button
                type="button"
                className="text-button danger"
                onClick={() => previewMutation.mutate(selectedTeam)}
                disabled={previewMutation.isPending}
              >
                {previewMutation.isPending ? 'Checking...' : 'Delete team'}
              </button>
              <button type="button" className="secondary-button" onClick={() => setSelectedTeam(null)}>Done</button>
            </div>
          </section>
        </div>
      )}

      {teamToDelete?.preview && (
        <div className="modal-backdrop">
          <section className="booking-modal">
            <div className="modal-heading">
              <div><p className="eyebrow">Review changes</p><h2>Delete {teamToDelete.name}?</h2></div>
              <button type="button" className="icon-button" onClick={() => setTeamToDelete(null)}>×</button>
            </div>
            <p className="helper-text">
              {teamToDelete.preview.futureBookings.length
                ? `${teamToDelete.preview.futureBookings.length} future team booking(s) will be cancelled.`
                : 'There are no future team bookings to cancel.'}
            </p>
            {teamToDelete.preview.futureBookings.map((booking) => (
              <div className="delete-preview-row" key={booking.id}>
                <strong>{booking.room_name}</strong>
                <span>{new Date(booking.start_time).toLocaleString([], { timeZone: 'Asia/Kolkata' })} · {booking.attendees} attendees</span>
              </div>
            ))}
            <div className="modal-actions">
              <button type="button" className="secondary-button" onClick={() => setTeamToDelete(null)}>Keep team</button>
              <button
                type="button"
                className="primary-button"
                disabled={deleteMutation.isPending}
                onClick={() => deleteMutation.mutate(teamToDelete.id)}
              >
                {deleteMutation.isPending ? 'Deleting...' : 'Confirm delete'}
              </button>
            </div>
          </section>
        </div>
      )}
    </AppShell>
  );
}
