import React from 'react';

export const ReelsSafeZoneOverlay: React.FC = () => (
  <div
    aria-hidden="true"
    className="pointer-events-none absolute inset-0 z-10 border-2 border-dashed border-white/20"
  >
    <div className="absolute inset-x-0 top-0 h-[12%] bg-red-500/10 border-b border-dashed border-red-400/35 flex items-end justify-center pb-1 text-[10px] font-mono-tabular text-red-200/80">
      TOP UI / STATUS
    </div>
    <div className="absolute right-0 top-[42%] bottom-[22%] w-[18%] bg-red-500/10 border-s border-y border-dashed border-red-400/35 flex items-center justify-center text-[9px] font-mono-tabular text-red-200/80">
      ICONS
    </div>
    <div className="absolute inset-x-0 bottom-0 h-[22%] bg-red-500/10 border-t border-dashed border-red-400/35 flex items-start justify-center pt-1 text-[10px] font-mono-tabular text-red-200/80">
      CAPTION / REELS SAFE ZONE
    </div>
  </div>
);
