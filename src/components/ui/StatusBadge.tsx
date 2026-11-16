import React from 'react';
import { Clock, Sparkles } from 'lucide-react';
import type { ModuleStatus } from '../../types';

interface StatusBadgeProps {
  status: ModuleStatus;
  size?: 'sm' | 'md';
  className?: string;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ 
  status, 
  size = 'md',
  className = '' 
}) => {
  const sizeClasses = size === 'sm' 
    ? 'text-[10px] px-2 py-0.5 gap-1' 
    : 'text-[11px] px-2.5 py-1 gap-1.5';

  switch (status) {
    case 'ready':
      return (
        <span className={`inline-flex items-center font-semibold rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80 shadow-2xs ${sizeClasses} ${className}`}>
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
          <span>Sẵn sàng</span>
        </span>
      );
    case 'building':
      return (
        <span className={`inline-flex items-center font-semibold rounded-full bg-amber-50 text-amber-800 border border-amber-200/80 shadow-2xs ${sizeClasses} ${className}`}>
          <Clock className={size === 'sm' ? 'h-2.5 w-2.5 text-amber-600' : 'h-3 w-3 text-amber-600'} />
          <span>Đang xây dựng</span>
        </span>
      );
    case 'planned':
    default:
      return (
        <span className={`inline-flex items-center font-semibold rounded-full bg-slate-100 text-slate-600 border border-slate-200 shadow-2xs ${sizeClasses} ${className}`}>
          <Sparkles className={size === 'sm' ? 'h-2.5 w-2.5 text-slate-400' : 'h-3 w-3 text-slate-400'} />
          <span>Sắp phát triển</span>
        </span>
      );
  }
};
