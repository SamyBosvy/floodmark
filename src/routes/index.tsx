import { createFileRoute, redirect } from "@tanstack/react-router";

// The desk has no public landing page: the address opens the sign-in page, which also offers the demo.
export const Route = createFileRoute("/")({
  beforeLoad: () => {
    throw redirect({ to: "/auth" });
  },
});
