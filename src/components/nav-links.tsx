"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function NavLinks({ items }: { items: { href: string; label: string }[] }) {
  const path = usePathname();
  return (
    <nav className="flex items-stretch gap-0.5 overflow-x-auto">
      {items.map((i) => {
        const active = path === i.href || path.startsWith(i.href + "/");
        return (
          <Link
            key={i.href}
            href={i.href}
            className={`flex items-center whitespace-nowrap px-3.5 text-sm font-medium ${
              active ? "bg-white/10 text-white shadow-[inset_0_-3px_0] shadow-brand-500" : "text-slate-300 hover:bg-nav-hover hover:text-white"
            }`}
          >
            {i.label}
          </Link>
        );
      })}
    </nav>
  );
}
