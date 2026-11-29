"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";

export interface RubberSegmentOption {
  value: string;
  label: string;
  icon?: React.ReactNode;
  badge?: string | number;
  badgeColor?: string;
}

export interface RubberSegmentProps {
  options: (string | RubberSegmentOption)[];
  value: string;
  onChange: (value: string) => void;
  className?: string;
  size?: "sm" | "md" | "lg";
  variant?: "light" | "blue";
  disabled?: boolean;
  ariaLabel?: string;
}

export function RubberSegment({
  options,
  value,
  onChange,
  className = "",
  size = "md",
  variant = "light",
  disabled = false,
  ariaLabel = "Pilihan Segmen",
}: RubberSegmentProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const prevIndexRef = useRef<number>(-1);

  // Normalize options to object form
  const normalizedOptions: RubberSegmentOption[] = options.map((opt) =>
    typeof opt === "string" ? { value: opt, label: opt } : opt
  );

  const activeIndex = normalizedOptions.findIndex((opt) => opt.value === value);

  // Rubber Thumb Physical Position & Elastic Stretch State
  const [thumbStyle, setThumbStyle] = useState<{
    left: number;
    width: number;
    scaleX: number;
    transitionDuration: string;
  }>({
    left: 4,
    width: 60,
    scaleX: 1,
    transitionDuration: "0ms",
  });

  const [isStretching, setIsStretching] = useState(false);

  // Recalculate thumb position and trigger elastic stretch animation
  const updateThumbPosition = useCallback(
    (targetIndex: number, animate: boolean = true) => {
      if (targetIndex < 0 || !itemRefs.current[targetIndex]) return;

      const targetEl = itemRefs.current[targetIndex];
      if (!targetEl) return;

      const newLeft = targetEl.offsetLeft;
      const newWidth = targetEl.offsetWidth;

      if (!animate || prevIndexRef.current === -1 || prevIndexRef.current === targetIndex) {
        setThumbStyle({
          left: newLeft,
          width: newWidth,
          scaleX: 1,
          transitionDuration: "250ms",
        });
        prevIndexRef.current = targetIndex;
        return;
      }

      // Calculate travel distance and apply rubber stretch
      const distance = Math.abs(targetIndex - prevIndexRef.current);
      const stretchRatio = Math.min(1.22, 1.05 + distance * 0.06);

      setIsStretching(true);
      setThumbStyle({
        left: newLeft,
        width: newWidth,
        scaleX: stretchRatio,
        transitionDuration: "320ms",
      });

      prevIndexRef.current = targetIndex;

      // Elastic squash-back to 1.0 after arriving
      const timer = setTimeout(() => {
        setThumbStyle((prev) => ({
          ...prev,
          scaleX: 1,
        }));
        setIsStretching(false);
      }, 160);

      return () => clearTimeout(timer);
    },
    []
  );

  useEffect(() => {
    updateThumbPosition(activeIndex >= 0 ? activeIndex : 0, true);
  }, [activeIndex, updateThumbPosition]);

  // Handle window resize to keep thumb aligned
  useEffect(() => {
    const handleResize = () => {
      updateThumbPosition(activeIndex >= 0 ? activeIndex : 0, false);
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [activeIndex, updateThumbPosition]);

  // Size configurations
  const sizeClasses = {
    sm: "p-0.5 text-xs",
    md: "p-1 text-xs",
    lg: "p-1.5 text-sm",
  }[size];

  const itemPadding = {
    sm: "px-2.5 py-1",
    md: "px-3 py-1.5",
    lg: "px-4 py-2",
  }[size];

  return (
    <div
      ref={containerRef}
      role="radiogroup"
      aria-label={ariaLabel}
      className={`relative inline-flex items-center bg-slate-100 rounded-xl select-none border border-slate-200/70 ${sizeClasses} ${className}`}
    >
      {/* Elastic Rubber Thumb */}
      <div
        className={`absolute top-1 bottom-1 rounded-lg pointer-events-none transition-all ease-[cubic-bezier(0.34,1.56,0.64,1)] origin-center ${
          variant === "blue"
            ? "bg-blue-600 shadow-sm border border-blue-500/80"
            : "bg-white shadow-xs border border-slate-200/80"
        }`}
        style={{
          left: `${thumbStyle.left}px`,
          width: `${thumbStyle.width}px`,
          transform: `scaleX(${thumbStyle.scaleX})`,
          transitionDuration: thumbStyle.transitionDuration,
          transitionProperty: "left, width, transform",
        }}
      />

      {/* Segment Option Buttons */}
      {normalizedOptions.map((opt, idx) => {
        const isSelected = opt.value === value;

        return (
          <button
            key={opt.value}
            ref={(el) => {
              itemRefs.current[idx] = el;
            }}
            type="button"
            role="radio"
            aria-checked={isSelected}
            disabled={disabled}
            onClick={() => {
              if (opt.value !== value) {
                onChange(opt.value);
              }
            }}
            className={`relative z-10 inline-flex items-center justify-center font-semibold rounded-lg transition-colors duration-150 cursor-pointer outline-none ${itemPadding} ${
              isSelected
                ? variant === "blue"
                  ? "text-white"
                  : "text-slate-900"
                : "text-slate-500 hover:text-slate-800"
            } ${disabled ? "opacity-50 cursor-not-allowed" : ""}`}
          >
            <div className="flex items-center gap-1.5">
              {opt.icon && <span className="shrink-0">{opt.icon}</span>}
              <span className="truncate">{opt.label}</span>
              {opt.badge !== undefined && (
                <span
                  className={`ml-1 px-1.5 py-0.2 rounded-full text-[10px] font-semibold ${
                    opt.badgeColor ||
                    (isSelected
                      ? "bg-blue-100 text-blue-700"
                      : "bg-slate-200 text-slate-600")
                  }`}
                >
                  {opt.badge}
                </span>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
}
