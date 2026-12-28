import Link from "next/link";
import { AuthLayout } from "./Brand";

export function Recovery({ stage }: { stage: "request" | "sent" | "complete"; id?: string; token?: string }) {
  return (
    <AuthLayout image="map">
      <section className="auth-recovery-form">
        <h1>비밀번호 분실 안내</h1>
        <p className="auth-desc">{stage !== "request" && "이 링크로는 비밀번호를 재설정할 수 없습니다. "}
          소속 기관의 상위 관리자에게 임시 비밀번호 재발급을 요청해 주세요.
          발급받은 임시 비밀번호로 로그인한 뒤 새 비밀번호를 설정할 수 있습니다.</p>
        <Link className="auth-primary" href="/login">로그인으로 돌아가기</Link>
      </section>
    </AuthLayout>
  );
}
