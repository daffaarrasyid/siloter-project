"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import { ChevronDown, Check } from "lucide-react";

export interface GlideSelectOption {
  value: string;
  label: string;
  tag?: string;
  icon?: React.ReactNode;
}

export interface GlideSelectProps {
  options: (string | GlideSelectOption)[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  dropdownClassName?: string;
  size?: "sm" | "md" | "lg";
  disabled?: boolean;
  prefixIcon?: React.ReactNode;
  ariaLabel?: string;
  direction?: "auto" | "up" | "down";
}

export function GlideSelect({
  options,
  value,
  onChange,
  placeholder = "Pilih opsi...",
  className = "",
  dropdownClassName = "",
  size = "md",
  disabled = false,
  prefixIcon,
  ariaLabel,
  direction = "auto",
}: GlideSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [openUpward, setOpenUpward] = useState(direction === "up");
  const [highlightIndex, setHighlightIndex] = useState<number | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // Normalize options to object form
  const normalizedOptions: GlideSelectOption[] = options.map((opt) =>
    typeof opt === "string" ? { value: opt, label: opt } : opt
  );

  const selectedIndex = normalizedOptions.findIndex((opt) => opt.value === value);
  const selectedOption = selectedIndex >= 0 ? normalizedOptions[selectedIndex] : null;

  // Set highlight to selected item and determine upward/downward placement upon opening
  useEffect(() => {
    if (isOpen) {
      setHighlightIndex(selectedIndex >= 0 ? selectedIndex : 0);
      if (direction === "up") {
        setOpenUpward(true);
      } else if (direction === "down") {
        setOpenUpward(false);
      } else if (containerRef.current && typeof window !== "undefined") {
        const rect = containerRef.current.getBoundingClientRect();
        const spaceBelow = window.innerHeight - rect.bottom;
        const spaceAbove = rect.top;
        setOpenUpward(spaceBelow < 220 && spaceAbove > spaceBelow);
      }
    }
  }, [isOpen, selectedIndex, direction]);

  // Handle outside click to close
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isOpen]);

  // Keyboard navigation
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;

    if (!isOpen) {
      if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") {
        e.preventDefault();
        setIsOpen(true);
      }
      return;
    }

    if (e.key === "Escape") {
      e.preventDefault();
      setIsOpen(false);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightIndex((prev) =>
        prev === null || prev >= normalizedOptions.length - 1 ? 0 : prev + 1
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightIndex((prev) =>
        prev === null || prev <= 0 ? normalizedOptions.length - 1 : prev - 1
      );
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (highlightIndex !== null && normalizedOptions[highlightIndex]) {
        onChange(normalizedOptions[highlightIndex].value);
        setIsOpen(false);
      }
    }
  };

  // Get dimensions of highlighted item for smooth glide highlight pill
  const [highlightStyle, setHighlightStyle] = useState<{
    top: number;
    height: number;
    opacity: number;
  }>({ top: 0, height: 36, opacity: 0 });

  const updateHighlight = useCallback(() => {
    if (highlightIndex !== null && itemRefs.current[highlightIndex]) {
      const el = itemRefs.current[highlightIndex];
      if (el) {
        setHighlightStyle({
          top: el.offsetTop,
          height: el.offsetHeight,
          opacity: 1,
        });
      }
    } else {
      setHighlightStyle((prev) => ({ ...prev, opacity: 0 }));
    }
  }, [highlightIndex]);

  useEffect(() => {
    if (isOpen) {
      updateHighlight();
    }
  }, [isOpen, highlightIndex, updateHighlight]);

  // Size variations
  const sizeClasses = {
    sm: "px-2.5 py-1 text-xs rounded-lg gap-1.5",
    md: "px-3 py-1.5 text-xs font-semibold rounded-xl gap-2",
    lg: "px-4 py-2.5 text-sm font-semibold rounded-xl gap-2.5",
  }[size];

  return (
    <div
      ref={containerRef}
      className={`relative inline-block text-left ${className}`}
      onKeyDown={handleKeyDown}
    >
      {/* Trigger Chip */}
      <button
        type="button"
        disabled={disabled}
        onClick={() => setIsOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={ariaLabel || (selectedOption ? selectedOption.label : placeholder)}
        className={`inline-flex items-center justify-between border bg-white text-slate-800 transition-all duration-200 outline-none select-none cursor-pointer shadow-2xs hover:border-slate-300 hover:bg-slate-50/80 focus-visible:ring-2 focus-visible:ring-blue-500/30 ${sizeClasses} ${
          isOpen
            ? "border-blue-500 ring-2 ring-blue-500/20 bg-blue-50/20"
            : "border-slate-200/90"
        } ${disabled ? "opacity-50 cursor-not-allowed" : ""}`}
      >
        <div className="flex items-center gap-1.5 truncate">
          {prefixIcon && <span className="text-slate-400 shrink-0">{prefixIcon}</span>}
          {selectedOption?.icon && (
            <span className="shrink-0">{selectedOption.icon}</span>
          )}
          <span className="truncate">
            {selectedOption ? selectedOption.label : placeholder}
          </span>
          {selectedOption?.tag && (
            <span className="px-1.5 py-0.2 rounded-md bg-slate-100 text-[10px] text-slate-500 font-sans font-normal">
              {selectedOption.tag}
            </span>
          )}
        </div>
        <ChevronDown
          className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 shrink-0 ml-1.5 ${
            isOpen ? "rotate-180 text-blue-600" : ""
          }`}
        />
      </button>

      {/* Pop-out Dropdown with Gliding Hover Highlight */}
      {isOpen && (
        <div
          ref={listRef}
          role="listbox"
          tabIndex={-1}
          className={`absolute z-50 min-w-[190px] w-max max-w-[280px] bg-white rounded-xl border border-slate-200/90 shadow-lg p-1 animate-in fade-in zoom-in-95 duration-150 outline-none ${
            openUpward ? "bottom-full mb-1.5 origin-bottom-left" : "top-full mt-1.5 origin-top-left"
          } ${dropdownClassName}`}
        >
          {/* Gliding Highlight Pill */}
          <div
            className="absolute left-1 right-1 rounded-lg bg-blue-50/80 border border-blue-200/50 pointer-events-none transition-all duration-200 ease-[cubic-bezier(0.2,0,0,1)]"
            style={{
              top: `${highlightStyle.top}px`,
              height: `${highlightStyle.height}px`,
              opacity: highlightStyle.opacity,
            }}
          />

          {/* Menu Items */}
          <div className="relative flex flex-col gap-0.5">
            {normalizedOptions.map((opt, idx) => {
              const isSelected = opt.value === value;
              const isHighlighted = highlightIndex === idx;

              return (
                <button
                  key={opt.value}
                  ref={(el) => {
                    itemRefs.current[idx] = el;
                  }}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setHighlightIndex(idx)}
                  onClick={() => {
                    onChange(opt.value);
                    setIsOpen(false);
                  }}
                  className={`relative z-10 w-full flex items-center justify-between px-2.5 py-2 text-xs rounded-lg transition-colors duration-100 text-left cursor-pointer outline-none select-none ${
                    isSelected
                      ? "font-semibold text-blue-700"
                      : isHighlighted
                      ? "text-slate-900 font-medium"
                      : "text-slate-600 font-normal"
                  }`}
                >
                  <div className="flex items-center gap-2 truncate">
                    {opt.icon && <span className="shrink-0">{opt.icon}</span>}
                    <span className="truncate">{opt.label}</span>
                    {opt.tag && (
                      <span className="px-1.5 py-0.2 rounded-md bg-slate-100 text-[10px] text-slate-500 font-sans font-medium">
                        {opt.tag}
                      </span>
                    )}
                  </div>

                  {isSelected && (
                    <Check className="w-3.5 h-3.5 text-blue-600 shrink-0 ml-2" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
