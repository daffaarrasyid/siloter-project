import React from "react";
import { Skeleton } from "@/components/ui/skeleton";

export default function ZonesLoading() {
  return (
    <div className="flex h-screen w-full bg-[#f4f7fc] overflow-hidden">
      <div className="w-64 border-r border-slate-200/80 bg-white p-4 hidden md:flex flex-col justify-between shrink-0">
        <div className="space-y-4">
          <Skeleton className="h-10 w-full rounded-xl bg-slate-100" />
          <div className="space-y-2">
            {[...Array(6)].map((_, i) => (
              <Skeleton key={i} className="h-10 w-full rounded-xl bg-slate-50" />
            ))}
          </div>
        </div>
      </div>

      <div className="flex-1 flex flex-col min-w-0 overflow-y-auto">
        <div className="h-16 border-b border-slate-200/80 bg-white px-6 flex items-center justify-between shrink-0">
          <Skeleton className="h-6 w-44 bg-slate-200" />
          <Skeleton className="h-9 w-9 rounded-full bg-slate-200" />
        </div>

        <div className="p-6 md:p-8 space-y-6 max-w-7xl">
          <div className="flex justify-between items-center">
            <div className="space-y-1">
              <Skeleton className="h-7 w-60 bg-slate-200" />
              <Skeleton className="h-4 w-80 bg-slate-100" />
            </div>
            <Skeleton className="h-9 w-64 rounded-xl bg-slate-200" />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
            <div className="lg:col-span-3 bg-white rounded-2xl p-4 border border-slate-200/80 shadow-xs space-y-3">
              <Skeleton className="h-6 w-52 bg-slate-200" />
              <Skeleton className="w-full aspect-video rounded-xl bg-slate-800" />
            </div>
            <div className="space-y-4">
              <Skeleton className="h-48 w-full rounded-2xl bg-white border border-slate-200/80" />
              <Skeleton className="h-40 w-full rounded-2xl bg-white border border-slate-200/80" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
