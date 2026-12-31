import React from "react";
import Skeleton from "../Skeleton";
import SkeletonCircle from "../SkeletonCircle";

export default function PermissionsSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading permissions"
      role="status"
      className="fade-in w-full max-w-2xl mx-auto px-5 py-6 space-y-6 pb-16"
    >
      {/* Header */}
      <div className="space-y-2">
        <Skeleton variant="rounded" className="h-8 w-44" />
        <Skeleton variant="rounded" className="h-4 w-72 max-w-full" />
      </div>

      {/* 5 Borderless Permission Rows */}
      <div className="space-y-1 divide-y divide-black/5 dark:divide-white/5">
        {[1, 2, 3, 4, 5].map((row) => (
          <div key={row} className="flex items-center justify-between gap-3 py-4">
            <div className="flex items-center gap-3.5 flex-1 min-w-0">
              <SkeletonCircle size={40} />
              <div className="space-y-1.5 flex-1 min-w-0">
                <Skeleton variant="rounded" className="h-4 w-40 max-w-full" />
                <Skeleton variant="rounded" className="h-3 w-56 max-w-full" />
              </div>
            </div>
            <Skeleton variant="rounded" className="h-7 w-12 rounded-full shrink-0" />
          </div>
        ))}
      </div>

      {/* Bottom CTA */}
      <div className="pt-2 space-y-3">
        <Skeleton variant="rounded" className="h-12 w-full rounded-full" />
        <Skeleton variant="rounded" className="h-3 w-48 mx-auto" />
      </div>
    </div>
  );
}
