import React, { createContext, useContext, useEffect } from 'react';

const ThemeContext = createContext();

// Single brand theme matching the login page (SHM logo navy + royal blue).
// The old multi-palette picker was removed; THEMES keeps its shape so every
// consumer of `themeConfig` keeps working unchanged.
export const THEMES = {
  shm: {
    id: 'shm',
    name: 'SHM Brand',
    subtitle: 'Navy & Royal Blue',
    primary: '#0C62B4',
    hover: '#0A4E92',
    light: '#EAF2FD',
    border: '#A9C9F2',
    text: '#0A4E92',
    badge: 'bg-[#EAF2FD] text-[#0A4E92] border-[#C9DCF6] shadow-brand-100',
    navActive: 'bg-gradient-to-r from-[#071F44] to-[#0C62B4] text-white shadow-lg shadow-[#0C62B4]/25',
    btnPrimary: 'bg-gradient-to-r from-[#071F44] to-[#0C62B4] hover:from-[#0B2C5E] hover:to-[#0F77D2] text-white shadow-lg shadow-[#0C62B4]/30',
    swatch: 'bg-gradient-to-r from-[#071F44] to-[#0C62B4]',
    gradient: 'linear-gradient(135deg, #071F44 0%, #0B2C5E 45%, #0C62B4 100%)',
    glow: 'rgba(12, 98, 180, 0.28)',
    ring: 'focus:ring-brand-200 focus:border-[#0C62B4]'
  }
};

const BRAND_THEME_ID = 'shm';

export function ThemeProvider({ children }) {
  useEffect(() => {
    // Clear any palette saved by the old picker and pin the brand theme
    try { localStorage.removeItem('shm_theme'); } catch { /* storage unavailable */ }
    document.documentElement.setAttribute('data-theme', BRAND_THEME_ID);
  }, []);

  const value = {
    theme: BRAND_THEME_ID,
    setTheme: () => {}, // kept for backwards compatibility; theme is fixed
    themeConfig: THEMES[BRAND_THEME_ID],
    themes: THEMES
  };

  return (
    <ThemeContext.Provider value={value}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
}
