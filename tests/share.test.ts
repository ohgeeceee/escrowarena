import { describe, expect, it } from "vitest";
import {
  INSTAGRAM_DIRECT_URL,
  buildFacebookShareUrl,
  buildTableShareCopy,
  buildTableShareUrl,
  buildXShareUrl,
} from "@/lib/share";

describe("table social share helpers", () => {
  it("builds canonical table join URLs and trims trailing slashes", () => {
    expect(buildTableShareUrl("abc-123", "https://play.wagerarena.com/")).toBe(
      "https://play.wagerarena.com/tables/abc-123",
    );
    expect(buildTableShareUrl("abc-123", "http://localhost:3000")).toBe(
      "http://localhost:3000/tables/abc-123",
    );
  });

  it("formats open table copy for both hosts and challengers", () => {
    const hostCopy = buildTableShareCopy(
      {
        tableId: "table-1",
        gameType: "RPS",
        format: "BO3",
        wagerCents: "500",
        hostName: "Alice",
        state: "OPEN",
        isHost: true,
      },
      "https://wagerarena.test",
    );
    expect(hostCopy.url).toBe("https://wagerarena.test/tables/table-1");
    expect(hostCopy.text).toContain("$5.00");
    expect(hostCopy.text).toContain("$10.00 pot");
    expect(hostCopy.text).toContain("Rock · Paper · Scissors");
    expect(hostCopy.text).toContain("Best of 3");
    expect(hostCopy.captionWithUrl).toContain(hostCopy.url);

    const viewerCopy = buildTableShareCopy(
      {
        tableId: "table-1",
        gameType: "GOLIATH",
        format: "BO1",
        wagerCents: 2500n,
        hostName: "Alice",
        state: "OPEN",
        isHost: false,
      },
      "https://wagerarena.test",
    );
    expect(viewerCopy.text).toContain("Alice staked $25.00");
    expect(viewerCopy.text).toContain("$50.00 pot");
    expect(viewerCopy.text).toContain("David vs. Goliath");
  });

  it("formats live and completed match share copy", () => {
    const liveCopy = buildTableShareCopy(
      {
        tableId: "table-2",
        gameType: "COINFLIP",
        format: "BO3",
        wagerCents: "1000",
        hostName: "Alice",
        opponentName: "Bob",
        state: "IN_PROGRESS",
      },
      "https://wagerarena.test",
    );
    expect(liveCopy.text).toContain("Alice vs Bob");
    expect(liveCopy.text).toContain("$20.00");

    const doneCopy = buildTableShareCopy(
      {
        tableId: "table-3",
        gameType: "BOMB_WIRE",
        format: "BO3",
        wagerCents: "1000",
        hostName: "Alice",
        opponentName: "Bob",
        state: "COMPLETED",
        hostScore: 2,
        opponentScore: 1,
      },
      "https://wagerarena.test",
    );
    expect(doneCopy.title).toContain("(2–1)");
    expect(doneCopy.text).toContain("Alice vs Bob (2–1)");
    expect(doneCopy.text).toContain("Bomb Defusal");
  });

  it("produces properly encoded X and Facebook share URLs", () => {
    const url = "https://wagerarena.test/tables/abc-123";
    const text = "Come play $10.00 RPS & win the pot!";

    const xUrl = new URL(buildXShareUrl(url, text));
    expect(xUrl.origin).toBe("https://x.com");
    expect(xUrl.pathname).toBe("/intent/tweet");
    expect(xUrl.searchParams.get("url")).toBe(url);
    expect(xUrl.searchParams.get("text")).toBe(text);

    const fbUrl = new URL(buildFacebookShareUrl(url, text));
    expect(fbUrl.origin).toBe("https://www.facebook.com");
    expect(fbUrl.pathname).toBe("/sharer/sharer.php");
    expect(fbUrl.searchParams.get("u")).toBe(url);
    expect(fbUrl.searchParams.get("quote")).toBe(text);

    expect(INSTAGRAM_DIRECT_URL).toBe("https://www.instagram.com/direct/inbox/");
  });
});
