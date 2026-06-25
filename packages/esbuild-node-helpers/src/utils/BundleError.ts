/**
 * Thrown by `bundleNode`. Check the `alreadyLogged` property to see if the message
 * has already been logged to the console.
 */
export class BundleError extends Error {
  public readonly alreadyLogged: boolean;

  constructor(message: string, options?: ErrorOptions & { alreadyLogged?: boolean }) {
    super(message, { cause: options?.cause });
    this.alreadyLogged = !!options?.alreadyLogged;
  }
}
