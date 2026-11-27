import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { ZoomIn, ZoomOut, RotateCcw, Check, X, Move, Sparkles } from 'lucide-react';

/**
 * WhatsApp-Style Profile Photo Adjuster Modal
 * Provides pan (drag), zoom (slider/wheel/pinch), boundary-constrained positioning,
 * and high-resolution canvas cropping matching the exact Admin avatar aspect ratio.
 */
export default function PhotoAdjusterModal({ isOpen, imageFile, onCancel, onApply }) {
  const [imageSrc, setImageSrc] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [naturalSize, setNaturalSize] = useState({ width: 0, height: 0 });
  const [baseScale, setBaseScale] = useState(1);

  const containerRef = useRef(null);
  const imageRef = useRef(null);
  const touchDistanceRef = useRef(null);

  // Fixed crop frame dimensions (in px within viewport)
  const CROP_SIZE = 240;

  // Escape key handler to close modal
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onCancel]);

  // Load image when file changes
  useEffect(() => {
    if (!imageFile) {
      setImageSrc(null);
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        setNaturalSize({ width: img.naturalWidth, height: img.naturalHeight });
        // Calculate base scale so image fully covers the crop frame
        const scale = Math.max(CROP_SIZE / img.naturalWidth, CROP_SIZE / img.naturalHeight);
        setBaseScale(scale);
        setZoom(1);
        setPosition({ x: 0, y: 0 });
      };
      img.src = e.target.result;
      setImageSrc(e.target.result);
    };
    reader.readAsDataURL(imageFile);

    return () => {
      setImageSrc(null);
    };
  }, [imageFile]);

  // Constrain position so image covers the crop frame without empty borders
  const clampPosition = useCallback((pos, currentZoom) => {
    if (!naturalSize.width || !naturalSize.height) return pos;

    const totalScale = baseScale * currentZoom;
    const currentWidth = naturalSize.width * totalScale;
    const currentHeight = naturalSize.height * totalScale;

    // Max displacement from center
    const maxX = Math.max(0, (currentWidth - CROP_SIZE) / 2);
    const maxY = Math.max(0, (currentHeight - CROP_SIZE) / 2);

    return {
      x: Math.min(maxX, Math.max(-maxX, pos.x)),
      y: Math.min(maxY, Math.max(-maxY, pos.y))
    };
  }, [baseScale, naturalSize]);

  // Handle Zoom change with clamping
  const handleZoomChange = (newZoom) => {
    const clampedZoom = Math.min(3, Math.max(1, newZoom));
    setZoom(clampedZoom);
    setPosition((prev) => clampPosition(prev, clampedZoom));
  };

  // Mouse drag handlers
  const handleMouseDown = (e) => {
    e.preventDefault();
    setIsDragging(true);
    setDragStart({ x: e.clientX - position.x, y: e.clientY - position.y });
  };

  const handleMouseMove = (e) => {
    if (!isDragging) return;
    const newPos = {
      x: e.clientX - dragStart.x,
      y: e.clientY - dragStart.y
    };
    setPosition(clampPosition(newPos, zoom));
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  // Wheel to zoom
  const handleWheel = (e) => {
    e.preventDefault();
    const zoomDelta = e.deltaY * -0.0015;
    handleZoomChange(zoom + zoomDelta);
  };

  // Touch handlers (Drag & Pinch-to-zoom)
  const handleTouchStart = (e) => {
    if (e.touches.length === 1) {
      setIsDragging(true);
      setDragStart({
        x: e.touches[0].clientX - position.x,
        y: e.touches[0].clientY - position.y
      });
      touchDistanceRef.current = null;
    } else if (e.touches.length === 2) {
      setIsDragging(false);
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      touchDistanceRef.current = Math.hypot(dx, dy);
    }
  };

  const handleTouchMove = (e) => {
    if (e.touches.length === 1 && isDragging) {
      const newPos = {
        x: e.touches[0].clientX - dragStart.x,
        y: e.touches[0].clientY - dragStart.y
      };
      setPosition(clampPosition(newPos, zoom));
    } else if (e.touches.length === 2 && touchDistanceRef.current) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const newDistance = Math.hypot(dx, dy);
      const factor = newDistance / touchDistanceRef.current;
      handleZoomChange(zoom * factor);
      touchDistanceRef.current = newDistance;
    }
  };

  const handleTouchEnd = () => {
    setIsDragging(false);
    touchDistanceRef.current = null;
  };

  // Reset to original center
  const handleReset = () => {
    setZoom(1);
    setPosition({ x: 0, y: 0 });
  };

  // Generate high-resolution cropped File on Apply
  const handleApplyCrop = () => {
    if (!imageRef.current || !naturalSize.width) return;

    const OUTPUT_SIZE = 512; // High-res avatar
    const canvas = document.createElement('canvas');
    canvas.width = OUTPUT_SIZE;
    canvas.height = OUTPUT_SIZE;
    const ctx = canvas.getContext('2d');

    if (!ctx) return;

    const totalScale = baseScale * zoom;
    const currentWidth = naturalSize.width * totalScale;
    const currentHeight = naturalSize.height * totalScale;

    // Convert display position to natural image coordinates
    // Center of crop box in image space
    const centerDisplayX = currentWidth / 2 - position.x;
    const centerDisplayY = currentHeight / 2 - position.y;

    const sourceCropWidth = CROP_SIZE / totalScale;
    const sourceCropHeight = CROP_SIZE / totalScale;

    const sourceX = (centerDisplayX - CROP_SIZE / 2) / totalScale;
    const sourceY = (centerDisplayY - CROP_SIZE / 2) / totalScale;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    ctx.drawImage(
      imageRef.current,
      sourceX,
      sourceY,
      sourceCropWidth,
      sourceCropHeight,
      0,
      0,
      OUTPUT_SIZE,
      OUTPUT_SIZE
    );

    canvas.toBlob(
      (blob) => {
        if (!blob) {
          onCancel();
          return;
        }
        // The canvas always encodes JPEG, so the name must end in .jpg whatever the
        // source was (PNG/WebP). The server checks the bytes against the extension.
        const baseName = (imageFile.name || '').replace(/\.[^.]+$/, '') || `avatar_${Date.now()}`;
        const croppedFile = new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' });
        onApply(croppedFile);
      },
      'image/jpeg',
      0.92
    );
  };

  if (!isOpen || !imageSrc || typeof document === 'undefined') return null;

  const totalScale = baseScale * zoom;

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-md animate-in fade-in duration-200 select-none overflow-y-auto">
      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-2xl w-full max-w-md my-auto overflow-hidden flex flex-col animate-in zoom-in-95 duration-200 max-h-[92vh]">
        
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/60 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-blue-50 text-blue-600">
              <Move size={16} />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900 leading-tight">Adjust Photo</h3>
              <p className="text-xs text-slate-500 font-medium">Drag & zoom to position your profile photo</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="p-2 text-slate-400 hover:text-slate-700 rounded-xl hover:bg-slate-100 transition-colors cursor-pointer"
            title="Cancel"
          >
            <X size={18} />
          </button>
        </div>

        {/* Interactive Cropper Area */}
        <div
          ref={containerRef}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          onWheel={handleWheel}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          className={`relative h-64 sm:h-76 w-full bg-slate-950 overflow-hidden flex items-center justify-center cursor-grab shrink-0 ${
            isDragging ? 'cursor-grabbing' : ''
          }`}
        >
          {/* Draggable & Scalable Image */}
          <img
            ref={imageRef}
            src={imageSrc}
            alt="Crop Preview"
            draggable={false}
            style={{
              width: naturalSize.width * totalScale,
              height: naturalSize.height * totalScale,
              maxWidth: 'none',
              maxHeight: 'none',
              transform: `translate(${position.x}px, ${position.y}px)`,
              transition: isDragging ? 'none' : 'transform 0.05s ease-out'
            }}
            className="pointer-events-none select-none"
          />

          {/* WhatsApp-Style Dark Mask with Fixed Squircle Cutout */}
          <div
            className="absolute pointer-events-none rounded-3xl border-2 border-white/90 shadow-2xl transition-all"
            style={{
              width: `${CROP_SIZE}px`,
              height: `${CROP_SIZE}px`,
              boxShadow: '0 0 0 9999px rgba(15, 23, 42, 0.65)'
            }}
          >
            {/* Subtle Grid Guidelines */}
            <div className="absolute inset-0 grid grid-cols-3 grid-rows-3 pointer-events-none opacity-30">
              <div className="border-r border-b border-white/50" />
              <div className="border-r border-b border-white/50" />
              <div className="border-b border-white/50" />
              <div className="border-r border-b border-white/50" />
              <div className="border-r border-b border-white/50" />
              <div className="border-b border-white/50" />
              <div className="border-r border-white/50" />
              <div className="border-r border-white/50" />
              <div />
            </div>
          </div>

          {/* Hint Overlay */}
          <div className="absolute top-3 inset-x-0 flex justify-center pointer-events-none">
            <span className="text-[11px] font-bold text-white/80 bg-black/40 backdrop-blur-xs px-3 py-1 rounded-full shadow-xs">
              Drag to reposition • Scroll to zoom
            </span>
          </div>
        </div>

        {/* Zoom & Reset Controls */}
        <div className="p-4 sm:p-5 bg-slate-50/50 border-t border-slate-100 space-y-4 shrink-0">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => handleZoomChange(zoom - 0.2)}
              className="p-2 text-slate-600 hover:text-blue-600 hover:bg-white rounded-xl border border-slate-200/80 shadow-2xs transition-all cursor-pointer active:scale-95"
              title="Zoom Out"
            >
              <ZoomOut size={16} />
            </button>

            <input
              type="range"
              min="1"
              max="3"
              step="0.01"
              value={zoom}
              onChange={(e) => handleZoomChange(parseFloat(e.target.value))}
              className="flex-1 h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-blue-600 focus:outline-none"
            />

            <button
              type="button"
              onClick={() => handleZoomChange(zoom + 0.2)}
              className="p-2 text-slate-600 hover:text-blue-600 hover:bg-white rounded-xl border border-slate-200/80 shadow-2xs transition-all cursor-pointer active:scale-95"
              title="Zoom In"
            >
              <ZoomIn size={16} />
            </button>

            <button
              type="button"
              onClick={handleReset}
              className="p-2 text-slate-600 hover:text-blue-600 hover:bg-white rounded-xl border border-slate-200/80 shadow-2xs transition-all cursor-pointer active:scale-95 ml-1"
              title="Reset Position"
            >
              <RotateCcw size={16} />
            </button>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-3 pt-1">
            <button
              type="button"
              onClick={onCancel}
              className="px-5 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-700 font-bold text-xs sm:text-sm transition-all cursor-pointer active:scale-98"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleApplyCrop}
              className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 active:scale-98 text-white font-bold text-xs sm:text-sm flex items-center gap-2 shadow-md shadow-blue-500/20 transition-all cursor-pointer"
            >
              <Check size={16} className="stroke-[3]" />
              <span>Apply & Save</span>
            </button>
          </div>
        </div>

      </div>
    </div>,
    document.body
  );
}
