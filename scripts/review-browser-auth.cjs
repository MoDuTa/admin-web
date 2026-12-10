/**
 * Browser scenarios for the main review runner; requiring this file runs nothing.
 * await require("./review-browser-auth.cjs")({ test, assert, login });
 * test(name, callback) supplies a fresh 1440px context/page with baseURL, and owns
 * the per-case deadline (<45s), cleanup, screenshots, and pass/fail reporting.
 * login(page, id, password = "1234") submits the real login form and waits for
 * its destination (Temp!2026 accounts -> /first-password; changed sd.admin -> /seoul).
 * This module does not launch a browser, start a server, or report unrun checks.
 */
module.exports = async function run({ test, assert, login }) {
  const email = "sd.operator@moduta.example";
  const mailLabel = "메일에서 링크를 열어 새 비밀번호를 설정해 주세요.";
  const resetPassword = "ReviewReset!2026";
  const representativePassword = "ReviewAdmin!2026";

  function configure(page) {
    page.setDefaultTimeout(5_000);
    page.setDefaultNavigationTimeout(10_000);
  }

  async function atPath(page, pathname) {
    await page.waitForURL((url) => url.pathname === pathname);
    assert.equal(new URL(page.url()).pathname, pathname);
  }

  async function alertWith(page, pattern) {
    const alert = page.getByRole("alert").filter({ hasText: pattern });
    await alert.waitFor({ state: "visible" });
    const text = await alert.textContent();
    assert.match(text ?? "", pattern);
    return text;
  }

  async function sentMail(page) {
    await atPath(page, "/forgot-password/sent");
    await page.getByRole("heading", { name: "업무 이메일을 확인해 주세요", exact: true }).waitFor();
    const token = new URL(page.url()).searchParams.get("token");
    assert.ok(token, "A successful mock-mail request must provide an explicit URL token");
    const link = page.getByRole("link", { name: mailLabel, exact: true });
    await link.waitFor({ state: "visible" });
    const href = await link.getAttribute("href");
    assert.equal(href, "/reset-password?token=" + encodeURIComponent(token));
    return { token, href, link };
  }

  async function requestMail(page) {
    await page.goto("/forgot-password?id=sd.operator");
    await page.getByLabel("업무 이메일", { exact: true }).fill(email);
    await page.getByRole("button", { name: "재설정 링크 요청", exact: true }).click();
    return sentMail(page);
  }

  async function fillPassword(page, password, confirmation = password) {
    await page.getByLabel("새 비밀번호", { exact: true }).fill(password);
    await page.getByLabel("새 비밀번호 확인", { exact: true }).fill(confirmation);
  }

  async function rejectLink(page, path) {
    await page.goto(path);
    await page.getByText("사용할 수 없는 재설정 링크입니다. 업무 이메일로 새 링크를 요청하세요.", { exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "새 비밀번호 저장", exact: true }).count(), 0);
    assert.equal(await page.getByLabel("새 비밀번호", { exact: true }).count(), 0);
  }

  async function representative(page) {
    await login(page, "sd.admin", "Temp!2026");
    await atPath(page, "/first-password");
    await fillPassword(page, representativePassword);
    await page.getByRole("button", { name: "변경하고 운영 화면으로", exact: true }).click();
    await atPath(page, "/seoul");
  }

  // This function is serialized into the page. Keep it independent of Node scope.
  function installStorageFailure({ method, key, prefix, pathname }) {
    window.__restoreAuthStorage?.();
    const descriptor = Object.getOwnPropertyDescriptor(Storage.prototype, method);
    if (!descriptor || typeof descriptor.value !== "function") throw new Error("Storage method unavailable: " + method);
    const original = descriptor.value;
    Object.defineProperty(Storage.prototype, method, {
      ...descriptor,
      value: function (name, ...args) {
        const matchingKey = key ? name === key : String(name).startsWith(prefix);
        if (this === window.localStorage && matchingKey && (!pathname || window.location.pathname === pathname)) {
          throw new DOMException("Review test: blocked auth storage", method === "getItem" ? "SecurityError" : "QuotaExceededError");
        }
        return Reflect.apply(original, this, [name, ...args]);
      },
    });
    window.__restoreAuthStorage = () => {
      Object.defineProperty(Storage.prototype, method, descriptor);
      delete window.__restoreAuthStorage;
    };
  }

  async function restoreStorage(page) {
    const restored = await page.evaluate(() => {
      if (typeof window.__restoreAuthStorage !== "function") return false;
      window.__restoreAuthStorage();
      return true;
    });
    assert.equal(restored, true, "The injected failure must be restored before retrying");
  }

  await test("인증: 최근 메일이 있어도 토큰 누락·미등록·중복 URL은 거절", async ({ page }) => {
    configure(page);
    const { token } = await requestMail(page);
    await rejectLink(page, "/reset-password");
    await rejectLink(page, "/reset-password?token=review-unknown-token");
    await rejectLink(page, "/reset-password?token=" + encodeURIComponent(token) + "&token=" + encodeURIComponent(token));
    assert.equal(await page.evaluate(() => localStorage.getItem("moduta.mock.password.sd.operator")), null);
  });

  await test("인증: 요청→메일 링크→확인값 검사→저장 완료→새 비밀번호 로그인, 토큰 재사용 차단", async ({ page }) => {
    configure(page);
    const { href, link } = await requestMail(page);
    await link.click();
    await atPath(page, "/reset-password");
    await fillPassword(page, resetPassword, "Different!2026");
    await page.getByRole("button", { name: "새 비밀번호 저장", exact: true }).click();
    await alertWith(page, /새 비밀번호가 일치하지 않습니다/);
    await page.getByLabel("새 비밀번호 확인", { exact: true }).fill(resetPassword);
    await page.getByRole("button", { name: "새 비밀번호 저장", exact: true }).click();
    await atPath(page, "/reset-password/complete");
    await page.getByRole("heading", { name: "비밀번호를 재설정했어요", exact: true }).waitFor();
    await page.getByRole("link", { name: "로그인으로", exact: true }).click();
    await atPath(page, "/login");
    await login(page, "sd.operator", resetPassword);
    await atPath(page, "/seoul");
    await rejectLink(page, href);
  });

  await test("인증: 다른 탭의 최초 변경 완료 시 오래된 대기를 해제하고 일반 로그인 안내", async ({ context, page }) => {
    configure(page);
    await login(page, "sd.admin", "Temp!2026");
    await atPath(page, "/first-password");
    const other = await context.newPage();
    configure(other);
    try {
      await login(other, "sd.admin", "Temp!2026");
      await atPath(other, "/first-password");
      await other.getByRole("button", { name: "변경하고 운영 화면으로", exact: true }).waitFor();
      await fillPassword(page, representativePassword);
      await page.getByRole("button", { name: "변경하고 운영 화면으로", exact: true }).click();
      await atPath(page, "/seoul");
      await other.getByText(/최초 변경을 마쳤다면 새 비밀번호로 일반 로그인하세요/).waitFor();
      assert.equal(await other.getByRole("button", { name: "변경하고 운영 화면으로", exact: true }).count(), 0);
      assert.equal(await other.evaluate(() => sessionStorage.getItem("moduta.mock.first-password")), null);
      await other.getByRole("link", { name: "로그인으로 돌아가기", exact: true }).click();
      await atPath(other, "/login");
      await login(other, "sd.admin", representativePassword);
      await atPath(other, "/seoul");
    } finally {
      await other.close();
    }
  });

  await test("PG: 일반 담당자는 설정 변경 버튼이 비활성", async ({ page }) => {
    configure(page);
    await login(page, "sd.operator");
    await page.goto("/seoul/payments");
    await page.getByRole("heading", { name: "PG 결제 설정", exact: true }).waitFor();
    const button = page.getByRole("button", { name: "설정 변경", exact: true });
    await button.waitFor();
    assert.equal(await button.isDisabled(), true);
    assert.equal(await page.getByRole("dialog", { name: "PG 설정 변경", exact: true }).count(), 0);
  });

  await test("PG: 대표 관리자 저장 성공, 키 입력 제거 및 과거 인증 키 저장값 정리", async ({ page }) => {
    configure(page);
    await representative(page);
    const legacyKey = "review-only-legacy-key-not-a-real-secret";
    await page.evaluate((value) => {
      localStorage.setItem("moduta.workspace.v2", JSON.stringify({
        rows: {}, details: { "290:14631": [{ label: "인증 키", value }] }, outcomes: {},
      }));
    }, legacyKey);
    await page.goto("/seoul/payments");
    await page.getByRole("button", { name: "설정 변경", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "PG 설정 변경", exact: true });
    await dialog.waitFor();
    assert.equal(await dialog.getByLabel("인증 키", { exact: true }).count(), 0);
    await dialog.getByLabel("연동 환경", { exact: true }).selectOption("테스트");
    await dialog.getByLabel("가맹점 ID", { exact: true }).fill("review_seoul_pg");
    await dialog.getByRole("button", { name: "설정 저장", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await page.getByLabel("가맹점 ID", { exact: true }).inputValue(), "review_seoul_pg");
    const stored = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).map((key) => [key, localStorage.getItem(key)])));
    const raw = stored["moduta.workspace.v2"];
    assert.ok(raw, "PG settings must actually be persisted");
    const facts = JSON.parse(raw).details["290:14631"];
    assert.equal(facts.find((fact) => fact.label === "가맹점 ID")?.value, "review_seoul_pg");
    assert.equal(facts.some((fact) => fact.label === "인증 키"), false);
    assert.equal(JSON.stringify(stored).includes(legacyKey), false);
  });

  await test("PG: 수정 창을 연 뒤 일반 담당자가 되면 저장 시점에도 거절", async ({ page }) => {
    configure(page);
    await representative(page);
    await page.goto("/seoul/payments");
    await page.getByRole("button", { name: "설정 변경", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "PG 설정 변경", exact: true });
    await dialog.getByLabel("가맹점 ID", { exact: true }).fill("must_not_be_saved");
    const before = await page.evaluate(() => {
      sessionStorage.setItem("moduta.mock.active", "sd.operator");
      return localStorage.getItem("moduta.workspace.v2");
    });
    await dialog.getByRole("button", { name: "설정 저장", exact: true }).click();
    await alertWith(page, /대표 관리자만 PG 설정을 변경할 수 있습니다/);
    assert.equal(await dialog.isVisible(), true);
    assert.equal(await page.evaluate(() => localStorage.getItem("moduta.workspace.v2")), before);
  });

  await test("인증 쿼리: 로그인 id 생략·단일·중복 모두 표시", async ({ page }) => {
    configure(page);
    for (const [query, expected] of [["", ""], ["?id=sd.operator", "sd.operator"], ["?id=central.ops&id=sd.operator", ""]]) {
      await page.goto("/login" + query);
      await page.getByRole("heading", { name: "관리자 로그인", exact: true }).waitFor();
      assert.equal(await page.getByLabel("관리자 ID", { exact: true }).inputValue(), expected);
    }
  });

  await test("인증 쿼리: 재설정 요청 id 생략·단일·중복 모두 표시", async ({ page }) => {
    configure(page);
    for (const [query, expected] of [["", "/login"], ["?id=sd.operator", "/login?id=sd.operator"], ["?id=central.ops&id=sd.operator", "/login"]]) {
      await page.goto("/forgot-password" + query);
      await page.getByRole("heading", { name: "비밀번호를 잊으셨나요?", exact: true }).waitFor();
      await page.getByLabel("업무 이메일", { exact: true }).waitFor();
      assert.equal(await page.getByRole("link", { name: "로그인으로 돌아가기", exact: true }).getAttribute("href"), expected);
    }
  });

  await test("인증 쿼리: 발송 안내 id 생략·단일·중복과 명시적 토큰 링크", async ({ page }) => {
    configure(page);
    const { token, href } = await requestMail(page);
    for (const [idQuery, expected] of [["", "/login"], ["&id=sd.operator", "/login?id=sd.operator"], ["&id=central.ops&id=sd.operator", "/login"]]) {
      await page.goto("/forgot-password/sent?token=" + encodeURIComponent(token) + idQuery);
      const mail = await sentMail(page);
      assert.equal(mail.href, href);
      assert.equal(await page.getByRole("link", { name: "로그인으로 돌아가기", exact: true }).getAttribute("href"), expected);
    }
    await page.goto("/forgot-password/sent?id=sd.operator");
    await page.getByRole("heading", { name: "업무 이메일을 확인해 주세요", exact: true }).waitFor();
    assert.equal(await page.getByRole("link", { name: mailLabel, exact: true }).count(), 0);
  });

  await test("인증 저장소: 메일 요청 쓰기 실패 안내 후 복구·재요청", async ({ page }) => {
    configure(page);
    await page.goto("/forgot-password");
    await page.getByLabel("업무 이메일", { exact: true }).fill(email);
    await page.evaluate(installStorageFailure, { method: "setItem", prefix: "moduta.mock.mail." });
    await page.getByRole("button", { name: "재설정 링크 요청", exact: true }).click();
    assert.match(await alertWith(page, /재설정 메일을 요청하지 못했습니다/), /저장소 접근을 허용.*다시 시도/);
    assert.equal(new URL(page.url()).pathname, "/forgot-password");
    await restoreStorage(page);
    await page.getByRole("button", { name: "재설정 링크 요청", exact: true }).click();
    await sentMail(page);
  });

  await test("인증 저장소: 최근 메일 조회 실패를 요청 실패와 구분하고 재시도", async ({ page }) => {
    configure(page);
    await page.goto("/forgot-password");
    await page.getByLabel("업무 이메일", { exact: true }).fill(email);
    await page.evaluate(installStorageFailure, { method: "getItem", key: "moduta.mock.mail-link" });
    await page.getByRole("button", { name: "재설정 링크 요청", exact: true }).click();
    assert.match(await alertWith(page, /최근 모의 메일을 조회하지 못했습니다/), /저장소 접근을 허용.*다시 시도/);
    await restoreStorage(page);
    await page.getByRole("button", { name: "재설정 링크 요청", exact: true }).click();
    await sentMail(page);
  });

  await test("인증 저장소: 발송 안내 링크 조회 실패 후 다시 조회", async ({ page }) => {
    configure(page);
    const { href } = await requestMail(page);
    await page.evaluate(installStorageFailure, { method: "getItem", prefix: "moduta.mock.mail.", pathname: "/forgot-password/sent" });
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    assert.match(await alertWith(page, /재설정 링크를 조회하지 못했습니다/), /저장소 접근을 허용.*다시 시도/);
    assert.equal(await page.getByRole("link", { name: mailLabel, exact: true }).count(), 0);
    await restoreStorage(page);
    await page.getByRole("button", { name: "다시 조회", exact: true }).click();
    const mail = await sentMail(page);
    assert.equal(mail.href, href);
  });

  await test("인증 저장소: 새 비밀번호 화면 조회 실패 후 다시 조회하여 저장 가능", async ({ page }) => {
    configure(page);
    const { link } = await requestMail(page);
    await page.evaluate(installStorageFailure, { method: "getItem", prefix: "moduta.mock.mail.", pathname: "/reset-password" });
    await link.click();
    await atPath(page, "/reset-password");
    assert.match(await alertWith(page, /재설정 링크를 조회하지 못했습니다/), /저장소 접근을 허용.*다시 시도/);
    assert.equal(await page.getByRole("button", { name: "새 비밀번호 저장", exact: true }).count(), 0);
    await restoreStorage(page);
    await page.getByRole("button", { name: "다시 조회", exact: true }).click();
    await fillPassword(page, resetPassword);
    const save = page.getByRole("button", { name: "새 비밀번호 저장", exact: true });
    assert.equal(await save.isEnabled(), true);
    await save.click();
    await atPath(page, "/reset-password/complete");
  });

  await test("인증 저장소: 비밀번호 저장 실패 후 같은 링크로 재시도", async ({ page }) => {
    configure(page);
    const { link } = await requestMail(page);
    await link.click();
    await fillPassword(page, resetPassword);
    await page.evaluate(installStorageFailure, { method: "setItem", prefix: "moduta.mock.password." });
    await page.getByRole("button", { name: "새 비밀번호 저장", exact: true }).click();
    await alertWith(page, /새 비밀번호를 저장하지 못했습니다/);
    await restoreStorage(page);
    await page.getByRole("button", { name: "새 비밀번호 저장", exact: true }).click();
    await atPath(page, "/reset-password/complete");
  });
};
