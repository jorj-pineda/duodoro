import Link from "next/link";
import ThemeToggle from "./ThemeToggle";

interface Props {
  title: string;
  effectiveDate: string;
  children: React.ReactNode;
}

export default function LegalPage({ title, effectiveDate, children }: Props) {
  return (
    <div className="min-h-dvh bg-bg">
      <header className="flex items-center justify-between px-5 py-4 max-w-3xl mx-auto">
        <Link
          href="/"
          className="font-display text-2xl font-semibold text-ink hover:text-accent"
        >
          Duodoro
        </Link>
        <ThemeToggle />
      </header>
      <main className="px-5 pb-16">
        <article className="max-w-3xl mx-auto border-t-2 border-ink py-8 sm:py-12 text-muted leading-7">
          <h1 className="font-display text-4xl sm:text-6xl font-bold tracking-tight text-ink leading-tight">
            {title}
          </h1>
          <p className="font-mono text-xs text-accent mt-4">Effective {effectiveDate}</p>
          <div className="mt-10 max-w-[68ch] space-y-9 [&_h2]:font-semibold [&_h2]:text-xl [&_h2]:text-ink [&_h2]:mb-2 [&_p+p]:mt-3 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1 [&_a]:text-accent [&_a]:underline">
            {children}
          </div>
          <nav
            aria-label="Legal documents"
            className="border-t border-line mt-9 pt-5 flex flex-wrap gap-5 text-sm"
          >
            <Link href="/">Back to Duodoro</Link>
            <Link href="/terms">Terms</Link>
            <Link href="/privacy">Privacy Policy</Link>
          </nav>
        </article>
      </main>
    </div>
  );
}
