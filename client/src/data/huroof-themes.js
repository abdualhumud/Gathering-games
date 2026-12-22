// ══════════════════════════════════════════════════════════════════════════
// Huroof Game — Theme Configuration
// Each theme defines two team colors plus accent and background.
// Teams beyond 2 pick from DEFAULT_TEAM_COLORS in HuroofPage.jsx.
// ══════════════════════════════════════════════════════════════════════════

/**
 * makeTeam(hexColor) — builds dim / border / glow variants from a hex color.
 */
function makeTeam(hex) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return {
    main:   hex,
    dim:    `rgba(${r},${g},${b},0.15)`,
    border: `rgba(${r},${g},${b},0.30)`,
    glow:   `rgba(${r},${g},${b},0.40)`,
  };
}


/**
 * inkColor(hex, minRatio) — the same hue, darkened just enough to reach
 * `minRatio` contrast against white. Team colours are bright (made for fills),
 * so use ink(c) for coloured TEXT on light surfaces and fill(c) for solid
 * backgrounds that carry white text (large text → 3:1).
 */
function relLum(r, g, b) {
  const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
export function inkColor(hex, minRatio = 4.5) {
  if (typeof hex !== 'string' || !/^#[0-9a-f]{6}$/i.test(hex)) return hex;
  let r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
  for (let i = 0; i < 40 && 1.05 / (relLum(r, g, b) + 0.05) < minRatio; i++) {
    r = Math.round(r * 0.94); g = Math.round(g * 0.94); b = Math.round(b * 0.94);
  }
  return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
}
export const ink = c => inkColor(c, 5.2);   // a little extra: text often sits on a tinted chip
export const fill = c => inkColor(c, 3);

// ── Preset Themes ─────────────────────────────────────────────────────────────

const HUROOF_THEMES = {
  classic: {
    id: 'classic', name: 'كلاسيكي',
    teamA:  makeTeam('#22c55e'),
    teamB:  makeTeam('#f97316'),
    accent: '#fbbf24', accentDim: 'rgba(251,191,36,0.15)',
    bg: '#0d0d1a', surface: '#181830',
    labelA: 'الأخضر', labelB: 'البرتقالي',
  },
  ocean: {
    id: 'ocean', name: 'محيط',
    teamA:  makeTeam('#3b82f6'),
    teamB:  makeTeam('#14b8a6'),
    accent: '#67e8f9', accentDim: 'rgba(103,232,249,0.15)',
    bg: '#0a1628', surface: '#132240',
    labelA: 'الأزرق', labelB: 'التركواز',
  },
  fire: {
    id: 'fire', name: 'ناري',
    teamA:  makeTeam('#ef4444'),
    teamB:  makeTeam('#eab308'),
    accent: '#fb923c', accentDim: 'rgba(251,146,60,0.15)',
    bg: '#1a0a0a', surface: '#2a1515',
    labelA: 'الأحمر', labelB: 'الذهبي',
  },
  royal: {
    id: 'royal', name: 'ملكي',
    teamA:  makeTeam('#a855f7'),
    teamB:  makeTeam('#fbbf24'),
    accent: '#c084fc', accentDim: 'rgba(192,132,252,0.15)',
    bg: '#120a20', surface: '#1e1535',
    labelA: 'البنفسجي', labelB: 'الذهبي',
  },
  neon: {
    id: 'neon', name: 'نيون',
    teamA:  makeTeam('#06b6d4'),
    teamB:  makeTeam('#ec4899'),
    accent: '#a3e635', accentDim: 'rgba(163,230,53,0.15)',
    bg: '#0a0a14', surface: '#141428',
    labelA: 'السماوي', labelB: 'الوردي',
  },
  desert: {
    id: 'desert', name: 'صحراء',
    teamA:  makeTeam('#d97706'),
    teamB:  makeTeam('#0891b2'),
    accent: '#f59e0b', accentDim: 'rgba(245,158,11,0.15)',
    bg: '#1a1006', surface: '#261a08',
    labelA: 'الذهبي', labelB: 'الأزرق',
  },
  midnight: {
    id: 'midnight', name: 'منتصف الليل',
    teamA:  makeTeam('#818cf8'),
    teamB:  makeTeam('#34d399'),
    accent: '#f0abfc', accentDim: 'rgba(240,171,252,0.15)',
    bg: '#030712', surface: '#111827',
    labelA: 'البنفسجي', labelB: 'الأخضر',
  },
  rose: {
    id: 'rose', name: 'وردي',
    teamA:  makeTeam('#f43f5e'),
    teamB:  makeTeam('#8b5cf6'),
    accent: '#fb7185', accentDim: 'rgba(251,113,133,0.15)',
    bg: '#1a0814', surface: '#2a101e',
    labelA: 'الوردي', labelB: 'البنفسجي',
  },
};

export default HUROOF_THEMES;

// ── Storage helpers ───────────────────────────────────────────────────────────

const THEME_KEY = 'huroof-theme-v2';

/** Return the saved theme object, falling back to classic. */
export function getSavedTheme() {
  try {
    const raw = localStorage.getItem(THEME_KEY);
    if (!raw) return HUROOF_THEMES.classic;
    // Stored as preset ID string
    if (HUROOF_THEMES[raw]) return HUROOF_THEMES[raw];
    // Stored as custom JSON object
    const obj = JSON.parse(raw);
    if (obj && obj.teamA) return obj;
  } catch { /* ignore */ }
  return HUROOF_THEMES.classic;
}

/** Persist a theme (either a preset ID string, or a custom theme object). */
export function saveTheme(themeOrId) {
  try {
    if (typeof themeOrId === 'string') {
      localStorage.setItem(THEME_KEY, themeOrId);
    } else {
      localStorage.setItem(THEME_KEY, JSON.stringify(themeOrId));
    }
  } catch { /* ignore */ }
}

/**
 * buildCustomTheme(teamAHex, teamBHex, [accentHex])
 * Creates a theme object from raw hex color codes.
 * @param {string} teamAHex  - e.g. "#ff0055"
 * @param {string} teamBHex  - e.g. "#0055ff"
 * @param {string} [accentHex] - optional accent color, defaults to gold
 */
export function buildCustomTheme(teamAHex, teamBHex, accentHex = '#fbbf24') {
  const ar = parseInt(accentHex.slice(1,3),16);
  const ag = parseInt(accentHex.slice(3,5),16);
  const ab = parseInt(accentHex.slice(5,7),16);
  return {
    id:      'custom',
    name:    'مخصص',
    teamA:   makeTeam(teamAHex),
    teamB:   makeTeam(teamBHex),
    accent:  accentHex,
    accentDim: `rgba(${ar},${ag},${ab},0.15)`,
    bg:      '#0d0d1a',
    surface: '#181830',
    labelA:  'الفريق أ',
    labelB:  'الفريق ب',
  };
}

/**
 * applyThemeCSS(theme)
 * Writes all theme CSS custom properties to :root.
 */
export function applyThemeCSS(theme) {
  if (!theme) return;
  const root = document.documentElement;
  const set = (prop, val) => val && root.style.setProperty(prop, val);
  set('--huroof-team-a',        theme.teamA?.main);
  set('--huroof-team-a-dim',    theme.teamA?.dim);
  set('--huroof-team-a-border', theme.teamA?.border);
  set('--huroof-team-a-glow',   theme.teamA?.glow);
  set('--huroof-team-b',        theme.teamB?.main);
  set('--huroof-team-b-dim',    theme.teamB?.dim);
  set('--huroof-team-b-border', theme.teamB?.border);
  set('--huroof-team-b-glow',   theme.teamB?.glow);
  // Light UI: the accent must read on white, so it follows team A's colour;
  // backgrounds are the platform's light surfaces (theme.bg/surface are legacy).
  set('--huroof-accent',        theme.teamA?.main || theme.accent);
  set('--huroof-accent-dim',    theme.teamA?.dim || theme.accentDim);
  set('--huroof-accent-ink',    ink(theme.teamA?.main || theme.accent));
  set('--huroof-accent-fill',   fill(theme.teamA?.main || theme.accent));
  set('--huroof-team-a-ink',    ink(theme.teamA?.main));
  set('--huroof-team-b-ink',    ink(theme.teamB?.main));
  set('--huroof-bg',            '#f6f4f0');
  set('--huroof-surface',       '#ffffff');
}
