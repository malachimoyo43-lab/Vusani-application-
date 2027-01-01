import React from 'react';

export interface ToggleSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  id?: string;
  disabled?: boolean;
  className?: string;
}

/**
 * Accessible theme-reactive toggle switch replacing native browser checkboxes.
 * Renders with role="switch" and aria-checked for full keyboard and screen reader support.
 */
export const ToggleSwitch: React.FC<ToggleSwitchProps> = ({
  checked,
  onChange,
  label,
  id,
  disabled = false,
  className = '',
}) => {
  const handleToggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (disabled) return;
    onChange(!checked);
  };

  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={handleToggle}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--card)] ${
        disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
      } ${className}`}
      style={{
        backgroundColor: checked ? 'var(--primary)' : 'var(--vusani-stone)',
        borderColor: checked ? 'var(--primary)' : 'var(--border)',
      }}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none inline-block h-[18px] w-[18px] rounded-full shadow-sm transition-transform duration-150 ease-out"
        style={{
          backgroundColor: checked ? 'var(--on-primary)' : 'var(--card)',
          transform: checked ? 'translateX(21px)' : 'translateX(2px)',
          border: checked ? 'none' : '1px solid var(--border)',
        }}
      />
    </button>
  );
};

export default ToggleSwitch;
