import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useToast } from '../context/ToastContext.jsx';
import { formatStake, formatOdds, formatDate } from '../format.js';
import Icon from '../components/Icon.jsx';
import Spinner from '../components/Spinner.jsx';

const SORTS = [
  { key: 'roi', label: 'ROI' },
  { key: 'profit', label: 'Profit' },
  { key: 'followers', label: 'Followers' },
  { key: 'new', label: 'Newest' },
];

function ago(iso) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}
const tone = (n) => (n > 0 ? 'pos' : n < 0 ? 'neg' : '');

function FollowButton({ person, onChange }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (person.you) return <span className="badge" style={{ background: 'var(--surface-2)', color: 'var(--muted)' }}>You</span>;
  async function toggle() {
    setBusy(true);
    try {
      const d = person.following
        ? await api.del(`/community/follow/${person.publicId}`)
        : await api.post(`/community/follow/${person.publicId}`);
      onChange({ ...person, following: d.following, followers: d.followers });
    } catch (e) { toast(e.message, 'error'); }
    setBusy(false);
  }
  return (
    <button type="button" disabled={busy} className={person.following ? 'btn-ghost btn-sm' : 'btn-primary btn-sm'} onClick={toggle}>
      {person.following ? 'Following' : 'Follow'}
    </button>
  );
}

function PersonCard({ person, rank, onChange }) {
  const p = person;
  return (
    <div className="card person-card">
      <div className="pc-top">
        {rank != null && <span className="pc-rank">{rank}</span>}
        <div className="pc-id">
          <Link to={`/share/${p.publicId}`} className="pc-name">{p.name}</Link>
          <span className="muted pc-sub">{p.followers} follower{p.followers === 1 ? '' : 's'} · {p.bets} bet{p.bets === 1 ? '' : 's'}</span>
        </div>
        <FollowButton person={p} onChange={onChange} />
      </div>
      <div className="pc-stats">
        {p.roi != null && <div><span className="muted">ROI</span><b className={tone(p.roi)}>{p.roi}%</b></div>}
        {p.profit != null && <div><span className="muted">Profit</span><b className={tone(p.profit)}>{formatStake(p.profit, p.currency, p.staking, { signed: true, units: p.profitU })}</b></div>}
        {p.winRate != null && <div><span className="muted">Win rate</span><b>{p.winRate}%</b></div>}
        {p.form.length > 0 && (
          <div><span className="muted">Form</span>
            <span className="pc-form">{p.form.map((f, i) => <i key={i} className={f === 'W' ? 'w' : 'l'}>{f}</i>)}</span>
          </div>
        )}
      </div>
      {!p.ranked && <div className="muted" style={{ fontSize: 12, marginTop: 8 }}>Not ranked yet: needs 10 settled bets.</div>}
    </div>
  );
}

function PeopleList({ people, setPeople, ranked, empty }) {
  if (!people) return <Spinner />;
  if (!people.length) return <div className="card empty"><p>{empty}</p></div>;
  const change = (np) => setPeople((list) => list.map((x) => (x.publicId === np.publicId ? np : x)));
  return <div className="pc-list">{people.map((p, i) => <PersonCard key={p.publicId} person={p} rank={ranked && p.ranked ? i + 1 : null} onChange={change} />)}</div>;
}

function Discover() {
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('roi');
  const [people, setPeople] = useState(null);
  useEffect(() => {
    const t = setTimeout(() => {
      api.get(`/community/directory?sort=${sort}&q=${encodeURIComponent(q)}`).then((d) => setPeople(d.people)).catch(() => setPeople([]));
    }, q ? 250 : 0);
    return () => clearTimeout(t);
  }, [q, sort]);
  return (
    <>
      <div className="comm-tools">
        <div className="comm-search">
          <Icon name="search" size={16} />
          <input value={q} placeholder="Search by name" onChange={(e) => setQ(e.target.value)} maxLength={40} />
        </div>
        <div className="seg-mini" role="tablist" aria-label="Sort by">
          {SORTS.map((s) => (
            <button key={s.key} type="button" className={sort === s.key ? 'on' : ''} onClick={() => setSort(s.key)}>{s.label}</button>
          ))}
        </div>
      </div>
      <PeopleList people={people} setPeople={setPeople} ranked={sort === 'roi' || sort === 'profit'}
        empty={q ? 'Nobody matches that search.' : 'Nobody is listed yet. Turn on “List me in the community” under You → Sharing & community to be the first.'} />
    </>
  );
}

function Following() {
  const [people, setPeople] = useState(null);
  useEffect(() => { api.get('/community/following').then((d) => setPeople(d.people)).catch(() => setPeople([])); }, []);
  // Unfollowing removes the card straight away.
  const set = useCallback((fn) => setPeople((l) => (typeof fn === 'function' ? fn(l).filter((x) => x.following) : fn)), []);
  return <PeopleList people={people} setPeople={set} ranked={false} empty="You’re not following anyone yet. Find people in Discover, or open someone’s share link and tap Follow." />;
}

function Feed() {
  const [items, setItems] = useState(null);
  useEffect(() => {
    let off = false;
    api.get('/community/feed').then((d) => {
      if (off) return;
      setItems(d.items);
      // Opening the feed counts as reading it. Items keep their "new" dot for this visit.
      api.post('/community/feed/seen').then(() => window.dispatchEvent(new Event('bt-community-seen'))).catch(() => {});
    }).catch(() => setItems([]));
    return () => { off = true; };
  }, []);
  if (!items) return <Spinner />;
  if (!items.length) return <div className="card empty"><p>Nothing yet. Bets from people you follow show up here as they log them.</p></div>;
  return (
    <div className="card feed-card">
      {items.map((b, i) => (
        <div key={i} className="feed-row">
          <div className="fr-head">
            <Link to={`/share/${b.publicId}`} className="pc-name">{b.name}</Link>
            {b.isNew && <span className="fr-new" aria-label="New">New</span>}
            <span className="muted fr-time">{ago(b.loggedAt)}</span>
          </div>
          <div className="fr-sel">{b.selection || '—'}</div>
          <div className="fr-meta muted">
            {b.sport || 'Bet'} · {formatOdds(b.odds)}
            {b.stake != null && <> · {formatStake(b.stake, b.currency, b.staking, { units: b.stakeUnitSize > 0 ? b.stake / b.stakeUnitSize : null })}</>}
            <span className={`badge ${b.status}`} style={{ marginLeft: 8 }}>{b.status}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

export default function Community() {
  const [tab, setTab] = useState('discover');
  return (
    <div className="main" style={{ maxWidth: 760 }}>
      <div className="page-head">
        <div>
          <h1>Community</h1>
          <p>See how other punters are getting on.</p>
        </div>
      </div>
      <div className="seg-group" style={{ marginBottom: 16 }}>
        <button type="button" className={'seg' + (tab === 'discover' ? ' on' : '')} onClick={() => setTab('discover')}>Discover</button>
        <button type="button" className={'seg' + (tab === 'following' ? ' on' : '')} onClick={() => setTab('following')}>Following</button>
        <button type="button" className={'seg' + (tab === 'feed' ? ' on' : '')} onClick={() => setTab('feed')}>Feed</button>
      </div>
      {tab === 'discover' && <Discover />}
      {tab === 'following' && <Following />}
      {tab === 'feed' && <Feed />}
      <p className="muted" style={{ fontSize: 12, marginTop: 22, lineHeight: 1.6 }}>
        Everything here is people’s own records of their bets, not betting advice, and past results don’t predict future ones.
        18+ only. <a href="https://www.begambleaware.org/" target="_blank" rel="noopener noreferrer" style={{ color: 'inherit' }}>BeGambleAware.org</a>
      </p>
    </div>
  );
}
