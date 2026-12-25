import { expect, it } from "vitest";
import { isWebKit } from "../src/platform";

it("tells WebKit browsers from the rest", () => {
  const ios = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";
  expect(isWebKit(`${ios} Version/26.0 Mobile/15E148 Safari/604.1`)).toBe(true);
  expect(isWebKit(`${ios} CriOS/140.0.0.0 Mobile/15E148 Safari/604.1`)).toBe(true);
  expect(isWebKit(ios + " Mobile/15E148")).toBe(true);
  expect(isWebKit("Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36")).toBe(false);
  expect(isWebKit("Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0")).toBe(false);
});
