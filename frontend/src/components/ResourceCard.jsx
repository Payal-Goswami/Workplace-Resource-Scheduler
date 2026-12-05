import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

export default function ResourceCard({ resource }) {
  const [failed, setFailed] = useState(false);
  const navigate = useNavigate();
  const fallback =
    'https://images.unsplash.com/photo-1497366754035-f200968a6e72?auto=format&fit=crop&w=900&q=80';

  return (
    <article className="resource-card">
      <button
        className="card-image-button"
        onClick={() => navigate(`/resources/${resource.id}`)}
        aria-label={`Open ${resource.name}`}
      >
        <img
          src={failed ? fallback : resource.image_path || fallback}
          alt=""
          loading="lazy"
          width="640"
          height="420"
          onError={() => setFailed(true)}
        />
      </button>
      <div className="resource-card-body">
        <div className="resource-card-heading">
          <div>
            <h3>{resource.name}</h3>
            <p>{resource.type.replaceAll('_', ' ').toLowerCase()}</p>
            {resource.admin_booking_only && (
              <span className="status-pill admin-only-badge">Admin booking only</span>
            )}
          </div>
        </div>
        <div className="resource-meta">
          <span>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2m6-10a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm6-7.5a4 4 0 0 1 0 7.8M20 15a4 4 0 0 1 2 3.5V21" />
            </svg>
            {resource.capacity} seats
          </span>
          <span>⌖ Block {resource.block}, Floor {resource.floor}</span>
        </div>
      </div>
    </article>
  );
}
