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
    primary: '#1560D0',
    hover: '#0F4FB0',
    light: '#EAF2FD',
    border: '#A9C9F2',
    text: '#0F4FB0',
    badge: 'bg-[#EAF2FD] text-[#0F4FB0] border-[#C9DCF6] shadow-blue-100',
    navActive: 'bg-gradient-to-r from-[#0A1B3D] to-[#1560D0] text-white shadow-lg shadow-[#1560D0]/25',
    btnPrimary: 'bg-gradient-to-r from-[#0A1B3D] to-[#1560D0] hover:from-[#13306E] hover:to-[#2B8BE6] text-white shadow-lg shadow-[#1560D0]/30',
    swatch: 'bg-gradient-to-r from-[#0A1B3D] to-[#1560D0]',
    gradient: 'linear-gradient(135deg, #0A1B3D 0%, #13306E 45%, #1560D0 100%)',
    glow: 'rgba(21, 96, 208, 0.28)',
    ring: 'focus:ring-blue-200 focus:border-[#1560D0]'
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
