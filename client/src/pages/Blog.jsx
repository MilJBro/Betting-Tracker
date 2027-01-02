import { Link } from 'react-router-dom';
import PublicTop from '../components/PublicTop.jsx';
import { POSTS } from '../blog/posts.js';
import { useSeo } from '../useSeo.js';

// Public guides index — SEO landing hub linking to each article.
export default function Blog() {
  useSeo(
    'Betting guides: tracking, ROI & bankroll | Betbooks',
    'Practical betting guides on tracking your bets, betting ROI and bankroll management — from Betbooks, the customizable betting tracker.'
  );

  return (
    <div className="legal-wrap">
      <div className="legal">
        <PublicTop />
        <h1>Betting guides</h1>
        <p className="muted pub-sub">How to track your bets, work out your ROI and manage a bankroll</p>

        <div className="blog-list">
          {POSTS.map((p) => (
            <Link key={p.slug} to={`/blog/${p.slug}`} className="blog-row">
              <h2>{p.title}</h2>
              <p className="muted">{p.description}</p>
              <span className="muted">{p.read}</span>
            </Link>
          ))}
        </div>

        <nav className="legal-foot">
          <Link to="/calculators">Calculators</Link>
          <Link to="/terms">Terms</Link>
          <Link to="/privacy">Privacy</Link>
        </nav>
      </div>
    </div>
  );
}
