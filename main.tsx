import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import Home from "./page";
import Admin from "./Admin";
import "./globals.css";

// Shows the moderation page at /#admin. Changing the hash doesn't reload the
// page, so listen for it instead of checking only once at startup.
function Root() {
  const [admin, setAdmin] = useState(location.hash === "#admin");
  useEffect(() => {
    const update = () => setAdmin(location.hash === "#admin");
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  return admin ? <Admin /> : <Home />;
}
createRoot(document.getElementById("root")!).render(<Root />);
