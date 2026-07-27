"use client";

import { useState } from "react";

export function LoginForm() {
  const [email, setEmail] = useState("owner");
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState("Ready");

  async function submit() {
    setStatus("Checking");
    const response = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ email, password })
    });
    setStatus(response.ok ? "Signed in" : response.status === 503 ? "Set auth hash" : "Blocked");
  }

  return (
    <div className="form-panel login-form">
      <label>
        <span>Username</span>
        <input value={email} onChange={(event) => setEmail(event.target.value)} />
      </label>
      <label>
        <span>Password</span>
        <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} />
      </label>
      <button type="button" onClick={submit}>Sign in</button>
      <code>{status}</code>
    </div>
  );
}
