import type { Instrumentation } from "next";
import { describeError, log } from "./server/log.ts";

/** Errors while drawing a page. API errors are logged in route(). */
export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  const digest = error instanceof Error && "digest" in error ? error.digest : undefined;
  log("error", "page_error", {
    path: request.path.split("?")[0],
    route: context.routePath,
    digest,
    ...describeError(error),
  });
};
