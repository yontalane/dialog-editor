import { StateField } from "@codemirror/state";
import { parse } from "../format/parse";
import type { Script } from "../format/tree";

/** The editor's text, parsed. Read it with `state.field(scriptField)`. */
export const scriptField = StateField.define<Script>({
  create: (state) => parse(state.doc.toString()),
  update: (script, transaction) => (transaction.docChanged ? parse(transaction.newDoc.toString()) : script),
});
