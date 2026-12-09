"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  { href: "/rules", label: "규칙 찾기", phase: "01" },
  { href: "/compare", label: "판정 비교", phase: "02" },
  { href: "/diagnose", label: "판정 진단", phase: "03" },
  { href: "/revise", label: "수정 효과", phase: "04" },
];

export function NavBar() {
  const pathname = usePathname();
  return (
    <header className="site-header">
      <div className="header-inner">
        <Link href="/" className="brand" aria-label="VeriGuard 홈">
          <span className="brand-mark" aria-hidden="true" />
          <span className="brand-text">VeriGuard</span>
        </Link>
        <nav className="main-nav" aria-label="주 메뉴">
          {links.map((l) => {
            const active = pathname === l.href;
            return (
              <Link
                key={l.href}
                href={l.href}
                aria-current={active ? "page" : undefined}
                className={active ? "nav-link active" : "nav-link"}
              >
                <span className="mono">{l.phase}</span>
                <span className="nav-label">{l.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
