import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InstallButton, detect } from "@/components/desk/InstallButton";
import { I18nProvider } from "@/i18n";

const FIREFOX_WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:146.0) Gecko/20100101 Firefox/146.0";
const chrome = (os: string, extra = "") => `Mozilla/5.0 (${os}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36${extra}`;
afterEach(() => vi.restoreAllMocks());

describe("install help", () => {
  it.each([
    [FIREFOX_WINDOWS, "firefoxDesktop"],
    ["Mozilla/5.0 (Android 15; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0", "firefoxAndroid"],
    [chrome("Windows NT 10.0; Win64; x64"), "chrome"],
    [chrome("Windows NT 10.0; Win64; x64", " Edg/143.0.0.0"), "edge"],
    [chrome("Linux; Android 15"), "androidChrome"],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15", "safariDesktop"],
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0 Mobile Safari/604.1", "iosOther"],
  ])("%s", (ua, platform) => {
    expect(detect(ua)).toBe(platform);
  });

  it("shows Firefox on a computer only its own steps, and nothing about phone menus", () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(FIREFOX_WINDOWS);
    window.matchMedia ??= (() => ({ matches: false })) as unknown as typeof window.matchMedia;
    render(<I18nProvider><InstallButton /></I18nProvider>);
    fireEvent.click(screen.getByRole("button", { name: /download the app|télécharger/i }));
    const mine = screen.getByRole("heading", { name: /(computer|ordinateur), firefox/i, level: 3 }).parentElement;
    expect(mine?.textContent).toMatch(/Edge/);
    expect(mine?.textContent).not.toContain("⋮");
    expect(document.querySelector("details")?.open).toBe(false);
  });
});
