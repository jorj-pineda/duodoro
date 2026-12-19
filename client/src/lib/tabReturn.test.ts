import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onTabReturn } from "./tabReturn";

function returnToTab() {
  document.dispatchEvent(new Event("visibilitychange"));
  window.dispatchEvent(new Event("focus"));
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("onTabReturn", () => {
  it("refreshes once per return, even when the previous refresh never settled", () => {
    const refresh = vi.fn(() => new Promise<void>(() => {}));
    const stop = onTabReturn(refresh);
    returnToTab();
    expect(refresh).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2_000);
    returnToTab();
    expect(refresh).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(2_000);
    window.dispatchEvent(new Event("focus"));
    expect(refresh).toHaveBeenCalledTimes(3);
    stop();
  });

  it("ignores events while the page is hidden", () => {
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    const refresh = vi.fn();
    const stop = onTabReturn(refresh);
    returnToTab();
    expect(refresh).not.toHaveBeenCalled();
    visibility.mockReturnValue("visible");
    returnToTab();
    expect(refresh).toHaveBeenCalledTimes(1);
    stop();
  });

  it("stops listening once removed", () => {
    const refresh = vi.fn();
    onTabReturn(refresh)();
    returnToTab();
    expect(refresh).not.toHaveBeenCalled();
  });
});
