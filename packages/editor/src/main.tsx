import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { httpApi, connectLive } from "./api";
import { EditorStore } from "./store";
import "./styles.css";

const store = new EditorStore(httpApi());
const wanted = decodeURIComponent(location.hash.replace(/^#\/?/, "")) || null;
void store.init(wanted);
connectLive(
  (m) => store.receive(m),
  (open) => store.setLive(open),
);
// The open layout's name is kept in the address, so a reload reopens it.
store.subscribe(() => {
  const name = store.getState().name;
  const hash = name ? `#/${encodeURIComponent(name)}` : "";
  if (location.hash !== hash) history.replaceState(null, "", hash || location.pathname);
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App store={store} />
  </StrictMode>,
);
