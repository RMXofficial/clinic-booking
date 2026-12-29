import { ANONYMOUS, asActor } from "../../../server/db.ts";
import { route } from "../../../server/http.ts";
import { describeError, log } from "../../../server/log.ts";

export const dynamic = "force-dynamic";

export const GET = route({}, async () => {
  try {
    await asActor(ANONYMOUS, (db) => db.query("select 1 from doctors limit 1"));
    return Response.json({ status: "ok", database: "ok" });
  } catch (error) {
    log("error", "health_check_failed", describeError(error));
    return Response.json({ status: "failing", database: "unreachable" }, { status: 503 });
  }
});
