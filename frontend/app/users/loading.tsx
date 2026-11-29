import React from "react";
import { Skeleton } from "@/components/ui/skeleton";

export default function UsersLoading() {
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
      <div className="flex-1 flex flex-col min-w-0 overflow-y-auto">
        <div className="p-4 sm:p-6 lg:p-8 pb-24 md:pb-8 space-y-6 max-w-7xl w-full mx-auto">
          {/* Header + Floating Profile Pill */}
          <div className="flex items-start justify-between gap-4 pr-14 sm:pr-72">
            <div className="space-y-1.5">
              <Skeleton className="h-7 w-56 bg-slate-200" />
              <Skeleton className="h-3.5 w-80 bg-slate-200/70" />
            </div>
            <Skeleton className="fixed top-4 right-4 sm:top-6 sm:right-8 h-11 w-11 sm:w-52 rounded-full bg-blue-600/30" />
          </div>

          {/* Single White Container: Filter + Actions + Table */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-2.5 flex-1">
                <Skeleton className="h-9 w-64 rounded-xl bg-slate-100" />
                <Skeleton className="h-9 w-32 rounded-xl bg-slate-100" />
                <Skeleton className="h-9 w-32 rounded-xl bg-slate-100" />
              </div>
              <div className="flex gap-2">
                <Skeleton className="h-9 w-28 rounded-xl bg-emerald-600/30" />
                <Skeleton className="h-9 w-36 rounded-xl bg-blue-600/30" />
              </div>
            </div>
            <div className="p-5 space-y-3">
              {[...Array(6)].map((_, i) => (
                <Skeleton key={i} className="h-12 w-full rounded-xl bg-slate-100/70" />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
