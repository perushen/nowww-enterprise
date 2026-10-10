/** Safe customer-facing commerce validation; infrastructure faults stay private. */
export class CommerceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CommerceError";
  }
}
