import React from "react";
import Skeleton from "../Skeleton";
import SkeletonCircle from "../SkeletonCircle";
import SkeletonCard from "../SkeletonCard";

export default function BlockerSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading distraction blocker"
      role="status"
      className="fade-in max-w-2xl mx-auto space-y-5 pb-12"
    >
      {/* Back Header */}
      <div className="flex items-center gap-3">
        <SkeletonCircle size={36} />
        <div className="space-y-1.5 flex-1">
          <Skeleton variant="rounded" className="h-6 w-44" />
          <Skeleton variant="rounded" className="h-3.5 w-60 max-w-full" />
        </div>
      </div>

      {/* Status Summary Card */}
      <SkeletonCard className="p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="space-y-1.5">
            <Skeleton variant="rounded" className="h-5 w-36" />
            <Skeleton variant="rounded" className="h-3.5 w-52 max-w-full" />
          </div>
          <Skeleton variant="rounded" className="h-7 w-12 rounded-full" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton variant="rounded" className="h-9 w-28 rounded-xl" />
          <Skeleton variant="rounded" className="h-9 w-28 rounded-xl" />
        </div>
      </SkeletonCard>

      {/* Blocked Apps Card */}
      <SkeletonCard className="p-5 space-y-3.5">
        <div className="flex items-center justify-between">
          <Skeleton variant="rounded" className="h-4 w-32" />
          <Skeleton variant="rounded" className="h-8 w-24 rounded-xl" />
        </div>
        {[1, 2, 3].map((row) => (
          <div
            key={row}
            className="flex items-center justify-between py-2 border-b border-black/5 dark:border-white/5 last:border-0"
          >
            <div className="flex items-center gap-3">
              <Skeleton variant="rounded" className="h-8 w-8 rounded-lg" />
              <div className="space-y-1">
                <Skeleton variant="rounded" className="h-4 w-28" />
                <Skeleton variant="rounded" className="h-3 w-20" />
              </div>
            </div>
            <Skeleton variant="rounded" className="h-6 w-11 rounded-full" />
          </div>
        ))}
      </SkeletonCard>
    </div>
  );
}
