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
          </div>
          {resource.is_active === false && <span className="status-pill muted">Disabled</span>}
        </div>
        <div className="resource-meta">
          <span>♟ {resource.capacity} seats</span>
          <span>⌖ Block {resource.block}, Floor {resource.floor}</span>
        </div>
        <button className="text-button" onClick={() => navigate(`/resources/${resource.id}`)}>
          View room
        </button>
      </div>
    </article>
  );
}
