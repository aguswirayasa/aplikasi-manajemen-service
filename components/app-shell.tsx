"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { signOut } from "next-auth/react";
import {
  Building2,
  ChevronDown,
  Contact,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  ShoppingCart,
  Undo2,
  BookOpen,
  NotebookText,
  ArrowDownToLine,
  ArrowUpFromLine,
  BarChart3,
  Users,
  WalletCards,
  Wrench,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { APP_NAME } from "@/lib/brand";
import type { Actor } from "@/server/access";

type AppShellProps = { actor: Actor; children: ReactNode };
type NavItem = { href: string; label: string; icon: typeof LayoutDashboard };
type NavGroup = { label: string; items: NavItem[] };

/** Teknisi only reach service and the master data it needs (pelanggan to edit, sparepart and jasa to view). */
const TECHNICIAN_PATHS = ["/service", "/pelanggan", "/sparepart", "/jasa"];

const navGroups: NavGroup[] = [
  {
    label: "Ringkasan",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
      { href: "/laporan", label: "Laporan", icon: BarChart3 },
    ],
  },
  {
    label: "Operasional",
    items: [
      { href: "/penjualan", label: "Penjualan", icon: ShoppingCart },
      { href: "/service", label: "Service", icon: Wrench },
      { href: "/topup", label: "Top up", icon: WalletCards },
      { href: "/retur", label: "Retur", icon: Undo2 },
      { href: "/piutang", label: "Piutang", icon: BookOpen },
      { href: "/kas-masuk", label: "Kas masuk", icon: ArrowDownToLine },
      { href: "/kas-keluar", label: "Kas keluar", icon: ArrowUpFromLine },
      { href: "/jurnal-kas", label: "Jurnal kas", icon: NotebookText },
    ],
  },
  {
    label: "Master data",
    items: [
      { href: "/cabang", label: "Cabang", icon: Building2 },
      { href: "/users", label: "Manajemen user", icon: Users },
      { href: "/pelanggan", label: "Pelanggan", icon: Contact },
      { href: "/sparepart", label: "Sparepart", icon: Package },
      { href: "/jasa", label: "Jasa service", icon: Wrench },
      { href: "/wallet", label: "Master wallet", icon: WalletCards },
    ],
  },
];

function initials(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "JS";
}

function NavList({ actor, pathname, onNavigate }: { actor: Actor; pathname: string; onNavigate?: () => void }) {
  return (
    <nav aria-label="Navigasi utama" className="app-shell-nav flex flex-1 flex-col overflow-y-auto px-3">
      {navGroups.map((group) => {
        const visibleItems = group.items.filter((item) => actor.role === "admin" || TECHNICIAN_PATHS.includes(item.href));
        if (visibleItems.length === 0) return null;
        return (
          <div key={group.label} className="app-shell-nav-group flex flex-col">
            <p className="px-3 text-[10px] font-semibold uppercase tracking-[.18em] text-sidebar-foreground/55">{group.label}</p>
            <div className="app-shell-nav-items flex flex-col">
              {visibleItems.map((item) => {
                const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    onClick={onNavigate}
                    className={`app-shell-nav-link group flex items-center gap-3 rounded-md border-l-2 px-3 text-sm font-medium transition-colors ${active ? "border-accent bg-sidebar-primary text-sidebar-primary-foreground" : "border-transparent text-sidebar-foreground/72 hover:bg-sidebar-accent hover:text-sidebar-foreground"}`}
                  >
                    <Icon aria-hidden="true" />
                    <span>{item.label}</span>
                    {active ? <span className="ml-auto size-1.5 rounded-full bg-accent" aria-hidden="true" /> : null}
                  </Link>
                );
              })}
            </div>
          </div>
        );
      })}
    </nav>
  );
}

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`flex items-center gap-3 ${compact ? "px-5" : "px-6"}`}>
      <Image src="/images/agus-phone-logo.png" alt="" width={44} height={44} priority className="size-11 object-contain" />
      <div className={compact ? "" : "min-w-0"}>
        <p className="truncate text-sm font-semibold tracking-tight text-sidebar-foreground">Agus Phone</p>
        <p className="text-[10px] font-semibold uppercase tracking-[.2em] text-sidebar-foreground/55">Service Ponsel</p>
      </div>
    </div>
  );
}

function Sidebar({ actor, pathname }: { actor: Actor; pathname: string }) {
  return (
    <aside className="app-shell-rail fixed inset-y-0 left-0 z-30 hidden w-[232px] flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground lg:flex">
      <div className="flex h-[76px] items-center border-b border-sidebar-border">
        <Brand />
      </div>
      <NavList actor={actor} pathname={pathname} />
      <div className="border-t border-sidebar-border p-3">
        <button
          className="flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-sm font-medium text-sidebar-foreground/72 hover:bg-sidebar-accent hover:text-sidebar-foreground"
          onClick={() => signOut({ callbackUrl: "/login" })}
          type="button"
        >
          <LogOut aria-hidden="true" />
          Keluar
        </button>
      </div>
    </aside>
  );
}

export function AppShell({ actor, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const title = navGroups.flatMap((group) => group.items).find((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))?.label ?? "Dashboard";
  const actorLabel = actor.role === "admin" ? "Administrator" : "Teknisi";

  return (
    <div className="min-h-screen bg-background text-foreground">
      <Sidebar actor={actor} pathname={pathname} />
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-[280px] border-r-0 bg-sidebar p-0 text-sidebar-foreground">
          <SheetHeader className="border-b border-sidebar-border px-5 py-5 text-left">
            <Brand compact />
            <SheetTitle className="sr-only">Navigasi workspace</SheetTitle>
            <SheetDescription className="sr-only">Navigasi utama {APP_NAME}</SheetDescription>
          </SheetHeader>
          <NavList actor={actor} pathname={pathname} onNavigate={() => setMobileOpen(false)} />
          <div className="border-t border-sidebar-border p-3">
            <button
              className="flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-sm font-medium text-sidebar-foreground/72 hover:bg-sidebar-accent hover:text-sidebar-foreground"
              onClick={() => signOut({ callbackUrl: "/login" })}
              type="button"
            >
              <LogOut aria-hidden="true" />
              Keluar
            </button>
          </div>
        </SheetContent>
        <div className="lg:pl-[232px]">
          <header className="app-shell-topbar sticky top-0 z-20 border-b border-border bg-card/95 backdrop-blur">
            <div className="mx-auto flex min-h-[76px] max-w-[1480px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
              <div className="flex min-w-0 items-center gap-3">
                <SheetTrigger render={<Button variant="outline" size="icon" className="lg:hidden" aria-label="Buka navigasi" />}>
                  <Menu aria-hidden="true" />
                </SheetTrigger>
                <div className="min-w-0">
                  <p className="hidden text-[10px] font-semibold uppercase tracking-[.2em] text-muted-foreground sm:block">Ruang kerja operasional</p>
                  <h1 className="truncate text-lg font-semibold tracking-tight text-sidebar sm:text-xl">{title}</h1>
                </div>
              </div>
              <div className="flex items-center gap-2 sm:gap-3">
                <DropdownMenu>
                  <DropdownMenuTrigger render={<Button variant="ghost" className="h-11 gap-2 px-2 sm:px-3" aria-label="Buka menu pengguna" />}>
                    <span className="flex size-8 items-center justify-center rounded-full bg-secondary text-xs font-bold text-secondary-foreground">{initials(`User ${actor.id}`)}</span>
                    <span className="hidden max-w-28 truncate text-left text-xs font-semibold sm:block">{actorLabel}</span>
                    <ChevronDown aria-hidden="true" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="min-w-48">
                    <DropdownMenuGroup>
                      <DropdownMenuLabel>{actorLabel}</DropdownMenuLabel>
                      <DropdownMenuItem onClick={() => router.push("/dashboard")}>Ringkasan workspace</DropdownMenuItem>
                    </DropdownMenuGroup>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={() => signOut({ callbackUrl: "/login" })}>
                      <LogOut aria-hidden="true" />
                      Keluar
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
          </header>
          <main className="mx-auto w-full max-w-[1480px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
        </div>
      </Sheet>
    </div>
  );
}
