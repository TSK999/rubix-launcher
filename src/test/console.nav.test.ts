import { describe, expect, it } from "vitest";
import { padKindFromId, pickTarget, type Box } from "@/console/input";

const box = (left: number, top: number, w = 100, h = 100): Box => ({ left, top, right: left + w, bottom: top + h });

describe("console directional navigation", () => {
  const from = box(200, 200);

  it("moves to the nearest element in the pressed direction", () => {
    const candidates = [box(320, 200), box(600, 200), box(0, 200)];
    expect(pickTarget(from, candidates, "right")).toBe(0);
    expect(pickTarget(from, candidates, "left")).toBe(2);
  });

  it("prefers an element straight ahead over a closer diagonal one", () => {
    const straightButFar = box(200, 600);
    const diagonalButNear = box(420, 320);
    expect(pickTarget(from, [diagonalButNear, straightButFar], "down")).toBe(1);
  });

  it("does not move when nothing lies in that direction", () => {
    expect(pickTarget(from, [box(320, 200), box(200, 400)], "up")).toBe(-1);
    expect(pickTarget(from, [], "left")).toBe(-1);
  });

  it("does not treat a wide row surrounding the current control as lying beside it", () => {
    const minusButton = box(900, 300, 40, 40);
    const fullWidthRowAbove = box(300, 230, 700, 60);
    const categoryOnTheLeft = box(0, 500, 200, 40);
    expect(pickTarget(minusButton, [fullWidthRowAbove, categoryOnTheLeft], "left")).toBe(1);
  });

  it("recognises PlayStation and Xbox controllers for button prompts", () => {
    expect(padKindFromId("DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)")).toBe("playstation");
    expect(padKindFromId("Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)")).toBe("playstation");
    expect(padKindFromId("Xbox 360 Controller (XInput STANDARD GAMEPAD)")).toBe("xbox");
    expect(padKindFromId("Generic USB Joystick")).toBe("xbox");
  });
});
