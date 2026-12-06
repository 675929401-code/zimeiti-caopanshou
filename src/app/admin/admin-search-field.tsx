'use client';

import { useRef, useState, type KeyboardEvent } from 'react';
import { Search, X } from 'lucide-react';

export function AdminSearchField({ label, placeholder, name, value, onChange, className }: {
  label: string;
  placeholder: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  className: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState(false);
  const editingRef = useRef(false);
  const beginEditing = () => {
    editingRef.current = true;
    if (inputRef.current) inputRef.current.readOnly = false;
    setEditing(true);
  };
  const clear = () => {
    onChange('');
    inputRef.current?.focus();
  };
  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      clear();
    } else if (event.key.length === 1 || ['Process', 'Unidentified', 'Backspace', 'Delete'].includes(event.key)) {
      beginEditing();
    }
  };

  return (
    <div className={className} role="search" aria-label={label}>
      <Search size={15} aria-hidden="true" />
      <input
        ref={inputRef}
        type="search"
        name={name}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        data-admin-search-input
        aria-label={label}
        placeholder={placeholder}
        readOnly={!editing}
        value={value}
        onPointerUp={beginEditing}
        onKeyDown={handleKeyDown}
        onBlur={() => { editingRef.current = false; setEditing(false); }}
        onChange={(event) => {
          if (editingRef.current) onChange(event.currentTarget.value);
          else event.currentTarget.value = value;
        }}
      />
      {value && (
        <button type="button" data-admin-search-clear onClick={clear} aria-label={'清除' + label}>
          <X size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
