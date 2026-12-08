import { db } from './db.js';
import { isPro } from './plan.js';
import { mergeSettings } from './defaults.js';
import { computeStats } from './stats.js';
import { unitSizeAt, withUnits } from './units.js';
import { resolveTrackerId } from './trackers.js';

// What a share page (and the community directory) may show about one person:
// only what they opted into on Customise → Sharing. One place builds it, so the
// public page, the directory and the feed can never disagree about privacy.
export function buildPublicProfile(share) {
  const user = db.prepare('SELECT username FROM users WHERE id = ?').get(share.user_id);
  const settingsRow = db.prepare('SELECT data FROM settings WHERE user_id = ?').get(share.user_id);
  const settings = mergeSettings(settingsRow ? JSON.parse(settingsRow.data) : null);
  const sharing = settings.sharing;

  // Scope to the shared tracker (fallback to the user's default for legacy shares).
  const trackerId = share.tracker_id || resolveTrackerId(share.user_id, null);
  const rows = db
    .prepare('SELECT * FROM bets WHERE user_id = ? AND tracker_id = ?')
    .all(share.user_id, trackerId)
    .map((r) => ({ ...r, tags: r.tags ? JSON.parse(r.tags) : [] }));
  const stats = computeStats(withUnits(rows, settings.staking));

  const publicStats = {
    totalBets: stats.totalBets,
    settledBets: stats.settledBets,
    winRate: sharing.showWinRate ? stats.winRate : null,
    roi: sharing.showRoi ? stats.roi : null,
    netProfit: sharing.showProfit ? stats.netProfit : null,
    netProfitU: sharing.showProfit ? stats.netProfitU : null,
    totalStaked: sharing.showStakes ? stats.totalStaked : null,
    totalStakedU: sharing.showStakes ? stats.totalStakedU : null,
    timeline: sharing.showProfit ? stats.timeline : [],
    sportBreakdown: stats.sportBreakdown.map((s) => ({
      sport: s.sport,
      bets: s.bets,
      profit: sharing.showProfit ? s.profit : null,
      profitU: sharing.showProfit ? s.profitU : null,
      roi: sharing.showRoi ? s.roi : null,
    })),
  };

  const sorted = [...rows].sort((a, b) => new Date(b.placed_at) - new Date(a.placed_at));
  const toPublicBet = (b) => ({
    placed_at: b.placed_at,
    sport: b.sport,
    selection: b.selection,
    odds: b.odds,
    status: b.status,
    stake: sharing.showStakes ? b.stake : null,
    stakeUnitSize: sharing.showStakes ? unitSizeAt(settings.staking, b.placed_at) : null,
  });
  const recent = sharing.showRecentBets ? sorted.slice(0, 10).map(toPublicBet) : [];

  return {
    profile: {
      displayName: sharing.displayName || user?.username || 'Anonymous',
      pro: isPro(share.user_id), // Pro removes the "Powered by Betbooks" badge
      theme: settings.theme,
      currency: settings.currency,
      staking: settings.staking,
      stats: publicStats,
      recent,
      reveal: {
        profit: sharing.showProfit,
        roi: sharing.showRoi,
        winRate: sharing.showWinRate,
        stakes: sharing.showStakes,
      },
    },
    // For the follow feed: every bet with its created time, newest first.
    sharesBets: sharing.showRecentBets,
    betsForFeed: () => sorted.map((b) => ({ ...toPublicBet(b), created_at: b.created_at })),
  };
}
