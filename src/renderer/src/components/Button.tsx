import React from 'react'
import { cn } from '../lib/utils'

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  size?: 'sm' | 'md'
}

export function Button({ variant = 'secondary', size = 'md', className, children, ...props }: ButtonProps) {
  return (
    <button
      {...props}
      className={cn(
        'inline-flex items-center gap-1.5 font-medium rounded-[6px] transition-colors duration-150 cursor-pointer select-none disabled:opacity-40 disabled:cursor-not-allowed',
        size === 'md' && 'px-3 py-1.5 text-sm',
        size === 'sm' && 'px-2 py-1 text-xs',
        variant === 'primary' && 'bg-sage-500 text-white hover:bg-sage-600',
        variant === 'secondary' && 'bg-white text-gray-700 border border-gray-200 hover:bg-gray-50',
        variant === 'ghost' && 'bg-transparent text-gray-500 hover:bg-gray-100 hover:text-gray-700',
        variant === 'danger' && 'bg-white text-red-600 border border-red-200 hover:bg-red-50',
        className
      )}
    >
      {children}
    </button>
  )
}
