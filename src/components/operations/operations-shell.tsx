"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Bike, Boxes, ChevronRight, ClipboardList, Coins, FileText, Gauge, Landmark, LayoutDashboard,
  LogOut, MapPin, MapPinned, Menu, PanelLeft, Radio, ReceiptText, ShieldCheck, Truck, Users, Wallet, Wrench, X } from "lucide-react";
import { home as accountHome, roles, type Profile } from "@/lib/admin/access";
import { menusFor } from "@/lib/admin/navigation";
import { signOut } from "@/lib/admin/client";
import styles from "./operations-shell.module.css";

const icons = {
  "전국 운영 현황": LayoutDashboard, "참여 지자체": Landmark, "대표·담당자 계정": ShieldCheck,
  "지역별 자전거": Bike, "지역별 신고 현황": ClipboardList, "플랫폼 약관 관리": FileText,
  "마일리지 지급 기준": Coins, "마일리지 예산": Wallet,
  "현장 운영": Gauge, "운영 준비": Boxes, "담당자 계정": ShieldCheck, "기사 계정": Users, "대여소 관리": MapPin,
  "비콘 점검": Radio, "자전거 관리": Bike, "현장 지도·재고": MapPinned, "센터·기사 관할": Wrench,
  "재배치·기사 배정": Truck, "신고·회수": ClipboardList, "거래 내역": ReceiptText, "운영 정책": FileText,
};

export function OperationsShell({ profile, children }: { profile: Profile; children: React.ReactNode }) {
  const pathname = usePathname();
  const [busy, setBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const sidebar = useRef<HTMLElement>(null);
  const workspace = useRef<HTMLDivElement>(null);
  const menus = menusFor(profile).map(menu => ({ label: menu.title, href: menu.path, active: menu.path === pathname }));
  const active = menus.find(menu => menu.active)?.label;
  const home = accountHome(profile);
  const local = home === "/seoul";
  const national = home === "/national";
  const platform = home === "/platform";
  const organization = local ? "지자체 " + profile.tenantId : national ? "행정안전부" : "모두타 운영센터";
  const roleName = roles[profile.roleCode];
  const grouped = !platform;

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    const panel = sidebar.current;
    const background = workspace.current;
    const opener = menuButton.current;
    if (!menuOpen || !panel || !background) return;

    // Keep the desktop rail non-modal; match the CSS breakpoint exactly.
    const mobile = window.matchMedia("(max-width: 900px)");
    if (!mobile.matches) {
      setMenuOpen(false);
      return;
    }

    const wasInert = background.inert;
    const focusable = () => Array.from(panel.querySelectorAll<HTMLElement>("a[href], button, [tabindex]"))
      .filter(element => element.tabIndex >= 0 && !element.matches(":disabled") && !element.closest("[inert]") && element.getClientRects().length > 0);
    const focusInside = () => (panel.querySelector<HTMLElement>('nav a[aria-current="page"]') ?? focusable()[0] ?? panel).focus();

    focusInside();
    background.inert = true;

    const containFocus = (event: FocusEvent) => {
      if (event.target instanceof Node && !panel.contains(event.target)) focusInside();
    };
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setMenuOpen(false);
      } else if (event.key === "Tab") {
        const elements = focusable();
        const first = elements[0];
        const last = elements[elements.length - 1];
        const current = document.activeElement;
        if (!first || !last) {
          event.preventDefault();
          panel.focus({ preventScroll: true });
        } else if (!panel.contains(current) || current === panel || (event.shiftKey ? current === first : current === last)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        }
      }
    };
    const resize = () => { if (!mobile.matches) setMenuOpen(false); };

    document.addEventListener("focusin", containFocus);
    document.addEventListener("keydown", keydown, true);
    mobile.addEventListener("change", resize);
    return () => {
      document.removeEventListener("focusin", containFocus);
      document.removeEventListener("keydown", keydown, true);
      mobile.removeEventListener("change", resize);
      background.inert = wasInert;
      // On desktop the opener is hidden, and focus may remain in the rail.
      if (mobile.matches && opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [menuOpen]);

  function logout() {
    if (busy) return;
    setBusy(true);
    setMenuOpen(false);
    void signOut(profile);
  }

  return (
    <div className={styles.shell} data-tasks={grouped} data-national={national} data-local={local} data-platform={platform} data-menu-open={menuOpen}>
      {menuOpen && <button type="button" onClick={() => setMenuOpen(false)} tabIndex={-1} aria-label="메뉴 닫기" className={styles.scrim}/>}
      <aside ref={sidebar} id="operations-menu" className={styles.sidebar} role={menuOpen ? "dialog" : undefined} aria-modal={menuOpen ? true : undefined} aria-label="운영 메뉴" tabIndex={-1}>
        <Link className={styles.brand} href={home} onClick={() => setMenuOpen(false)} aria-label={"모두타 " + organization + " 운영 홈"}>
          <span className={styles.wordmark}><Image src="/brand/moduta-transparent.svg" alt="모두타" width={589} height={137} priority unoptimized /></span>
        </Link>
        <button className={styles.closeMenu} onClick={() => setMenuOpen(false)} aria-label="메뉴 닫기"><X size={18}/></button>
        <div className={styles.scope}>{platform ? <><strong>플랫폼 운영센터</strong><span>관리자 웹</span></> : !national ? <span>지자체 관리</span> : <><strong>{organization}</strong><span>관리자 웹</span></>}</div>
        <nav className={styles.nav} aria-label="주 내비게이션">
          {menus.map(menu => {
            const Icon = icons[menu.label as keyof typeof icons];
            return <div key={menu.label}>
              <Link href={menu.href} onClick={() => setMenuOpen(false)} aria-current={menu.active ? "page" : undefined}>
                {!platform && Icon && <Icon size={19} strokeWidth={1.7}/>}<span>{menu.label}</span>
              </Link>
            </div>;
          })}
        </nav>
        <div className={styles.sidebarEnd}>
          <strong className={styles.accountRole}>{roleName}</strong>
          <span className={styles.accountOrganization}>{organization}</span>
          <button type="button" disabled={busy} onClick={logout} className={styles.logout}><LogOut size={15} aria-hidden="true"/><span>로그아웃</span></button>
        </div>
      </aside>
      <div ref={workspace} className={styles.workspace}>
        <header className={styles.header}>
          <button ref={menuButton} className={styles.openMenu} onClick={() => setMenuOpen(true)} aria-label="메뉴 열기" aria-expanded={menuOpen} aria-controls="operations-menu" aria-haspopup="dialog"><Menu size={18}/></button>
          {platform ? <>
            <Link className={styles.crumb} href={home}>플랫폼 운영센터</Link><ChevronRight size={12}/><strong>{active}</strong>
            <span className={styles.asOf}>{roleName}</span>
          </> : <>
            <Link className={styles.homeLink} href={home} aria-label="운영 홈으로"><PanelLeft size={18}/></Link>
            <Link href={home}>{national ? organization : "관리자 웹"}</Link><ChevronRight size={12}/><strong>{active}</strong>
            <span className={styles.organization}><Landmark size={20}/>{organization}</span>
          </>}
        </header>
        <main className={styles.content}>
          {children}
        </main>
      </div>
    </div>
  );
}
