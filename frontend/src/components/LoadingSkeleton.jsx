import React from 'react';

export function CardSkeleton() {
  return (
    <div className="panel p-6 animate-pulse flex flex-col gap-4">
      <div className="h-8 bg-nobunaga-dark/10 w-1/3"></div>
      <div className="h-20 bg-nobunaga-dark/5 w-full"></div>
      <div className="flex gap-2">
        <div className="h-6 bg-nobunaga-dark/10 w-16"></div>
        <div className="h-6 bg-nobunaga-dark/10 w-24"></div>
      </div>
    </div>
  );
}

export function ReviewSkeleton() {
  return (
    <div className="w-full max-w-xl mx-auto h-[440px] bg-nobunaga-dark/90 border-2 border-nobunaga-red/40 p-8 flex flex-col justify-between items-center animate-pulse">
      <div className="w-24 h-6 bg-white/10"></div>
      <div className="w-48 h-32 bg-white/10"></div>
      <div className="w-full h-14 bg-white/5"></div>
    </div>
  );
}
