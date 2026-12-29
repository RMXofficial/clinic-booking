import Link from "next/link";

export default function NotFound() {
  return (
    <>
      <h1>This page does not exist</h1>
      <p>
        <Link href="/">See all doctors</Link>
      </p>
    </>
  );
}
