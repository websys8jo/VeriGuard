import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

/** Reject public GPU job requests unless the server-side operator key matches. */
export function rejudgeAuthError(request: Request): Response | null {
  const configured = process.env.P4_REJUDGE_TOKEN;
  if (!configured || configured.length < 32) {
    return Response.json({ error: "P4 재판정 인증이 설정되지 않았습니다." }, { status: 503 });
  }
  const authorization = request.headers.get("authorization") ?? "";
  const provided = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  const hash = (value: string) => createHash("sha256").update(value).digest();
  if (!provided || !timingSafeEqual(hash(provided), hash(configured))) {
    return Response.json({ error: "P4 재판정 권한이 없습니다." }, { status: 401 });
  }
  return null;
}
