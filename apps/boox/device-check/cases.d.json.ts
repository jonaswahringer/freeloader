/** What `write-cases.ts` writes into `cases.json`, so that the types can be checked without it. */
declare const cases: { path: string; base64: string; expected: string }[];
export default cases;
