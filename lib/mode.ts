// One codebase, two ways to run it:
//   self-hosted (default)  one creator, tip page at /tip
//   PLATFORM_MODE=true     many creators, tip pages at /<username>/tip
// Read at request time and deliberately not NEXT_PUBLIC_*: those are inlined
// at build time, so flipping one on a built image silently does nothing.
export function platformMode(): boolean {
  return process.env.PLATFORM_MODE === "true";
}

// May strangers make themselves a page? Off unless asked for, on top of
// platform mode: until then only invited emails can create an account.
export function signupOpen(): boolean {
  return platformMode() && process.env.CREATOR_SIGNUP === "true";
}
