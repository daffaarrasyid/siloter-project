import React from "react";
import { Skeleton } from "@/components/ui/skeleton";

export default function DashboardLoading() {
  return (
    <div className="flex h-screen w-full bg-[#f4f7fc] overflow-hidden">
      {/* Left Dock Sidebar Skeleton */}
      <aside className="hidden md:flex w-[88px] flex-col shrink-0 bg-[#f4f7fc]">
        <div className="pt-8 pb-4 px-3 flex flex-col items-center gap-1">
          <Skeleton className="w-7 h-7 rounded-lg bg-slate-200" />
          <Skeleton className="h-2.5 w-12 bg-slate-200" />
        </div>
        <div className="flex-1 pt-4">
          <div className="w-[72px] py-7 rounded-r-[34px] bg-blue-600/90 flex flex-col items-center gap-4">
            {[...Array(5)].map((_, i) => (
              <Skeleton key={i} className="w-11 h-11 rounded-2xl bg-white/25" />
            ))}
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col h-screen overflow-y-auto">
        <div className="p-4 sm:p-6 lg:p-8 pb-24 md:pb-8 space-y-5 max-w-7xl w-full mx-auto">
          {/* Header + Floating Profile Pill */}
          <div className="flex items-start justify-between gap-4 pr-14 sm:pr-72">
            <div className="space-y-1.5">
              <Skeleton className="h-7 w-40 bg-slate-200" />
              <Skeleton className="h-3.5 w-80 bg-slate-200/70" />
            </div>
            <Skeleton className="fixed top-4 right-4 sm:top-6 sm:right-8 h-11 w-11 sm:w-52 rounded-full bg-blue-600/30" />
          </div>

          {/* Section 1: Switcher + Full-Width Video Stream */}
          <div className="space-y-3">
            <Skeleton className="h-10 w-96 max-w-full rounded-xl bg-slate-200" />
            <Skeleton className="w-full aspect-video max-h-[540px] rounded-2xl bg-slate-800/80" />
            <div className="flex items-center justify-between px-1">
              <Skeleton className="h-4 w-44 bg-slate-200" />
              <Skeleton className="h-5 w-36 rounded-full bg-slate-200" />
            </div>
          </div>

          {/* Section 2: Filter + 4 KPI Cards */}
          <div className="space-y-3">
            <div className="flex gap-3">
              <Skeleton className="h-8 w-36 rounded-xl bg-slate-200" />
              <Skeleton className="h-8 w-40 rounded-xl bg-slate-200" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[...Array(4)].map((_, i) => (
                <div
                  key={i}
                  className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-3 shadow-xs"
                >
                  <div className="flex items-center justify-between">
                    <Skeleton className="h-3.5 w-28 bg-slate-200/70" />
                    <Skeleton className="w-8 h-8 rounded-full bg-slate-200" />
                  </div>
                  <Skeleton className="h-8 w-20 bg-slate-200" />
                  <Skeleton className="h-3 w-24 bg-slate-100" />
                </div>
              ))}
            </div>
          </div>

          {/* Section 3: Pelanggaran Terbaru Table (No Pagination) */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1.5">
                <Skeleton className="h-4 w-44 bg-slate-200" />
                <Skeleton className="h-3 w-64 bg-slate-100" />
              </div>
              <div className="flex gap-2">
                <Skeleton className="h-8 w-24 rounded-xl bg-slate-100" />
                <Skeleton className="h-8 w-36 rounded-xl bg-slate-100" />
                <Skeleton className="h-8 w-24 rounded-xl bg-slate-100" />
              </div>
            </div>
            <div className="p-4 space-y-3">
              {[...Array(5)].map((_, i) => (
                <Skeleton key={i} className="h-11 w-full rounded-xl bg-slate-100/70" />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
