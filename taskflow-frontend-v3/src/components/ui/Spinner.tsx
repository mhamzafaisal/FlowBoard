// src/components/ui/Spinner.tsx
export default function Spinner({ className = '' }: { className?: string }) {
  return (
    <div className={`w-8 h-8 rounded-full border-2 border-primary border-t-transparent animate-spin ${className}`} />
  )
}
