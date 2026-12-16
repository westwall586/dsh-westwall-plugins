/** 右侧栏与 guide 用的线性图标。 */
import * as React from 'react'

interface IconProps {
  size?: number
  className?: string
}

export function FolderIcon({ size = 16, className }: IconProps): React.ReactElement {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <path d="M2.5 5.5A1 1 0 0 1 3.5 4.5h3l1.3 1.5H12.5a1 1 0 0 1 1 1V11a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z" />
    </svg>
  )
}

export function ChevronIcon({ size = 12, className }: IconProps): React.ReactElement {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <path d="M2.5 4.5 6 8l3.5-3.5" />
    </svg>
  )
}

export function SearchIcon({ size = 16, className }: IconProps): React.ReactElement {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <circle cx="7" cy="7" r="4.2" />
      <path d="m10.2 10.2 3.1 3.1" />
    </svg>
  )
}

export function ClearIcon({ size = 14, className }: IconProps): React.ReactElement {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <path d="m2.5 2.5 7 7m0-7-7 7" />
    </svg>
  )
}

export function RefreshIcon({ size = 16, className }: IconProps): React.ReactElement {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <path d="M13 8a5 5 0 1 1-1.6-3.7" />
      <path d="M13 2.5V5h-2.5" />
    </svg>
  )
}

export function SparkleIcon({ size = 14, className }: IconProps): React.ReactElement {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true">
      <path d="M8 1.8l1.4 3.7L13 7l-3.6 1.5L8 12.2 6.6 8.5 3 7l3.6-1.5z" />
      <path d="M12.5 11.5v2M11.5 12.5h2" />
    </svg>
  )
}

export function CheckIcon({ size = 14, className }: IconProps): React.ReactElement {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="m3 8.5 3.2 3.2L13 4.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function GuideIcon({ size = 28, className }: IconProps): React.ReactElement {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 36 36" fill="none" aria-hidden="true">
      <rect x="7" y="8" width="22" height="20" rx="4" fill="currentColor" opacity="0.12" />
      <path d="M11 8h13a2 2 0 0 1 2 2v16H13a2 2 0 0 1-2-2V8Z" fill="currentColor" opacity="0.35" />
      <path d="M13 8h13a2 2 0 0 1 2 2v16H15a2 2 0 0 1-2-2V8Z" fill="currentColor" opacity="0.55" />
      <path d="M17 16h8M17 20h8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M11 8h13a2 2 0 0 1 2 2v16H13a2 2 0 0 1-2-2V8Z" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  )
}
