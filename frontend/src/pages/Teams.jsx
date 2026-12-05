import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import AppShell from '../components/AppShell';
import { api } from '../lib/api';
import { useAuth } from '../auth/AuthProvider';
import { useAccessibleDialog } from '../hooks/useAccessibleDialog';
import {
  formatBookingStatus,
  formatIndiaDateTime,
  getBookingStatus,
} from '../lib/formatters';

export default function Teams() {
  const { profile } = useAuth();
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedTeam, setSelectedTeam] = useState(null);
  const [teamToDelete, setTeamToDelete] = useState(null);
  const [name, setName] = useState('');
  const [search, setSearch] = useState('');
  const [teamSearch, setTeamSearch] = useState('');
  const [message, setMessage] = useState('');
  const [messageIsError, setMessageIsError] = useState(false);
  const [futureBookingsWarning, setFutureBookingsWarning] = useState([]);
  const [newLeadId, setNewLeadId] = useState('');
  const [previousLeadAction, setPreviousLeadAction] = useState('KEEP');
  const [attendeeEdits, setAttendeeEdits] = useState({});
  const [editingAttendees, setEditingAttendees] = useState({});
  const [attendeeErrors, setAttendeeErrors] = useState({});
  const createDialogRef = useRef(null);
  const manageDialogRef = useRef(null);
  const deleteDialogRef = useRef(null);
  const deletePreviewOpen = Boolean(teamToDelete?.preview);
  useAccessibleDialog(createOpen, createDialogRef, () => setCreateOpen(false));
  useAccessibleDialog(Boolean(selectedTeam) && !deletePreviewOpen, manageDialogRef, closeTeamModal);
  useAccessibleDialog(deletePreviewOpen, deleteDialogRef, () => setTeamToDelete(null));

  function closeTeamModal() {
    setSelectedTeam(null);
    setFutureBookingsWarning([]);
    setEditingAttendees({});
  }

  function showMessage(text, isError = false) {
    setMessage(text);
    setMessageIsError(isError);
  }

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

  const teamBookingQuery = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => api('/me/dashboard'),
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
      showMessage('Team created. You are its team lead.');
      queryClient.invalidateQueries({ queryKey: ['teams'] });
    },
    onError: (error) => showMessage(error.message, true),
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
      showMessage(
        count
          ? `Member added. This team has ${count} future booking${count === 1 ? '' : 's'}; attendee counts were not changed.`
          : 'Member added.'
      );
    },
    onError: (error) => showMessage(error.message, true),
  });

  const removeMutation = useMutation({
    mutationFn: (userId) =>
      api(`/teams/${selectedTeam.id}/members/${userId}`, { method: 'DELETE' }),
    onSuccess: (result) => {
      refreshTeamData();
      const count = result.futureBookings?.length || 0;
      setFutureBookingsWarning(result.futureBookings || []);
      showMessage(
        count
          ? `Member removed. This team has ${count} future booking${count === 1 ? '' : 's'}; attendee counts were not changed.`
          : 'Member removed.'
      );
    },
    onError: (error) => showMessage(error.message, true),
  });

  const leadMutation = useMutation({
    mutationFn: () => api(`/teams/${selectedTeam.id}/lead`, {
      method: 'PATCH',
      body: JSON.stringify({ newLeadId, previousLeadAction }),
    }),
    onSuccess: () => {
      showMessage('Team lead updated.');
      refreshTeamData();
      setNewLeadId('');
      setPreviousLeadAction('KEEP');
    },
    onError: (error) => showMessage(error.message, true),
  });

  const attendeeMutation = useMutation({
    mutationFn: ({ bookingId, attendees }) =>
      api(`/bookings/${bookingId}/attendees`, {
        method: 'PATCH',
        body: JSON.stringify({ attendees }),
      }),
    onSuccess: (updatedBooking) => {
      showMessage('Booking attendee count updated.');
      setAttendeeErrors((current) => ({ ...current, [updatedBooking.id]: '' }));
      setEditingAttendees((current) => ({ ...current, [updatedBooking.id]: false }));
      setAttendeeEdits((current) => ({ ...current, [updatedBooking.id]: updatedBooking.attendees }));
      setFutureBookingsWarning((current) =>
        current.map((booking) =>
          booking.id === updatedBooking.id
            ? { ...booking, attendees: updatedBooking.attendees }
            : booking
        )
      );
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (error, variables) => {
      showMessage(error.message, true);
      setAttendeeErrors((current) => ({ ...current, [variables.bookingId]: error.message }));
    },
  });

  function saveAttendees(booking) {
    const nextAttendees = attendeeEdits[booking.id] ?? booking.attendees;
    if (nextAttendees > booking.room_capacity) {
      setAttendeeErrors((current) => ({
        ...current,
        [booking.id]: `Attendee count is too high. Room capacity is ${booking.room_capacity}.`,
      }));
      return;
    }
    if (!Number.isInteger(nextAttendees) || nextAttendees < 1) {
      setAttendeeErrors((current) => ({
        ...current,
        [booking.id]: 'Attendee count must be at least 1.',
      }));
      return;
    }
    setAttendeeErrors((current) => ({ ...current, [booking.id]: '' }));
    attendeeMutation.mutate({ bookingId: booking.id, attendees: nextAttendees });
  }

  const previewMutation = useMutation({
    mutationFn: (team) => api(`/teams/${team.id}/delete-preview`),
    onSuccess: (preview) => setTeamToDelete((current) => ({ ...current, preview })),
    onError: (error) => showMessage(error.message, true),
  });

  const deleteMutation = useMutation({
    mutationFn: (teamId) => api(`/teams/${teamId}`, { method: 'DELETE' }),
    onSuccess: () => {
      setTeamToDelete(null);
      setSelectedTeam(null);
      setFutureBookingsWarning([]);
      showMessage('Team deleted. Its future bookings have been cancelled.');
      queryClient.invalidateQueries({ queryKey: ['teams'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (error) => showMessage(error.message, true),
  });

  const allTeams = teams.data || [];
  const visibleTeams = allTeams.filter((team) => !team.deleted_at);
  const filteredTeams = visibleTeams.filter((team) => {
    const query = teamSearch.trim().toLowerCase();
    return !query || [team.name, team.lead_name, team.lead_email]
      .some((value) => String(value ?? '').toLowerCase().includes(query));
  });
  const activeMembers = (members.data || []).filter((member) => !member.removed_at);
  const isAdmin = profile?.role === 'FACILITY_ADMIN';
  const canManage = (team) => isAdmin || team.lead_user_id === profile?.id;
  const upcomingTeamBookings = (teamBookingQuery.data?.teamBookings || []).filter(
    (booking) =>
      booking.team_id === selectedTeam?.id &&
      getBookingStatus(booking) === 'UPCOMING'
  );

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
      {message && <div className={messageIsError ? 'error-banner' : 'success-banner'} role={messageIsError ? 'alert' : 'status'}>{message}</div>}
      {teams.isError && <div className="error-banner">{teams.error.message}</div>}
      {teams.isLoading && <div className="empty-state">Loading teams...</div>}

      <div className="toolbar">
        <label className="search-field">
          <span aria-hidden="true">⌕</span>
          <input
            type="search"
            value={teamSearch}
            onChange={(event) => setTeamSearch(event.target.value)}
            placeholder="Search teams or team leads"
            aria-label="Search teams or team leads"
          />
        </label>
      </div>

      <section className="team-grid">
        {filteredTeams.map((team) => (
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
                  setFutureBookingsWarning([]);
                  setEditingAttendees({});
                  setSelectedTeam(team);
                  showMessage('');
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

      {!teams.isLoading && filteredTeams.length === 0 && (
        <div className="empty-state">
          <h3>{teamSearch.trim() ? 'No matching teams' : 'No teams yet'}</h3>
          <p>{teamSearch.trim() ? 'Try another team or lead name.' : 'Create a team to organize shared bookings.'}</p>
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
            ref={createDialogRef}
            className="booking-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-team-title"
            tabIndex="-1"
            onSubmit={(event) => {
              event.preventDefault();
              createMutation.mutate({ name });
            }}
          >
            <div className="modal-heading">
              <div><p className="eyebrow">New team</p><h2 id="create-team-title">Create team</h2></div>
              <button type="button" className="icon-button" aria-label="Close create team dialog" onClick={() => setCreateOpen(false)}>×</button>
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
            if (event.target === event.currentTarget) closeTeamModal();
          }}
        >
          <section
            ref={manageDialogRef}
            className="booking-modal team-manage-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="team-settings-title"
            tabIndex="-1"
          >
            <div className="modal-heading">
              <div><p className="eyebrow">Team settings</p><h2 id="team-settings-title">{selectedTeam.name}</h2></div>
              <button type="button" className="icon-button" aria-label="Close team settings" onClick={closeTeamModal}>×</button>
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
            {userSearch.isError && <div className="error-banner" role="alert">{userSearch.error.message}</div>}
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
            <div className="section-heading team-members-heading">
              <div><p className="eyebrow">Schedule</p><h2>Upcoming team bookings</h2></div>
            </div>
            {teamBookingQuery.isLoading && <p className="helper-text">Loading team bookings...</p>}
            {teamBookingQuery.isError && <div className="error-banner">{teamBookingQuery.error.message}</div>}
            {!teamBookingQuery.isLoading && !teamBookingQuery.isError && upcomingTeamBookings.length === 0 && (
              <p className="helper-text">No upcoming bookings for this team.</p>
            )}
            {upcomingTeamBookings.map((booking) => {
              const isEditing = Boolean(editingAttendees[booking.id]);
              const canEditAttendees =
                (isAdmin || selectedTeam.lead_user_id === profile?.id) &&
                getBookingStatus(booking) === 'UPCOMING';
              return (
                <div className="delete-preview-row" key={booking.id}>
                  <strong>{booking.resource_name} · {formatBookingStatus(booking)}</strong>
                  <span>{formatIndiaDateTime(booking.start_time)} – {formatIndiaDateTime(booking.end_time)}</span>
                  <span>{booking.attendees} attendees · Room capacity {booking.room_capacity}</span>
                  {canEditAttendees && !isEditing && (
                    <button
                      className="text-button"
                      type="button"
                      onClick={() => {
                        setAttendeeEdits((current) => ({ ...current, [booking.id]: booking.attendees }));
                        setEditingAttendees((current) => ({ ...current, [booking.id]: true }));
                        setAttendeeErrors((current) => ({ ...current, [booking.id]: '' }));
                      }}
                    >
                      Edit attendees
                    </button>
                  )}
                  {canEditAttendees && isEditing && (
                    <>
                      <label>
                        Attendees
                        <input
                          type="number"
                          min="1"
                          max={booking.room_capacity}
                          aria-label={`Attendee count for ${booking.resource_name}`}
                          value={attendeeEdits[booking.id] ?? booking.attendees}
                          onChange={(event) => {
                            setAttendeeEdits((current) => ({
                              ...current,
                              [booking.id]: Number(event.target.value),
                            }));
                            setAttendeeErrors((current) => ({ ...current, [booking.id]: '' }));
                          }}
                        />
                      </label>
                      {attendeeErrors[booking.id] && (
                        <div className="error-banner" role="alert">{attendeeErrors[booking.id]}</div>
                      )}
                      <button
                        className="text-button"
                        type="button"
                        disabled={attendeeMutation.isPending}
                        onClick={() => saveAttendees(booking)}
                      >
                        {attendeeMutation.isPending ? 'Saving...' : 'Save attendees'}
                      </button>
                    </>
                  )}
                </div>
              );
            })}
            {isAdmin && (
              <div className="team-lead-change">
                <div className="section-heading team-members-heading">
                  <div><p className="eyebrow">Administration</p><h2>Change team lead</h2></div>
                </div>
                <label>
                  New lead
                  <select value={newLeadId} onChange={(event) => setNewLeadId(event.target.value)}>
                    <option value="">Select active member</option>
                    {activeMembers.map((member) => (
                      <option value={member.id} key={member.id}>{member.name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Previous lead
                  <select value={previousLeadAction} onChange={(event) => setPreviousLeadAction(event.target.value)}>
                    <option value="KEEP">Keep as member</option>
                    <option value="REMOVE">Remove membership</option>
                  </select>
                </label>
                <button
                  className="secondary-button"
                  disabled={!newLeadId || leadMutation.isPending}
                  onClick={() => leadMutation.mutate()}
                >
                  {leadMutation.isPending ? 'Updating...' : 'Change lead'}
                </button>
              </div>
            )}
            {futureBookingsWarning.length > 0 && (
              <div className="team-booking-warning">
                <strong>
                  {futureBookingsWarning.length} future team booking(s) · {activeMembers.length} active member(s)
                </strong>
                {futureBookingsWarning.map((booking) => (
                  <div className="delete-preview-row" key={booking.id}>
                    <strong>{booking.room_name}</strong>
                    <span>{formatBookingStatus(booking)} · {formatIndiaDateTime(booking.start_time)} – {formatIndiaDateTime(booking.end_time)}</span>
                    <span>{booking.attendees} attendees · Room capacity {booking.room_capacity}</span>
                    <label>
                      <span>Attendees</span>
                      <input
                        type="number"
                        min="1"
                        max={booking.room_capacity}
                        aria-label={`Attendee count for ${booking.room_name}`}
                        value={attendeeEdits[booking.id] ?? booking.attendees}
                        onChange={(event) => {
                          setAttendeeEdits((current) => ({
                            ...current,
                            [booking.id]: Number(event.target.value),
                          }));
                          setAttendeeErrors((current) => ({ ...current, [booking.id]: '' }));
                        }}
                      />
                    </label>
                    {attendeeErrors[booking.id] && (
                      <div className="error-banner" role="alert">{attendeeErrors[booking.id]}</div>
                    )}
                    <button
                      className="text-button"
                      type="button"
                      disabled={attendeeMutation.isPending}
                      onClick={() => saveAttendees(booking)}
                    >
                      Save attendees
                    </button>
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
              <button type="button" className="secondary-button" onClick={closeTeamModal}>Done</button>
            </div>
          </section>
        </div>
      )}

      {teamToDelete?.preview && (
        <div className="modal-backdrop">
          <section
            ref={deleteDialogRef}
            className="booking-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-team-title"
            tabIndex="-1"
          >
            <div className="modal-heading">
              <div><p className="eyebrow">Review changes</p><h2 id="delete-team-title">Delete {teamToDelete.name}?</h2></div>
              <button type="button" className="icon-button" aria-label="Close delete team confirmation" onClick={() => setTeamToDelete(null)}>×</button>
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
