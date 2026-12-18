import Link from "next/link";

// Placeholder home page for M0. The admin dashboard replaces it in a later milestone.
export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center gap-3 px-6">
      <p className="font-mono text-label text-muted-foreground">Vale &amp; Hart LLP</p>
      <h1 className="text-display">Docket</h1>
      <p className="text-muted-foreground">
        Legal matter workspace and document signing. The application is being built.
      </p>
      {process.env.NODE_ENV !== "production" && (
        <Link href="/design-preview" className="text-primary underline-offset-4 hover:underline">
          Open the design token preview
        </Link>
      )}
    </main>
  );
}
