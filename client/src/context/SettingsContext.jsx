import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { api } from '../api.js';
import { useAuth } from './AuthContext.jsx';
import { THEME_STYLES, DEFAULT_THEME } from '../themes.js';

const SettingsContext = createContext(null);

// Push the active theme into CSS custom properties so the whole UI recolours
// live as the user tweaks their dashboard.
// Remember the user's theme so the next launch can paint it before the app has loaded (see the
// inline script in index.html). Only the signed-in user's own settings go through here, never
// the fixed theme a public share page uses.
function rememberTheme(theme) {
  try {
    localStorage.setItem('bt_theme', JSON.stringify({
      mode: theme.mode, primary: theme.primary, accent: theme.accent, background: theme.background, surface: theme.surface,
    }));
  } catch { /* storage blocked: the next launch just starts dark */ }
}

export function applyTheme(theme) {
  if (!theme) return;
  const root = document.documentElement;
  const dark = theme.mode !== 'light';
  root.style.setProperty('--primary', theme.primary);
  root.style.setProperty('--accent', theme.accent);
  root.style.setProperty('--bg', dark ? theme.background : '#f4f6fb');
  root.style.setProperty('--surface', dark ? theme.surface : '#ffffff');
  root.style.setProperty('--surface-2', dark ? '#0d1626' : '#eef1f7');
  root.style.setProperty('--text', dark ? '#e6edf7' : '#131722');
  root.style.setProperty('--muted', dark ? '#8a97ab' : '#5b6675');
  root.style.setProperty('--border', dark ? '#20304d' : '#dde3ec');
  root.setAttribute('data-mode', dark ? 'dark' : 'light');
  root.classList.remove('theme-unknown'); // the real colours are in now (see the start-up script in index.html)
  // Tell the phone which appearance the page is, so the status bar blur, form controls and
  // scrollbars match the theme instead of following the phone's own light/dark setting.
  root.style.colorScheme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', dark ? 'dark' : 'light');
  // (the status bar tint follows along: see statusBar.js)
  const fonts = {
    system: '"Manrope", system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
    rounded: '"Nunito", "Segoe UI", system-ui, sans-serif',
    mono: '"JetBrains Mono", ui-monospace, "Courier New", monospace',
    serif: 'Georgia, "Times New Roman", serif',
  };
  root.style.setProperty('--font', fonts[theme.font] || fonts.system);

  // A style is a whole visual language (radius, card treatment, heading face,
  // label casing) — this is what makes each theme look like a different app.
  const style = THEME_STYLES[theme.style] || THEME_STYLES.soft;
  root.style.setProperty('--font-head', style.headFont);
  root.style.setProperty('--radius', style.radius);
  root.style.setProperty('--radius-sm', style.radiusSm);
  root.style.setProperty('--card-border', style.cardBorder);
  root.style.setProperty('--card-shadow', style.cardShadow);
  root.style.setProperty('--label-transform', style.labelTransform);
  root.style.setProperty('--label-spacing', style.labelSpacing);
  root.style.setProperty('--head-transform', style.headTransform);
  root.style.setProperty('--head-spacing', style.headSpacing);
}

// The locked-in design, with only the user's accent colour (theme.primary)
// and light/dark mode allowed through. Background, surface, style and font
// stay fixed so the app can't be made unusable; applyTheme derives the light
// palette when mode is 'light'.
export function resolveTheme(settings) {
  const chosen = settings?.theme?.primary || DEFAULT_THEME.primary;
  const mode = settings?.theme?.mode === 'light' ? 'light' : 'dark';
  return { ...DEFAULT_THEME, primary: chosen, accent: chosen, mode };
}

export function SettingsProvider({ children }) {
  const { user } = useAuth();
  const [settings, setSettings] = useState(null);

  useEffect(() => {
    if (!user) {
      setSettings(null);
      return;
    }
    let cancelled = false;
    (async () => {
      // Keep retrying until settings load. Without this a single transient
      // failure (e.g. a dead socket on resume) left `settings` null forever and
      // the app wedged on the boot splash — the "stuck loading" bug. Backs off,
      // and self-heals as soon as the network is back.
      for (let attempt = 0; !cancelled; attempt++) {
        try {
          const d = await api.get('/settings', { timeoutMs: 10000 });
          if (cancelled) return;
          const theme = resolveTheme(d.settings);
          setSettings({ ...d.settings, theme });
          applyTheme(theme);
          rememberTheme(theme);
          return;
        } catch {
          if (cancelled) return;
          await new Promise((r) => setTimeout(r, Math.min(5000, 800 * (attempt + 1))));
        }
      }
    })();
    return () => { cancelled = true; };
  }, [user]);

  // Optimistic local update + persist. The whole design stays locked to the
  // default EXCEPT the user's chosen accent colour (theme.primary).
  const save = useCallback(async (next) => {
    const theme = resolveTheme(next);
    const stored = { ...next, theme };
    setSettings(stored);
    applyTheme(theme);
    rememberTheme(theme);
    const d = await api.put('/settings', { settings: stored });
    const t2 = resolveTheme(d.settings);
    setSettings({ ...d.settings, theme: t2 });
    return d.settings;
  }, []);

  const update = useCallback(
    (patch) => {
      if (!settings) return;
      return save({ ...settings, ...patch });
    },
    [settings, save]
  );

  return (
    <SettingsContext.Provider value={{ settings, setSettings, save, update, applyTheme }}>
      {children}
    </SettingsContext.Provider>
  );
}

export const useSettings = () => useContext(SettingsContext);
