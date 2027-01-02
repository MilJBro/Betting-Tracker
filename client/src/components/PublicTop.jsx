import { Link } from 'react-router-dom';
import Logo from './Logo.jsx';

// The top line of the public pages (guides, terms, privacy, shared records): the logo, and one way out.
export default function PublicTop({ to = '/', label = 'Back' }) {
  return (
    <div className="pub-top">
      <Link to="/" className="brand"><Logo /></Link>
      <Link to={to} className="pub-back">{label}</Link>
    </div>
  );
}
