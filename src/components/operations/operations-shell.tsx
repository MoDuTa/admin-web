"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Activity, ArrowLeftRight, Boxes, ChartColumn, ChevronRight, ClipboardList, Clock3, LayoutDashboard, Landmark, LogOut, Menu, Network, PanelLeft, ShieldCheck, SlidersHorizontal, X } from "lucide-react";
import { accountHome, readPendingAccount, readSession, signOut, type MockAccount } from "@/lib/mock-auth";
import { navigationFor, screenForPath } from "@/lib/admin-design";
import styles from "./operations-shell.module.css";

const icons = {
  "서울시 현장 운영": LayoutDashboard,
  "권한·계정": ShieldCheck, "지자체 자산·정책": Boxes, "작업·신고": ClipboardList, "지자체 운영 조회": ChartColumn,
  "중앙 테넌트": Landmark, "중앙 운영·정책": SlidersHorizontal, "운영 대시보드": LayoutDashboard,
  "운영시간": Clock3, "헬스체크": ShieldCheck, "트래픽 분석": ArrowLeftRight, "서킷 브레이커": Network, "장애 이력": Activity,
};

export function OperationsShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [account, setAccount] = useState<MockAccount | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const sidebar = useRef<HTMLElement>(null);
  const workspace = useRef<HTMLDivElement>(null);
  const hasAccess = Boolean(account && pathname.split("/")[1] === accountHome(account).slice(1));
  const screen = screenForPath(pathname);
  const navigation = screen ? navigationFor(screen.role, pathname) : null;
  const grouped = Boolean(navigation?.tabs.length);

  useEffect(() => {
    function checkAccount() {
      try {
        const session = readSession();
        if (!session) {
          setAccount(null);
          router.replace(readPendingAccount() ? "/first-password" : "/login");
        } else if (pathname.split("/")[1] !== accountHome(session).slice(1)) {
          setAccount(null);
          router.replace(accountHome(session));
        } else setAccount(session);
      } catch {
        // The auth helpers deliberately surface blocked browser storage.
        setAccount(null);
        router.replace("/login");
      }
    }
    checkAccount();
    window.addEventListener("pageshow", checkAccount);
    return () => window.removeEventListener("pageshow", checkAccount);
  }, [pathname, router]);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    const panel = sidebar.current;
    const background = workspace.current;
    const opener = menuButton.current;
    if (!menuOpen || !hasAccess || !panel || !background) return;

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
  }, [menuOpen, hasAccess]);

  function logout() {
    try { signOut(); }
    catch { /* Storage may be blocked here too; still return to login. */ }
    setMenuOpen(false);
    setAccount(null);
    router.replace("/login");
  }

  if (!account || pathname.split("/")[1] !== accountHome(account).slice(1)) return null;
  const national = account.role === "national";
  const local = account.role === "local";
  const platform = account.role === "platform";
  const roleName = { national: "행안부 관리자", local: "지자체 관리자", platform: "플랫폼 운영진" }[account.role];
  const organization = platform ? "모두타 운영센터" : account.organization;
  const home = accountHome(account);
  const menus = (navigation?.menus ?? []).map(menu => platform ? { ...menu, label: menu.label === "운영 대시보드" ? "운영 개요" : menu.label === "트래픽 분석" ? "트래픽" : menu.label } : menu);
  const active = menus.find(menu => menu.active)?.label ?? screen?.name;

  return (
    <div className={styles.shell} data-tasks={grouped} data-national={national} data-local={local} data-platform={platform} data-menu-open={menuOpen}>
      {menuOpen && <button type="button" onClick={() => setMenuOpen(false)} tabIndex={-1} aria-label="메뉴 닫기" className={styles.scrim}/>}
      <aside ref={sidebar} id="operations-menu" className={styles.sidebar} role={menuOpen ? "dialog" : undefined} aria-modal={menuOpen ? true : undefined} aria-label="운영 메뉴" tabIndex={-1}>
        <Link className={styles.brand} href={home} onClick={() => setMenuOpen(false)} aria-label={"모두타 " + account.organization + " 운영 홈"}>
          <span className={styles.wordmark}><Image src="/brand/moduta-transparent.svg" alt="모두타" width={589} height={137} priority unoptimized /></span>
        </Link>
        <button className={styles.closeMenu} onClick={() => setMenuOpen(false)} aria-label="메뉴 닫기"><X size={18}/></button>
        <div className={styles.scope}>{platform ? <><strong>플랫폼 운영센터</strong><span>관리자 웹</span></> : !national ? <span>지자체 관리</span> : <><strong>{account.organization}</strong><span>관리자 웹</span></>}</div>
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
          <button type="button" onClick={logout} className={styles.logout}><LogOut size={15} aria-hidden="true"/><span>로그아웃</span></button>
        </div>
      </aside>
      <div ref={workspace} className={styles.workspace}>
        <header className={styles.header}>
          <button ref={menuButton} className={styles.openMenu} onClick={() => setMenuOpen(true)} aria-label="메뉴 열기" aria-expanded={menuOpen} aria-controls="operations-menu" aria-haspopup="dialog"><Menu size={18}/></button>
          {platform ? <>
            <Link className={styles.crumb} href={home}>플랫폼 운영센터</Link><ChevronRight size={12}/><strong>{active}</strong>
            <span className={styles.asOf}>시연 데이터</span>
          </> : grouped || national ? <>
            <Link className={styles.homeLink} href={home} aria-label="운영 홈으로"><PanelLeft size={18}/></Link>
            <Link href={home}>{national ? account.organization : "관리자 웹"}</Link><ChevronRight size={12}/><strong>{active}</strong>
            <span className={styles.organization}><Landmark size={20}/>{account.organization}</span>
          </> : <>
            <Link className={styles.crumb} href={home}>모두타 관리자 웹 <span>/</span> 플랫폼 운영센터</Link><ChevronRight size={12}/><strong>{active}</strong>
            <span className={styles.asOf}>{platform ? "시연 데이터　 ·　 12.07 10:30 KST 기준" : "예시 데이터　·　" + (account.role === "national" ? "2026년 11월 기준" : "12월 7일 09:00 기준")}</span>
          </>}
        </header>
        <main className={styles.content}>
          {children}
          {grouped && <footer className={styles.footer}><span>예시 데이터</span><time dateTime="2026-12-03T09:00:00+09:00">2026.12.03　09:00 기준</time></footer>}
        </main>
      </div>
    </div>
  );
}
