import { Link } from 'react-router-dom';
import PublicTop from './PublicTop.jsx';

// Shared layout for the standalone Terms / Privacy pages (public, no session).
export default function LegalLayout({ title, updated, children }) {
  return (
    <div className="legal-wrap">
      <div className="legal">
        <PublicTop />
        <h1>{title}</h1>
        <p className="muted pub-sub">Last updated {updated}</p>
        <div className="legal-body">{children}</div>
        <nav className="legal-foot">
          <Link to="/terms">Terms</Link>
          <Link to="/privacy">Privacy</Link>
          <a href="https://www.begambleaware.org" target="_blank" rel="noreferrer">Please gamble responsibly</a>
        </nav>
      </div>
    </div>
  );
}
