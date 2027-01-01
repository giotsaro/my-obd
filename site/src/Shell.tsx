import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTheme } from './theme';

/** 24×24 outlines. */
const ICONS = {
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
  map: 'M9 4L3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5zM9 4v13.5M15 6.5V20',
  trips: 'M6 20a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM18 9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM8.5 17.5H15a3.25 3.25 0 0 0 0-6.5H9a3.25 3.25 0 0 1 0-6.5h6.5',
  codes: 'M12 4l9 16H3zM12 10v4.5M12 17v.500',
  settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 9.5v-5M8 19.5v-5',
  car: 'M4 16v-4l2-5.5h12l2 5.5v4zM4 12h16M6 16v2.5M18 16v2.5M7.5 14h.01M16.5 14h.01',
  terminal: 'M3 5h18v14H3zM7 9.5l3 2.5-3 2.5M12.5 15H17',
  menu: 'M4 6h16M4 12h16M4 18h16',
  sun: 'M12 16.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6L19 19M5 19l1.4-1.4M17.6 6.4L19 5',
  moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z',
  out: 'M14 4H5v16h9M10 12h11M17 8l4 4-4 4',
};
const Icon = ({ name }: { name: keyof typeof ICONS }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d={ICONS[name]} />
  </svg>
);

const PAGES: [to: string, label: string, icon: keyof typeof ICONS][] = [
  ['', 'მთავარი', 'home'],
  ['map', 'რუკა', 'map'],
  ['trips', 'მგზავრობები', 'trips'],
  ['codes', 'კოდები', 'codes'],
  ['cars', 'მანქანები', 'car'],
  ['terminal', 'ტერმინალი', 'terminal'],
  ['settings', 'პარამეტრები', 'settings'],
];

/** The bar on top and the menu at the side, which on a phone slides in. Without `signOut` nobody is signed in and there is no menu. */
export function Shell({ page = '', title, signOut, children }: { page?: string; title?: string; signOut?: () => void; children: ReactNode }) {
  const { theme, toggle } = useTheme();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLElement>(null);
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector('a')?.focus();
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close();
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [open]);

  return (
    <div className={signOut ? 'shell' : 'shell alone'}>
      <header>
        {signOut && (
          <button ref={button} className="bare menu-button" aria-label="მენიუ" aria-expanded={open} aria-controls="menu" onClick={() => (open ? close() : setOpen(true))}>
            <Icon name="menu" />
          </button>
        )}
        <a className="brand" href="#/"><img src="/icon.svg" alt="" width="28" height="28" /> ჩემი OBD</a>
        {title && <span className="dim car-name">{title}</span>}
        <button className="bare" aria-label={theme === 'dark' ? 'ნათელი რეჟიმი' : 'ბნელი რეჟიმი'} title={theme === 'dark' ? 'ნათელი რეჟიმი' : 'ბნელი რეჟიმი'} onClick={toggle}>
          <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
        </button>
        {signOut && <button className="bare" onClick={signOut}><Icon name="out" /> გასვლა</button>}
      </header>
      {signOut && (
        <>
          {open && <div className="shade" onClick={close} />}
          <nav id="menu" ref={menu} className={open ? 'open' : ''} aria-label="ნავიგაცია">
            {PAGES.map(([to, label, icon]) => (
              <a key={to} href={`#/${to}`} aria-current={to === page ? 'page' : undefined} onClick={() => setOpen(false)}><Icon name={icon} /> {label}</a>
            ))}
          </nav>
        </>
      )}
      <main className={signOut ? 'wide' : undefined}>{children}</main>
    </div>
  );
}
