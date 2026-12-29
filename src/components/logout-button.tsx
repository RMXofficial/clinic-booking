"use client";

import { useState } from "react";
import { send } from "./api.ts";

export function LogoutButton() {
  const [failed, setFailed] = useState(false);
  async function logout() {
    const { error } = await send("POST", "/auth/logout");
    if (error) return setFailed(true);
    // A full load, so that nothing of the last user stays in memory
    window.location.assign("/");
  }
  return (
    <button type="button" className="link" onClick={logout}>
      {failed ? "Try signing out again" : "Sign out"}
    </button>
  );
}
