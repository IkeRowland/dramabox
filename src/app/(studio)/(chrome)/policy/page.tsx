import Link from "next/link";

export default function ContentPolicyPage() {
  return (
    <main className="mx-auto w-full max-w-3xl px-8 py-8">
      <section className="flex flex-col gap-4 rounded-card border border-border bg-raised p-6 shadow-card">
        <h1 className="text-base font-bold tracking-[-0.02em] text-text">Content policy</h1>
        <p className="text-sm text-text">Fictional conflict in a drama is allowed.</p>
        <p className="text-sm text-text">
          Graphic sexual violence, sexual content involving a minor, and instructions for real-world crime are not.
        </p>
        <p className="text-sm text-text">
          The{" "}
          <Link
            href="/settings#banned-words"
            className="text-accent underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            banned-word list
          </Link>{" "}
          is a separate setting.
        </p>
      </section>
    </main>
  );
}
