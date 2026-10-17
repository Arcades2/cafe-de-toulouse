import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_public/")({ component: App });

function App() {
  return (
    <main className="page-wrap px-4 pb-8 pt-14">
      <h1>Café de Toulouse</h1>
    </main>
  );
}
