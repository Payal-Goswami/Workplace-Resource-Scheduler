import { useEffect, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import AppShell from '../components/AppShell';
import ResourceCard from '../components/ResourceCard';
import { api } from '../lib/api';
import { getIndiaDate, getTodayInIndia } from '../lib/formatters';

const availabilityTimeOptions = Array.from({ length: 19 }, (_, index) => {
  const minutes = 9 * 60 + index * 30;
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
});

export default function Resources() {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [type, setType] = useState('');
  const [availabilityDate, setAvailabilityDate] = useState(getTodayInIndia);
  const [availabilityStart, setAvailabilityStart] = useState('');
  const [availabilityEnd, setAvailabilityEnd] = useState('');
  const [availabilityFilter, setAvailabilityFilter] = useState(null);
  const [availabilityError, setAvailabilityError] = useState('');
  const maxBookingDate = getIndiaDate(Date.now() + 14 * 24 * 60 * 60 * 1000);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);

  function applyAvailabilityFilter(event) {
    event.preventDefault();
    const [startHour, startMinute] = availabilityStart.split(':').map(Number);
    const [endHour, endMinute] = availabilityEnd.split(':').map(Number);
    const startMinutes = startHour * 60 + startMinute;
    const endMinutes = endHour * 60 + endMinute;
    const start = new Date(`${availabilityDate}T${availabilityStart}:00+05:30`);

    if (start <= new Date()) {
      setAvailabilityError('Choose a future start time.');
      return;
    }
    if (start.getTime() > Date.now() + 14 * 24 * 60 * 60 * 1000) {
      setAvailabilityError('Choose a time within the next 14 days.');
      return;
    }
    if (
      startMinutes < 9 * 60 ||
      startMinutes >= 18 * 60 ||
      endMinutes > 18 * 60 ||
      startMinutes % 30 !== 0 ||
      endMinutes % 30 !== 0 ||
      endMinutes - startMinutes < 30 ||
      endMinutes - startMinutes > 240
    ) {
      setAvailabilityError('Choose a 30-minute to 4-hour interval within 9:00 AM–6:00 PM.');
      return;
    }

    setAvailabilityError('');
    setAvailabilityFilter({
      date: availabilityDate,
      startTime: availabilityStart,
      endTime: availabilityEnd,
    });
  }

  function clearAvailabilityFilter() {
    setAvailabilityFilter(null);
    setAvailabilityDate(getTodayInIndia());
    setAvailabilityStart('');
    setAvailabilityEnd('');
    setAvailabilityError('');
  }

  const resources = useInfiniteQuery({
    queryKey: ['resources', debouncedSearch, type, availabilityFilter],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({
        q: debouncedSearch,
        type,
        limit: '12',
        offset: String(pageParam),
      });
      if (availabilityFilter) {
        params.set('date', availabilityFilter.date);
        params.set('startTime', availabilityFilter.startTime);
        params.set('endTime', availabilityFilter.endTime);
      }
      return api(`/resources?${params.toString()}`);
    },
    getNextPageParam: (lastPage) =>
      lastPage.hasMore ? lastPage.offset + lastPage.limit : undefined,
  });

  const items = resources.data?.pages.flatMap((page) => page.items) || [];

  return (
    <AppShell eyebrow="Rooms" title="Resources">
      <section className="toolbar">
        <label className="search-field">
          <span aria-hidden="true">⌕</span>
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search rooms by name"
            aria-label="Search rooms by name"
          />
        </label>
        <select value={type} onChange={(event) => setType(event.target.value)}>
          <option value="">All room types</option>
          <option value="MEETING_ROOM">Meeting rooms</option>
          <option value="SEMINAR_HALL">Seminar halls</option>
          <option value="CONFERENCE_ROOM">Conference rooms</option>
          <option value="BOARDROOM">Boardrooms</option>
          <option value="HUDDLE_ROOM">Huddle rooms</option>
          <option value="FOCUS_BOOTH">Focus booths</option>
        </select>
      </section>

      <form className="availability-filter" onSubmit={applyAvailabilityFilter}>
        <label className="date-field">
          <span>Date (IST)</span>
          <input
            type="date"
            value={availabilityDate}
            min={getTodayInIndia()}
            max={maxBookingDate}
            onChange={(event) => setAvailabilityDate(event.target.value)}
            required
          />
        </label>
        <label className="date-field">
          <span>Start time (IST)</span>
          <select
            value={availabilityStart}
            onChange={(event) => setAvailabilityStart(event.target.value)}
            required
          >
            <option value="" disabled>Select start time</option>
            {availabilityTimeOptions.slice(0, -1).map((time) => (
              <option value={time} key={time}>{time}</option>
            ))}
          </select>
        </label>
        <label className="date-field">
          <span>End time (IST)</span>
          <select
            value={availabilityEnd}
            onChange={(event) => setAvailabilityEnd(event.target.value)}
            required
          >
            <option value="" disabled>Select end time</option>
            {availabilityTimeOptions.slice(1).map((time) => (
              <option value={time} key={time}>{time}</option>
            ))}
          </select>
        </label>
        <button className="primary-button" type="submit">Find available rooms</button>
        {availabilityFilter && (
          <button className="secondary-button" type="button" onClick={clearAvailabilityFilter}>
            Clear time filter
          </button>
        )}
      </form>
      <p className="helper-text availability-helper">Bookings open up to 14 days ahead.</p>
      {availabilityError && <div className="error-banner" role="alert">{availabilityError}</div>}
      {availabilityFilter && !resources.isError && (
        <p className="helper-text">
          Showing rooms free on {availabilityFilter.date} from {availabilityFilter.startTime} to {availabilityFilter.endTime}.
        </p>
      )}

      {resources.isLoading && <div className="empty-state">Loading rooms...</div>}
      {resources.isError && <div className="error-banner">{resources.error.message}</div>}
      <div className="resource-grid">
        {items.map((resource) => (
          <ResourceCard resource={resource} key={resource.id} />
        ))}
      </div>

      {items.length === 0 && !resources.isLoading && !resources.isError && (
        <div className="empty-state">
          <h3>{availabilityFilter ? 'No rooms available at that time' : 'No matching rooms'}</h3>
          <p>{availabilityFilter ? 'Try another date or time.' : 'Try a different room name or type.'}</p>
        </div>
      )}

      <div className="load-more-row">
        {resources.hasNextPage && (
          <button
            className="secondary-button"
            onClick={() => resources.fetchNextPage()}
            disabled={resources.isFetchingNextPage}
          >
            {resources.isFetchingNextPage ? 'Loading...' : 'Load more'}
          </button>
        )}
        {resources.isFetchNextPageError && <div className="error-banner">{resources.error.message}</div>}
      </div>
    </AppShell>
  );
}
