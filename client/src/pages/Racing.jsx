import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useSettings } from '../context/SettingsContext.jsx';
import { useAddBet } from '../context/AddBetContext.jsx';
import Spinner from '../components/Spinner.jsx';
import Icon from '../components/Icon.jsx';
import { formatOdds } from '../format.js';

const LIST_EVERY = 20_000;   // how often the day's list refreshes while you're looking at it
const RACE_EVERY = 15_000;   // and an open race
const STALE_AFTER = 75_000;  // if we haven't had fresh prices for this long, stop presenting them as live

// Keep `load` running every `ms` while the page is on screen, and again straight away when you come back to it.
function usePolling(load, ms, deps) {
  const ref = useRef(load);
  ref.current = load;
  useEffect(() => {
    let off = false, timer;
    const tick = async () => {
      if (off) return;
      if (document.visibilityState === 'visible') await ref.current();
      if (!off) timer = setTimeout(tick, ms);
    };
    const onVis = () => { if (document.visibilityState === 'visible') { clearTimeout(timer); tick(); } };
    tick();
    document.addEventListener('visibilitychange', onVis);
    return () => { off = true; clearTimeout(timer); document.removeEventListener('visibilitychange', onVis); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

// A clock that ticks every few seconds so countdowns and "updated" labels stay true.
function useNow(ms = 10_000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

function ago(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 5) return 'just now';
  if (s < 60) return `${s}s ago`;
  return `${Math.round(s / 60)} min ago`;
}

function countdown(off, now) {
  const m = Math.round((new Date(off).getTime() - now) / 60000);
  if (m <= 0) return 'Off any moment';
  if (m < 60) return `in ${m} min`;
  const h = Math.floor(m / 60);
  return `in ${h}h ${String(m % 60).padStart(2, '0')}m`;
}

function StatusPill({ race, now }) {
  if (race.status === 'abandoned') return <span className="rc-pill rc-bad">Abandoned</span>;
  if (race.status === 'off') return <span className="rc-pill rc-live">Off</span>;
  if (race.status === 'result') return <span className="rc-pill rc-done">Result</span>;
  const soon = new Date(race.off).getTime() - now < 15 * 60_000;
  return <span className={'rc-pill ' + (soon ? 'rc-soon' : 'rc-wait')}>{countdown(race.off, now)}</span>;
}

function Price({ value, fmt, move, dim }) {
  if (value == null) return <span className="rc-price rc-na">–</span>;
  return (
    <span className={`rc-price${move === 'in' ? ' rc-in' : move === 'out' ? ' rc-out' : ''}${dim ? ' rc-dim' : ''}`}>
      {move === 'in' && <span className="rc-arrow" aria-label="shortened">▼</span>}
      {move === 'out' && <span className="rc-arrow" aria-label="drifted">▲</span>}
      {formatOdds(value, fmt)}
    </span>
  );
}

function ewText(ew) {
  return ew ? `Each-way ${ew.fraction} the odds, ${ew.places} places` : 'No each-way';
}

function DemoBanner() {
  return (
    <div className="rc-demo" role="note">
      <Icon name="zap" size={15} />
      <span><strong>Demo data.</strong> These races and prices are made up to show how this page will work. They are not real races, so don’t bet on them.</span>
    </div>
  );
}

function Freshness({ updatedAt, failed, stale, now, onRefresh, busy }) {
  const age = updatedAt ? now - updatedAt : 0;
  const lagging = failed || stale || age > STALE_AFTER;
  return (
    <div className={'rc-fresh' + (lagging ? ' rc-fresh-bad' : '')}>
      <span>
        {lagging
          ? `Couldn’t refresh. These prices are from ${ago(age)} and may be out of date.`
          : `Updated ${ago(age)}`}
      </span>
      <button type="button" className="rc-refresh" onClick={onRefresh} disabled={busy} aria-label="Refresh racing">
        <Icon name="refresh" size={15} />
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- one race, in full
function RaceDetail({ id, fmt, onBack }) {
  const { trackRunner } = useAddBet();
  const [race, setRace] = useState(null);
  const [err, setErr] = useState('');
  const [failed, setFailed] = useState(false);
  const [at, setAt] = useState(0);
  const [busy, setBusy] = useState(false);
  const now = useNow();

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const r = await api.get('/racing/race/' + encodeURIComponent(id));
      setRace(r); setAt(Date.now()); setFailed(false); setErr('');
    } catch (e) {
      if (e.status === 404 || e.status === 400) setErr(e.message || 'That race isn’t on the card.');
      else setFailed(true);
    } finally { setBusy(false); }
  }, [id]);
  usePolling(load, RACE_EVERY, [id]);

  const lagging = failed || (race && (race.stale || now - at > STALE_AFTER));

  if (err) return <div className="card"><p>{err}</p><button type="button" className="btn-ghost" onClick={onBack}>Back to all races</button></div>;
  if (!race) return <div className="center-pad">{failed ? <p className="muted">Couldn’t load this race. Check your connection.</p> : <Spinner />}</div>;

  const live = race.status === 'scheduled';
  const track = (r) => trackRunner({
    event: `${race.course} ${race.time}`,
    selection: r.name,
    odds: r.odds,
    each_way: !!race.ew,
    ew_fraction: race.ew?.fraction,
    ew_places: race.ew?.places,
  });

  return (
    <div className="rc-detail">
      <button type="button" className="rc-back" onClick={onBack}><Icon name="chevron" size={16} className="rc-back-ic" /> All races</button>
      <div className="card rc-head">
        <div className="rc-head-top">
          <div>
            <h2>{race.time} {race.course}</h2>
            <div className="rc-sub">{race.name}</div>
          </div>
          <StatusPill race={race} now={now} />
        </div>
        <div className="rc-facts">
          <span>{race.distance}</span><span>{race.class}</span><span>{race.type}</span><span>{race.going}</span>
          <span>{race.runners} runner{race.runners === 1 ? '' : 's'}{race.nonRunners ? ` · ${race.nonRunners} non-runner${race.nonRunners === 1 ? '' : 's'}` : ''}</span>
        </div>
        <div className="rc-ew">{ewText(race.ew)}</div>
      </div>

      {race.status === 'abandoned' && (
        <div className="rc-alert rc-alert-bad"><strong>Abandoned.</strong> {race.note || 'This race has been called off.'} Any bets on it are normally void, so check with your bookmaker.</div>
      )}
      {race.status === 'off' && <div className="rc-alert">They’re off. The result will appear shortly.</div>}
      {race.nonRunners > 0 && race.status === 'scheduled' && (
        <div className="rc-alert rc-alert-warn"><strong>Non-runner{race.nonRunners === 1 ? '' : 's'} declared.</strong> If you backed one, your stake is normally returned and the prices change. Check your bookmaker’s rules.</div>
      )}

      {race.result && (
        <div className="card rc-result">
          <div className="rc-result-title">Result</div>
          {race.result.map((x) => (
            <div key={x.number} className="rc-result-row">
              <span className="rc-pos">{x.position}</span>
              <span className="rc-result-name">{x.name}</span>
              <span className="rc-sp">SP <Price value={x.sp} fmt={fmt} /></span>
            </div>
          ))}
        </div>
      )}

      {race.status !== 'abandoned' && (
        <div className="card rc-runners">
          <Freshness updatedAt={at} failed={failed} stale={race.stale} now={now} onRefresh={load} busy={busy} />
          {race.runnerList.map((r) => {
            const out = r.status === 'non-runner';
            return (
              <div key={r.number} className={'rc-runner' + (out ? ' rc-nr' : '')}>
                <span className="rc-no">{r.position ? <b className="rc-pos">{r.position}</b> : r.number}</span>
                <div className="rc-who">
                  <div className="rc-horse">{r.name}{out && <span className="rc-nr-tag">NR</span>}</div>
                  <div className="rc-meta">{r.jockey} · {r.trainer} · {r.age}yo{r.form ? ` · ${r.form}` : ''}</div>
                </div>
                <div className="rc-right">
                  {out ? <span className="rc-price rc-na">Non-runner</span> : <Price value={r.odds} fmt={fmt} move={live ? r.move : 'flat'} dim={lagging} />}
                  {live && !out && !lagging && (
                    <button type="button" className="rc-track" onClick={() => track(r)}>Track bet</button>
                  )}
                </div>
              </div>
            );
          })}
          <div className="rc-foot">{live ? 'Prices change often. The price you get is the one your bookmaker gives you.' : 'Prices are the starting prices at the off.'}</div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- the day's list
function RaceRow({ race, fmt, now, onOpen }) {
  const gone = race.status === 'abandoned';
  return (
    <button type="button" className={'rc-race' + (gone ? ' rc-gone' : '')} onClick={() => onOpen(race.id)}>
      <span className="rc-time">{race.time}</span>
      <span className="rc-race-main">
        <span className="rc-race-name">{race.name}</span>
        <span className="rc-race-meta">
          {gone ? (race.note || 'Abandoned') : race.status === 'result' && race.winner
            ? <>Won by <b>{race.winner.name}</b> <Price value={race.winner.sp} fmt={fmt} /></>
            : <>{race.distance} · {race.runners} runners{race.nonRunners ? ` · ${race.nonRunners} NR` : ''}{race.favourite ? <> · Fav <b>{race.favourite.name}</b> <Price value={race.favourite.odds} fmt={fmt} /></> : null}</>}
        </span>
      </span>
      <StatusPill race={race} now={now} />
    </button>
  );
}

function Meeting({ m, fmt, now, onOpen }) {
  return (
    <div className="card rc-meeting">
      <div className="rc-m-head">
        <div>
          <h3>{m.course}{m.country === 'IRE' && <span className="rc-flag">IRE</span>}</h3>
          <div className="rc-m-sub">{m.surface} · {m.going}</div>
        </div>
        {m.status === 'abandoned' && <span className="rc-pill rc-bad">Abandoned</span>}
        {m.status === 'partly' && <span className="rc-pill rc-bad">Races lost</span>}
      </div>
      {m.status !== 'ok' && m.note && <div className="rc-m-note">{m.note}</div>}
      {m.races.map((r) => <RaceRow key={r.id} race={r} fmt={fmt} now={now} onOpen={onOpen} />)}
    </div>
  );
}

export default function Racing() {
  const { settings } = useSettings();
  const fmt = settings?.oddsFormat || 'decimal';
  const [params, setParams] = useSearchParams();
  const day = params.get('day') === 'tomorrow' ? 'tomorrow' : 'today';
  const raceId = params.get('race');
  const [card, setCard] = useState(null);
  const [failed, setFailed] = useState(false);
  const [errMsg, setErrMsg] = useState('');
  const [at, setAt] = useState(0);
  const [busy, setBusy] = useState(false);
  const now = useNow();
  const dayRef = useRef(day);
  dayRef.current = day;

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const c = await api.get('/racing/card?day=' + day);
      if (dayRef.current !== day) return; // you switched days while this was loading
      setCard(c); setAt(Date.now()); setFailed(false); setErrMsg('');
    } catch (e) {
      setFailed(true); setErrMsg(e.message || '');
    } finally { setBusy(false); }
  }, [day]);
  // Don't poll the list behind an open race.
  usePolling(load, LIST_EVERY, [day, !!raceId]);

  const setDay = (d) => { const p = new URLSearchParams(params); p.delete('race'); if (d === 'tomorrow') p.set('day', d); else p.delete('day'); setParams(p, { replace: true }); setCard(null); };
  const open = (id) => { const p = new URLSearchParams(params); p.set('race', id); setParams(p); window.scrollTo?.(0, 0); };
  const back = () => { const p = new URLSearchParams(params); p.delete('race'); setParams(p); };

  const next = useMemo(() => {
    if (!card) return [];
    const all = card.meetings.flatMap((m) => m.races.map((r) => ({ ...r, course: m.course })));
    return all.filter((r) => r.status === 'scheduled').sort((a, b) => new Date(a.off) - new Date(b.off)).slice(0, 4);
  }, [card]);

  const demo = !card || card.demo;

  if (raceId) {
    return (
      <div className="main rc-page">
        {demo && <DemoBanner />}
        <RaceDetail id={raceId} fmt={fmt} onBack={back} />
      </div>
    );
  }

  const dayLabel = card ? new Date(card.date + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }) : '';
  return (
    <div className="main rc-page">
      <div className="page-head">
        <div>
          <h1>Racing</h1>
          <p>{dayLabel || 'Today’s races'}</p>
        </div>
      </div>
      {demo && <DemoBanner />}
      <div className="tabs rc-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={day === 'today'} className={'tab' + (day === 'today' ? ' active' : '')} onClick={() => setDay('today')}>Today</button>
        <button type="button" role="tab" aria-selected={day === 'tomorrow'} className={'tab' + (day === 'tomorrow' ? ' active' : '')} onClick={() => setDay('tomorrow')}>Tomorrow</button>
      </div>

      {!card && !failed && <div className="center-pad"><Spinner /></div>}
      {!card && failed && (
        <div className="card center-pad">
          <p className="muted">{errMsg || 'Couldn’t load the races.'}</p>
          <button type="button" className="btn-primary" onClick={load}>Try again</button>
        </div>
      )}

      {card && (
        <>
          <Freshness updatedAt={at} failed={failed} stale={card.stale} now={now} onRefresh={load} busy={busy} />
          {next.length > 0 && (
            <div className="rc-next">
              <div className="rc-next-title">{day === 'today' ? 'Next off' : 'First races'}</div>
              <div className="rc-next-row">
                {next.map((r) => (
                  <button key={r.id} type="button" className="rc-chip" onClick={() => open(r.id)}>
                    <b>{r.time}</b> {r.course}
                    <span>{countdown(r.off, now).replace('Off any moment', 'now')}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {card.meetings.length === 0
            ? <div className="card center-pad"><p className="muted">No racing on this day.</p></div>
            : card.meetings.map((m) => <Meeting key={m.id} m={m} fmt={fmt} now={now} onOpen={open} />)}
        </>
      )}
    </div>
  );
}
