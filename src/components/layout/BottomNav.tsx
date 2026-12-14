"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { LayoutGrid, List, Calculator } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { SETTINGS_ITEM } from "./nav-items";

const ITEMS = [
  { href: "/analise", label: "Visão do mês", icon: LayoutGrid },
  { href: "/cadastro", label: "Lançamentos", icon: List },
  { href: "/simulacao", label: "Simulação", icon: Calculator },
  { ...SETTINGS_ITEM, label: "Ajustes" },
];

function NavigationFeedback({ label }: { label: string }) {
  const { pending } = useLinkStatus();
  return pending ? (
    <span role="status" className="absolute right-2 top-2 size-2 rounded-full bg-primary motion-safe:animate-pulse">
      <span className="sr-only">Abrindo {label}</span>
    </span>
  ) : null;
}

export function BottomNav() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const query = new URLSearchParams(
    Array.from(searchParams.entries()).filter(([key]) => key === "month" || key === "personId")
  ).toString();

  return (
    <nav
      aria-label="Navegação principal"
      className="mobile-nav fixed inset-x-2 bottom-[calc(0.5rem+env(safe-area-inset-bottom))] z-40 flex rounded-[22px] border p-1 md:hidden"
    >
      {ITEMS.map((item) => {
        const active = pathname.startsWith(item.href);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={query ? `${item.href}?${query}` : item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "t-press relative flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-[17px] py-1 text-[11px] focus-visible:outline-2 focus-visible:outline-primary active:bg-primary-soft",
              active ? "bg-primary-soft font-semibold text-[#064fbf]" : "font-medium text-[#454e60]"
            )}
          >
            <NavigationFeedback label={item.label} />
            <Icon aria-hidden size={20} strokeWidth={active ? 2.25 : 1.75} />
            <span className="max-w-full truncate">{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
