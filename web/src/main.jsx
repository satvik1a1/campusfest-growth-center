import React from "react";
import { createRoot } from "react-dom/client";
import { AppProvider } from "./state.jsx";
import App from "./App.jsx";
import "./styles.css";

class Boundary extends React.Component {
  constructor(p) { super(p); this.state = { err: null }; }
  static getDerivedStateFromError(err) { return { err }; }
  render() {
    if (this.state.err) return (
      <div style={{ padding: 32, fontFamily: "system-ui" }}>
        <h2>Something broke on this screen.</h2>
        <pre style={{ whiteSpace: "pre-wrap" }}>{String(this.state.err?.stack || this.state.err)}</pre>
        <button onClick={() => { this.setState({ err: null }); location.hash = "#/overview"; }}>Back to overview</button>
      </div>
    );
    return this.props.children;
  }
}

createRoot(document.getElementById("root")).render(
  <AppProvider><Boundary><App /></Boundary></AppProvider>
);
