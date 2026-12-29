import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LoginForm } from "../../components/auth-forms.tsx";
import { safePath } from "../../lib/safe-path.ts";
import { HOME, currentUser } from "../../server/page.ts";

export const metadata: Metadata = { title: "Sign in" };

type Props = { searchParams: Promise<{ next?: string | string[] }> };

export default async function LoginPage({ searchParams }: Props) {
  const { next } = await searchParams;
  const target = safePath(typeof next === "string" ? next : undefined, "");
  const user = await currentUser();
  if (user) redirect(target || HOME[user.role]);
  return (
    <div className="narrow">
      <h1>Sign in</h1>
      <LoginForm next={target} />
      <p>
        New here? <Link href={`/register${target ? `?next=${encodeURIComponent(target)}` : ""}`}>Register</Link>
      </p>
    </div>
  );
}
