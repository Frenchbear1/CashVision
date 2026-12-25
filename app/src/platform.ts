/** Safari, and every browser on iPhone and iPad, whatever it calls itself. */
export const isWebKit = (ua: string) => /AppleWebKit/.test(ua) && !/Chrome|Chromium|Edg\//.test(ua);
export const webkit = typeof navigator !== "undefined" && isWebKit(navigator.userAgent ?? "");
