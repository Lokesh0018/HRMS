import React, { createContext, useContext, useState, useEffect } from 'react';

const ThemeContext = createContext();

export const THEMES = {
  blue: {
    id: 'blue',
    name: 'Cyber Ocean',
    subtitle: 'High-Tech Deep Cobalt & Cyan',
    primary: '#0284c7',
    hover: '#0369a1',
    light: '#e0f2fe',
    border: '#7dd3fc',
    text: '#0369a1',
    badge: 'bg-sky-50 text-sky-700 border-sky-200 shadow-sky-100',
    navActive: 'bg-gradient-to-r from-sky-500 to-blue-600 text-white shadow-lg shadow-sky-500/25',
    btnPrimary: 'bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-white shadow-lg shadow-sky-500/30',
    swatch: 'bg-gradient-to-r from-sky-500 to-blue-600',
    gradient: 'linear-gradient(135deg, #0284c7 0%, #2563eb 50%, #4f46e5 100%)',
    glow: 'rgba(2, 132, 199, 0.35)',
    ring: 'focus:ring-sky-200 focus:border-sky-500'
  },
  green: {
    id: 'green',
    name: 'Emerald Matrix',
    subtitle: 'Vibrant Mint & Forest Teal',
    primary: '#059669',
    hover: '#047857',
    light: '#d1fae5',
    border: '#6ee7b7',
    text: '#047857',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200 shadow-emerald-100',
    navActive: 'bg-gradient-to-r from-emerald-500 to-teal-600 text-white shadow-lg shadow-emerald-500/25',
    btnPrimary: 'bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-white shadow-lg shadow-emerald-500/30',
    swatch: 'bg-gradient-to-r from-emerald-500 to-teal-600',
    gradient: 'linear-gradient(135deg, #10b981 0%, #059669 50%, #0d9488 100%)',
    glow: 'rgba(16, 185, 129, 0.35)',
    ring: 'focus:ring-emerald-200 focus:border-emerald-500'
  },
  violet: {
    id: 'violet',
    name: 'Royal Cyber Violet',
    subtitle: 'Neon Purple & Aurora Fuchsia',
    primary: '#7c3aed',
    hover: '#6d28d9',
    light: '#ede9fe',
    border: '#c4b5fd',
    text: '#6d28d9',
    badge: 'bg-purple-50 text-purple-700 border-purple-200 shadow-purple-100',
    navActive: 'bg-gradient-to-r from-violet-500 to-fuchsia-600 text-white shadow-lg shadow-violet-500/25',
    btnPrimary: 'bg-gradient-to-r from-violet-500 to-fuchsia-600 hover:from-violet-400 hover:to-fuchsia-500 text-white shadow-lg shadow-violet-500/30',
    swatch: 'bg-gradient-to-r from-violet-500 to-fuchsia-600',
    gradient: 'linear-gradient(135deg, #8b5cf6 0%, #7c3aed 50%, #c026d3 100%)',
    glow: 'rgba(139, 92, 246, 0.35)',
    ring: 'focus:ring-purple-200 focus:border-purple-500'
  },
  orange: {
    id: 'orange',
    name: 'Solar Amber',
    subtitle: 'Radiant Gold & Sunset Flare',
    primary: '#ea580c',
    hover: '#c2410c',
    light: '#ffedd5',
    border: '#fdba74',
    text: '#c2410c',
    badge: 'bg-amber-50 text-amber-800 border-amber-200 shadow-amber-100',
    navActive: 'bg-gradient-to-r from-amber-500 to-orange-600 text-white shadow-lg shadow-amber-500/25',
    btnPrimary: 'bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-400 hover:to-orange-500 text-white shadow-lg shadow-amber-500/30',
    swatch: 'bg-gradient-to-r from-amber-500 to-orange-600',
    gradient: 'linear-gradient(135deg, #f59e0b 0%, #ea580c 50%, #e11d48 100%)',
    glow: 'rgba(245, 158, 11, 0.35)',
    ring: 'focus:ring-amber-200 focus:border-amber-500'
  },
  cyan: {
    id: 'cyan',
    name: 'Neo Cyan Pulse',
    subtitle: 'Luminescent Turquoise & Electric Blue',
    primary: '#0891b2',
    hover: '#0e7490',
    light: '#cffafe',
    border: '#67e8f9',
    text: '#0e7490',
    badge: 'bg-cyan-50 text-cyan-700 border-cyan-200 shadow-cyan-100',
    navActive: 'bg-gradient-to-r from-cyan-500 to-blue-600 text-white shadow-lg shadow-cyan-500/25',
    btnPrimary: 'bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white shadow-lg shadow-cyan-500/30',
    swatch: 'bg-gradient-to-r from-cyan-500 to-blue-600',
    gradient: 'linear-gradient(135deg, #06b6d4 0%, #0891b2 50%, #2563eb 100%)',
    glow: 'rgba(6, 182, 212, 0.35)',
    ring: 'focus:ring-cyan-200 focus:border-cyan-500'
  },
  rose: {
    id: 'rose',
    name: 'Sunset Rose',
    subtitle: 'Vivid Raspberry & Velvet Crimson',
    primary: '#e11d48',
    hover: '#be123c',
    light: '#ffe4e6',
    border: '#fda4af',
    text: '#be123c',
    badge: 'bg-rose-50 text-rose-700 border-rose-200 shadow-rose-100',
    navActive: 'bg-gradient-to-r from-rose-500 to-pink-600 text-white shadow-lg shadow-rose-500/25',
    btnPrimary: 'bg-gradient-to-r from-rose-500 to-pink-600 hover:from-rose-400 hover:to-pink-500 text-white shadow-lg shadow-rose-500/30',
    swatch: 'bg-gradient-to-r from-rose-500 to-pink-600',
    gradient: 'linear-gradient(135deg, #f43f5e 0%, #e11d48 50%, #9333ea 100%)',
    glow: 'rgba(244, 63, 94, 0.35)',
    ring: 'focus:ring-rose-200 focus:border-rose-500'
  }
};

export function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(() => {
    return localStorage.getItem('shm_theme') || 'blue';
  });

  useEffect(() => {
    localStorage.setItem('shm_theme', theme);
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  const currentThemeConfig = THEMES[theme] || THEMES.blue;

  return (
    <ThemeContext.Provider value={{ theme, setTheme, themeConfig: currentThemeConfig, themes: THEMES }}>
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
