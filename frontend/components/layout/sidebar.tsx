"use client";

import React, { useState, useEffect, useRef } from "react";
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
import { shouldProcessAlert } from "@/lib/alert-dedup";

interface SidebarProps {
  pendingCount?: number;
}

export function Sidebar({ pendingCount }: SidebarProps) {
  const pathname = usePathname();
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [livePendingCount, setLivePendingCount] = useState<number>(pendingCount ?? 0);
  const [isAdminUser, setIsAdminUser] = useState<boolean>(true);
  const seenEventIdsRef = useRef<Map<string, number>>(new Map());
  const seenTrackAlertsRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    try {
      const saved =
        localStorage.getItem("siloter_auth_user") ||
        sessionStorage.getItem("siloter_auth_user");
      if (saved) {
        const u = JSON.parse(saved);
        const roleStr = String(u?.role || "").toLowerCase();
        const emailStr = String(u?.email || "").toLowerCase();
        const isAdm = roleStr.includes("admin") || (!roleStr && emailStr.includes("admin"));
        setIsAdminUser(isAdm);
      }
    } catch {}
  }, []);

  useEffect(() => {
    if (typeof pendingCount === "number") {
      setLivePendingCount(pendingCount);
    }
  }, [pendingCount]);

  useEffect(() => {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

    const fetchPendingCount = async () => {
      try {
        const res = await fetch(`${apiUrl}/api/events/summary/stats?period=today`);
        if (res.ok) {
          const data = await res.json();
          if (typeof data.pending_today === "number") {
            setLivePendingCount(data.pending_today);
          }
        }
      } catch {
        // Ignore offline errors
      }
    };

    fetchPendingCount();
    const interval = setInterval(fetchPendingCount, 15000);

    let ws: WebSocket | null = null;
    try {
      const wsUrl = apiUrl.replace("http", "ws");
      ws = new WebSocket(`${wsUrl}/ws/alerts`);
      ws.onmessage = (msg) => {
        try {
          const data = JSON.parse(msg.data);
          if (data && (data.event_type === "loitering_alert" || (!data.event_type && data.event_id))) {
            if (shouldProcessAlert(seenEventIdsRef.current, seenTrackAlertsRef.current, data)) {
              setLivePendingCount((prev) => prev + 1);
            }
          }
        } catch {}
      };
    } catch {}

    return () => {
      clearInterval(interval);
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.close();
      }
    };
  }, []);

  const effectivePendingCount = livePendingCount;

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
      badge: effectivePendingCount > 0 ? effectivePendingCount : undefined,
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
    ...(isAdminUser
      ? [
          {
            label: "Pengguna",
            href: "/users",
            icon: Users,
          },
        ]
      : []),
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
    <>
      {/* DESKTOP SIDEBAR RAIL */}
      <aside className="hidden md:flex w-[88px] flex-col shrink-0 select-none z-30 bg-[#f4f7fc] relative">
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

      {/* MOBILE FLOATING BLUE DOCK NAVIGATION BAR (Icon-Only, Matching Desktop Dock Colors & Hover) */}
      <nav
        aria-label="Mobile Navigation"
        className="flex md:hidden fixed bottom-4 left-1/2 -translate-x-1/2 z-40 bg-gradient-to-r from-blue-600 via-blue-600 to-blue-700 rounded-full px-2.5 py-1.5 items-center gap-1.5 shadow-[0_10px_28px_-4px_rgba(37,99,235,0.55)] border border-blue-400/30 select-none backdrop-blur-xs"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = isNavActive(item.href);

          return (
            <Link
              key={item.href}
              href={item.href}
              aria-label={item.label}
              className={`relative w-11 h-11 rounded-full flex items-center justify-center transition-all duration-200 active:scale-95 ${
                active
                  ? "bg-white text-blue-600 shadow-[0_4px_12px_rgba(15,23,42,0.18)] scale-105"
                  : "text-white/80 hover:text-white hover:bg-white/15"
              }`}
            >
              <Icon className="w-5 h-5" />

              {/* Pending count badge */}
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
          );
        })}
      </nav>
    </>
  );
}
