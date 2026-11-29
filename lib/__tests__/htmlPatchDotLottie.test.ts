import { patchGameHtml } from "../htmlPatch";

describe("offline WebView dotLottie responses", () => {
  test("the injected file loader identifies .lottie URLs with query/hash suffixes as ZIP archives", () => {
    const patched = patchGameHtml(
      "<!doctype html><html><head></head><body></body></html>",
    );

    expect(patched).toContain(
      "if(/\\.(lottie)(\\?|#|$)/.test(s))return'application/zip'",
    );
    expect(patched).toContain("x.responseType='arraybuffer'");
    expect(patched).toContain("resolve(new Response(x.response");
  });
});