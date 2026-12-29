import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { RegisterForm } from "../../components/auth-forms.tsx";
import { safePath } from "../../lib/safe-path.ts";
import { HOME, currentUser } from "../../server/page.ts";

export const metadata: Metadata = { title: "Register" };

type Props = { searchParams: Promise<{ next?: string | string[] }> };

export default async function RegisterPage({ searchParams }: Props) {
  const { next } = await searchParams;
  const target = safePath(typeof next === "string" ? next : undefined, "");
  const user = await currentUser();
  if (user) redirect(target || HOME[user.role]);
  return (
    <div className="narrow">
      <h1>Register as a patient</h1>
      <RegisterForm next={target} />
    </div>
  );
}
