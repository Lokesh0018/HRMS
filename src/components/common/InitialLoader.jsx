import React, { useState, useEffect } from 'react';

export default function InitialLoader({ onComplete, duration = 2000 }) {
  const [fade, setFade] = useState(false);

  useEffect(() => {
    const fadeTimer = setTimeout(() => {
      setFade(true);
    }, duration - 400);

    const completeTimer = setTimeout(() => {
      if (onComplete) onComplete();
    }, duration);

    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(completeTimer);
    };
  }, [duration, onComplete]);

  return (
    <div className={`fixed inset-0 z-[99999] flex flex-col items-center justify-center bg-gradient-to-b from-[#ffffff] via-[#f8fafc] to-[#e8edf4] select-none transition-opacity duration-500 ${
      fade ? 'opacity-0 pointer-events-none' : 'opacity-100'
    }`}>
      
      {/* Subtle Ambient Glow */}
      <div className="absolute w-[500px] h-[500px] rounded-full bg-cyan-400/10 blur-3xl pointer-events-none" />

      {/* Main Center Composition */}
      <div className="relative flex flex-col items-center justify-center animate-in zoom-in-95 duration-500">
        
        {/* Soft 3D Floor Shadow */}
        <div className="absolute -bottom-6 sm:-bottom-8 w-60 sm:w-72 h-10 sm:h-12 bg-slate-900/20 rounded-[100%] blur-md pointer-events-none scale-y-75" />

        {/* Outer Circular Navy/Dark Bezel */}
        <div className="relative w-64 h-64 sm:w-72 sm:h-72 rounded-full p-2.5 bg-gradient-to-b from-[#172c47] via-[#0e2139] to-[#071322] shadow-[0_24px_60px_-10px_rgba(11,37,69,0.35),0_0_0_1px_rgba(255,255,255,0.4)_inset] flex items-center justify-center transition-transform duration-700 hover:scale-102">
          
          {/* Inner White Beveled Core */}
          <div className="w-full h-full rounded-full bg-white p-4 shadow-[inset_0_4px_12px_rgba(0,0,0,0.06)] border border-slate-200/80 flex items-center justify-center overflow-hidden">
            <img
              src="/logo.webp"
              alt="SHM Technologies - Innovating The Future"
              className="w-full h-full object-contain drop-shadow-sm select-none"
            />
          </div>

        </div>

        {/* Typing / Initializing Telemetry Caption with Blinking Cyan Cursor */}
        <div className="mt-10 sm:mt-12 flex items-center gap-1.5 font-mono text-[11px] sm:text-xs font-black tracking-widest text-[#0B2545] uppercase">
          <span>Initializing SHM Technologies...</span>
          <span className="inline-block w-2 sm:w-2.5 h-3.5 sm:h-4 bg-[#00A8E8] animate-pulse" />
        </div>

      </div>

    </div>
  );
}
