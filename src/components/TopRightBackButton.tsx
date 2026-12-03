import { ArrowLeft } from 'lucide-react';

export interface TopRightBackButtonProps {
  readonly label?: string;
  readonly disabled?: boolean;
  readonly onClick: () => void;
  readonly className?: string;
}

export function TopRightBackButton({
  label = 'Back',
  disabled = false,
  onClick,
  className = '',
}: TopRightBackButtonProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#2C3342] bg-[#171B24] px-4 text-sm font-semibold text-[#F4F6FA] transition-all duration-150 ease-out hover:border-[#3E475B] hover:bg-[#1E2430] active:scale-[0.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600] ${className}`.trim()}
    >
      <ArrowLeft className="h-4 w-4 text-[#9BA5B7]" aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}
