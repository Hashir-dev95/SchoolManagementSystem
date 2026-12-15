// A controllable void promise for transaction-race tests.
export function deferred() {
  let resolve = () => {};
  const promise = new Promise<void>(complete => { resolve = complete; });
  return {promise, resolve};
}
