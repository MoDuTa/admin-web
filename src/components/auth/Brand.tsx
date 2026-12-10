import Image from "next/image";
import type { ReactNode } from "react";
import { accounts, type MockAccount } from "@/lib/mock-auth";

export function Wordmark() {
  return (
    <div className="auth-wordmark">
      <Image src="/auth/moduta-light.png" width={880} height={560} alt="모두타" priority unoptimized />
    </div>
  );
}

export function RoleLabel({ account }: { account: MockAccount | null }) {
  const { role, label } = account ?? accounts[0];
  return <p className="auth-kicker" data-role={role}>{label}</p>;
}

const panelImages = {
  bicycle: { src: "/auth/riverside-bicycle.jpg", alt: "한강변의 모두타 공공자전거" },
  map: { src: "/moduta-auth-map.svg", alt: "모두타 MODUTA 로고와 공공자전거 이동 경로 지도" },
};

export function AuthLayout({ variant = "recovery", image, children }: {
  variant?: "login" | "recovery" | "first-password" | "reset-password";
  image: keyof typeof panelImages;
  children: ReactNode;
}) {
  const login = variant === "login";
  return (
    <main className={login ? "auth-login" : variant === "recovery" ? "auth-secondary" : "auth-secondary auth-password"}>
      <div className="auth-visual" data-image={image}>
        <Image src={panelImages[image].src} alt={panelImages[image].alt} fill sizes={`(max-width: 760px) 100vw, ${login ? 55 : 37}vw`} priority unoptimized />
      </div>
      <div className={login ? "auth-login-side" : "auth-secondary-side"}>{children}</div>
    </main>
  );
}
