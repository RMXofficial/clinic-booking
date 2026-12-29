"use client";

import { useState, type FormEvent } from "react";
import type { Role } from "../server/db.ts";
import { send, type ApiError } from "./api.ts";
import { Field } from "./field.tsx";

const HOME: Record<Role, string> = { patient: "/appointments", doctor: "/schedule", admin: "/admin" };

/** Posts the form and, once signed in, loads the next page from scratch. */
function useAuthForm(path: string, next: string) {
  const [error, setError] = useState<ApiError>();
  const [busy, setBusy] = useState(false);
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setError(undefined);
    const result = await send<{ user: { role: Role } }>("POST", path, Object.fromEntries(new FormData(form)));
    if (result.data) return window.location.assign(next || HOME[result.data.user.role]);
    setBusy(false);
    setError(result.error);
    // The first wrong field from the top of the form
    const wrong = result.error.fields ?? {};
    [...form.querySelectorAll("input")].find((input) => input.name in wrong)?.focus();
  }
  return { error, busy, onSubmit };
}

const Problem = ({ error }: { error: ApiError | undefined }) => (
  <p role="alert" className="error">
    {error?.message}
  </p>
);

export function LoginForm({ next }: { next: string }) {
  const { error, busy, onSubmit } = useAuthForm("/auth/login", next);
  return (
    <form method="post" onSubmit={onSubmit} noValidate>
      <Problem error={error} />
      <Field name="email" type="email" label="E-mail" autoComplete="username" error={error?.fields?.email} />
      <Field
        name="password"
        type="password"
        label="Password"
        autoComplete="current-password"
        error={error?.fields?.password}
      />
      <button type="submit" disabled={busy}>
        {busy ? "Signing in" : "Sign in"}
      </button>
    </form>
  );
}

export function RegisterForm({ next }: { next: string }) {
  const { error, busy, onSubmit } = useAuthForm("/auth/register", next);
  return (
    <form method="post" onSubmit={onSubmit} noValidate>
      <Problem error={error} />
      <Field name="fullName" label="Full name" autoComplete="name" error={error?.fields?.fullName} />
      <Field name="email" type="email" label="E-mail" autoComplete="username" error={error?.fields?.email} />
      <Field name="phone" type="tel" label="Phone" autoComplete="tel" error={error?.fields?.phone} />
      <Field
        name="password"
        type="password"
        label="Password"
        hint="At least 12 characters. A few random words work well."
        autoComplete="new-password"
        error={error?.fields?.password}
      />
      <button type="submit" disabled={busy}>
        {busy ? "Registering" : "Register"}
      </button>
    </form>
  );
}
