import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "@fontsource-variable/eb-garamond";
import "./themes/tokens.css";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
