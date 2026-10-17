import { Link } from "@tanstack/react-router";
import BetterAuthHeader from "../integrations/better-auth/header-user.tsx";
import ThemeToggle from "./ThemeToggle";

export default function Header() {
  return (
    <header className="sticky top-0 z-50 border-b bg-background/80 px-4 backdrop-blur-lg">
      <nav className="mx-auto flex w-full max-w-5xl flex-wrap items-center gap-4 py-3 sm:py-4">
        <Link
          className="shrink-0 text-base font-semibold tracking-tight"
          to="/"
        >
          Café de Toulouse
        </Link>

        <div className="flex items-center gap-4 text-sm font-medium">
          <Link
            activeProps={{ className: "!text-foreground" }}
            className="text-muted-foreground transition-colors hover:text-foreground"
            to="/"
          >
            Home
          </Link>

          <Link
            activeProps={{ className: "!text-foreground" }}
            className="text-muted-foreground transition-colors hover:text-foreground"
            to="/events"
          >
            Events
          </Link>
        </div>

        <div className="ml-auto flex items-center gap-2">
          <BetterAuthHeader />
          <ThemeToggle />
        </div>
      </nav>
    </header>
  );
}
