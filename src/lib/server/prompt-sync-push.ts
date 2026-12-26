/** Persistence and publication are separate operations. Only an approved
 * compare-and-set operation may change the other environment. */
export function localPublicationState() {
  return process.env.LOCAL_RUNTIME_PROFILE === "local-acceptance"
    ? { publication: { target: "local", production: "not-requested" } }
    : {};
}
