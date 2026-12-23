import React, { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';

type Option = { name: string; aliases: string[] };
export function EquipmentPicker({ options, value, change }: {
  options: Option[]; value: string; change: (name: string) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(-1);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const matches = options.filter(o => [o.name, ...o.aliases].some(s => s.toLowerCase().includes(query.toLowerCase().trim())));
  function show() {
    setQuery('');
    setIndex(options.findIndex(o => o.name === value));
    setOpen(true);
  }
  function pick(name: string) {
    change(name);
    setOpen(false);
    input.current?.focus();
  }
  useEffect(() => {
    if (!open || !list.current) return;
    const menu = list.current;
    const item = menu.children[index] as HTMLElement | undefined;
    if (!item) menu.scrollTop = 0;
    else if (item.offsetTop < menu.scrollTop) menu.scrollTop = item.offsetTop;
    else if (item.offsetTop + item.offsetHeight > menu.scrollTop + menu.clientHeight)
      menu.scrollTop = item.offsetTop + item.offsetHeight - menu.clientHeight;
  }, [open, index, query]);

  return <div className="min-w-0" onBlur={e => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false);
  }}>
    <label htmlFor={id}>Equipment type *</label>
    <div className="relative mt-1">
      <input id={id} ref={input} role="combobox" aria-expanded={open} aria-controls={id + '-list'}
        aria-autocomplete="list" aria-activedescendant={open && index >= 0 ? id + '-' + index : undefined}
        autoComplete="off" required name="kind" maxLength={60} value={value}
        className="block w-full rounded-lg border border-slate-300 bg-white py-2 pl-3 pr-10 text-sm text-slate-900"
        onFocus={e => { show(); e.currentTarget.select(); }} onClick={() => { if (!open) show(); }}
        onChange={e => {
          change(e.target.value);
          setQuery(e.target.value);
          setIndex(-1);
          setOpen(true);
        }}
        onKeyDown={e => {
          if (e.key === 'Escape') { setOpen(false); return; }
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!open) { show(); return; }
            if (matches.length) setIndex(i => e.key === 'ArrowDown' ? (i + 1) % matches.length : i <= 0 ? matches.length - 1 : i - 1);
          }
          if (e.key === 'Enter' && open) {
            e.preventDefault();
            pick(matches[index]?.name ?? (matches.length === 1 ? matches[0].name : value));
          }
        }} />
      <button type="button" tabIndex={-1} aria-label="Toggle equipment types" className="absolute inset-y-0 right-0 px-3 text-slate-500"
        onMouseDown={e => e.preventDefault()} onClick={() => {
          if (open) setOpen(false);
          else { input.current?.focus(); show(); }
        }}><ChevronDown size={17} /></button>
      {open && <div id={id + '-list'} ref={list} role="listbox" aria-label="Equipment types"
        className="absolute inset-x-0 top-full z-50 mt-1 max-h-56 overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white p-1 shadow-xl">
        {matches.map((o, i) => <div id={id + '-' + i} key={o.name} role="option" aria-selected={value === o.name}
          onMouseDown={e => e.preventDefault()} onClick={() => pick(o.name)}
          className={'cursor-pointer rounded-lg px-3 py-2.5 text-sm hover:bg-teal-50 ' + (index === i ? 'bg-teal-50 font-semibold text-teal-900' : 'text-slate-800')}>
          {o.name}{o.name === 'Air conditioner' ? ' (AC)' : o.name === 'Refrigerator' ? ' (Fridge)' : ''}
        </div>)}
        {!matches.length && <p className="p-3 text-sm text-slate-600">Press Enter to use this custom type.</p>}
      </div>}
    </div>
  </div>;
}
