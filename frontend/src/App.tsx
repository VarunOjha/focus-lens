import { useEffect } from "react";

import { Header } from "./components/Header";
import { useRoute } from "./lib/route";
import { Dashboard } from "./pages/Dashboard";
import { Home } from "./pages/Home";

export function App() {
  const route = useRoute();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey && event.code === "KeyR") document.body.classList.toggle("show-refs");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div data-ref="SH-01" className="min-h-screen">
      <Header />
      <main className="mx-auto max-w-[1320px] px-6 pb-16 pt-6">
        {route.page === "home" ? <Home /> : <Dashboard route={route} />}
      </main>
    </div>
  );
}
