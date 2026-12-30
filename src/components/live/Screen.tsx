import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowUpRight } from "lucide-react";
import { home, type Profile } from "@/lib/admin/access";
import { menusFor } from "@/lib/admin/navigation";
import { screenForPath } from "@/lib/admin-design";
import { platformQuery, type PlatformSearch } from "@/lib/platform-operations";
import { PlatformWorkspace } from "@/components/operations/platform-workspace";
import { PendingPlatform } from "@/components/operations/pending-platform";
import { localMode } from "@/lib/admin/gateway";
import { requireProfile } from "@/lib/admin/page";
import { Accounts } from "./Accounts";
import { MileageRules } from "./MileageRules";
import { kstMonth } from "@/lib/admin/mileage-budget";
import { MileageBudget } from "./MileageBudget";
import { quickPeriod } from "@/lib/admin/payment";
import { PaymentHistory } from "./PaymentHistory";
import { Policy } from "./Policy";
import { Bikes } from "./Bikes";
import { Simulator } from "./Simulator";
import { Field } from "./Field";
import { Stations } from "./Stations";
import { Reports } from "./Reports";

function Start({ profile }: { profile: Profile }) {
  const links = menusFor(profile).filter(menu => menu.view !== "start" && menu.view !== "waiting");
  return <>
    <p className="muted">{profile.tenantId ? "소속 지자체 " + profile.tenantId + "의 업무만 표시합니다." :
      profile.roleCode.startsWith("CENTRAL") ? "지역별 운영 자료를 확인하고 참여 기관을 관리합니다." :
      "운영 계정과 서비스 상태를 확인합니다."}</p>
    <div className="shortcuts">
      {links.map(menu => <Link key={menu.path} href={menu.path}>{menu.title}<ArrowUpRight size={18}/></Link>)}
    </div>
    <div className="panel">
      <h2>연동 대기 중</h2>
      <p className="muted">{profile.tenantId ? "AI 예측, 재배치 배정, 정비·입고, 미납 조회, 정산·통계" :
        profile.roleCode.startsWith("CENTRAL") ? "전국 통계" :
        "서비스 모니터링, 수동 점검 및 청구 처리"} 기능은 서버 연동 준비 중입니다.</p>
    </div>
  </>;
}

export async function Screen({ path, search }: { path: string; search?: PlatformSearch }) {
  const profile = await requireProfile();
  if (!("roleCode" in profile)) return profile;
  if (path.split("/")[1] !== home(profile).slice(1)) redirect(home(profile));
  const menu = menusFor(profile).find(entry => entry.path === path);
  if (!menu) notFound();
  if (profile.roleCode === "ROOT" && menu.view !== "accounts" && menu.view !== "simulator") {
    const monitor = screenForPath(path);
    if (monitor) {
      if (localMode() && process.env.ADMIN_PLATFORM_PREVIEW === "true")
        return <PlatformWorkspace screenId={monitor.id} query={platformQuery(search)} />;
      return <PendingPlatform screenId={monitor.id} title={path === "/platform" ? menu.title : monitor.title} />;
    }
  }
  return <section className="live" key={profile.context + path}>
    <h1>{menu.title}</h1>
    {path === "/seoul" && <Field profile={profile} menu={menu}/>}
    {menu.view === "start" ? <Start profile={profile}/> :
      menu.view === "simulator" ? <Simulator profile={profile}/> :
      menu.view === "assets" ? path.endsWith("/bicycles") ? <Bikes profile={profile}/> : <Stations profile={profile} menu={menu}/> :
      menu.view === "ops" ? path.endsWith("/reports") ? <Reports profile={profile} menu={menu}/> : <Field profile={profile} menu={menu}/> :
      menu.view === "accounts" ? <Accounts profile={profile} path={path}/> :
      menu.view === "mileage" ? path.endsWith("/budget") ? <MileageBudget profile={profile} currentMonth={kstMonth()}/> :
        <MileageRules profile={profile}/> :
      menu.view === "payment" ? <PaymentHistory profile={profile} initial={quickPeriod("최근 7일")}/> :
      menu.view === "policy" ? <Policy profile={profile}/> :
      <p className="panel">{menu.note ?? "서버 연동 준비 중입니다."}</p>}
  </section>;
}
