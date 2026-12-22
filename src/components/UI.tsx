"use client";

import type { Program } from "@/lib/api";
import { MotionControl } from "./Motion";
import { Identity } from "./Identity";
import { venuePath } from "@/lib/brand";
import { displayContact } from "@/lib/contact";
import {
  X,
  ChevronDown,
  MapPin,
  Ticket,
  UserRound,
  Search,
  LogOut,
  LayoutDashboard,
} from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";
import type { PublicUser } from "@/server/schema";

export function Spinner() {
  return (
    <div className="spinner" role="status">
      Loading…
    </div>
  );
}
export function Notice({ children }: { children: ReactNode }) {
  return children ? (
    <p className="notice" role="alert">
      {children}
    </p>
  ) : null;
}
export function Select({
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="select">
      <select {...props}>{children}</select>
      <ChevronDown size={16} />
    </div>
  );
}
export function Modal({
  title,
  children,
  close,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const modal = ref.current!;
    modal.showModal();
    return () => modal.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      className={wide ? "wide" : ""}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="dialog-body">
        <button aria-label="Close" onClick={close} className="icon-btn close">
          <X size={20} />
        </button>
        {children}
      </div>
    </dialog>
  );
}
export function Logo() {
  return (
    <a className="logo" href="/" aria-label="Lumen home">
      <img width="32" height="28" src="/mark.svg?v=7" alt="" />
      <span>Lumen</span>
    </a>
  );
}
type HeaderProps = {
  updates?: number;
  company?: Program["company"];
  city?: string;
  user: PublicUser | null;
  active: string;
  go: (page: "movies" | "cinemas" | "tickets") => void;
  onLogin: () => void;
  onProfile?: () => void;
  onLogout: () => void;
  search: () => void;
};
export function Header({
  updates = 0,
  company,
  city = "Bengaluru",
  user,
  active,
  go,
  onLogin,
  onProfile,
  onLogout,
  search,
}: HeaderProps) {
  const [menu, setMenu] = useState(false);
  const account = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function outside(e: PointerEvent) {
      if (!account.current?.contains(e.target as Node)) setMenu(false);
    }
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") setMenu(false);
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", key);
    };
  }, []);
  return (
    <header
      className={"site-header" + (active === "admin" ? " admin-header" : "")}
    >
      <div className="wrap nav-bar">
        {company?.brand ? (
          <a className="venue-home" href={venuePath(company.id, company.slug)}>
            <Identity name={company.name} brand={company.brand} />
          </a>
        ) : (
          <Logo />
        )}
        <nav aria-label="Main">
          {(["movies", "cinemas", "tickets"] as const).map((key, i) => (
            <button
              key={key}
              onClick={() => go(key)}
              aria-current={active === key ? "page" : undefined}
            >
              {["What's on", "Venues", "My tickets"][i]}
              {key === "tickets" && updates > 0 && (
                <span
                  className="inbox-badge"
                  aria-label={
                    updates === 1
                      ? "1 upcoming show or waitlist opening"
                      : updates + " upcoming shows or waitlist openings"
                  }
                >
                  {updates}
                </span>
              )}
            </button>
          ))}
        </nav>
        <div className="nav-actions">
          <MotionControl />
          <button
            aria-label="Search movies and events"
            className="search"
            onClick={search}
          >
            <Search size={21} />
          </button>
          <button
            className="location"
            onClick={() => go("cinemas")}
            title={"Explore " + city + " cinemas"}
          >
            <MapPin size={18} />
            <span>{city}</span>
          </button>
          <div className="relative" ref={account}>
            <button
              className="account"
              aria-expanded={user ? menu : undefined}
              onClick={user ? () => setMenu(!menu) : onLogin}
            >
              <UserRound size={17} />
              <span>{user ? user.name.split(" ")[0] : "Sign in"}</span>
              {user && <ChevronDown size={14} />}
            </button>
            {user && menu && (
              <div className="user-menu">
                <b>{user.name}</b>
                <small>{displayContact(user.email)}</small>
                {onProfile && (
                  <button
                    onClick={() => {
                      setMenu(false);
                      onProfile();
                    }}
                  >
                    <UserRound size={17} />
                    Manage account
                  </button>
                )}
                <a href="/business">
                  <LayoutDashboard size={17} />
                  Lumen Business
                </a>
                <button
                  onClick={() => {
                    setMenu(false);
                    go("tickets");
                  }}
                >
                  <Ticket size={17} />
                  My tickets
                </button>
                <button
                  onClick={() => {
                    setMenu(false);
                    onLogout();
                  }}
                >
                  <LogOut size={17} />
                  Sign out
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
