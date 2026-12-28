export type ImportErrorCode =
  | "empty"        // nothing readable in the source
  | "encoding"     // a text file that is not UTF-8
  | "unreadable"   // damaged, or not the format it claims to be
  | "password"     // an encrypted PDF
  | "no-text";     // a scanned PDF without a text layer

/** Every way an import can fail that the reader should hear about. */
export class ImportError extends Error {
  readonly code: ImportErrorCode;
  constructor(code: ImportErrorCode, message: string) {
    super(message);
    this.name = "ImportError";
    this.code = code;
  }
}
