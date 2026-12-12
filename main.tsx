import React from "react";
import { createRoot } from "react-dom/client";
import Home from "./page";
import Admin from "./Admin";
import "./globals.css";
createRoot(document.getElementById("root")!).render(
  location.hash === "#admin" ? <Admin /> : <Home />,
);
