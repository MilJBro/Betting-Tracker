// The day's horse racing: what's on, the prices, non-runners, abandonments and results.
// Data comes from a provider behind the racing service (a stand-in demo feed until a real one is chosen).
import { Router } from 'express';
import { requireAuth } from '../lib/auth.js';
import { getCard, getRace, resolveDay } from '../lib/racing/service.js';

const router = Router();
router.use(requireAuth);

// Live data must never be kept by a browser or the app's offline cache.
router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

router.get('/card', async (req, res) => {
  const date = resolveDay(req.query.day);
  if (!date) return res.status(400).json({ error: 'Racing is shown for today and tomorrow.' });
  try {
    res.json(await getCard(date));
  } catch (e) {
    console.error('[racing] card failed:', e.message);
    res.status(503).json({ error: 'Racing times are unavailable right now. Try again in a moment.' });
  }
});

router.get('/race/:id', async (req, res) => {
  const id = String(req.params.id || '');
  if (!/^\d{4}-\d{2}-\d{2}~[a-z0-9]+~\d{4}$/.test(id)) return res.status(400).json({ error: 'Not a valid race.' });
  try {
    const race = await getRace(id);
    if (!race) return res.status(404).json({ error: 'That race isn’t on the card.' });
    res.json(race);
  } catch (e) {
    console.error('[racing] race failed:', e.message);
    res.status(503).json({ error: 'Racing times are unavailable right now. Try again in a moment.' });
  }
});

export default router;
