"use client";

export default function ErrorPage({ retry }: { retry: () => void }) {
  return (
    <>
      <h1>This page could not be loaded</h1>
      <p>The problem is on our side and has been logged.</p>
      <button type="button" onClick={retry}>
        Try again
      </button>
    </>
  );
}
