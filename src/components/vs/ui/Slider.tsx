'use client';

import { useId, type CSSProperties } from 'react';

interface SliderProps {
  label?: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (value: number) => void;
  suffix?: string;
}

export default function Slider({ label, min, max, step = 1, value, onChange, suffix = '' }: SliderProps) {
  const inputId = useId();
  const pct = Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));

  return (
    <div className="vs-setting-slider">
      <div className="vs-setting-slider-heading">
        {label && <label htmlFor={inputId}>{label}</label>}
        <span className="vs-setting-slider-value" aria-hidden="true">{value}{suffix}</span>
      </div>
      <input
        id={inputId}
        type="range"
        aria-label={label ? undefined : '数值调整'}
        aria-valuetext={suffix ? `${value}${suffix}` : undefined}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="vs-setting-slider-input"
        style={{ "--voice-range-progress": `${pct}%` } as CSSProperties}
      />
      <div className="vs-setting-slider-endpoints" aria-hidden="true">
        <span>{min}{suffix}</span>
        <span>{max}{suffix}</span>
      </div>
    </div>
  );
}
