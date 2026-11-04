"use client";

import * as React from "react";

// The demo's split Teleconsultație (#294) shows the cabinet in a frame: there
// the shell's menu and the assistant button would only take room. Marks
// <html data-demo-frame> when this page runs inside a frame of its own site;
// globals.css hides those parts. Demo deployment only.

export function DemoFrameMarker() {
  React.useEffect(() => {
    if (window.self === window.top) return;
    document.documentElement.dataset.demoFrame = "";
    return () => {
      delete document.documentElement.dataset.demoFrame;
    };
  }, []);
  return null;
}
