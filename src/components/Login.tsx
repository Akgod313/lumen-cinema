import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { UserRound, ShieldCheck, Eye, EyeOff } from "lucide-react";
import type { PublicUser } from "@/server/schema";
import { api, message } from "@/lib/api";
import { demoAccounts } from "@/lib/demo";
import { Modal, Notice } from "./UI";

export function Login({
  initialRegister,
  done,
  close,
  demo,
}: {
  initialRegister: boolean;
  done: (u: PublicUser) => void;
  close: () => void;
  demo: boolean;
}) {
  const [register, setRegister] = useState(initialRegister);
  const [reveal, setReveal] = useState(false);
  const auth = useMutation({
    mutationFn: (data: { email: string; password: string; name?: string }) =>
      data.name !== undefined
        ? api.register.mutate({ ...data, name: data.name })
        : api.login.mutate(data),
    onSuccess: done,
  });
  return (
    <Modal
      title="Account"
      close={() => {
        if (!auth.isPending) close();
      }}
    >
      <div className="login-still">
        <img alt="" src="/mark.svg?v=7" width="34" />
      </div>
      <h2>{register ? "Create account" : "Sign in to Lumen"}</h2>
      <p className="muted mt-2">
        {register
          ? "Create an account to book seats and keep your tickets together."
          : "Sign in to book your seats or find your tickets."}
      </p>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          auth.mutate({
            email: String(data.get("email")),
            password: String(data.get("password")),
            ...(register ? { name: String(data.get("name")) } : {}),
          });
        }}
      >
        {register && (
          <label>
            Full name
            <input
              required
              name="name"
              autoComplete="name"
              minLength={2}
              maxLength={50}
            />
          </label>
        )}
        <label>
          Email address
          <input
            required
            autoComplete="email"
            name="email"
            type="email"
            maxLength={180}
            placeholder="you@example.com"
          />
        </label>
        <div className="password-group">
          <label htmlFor="lumen-password">Password</label>
          <span className="password-field">
            <input
              required
              autoComplete={register ? "new-password" : "current-password"}
              id="lumen-password"
              name="password"
              type={reveal ? "text" : "password"}
              minLength={8}
              maxLength={128}
              placeholder={register ? "At least 8 characters" : "Your password"}
            />
            <button
              type="button"
              aria-label={reveal ? "Hide password" : "Show password"}
              onClick={() => setReveal(!reveal)}
            >
              {reveal ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </span>
        </div>
        <Notice>{message(auth.error)}</Notice>
        <button className="primary" disabled={auth.isPending}>
          {auth.isPending
            ? "Please wait…"
            : register
              ? "Create account"
              : "Sign in"}
        </button>
      </form>
      <button
        className="link block mx-auto mt-4"
        disabled={auth.isPending}
        onClick={() => {
          auth.reset();
          setReveal(false);
          setRegister(!register);
        }}
      >
        {register ? "Already registered? Sign in" : "Create a new account"}
      </button>
      {demo && !register && (
        <>
          <div className="divider">Demo access</div>
          <div className="grid grid-cols-2 gap-3">
            {demoAccounts.map((a, i) => (
              <button
                className="secondary"
                key={a.email}
                disabled={auth.isPending}
                onClick={() =>
                  auth.mutate({ email: a.email, password: a.password })
                }
              >
                {i ? <ShieldCheck size={18} /> : <UserRound size={18} />}
                {a.label}
              </button>
            ))}
          </div>
        </>
      )}
    </Modal>
  );
}
