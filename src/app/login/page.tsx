"use client";

import { useActionState } from "react";
import { loginAction, type ActionState } from "../actions";

export default function LoginPage() {
  const [state, action, pending] = useActionState<ActionState, FormData>(loginAction, {});
  return (
    <main style={{ maxWidth: 380, marginTop: "12vh" }}>
      <div className="card">
        <h1>Контент агенті</h1>
        <form action={action}>
          <label htmlFor="password">Құпиясөз</label>
          <input id="password" name="password" type="password" autoFocus required />
          <div style={{ marginTop: 16 }}>
            <button type="submit" disabled={pending}>Кіру</button>
          </div>
          {state.error && <p className="msg-err">{state.error}</p>}
        </form>
      </div>
    </main>
  );
}
