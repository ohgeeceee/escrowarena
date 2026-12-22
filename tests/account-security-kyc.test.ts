import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { hashPassword, verifyPassword } from "@/server/password";
import { createSession } from "@/server/auth";
import {
  beginTwoFactorSetup,
  changeAccountPassword,
  confirmTwoFactorSetup,
  createTwoFactorLoginChallenge,
  disableTwoFactor,
  getAccountProfile,
  inspectPasswordResetToken,
  regenerateBackupCodes,
  requestPasswordReset,
  resetPasswordWithToken,
  reviewKycSubmission,
  revokeOtherSessions,
  submitKycVerification,
  updateAccountProfile,
  verifyTwoFactorLoginChallenge,
} from "@/server/account-service";
import {
  base32Decode,
  base32Encode,
  decryptTotpSecret,
  encryptTotpSecret,
  generateTotpCode,
  verifyTotpCode,
} from "@/server/totp";
import { generateQrMatrix, generateQrSvgPath, rsComputeRemainder } from "@/lib/qr-svg";
import { FAQ_CATEGORIES, FAQ_ITEMS } from "@/lib/faq-data";
import { getAdminOverviewData } from "@/server/wallet-service";
import { makeUser, resetDb } from "./helpers/db";

const TINY_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

beforeEach(async () => {
  await resetDb();
});

describe("TOTP & local QR SVG utilities", () => {
  it("matches RFC 6238 SHA-1 test vector and encrypts/decrypts secrets cleanly", () => {
    // RFC 6238 Appendix B test secret "12345678901234567890" -> Base32 GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ
    const secret = base32Encode(Buffer.from("12345678901234567890", "ascii"));
    expect(secret).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(base32Decode(secret).toString("ascii")).toBe("12345678901234567890");

    // At T = 59s (step 1), RFC 6238 SHA-1 8-digit vector is 94287082 -> 6-digit is 287082
    expect(generateTotpCode(secret, 59_000)).toBe("287082");
    expect(verifyTotpCode(secret, "287082", 59_000)).toBe(true);
    expect(verifyTotpCode(secret, "000000", 59_000)).toBe(false);

    // AES-256-GCM round-trip
    const encrypted = encryptTotpSecret(secret);
    expect(encrypted).not.toContain(secret);
    expect(decryptTotpSecret(encrypted)).toBe(secret);
  });

  it("generates valid ISO/IEC 18004 QR matrices & SVGs for otpauth URIs", () => {
    // Check RS polynomial remainder for known QR V1-M test
    const rem = rsComputeRemainder(new Uint8Array([32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17]), 10);
    expect(rem.length).toBe(10);

    const uri =
      "otpauth://totp/Escrow%20Arena:alice@example.com?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Escrow+Arena&algorithm=SHA1&digits=6&period=30";
    const matrix = generateQrMatrix(uri);
    expect(matrix.version).toBeGreaterThanOrEqual(5);
    expect(matrix.size).toBe(17 + 4 * matrix.version);
    // Verify top-left finder pattern 7x7 outer dark border + inner 3x3 dark square
    expect(matrix.modules[0][0]).toBe(true);
    expect(matrix.modules[3][3]).toBe(true);
    expect(matrix.modules[1][1]).toBe(false);
    // Fixed dark module at (4*V + 9, 8)
    expect(matrix.modules[4 * matrix.version + 9][8]).toBe(true);

    const svg = generateQrSvgPath(uri);
    expect(svg.viewBoxSize).toBe(matrix.size + 8);
    expect(svg.path.length).toBeGreaterThan(200);
  });
});

describe("Profile editing, password change & forgot password recovery", () => {
  it("updates display name, bio, country, avatar, and email (with password verification)", async () => {
    const alice = await makeUser("Alice", 5_000n);
    const pwHash = await hashPassword("initialPass123");
    await prisma.user.update({ where: { id: alice.id }, data: { passwordHash: pwHash } });

    const updated = await updateAccountProfile(alice.id, {
      displayName: "AceAlice",
      bio: "High stakes RPS specialist.",
      country: "Canada",
      avatarColor: "amber",
      avatarUrl: TINY_PNG_DATA_URL,
    });
    expect(updated.displayName).toBe("AceAlice");
    expect(updated.bio).toBe("High stakes RPS specialist.");
    expect(updated.country).toBe("Canada");
    expect(updated.avatarColor).toBe("amber");
    expect(updated.avatarUrl).toBe(TINY_PNG_DATA_URL);

    // Changing email without password fails
    await expect(
      updateAccountProfile(alice.id, { email: "newalice@example.com" }),
    ).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });

    // Changing email with correct password succeeds
    const emailUpdated = await updateAccountProfile(alice.id, {
      email: "newalice@example.com",
      currentPassword: "initialPass123",
    });
    expect(emailUpdated.email).toBe("newalice@example.com");
  });

  it("changes password and revokes other sessions while keeping current session", async () => {
    const alice = await makeUser("Alice", 5_000n);
    await prisma.user.update({
      where: { id: alice.id },
      data: { passwordHash: await hashPassword("oldPassword99") },
    });

    const s1 = await createSession(alice.id);
    await createSession(alice.id);
    expect(await prisma.session.count({ where: { userId: alice.id } })).toBe(2);

    await changeAccountPassword({
      userId: alice.id,
      currentPassword: "oldPassword99",
      newPassword: "brandNewPassword99",
      keepSessionToken: s1.token,
    });

    expect(await prisma.session.count({ where: { userId: alice.id } })).toBe(1);
    const row = await prisma.user.findUniqueOrThrow({ where: { id: alice.id } });
    expect(await verifyPassword("brandNewPassword99", row.passwordHash)).toBe(true);

    const revoked = await revokeOtherSessions(alice.id, s1.token);
    expect(revoked.revokedCount).toBe(0);
  });

  it("runs end-to-end forgot password flow with dev preview fallback, single-use token, and session wipe", async () => {
    const alice = await makeUser("Alice", 5_000n);
    const aliceRow = await prisma.user.findUniqueOrThrow({ where: { id: alice.id } });
    await prisma.user.update({
      where: { id: alice.id },
      data: { passwordHash: await hashPassword("lostPass123") },
    });
    await createSession(alice.id);

    const reqRes = await requestPasswordReset({
      email: aliceRow.email,
      origin: "http://localhost:3000",
    });
    expect(reqRes.ok).toBe(true);
    expect(reqRes.devResetUrl).toContain("/reset-password?token=");

    const token = new URL(reqRes.devResetUrl!).searchParams.get("token")!;
    const inspection = await inspectPasswordResetToken(token);
    expect(inspection.valid).toBe(true);

    await resetPasswordWithToken({ token, newPassword: "recoveredPass456" });

    // Token cannot be reused
    const secondCheck = await inspectPasswordResetToken(token);
    expect(secondCheck.valid).toBe(false);
    await expect(
      resetPasswordWithToken({ token, newPassword: "anotherPass789" }),
    ).rejects.toMatchObject({ code: "INVALID_TOKEN" });

    // Old sessions are wiped and new password works
    expect(await prisma.session.count({ where: { userId: alice.id } })).toBe(0);
    const updated = await prisma.user.findUniqueOrThrow({ where: { id: alice.id } });
    expect(await verifyPassword("recoveredPass456", updated.passwordHash)).toBe(true);
  });
});

describe("Two-Factor Authentication (2FA) lifecycle", () => {
  it("enrolls TOTP, verifies login with TOTP and single-use backup code, regenerates codes, and disables 2FA", async () => {
    const alice = await makeUser("Alice", 10_000n);
    await prisma.user.update({
      where: { id: alice.id },
      data: { passwordHash: await hashPassword("secretPass123") },
    });

    const setup = await beginTwoFactorSetup(alice.id);
    expect(setup.otpauthUri).toContain("otpauth://totp/");

    // Invalid code rejected
    await expect(confirmTwoFactorSetup(alice.id, "000000")).rejects.toMatchObject({
      code: "INVALID_2FA_CODE",
    });

    // Valid TOTP activates 2FA & returns 8 backup codes
    const liveCode = generateTotpCode(setup.secret);
    const confirmed = await confirmTwoFactorSetup(alice.id, liveCode);
    expect(confirmed.enabled).toBe(true);
    expect(confirmed.backupCodes).toHaveLength(8);

    // Login challenge works with TOTP
    const ch1 = await createTwoFactorLoginChallenge(alice.id);
    const v1 = await verifyTwoFactorLoginChallenge({
      challengeToken: ch1.challengeToken,
      code: generateTotpCode(setup.secret),
    });
    expect(v1.method).toBe("totp");
    expect(v1.user.id).toBe(alice.id);

    // Login challenge works with a backup code, and consumes it so it cannot be reused
    const backup0 = confirmed.backupCodes[0]!;
    const ch2 = await createTwoFactorLoginChallenge(alice.id);
    const v2 = await verifyTwoFactorLoginChallenge({
      challengeToken: ch2.challengeToken,
      code: backup0,
    });
    expect(v2.method).toBe("backup");

    const ch3 = await createTwoFactorLoginChallenge(alice.id);
    await expect(
      verifyTwoFactorLoginChallenge({ challengeToken: ch3.challengeToken, code: backup0 }),
    ).rejects.toMatchObject({ code: "INVALID_2FA_CODE" });

    const profileAfter = await getAccountProfile(alice.id);
    expect(profileAfter.twoFactorEnabled).toBe(true);
    expect(profileAfter.remainingBackupCodes).toBe(7);

    // Regenerate backup codes restores count to 8
    const regen = await regenerateBackupCodes({
      userId: alice.id,
      password: "secretPass123",
      code: generateTotpCode(setup.secret),
    });
    expect(regen.backupCodes).toHaveLength(8);

    // Disable 2FA
    const disabled = await disableTwoFactor({
      userId: alice.id,
      password: "secretPass123",
      code: regen.backupCodes[0]!,
    });
    expect(disabled.enabled).toBe(false);
    const finalProfile = await getAccountProfile(alice.id);
    expect(finalProfile.twoFactorEnabled).toBe(false);
    expect(finalProfile.remainingBackupCodes).toBe(0);
  });
});

describe("Identity Verification (KYC) & Admin review queue", () => {
  it("enforces 18+ age check, masks doc numbers, supports reject + resubmit, and approves into VERIFIED badge", async () => {
    const alice = await makeUser("Alice", 2_000n);
    const admin = await makeUser("Admin", 0n);

    // Underage user blocked
    await expect(
      submitKycVerification({
        userId: alice.id,
        fullLegalName: "Alice Kid",
        dateOfBirth: "2015-05-10",
        country: "United States",
        documentType: "PASSPORT",
        documentNumber: "PASS987654",
        documentFrontData: TINY_PNG_DATA_URL,
      }),
    ).rejects.toMatchObject({ code: "AGE_RESTRICTED" });

    // Valid submission stores only last 4 digits and moves user to PENDING
    const sub1 = await submitKycVerification({
      userId: alice.id,
      fullLegalName: "Alice Vance",
      dateOfBirth: "1994-03-15",
      country: "United States",
      documentType: "DRIVERS_LICENSE",
      documentNumber: "DL-9988-7766",
      documentFrontData: TINY_PNG_DATA_URL,
      selfieData: TINY_PNG_DATA_URL,
    });
    expect(sub1.documentNumberLast4).toBe("7766");
    expect(sub1.status).toBe("PENDING");

    // Duplicate while pending blocked
    await expect(
      submitKycVerification({
        userId: alice.id,
        fullLegalName: "Alice Vance",
        dateOfBirth: "1994-03-15",
        country: "United States",
        documentType: "PASSPORT",
        documentNumber: "P1234567",
        documentFrontData: TINY_PNG_DATA_URL,
      }),
    ).rejects.toMatchObject({ code: "INVALID_STATE" });

    // Admin sees pending KYC in overview
    const overview = await getAdminOverviewData();
    expect(overview.summary.pendingKycCount).toBe(1);
    expect(overview.kycSubmissions.some((k) => k.id === sub1.id)).toBe(true);

    // Admin rejects with reason -> user can resubmit
    await reviewKycSubmission({
      submissionId: sub1.id,
      adminId: admin.id,
      decision: "REJECT",
      adminNote: "Corner of license was cropped — please retake.",
    });

    const afterReject = await getAccountProfile(alice.id);
    expect(afterReject.kycStatus).toBe("REJECTED");

    const sub2 = await submitKycVerification({
      userId: alice.id,
      fullLegalName: "Alice Vance",
      dateOfBirth: "1994-03-15",
      country: "United States",
      documentType: "PASSPORT",
      documentNumber: "US-55443322",
      documentFrontData: TINY_PNG_DATA_URL,
    });

    await reviewKycSubmission({
      submissionId: sub2.id,
      adminId: admin.id,
      decision: "APPROVE",
      adminNote: "Passport matches legal details.",
    });

    const afterApprove = await getAccountProfile(alice.id);
    expect(afterApprove.kycStatus).toBe("VERIFIED");
    expect(afterApprove.kycVerifiedAt).not.toBeNull();
  });
});

describe("New User FAQ catalog", () => {
  it("covers every category with unique ids and answers", () => {
    const ids = new Set(FAQ_ITEMS.map((i) => i.id));
    expect(ids.size).toBe(FAQ_ITEMS.length);
    for (const cat of FAQ_CATEGORIES) {
      expect(FAQ_ITEMS.some((i) => i.category === cat.id)).toBe(true);
    }
  });
});
