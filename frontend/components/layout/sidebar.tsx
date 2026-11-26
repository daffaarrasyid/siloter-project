"use client";

import React, { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Video,
  ShieldCheck,
  Layers,
  BarChart3,
  Users,
} from "lucide-react";

interface SidebarProps {
  pendingCount?: number;
}

export function Sidebar({ pendingCount = 0 }: SidebarProps) {
  const pathname = usePathname();
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const isNavActive = (path: string) => {
    if (path === "/dashboard" && (pathname === "/dashboard" || pathname === "/")) {
      return true;
    }
    return pathname.startsWith(path);
  };

  const navItems = [
    {
      label: "Pantau CCTV",
      href: "/dashboard",
      icon: Video,
    },
    {
      label: "Verifikasi",
      href: "/events",
      icon: ShieldCheck,
      badge: pendingCount > 0 ? pendingCount : undefined,
    },
    {
      label: "Zona & Durasi",
      href: "/zones",
      icon: Layers,
    },
    {
      label: "Analitik & Laporan",
      href: "/analytics",
      icon: BarChart3,
    },
    {
      label: "Pengguna",
      href: "/users",
      icon: Users,
    },
  ];

  // macOS Dock magnification scale based on distance from hovered icon
  const getDockScaleClass = (index: number) => {
    if (hoveredIndex === null) return "scale-100 translate-x-0";
    const distance = Math.abs(hoveredIndex - index);
    if (distance === 0) return "scale-[1.28] translate-x-1.5";
    if (distance === 1) return "scale-[1.12] translate-x-0.5";
    return "scale-100 translate-x-0";
  };

  return (
    <aside className="w-[88px] flex flex-col shrink-0 select-none z-30 bg-[#f4f7fc] relative">
      {/* Top-Left Brand Logo aligned with page content top margin (pt-8) */}
      <div className="pt-8 pb-4 px-3 flex items-center justify-center shrink-0">
        <Link
          href="/dashboard"
          className="flex flex-col items-center justify-center gap-0.5 group"
        >
          <div className="relative w-7 h-7 flex items-center justify-center transition-transform duration-200 group-hover:scale-105">
            <Image
              src="/logo.svg"
              alt="Logo SILOTER"
              width={26}
              height={26}
              className="object-contain"
              priority
            />
          </div>
          <span className="text-[11px] font-semibold tracking-tight text-slate-900 leading-none">
            SILOTER
          </span>
        </Link>
      </div>

      {/* Curved Blue Icon-Rail Dock positioned consistently directly under logo */}
      <div className="flex-1 flex items-start pt-4 pb-6 relative">
        <div className="relative w-[72px] py-7 flex flex-col items-center justify-center bg-gradient-to-b from-blue-600 via-blue-600 to-blue-700 rounded-r-[34px] shadow-[6px_10px_28px_-6px_rgba(37,99,235,0.45)]">
          {/* Top concave organic wave fillet */}
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="w-5 h-5 absolute -top-5 left-0 text-blue-600 pointer-events-none"
            fill="currentColor"
          >
            <path d="M0 24 L0 0 C0 14 10 24 24 24 Z" />
          </svg>

          {/* Bottom concave organic wave fillet */}
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="w-5 h-5 absolute -bottom-5 left-0 text-blue-700 pointer-events-none"
            fill="currentColor"
          >
            <path d="M0 0 L0 24 C0 10 10 0 24 0 Z" />
          </svg>

          <nav
            className="flex flex-col items-center gap-4 w-full"
            onMouseLeave={() => setHoveredIndex(null)}
          >
            {navItems.map((item, idx) => {
              const Icon = item.icon;
              const active = isNavActive(item.href);
              const isHovered = hoveredIndex === idx;

              return (
                <div
                  key={item.href}
                  className="relative flex items-center justify-center w-full"
                  onMouseEnter={() => setHoveredIndex(idx)}
                >
                  <Link
                    href={item.href}
                    aria-label={item.label}
                    className={`relative w-11 h-11 rounded-2xl flex items-center justify-center transition-all duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${getDockScaleClass(
                      idx
                    )} ${
                      active
                        ? "bg-white text-blue-600 shadow-[0_6px_16px_rgba(15,23,42,0.18)]"
                        : "text-white/80 hover:text-white hover:bg-white/15"
                    }`}
                  >
                    <Icon className="w-5 h-5" />

                    {/* Pending count badge on Verifikasi icon */}
                    {item.badge !== undefined && (
                      <span
                        className={`absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full text-[9.5px] font-semibold flex items-center justify-center shadow-xs ring-2 ${
                          active
                            ? "bg-red-500 text-white ring-white"
                            : "bg-amber-400 text-slate-950 ring-blue-600"
                        }`}
                      >
                        {item.badge > 99 ? "99+" : item.badge}
                      </span>
                    )}
                  </Link>

                  {/* Floating Tooltip Label on Hover */}
                  <div
                    className={`absolute left-full ml-3.5 px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-medium shadow-lg whitespace-nowrap pointer-events-none z-50 flex items-center transition-all duration-150 ${
                      isHovered
                        ? "opacity-100 translate-x-0 scale-100"
                        : "opacity-0 -translate-x-1.5 scale-95"
                    }`}
                  >
                    {/* Tiny left arrow pointer */}
                    <span className="w-2 h-2 bg-slate-900 rotate-45 -ml-4 mr-2 shrink-0" />
                    <span>{item.label}</span>
                  </div>
                </div>
              );
            })}
          </nav>
        </div>
      </div>
    </aside>
  );
}
