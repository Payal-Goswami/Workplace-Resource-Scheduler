import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import AppShell from '../components/AppShell';
import ResourceCard from '../components/ResourceCard';
import { api } from '../lib/api';

export default function Resources() {
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const [offset, setOffset] = useState(0);

  const resources = useQuery({
    queryKey: ['resources', search, type, offset],
    queryFn: () => api(`/resources?q=${encodeURIComponent(search)}&type=${encodeURIComponent(type)}&limit=12&offset=${offset}`),
  });

  const items = resources.data?.items || [];

  return (
    <AppShell eyebrow="Rooms" title="Resources">
      <section className="toolbar">
        <label className="search-field">
          <span aria-hidden="true">⌕</span>
          <input
            value={search}
            onChange={(event) => { setSearch(event.target.value); setOffset(0); }}
            placeholder="Search rooms or features"
          />
        </label>
        <select value={type} onChange={(event) => { setType(event.target.value); setOffset(0); }}>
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

      {items.length === 0 && !resources.isLoading && (
        <div className="empty-state">
          <h3>No matching rooms</h3>
          <p>Try a different name or room type.</p>
        </div>
      )}

      <div className="load-more-row">
        {offset > 0 && (
          <button className="secondary-button" onClick={() => setOffset(Math.max(0, offset - 12))}>Previous</button>
        )}
        {items.length === 12 && (
          <button className="secondary-button" onClick={() => setOffset(offset + 12)}>Load more</button>
        )}
      </div>
    </AppShell>
  );
}
