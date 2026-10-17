import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_public/events")({
  component: About,
});

function About() {
  return (
    <main className="page-wrap px-4 py-12">
      <section className="rounded-2xl p-6 sm:p-8">
        <p className="mb-2">Events</p>
        <h1 className="mb-3 text-4xl font-bold sm:text-5xl">Events</h1>
      </section>
    </main>
  );
}
