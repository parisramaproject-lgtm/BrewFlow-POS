import React from 'react';
import { Calendar } from 'lucide-react';

interface FinanceDateRangeFilterProps {
  from: string;
  to: string;
  onChangeFrom: (value: string) => void;
  onChangeTo: (value: string) => void;
  testIdPrefix?: string;
  className?: string;
}

export function FinanceDateRangeFilter({
  from,
  to,
  onChangeFrom,
  onChangeTo,
  testIdPrefix = 'finance-date',
  className = '',
}: FinanceDateRangeFilterProps) {
  const inputClass = (active: boolean) =>
    `h-9 rounded-xl border px-2.5 text-xs font-medium focus:border-[#109A58] focus:outline-none ${
      active
        ? 'border-[#109A58] bg-[#E6F5EE] text-[#0E7A45]'
        : 'border-[#E5E7EB] bg-white text-[#1A2E26]'
    }`;

  return (
    <div
      data-testid={`${testIdPrefix}-range`}
      className={`flex flex-wrap items-center gap-1.5 ${className}`}
    >
      <Calendar className="hidden h-3.5 w-3.5 text-[#6B7280] sm:block" />
      <label htmlFor={`${testIdPrefix}-from`} className="sr-only">
        Filter tanggal mulai
      </label>
      <input
        id={`${testIdPrefix}-from`}
        type="date"
        data-testid={`${testIdPrefix}-from`}
        aria-label="Filter tanggal mulai"
        value={from}
        max={to || undefined}
        onChange={(e) => onChangeFrom(e.target.value)}
        className={inputClass(Boolean(from))}
      />
      <span className="text-[11px] font-medium text-[#6B7280]">s.d.</span>
      <label htmlFor={`${testIdPrefix}-to`} className="sr-only">
        Filter tanggal akhir
      </label>
      <input
        id={`${testIdPrefix}-to`}
        type="date"
        data-testid={`${testIdPrefix}-to`}
        aria-label="Filter tanggal akhir"
        value={to}
        min={from || undefined}
        onChange={(e) => onChangeTo(e.target.value)}
        className={inputClass(Boolean(to))}
      />
    </div>
  );
}
