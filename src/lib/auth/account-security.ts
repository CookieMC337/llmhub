import "server-only";
import db, { type Queryable } from "@/lib/db/prisma";
import { atomic } from "@/lib/db/sql";
import { canRestoreOwnCredentials } from "@/lib/auth/credentials";
import { AuthError, parseAuthInput } from "@/lib/auth/errors";
import { assertPasswordPolicy, hashPassword, verifyPassword } from "@/lib/auth/password";
import { APP_PLATFORMS, liveSession } from "@/lib/auth/session-kind";
import { SESSION_FACTORS, requestMeta } from "@/lib/auth/session";
import { passkeyRegistrationOptions, passkeysAvailable, registerPasskey } from "@/lib/auth/passkeys";
import { RECOVERY_CODE_COUNT, newRecoveryCodes } from "@/lib/auth/recovery-codes";
import { guardSecondFactor, remainingRecoveryCodes, requireStepUp } from "@/lib/auth/second-factor";
import { LOGIN_ATTEMPT_WINDOW_MS, clearFailedAttempts, releaseAttempts, reserveAttempts } from "@/lib/auth/throttle";
import { matchTotp, newTotpSecret, openTotpSecret, sealTotpSecret, totpEnrollment } from "@/lib/auth/totp";
import {
  TOTP_ENROLLMENT_WINDOW_MS,
  discardPendingEnrollment,
  enablePendingTotp,
  pendingEnrollmentSecret,
  stageTotpEnrollment,
} from "@/lib/auth/totp-enrollment";
import { recordSecurityEvent, securityEvent, securityEventViews, userActor } from "@/lib/auth/security-events";
import {
  changePasswordSchema,
  passkeyFinishSchema,
  passkeyRemoveSchema,
  passkeyRenameSchema,
  sessionRevokeSchema,
  stepUpSchema,
  totpCodeSchema,
} from "@/schemas/auth";
import type { AuthenticatedSession } from "@/types/auth";
import type { PasskeyView, SecurityOverview, SessionView, TotpEnrollment } from "@/types/security";

const REPLACEMENT_WINDOW_MS = 15 * 60 * 1000;
const PASSWORD_CHANGE_FAILURES = 5;

function revokeOtherSessionsIn(q: Queryable, userId: string, keepId: string): Promise<number> {
  return q.orm.public.Session.where({ userId })
    .where((row) => row.id.neq(keepId))
    .deleteAndCount();
}

async function passkeyViews(userId: string): Promise<PasskeyView[]> {
  const rows = await db.orm.public.UserPasskey.where({ userId })
    .orderBy((passkey) => passkey.createdAt.asc())
    .select("id", "name", "backedUp", "createdAt", "lastUsedAt")
    .all();
  return rows.map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
  }));
}

async function sessionViews(userId: string, currentId: string): Promise<SessionView[]> {
  const rows = await db.orm.public.Session.where({ userId })
    .where(liveSession(new Date()))
    .orderBy((session) => session.lastActive.desc())
    .limit(20)
    .select(
      "id",
      "secondFactor",
      "ipAddress",
      "userAgent",
      "createdAt",
      "lastActive",
      "expiresAt",
      "kind",
      "deviceName",
      "platform",
      "appVersion",
    )
    .all();
  return rows.map((row) => ({
    id: row.id,
    current: row.id === currentId,
    kind: row.kind === "app" ? ("app" as const) : ("web" as const),
    deviceName: row.deviceName,
    platform: APP_PLATFORMS.find((platform) => platform === row.platform) ?? null,
    appVersion: row.appVersion,
    secondFactor: SESSION_FACTORS.find((factor) => factor === row.secondFactor) ?? null,
    ipAddress: row.ipAddress,
    userAgent: row.userAgent,
    createdAt: row.createdAt.toISOString(),
    lastActive: row.lastActive.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
  }));
}

export async function securityOverview(session: AuthenticatedSession): Promise<SecurityOverview> {
  const userId = session.user.id;
  const [totp, recoveryCodesRemaining, passkeys, sessions, events, canRestore] = await Promise.all([
    db.orm.public.UserTotp.where({ userId }).select("enabledAt").first(),
    remainingRecoveryCodes(userId),
    passkeyViews(userId),
    sessionViews(userId, session.sessionId),
    securityEventViews(userId, 15),
    canRestoreOwnCredentials(session),
  ]);
  return {
    user: {
      username: session.user.username,
      email: session.user.email,
      isOwner: session.isOwner,
      roleName: session.role?.name ?? null,
      roleTemplateKey: session.role?.templateKey ?? null,
    },
    password: { changedAt: session.user.passwordChangedAt?.toISOString() ?? null },
    credentials: { suspendedAt: session.user.credentialsSuspendedAt?.toISOString() ?? null, canRestore },
    twoFactor: {
      enabledAt: totp?.enabledAt?.toISOString() ?? null,
      recoveryCodesRemaining,
      recoveryCodesTotal: RECOVERY_CODE_COUNT,
    },
    passkeys,
    passkeysAvailable: passkeysAvailable(),
    sessions,
    events,
  };
}

export async function changeOwnPassword(session: AuthenticatedSession, raw: unknown) {
  const input = parseAuthInput(changePasswordSchema, raw);
  const userId = session.user.id;
  assertPasswordPolicy(input.newPassword, [session.user.email, session.user.username]);
  const throttleKey = `password-change:${userId}`;
  const reservation = await reserveAttempts([{ key: throttleKey, limit: PASSWORD_CHANGE_FAILURES, windowMs: LOGIN_ATTEMPT_WINDOW_MS }]);
  const proof = await db.orm.public.Session.where({ id: session.sessionId, userId })
    .where((row) => row.expiresAt.gt(new Date()))
    .select("id")
    .include("user", (user) => user.select("password", "blocked"))
    .first();
  if (!proof?.user || proof.user.blocked) throw new Error("Unauthorized");
  const current = proof.user.password;
  const matches = await verifyPassword(current, input.currentPassword);
  if (!matches) throw new AuthError("PASSWORD_INCORRECT");
  await releaseAttempts(reservation);
  if (await verifyPassword(current, input.newPassword)) throw new AuthError("PASSWORD_REUSED");
  const meta = await requestMeta();
  const password = await hashPassword(input.newPassword);
  const changed = await db.transaction(async (tx) => {
    const updated = await atomic.increment(
      tx,
      "User",
      { id: userId, password: current },
      { revision: 1 },
      { password, passwordChangedAt: new Date(), mustChangePassword: false },
    );
    if (!updated) return false;
    await revokeOtherSessionsIn(tx, userId, session.sessionId);
    await tx.orm.public.UserSecurityEvent.create({ userId, ...securityEvent(userActor(userId), "password.changed", meta.ipAddress) });
    return true;
  });
  if (!changed) throw new AuthError("PASSWORD_CHANGED");
  await clearFailedAttempts(throttleKey);
  return { changed: true as const };
}

export async function startOwnTotpEnrollment(session: AuthenticatedSession): Promise<TotpEnrollment> {
  const userId = session.user.id;
  const secret = await stageTotpEnrollment(userId);
  return {
    ...(await totpEnrollment(session.user.email, secret)),
    expiresAt: new Date(Date.now() + TOTP_ENROLLMENT_WINDOW_MS).toISOString(),
  };
}

export async function confirmOwnTotpEnrollment(session: AuthenticatedSession, raw: unknown) {
  const { code } = parseAuthInput(totpCodeSchema, raw);
  const userId = session.user.id;
  const pendingSecret = await pendingEnrollmentSecret(userId);
  const step = await guardSecondFactor(userId, () => matchTotp(openTotpSecret(userId, pendingSecret), code, null));
  const { codes, hashes } = newRecoveryCodes();
  const meta = await requestMeta();
  const enrolled = await db.transaction(async (tx) => {
    if (!(await enablePendingTotp(tx, userId, pendingSecret, step, hashes))) return false;
    await tx.orm.public.UserSecurityEvent.create({ userId, ...securityEvent(userActor(userId), "2fa.enrolled", meta.ipAddress) });
    return true;
  });
  if (!enrolled) throw new AuthError("TWO_FACTOR_CHANGED");
  return { recoveryCodes: codes };
}

export async function cancelOwnTotpEnrollment(session: AuthenticatedSession) {
  await discardPendingEnrollment(session.user.id);
  return { cancelled: true as const };
}

export async function startTotpReplacement(session: AuthenticatedSession, raw: unknown): Promise<TotpEnrollment> {
  const { code } = parseAuthInput(stepUpSchema, raw);
  const userId = session.user.id;
  await requireStepUp(userId, code);
  const secret = newTotpSecret();
  const pendingAt = new Date();
  const count = await db.orm.public.UserTotp.where({ userId })
    .where((totp) => totp.enabledAt.isNotNull())
    .updateAndCount({ pendingSecret: sealTotpSecret(userId, secret), pendingAt });
  if (count !== 1) throw new AuthError("TWO_FACTOR_CHANGED");
  return {
    ...(await totpEnrollment(session.user.email, secret)),
    expiresAt: new Date(pendingAt.getTime() + REPLACEMENT_WINDOW_MS).toISOString(),
  };
}

export async function confirmTotpReplacement(session: AuthenticatedSession, raw: unknown) {
  const { code } = parseAuthInput(totpCodeSchema, raw);
  const userId = session.user.id;
  const row = await db.orm.public.UserTotp.where({ userId }).select("pendingSecret", "pendingAt", "enabledAt").first();
  if (!row?.enabledAt || !row.pendingSecret || !row.pendingAt || Date.now() - row.pendingAt.getTime() > REPLACEMENT_WINDOW_MS) {
    throw new AuthError("TWO_FACTOR_CHANGED");
  }
  const pendingSecret = row.pendingSecret;
  const step = await guardSecondFactor(userId, () => matchTotp(openTotpSecret(userId, pendingSecret), code, null));
  const meta = await requestMeta();
  const replaced = await db.transaction(async (tx) => {
    const updated = await tx.orm.public.UserTotp.where({ userId, pendingSecret }).updateAndCount({
      secret: pendingSecret,
      enabledAt: new Date(),
      lastTimeStep: step,
      pendingSecret: null,
      pendingAt: null,
    });
    if (!updated) return false;
    await revokeOtherSessionsIn(tx, userId, session.sessionId);
    await tx.orm.public.UserSecurityEvent.create({ userId, ...securityEvent(userActor(userId), "2fa.replaced", meta.ipAddress) });
    return true;
  });
  if (!replaced) throw new AuthError("TWO_FACTOR_CHANGED");
  return { replaced: true as const };
}

export async function cancelTotpReplacement(session: AuthenticatedSession) {
  await db.orm.public.UserTotp.where({ userId: session.user.id })
    .where((totp) => totp.enabledAt.isNotNull())
    .updateAndCount({ pendingSecret: null, pendingAt: null });
  return { cancelled: true as const };
}

export async function regenerateRecoveryCodes(session: AuthenticatedSession, raw: unknown) {
  const { code } = parseAuthInput(stepUpSchema, raw);
  const userId = session.user.id;
  await requireStepUp(userId, code);
  const { codes, hashes } = newRecoveryCodes();
  const meta = await requestMeta();
  const regenerated = await db.transaction(async (tx) => {
    const totp = await tx.orm.public.UserTotp.where({ userId })
      .where((row) => row.enabledAt.isNotNull())
      .select("userId")
      .forUpdate()
      .first();
    if (!totp) return false;
    await tx.orm.public.RecoveryCode.where({ userId }).deleteAndCount();
    await tx.orm.public.RecoveryCode.createAndCount(hashes.map((codeHash) => ({ userId, codeHash })));
    await tx.orm.public.UserSecurityEvent.create({
      userId,
      ...securityEvent(userActor(userId), "2fa.recovery_regenerated", meta.ipAddress),
    });
    return true;
  });
  if (!regenerated) throw new AuthError("TWO_FACTOR_CHANGED");
  return { recoveryCodes: codes };
}

export async function revokeOwnSession(session: AuthenticatedSession, raw: unknown) {
  const { id } = parseAuthInput(sessionRevokeSchema, raw);
  if (id === session.sessionId) throw new AuthError("CURRENT_SESSION");
  const userId = session.user.id;
  const count = await db.orm.public.Session.where({ id, userId }).deleteAndCount();
  if (count) {
    await recordSecurityEvent(userId, userActor(userId), "sessions.revoked", (await requestMeta()).ipAddress);
  }
  return { revoked: count };
}

export async function revokeOtherSessions(session: AuthenticatedSession) {
  const userId = session.user.id;
  const count = await revokeOtherSessionsIn(db, userId, session.sessionId);
  if (count) {
    await recordSecurityEvent(userId, userActor(userId), "sessions.revoked", (await requestMeta()).ipAddress);
  }
  return { revoked: count };
}

export async function startPasskeyRegistration(session: AuthenticatedSession, raw: unknown) {
  const { code } = parseAuthInput(stepUpSchema, raw);
  await requireStepUp(session.user.id, code);
  return passkeyRegistrationOptions(session.user);
}

export async function finishPasskeyRegistration(session: AuthenticatedSession, raw: unknown) {
  const input = parseAuthInput(passkeyFinishSchema, raw);
  return registerPasskey(session.user.id, input.name, input.response, (await requestMeta()).ipAddress);
}

export async function renameOwnPasskey(session: AuthenticatedSession, raw: unknown) {
  const input = parseAuthInput(passkeyRenameSchema, raw);
  const count = await db.orm.public.UserPasskey.where({ id: input.id, userId: session.user.id }).updateAndCount({ name: input.name });
  if (!count) throw new AuthError("PASSKEY_NOT_FOUND");
  return { renamed: true as const };
}

export async function removeOwnPasskey(session: AuthenticatedSession, raw: unknown) {
  const input = parseAuthInput(passkeyRemoveSchema, raw);
  const userId = session.user.id;
  await requireStepUp(userId, input.code);
  const count = await db.orm.public.UserPasskey.where({ id: input.id, userId }).deleteAndCount();
  if (!count) throw new AuthError("PASSKEY_NOT_FOUND");
  await recordSecurityEvent(userId, userActor(userId), "passkey.removed", (await requestMeta()).ipAddress);
  return { removed: true as const };
}
