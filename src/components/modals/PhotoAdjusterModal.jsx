import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { ZoomIn, ZoomOut, RotateCcw, Check, X, Move } from 'lucide-react';
import { Button, IconButton } from '../ui';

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
    <div className="fixed inset-0 z-[9999] flex select-none items-end justify-center bg-brand-950/50 sm:items-center sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="photo-adjuster-title"
        className="shm-sheet glass-strong flex max-h-[92dvh] w-full flex-col overflow-hidden max-sm:overflow-y-auto max-sm:overscroll-contain rounded-t-[24px] sm:max-h-[90vh] sm:max-w-[440px] sm:rounded-card"
      >
        <span className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line-strong sm:hidden" aria-hidden="true" />

        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-line px-5 max-sm:px-4 py-4">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-500" aria-hidden="true">
              <Move size={18} />
            </span>
            <div className="min-w-0">
              <h3 id="photo-adjuster-title" className="font-display text-base font-semibold leading-6 text-ink">Adjust photo</h3>
              <p className="mt-0.5 text-[13px] leading-5 text-ink-3">Drag and zoom to position your profile photo</p>
            </div>
          </div>
          <IconButton icon={X} label="Cancel" size="sm" onClick={onCancel} />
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
          className={`relative flex h-64 w-full shrink-0 touch-none cursor-grab items-center justify-center overflow-hidden bg-brand-950 sm:h-76 ${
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

          {/* Dark mask with fixed rounded-square cutout */}
          <div
            className="pointer-events-none absolute rounded-3xl border-2 border-white/90"
            style={{
              width: `${CROP_SIZE}px`,
              height: `${CROP_SIZE}px`,
              boxShadow: '0 0 0 9999px rgba(7, 31, 68, 0.62)'
            }}
          >
            {/* Subtle Grid Guidelines */}
            <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3 opacity-30">
              <div className="border-b border-r border-white/50" />
              <div className="border-b border-r border-white/50" />
              <div className="border-b border-white/50" />
              <div className="border-b border-r border-white/50" />
              <div className="border-b border-r border-white/50" />
              <div className="border-b border-white/50" />
              <div className="border-r border-white/50" />
              <div className="border-r border-white/50" />
              <div />
            </div>
          </div>

          {/* Hint Overlay */}
          <div className="pointer-events-none absolute inset-x-0 top-3 flex justify-center">
            <span className="rounded-full bg-brand-950/75 px-3 py-1 text-[11px] font-medium text-white">
              Drag to reposition, scroll to zoom
            </span>
          </div>
        </div>

        {/* Zoom & Reset Controls */}
        <div className="shrink-0 px-5 max-sm:px-4 py-4">
          <div className="flex items-center gap-2">
            <IconButton icon={ZoomOut} label="Zoom Out" variant="secondary" size="sm" onClick={() => handleZoomChange(zoom - 0.2)} />

            <input
              type="range"
              min="1"
              max="3"
              step="0.01"
              value={zoom}
              onChange={(e) => handleZoomChange(parseFloat(e.target.value))}
              aria-label="Zoom"
              className="h-1.5 min-w-0 flex-1 cursor-pointer appearance-none rounded-full bg-muted accent-brand-500 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-500"
            />

            <IconButton icon={ZoomIn} label="Zoom In" variant="secondary" size="sm" onClick={() => handleZoomChange(zoom + 0.2)} />

            <IconButton icon={RotateCcw} label="Reset Position" variant="ghost" size="sm" className="ml-1" onClick={handleReset} />
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-line bg-subtle px-5 max-sm:px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:items-center sm:justify-end [&>*]:h-11 [&>*]:w-full sm:[&>*]:h-9 sm:[&>*]:w-auto">
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="primary" icon={Check} onClick={handleApplyCrop}>
            Apply &amp; save
          </Button>
        </div>

      </div>
    </div>,
    document.body
  );
}
