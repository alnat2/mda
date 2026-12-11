import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import {
  getMiniPlayerEnabled,
  setMiniPlayerEnabled,
  useMiniPlayerEnabled,
} from "./mini-player-setting";

describe("mini-player-setting", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("defaults to enabled and persists changes to localStorage", () => {
    expect(getMiniPlayerEnabled()).toBe(true);

    setMiniPlayerEnabled(false);
    expect(getMiniPlayerEnabled()).toBe(false);
    expect(window.localStorage.getItem("mda.useMiniPlayer")).toBe("false");

    setMiniPlayerEnabled(true);
    expect(getMiniPlayerEnabled()).toBe(true);
    expect(window.localStorage.getItem("mda.useMiniPlayer")).toBe("true");
  });

  it("notifies subscribed hooks when toggled", () => {
    const { result } = renderHook(() => useMiniPlayerEnabled());
    expect(result.current[0]).toBe(true);

    act(() => {
      result.current[1](false);
    });
    expect(result.current[0]).toBe(false);

    act(() => {
      setMiniPlayerEnabled(true);
    });
    expect(result.current[0]).toBe(true);
  });
});
