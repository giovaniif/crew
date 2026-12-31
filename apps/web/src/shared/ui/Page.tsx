import { type KeyboardEvent, type ReactNode, useId, useRef } from "react";
import { MenuButton } from "./MenuButton";

export function Page({
  title,
  back,
  action,
  children,
  className = "",
}: {
  title: string;
  back?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`page ${className}`}>
      <header className="bar">
        <MenuButton />
        {back}
        <h1>{title}</h1>
        <span className="spacer" />
        {action}
      </header>
      <div className="scroll">
        <div className="page-column">{children}</div>
      </div>
    </div>
  );
}

export function Group({
  title,
  hint,
  action,
  footer,
  children,
  className = "",
}: {
  title?: ReactNode;
  hint?: ReactNode;
  action?: ReactNode;
  footer?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <section className={`page-group ${className}`} aria-labelledby={title ? id : undefined}>
      {(title || action) && (
        <div className="page-group-head">
          {title && <h2 id={id}>{title}</h2>}
          <span className="spacer" />
          {action}
        </div>
      )}
      {hint && <p className="page-group-hint">{hint}</p>}
      {children && <div className="page-rows">{children}</div>}
      {footer && <div className="page-group-foot">{footer}</div>}
    </section>
  );
}

export function Row({
  icon,
  title,
  detail,
  children,
  below,
  onOpen,
  openLabel,
  label,
  className = "",
}: {
  icon?: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  children?: ReactNode;
  below?: ReactNode;
  onOpen?(): void;
  openLabel?: string;
  label?: string;
  className?: string;
}) {
  return (
    <div className={`page-row ${onOpen ? "page-row-open" : ""} ${className}`} role={label ? "group" : undefined} aria-label={label}>
      <div className="page-row-line">
        {icon && <span className="page-row-icon">{icon}</span>}
        <span className="page-row-text">
          {onOpen ? (
            <button type="button" className="btn-text page-row-title" aria-label={openLabel} onClick={onOpen}>
              {title}
            </button>
          ) : (
            <span className="page-row-title">{title}</span>
          )}
          {detail && <span className="page-row-detail">{detail}</span>}
        </span>
        {children && <span className="page-row-side">{children}</span>}
      </div>
      {below && <div className="page-row-below">{below}</div>}
    </div>
  );
}

export function Tabs<T extends string>({
  label,
  value,
  tabs,
  onChange,
}: {
  label: string;
  value: T;
  tabs: readonly { value: T; label: string }[];
  onChange(value: T): void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const move = (event: KeyboardEvent, index: number) => {
    const last = tabs.length - 1;
    const next = { ArrowLeft: index ? index - 1 : last, ArrowRight: index < last ? index + 1 : 0, Home: 0, End: last }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    onChange(tabs[next].value);
    list.current?.querySelectorAll<HTMLElement>("[role=tab]")[next]?.focus();
  };
  return (
    <div ref={list} className="page-tabs" role="tablist" aria-label={label}>
      {tabs.map((tab, index) => (
        <button
          type="button"
          key={tab.value}
          className="tab"
          role="tab"
          id={`page-tab-${tab.value}`}
          aria-controls={tab.value === value ? "page-panel" : undefined}
          aria-selected={tab.value === value}
          tabIndex={tab.value === value ? 0 : -1}
          onClick={() => onChange(tab.value)}
          onKeyDown={(event) => move(event, index)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

export function TabPanel({ tab, children }: { tab: string; children: ReactNode }) {
  return (
    <div className="page-panel" role="tabpanel" id="page-panel" aria-labelledby={`page-tab-${tab}`}>
      {children}
    </div>
  );
}

export function Segments<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: ReactNode; title?: string }[];
  onChange(value: T): void;
  disabled?: boolean;
}) {
  return (
    <div className="segments" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          type="button"
          key={option.value}
          className="effort"
          aria-pressed={option.value === value}
          title={option.title}
          disabled={disabled}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
