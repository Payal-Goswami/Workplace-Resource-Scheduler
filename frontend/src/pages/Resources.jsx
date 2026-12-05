import { useEffect, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import AppShell from '../components/AppShell';
import ResourceCard from '../components/ResourceCard';
import { api } from '../lib/api';

export default function Resources() {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [type, setType] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);

  const resources = useInfiniteQuery({
    queryKey: ['resources', debouncedSearch, type],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      api(`/resources?q=${encodeURIComponent(debouncedSearch)}&type=${encodeURIComponent(type)}&limit=12&offset=${pageParam}`),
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
            placeholder="Search rooms or features"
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

      {resources.isLoading && <div className="empty-state">Loading rooms...</div>}
      {resources.isError && <div className="error-banner">{resources.error.message}</div>}
      <div className="resource-grid">
        {items.map((resource) => (
          <ResourceCard resource={resource} key={resource.id} />
        ))}
      </div>

      {items.length === 0 && !resources.isLoading && !resources.isError && (
        <div className="empty-state">
          <h3>No matching rooms</h3>
          <p>Try a different name or room type.</p>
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
