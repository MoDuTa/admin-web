"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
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
  const screen = screenForPath(pathname);
  const navigation = screen ? navigationFor(screen.role, pathname) : null;
  const grouped = Boolean(navigation?.tabs.length);

  useEffect(() => {
    function checkAccount() {
      const session = readSession();
      if (!session) {
        setAccount(null);
        router.replace(readPendingAccount() ? "/first-password" : "/login");
      } else if (pathname.split("/")[1] !== accountHome(session).slice(1)) {
        setAccount(null);
        router.replace(accountHome(session));
      } else setAccount(session);
    }
    checkAccount();
    window.addEventListener("pageshow", checkAccount);
    return () => window.removeEventListener("pageshow", checkAccount);
  }, [pathname, router]);

  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, []);

  function logout() { signOut(); setAccount(null); router.replace("/login"); }

  if (!account || pathname.split("/")[1] !== accountHome(account).slice(1)) return null;
  const national = account.role === "national";
  const local = account.role === "local";
  const platform = account.role === "platform";
  const roleName = { national: "행안부 관리자", local: "지자체 관리자", platform: "플랫폼 운영진" }[account.role];
  const organization = platform ? "모두타 운영센터" : account.organization;
  const home = accountHome(account);
  const menus = navigation?.menus ?? [];
  const active = menus.find(menu => menu.active)?.label ?? screen?.name;

  return (
    <div className={styles.shell} data-tasks={grouped} data-national={national} data-local={local} data-platform={platform} data-menu-open={menuOpen}>
      {menuOpen && <button type="button" onClick={() => setMenuOpen(false)} aria-label="메뉴 닫기" className={styles.scrim}/>}
      <aside id="operations-menu" className={styles.sidebar}>
        <Link className={styles.brand} href={home} onClick={() => setMenuOpen(false)} aria-label={"모두타 " + account.organization + " 운영 홈"}>
          <span className={styles.wordmark}><Image src="/brand/moduta-transparent.svg" alt="모두타" width={589} height={137} priority unoptimized /></span>
        </Link>
        <button className={styles.closeMenu} onClick={() => setMenuOpen(false)} aria-label="메뉴 닫기"><X size={18}/></button>
        <div className={styles.scope}>{!national ? <span>{platform ? "서비스 모니터링" : "지자체 관리"}</span> : <><strong>{account.organization}</strong><span>관리자 웹</span></>}</div>
        <nav className={styles.nav} aria-label="주 내비게이션">
          {menus.map((menu, index) => {
            const Icon = icons[menu.label as keyof typeof icons];
            return <div key={menu.label}>
              {platform && index === 4 && <p className={styles.navGroup}>장애 대응</p>}
              <Link href={menu.href} onClick={() => setMenuOpen(false)} aria-current={menu.active ? "page" : undefined}>
                {Icon && <Icon size={platform ? 16 : 19} strokeWidth={1.7}/>}<span>{menu.label}</span>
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
      <div className={styles.workspace}>
        <header className={styles.header}>
          <button className={styles.openMenu} onClick={() => setMenuOpen(true)} aria-label="메뉴 열기" aria-expanded={menuOpen} aria-controls="operations-menu"><Menu size={18}/></button>
          {grouped || national ? <>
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
